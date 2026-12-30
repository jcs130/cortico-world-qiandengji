import { describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { EventEnvelope, WorldConsoleDecl, WorldHost } from 'agent-mc-world/contracts';
import {renderWorldEnvPrompt} from './fixtures/host-prompt.ts';
import { MYMC } from '../integrations/qiandengji/cortico.ts';
import { MYMC_CONFIG_GROUP, MYMC_DEFAULTS } from '../src/config.ts';
import { assertMymcReady } from '../src/guard.ts';
import { MYMC_TOOL_DECLS, MymcWorld } from '../src/world.ts';
import { SkillCatalog } from '../src/skill-catalog.ts';
import { MinecraftWorldProxy } from 'agent-mc-world/extension';
import { CombatSpells } from '../integrations/qiandengji/engine/combat-spells.ts';
import { hasExecutionFeedbackContext } from 'agent-mc-world/context';

function fakeEngine() {
  let bridge: WorldHost | undefined;
  const engine = {
    envPromptVars: () => ({
      'minecraft.world': '当前服务器:example.test:25565',
      'minecraft.explored': '',
      'minecraft.policy': 'mc_policy:travel=careful',
      'minecraft.camera': '',
      'minecraft.current_task': '任务#7 正在整理背包',
      'minecraft.goals': '先清理奖励箱',
    }),
    tools: () => [
      {
        name: 'mc_do', tags: ['act'], description: 'mc_do emits minecraft.task',
        parameters: { type: 'object', properties: { text: { description: 'Use mc_do' } } },
        handler: async () => '[mc_do] 已受理',
      },
      {
        name: 'mc_cast', tags: ['act'], description: 'Cast /mycli spell',
        parameters: { type: 'object' },
        handler: async () => '[mc_cast] 命令已发出',
      },
    ],
    console: (): WorldConsoleDecl => ({
      panels: [{ id: 'mount', title: '挂载' }, { id: 'skin', title: '皮肤' }, { id: 'log', title: '日志' }],
      storage: [{ key: 'minecraft-chests', label: '容器账本', kind: 'disk', stat: () => '1KB', clear: () => '已清空' }],
      invoke: async () => 'ok',
    }),
    start: async (host: WorldHost) => { bridge = host; },
    stop: async () => {},
  };
  return { engine: engine as unknown as MinecraftWorldProxy, bridge: () => bridge! };
}

function fakeHost() {
  const stored: EventEnvelope[] = [];
  const deferred: Array<{ type: string; senderKey?: string; render: () => unknown }> = [];
  const cognitionRequests: unknown[] = [];
  let cognitionEnabled = true;
  const host = {
    pushEvent: async (event: Omit<EventEnvelope, 'cursor'>) => {
      const saved = { ...event, cursor: stored.length + 1 } as EventEnvelope;
      stored.push(saved);
      return saved;
    },
    pushDeferred: (event: { type: string; senderKey?: string; render: () => unknown }) => { deferred.push(event); },
    drainPendingEvents: async (filter: (event: EventEnvelope) => boolean) => stored.filter(filter),
    get cognition() {
      return cognitionEnabled
        ? { request: async (request: unknown) => { cognitionRequests.push(request); return { text: '完成' }; } }
        : undefined;
    },
    reportUsage: () => {},
  } as unknown as WorldHost;
  return { host, stored, deferred, cognitionRequests, disableCognition: () => { cognitionEnabled = false; } };
}

it('delivers repeated undecided idle combat through the real World event stream and execution feedback contract', async () => {
  vi.useFakeTimers(); const fake=fakeEngine(), outer=fakeHost(), cfg=structuredClone(MYMC_DEFAULTS);
  cfg.hostDecisions={combat:{enabled:true,mode:'act',connection:'host',minIntervalMs:750,minMargin:.1}};
  const frame={battlefield:{sampledAtMs:Date.now(),connectionGeneration:1,dimension:'overworld',
    self:{entityId:1,position:[0,64,0],health:{current:20,max:20,source:'native',updatedAtMs:Date.now()},food:20,scoreboardTeam:null},
    action:{fighting:false,emergency:false,taskId:null,step:null},actors:[{entityId:2,uuid:'enemy',type:'blaze',relation:'hostile',
      relationSource:'native',lineOfSight:true,health:{current:8,max:20,source:'native',updatedAtMs:Date.now()},distance:5,position:[5,64,0]}],omitted:0},
    tacticRevision:67,mana:null,skills:[],omittedCandidates:0,candidates:[{id:'engage',kind:'engage',targetId:2,uuid:'enemy',intent:'Attack.'},
      {id:'track',kind:'track',targetId:2,uuid:'enemy',minDistance:4,maxDistance:8,leaseMs:4000,intent:'Observe.'}]};
  const call=vi.fn(async()=>({text:'current frame',meta:{protocol:'agent-mc-tactics/v1',frame}}));
  Object.assign(fake.engine,{tools:()=>[{name:'mc_combat_tactic',description:'Tactic',parameters:{type:'object'},handler:call}]});
  Object.assign(outer.host,{log:{emit:vi.fn(),warn:vi.fn()},decisions:{request:async()=>({answers:{tactic:{type:'choice',choice:'option_0',confidence:.51,
    probabilities:{option_0:.51,option_1:.47,keep:.02}}}})}});
  const world=new MymcWorld({cfg},fake.engine);
  try{
    await world.start(outer.host);await vi.advanceTimersByTimeAsync(4000);
    const events=outer.stored.filter(e=>e.type==='mymc.tactic');expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({source:'mymc',origin:'external',meta:{combatAttention:{dispatched:false,bodyIdle:true}}});
    expect(hasExecutionFeedbackContext(events[0].text,events[0].meta?.executionFeedback)).toBe(true);
    expect(call.mock.calls.every(args=>!(args as any)[0]?.choice)).toBe(true);
    await world.stop();await vi.advanceTimersByTimeAsync(3000);expect(outer.stored.filter(e=>e.type==='mymc.tactic')).toHaveLength(1);
  }finally{await world.stop();vi.useRealTimers();}
});

describe('Mymc World contract', () => {
  it('bridges only the SDK planning capability and round-trips its analysis receipt', async () => {
    const fake = fakeEngine(), outer = fakeHost();
    const advice = { next: 'Inspect the shop', verify: 'Verify the trade', alternative: 'Try another supplier' };
    const plan = vi.fn(async function (this: unknown, _input: unknown, _signal: AbortSignal) {
      expect(this).toBe(outer.host);
      return advice;
    });
    Object.defineProperty(outer.host, 'planMinecraft', { value: plan });
    const world = new MymcWorld({ cfg: structuredClone(MYMC_DEFAULTS), sdkHosted: true, receiptPrefix: 'mc' }, fake.engine);
    try {
      await world.start(outer.host);
      const port = fake.bridge() as unknown as { planMinecraft: typeof plan };
      const request = { trigger: 'repeated-block', position: [1, 64, 3], attempts: [] };
      const signal = new AbortController().signal;
      await expect(port.planMinecraft(request, signal)).resolves.toEqual(advice);
      expect(plan).toHaveBeenCalledTimes(1);
      expect(plan).toHaveBeenCalledWith(request, signal);
      expect(port).not.toHaveProperty('cognition');
      const analysis = { kind: 'planning', status: 'completed', jobId: 'fixture' };
      const result = await fake.bridge().pushEvent({
        ts: new Date().toISOString(), source: 'minecraft', type: 'minecraft.analysis',
        text: '[planning completed] fixture', meta: { analysis },
      }, { trigger: 'debounce' });
      expect(outer.stored.at(-1)).toMatchObject({ source: 'mymc', type: 'mymc.analysis', meta: { analysis } });
      expect(result).toMatchObject({ source: 'minecraft', type: 'minecraft.analysis', meta: { analysis } });
    } finally { await world.stop(); }
  });

  it('leaves planning absent for legacy SDKs and never reads a direct host planner', async () => {
    for (const sdkHosted of [false, true]) {
      const fake = fakeEngine(), outer = fakeHost();
      if (!sdkHosted) Object.defineProperty(outer.host, 'planMinecraft', {
        get() { throw new Error('direct world may not read the planner'); },
      });
      const world = new MymcWorld({ cfg: structuredClone(MYMC_DEFAULTS), sdkHosted }, fake.engine);
      try {
        await world.start(outer.host);
        expect(fake.bridge()).not.toHaveProperty('planMinecraft');
      } finally { await world.stop(); }
    }
  });

  it('preserves host-owned scene, chat and blueprint ports through the neutral event namespace', async () => {
    const fake = fakeEngine();
    const modelFacts = { model: () => 'fixture-provider', accepts: () => true, contextWindow: () => 32_000 };
    const review = vi.fn(async () => 'scene');
    const draft = vi.fn(async () => 'reply');
    const design = vi.fn(async () => ({ text: 'blueprint' }));
    const outer = fakeHost();
    Object.defineProperties(outer.host, {
      modelFacts: { get: () => modelFacts },
      reviewMinecraftScene: { value: review, configurable: true },
      draftMinecraftChat: { value: draft, configurable: true },
      designMinecraftBlueprint: { value: design, configurable: true },
    });
    const world = new MymcWorld({ cfg: structuredClone(MYMC_DEFAULTS), sdkHosted: true }, fake.engine);
    try {
      await world.start(outer.host);
      const host = fake.bridge(), signal = new AbortController().signal;
      const view = { kind: 'battle' as const, facts: 'fixture scene' };
      const chat = { instruction: 'answer the player', payload: 'fixture hello' };
      const blueprint = { brief: 'fixture house', tools: ['mc_blueprint'], hint: { rounds: 1 } };
      expect(host.modelFacts).toBe(modelFacts);
      expect((host as unknown as { cognition?: unknown }).cognition).toBeUndefined();
      await expect(host.reviewMinecraftScene?.(view, signal)).resolves.toBe('scene');
      await expect(host.draftMinecraftChat?.(chat, signal)).resolves.toBe('reply');
      await expect(host.designMinecraftBlueprint?.(blueprint, signal)).resolves.toEqual({ text: 'blueprint' });
      expect(review).toHaveBeenCalledWith(view, signal);
      expect(draft).toHaveBeenCalledWith(chat, signal);
      expect(design).toHaveBeenCalledWith(blueprint, signal);
    } finally {
      await world.stop();
    }
  });


  it('preserves typed route identity from its engine for the host-side mymc_choose tool',async()=>{
    const fake=fakeEngine(),cfg=structuredClone(MYMC_DEFAULTS);
    const route={generation:7,positionEpoch:3,speedBlocksPerSec:4,policy:{choiceMinBlocks:10,choiceMaxBlocks:20,dangerChoiceMaxBlocks:5},risks:[],
      task:{id:44,stepIndex:0,stepCount:1,step:'goto',skill:'goto',resumable:true,destination:[128,64,0],dimension:'minecraft:overworld'},
      waiting:[],hold:null,goalOwner:'task',fighting:false,environment:null,windowOpen:false,cursorOccupied:false,
      footing:{kind:'support',block:'stone',grounded:true},entities:[],journeyId:null,journeyCues:[]};
    const observed={text:'current route',snapshotTypes:['minecraft.world.snapshot'],parts:[{key:'journey',text:'current route'},{key:'place',text:'地面'}],
      decision:{sampledAtMs:Date.now(),state:{connection:{ready:true},danger:{water:false},constraints:{grounded:true}}},
      decisionStability:{sampledAtMs:Date.now(),identity:['realm','account'],dimension:'minecraft:overworld',position:[0,64,0],health:20,food:20,
        guards:{body:[false,null],place:['stone'],clock:[false]},route}};
    Object.assign(fake.engine,{requestFacts:()=>observed});
    const world=new MymcWorld({cfg},fake.engine);
    expect((world.requestFacts() as any).decisionStability).toEqual(observed.decisionStability);
    const request=vi.fn(async()=>{observed.decisionStability.route.positionEpoch++;
      return {answers:{action:{choice:'continue',confidence:.9,probabilities:{continue:.9,_inspect:.1}}}};});
    await world.start(Object.assign(fakeHost().host,{decisions:{request}}));
    try{
      const result=await world.tools().find(t=>t.name==='mymc_choose')!.handler({category:'route',goal:'继续当前旅程',candidates:[
        {id:'continue',label:'继续',evidence:'正在行走',ready:true},{id:'inspect',label:'观察',evidence:'未见风险',ready:true},
      ]},{role:'test',log:{} as never});
      expect(JSON.parse(typeof result==='string'?result:result.text).status).toBe('stale');
      expect(request).toHaveBeenCalledTimes(1);
    }finally{await world.stop();}
  });
  it('keeps structured correction calls callable after mounting the core with the mymc namespace', async () => {
    const fake = fakeEngine();
    const tools = fake.engine.tools();
    const outcome = { text: '[mc_do 失败] mc_help {"skill":"probe"}', failed: true,
      meta: { admission: { accepted: false, dispatched: false, recovery: [
        { tool: 'mc_help', arguments: { skill: 'probe' }, text: 'mc_help is read-only' },
        { tool: 'mc_tool_help', arguments: { name: 'mc_do', path: '/properties/steps' } },
      ] } } };
    Object.assign(fake.engine, { tools: () => tools.map(tool => tool.name === 'mc_do'
      ? { ...tool, handler: async () => outcome } : tool) });
    const world = new MymcWorld({ cfg: structuredClone(MYMC_DEFAULTS) }, fake.engine);
    const result = await world.tools().find(t => t.name === 'mymc_do')!.handler({ steps: [] }, { role: 'test', log: {} as never });
    expect(result).toMatchObject({ failed: true, text: '[mymc_do 失败] mymc_help {"skill":"probe"}',
      meta: { admission: { accepted: false, dispatched: false, recovery: [
        { tool: 'mymc_help', arguments: { skill: 'probe' }, text: 'mymc_help is read-only' },
        { tool: 'mymc_tool_help', arguments: { name: 'mymc_do', path: '/properties/steps' } },
      ] } } });
    expect(outcome.meta.admission.recovery[0].tool).toBe('mc_help');
    const publicWorld = new MymcWorld({ cfg: structuredClone(MYMC_DEFAULTS), sdkHosted:true, receiptPrefix:'mc' }, fake.engine);
    const exposed = await publicWorld.tools().find(t=>t.name==='mymc_do')!.handler({steps:[]},{role:'test',log:{} as never});
    expect(exposed).toMatchObject(outcome);
  });
  it('passes through raw receipt values in the mc host without renaming accounts or chat', async () => {
    const fake=fakeEngine(), result={text:'[mc_chat] '+JSON.stringify({to:'mc_query',message:'mymc_chat mc_inventory'})};
    Object.assign(fake.engine,{tools:()=>[{name:'mc_chat',tags:['act'],parameters:{type:'object'},description:'chat',handler:async()=>result}]});
    const exposed=new MymcWorld({cfg:structuredClone(MYMC_DEFAULTS),sdkHosted:true,receiptPrefix:'mc'},fake.engine);
    const tool=exposed.tools().find(t=>t.name==='mymc_chat')!;
    expect(await tool.handler({}, {role:'test',log:{} as never})).toEqual(result);
  });
  it('keeps choice providers on the host and server stories in the optional pack', async () => {
    const fake = fakeEngine(), cfg = structuredClone(MYMC_DEFAULTS);
    cfg.hostDecisions = { choice: { decisionProvider: ' saved-fast ' } };
    Object.assign(fake.engine, { requestFacts: () => ({ text: '桥面已测', snapshotTypes: [], parts: [{ key: 'place', text: '桥头' }] }) });
    const request = vi.fn(async () => ({ answers: { action: { choice: 'bridge', confidence: .9, probabilities: { bridge: .9, _inspect: .1 } } } }));
    const host = Object.assign(fakeHost().host, { decisions: { request } });
    const world = new MymcWorld({ cfg }, fake.engine);
    try {
      await world.start(host);
      const tool = world.tools().find(t => t.name === 'mymc_choose')!;
      await tool.handler({ category: 'route', goal: '过河', candidates: [
        { id: 'bridge', label: '桥', evidence: '有支撑净空', ready: true },
        { id: 'water', label: '涉水', evidence: '水深未知', ready: false },
      ] }, { role: 'test', log: {} as never });
      expect(request.mock.calls[0][1].provider).toBe('saved-fast');
      const life = await world.tools().find(t => t.name === 'mymc_life')!.handler({}, { role: 'test', log: {} as never });
      expect(JSON.stringify(life)).not.toContain('千灯纪');
      expect(world.tools().find(t => t.name === 'mymc_guide')!.parameters.properties).toHaveProperty('topic');
    } finally { await world.stop(); }
  });
  it('starts the default server assembly with its relocated protection module before any connection', async () => {
    const start = vi.spyOn(MinecraftWorldProxy.prototype, 'start').mockResolvedValue(undefined);
    const world = new MymcWorld({cfg:structuredClone(MYMC_DEFAULTS)});
    try {
      await expect(world.start(fakeHost().host)).resolves.toBeUndefined();
      expect(start).toHaveBeenCalledOnce();
    } finally { await world.stop(); start.mockRestore(); }
  });

  it('puts observed tactic blockers before the intact engine receipt', async () => {
    const spells = new CombatSpells();
    spells.setTactic({ spells: ['missing_bolt'], healAtOrBelow: 12 });
    spells.noteMana(20);
    const receipt = spells.readout();
    const fake = fakeEngine();
    const baseTools = fake.engine.tools();
    Object.assign(fake.engine, { tools: () => [...baseTools, {
      name: 'mc_combat_tactic', tags: ['act'], description: 'Configure combat casts',
      parameters: { type: 'object' }, handler: async () => receipt,
    }] });
    const world = new MymcWorld({ cfg: structuredClone(MYMC_DEFAULTS) }, fake.engine);
    const tool = world.tools().find(tool => tool.name === 'mymc_combat_tactic')!;
    const result = await tool.handler({}, { role: 'main', log: {} as never });
    expect(typeof result).toBe('string');
    expect(result).toMatch(/^\[战术执行条件\] 已选 1 项，当前 1 项受阻/);
    expect(result).toContain('missing_bolt（本连接尚未确认该能力）');
    expect(result).toContain(receipt);
  });

  it('supplies current commissions and completion receipts to requests and memory summaries', async () => {
    const fake = fakeEngine();
    Object.assign(fake.engine, { requestFacts: () => ({ text: '当前在地面', snapshotTypes: [],
      parts: [{ key: 'sample', text: '当前在地面' }] }) });
    const world = new MymcWorld({ cfg: structuredClone(MYMC_DEFAULTS) }, fake.engine);
    await world.start(fakeHost().host);
    try {
      for (const [at, text] of [
        ['2026-01-01T12:00:00Z', '[MC 系统] 已接公会委托：采集委托。'],
        ['2026-01-01T12:01:00Z', '[MC 系统] 正在进行：采集委托 [16/16]；可交付领取'],
        ['2026-01-01T12:02:00Z', '[MC 系统] 委托交付成功！'],
        ['2026-01-01T12:03:00Z', '[MC 系统] 当前没有在办的委托。'],
      ]) await fake.bridge().pushEvent({ ts: at, source: 'minecraft', type: 'minecraft.chat', text });
      const facts = world.requestFacts()!;
      expect(facts.text).toContain('当前没有在办的委托');
      expect(facts.text).toContain('2026-01-01T12:02:00Z 服务端确认交付：采集委托');
      expect(facts.text).not.toContain('在办：采集委托');
      expect(facts.parts?.map(part => part.text).filter(Boolean).join('\n')).toBe(facts.text);
      expect(facts.parts?.find(part => part.key === 'guildState')?.text).toContain('服务端确认交付：采集委托');
      expect(world.verifiedFacts()).toContain('服务端确认交付：采集委托');
      const guide = await world.tools().find(tool => tool.name === 'mymc_guide')!
        .handler({ topic: 'guild' }, { role: 'main', log: {} as never });
      expect(typeof guide === 'string' ? guide : guide.text).toContain('当前没有在办的委托');
    } finally { await world.stop(); }
  });

  it('maps complete observed facts and their snapshot coverage without changing engine data', () => {
    const fake = fakeEngine();
    const observed = { text: '[Minecraft 观察于 2026-01-01T00:00:00Z] mc_queue: 工作中，背包已同步',
      snapshotTypes: ['minecraft.world.snapshot', 'minecraft.task.queue'],experience:{scope:{realm:'test',account:'offline:Test',agent:'Test'},
        observation:{at:new Date().toISOString(),position:{x:1,y:64,z:2},dimension:'overworld',health:20,food:18,inventory:null}} };
    Object.assign(fake.engine, { requestFacts: () => observed });
    const before = structuredClone(observed);
    const world = new MymcWorld({ cfg: structuredClone(MYMC_DEFAULTS) }, fake.engine);
    const facts = world.requestFacts()!;
    expect(facts.snapshotTypes).toEqual(['mymc.world.snapshot', 'mymc.task.queue']);
    expect(facts.experience).toEqual(observed.experience);
    expect(facts.text).toContain('mymc_queue');
    expect(facts.text).toContain('2026-01-01T00:00:00Z');
    expect(facts.text).toContain('/mycli capabilities');
    expect(facts.text).toContain('/mycli skills status');
    expect(facts.text).toContain('尚未核验分页目录是否完整');
    expect(observed).toEqual(before);
  });

  it('returns no current facts with an engine that has no complete cache', () => {
    const fake = fakeEngine();
    const world = new MymcWorld({ cfg: structuredClone(MYMC_DEFAULTS) }, fake.engine);
    expect(world.requestFacts()).toBeNull();
  });

  it('preserves complete fact parts and keeps the skill entry index in its own part', () => {
    const fake = fakeEngine();
    const observed = { text: '采样 00:00:01\nmc_queue: 空闲', snapshotTypes: ['minecraft.task.queue'],
      parts: [{ key: 'sample', text: '采样 00:00:01' }, { key: 'queue', text: 'mc_queue: 空闲' }, { key: 'nearby', text: '' }] };
    Object.assign(fake.engine, { requestFacts: () => observed });
    const before = structuredClone(observed);
    const world = new MymcWorld({ cfg: structuredClone(MYMC_DEFAULTS) }, fake.engine);
    const facts = world.requestFacts()!;
    expect(facts.parts?.find(part => part.key === 'queue')?.text).toBe('mymc_queue: 空闲');
    expect(facts.parts?.find(part => part.key === 'nearby')?.text).toBe('');
    expect(facts.parts?.find(part => part.key === 'skillCatalog')?.text).toContain('/mycli capabilities');
    expect(facts.parts?.map(part => part.text).filter(Boolean).join('\n')).toBe(facts.text);
    expect(observed).toEqual(before);
  });

  it('projects the persisted skill index into fresh facts without replaying skill chat history', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mymc-facts-'));
    try {
      const cfg = { ...structuredClone(MYMC_DEFAULTS), host: 'example.test' };
      const catalog = new SkillCatalog(`${cfg.host}:${cfg.port}`, dir);
      catalog.observe('[MC 系统] MC_SPELL_LIST {"schemaVersion":1,"page":1,"pages":1,"total":1}', '2026-01-01T00:00:00Z');
      catalog.observe('[MC 系统] MC_SPELL_DETAIL {"id":"give","name":"造物术","category":"creation","mana":4,"cooldownMs":20000,"command":"/mycli cast give <物品>","effect":"详细配方只按需读取"}', '2026-01-01T00:00:00Z');
      catalog.observe('[MC 系统] MC_SPELL_ITEM {"id":"give","name":"造物术","category":"creation","mana":4,"cooldownMs":20000,"command":"/mycli cast give <物品>"}', '2026-01-01T00:00:00Z');
      const fake = fakeEngine();
      Object.assign(fake.engine, { requestFacts: () => ({ text: '当前饱食度20/20，常规口粮0个', snapshotTypes: [] }) });
      const world = new MymcWorld({ cfg, dataDir: dir }, fake.engine);
      const facts = world.requestFacts()!;
      expect(facts.text).toContain('当前饱食度20/20，常规口粮0个');
      expect(facts.text).toContain('历史 MC_SPELL 目录完整');
      expect(facts.text).toContain('give:造物术');
      expect(facts.text).toContain('/mycli capabilities');
      expect(facts.text).not.toContain('详细配方只按需读取');
      const detail = await world.tools().find((tool) => tool.name === 'mymc_skills')!
        .handler({ id: 'give' }, { role: 'main', log: {} as never });
      expect(typeof detail === 'string' ? detail : detail.text).toContain('详细配方只按需读取');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('初次登录把连发目录当基线，之后新增的技能标题仍通知', () => {
    const catalog = new SkillCatalog('example.test:25565');
    expect(catalog.observe('[MC 插件] 可学习：羽落 已学', '2026-10-01T00:00:00+08:00')).toBeNull();
    expect(catalog.observe('[MC 插件] 战斗咏唱：星芒箭', '2026-10-01T00:00:02+08:00')).toBeNull();
    expect(catalog.observe('[MC 插件] 新技能：御风术 可学', '2026-10-01T00:01:00+08:00')).toBe('新技能');
  });

  it('has an independent disabled config and only remote server settings', () => {
    expect(MYMC.id).toBe('mymc');
    expect(MYMC_DEFAULTS.enabled).toBe(false);
    expect(MYMC_DEFAULTS.local.startWithWorld).toBe(false);
    expect(MYMC_DEFAULTS.local.serverDir).toBe('');
    expect(MYMC_DEFAULTS.local.cheats).toBe(false);
    expect(MYMC_TOOL_DECLS.some((tool) => tool.name === 'mymc_escape')).toBe(false);
    expect(Object.keys(MYMC_CONFIG_GROUP.schema.properties)).toContain('worlds.mymc.host');
    expect(Object.keys(MYMC_CONFIG_GROUP.schema.properties).some((path) => path.includes('.local.'))).toBe(false);
  });

  it('requires a server account and a disabled legacy World before connecting', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mymc-guard-'));
    const cfg = { ...structuredClone(MYMC_DEFAULTS), host: 'example.test', username: 'visitor' };
    try {
      expect(() => assertMymcReady(MYMC_DEFAULTS, dir)).toThrow('服务器地址与游戏账号');
      writeFileSync(join(dir, 'config.json'), JSON.stringify({ worlds: { minecraft: { enabled: true } } }));
      expect(() => assertMymcReady(cfg, dir)).toThrow('先停用 Minecraft World');
      writeFileSync(join(dir, 'config.json'), JSON.stringify({ worlds: { minecraft: { enabled: false } } }));
      expect(() => assertMymcReady(cfg, dir)).not.toThrow();
      writeFileSync(join(dir, 'config.json'), JSON.stringify({ worlds: { mymc: { enabled: true } } }));
      expect(() => assertMymcReady(cfg, dir)).not.toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('exposes mymc tools, prompt, config and storage while reusing the game engine', async () => {
    const fake = fakeEngine();
    const world = new MymcWorld({ cfg: structuredClone(MYMC_DEFAULTS) }, fake.engine);
    const tools = world.tools();
    expect(tools.map((tool) => tool.name)).toEqual(['mymc_do', 'mymc_cast', 'mymc_choose', 'mymc_life', 'mymc_skills', 'mymc_messages', 'mymc_guide', 'mymc_task_action', 'mymc_tool_help']);
    expect(tools[0].description).toContain('mymc_do emits mymc.task');
    expect(tools[0].description).toContain('attack approaches and attacks');
    expect(tools[0].description).toContain('queue:"now"');
    expect((tools[0].parameters.properties as Record<string, { description: string }>).text.description).toBe('Use mymc_do');
    expect(await tools[0].handler({}, { role: 'main', log: {} as never })).toBe('[mymc_do] 已受理');
    expect(await tools.find(t => t.name === 'mymc_skills')!.handler({}, { role: 'main', log: {} as never })).toContain('尚未收到历史 MC_SPELL 目录');
    const decl = world.console();
    expect(decl.panels?.map((panel) => panel.id)).toEqual(['connection', 'mount', 'skin', 'log']);
    expect(decl.config?.every((group) => group.owner === 'world:mymc')).toBe(true);
    expect(decl.storage?.[0].key).toBe('mymc-chests');
    expect(decl.storage?.[0].clear()).toBe('已清空');
    const prompt = await renderWorldEnvPrompt(world);
    expect(prompt.text).toContain('mymc_guide');
    expect(prompt.text).toContain('mymc_help');
    expect(prompt.text).toContain('/mycli capabilities');
    expect(prompt.text).toContain('/mycli skills status');
    expect(prompt.text).toContain('不因中途位置变化反复 stop/do');
    expect(prompt.text).not.toContain('任务#7 正在整理背包');
    expect(world.envPromptVars()['mymc.current_task']).toBe('任务#7 正在整理背包');
    expect(prompt.text).not.toContain('先清理奖励箱');
    expect(prompt.text).not.toContain('{{mymc.');
    expect(prompt.sourceKey).toBe('worlds.mymc.envPrompt');
  });

  it('reads only the requested manual topic and renders current observed state', async () => {
    const fake = fakeEngine();
    const world = new MymcWorld({ cfg: structuredClone(MYMC_DEFAULTS) }, fake.engine);
    const tool = world.tools().find((entry) => entry.name === 'mymc_guide')!;
    const index = await tool.handler({}, { role: 'main', log: {} as never });
    expect(index).toMatchObject({ text: expect.stringContaining('flight：') });
    expect(index).toMatchObject({ text: expect.not.stringContaining('熟练度 1/2/3') });
    const flight = await tool.handler({ topic: 'flight' }, { role: 'main', log: {} as never });
    expect(flight).toMatchObject({ text: expect.stringContaining('熟练度 1/2/3') });
    expect(flight).toMatchObject({ text: expect.not.stringContaining('个人奖励箱') });
    const current = await tool.handler({ topic: 'state' }, { role: 'main', log: {} as never });
    expect(current).toMatchObject({ text: expect.stringContaining('任务#7 正在整理背包') });
    expect(JSON.stringify(current)).not.toContain('{{mymc.');
    const invalid = await tool.handler({ topic: '../world' }, { role: 'main', log: {} as never });
    expect(invalid).toMatchObject({ failed: true });
  });

  it('supplies an observed full-clear receipt to context summaries', async () => {
    const fake = fakeEngine();
    const world = new MymcWorld({ cfg: structuredClone(MYMC_DEFAULTS) }, fake.engine);
    expect(world.verifiedFacts()).toBeNull();
    await world.start(fakeHost().host);
    await fake.bridge().pushEvent({
      ts: '2026-10-03T14:38:43+08:00', source: 'minecraft', type: 'minecraft.chat',
      text: '[MC 系统] 第 15/15 层已通关！',
    });
    expect(world.verifiedFacts()).toContain('2026-10-03T14:38:43+08:00');
    expect(world.verifiedFacts()).toContain('第 15/15 层');
    await world.stop();
  });

  it('maps child events while keeping host model invocation outside the engine port', async () => {
    const fake = fakeEngine();
    const outer = fakeHost();
    const world = new MymcWorld({ cfg: structuredClone(MYMC_DEFAULTS) }, fake.engine);
    await world.start(outer.host);
    const bridge = fake.bridge();
    await bridge.pushEvent({
      ts: '2026-09-30T00:00:00+08:00', source: 'minecraft',
      type: 'minecraft.task', senderKey: 'minecraft.chat', text: 'mc_do 已完成',
    });
    expect(outer.stored[0]).toMatchObject({
      source: 'mymc', type: 'mymc.task', senderKey: 'mymc.chat', text: 'mc_do 已完成',
    });
    const drained = await bridge.drainPendingEvents((event) => event.source === 'minecraft');
    expect(drained[0]).toMatchObject({ source: 'minecraft', type: 'minecraft.task' });
    bridge.pushDeferred({
      type: 'minecraft.world.snapshot', senderKey: 'minecraft',
      render: () => 'mc_queue:空',
    });
    expect(outer.deferred[0].type).toBe('mymc.world.snapshot');
    expect(outer.deferred[0].senderKey).toBe('mymc');
    expect(await outer.deferred[0].render()).toBe('mc_queue:空');
    expect((bridge as unknown as {cognition?:unknown}).cognition).toBeUndefined();
    expect(outer.cognitionRequests).toHaveLength(0);
    outer.disableCognition();
    expect(bridge.cognition).toBeUndefined();
    await world.stop();
  });

  it('passes nearby text and speech-start position to the host and historical inbox', async () => {
    const fake = fakeEngine(), outer = fakeHost();
    const world = new MymcWorld({ cfg: structuredClone(MYMC_DEFAULTS) }, fake.engine);
    const receivedAt = '2026-11-21T11:00:09.000Z';
    const origin = { uuid: '11111111-1111-4111-8111-111111111111', name: 'Alex', displayName: '村民阿莱克斯',
      world: 'minecraft:overworld', worldUuid: '22222222-2222-4222-8222-222222222222',
      observedAt: Date.parse('2026-11-21T11:00:00.000Z'), position: { x: -7.25, y: 67, z: 15.5 } };
    const textOrigin = { ...origin, observedAt: Date.parse(receivedAt) };
    const deliveryWorldKey = 'listening-world';
    const speech = { channel: 'nearby-voice', source: 'mcagent:voice/nearby_voice', transcript: true,
      utteranceId: '33333333-3333-4333-8333-333333333333', speakerOrigin: origin };
    const nearbyText = { channel: 'nearby', chatChannel: 'nearby', chatTransport: 'chat',
      identityEvidence: 'packet-sender', speakerOrigin: textOrigin };
    await world.start(outer.host);
    try {
      for (const row of [{ meta: nearbyText, text: '[MC] Alex: 这里有小路' },
        { meta: speech, text: '[MC 附近语音] Alex: 这里有小路' }]) {
        const meta = { uname: 'Alex', senderUuid: origin.uuid, sourceWorld: origin.world, deliveryWorldKey,
          chatBody: '这里有小路', ...row.meta };
        const event = { ts: receivedAt, type: 'minecraft.chat', source: 'minecraft', senderKey: 'Alex',
          text: row.text + '\n[说话时的服务端位置] (-7.25, 67, 15.5)', meta };
        await fake.bridge().pushEvent(event);
        expect(outer.stored.at(-1)).toMatchObject({ ...event, type: 'mymc.chat', source: 'mymc' });
      }
      const tool = world.tools().find(entry => entry.name === 'mymc_messages')!;
      const result = await tool.handler({ action: 'read', ids: ['message_1', 'message_2'] }, { role: 'main', log: {} as never });
      expect(result).toMatchObject({ meta: { speakerObservations: [
        { messageId: 'message_1', receivedAt, deliveryWorldKey, historical: true, speakerOrigin: textOrigin },
        { messageId: 'message_2', receivedAt, deliveryWorldKey, historical: true, speakerOrigin: origin },
      ] } });
    } finally { await world.stop(); }
  });

  it('projects native skill changes before event delivery and invalidates current status on reconnection', async () => {
    const fake = fakeEngine(), outer = fakeHost();
    Object.assign(fake.engine, { requestFacts: () => ({ text: '当前世界', snapshotTypes: [], parts: [{ key: 'connection', text: 'online' }] }) });
    const world = new MymcWorld({ cfg: structuredClone(MYMC_DEFAULTS) }, fake.engine);
    await world.start(outer.host);
    try {
      const state = { available: ['arcane_bolt'], common: ['home'], learnable: [{ id: 'frost_bolt' }], skillPoints: 2 };
      const event = { ts: '2026-10-28T00:00:00+08:00', source: 'minecraft', type: 'minecraft.chat',
        text: '[MC 系统] MC_RPG ' + JSON.stringify(state) };
      await fake.bridge().pushEvent(event);
      expect(world.requestFacts()?.text).toContain('原生技能现读');
      expect(world.requestFacts()?.text).toContain('arcane_bolt');
      expect(outer.stored.filter(e => e.type === 'mymc.skill')).toHaveLength(1);
      await fake.bridge().pushEvent(event);
      expect(outer.stored.filter(e => e.type === 'mymc.skill')).toHaveLength(1);
      await fake.bridge().pushEvent({ ...event, type: 'minecraft.event', text: 'Native profession changed',
        meta: { nativeRpgObservation: true, nativeRpgProfile: { available: true, classId: 'ranger' } } });
      expect(world.requestFacts()?.text).toContain('待核验');
      expect(world.requestFacts()?.text).not.toContain('原生技能现读');
      await fake.bridge().pushEvent(event);
      expect(world.requestFacts()?.text).toContain('原生技能现读');
      await fake.bridge().pushEvent({ ...event, type: 'minecraft.event', text: 'New connection',
        meta: { connection: { phase: 'spawned', generation: 2 } } });
      expect(world.requestFacts()?.text).toContain('旧可用记录待核验');
    } finally { await world.stop(); }
  });

  it('remembers server skill listings and reports changes across World restarts', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mymc-skills-'));
    const cfg = { ...structuredClone(MYMC_DEFAULTS), host: 'example.test' };
    try {
      const first = fakeEngine();
      const world = new MymcWorld({ cfg, dataDir: dir }, first.engine);
      const outer = fakeHost();
      await world.start(outer.host);
      const line = '[MC 插件] 可学习：羽落(feather) 已学';
      await first.bridge().pushEvent({
        ts: '2026-09-30T00:00:00+08:00', source: 'minecraft', type: 'minecraft.chat', text: line,
      });
      expect(outer.stored.map((event) => event.type)).toEqual(['mymc.chat']);
      expect(await world.tools().find((tool) => tool.name === 'mymc_skills')!.handler({}, { role: 'main', log: {} as never }))
        .toContain('羽落(feather) 已学');

      const next = fakeEngine();
      const restarted = new MymcWorld({ cfg, dataDir: dir }, next.engine);
      const later = fakeHost();
      await restarted.start(later.host);
      await next.bridge().pushEvent({
        ts: '2026-09-30T01:00:00+08:00', source: 'minecraft', type: 'minecraft.chat', text: line,
      });
      expect(later.stored.map((event) => event.type)).toEqual(['mymc.chat']);
      await next.bridge().pushEvent({
        ts: '2026-09-30T01:01:00+08:00', source: 'minecraft', type: 'minecraft.chat',
        text: '[MC 插件] 可学习：羽落(feather) 已学、夜视(night) 可学',
      });
      expect(later.stored.map((event) => event.type)).toEqual(['mymc.chat', 'mymc.chat', 'mymc.skill']);
      expect(later.stored[2].text).toContain('可学习');
      expect(await restarted.tools().find((tool) => tool.name === 'mymc_skills')!.handler({}, { role: 'main', log: {} as never }))
        .toContain('夜视(night) 可学');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
