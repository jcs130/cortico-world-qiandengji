import assert from 'node:assert/strict';
import test from 'node:test';
import type { EventEnvelope } from 'agent-mc-world/client';
import { ANALYSIS, CHAT_INTENT, CHAT_REPLY, currentScene, currentSceneParts, sceneFooting, formatSceneUpdate, EVIDENCE, MEMORY, minecraftObservation, OBSERVATION, passiveAmbient, scopedPlayerPresence, SYSTEM, takeNearbyGreeting } from '../src/observation.ts';


const now = '2026-11-30T06:00:00.000Z';
function event(type: string, extra: Partial<EventEnvelope> = {}): EventEnvelope {
  return { type, ts: now, source: 'minecraft', origin: 'external', cursor: 1, run: 'current',
    text: 'Scene cue.', contextDelivery: 'deliver', ...extra };
}

test('native day and threat cues preserve the decision wake; routine deltas piggyback', () => {
  assert.deepEqual(minecraftObservation(event('minecraft.event', { text: 'The sun set.', trigger: 'flush' })),
    { type: OBSERVATION, text: 'The sun set.', trigger: 'flush' });
  assert.equal(minecraftObservation(event('minecraft.world', { trigger: 'piggyback' }))?.trigger, 'piggyback');
  assert.equal(minecraftObservation(event('minecraft.enter'))?.trigger, 'debounce');
  assert.equal(minecraftObservation(event('minecraft.event', { text: 'x'.repeat(1600) }))?.text.length, 1000);
});

test('native presence carries only a matching game account and fresh, scoped observations', () => {
  const at = Date.parse(now);
  const scene = { scope: { scope: 'mc:fixture', scopeLabel: 'Sandbox', world: 'minecraft:world_new' }, nowMs: at + 100, sampledAtMs: at };
  const native = { schemaVersion: 1, kind: 'close', playerName: 'FixtureUser', visible: true, close: true,
    distance: 0.3, entityId: 2415039, direction: 'southeast', aliases: ['Not verified here'] };
  const present = event('minecraft.event', { senderKey: 'FixtureUser', meta: {
    uname: 'FixtureUser', socialScope: 'minecraft-server', minecraftPlayerObservation: native,
  } });
  assert.deepEqual(scopedPlayerPresence(present, scene), {
    account: 'FixtureUser', kind: 'close', visible: true, close: true, distance: 0.3,
  });
  assert.equal(scopedPlayerPresence({ ...present, senderKey: 'OtherUser' }, scene), 'drop');
  assert.equal(scopedPlayerPresence({ ...present, origin: 'internal' }, scene), 'drop');
  assert.equal(scopedPlayerPresence({ ...present, type: 'minecraft.chat' }, scene), null);
  assert.equal(scopedPlayerPresence({ ...present, ts: new Date(at - 10_001).toISOString() }, scene), 'drop');
  assert.equal(scopedPlayerPresence(present, { ...scene, sampledAtMs: at - 3000 }), null);
  assert.equal(scopedPlayerPresence(present, { ...scene, scope: { ...scene.scope, world: undefined } }), null);
  assert.equal(scopedPlayerPresence(present, { ...scene, transition: { key: 'minecraft:world_new', at: at + 20 } }), 'drop');
  assert.equal(scopedPlayerPresence(present, { ...scene, transition: { key: 'minecraft:overworld', at } }), 'drop');

  const hidden = { ...present, meta: { ...present.meta, minecraftPlayerObservation: {
    ...native, kind: 'visible', visible: false, distance: null,
  } } };
  const hiddenPresence = scopedPlayerPresence(hidden, scene);
  assert.ok(hiddenPresence && hiddenPresence !== 'drop');
  assert.equal(hiddenPresence.distance, null);
  assert.equal(takeNearbyGreeting(hiddenPresence, scene.scope, scene.nowMs, new Map()), false);
});

test('archived, private transport and high-frequency progress stay out of the observation bridge', () => {
  assert.equal(minecraftObservation(event('minecraft.event', { contextDelivery: 'archive-only' })), null);
  for (const type of ['minecraft.chat', 'minecraft.voice', 'minecraft.task.progress', 'minecraft.memory']) {
    assert.equal(minecraftObservation(event(type)), null);
  }
  assert.equal(minecraftObservation(event('minecraft.memory', {
    meta: { gamePlayerMemory: { playerName: 'Alex', entries: [] } },
  })), null);
  const matched = { protocol: 'agent-mc/player-memory/v1', localOnly: true, historical: true, currentWorldVerified: false,
    playerName: 'Alex', entries: [{ id: 'note-1', revision: 1, summary: 'Helped build base' }] };
  assert.deepEqual(minecraftObservation(event('minecraft.memory', {
    text: '[游戏玩家历史] 账号 Alex ...',
    meta: { gamePlayerMemory: matched },
  })), {
    type: MEMORY,
    text: '[游戏玩家历史] 账号 Alex ...',
    trigger: 'piggyback',
    meta: { gamePlayerMemory: matched },
  });
  assert.equal(minecraftObservation(event('minecraft.memory', {
    meta: { gamePlayerMemory: { ...matched, localOnly: false } },
  })), null);
});

test('server command feedback stays available as a system event without waking a conversation', () => {
  const notice = { text: 'Server: home position has been saved.', trigger: 'flush' as const, senderKey: 'minecraft',
    meta: { channel: 'system' } };
  assert.deepEqual(minecraftObservation(event('minecraft.chat', notice)),
    { type: SYSTEM, text: notice.text, trigger: 'piggyback' });
  assert.equal(minecraftObservation(event('minecraft.chat', { ...notice, text: '/login example-secret' })), null);
  assert.equal(minecraftObservation(event('minecraft.chat', { ...notice, meta: { channel: 'whisper' } })), null);
});

test('project readings belong to one native terminal and never forward private scope', () => {
  const projectReceipt = { task:'run:7', reference:{slot:2,revision:9,step:3,scope:{account:'secret'}},
    measurement:{matched:32,total:50,delta:2}, conflicts:[{at:[1,2,3],actual:'secret'}, {at:[1,'secret',3]}] };
  const read = (id:string) => minecraftObservation(event('minecraft.task', { execution:{
    id, kind:'task', phase:'partial', terminal:true, goalCompleted:false }, meta:{projectReceipt} }))!;
  const result = read('run:7');
  assert.deepEqual(JSON.parse(result.text).project,{slot:2,revision:9,step:3,
    measured:{matched:32,total:50,delta:2}, conflicts:[[1,2,3]]});
  assert.doesNotMatch(JSON.stringify(result),/secret/u);
  assert.equal(JSON.parse(read('run:8').text).project,undefined);
});

test('direct native action terminals retain the original wake and omit raw commands', () => {
  const execution: NonNullable<EventEnvelope['execution']> = {
    kind: 'task', id: 'run:7', phase: 'completed', terminal: true, goalCompleted: false,
    evidence: { steps: [{ skill: 'chat', outcome: 'ok', detail: { text: 'private contents' } }], receipt: 'Old raw text' },
  };
  const result = minecraftObservation(event('minecraft.task', { execution, text: 'Raw command or private text.', trigger: 'flush' }));
  assert.deepEqual(result, { type: EVIDENCE,
    text: JSON.stringify({ id: 'run:7', kind: 'task', phase: 'completed', steps: [{ skill: 'chat', outcome: 'ok' }] }),
    meta: { execution: { id: 'run:7', kind: 'task', phase: 'completed', terminal: true,
      goalCompleted: false, evidence: { steps: [{ skill: 'chat', outcome: 'ok' }] } } },
    trigger: 'flush' });
  assert.equal(minecraftObservation(event('minecraft.task', { execution: { ...execution, terminal: false } })), null);
  assert.equal(minecraftObservation(event('minecraft.task', { text: 'Body recovered.', trigger: 'flush' }))?.trigger, 'flush');
  assert.equal(minecraftObservation(event('minecraft.task', { trigger: 'piggyback', execution: { ...execution, phase: 'cancelled' } }))?.trigger, 'piggyback');
  assert.equal(minecraftObservation(event('minecraft.event', { text: '/login synthetic-test-secret' })), null);
  const blocked = minecraftObservation(event('minecraft.task', { execution: {
    ...execution, phase: 'blocked', evidence: { steps: [{ skill: 'goto', outcome: 'blocked', decision: { reason: 'no_route' },
      detail: { text: 'x'.repeat(240) } }] },
  } }));
  assert.equal(blocked?.trigger, 'flush');
  assert.equal(JSON.parse(blocked?.text ?? '{}').steps[0].reason, 'no_route');
  assert.equal(JSON.parse(blocked?.text ?? '{}').steps[0].detail.length, 120);
});

test('a cut through an SDK argument example keeps the complete correction within a bounded exception',()=>{
  const show=(text:string,skill='use',outcome='fail')=>{
    const result=minecraftObservation(event('minecraft.task',{execution:{
      kind:'task',id:'run:14',terminal:true,phase:'blocked',goalCompleted:false,
      evidence:{steps:[{skill,outcome,detail:{text}}]},
    }}));
    return JSON.parse(result?.text??'{}').steps[0].detail;
  };
  const body='x'.repeat(88)+' {"skill":"use","target":"player","entityId":72}';
  assert.equal(show(body),body);
  assert.equal(show(body,'use','ok').length,120);
  assert.equal(show(body+' other').length,120);
  // The cap falls immediately after a space. Keep all meaningful text,
  // without whitespace before the ellipsis or the rest of the prose.
  const prose=body.replace('player','some prose');
  assert.equal(show(prose),prose.slice(0,119).trimEnd()+'…');
  assert.equal(show('x'.repeat(118)+'🧩more'),'x'.repeat(118)+'…');
  assert.equal(show('z'.repeat(108)+body).length,120);
  assert.equal(show(body,'command'),undefined);
  assert.equal(show('/login not-a-credential '+body),undefined);
});

test('only a native observed-effect boolean projection reaches terminal evidence metadata', () => {
  const summary = { skill: 'goto', outcome: 'fail', reason: 'pathfinder-no-path', detail: 'No confirmed route' };
  const privateMarker = 'PRIVATE-RAW-COMMAND-OR-SERVER-TEXT';
  const input: NonNullable<EventEnvelope['execution']> = {
    kind: 'task', id: 'run:42', phase: 'blocked', terminal: true, goalCompleted: false,
    evidence: { receipt: privateMarker, steps: [{
      skill: 'goto', outcome: 'fail', decision: { reason: summary.reason }, detail: { text: summary.detail },
      code: privateMarker, observedEffect: {
        schema: 'agent-mc-observed-effect/v1',
        changed: { target: null, inventory: true, position: false, window: privateMarker, health: true },
        at: [231, 50, -592], before: { inventory: { [privateMarker]: 1 } }, after: { target: privateMarker },
      },
    }, {
      skill: 'command', outcome: 'ok', detail: { text: '/login ' + privateMarker },
      observedEffect: { schema: 'arbitrary', changed: { position: true } },
    }] },
  };
  const result = minecraftObservation(event('minecraft.task', { execution: input, text: privateMarker }));
  const command = { skill: 'command', outcome: 'ok' };
  assert.equal(result?.text, JSON.stringify({ id: input.id, kind: input.kind, phase: input.phase, steps: [summary, command] }));
  assert.deepEqual(result?.meta?.execution, { id: input.id, kind: input.kind, phase: input.phase, terminal: true,
    goalCompleted: false, evidence: {
      steps: [{ ...summary, observedEffect: { changed: { inventory: true, position: false } } }, command],
    },
  });
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE-RAW-COMMAND-OR-SERVER-TEXT|231|-592|health/u);
});

test('preserves native task speech visibility without spreading arbitrary metadata', () => {
  const execution: NonNullable<EventEnvelope['execution']> = {
    kind: 'task', id: 'run:51', phase: 'completed', terminal: true, goalCompleted: false,
    evidence: { steps: [{ skill: 'collect', outcome: 'ok' }] },
  };
  const meta = {
    taskPhase: 'bad-phase', taskSpeechVisibility: 'silent', taskSkills: ['collect', '/login synthetic-test-secret'],
    internalActionReceipt: true, secret: 'synthetic-test-secret',
  };
  const projected = minecraftObservation(event('minecraft.task', { execution, meta, trigger: 'piggyback' }));
  assert.deepEqual(projected?.meta, {
    execution, taskPhase: 'completed', taskSpeechVisibility: 'silent', taskSkills: ['collect'], internalActionReceipt: true,
  });
  assert.equal(projected?.trigger, 'piggyback');
  assert.doesNotMatch(JSON.stringify(projected), /synthetic-test-secret/u);
  assert.equal(minecraftObservation(event('minecraft.event', { execution, meta }))?.meta?.taskSpeechVisibility, undefined);
});

test('death and method terminals stay connected to original execution IDs', () => {
  const execution = { kind: 'observation', id: 'death:2', phase: 'completed', terminal: true, goalCompleted: false,
    evidence: { outcome: 'death', localId: 9 } } as const;
  assert.deepEqual(minecraftObservation(event('minecraft.event', { execution }))?.meta?.execution,
    { ...execution, evidence: { ...execution.evidence, steps: [] } });
  assert.equal(minecraftObservation(event('minecraft.method', { execution: { ...execution, id: 'method:2', kind: 'method' } }))?.type, EVIDENCE);
});

test('background analysis retains its scoped terminal identity without resubmitting work', () => {
  const result = minecraftObservation(event('minecraft.analysis', {
    text: 'evidence from the requested photograph', trigger: 'debounce',
    meta: { analysis: { jobId: 'analysis-1', kind: 'view', status: 'completed', scope: 'internal evidence scope' } },
  }));
  assert.deepEqual(result, { type: ANALYSIS, trigger: 'debounce', text: 'evidence from the requested photograph',
    meta: { analysis: { jobId: 'analysis-1', kind: 'view', status: 'completed' } } });
});

test('scoped game requests reach the main loop, while a handled reply never wakes another conversation', () => {
  const meta = { gameChatBatchId: 'chat-1', channel: 'nearby', uname: 'FixtureUser', deliveryWorldKey: 'minecraft:overworld' };
  const intent = event('minecraft.chat.intent', { senderKey: 'FixtureUser', text: 'Can you bring a bed?', meta });
  assert.deepEqual(minecraftObservation(intent), { type: CHAT_INTENT, origin: 'external', senderKey: 'FixtureUser',
    text: intent.text, trigger: 'flush', meta });
  const sent = event('minecraft.chat.reply', { text: 'Answered in game.', meta });
  assert.deepEqual(minecraftObservation(sent), { type: CHAT_REPLY, text: 'Answered in game.', trigger: 'piggyback', meta });
  assert.deepEqual(minecraftObservation({ ...sent, contextDelivery: 'archive-only' }), {
    type: CHAT_REPLY, text: 'Answered in game.', trigger: 'piggyback', meta, deliver: false,
  });
});

test('the current scene uses bounded present-tense facts and leaves historical notes to their own tools', () => {
  const nowMs = Date.parse(now);
  assert.equal(currentScene(null, nowMs), null);
  const scene = { text: 'everything', snapshotTypes: [], decision: { sampledAtMs: nowMs, state: {} }, parts: [
    { key: 'lastTask', text: 'old receipt' }, { key: 'place', text: 'fresh position' },
    { key: 'carriedInventory', text: 'complete backpack' }, { key: 'body', text: 'fresh vitals' },
    { key: 'explorationPulse', text: '探索脉冲: 当前坐标距上次营地探索 260m' },
  ] };
  assert.equal(currentScene(scene, nowMs), 'fresh position\nfresh vitals\n探索脉冲: 当前坐标距上次营地探索 260m');
  assert.equal(currentScene(scene, nowMs + 1), null, 'Earlier daylight readings cannot follow a new night cue');
});

test('formatSceneUpdate emits full anchor initially, skips unchanged snapshots, and emits incremental deltas', () => {
  const p1 = { place: '雪林 (10, 64, 20)', clock: '白天', body: '生命 20/20', queue: '空闲' };
  const first = formatSceneUpdate('minecraft:world_new', p1, undefined, 1_000);
  assert.equal(first?.header, '[当前现场]');
  assert.equal(first?.text, '雪林 (10, 64, 20)\n白天\n生命 20/20\n空闲');

  // Identical snapshot within anchor interval is skipped completely
  assert.equal(formatSceneUpdate('minecraft:world_new', { ...p1 }, first?.next, 15_000), null);

  // Only changed parts are emitted as incremental delta
  const p2 = { ...p1, clock: '黄昏', queue: '执行 goto' };
  const delta = formatSceneUpdate('minecraft:world_new', p2, first?.next, 30_000);
  assert.equal(delta?.header, '[当前现场·变化]');
  assert.equal(delta?.text, '黄昏\n执行 goto');

  // World transition or fullIntervalMs elapsed forces a fresh full anchor
  const periodic = formatSceneUpdate('minecraft:world_new', p2, delta?.next, 1_000 + 180_000);
  assert.equal(periodic?.header, '[当前现场]');
  assert.equal(periodic?.text, '雪林 (10, 64, 20)\n黄昏\n生命 20/20\n执行 goto');

  const switched = formatSceneUpdate('minecraft:overworld', p2, periodic?.next, 1_000 + 190_000);
  assert.equal(switched?.header, '[当前现场]');

  const parts = currentSceneParts({ text: '', snapshotTypes: [], decision: { sampledAtMs: 1_000, state: {} }, parts: [
    { key: 'place', text: 'A' }, { key: 'lastTask', text: 'ignored' }, { key: 'queue', text: 'B' },
  ] }, 1_000);
  assert.deepEqual(parts, { place: 'A', queue: 'B' });
});

test('registered goals survive handoff as bounded intentions, clear on removal and do not repeat per poll', () => {
  const read = (text:string) => currentSceneParts({ text:'', snapshotTypes:[], decision:{sampledAtMs:1000,state:{}},
    parts:[{key:'place',text:'camp'},{key:'goals',text}] },1000)!;
  const parts = read('目标:#1 v4 ' + 'explore '.repeat(100));
  assert.match(parts.goals,/登记意图.*#1 v4/u);
  assert.ok(parts.goals.length <= 520);
  const first = formatSceneUpdate('a',parts,undefined,1000)!;
  assert.equal(formatSceneUpdate('a',parts,first.next,2000),null);
  assert.match(formatSceneUpdate('a',read('目标:0 条'),first.next,3000)!.text,/失效.*goals/u);
  assert.equal(read('/login secret').goals,undefined);
});

test('fresh missing fields expire once and can reappear, stale samples cannot clear facts', () => {
  const facts = { text: '', snapshotTypes: [], decision: { sampledAtMs: 1000, state: {} }, parts: [] };
  assert.equal(currentSceneParts(facts, 1001), null);
  assert.deepEqual(currentSceneParts(facts, 1000), {});
  assert.equal(currentScene(facts, 1000), null);
  assert.equal(formatSceneUpdate('a', {}, undefined, 0), null);
  const first = formatSceneUpdate('a', { place: 'camp', queue: 'busy' }, undefined, 0)!;
  const delta = formatSceneUpdate('a', { place: 'camp' }, first.next, 1)!;
  assert.match(delta.text, /失效.*queue/);
  assert.equal(formatSceneUpdate('a', { place: 'camp' }, delta.next, 2), null);
  const restored = formatSceneUpdate('a', first.next.parts, delta.next, 3)!;
  assert.equal(restored.text, 'busy');
  const empty = formatSceneUpdate('a', {}, restored.next, 180001)!;
  assert.match(empty.text, /失效.*place.*queue/);
  assert.equal(formatSceneUpdate('a', {}, empty.next, 360002), null);
});

test('goal intent is a bounded scene partition that only appears in changed deltas or a fresh baseline', () => {
  const scene = (goal: string, sampledAtMs = 1_000) => currentSceneParts({ text: '', snapshotTypes: [],
    decision: { sampledAtMs, state: {} }, parts: [
      { key: 'goals', text: goal }, { key: 'lastTask', text: 'Old acceptance is not progress' },
    ] }, 1_000);
  const goal = '目标:#2 v1 找回矿道[里程碑:0/2;下一步:回到入口]';
  const revised = '目标:#2 v2 找回矿道[里程碑:1/2;下一步:确认旧矿道是否可通行]';
  const first = formatSceneUpdate('minecraft:world_new', scene(goal)!, undefined, 1000)!;
  assert.equal(first.text, '登记意图，进度待核对，变化时用 mc_goal 订正。' + goal);
  assert.equal(formatSceneUpdate('minecraft:world_new', scene(goal)!, first.next, 12000), null);
  const delta = formatSceneUpdate('minecraft:world_new', scene(revised)!, first.next, 13000)!;
  assert.equal(delta.header, '[当前现场·变化]');
  assert.equal(delta.text, '登记意图，进度待核对，变化时用 mc_goal 订正。' + revised);
  assert.equal(formatSceneUpdate('minecraft:world_new', scene(revised)!, delta.next, 14000, { forceFull: true })?.text, delta.text);
  assert.equal(scene(goal, 999), null);
  assert.equal(scene('目标:' + '长'.repeat(600))?.goals.length, 520);
  const other = formatSceneUpdate('minecraft:overworld', { place: '主世界', ...scene('目标:0 条(5 格全空,用 mc_goal 挂)') }, delta.next, 15000)!;
  assert.equal(other.header, '[当前现场]');
  assert.doesNotMatch(other.text, /找回矿道|里程碑/u);
});

test('travel options expire when the boat leaves scope, including on a forced baseline', () => {
  const scene = (boat?: string) => currentSceneParts({ text: '', snapshotTypes: [], decision: { sampledAtMs: 1000, state: {} },
    parts: [{ key: 'place', text: 'shore' }, ...(boat ? [{ key: 'travelOptions', text: boat }] : [])] }, 1000)!;
  const near = formatSceneUpdate('river', scene('boat id 451'), undefined, 1)!;
  assert.match(near.text, /boat id 451/);
  assert.equal(formatSceneUpdate('river', scene('boat id 451'), near.next, 2), null);
  for (const forceFull of [false, true]) {
    const gone = formatSceneUpdate('river', scene(), near.next, 3, { forceFull })!;
    assert.match(gone.text, /失效.*travelOptions/);
    assert.doesNotMatch(JSON.stringify(gone), /451/);
    assert.equal(formatSceneUpdate('river', scene(), gone.next, 4), null);
  }
  assert.doesNotMatch(JSON.stringify(formatSceneUpdate('other', scene(), near.next, 5)), /451/);
});

test('bounded historical lessons reach the decision exactly once per short window and never replace the terminal', () => {
  const seen = new Map<string,number>();
  const sample = event('minecraft.task', { execution: { kind:'task', id:'a', phase:'blocked', terminal:true, goalCompleted:false, evidence:{ receipt:'private full receipt' } },
    meta: { recoveryLesson:{id:'lesson-1',summary:'换一个已核实的出口',private:'secret'} } });
  const first = minecraftObservation(sample,seen)!;
  assert.deepEqual(JSON.parse(first.text).recoveryLesson,{id:'lesson-1',summary:'换一个已核实的出口',historical:true});
  assert.doesNotMatch(first.text,/private|secret/u);
  assert.equal(JSON.parse(minecraftObservation(sample,seen)!.text).phase,'blocked');
  assert.equal(minecraftObservation(sample,seen)!.meta?.recoveryLesson,undefined);
  assert.ok(minecraftObservation({...sample,ts:new Date(Date.parse(now)+120000).toISOString()},seen)!.meta?.recoveryLesson);
  assert.ok(minecraftObservation({...sample,run:'new'},seen)!.meta?.recoveryLesson);
  assert.equal(minecraftObservation({...sample,execution:{...sample.execution!,phase:'completed'}})!.meta?.recoveryLesson,undefined);
  assert.equal(minecraftObservation({...sample,meta:{recoveryLesson:{id:'a',summary:'/login private'}}})!.meta?.recoveryLesson,undefined);
  const retry = minecraftObservation({...sample,meta:{...sample.meta,
    routeObstacle:{code:'noStand',reason:'核对落脚高度',private:'secret'},
    repeatFailure:{attempts:4,scope:'target',observation:'unchanged',previousReceipt:'secret'}}},seen)!;
  assert.deepEqual(JSON.parse(retry.text).routeObstacle,{code:'noStand',reason:'核对落脚高度'});
  assert.deepEqual(JSON.parse(retry.text).repeatFailure,{attempts:4,sameTarget:true,observation:'unchanged'});
  assert.doesNotMatch(retry.text,/secret/u);
  const third = minecraftObservation({...sample,meta:{repeatFailure:{attempts:3,scope:'target',observation:'unchanged'}}})!;
  assert.match(JSON.parse(third.text).repeatFailure.review,/distill/u);
  assert.doesNotMatch(JSON.parse(third.text).repeatFailure.review,/mc_worker/u);
  const completedLoop = minecraftObservation({...sample,execution:{...sample.execution!,phase:'completed'},
    meta:{repeatFailure:{attempts:3,scope:'target',observation:'unchanged'}}})!;
  assert.match(JSON.parse(completedLoop.text).repeatFailure.review,/distill/u);
  const completedChanged = minecraftObservation({...sample,execution:{...sample.execution!,phase:'completed'},
    meta:{repeatFailure:{attempts:3,scope:'target',observation:'changed'}}})!;
  assert.equal(JSON.parse(completedChanged.text).repeatFailure,undefined);
  const completedShape = minecraftObservation({...sample,execution:{...sample.execution!,phase:'completed'},
    meta:{repeatFailure:{attempts:3,scope:'shape',observation:'unchanged'}}})!;
  assert.equal(JSON.parse(completedShape.text).repeatFailure,undefined);
  const id='12345678-1234-4123-8123-123456789abc';
  const ref='mc-memory:'+id+':2';
  const cited=minecraftObservation({...sample,meta:{recoveryLesson:{id,ref,summary:'试另一条路'}}},seen)!;
  assert.equal(JSON.parse(cited.text).recoveryLesson.lessonRef,ref);
  const mismatched=minecraftObservation({...sample,meta:{recoveryLesson:{id:'other',ref,summary:'old'}}},seen)!;
  assert.equal(JSON.parse(mismatched.text).recoveryLesson.lessonRef,undefined);
});

test('route review counts distinct recent terminals, respects scope reset and backs off', () => {
  const seen = new Map<string,number>();
  const read=(id:string,minute:number,code='noStand')=>JSON.parse(minecraftObservation(event('minecraft.task',{
    ts:new Date(Date.parse(now)+minute*60000).toISOString(),
    execution:{kind:'task',id,phase:'blocked',terminal:true,goalCompleted:false,evidence:{receipt:'blocked'}},
    meta:{routeObstacle:{code,reason:'核对落脚高度'}}
  }),seen)!.text).routeObstacle.review;
  assert.equal(read('old',0),undefined);
  assert.equal(read('a',11),undefined);
  assert.equal(read('a',11),undefined);
  assert.equal(read('b',12,'noSupport'),undefined);
  assert.equal(read('c',13),undefined);
  assert.match(read('d',14),/distill/u);
  for (const id of ['e','f','g']) assert.equal(read(id,20),undefined);
  seen.clear();
  assert.equal(read('h',21),undefined);
});

test('native death preserves historical place and cause without trusting stale IDs or echoing the entire event', () => {
  const sample = event('minecraft.event',{execution:{kind:'observation',id:'death1',phase:'completed',terminal:true,goalCompleted:false,evidence:{outcome:'death'}},
    meta:{death:{id:'death1',position:{dimension:'minecraft:custom',x:-1.4,y:20,z:5},cause:{text:'fell'},extra:'secret'}}});
  const body = JSON.parse(minecraftObservation(sample)!.text);
  assert.deepEqual(body.challenge.position,{dimension:'minecraft:custom',xyz:[-2,20,5]});
  assert.equal(body.challenge.cause,'fell');
  assert.equal(body.challenge.historical,true);
  assert.doesNotMatch(JSON.stringify(body),/secret/u);
  assert.equal(minecraftObservation({...sample,execution:{...sample.execution!,id:'different'}})!.meta?.challenge,undefined);
});

test('ownBase and worker scene parts pass through currentSceneParts and formatSceneUpdate', () => {
  const scene = {
    text: '',
    snapshotTypes: [],
    decision: { sampledAtMs: 1_000, state: {} },
    parts: [
      { key: 'place', text: '脚下是草方块。我正原地作业，面朝西。' },
      { key: 'ownBase', text: '[自有基地] 12格内有绑定蓝图「chips-house-simple」及2个木箱' },
      { key: 'worker', text: '[后台任务执行中] 正在推进「拆旧屋重建」（已完成 2 步）' },
    ],
  };
  const parts = currentSceneParts(scene, 1_000)!;
  assert.match(parts.ownBase ?? '', /自有基地/u);
  assert.match(parts.worker ?? '', /后台任务执行中/u);
  const full = formatSceneUpdate('minecraft:overworld', parts, undefined, 1_000)!;
  assert.match(full.text, /自有基地/u);
  assert.match(full.text, /后台任务执行中/u);
});

test('socialRoster passes through currentSceneParts and explorationPulse allows up to 360 chars', () => {
  const pulse = '探索脉冲：' + '探'.repeat(350);
  const roster = '在线熟人：' + '友'.repeat(300);
  const scene = {
    text: '',
    snapshotTypes: [],
    decision: { sampledAtMs: 2_000, state: {} },
    parts: [
      { key: 'socialRoster', text: roster },
      { key: 'explorationPulse', text: pulse },
    ],
  };
  const parts = currentSceneParts(scene, 2_000)!;
  assert.ok(parts.socialRoster, 'socialRoster should be included in SCENE_PARTS');
  assert.equal(parts.socialRoster.length, 280);
  assert.equal(parts.explorationPulse.length, 355);
  const full = formatSceneUpdate('minecraft:overworld', parts, undefined, 2_000)!;
  assert.match(full.text, /在线熟人/u);
  assert.match(full.text, /探索脉冲/u);
});

test('Qiandengji RPG parts pass through currentSceneParts and urgent plugin system events keep flush trigger', () => {
  const scene = {
    text: '',
    snapshotTypes: [],
    decision: { sampledAtMs: 3_000, state: {} },
    parts: [
      { key: 'nativeRpg', text: '职业:法师 Lv.5 魔力:80/100 技能点:2' },
      { key: 'guildState', text: '公会委托: 可接 3 条' },
      { key: 'companions', text: '伙伴: 小红(跟随中)' },
      { key: 'currentTrial', text: '试炼塔: 第 2 层进行中' },
    ],
  };
  const parts = currentSceneParts(scene, 3_000)!;
  assert.match(parts.nativeRpg ?? '', /职业:法师/u);
  assert.match(parts.guildState ?? '', /公会委托/u);
  assert.match(parts.companions ?? '', /伙伴/u);
  assert.match(parts.currentTrial ?? '', /试炼塔/u);

  const pluginNotice = event('minecraft.chat', {
    text: '[MC 插件] 公会委托已完成，奖励已发放。',
    trigger: 'flush',
    senderKey: 'server-extension',
    meta: { channel: 'system' },
  });
  assert.equal(minecraftObservation(pluginNotice)?.trigger, 'flush');
});

test('archives reconnect chatter without dropping recovery and projects due site checks', () => {
  assert.equal(minecraftObservation(event('minecraft.event', { contextDelivery:'archive-only',trigger:'piggyback',meta:{reconnectAttempt:2} })), null);
  assert.equal(minecraftObservation(event('minecraft.event', { trigger:'flush',meta:{connection:{phase:'spawned'}} }))?.trigger, 'flush');
  const scene = currentSceneParts({text:'',snapshotTypes:[],decisionStability:{sampledAtMs:10},
    parts:[{key:'occupiedSites',text:'dungeon.status camp'}]} as unknown as Parameters<typeof currentSceneParts>[0], 10);
  assert.equal(scene?.occupiedSites,'dungeon.status camp');
});

test('verified material readings and cell units reach bounded projections without leaking raw site data',()=>{
  const parts=currentSceneParts({decisionStability:{sampledAtMs:10},parts:[
    {key:'goals',text:'old material list'},{key:'goalMaterials',text:'当前已满足 火把 16/4'},
  ]} as any,5)!;
  assert.equal(Object.keys(parts)[0],'goalMaterials');
  const view=(observation:object)=>minecraftObservation(event('minecraft.task',{execution:{
    kind:'task',id:'t:1',phase:'partial',terminal:true,goalCompleted:false,evidence:{
      steps:[{skill:'build',outcome:'partial',detail:{text:'还有84步'},observation:{kind:'build',...observation}}]},
  }}))!;
  const body=JSON.parse(view({mode:'blueprint',effect:'readback',project:{
    matchedBefore:405,matchedAfter:403,totalCells:576,matchedDelta:-2,key:'not-for-speech'}}).text);
  assert.equal(body.steps[0].measured,'对上403/576格，余173格，净变化-2格');
  assert(!JSON.stringify(body).includes('not-for-speech'));
  assert.match(view({mode:'manual',effect:'placed',project:{outsideCells:9}}).text,/图外目标9格/);
  assert.doesNotMatch(view({mode:'blueprint',effect:'blocked',project:{matchedAfter:'99',totalCells:9}}).text,/对上/);
});

test('only bare native ambient cues can accompany quiet time', () => {
  const e = event('minecraft.event', { senderKey:'minecraft',text:'天亮了。' });
  assert.equal(passiveAmbient(e),true);
  assert.equal(passiveAmbient({...e,text:'西北边有僵尸的动静。'}),true);
  for (const patch of [{origin:'internal'}, {senderKey:'another'}, {trigger:'interrupt'},
    {text:'正在交战'}, {meta:{worldTransition:true}}, {type:'minecraft.chat'}] as Partial<EventEnvelope>[]) {
    assert.equal(passiveAmbient({...e,...patch}),false);
  }
});

test('visualSight passes through currentSceneParts and formatSceneUpdate within its bounded limit', () => {
  const cue = '[视觉视野] 本次在当前世界尚未实景看图；需要看清地形、建筑外观或风景时，可调 mc_review_view {"mode":"third","focus":"..."}。';
  const scene = {
    text: '',
    snapshotTypes: [],
    decision: { sampledAtMs: 4_000, state: {} },
    parts: [{ key: 'visualSight', text: cue }],
  };
  const parts = currentSceneParts(scene, 4_000)!;
  assert.equal(parts.visualSight, cue);
  const full = formatSceneUpdate('minecraft:overworld', parts, undefined, 4_000)!;
  assert.match(full.text, /视觉视野.*mc_review_view/u);
});

test('companion device clocks and distance jitter deduplicate without hiding LOS, identity or proximity changes', () => {
  const sample = (d:number,changes:Record<string,unknown>={}) => ({companions:
    '[伙伴当前观察；旧服务端采样不覆盖此项]\n队友 当前 '+JSON.stringify({
      uuid:'u1',entityId:30,source:'entity-snapshot',distance:d,sampledAt:'2026-01-01T10:04:01Z',
      direction:'west',dy:0,lineOfSight:true,...changes})});
  const before = formatSceneUpdate('w',sample(5.12),undefined,1000)!;
  assert.match(before.text,/5\.12/u);
  const changed=(d:number,o:Record<string,unknown>={})=>
    formatSceneUpdate('w',sample(d,{sampledAt:'2026-01-01T10:04:11Z',...o}),before.next,2000);
  assert.equal(changed(5.98),null);
  assert.ok(changed(4));
  for (const x of [{lineOfSight:false},{dy:1},{uuid:'u2'},{entityId:31},{direction:'north'},{source:'chat'},{danger:true}])
    assert.ok(changed(5.98,x));
  assert.ok(formatSceneUpdate('w2',sample(5.98),before.next,2000));
});

test('only the current real level and a fresh contact sample populate scene metadata', () => {
  const world = 'minecraft:world_new';
  const at = 22_000;
  const sample = { sampledAtMs: at, dimension: world, route: {
    footing: { kind: 'fluid', block: 'water', grounded: false }, identity: 'private' } };
  const input = { world: { key: world }, decisionStability: sample } as unknown as Parameters<typeof sceneFooting>[0];
  const get = (from = at, to = at) => sceneFooting(input, world, from, to);
  assert.deepEqual(get(), { sampledAtMs: at, kind: 'fluid', grounded: false });
  assert.equal(get(at + 1, at + 1), undefined);
  assert.equal(get(at, at + 1501), undefined);
  assert.equal(get(at - 100, at - 1), undefined);
  assert.equal(sceneFooting(input, 'minecraft:overworld', at, at), undefined);
  sample.dimension = 'minecraft:overworld';
  assert.equal(get(), undefined);
  sample.dimension = world;
  sample.route.footing.kind = 'unknown';
  assert.equal(get(), undefined);
  assert.equal(sceneFooting(null, world, at, at), undefined);
});
