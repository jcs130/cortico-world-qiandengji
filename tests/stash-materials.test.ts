import { EventEmitter } from 'node:events';
import { expect, it, vi } from 'vitest';
import { installWorldIdentity, MINECRAFT_DEFAULTS } from 'agent-mc-world/extension';
import { TacticalMinecraftWorld } from 'agent-mc-world/tactics';
import { QiandengjiEngine } from '../integrations/qiandengji/engine/world.ts';
import { StashMaterials, storeAdmission } from '../integrations/qiandengji/engine/stash-materials.ts';

const ownerUuid = 'aaaaaaaa-0000-4444-aaaa-aaaaaaaaaaaa';
const view = { ownerUuid, connection: 1, worldKey: 'minecraft:custom', revision: 1 };
const store = '/mycli inventory store';
const reserved = () => [{ item: 'spruce_log', required: 10, carried: 6, reserved: 6 },
  { item: 'minecraft:crafting_table', required: 1, carried: 1, reserved: 1 }];
const deposit = (extra = {}) => 'MC_INVENTORY_BATCH ' + JSON.stringify({
  schemaVersion: 1, action: 'store', playerUuid: ownerUuid, requestId: 'fixture-store',
  reason: 'completed', success: true, dryRun: false, moved: 7, plannedItems: 7, freedSlots: 2,
  items: { 'minecraft:spruce_log': 6, 'minecraft:crafting_table': 1 }, ...extra,
});

it('protects carried reserves during admission and rechecks them before command dispatch', () => {
  const engine = new QiandengjiEngine({ cfg: structuredClone(MINECRAFT_DEFAULTS) }) as any;
  engine.reservedGoalMaterials = undefined;
  expect(engine.extensionAdmission([{ skill: 'chat', text: store }])).toBeNull();
  engine.reservedGoalMaterials = reserved;
  expect(engine.extensionAdmission([{ skill: 'chat', text: 'hi' }, { skill: 'chat', text: store + ' --json' }]))
    .toMatch(/第 2 步未发送.*spruce_log×6.*crafting_table×1.*storage.store.preview/);
  expect(engine.extensionCommandAdmission(store)).toContain('spruce_log');
  expect(engine.extensionAdmission([{ skill: 'server_travel', command: '/AGENTFRIEND:MYCLI  背包 STORE' }])).toContain('spruce_log');
  engine.reservedGoalMaterials = () => [];
  expect(engine.extensionCommandAdmission(store)).toBeNull();
});

it('applies the server selection semantics without converting previews or unrelated commands into writes', () => {
  for (const suffix of [' --dry-run --json', ' -h', ' --help', ' --keep minecraft:dirt=0 --include-hotbar',
    ' --keep minecraft:spruce_log=6 --keep minecraft:crafting_table=1', ' --keep minecraft:spruce_log=20']) {
    expect(storeAdmission(store + suffix, reserved)).toBeNull();
  }
  for (const suffix of [' --json', ' --keep minecraft:spruce_log=5 --include-hotbar',
    ' --keep minecraft:dirt=0 --keep minecraft:crafting_table=0', ' --keep minecraft:spruce_log=0 --dry-run=false']) {
    expect(storeAdmission(store + suffix, reserved)).toContain('未发送');
  }
  expect(storeAdmission('/mycli arena stash take 92 6', reserved)).toBeNull();
  expect(storeAdmission('建议 ' + store, reserved)).toBeNull();
});

it('uses the original batch delta as a refresh hint only, never as a current balance', () => {
  const stash = new StashMaterials();
  for (const extra of [{ playerUuid: 'other' }, { dryRun: true }, { outcomeUnknown: true }, { moved: 6 }, { action: 'donate' }]) {
    stash.feedback(deposit(extra), view, 100);
    expect(stash.hint(view, reserved(), 101)).not.toContain('曾存');
  }
  stash.feedback(deposit(), view, 200);
  expect(stash.stock(view, 201)).toEqual([]);
  expect(stash.hint(view, reserved(), 201)).toMatch(/spruce_log.*未核实.*storage.overview.*storage.stash.*stash take/);
  expect(stash.hint({ ...view, ownerUuid: 'other' }, reserved(), 201)).not.toContain('曾存');
  expect(stash.hint(view, reserved(), 202)).not.toContain('曾存');
});

it('checks Bukkit slots against the active window, permitting only actual surplus and unrelated deposits', () => {
  const engine = new QiandengjiEngine({ cfg: structuredClone(MINECRAFT_DEFAULTS) }) as any;
  const bot = { inventory: { slots: Array(46).fill(null) }, currentWindow: null as any };
  engine.bridge = { bot };
  const log = { name: 'spruce_log', count: 6 };
  bot.inventory.slots[36] = log;
  bot.inventory.slots[11] = { name: 'dirt', count: 11 };
  engine.reservedGoalMaterials = reserved;
  const check = (args: string) => engine.extensionCommandAdmission('/mycli arena stash ' + args);
  expect(check('take 0')).toContain('storage.stash');
  expect(check('take 541')).toContain('全局槽号');
  expect(check('take 1 65')).toContain('1–64');
  expect(check('take 1 1')).toBeNull();
  expect(check('take 540 64')).toBeNull();
  expect(check('putslot 0 1')).toContain('spruce_log');
  expect(check('putslot 11 11')).toBeNull();
  expect(check('put minecraft:spruce_log 2')).toContain('spruce_log');
  expect(check('put SPRUCE_LOG 1')).toContain('spruce_log');
  expect(check('putslot 1 1')).toContain('未核实');
  bot.currentWindow = { inventoryStart: 54, hotbarStart: 81, slots: Array(90).fill(null) };
  bot.currentWindow.slots[56] = log;
  expect(check('putslot 11 6')).toContain('spruce_log');
  engine.reservedGoalMaterials = () => [{ item: 'spruce_log', required: 10, carried: 13, reserved: 10 }];
  expect(check('putslot 11 3')).toBeNull();
  expect(check('putslot 11 4')).toContain('最多可存 3');
  bot.currentWindow.slots[56] = { ...log, count: 2 };
  expect(check('putslot 11 64')).toBeNull();
});

it('keeps distinct global slots and replaces a page on refresh, including empty or incomplete replies', () => {
  const stash = new StashMaterials();
  function page(p: number, slots: number[], at: number, phase = 'replied') {
    stash.terminal({ query: 'storage.stash', username: 'Agent', arguments: [String(p)], phase, outcomeUnknown: false,
      sentAtMs: at, endedAt: new Date(at + 1).toISOString(), reply: { ok: true, data: {
        complete: true, source: 'personal_stash', page: p, occupiedOnPage: slots.length,
        items: slots.map(slot => ({ id: 'minecraft:spruce_log', count: 6, slot })),
      } } }, view, 'Agent');
  }
  page(1, [1, 54], 200);
  page(2, [55], 220);
  expect(stash.stock(view, 225).map(s => s.count)).toEqual([6, 6, 6]);
  page(1, [], 230);
  expect(stash.stock(view, 235)).toHaveLength(1);
  page(2, [55], 240, 'timeout');
  expect(stash.stock(view, 245)).toEqual([]);
  expect(stash.hint(view, reserved(), 245)).toBe('');
  expect(stash.hint(view, reserved(), 60_245)).toContain('未核实');
  page(2, [55, 55], 250);
  expect(stash.stock(view, 255)).toEqual([]);
  page(2, [55], 260);
  stash.feedback('MC_STASH_TAKE slot=55 id=minecraft:spruce_log moved=6', view, 270);
  page(2, [55], 269);
  expect(stash.stock(view, 275)).toEqual([]);
  page(2, [55], 280);
  expect(stash.stock({ ...view, connection: 2 }, 285)).toEqual([]);
});

it('adds one compact cold-start hint only to the material shortfall, not the RPG budget', () => {
  const text = '当前用料 spruce_log 6/10 再补4';
  const base = vi.spyOn(TacticalMinecraftWorld.prototype, 'requestFacts').mockReturnValue({
    text, parts: [{ key: 'goalMaterials', text }], snapshotTypes: [],
  });
  try {
    const engine = new QiandengjiEngine({ cfg: structuredClone(MINECRAFT_DEFAULTS) }) as any;
    engine.housingViewer = () => view;
    engine.reservedGoalMaterials = reserved;
    for (let n = 0; n < 2; n++) {
      const facts = engine.requestFacts();
      expect(facts.text.match(/storage\.overview/g)).toHaveLength(1);
      expect(facts.parts.find((p: any) => p.key === 'goalMaterials').text).toMatch(/再补4\n个人箱未核实.*stash take/);
      expect(facts.parts.find((p: any) => p.key === 'rpgProgress')?.text ?? '').not.toContain('storage.overview');
    }
    engine.reservedGoalMaterials = () => [reserved()[1]];
    expect(engine.requestFacts().text).not.toContain('storage.overview');
    engine.reservedGoalMaterials = undefined;
    expect(engine.requestFacts().text).not.toContain('storage.overview');
  } finally { base.mockRestore(); }
});

it('retains all 54 attested slots in mc_query terminal metadata even when model text needs paging', async () => {
  const engine = new QiandengjiEngine({ cfg: structuredClone(MINECRAFT_DEFAULTS) }) as any;
  const receive = (line: string, seq: number) => engine.serverQueries.receive(line, engine.queryGeneration(), 'Agent', seq);
  const chat = vi.fn(() => {
    for (let slot = 1; slot <= 54; slot++) {
      receive(`MC_STASH slot=${slot} id=minecraft:spruce_log count=6 name=${slot===54?'-':'marker_'.repeat(14)} enchants=-`, slot);
    }
    receive('MC_STASH_SUMMARY occupied=54/54 page=1 pages=10 capacity=540', 55);
  });
  engine.bridge = { bot: { username: 'Agent', game: { dimension: 'overworld' }, player: { uuid: ownerUuid }, chat },
    connected: true, connectionState: { ready: true } };
  engine.housingViewer = () => view;
  const emit = vi.spyOn(engine, 'emit');
  try {
    const tool = engine.tools().find((t: any) => t.name === 'mc_query');
    const outcome = await tool.handler({ query: 'storage.stash', arguments: ['1'] }, { role: 'main' });
    expect(chat).toHaveBeenCalledWith('/mycli arena stash list 1');
    expect(outcome.text).toContain('next_safe_read');
    expect(outcome.data.reply.data.items).toHaveLength(54);
    const terminal = emit.mock.calls.find(call => call[0] === 'minecraft.event')?.[3] as any;
    expect(terminal.meta.serverQuery).toMatchObject({ phase: 'replied', requestId: outcome.data.requestId,
      reply: { ok: true, data: { source: 'personal_stash', complete: true, page: 1, occupiedOnPage: 54 } } });
    expect(terminal.meta.serverQuery.reply.data.items).toHaveLength(54);
    // All 54 slots stay readable; only the plain, unnamed log is an
    // ordinary material candidate. Never suggest spending the other 53.
    expect(terminal.meta.serverQuery.reply.data.items[0].displayName).toContain('marker_');
    expect(engine.extensionMaterialStock()).toMatchObject([{item:'spruce_log',count:6}]);
  } finally { emit.mockRestore(); engine.serverQueries.reset('done'); }
});

it('checks the first page once per connection, never broadcasting the internal page or counting substitutes', async () => {
  vi.useFakeTimers();
  const engine = new QiandengjiEngine({ cfg: structuredClone(MINECRAFT_DEFAULTS) }) as any;
  const spawn = vi.spyOn(TacticalMinecraftWorld.prototype as any, 'extensionSpawn').mockImplementation(() => {});
  const emitted = vi.spyOn(TacticalMinecraftWorld.prototype as any, 'emit').mockImplementation(() => {});
  const chat = vi.fn((cmd: string) => {
    if (cmd !== '/mycli arena stash list 1') return;
    const receive = (line: string, seq: number) => engine.serverQueries.receive(line, engine.queryGeneration(), 'Agent', seq);
    receive('MC_STASH slot=1 id=minecraft:oak_log count=8 name=- enchants=-', 1);
    receive('MC_STASH_SUMMARY occupied=1/54 page=1 pages=10 capacity=540', 2);
  });
  const bot = { username: 'Agent', _client: { state: 'play' }, game: { dimension: 'overworld' }, player: { uuid: ownerUuid }, chat };
  const query = engine.queryServer.bind(engine);
  let current = view;
  engine.cfg.serverSafety = { commands: { mode: 'allowlist', allow: ['mycli'] } };
  engine.bridge = { bot, connected: true, connectionState: { ready: true } };
  engine.connectionGeneration = 1;
  engine.housingViewer = () => current;
  engine.reservedGoalMaterials = reserved;
  engine.queryServer = (args: any) => args.query === 'journal' ? { data: { phase: 'replied' } } : query(args);
  try {
    engine.extensionSpawn(bot);
    await vi.advanceTimersByTimeAsync(7000);
    expect(engine.extensionMaterialStock().map((s: any) => s.item)).toEqual(['oak_log']);
    expect(engine.stashMaterials.hint(view, reserved())).toMatch(/oak_log×8.*允许换料.*未抵扣/);
    expect(emitted.mock.calls.some(call => String(call[1]).includes('MC_STASH'))).toBe(false);
    engine.extensionSpawn(bot);
    await vi.advanceTimersByTimeAsync(7000);
    engine.connectionGeneration++;
    engine.extensionSpawn(bot);
    current = { ...view, revision: 2 };
    await vi.advanceTimersByTimeAsync(7000);
    engine.connectionGeneration++;
    engine.cfg.serverSafety.commands.allow = [];
    engine.extensionSpawn(bot);
    await vi.advanceTimersByTimeAsync(7000);
    engine.connectionGeneration++;
    engine.cfg.serverSafety.commands.allow = ['mycli'];
    engine.reservedGoalMaterials = () => [];
    engine.extensionSpawn(bot);
    await vi.advanceTimersByTimeAsync(7000);
    expect(chat.mock.calls.filter(([cmd]) => cmd.includes('stash'))).toEqual([['/mycli arena stash list 1']]);
  } finally {
    engine.serverQueries.reset('done'); emitted.mockRestore(); spawn.mockRestore(); vi.useRealTimers();
  }
});

it('publishes only terminal page rows, preserving the original clock and exact global slots until a write or expiry', () => {
  const clock = vi.spyOn(Date, 'now').mockReturnValue(1700000000000);
  const engine = new QiandengjiEngine({ cfg: structuredClone(MINECRAFT_DEFAULTS) }) as any;
  const bot = Object.assign(new EventEmitter(), { username: 'Agent', player: { uuid: ownerUuid },
    game: { dimension: 'overworld' }, _client: new EventEmitter() });
  const dispose = installWorldIdentity(bot as any);
  try {
    engine.bridge = { bot, connected: true, connectionState: { ready: true } };
    bot._client.emit('login', { worldName: view.worldKey });
    const lane = engine.serverQueries;
    const definitions = engine.serverQueryDefinitions();
    const ctx = { username: bot.username, generation: 'live', send: vi.fn() };
    const issue = () => lane.call({ query: 'storage.stash', arguments: ['2'] }, definitions, ctx).data.requestId;
    const line = 'MC_STASH slot=92 id=minecraft:spruce_log count=6 name=- enchants=-';
    const summary = 'MC_STASH_SUMMARY occupied=1/54 page=2 pages=10 capacity=540';
    engine.extensionServerFeedback(line);
    engine.extensionServerFeedback(summary);
    expect(engine.extensionMaterialStock()).toEqual([]);
    const id = issue();
    expect(lane.receive(line, 'live', bot.username, 1)).toBe(true);
    expect(lane.receive(summary, 'old', bot.username, 2)).toBe(false);
    expect(engine.extensionMaterialStock()).toEqual([]);
    expect(lane.receive(summary, 'live', bot.username, 3)).toBe(true);
    const stock = [{ item: 'spruce_log', count: 6, checkedAt: Date.now(), source: '个人箱第2页 · /mycli arena stash take 92 <数量1–6>' }];
    expect(engine.extensionMaterialStock()).toEqual(stock);
    engine.extensionCommandAdmission(store + ' --dry-run');
    expect(engine.extensionMaterialStock()).toEqual(stock);
    engine.extensionCommandAdmission('/mycli arena stash take 92 6');
    lane.call({ requestId: id }, definitions, ctx);
    expect(engine.extensionMaterialStock()).toEqual([]);
    clock.mockReturnValue(1700000010000);
    issue();
    lane.receive(line, 'live', bot.username, 4);
    lane.receive(summary, 'live', bot.username, 5);
    expect(engine.extensionMaterialStock()).toHaveLength(1);
    clock.mockReturnValue(1700000070000);
    expect(engine.extensionMaterialStock()).toEqual([]);
    issue();
    lane.receive(line, 'live', bot.username, 6);
    lane.receive(summary, 'live', bot.username, 7);
    expect(engine.extensionMaterialStock()).toHaveLength(1);
    bot._client.emit('respawn', { worldName: 'minecraft:other' });
    expect(engine.extensionMaterialStock()).toEqual([]);
  } finally { engine.serverQueries.reset('done'); clock.mockRestore(); dispose(); }
});

it('checks an unqualified store on submission and dispatch without reserving the amounts in a plan',()=>{
  const engine=new QiandengjiEngine({ cfg:structuredClone(MINECRAFT_DEFAULTS) }) as any;
  const scope=[{slot:3,item:'stick',carried:4},{slot:3,item:'redstone',carried:8}];
  const review=vi.fn(()=>scope);
  engine.reservedGoalMaterials=()=>[];
  engine.reviewBulkTransfer=review;
  expect(engine.extensionCommandAdmission(store)).toMatch(/未发送.*#3.*stick×4.*redstone×8.*--keep/);
  expect(engine.extensionAdmission([{skill:'server_travel',command:'/AGENTFRIEND:MYCLI 背包 STORE --json'}])).toContain('未发送');
  expect(review).toHaveBeenCalledTimes(2);
  for(const suffix of [' --dry-run --json',' --help',' --keep minecraft:dirt=0',' --keep minecraft:stick=1 --json']) {
    expect(engine.extensionCommandAdmission(store+suffix)).toBeNull();
  }
  expect(engine.extensionCommandAdmission('/mycli arena stash put stick 1')).toBeNull();
  expect(engine.extensionCommandAdmission('/mycli arena stash take 2 1')).toBeNull();
  expect(review).toHaveBeenCalledTimes(2);
  scope.splice(0);
  expect(engine.extensionCommandAdmission(store)).toBeNull();
  engine.reviewBulkTransfer=undefined;
  expect(engine.extensionCommandAdmission(store)).toBeNull();
});
