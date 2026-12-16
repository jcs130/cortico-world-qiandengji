import { nativeStateView } from '../integrations/qiandengji/engine/event-projection.ts';
import { OccupiedSiteTracker } from '../integrations/qiandengji/engine/occupied-sites.ts';
import { TrialSearchState } from '../integrations/qiandengji/engine/trial-search.ts';
import { afterEach, expect, it, vi } from 'vitest';
import { NativeRpgState, nativeRpgMessage, readNativeRpgPacket, readNativeRpgStatus } from '../integrations/qiandengji/engine/native-rpg.ts';
import { QiandengjiEngine } from '../integrations/qiandengji/engine/world.ts';
import { TacticalMinecraftWorld } from 'agent-mc-world/tactics';
import { SkillCatalog } from '../src/skill-catalog.ts';
import { QIANDENGJI_SERVER_QUERIES, qiandengjiServerQueriesForPlayer } from '../integrations/qiandengji/engine/server-query.ts';
import { EventEmitter } from 'node:events';
import {ChatPolicyState} from '../integrations/qiandengji/engine/chat-policy.ts';
import {NumenNearbyJoin} from '../integrations/qiandengji/engine/numen-nearby.ts';
import {MaidState} from '../integrations/qiandengji/engine/maids.ts';

// Fictitious values in the exact published VortexBridge.selfState/status shapes.
const at = '2026-10-28T00:00:00Z';
const profile = { available: true, backend: 'vortex', combat: 'mage', level: 3, xp: 57,
  skillPoints: 2, activeSkill: 'arcane_bolt', mana: { current: 13, max: 40 },
  economy: { available: true, balance: 152.5 } };
const packet = (profession: unknown = profile) => Buffer.from(JSON.stringify({ schemaVersion: 1,
  mana: profile.mana, abilities: [], profession }));
const status = { authority: 'VortexRPG', class: 'mage', level: 3, xp: 57, nextLevelXp: 143,
  mana: 13, maxMana: 40, economy: profile.economy, preview: false };
const line = (value: unknown) => 'MC_RPG ' + JSON.stringify(value);

it('matches the current common skill detail without inventing the absent learned flag', () => {
  const query = QIANDENGJI_SERVER_QUERIES.find(q => q.id === 'skills.info')!;
  const reply = { schemaVersion: 1, id: 'food', name: '饱食术', category: 'recovery',
    command: '/mycli cast food', effect: '恢复 4 点饥饿值和 2.5 点饱和度。', target: '自己',
    mana: 3, cooldownMs: 30000, available: true, common: true, queryOnly: true,
    invocation: { command: '/mycli cast food', kind: 'cast' }, cooldownRemainingMs: 0 };
  expect(query.matchReply(line(reply), ['food'], 'ag_Fixture')).toEqual({data: reply, ok: true});
  expect(query.matchReply(line(reply), ['selfheal'], 'ag_Fixture')).toBeNull();
  expect(query.matchReply(line({...reply,queryOnly:undefined}), ['food'], 'ag_Fixture')).toBeNull();
  expect(query.matchReply(line({id:'food',common:true,available:true,success:true}), ['food'], 'ag_Fixture')).toBeNull();
  expect(reply).not.toHaveProperty('learned');
});

it('retains native learning requirements as bounded facts and changes on a new node without spending points', () => {
  const state = new NativeRpgState(); state.packet('mcagent:state', packet(), at);
  const skills = { available: ['arcane_bolt'], common: ['home'], activeSpell: 'arcane_bolt', skillPoints: 2,
    learnable: [{ id: 'focus', displayName: '专注', requiredLevel: 2, cost: 1 },
      { id: 'nova', requiredLevel: 4, cost: 1, grantedSpellId: 'nova' }] };
  expect(state.chat(line(skills), at)).toBe(true);
  expect(state.brief()).toContain('"id":"focus","name":"专注","requiredLevel":2,"learningPointCost":1');
  expect(state.brief()).toContain('"kind":"passive_attribute_node","levelAndPointsMet":true');
  expect(state.brief()).toContain('"grantsActiveSpell":"nova","levelAndPointsMet":false');
  expect(state.chat(line(skills), '2026-10-28T00:00:01Z')).toBe(false);
  expect(state.chat(line({ ...skills, learnable: [...skills.learnable, { id: 'ward', requiredLevel: 3, cost: 2 }] }), at)).toBe(true);
  expect(state.brief()).toContain('ward');
  // A later point change can mean a purchase/reset; old candidates must not look current.
  state.packet('mcagent:state', packet({ ...profile, skillPoints: 1 }), '2026-10-28T00:00:02Z');
  expect(state.brief()).toContain('学习点 1'); expect(state.brief()).not.toContain('learningPointCost');
});

it('keeps source time and same-class skill detail across telemetry, and clears it on connection/class changes', () => {
  const state = new NativeRpgState(); state.packet('mcagent:state', packet(), at);
  state.chat(line({ available: ['arcane_bolt'], common: [], skillPoints: 2,
    learnable: [{ id: 'focus', cost: 1, requiredLevel: 2 }] }), at);
  state.packet('mcagent:state', packet({ ...profile, xp: 99 }), '2026-10-28T00:01:00Z');
  expect(state.brief()).toContain(`职业技能最近观测 ${at}`);
  expect(state.brief()).toContain('learningPointCost');
  state.packet('mcagent:state', packet({ ...profile, combat: 'ranger' }), '2026-10-28T00:01:01Z');
  expect(state.brief()).not.toContain('learningPointCost'); expect(state.brief()).not.toContain('可用 arcane_bolt');
  state.reset(); expect(state.brief()).toBe('');
});
afterEach(() => vi.restoreAllMocks());

it('reads the private plugin profession envelope, including class, RPG xp, active skill and actual Vault balance', () => {
  expect(readNativeRpgPacket('mcagent:state', packet())).toEqual({ available: true, classId: 'mage', level: 3, xp: 57,
    skillPoints: 2, activeSkill: 'arcane_bolt', mana: profile.mana, economy: profile.economy });
  const state = new NativeRpgState(); expect(state.packet('mcagent:state', packet(), at)).toBe(true);
  expect(state.brief()).toContain('职业 法师'); expect(state.brief()).toContain('RPG战斗等级 3，经验 57');
  expect(state.brief()).toContain('服务端余额 152.5'); expect(state.brief()).toContain('学习点 2');
  expect(state.brief()).toContain('当前准备技能 arcane_bolt');
  expect(state.brief()).toContain('RPG等级与原版经验等级分别记录');
});

it('keeps unavailable economy and loading profiles unknown instead of reusing old values or claiming zero balance', () => {
  const state = new NativeRpgState(); state.packet('mcagent:state', packet(), at);
  state.packet('mcagent:state', packet({ ...profile, economy: { available: false, balance: 0 } }), at);
  expect(state.brief()).toContain('余额未知'); expect(state.brief()).not.toContain('余额 0');
  state.packet('mcagent:state', packet({ available: false, backend: 'vortex' }), at);
  expect(state.brief()).toContain('职业后端未就绪'); expect(state.brief()).not.toContain('法师');
  expect(state.brief()).not.toContain('152.5');
});

it('uses only trusted single-line native JSON shapes, without treating a write result or a player quote as a profile', () => {
  expect(readNativeRpgStatus(status)).toMatchObject({ classId: 'mage', level: 3, economy: { balance: 152.5 } });
  for (const text of ['<Alex> ' + line(status), '[MC 系统] ' + line(status), line(status) + '\n' + line(status),
    'MC_RPG null', 'MC_RPG [1]', 'MC_RPG {broken}', line({ success: true, saved: true })]) {
    const parsed = nativeRpgMessage(text); expect(parsed && readNativeRpgStatus(parsed)).toBeFalsy();
  }
  for (const value of [{ ...status, authority: 'Other' }, { ...status, level: -1 }, { ...status, mana: 100 },
    { ...status, class: 'mage\n/op' }]) expect(readNativeRpgStatus(value)).toBeNull();
  for (const [channel, data] of [['mcviewer:state', packet()], ['mcagent:state', Buffer.from('{')],
    ['mcagent:state', packet({ ...profile, backend: 'legacy' })], ['mcagent:state', Buffer.alloc(65_537)]])
    expect(readNativeRpgPacket(channel, data)).toBeNull();
});

it('coalesces mana/xp updates without event spam, but tracks real class/progression changes and invalidates old connections', () => {
  const state = new NativeRpgState(); state.packet('mcagent:state', packet(), at);
  expect(state.packet('mcagent:state', packet({ ...profile, xp: 59, mana: { current: 20, max: 40 } }), at)).toBe(false);
  expect(state.brief()).toContain('经验 59'); expect(state.brief()).toContain('魔力 20/40');
  expect(state.packet('mcagent:state', packet({ ...profile, level: 4 }), at)).toBe(true);
  state.reset(); expect(state.brief()).toBe(''); expect(state.identity()).toBeNull();
});

it('retains the real unselected-class next step through the compact native facts, without choosing a class', () => {
  const guide = { step: 'class', reason: 'class_required', nextAction: '选择喜欢的职业；基础生存技能已可用',
    nextCommand: '/mycli profession list', verifyCommand: '/mycli profession status',
    queryOnly: true, requiresWorldAction: false, missing: [] };
  const state = new NativeRpgState();
  state.chat(line({ ...status, class: 'none', guide }), at);
  expect(state.identity()).toEqual({ available: true, classId: 'none' });
  expect(state.brief()).toContain('职业 未选职业');
  expect(state.brief()).toContain('class_required');
  expect(state.brief()).toContain('/mycli profession list');
  expect(state.brief()).toContain('未执行');
  expect(state.brief()).toContain('"queryOnly":true');
  // A later packet did not supply that guidance; do not freshen/replay an older suggestion.
  state.packet('mcagent:state', packet(), '2026-10-28T00:00:01Z');
  expect(state.brief()).not.toContain('/mycli profession list');
  state.reset(); expect(state.brief()).toBe('');
});

it('publishes a changed server progression reason even when class, level and balances stayed the same', () => {
  const state = new NativeRpgState();
  const guide = { step: 'skills', reason: 'skill_required', nextAction: '查看当前职业技能',
    nextCommand: '/mycli skills list', queryOnly: true, requiresWorldAction: false, missing: [] };
  expect(state.chat(line({ ...status, guide }), at)).toBe(true);
  expect(state.chat(line({ ...status, guide }), at)).toBe(false);
  expect(state.chat(line({ ...status, guide: { ...guide, reason: 'task_available',
    nextCommand: '/mycli tasks status' } }), at)).toBe(true);
  expect(state.brief()).toContain('/mycli tasks status');
  expect(state.brief()).not.toContain('/mycli skills list');
});

it('ignores malformed or oversized guidance without discarding the real RPG profile', () => {
  for (const guide of [{ nextAction: 'x'.repeat(513) }, { step: 'class', reason: 'class_required',
    nextAction: 'choose\n/op someone', nextCommand: '/op someone' }, ['not a guide']]) {
    const state = new NativeRpgState(); state.chat(line({ ...status, guide }), at);
    expect(state.brief()).toContain('职业 法师');
    expect(state.brief()).not.toContain('/op');
    expect(state.brief().length).toBeLessThan(600);
  }
});

it('leaves absent guidance flags and unmet-requirement data unknown', () => {
  const parsed = readNativeRpgStatus({ ...status, guide: { step: 'skills', reason: 'inspect', nextAction: '核对当前说明' } });
  expect(parsed?.guidance).toEqual({ step: 'skills', reason: 'inspect', nextAction: '核对当前说明',
    queryOnly: null, requiresWorldAction: null, missing: null });
});

it('lets independent read-only clients discover classes and skill requirements without choosing, learning or casting', () => {
  const query = (id: string) => QIANDENGJI_SERVER_QUERIES.find(q => q.id === id)!;
  const fixtures: Array<[string, string[], string, unknown]> = [
    ['profession.list', [], '/mycli profession list --json', { classes: ['knight', 'mage', 'ranger'] }],
    ['profession.status', [], '/mycli profession status --json', { class: 'none', queryOnly: true }],
    ['profession.info', ['mage'], '/mycli profession info mage --json', { id: 'mage', starterSpell: 'arcane_bolt', queryOnly: true }],
    ['skills.info', ['food'], '/mycli skills info food --json', { id: 'food', common: true, available: true, learned: true }],
    ['skills.info', ['arcane_bolt'], '/mycli skills info arcane_bolt --json', { definition: { id: 'arcane_bolt', mana: 4 }, available: true }],
    ['skills.info', ['iron_body'], '/mycli skills info iron_body --json', { skill: { id: 'iron_body', cost: 2 }, learned: false, queryOnly: true }],
    ['skills.info', ['iron_skin'], '/mycli skills info iron_skin --json', { talent: { id: 'iron_skin', cost: 1 }, learned: false, queryOnly: true }],
  ];
  for (const [id, args, command, value] of fixtures) {
    const definition = query(id); expect(definition.command(args)).toBe(command);
    expect(definition.matchReply(line(value), args, 'ag_Fixture')).toEqual({ data: value, ok: true });
    expect(definition.matchReply(line({ success: true, saved: true }), args, 'ag_Fixture')).toBeNull();
    expect(definition.matchReply(line(value), args, '')).toBeNull();
    expect(definition.command([...args, 'choose'])).toBeNull();
    if (args.length) expect(definition.matchReply(line(value), ['different_id'], 'ag_Fixture')).toBeNull();
  }
  for (const id of ['profession.info', 'skills.info']) for (const args of [['mage\n/op'], ['mage;op'], ['mage', 'learn'], ['--json']]) {
    expect(query(id).command(args)).toBeNull();
  }
  expect(query('profession.status').matchReply(line(status), [], 'ag_Fixture')).toBeNull();
  expect(query('profession.list').matchReply(line({ classes: ['mage\n/op'] }), [], 'ag_Fixture')).toBeNull();
});

it('reads the native profile before the skill list once per live spawn and ignores obsolete connection timers', async () => {
  vi.useFakeTimers();
  try {
    vi.spyOn(TacticalMinecraftWorld.prototype as any, 'extensionSpawn').mockImplementation(() => {});
    const engine = Object.assign(Object.create(QiandengjiEngine.prototype), { trialSearch: new TrialSearchState(), occupiedSites: new OccupiedSiteTracker() }) as any;
    const bot = { chat: vi.fn() };
    Object.assign(engine, { bridge: { bot, connected:true }, connectionGeneration: 1, shuttingDown: false, nativeRpg:new NativeRpgState(),
      extensionRespawn: vi.fn(), diag: { write: vi.fn() } });
    engine.extensionSpawn(bot); await vi.advanceTimersByTimeAsync(1500);
    expect(bot.chat.mock.calls.map((x: unknown[]) => x[0])).toEqual(['/mycli status --json', '/mycli skills mine --json']);
    vi.advanceTimersByTime(30000); expect(bot.chat).toHaveBeenCalledTimes(2);
    engine.nativeRpg.packet('mcagent:state',packet(),at);
    engine.extensionSpawn(bot);await vi.advanceTimersByTimeAsync(1500);
    expect(bot.chat.mock.calls.slice(-3).map((x:unknown[])=>x[0])).toEqual(['/mycli status --json','/mycli skills mine --json','/mycli skills tree --json']);
    engine.extensionSpawn(bot); engine.connectionGeneration = 2; await vi.advanceTimersByTimeAsync(1500);
    expect(bot.chat).toHaveBeenCalledTimes(5);
    expect(engine.diag.write).not.toHaveBeenCalled();
  } finally { vi.useRealTimers(); }
});

it('reads the private journal once per ready connection without retries, not on every spawn',async()=>{
  vi.useFakeTimers();
  try {
    vi.spyOn(TacticalMinecraftWorld.prototype as any,'extensionSpawn').mockImplementation(()=>{});
    const bot={chat:vi.fn(),player:{uuid:'00000000-0000-4000-8000-000000000002'}};
    const query=vi.fn().mockResolvedValue({failed:true,text:'busy'});
    const engine=Object.assign(Object.create(QiandengjiEngine.prototype),{bridge:{bot,connected:true,connectionState:{ready:true}},
      connectionGeneration:1,nativeRpg:new NativeRpgState(),trialSearch:new TrialSearchState(),queryServer:query,
      extensionRespawn:vi.fn(),diag:{write:vi.fn()}});
    for(let i=0;i<2;i++){engine.extensionSpawn(bot);await vi.advanceTimersByTimeAsync(30000);}
    expect(query).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith({query:'journal',arguments:[]});
    engine.connectionGeneration++;
    engine.extensionSpawn(bot);
    engine.connectionGeneration++;
    await vi.advanceTimersByTimeAsync(30000);
    expect(query).toHaveBeenCalledTimes(1);
    engine.extensionSpawn(bot);
    await vi.advanceTimersByTimeAsync(30000);
    expect(query).toHaveBeenCalledTimes(2);
  } finally {vi.useRealTimers();}
});

it('uses the latest learning-point observation without carrying a prior class skill list into another class', () => {
  const state = new NativeRpgState(); state.packet('mcagent:state', packet(), at);
  const skills = { available: ['arcane_bolt'], common: ['home'], learnable: [{ id: 'frost_bolt', cost: 2, requiredLevel: 3 }], skillPoints: 1 };
  state.chat(line(skills), at); expect(state.brief()).toContain('学习点 1');
  state.packet('mcagent:state', packet({ ...profile, skillPoints: 3 }), at); expect(state.brief()).toContain('学习点 3');
  state.chat(line({ ...status, class: 'ranger' }), at); expect(state.brief()).not.toContain('学习点 3');
  expect(state.brief()).not.toContain('当前准备技能 arcane_bolt');
  const catalog = new SkillCatalog('fixture:25565');
  catalog.noteNativeProfile({ available: true, classId: 'mage' });
  catalog.observe('[MC 系统] ' + line(skills), at); expect(catalog.discoveryIndex()).toContain('原生技能现读');
  catalog.noteNativeProfile({ available: true, classId: 'ranger' }); expect(catalog.discoveryIndex()).toContain('待核验');
  expect(catalog.readout('arcane_bolt')).toContain('历史');
});

it('adds an independent native skills query, preserves full server detail, and cannot spend points or choose a class', () => {
  const query = (name: string) => QIANDENGJI_SERVER_QUERIES.find(x => x.id === name)!;
  expect(query('status').command([])).toBe('/mycli status --json');
  expect(query('status').matchReply(line(status), [], 'ag_Fixture')).toEqual({ data: status, ok: true });
  const skills = { available: ['arcane_bolt'], common: ['home'], learnable: [{ id: 'frost_bolt', cost: 2, requiredLevel: 3 }], skillPoints: 1 };
  expect(query('skills.status').command([])).toBe('/mycli skills mine --json');
  expect(query('skills.status').matchReply(line(skills), [], 'ag_Fixture')).toEqual({ data: skills, ok: true });
  expect(query('status').matchReply(line(skills), [], 'ag_Fixture')).toBeNull();
  expect(query('skills.status').matchReply(line(status), [], 'ag_Fixture')).toBeNull();
  expect(query('skills.status').matchReply(line(skills), [], '')).toBeNull();
  for (const args of [['choose', 'mage'], ['learn', 'arcane_bolt'], ['--json'], ['']]) expect(query('skills.status').command(args)).toBeNull();
});

it('binds the official current profession envelope to the body UUID without treating no class as a missing reply', () => {
  const subjectUuid = '21485f8a-0ce7-4426-92a6-32262d715656';
  const query = qiandengjiServerQueriesForPlayer(subjectUuid).find(item => item.id === 'profession.status')!;
  const profession = { queryOnly: true, readOnly: true, backend: 'vortex', authority: 'VortexRPG', available: true,
    loading: false, classSelected: false, class: 'none', classId: '', reason: 'class_required', subjectUuid,
    level: 1, skills: [], nextCommand: '/mycli profession list' };
  const reply = (value: unknown) => 'MC_PROFESSION ' + JSON.stringify(value);
  expect(query.matchReply(reply(profession), [], 'ag_Fixture')).toEqual({ ok: true, data: profession });
  expect(query.matchReply(reply({ ...profession, subjectUuid: '08a74786-6468-479f-aaac-e06cc3cb2804' }), [], 'ag_Fixture')).toBeNull();
  expect(query.matchReply(reply({ ...profession, readOnly: false }), [], 'ag_Fixture')).toBeNull();
  expect(query.matchReply(reply({ ...profession, classSelected: true }), [], 'ag_Fixture')).toBeNull();
});

it('keeps the official basic skills journal page out of current spell eligibility', () => {
  const page = { schemaVersion: 1, type: 'basic_skills', readOnly: true, filter: 'skills', page: 1, pages: 6, pageSize: 7, total: 36,
    items: [{ itemId: 'basic_skill:travel', group: 'skills', sourceSystem: 'basic_skill', sourceId: 'travel' }],
    groups: ['guild', 'skills'], refreshCommand: '/mycli skills 1', nextCommand: '/mycli skills 2' };
  expect(QIANDENGJI_SERVER_QUERIES.find(item => item.id === 'skills.status')?.matchReply(line(page), [], 'ag_Fixture')).toBeNull();
  const state = new NativeRpgState();
  expect(state.chat(line(page), at)).toBe(false);
  expect(state.hasCurrentSkills()).toBe(false);
});

it('projects actual plugin/CLI data through the engine facts and emits only a piggyback observation', () => {
  const engine = Object.assign(Object.create(QiandengjiEngine.prototype), { trialSearch: new TrialSearchState(), occupiedSites: new OccupiedSiteTracker() }) as any;
  engine.combatSpells = { noteTargetFeedback: vi.fn() };
  engine.nativeRpg = new NativeRpgState(); engine.chatPolicy = new ChatPolicyState(); engine.maids = new MaidState(); engine.observedCommands = { note: vi.fn() }; engine.emit = vi.fn();
  vi.spyOn(TacticalMinecraftWorld.prototype, 'requestFacts').mockReturnValue({ text: '原版经验94级，饥饿8', parts: [{ key: 'status', text: '原版经验94级，饥饿8' }], snapshotTypes: [] });
  engine.extensionServerFeedback(line({ ...status, guide: { step: 'skills', reason: 'skill_required',
    nextAction: '查看本人职业技能', nextCommand: '/mycli skills list', queryOnly: true,
    requiresWorldAction: false, missing: [] } }));
  expect(engine.emit).toHaveBeenCalledWith('minecraft.event', expect.stringContaining('职业 法师'), false,
    { trigger: 'piggyback', meta: { nativeRpgObservation: true, nativeRpgProfile: { available: true, classId: 'mage' } } });
  const facts = engine.requestFacts(); expect(facts.text).toContain('原版经验94级'); expect(facts.text).toContain('RPG战斗等级 3');
  expect(facts.parts.at(-1).key).toBe('nativeRpg');
  expect(facts.parts.at(-1).text).toContain('/mycli skills list');
});

it('reads a real custom_payload event before the viewer projection can drop profession fields, and ignores a replaced bot', () => {
  const engine = Object.assign(Object.create(QiandengjiEngine.prototype), { trialSearch: new TrialSearchState(), occupiedSites: new OccupiedSiteTracker() }) as any;
  const bot = Object.assign(new EventEmitter(), { _client: Object.assign(new EventEmitter(),{uuid:'11111111-1111-4111-8111-111111111111',write:vi.fn()}) });
  engine.numenNearby = new NumenNearbyJoin(() => null);
  engine.nativeRpg = new NativeRpgState(); engine.chatPolicy = new ChatPolicyState(); engine.maids = new MaidState(); engine.maidWrites = new Map(); engine.observedCommands = { clear() {} }; engine.bridge = { bot };
  engine.combatSpells = { noteMana: vi.fn(), noteAbilities: vi.fn(), hasAbility: () => false };
  engine.emit = vi.fn(); engine.attachExtension(bot);
  bot._client.emit('custom_payload', { channel: 'mcagent:state', data: packet() });
  expect(engine.nativeRpg.brief()).toContain('服务端余额 152.5');
  expect(engine.combatSpells.noteMana).toHaveBeenCalledWith(13);
  expect(engine.emit).toHaveBeenCalledTimes(1);
  engine.bridge = { bot: {} };
  bot._client.emit('custom_payload', { channel: 'mcagent:state', data: packet({ ...profile, combat: 'ranger', level: 99 }) });
  expect(engine.nativeRpg.brief()).toContain('法师'); expect(engine.nativeRpg.brief()).not.toContain('RPG战斗等级 99');
  expect(engine.emit).toHaveBeenCalledTimes(1);
});

it('keeps legacy spell advice historical as soon as the native backend is seen, before its skill response arrives', () => {
  const catalog = new SkillCatalog('fixture:25565');
  const old = { id: 'give', name: '造物术', category: 'utility', mana: 4, cooldownMs: 0, command: '/mycli cast give <item>' };
  catalog.observe('[MC 系统] MC_SPELL_ITEM ' + JSON.stringify(old), at);
  catalog.noteNativeProfile({ available: true, classId: 'none' });
  expect(catalog.compactIndex()).toContain('待同步'); expect(catalog.discoveryOptions()).toEqual([]);
  catalog.observe('[MC 系统] MC_SPELL_ITEM ' + JSON.stringify(old), at);
  expect(catalog.currentCommandFor('give')).toBeNull(); expect(catalog.readout('give')).toContain('旧 MC_SPELL 历史');
});

it('distinguishes the early unbound command reading from the first world sample; retains alerts',()=>{
  for(const guide of [undefined, {step:'survival',reason:'low_health',nextAction:'检查实况',queryOnly:true}]){
    const state=new NativeRpgState();
    expect(state.chat(line({...status,guide}),at)).toBe(true);
    const before=state.brief();
    const view=nativeStateView(before)!;
    expect(view.unboundText).toContain('世界未确认');
    expect(view.unboundText).not.toMatch(/等级3|职业 法师|余额152|\[RPG /);
    expect(view.text).toContain('[RPG MC_RPG status '+at+']');
    expect(view.text).toContain('余额152.5');
    if(guide)expect(view.unboundText).toContain(before.split('\n').at(-1)!);
    expect(state.brief()).toBe(before);
    for(const other of [before+'\n外部补充',before.replace('；魔力','；新条件；魔力'),
        before.replace('[职业成长] ','[未知] '),before.replace('RPG战斗等级','未识别'),before+'\r']) {
      expect(nativeStateView(other)?.unboundText).toBeUndefined();
    }
  }
});

it('keeps the guidance but defers a status poll carrying the same class packet during login',()=>{
  // The two transports can arrive in either order. The second event retains
  // the first packet's ready spell and ability list with its *own* timestamp.
  for(const size of [-1,0,3,12,13,48]){
    const abilities=size<0?undefined:Array.from({length:size},(_,i)=>({id:'skill_'+i}));
    const state=new NativeRpgState();
    expect(state.packet('mcagent:state',packet({...profile,abilities}),at)).toBe(true);
    const next='2026-10-28T00:00:00.017Z';
    const guide={step:'survival',reason:'hungry',nextAction:'核实现场',queryOnly:true};
    expect(state.chat(line({...status,guide}),next)).toBe(true);
    const sample=state.brief(), view=nativeStateView(sample)!;
    expect(view.unboundText).toContain('世界未确认');
    expect(view.unboundText).toContain('MC_RPG status '+next);
    expect(view.unboundText).toContain(sample.split('\n').at(-1)!);
    expect(view.unboundText).not.toMatch(/\[RPG |学习点|职业技能现读|arcane_bolt/);
    expect(view.text).toContain('准备 arcane_bolt');
    if(size>=0){
      expect(sample).toContain('职业技能现读] mcagent:state.profession '+at);
      for(const other of [
        sample.replace(at,'bad-time'),
        sample.replace(at,'2026-10-28T00:00:01Z'),
        sample.replace('职业可用：','职业可用：?'),
        sample.replace('职业可用：','职业可用：skill_0、未识别；'),
        sample.replace('职业技能现读','新状态'),
        sample.replace('职业可用：','职业可用：x\n额外消息'),
        sample.replace('通用/可学习清单尚未读取','其他规则'),
        sample.replace('技能 arcane_bolt','技能 arcane_bolt；另有约束'),
        sample+'\n[额外消息] 不可裁剪',
      ]){
        expect(other).not.toEqual(sample);
        expect(nativeStateView(other)?.unboundText).toBeUndefined();
      }
    }
    expect(state.brief()).toBe(sample);
  }
});

it('never hides an unavailable class, a preview or skill details for a previous identity',()=>{
  const state=new NativeRpgState();
  state.packet('mcagent:state',packet({...profile,abilities:[{id:'first'}]}),at);
  state.chat(line({...status,class:'knight',preview:true}),at);
  const sample=state.brief();
  expect(sample).toContain('服务端标记预览');
  expect(sample).not.toContain('first');
  expect(nativeStateView(sample)?.unboundText).toBeUndefined();
  state.packet('mcagent:state',packet({available:false,backend:'vortex'}),at);
  expect(nativeStateView(state.brief())?.unboundText).toBeUndefined();
});
