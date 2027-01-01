import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import type { WorldContext } from 'cortico/world.ts';
import { IdleReadinessWakePolicy, MinecraftAgentClient, MinecraftTaskWorker, nullLogger, type EventEnvelope, type MinecraftClientOptions, type WorldRequestFacts } from 'agent-mc-world/client';
import { MINECRAFT_TOOL_DECLS } from 'agent-mc-world/extension';
import { MymcWorld } from '#qiandengji';
import definition from '../src/index.ts';
import { hasStableToolState } from '../src/trace.ts';
import { createSystem1CombatDriver, minecraftSystem1, system1Settings } from '../src/services.ts';

type World = ReturnType<typeof definition.create>;

test('ephemeral state preserves the same tool definitions and terminal chat outcome through cooldown, speech and fresh input',async t=>{
  t.mock.timers.enable({apis:['Date','setInterval'],now:2_000_000});
  const {world,host,context}=fixture(t,false,{},'qiandengji');
  context.secret=name=>name==='CORTICO_MINECRAFT_STABLE_TOOLS'?'1':'';
  const connect=t.mock.method(MinecraftAgentClient.prototype,'connect',async()=>{});
  t.mock.method(MinecraftAgentClient.prototype,'disconnect',async()=>{});
  let speaking=false,online=true;
  t.mock.method(MinecraftAgentClient.prototype,'status',()=>({
    connection:{ready:online,phase:online?'online':'connecting'},
    facts:{liveQueue:{observedAt:Date.now(),running:null,waiting:[],hold:null},
      readiness:{at:Date.now(),gates:speaking?[{tool:'voice',busy:true}]:[]}},
  }));
  const call=t.mock.method(MinecraftAgentClient.prototype,'call',async()=>({
    text:'not sent',failed:true,data:{status:'noop',code:'PUBLIC_CHAT_SUPPRESSED',sent:false,
      terminal:true,retryable:false,unsolicitedQuietUntil:Date.now()+25000},
  }));
  await world.start(host);
  try {
    const body=connect.mock.calls[0].this as unknown as {journal:{run:string};options:MinecraftClientOptions};
    const observe=body.options.eventObservers![0];
    const tools=world.tools();
    const chat=tools.find(t=>t.name==='mc_chat')!;
    const read=()=> (world as unknown as {requestState():string}).requestState();
    const wire=()=>JSON.stringify(world.tools().map(({name,description,parameters})=>({name,description,parameters})));
    const before=wire();
    const reply=await chat.handler({text:'test'},{role:'main',log:host.log});
    assert.equal((reply as {terminalNoRetry?:boolean}).terminalNoRetry,true);
    assert.equal(call.mock.callCount(),1);
    if(!hasStableToolState) {
      assert.equal((chat as unknown as {availableToModel():boolean}).availableToModel(),false);
      return;
    }
    for(const name of ['mc_observe','mc_queue','mc_chat','mc_voice','mc_memory']) {
      const tool=tools.find(item=>item.name===name);
      assert.ok(tool,name);
      assert.equal('availableToModel' in tool,false);
      assert.equal('unavailableChoices' in tool,false);
    }
    speaking=true;
    assert.match(read(),/暂缓主动搭话/);
    assert.match(read(),/mc_voice\(播音中\)/);
    assert.equal(wire(),before);
    const msg={source:'minecraft',ts:new Date().toISOString(),run:body.journal.run,cursor:7,
      type:'minecraft.chat',text:'fixture',senderKey:'FixtureUser',origin:'external',
      contextDelivery:'deliver',trigger:'flush'} satisfies EventEnvelope;
    const facts=()=>({text:'scene',snapshotTypes:[],decision:{sampledAtMs:Date.now(),state:{}}} satisfies WorldRequestFacts);
    observe({...msg,meta:{outgoing:true}},facts);
    assert.match(read(),/暂缓主动搭话/);
    observe({...msg,meta:{channel:'public'}},facts);
    speaking=false;
    assert.doesNotMatch(read(),/暂缓主动搭话|播音中/);
    assert.equal(wire(),before);
    online=false;
    assert.match(read(),/连接或位置待同步/);
    assert.equal(call.mock.callCount(),1);
  } finally { await world.stop(); }
});

function fixture(t: TestContext, presentationActivity = false, settings: Partial<ReturnType<typeof definition.defaults>> = {}, serverPack = 'none') {
  const dataDir = mkdtempSync(join(tmpdir(), 'mc-task-world-'));
  t.after(() => rmSync(dataDir, { recursive: true, force: true }));
  writeFileSync(join(dataDir, 'client.json'), JSON.stringify({ dataDir: './body', world: {
    serverPack, host: 'sandbox.invalid', username: 'TestPlayer', version: '1.21.1', viewerSpeechSourceId: 'fixture-viewer',
  } }));
  const cfg = { ...definition.defaults(), enabled: true, clientConfig: 'client.json', scopeLabel: 'Sandbox', presentationActivity, ...settings };
  const context: WorldContext<typeof cfg> = { cfg, id: definition.id, botName: 'Test Persona', timezone: 'UTC', botDir: dataDir,
    dataDir, packageDir: dataDir, repoRoot: dataDir, secret: () => '', storeSecret() {}, persist() {}, restart: async () => {} };
  const world = definition.create(context);
  const host: Parameters<World['start']>[0] = {
    log: nullLogger(), async pushEvent({ blobs: _blobs, ...event }) { return { ...event, cursor: 1, origin: event.origin ?? 'external' }; },
    pushDeferred() {}, drainPendingEvents: async () => [], reportUsage() {}, blob: () => null,
    store: { get: () => undefined, latestCursor: () => 0, range: () => [], around: () => [], grep: () => [] },
    modelFacts: { model: () => 'fixture', accepts: () => false, contextWindow: () => undefined },
  };
  return { world, host, dataDir, context };
}

test('only an admitted now action yields the current worker; emergency stop stays immediate', async t => {
  const {world, host, context} = fixture(t);
  context.secret = name => name === 'CORTICO_MINECRAFT_WORKER_MODEL' ? 'fixture'
    : name === 'CORTICO_MINECRAFT_WORKER_URL' ? 'https://fixture.invalid/v1' : '';
  const connect = t.mock.method(MinecraftAgentClient.prototype, 'connect', async () => {});
  t.mock.method(MinecraftAgentClient.prototype, 'disconnect', async () => {});
  t.mock.method(MinecraftTaskWorker.prototype, 'activeTask', () => ({
    id:'mining', run:(connect.mock.calls[0].this as MinecraftAgentClient).journal.run,
  }));
  const order: string[] = [];
  t.mock.method(MinecraftTaskWorker.prototype, 'yieldToForeground', () => { order.push('pause'); return true; });
  t.mock.method(MinecraftAgentClient.prototype, 'call', async (name:string,args:Record<string,unknown>) => {
    order.push(name);
    if (JSON.stringify(args).includes('follow')) return {failed:true,text:'follow needs name'};
    return {text:'accepted',execution:{kind:'task',id:'new',phase:'accepted',terminal:false}};
  });
  await world.start(host);
  try {
    assert.ok(world.tools().some(t => t.name === 'mc_worker'));
    const invoke = (name:string,args:Record<string,unknown>) =>
      world.tools().find(t => t.name === name)!.handler(args,{role:'main',log:host.log});
    for (const args of [{}, {queue:'replace'}]) {
      const result = await invoke('mc_do',{...args,steps:[{skill:'goto',at:[1,1]}]});
      assert.match((result as {text:string}).text,/未覆盖/);
    }
    assert.deepEqual(order, []);
    await invoke('mc_do',{queue:'now',steps:[{skill:'follow'}]});
    await invoke('mc_do',{queue:'append',steps:[{skill:'goto',at:[0,1]}]});
    assert.deepEqual(order,['mc_do','mc_do']);
    await invoke('mc_do',{queue:'now',steps:[{skill:'goto',at:[0,1]}]});
    assert.deepEqual(order.slice(2),['mc_do','pause']);
    await invoke('mc_stop',{});
    assert.deepEqual(order.slice(4),['pause','mc_stop']);
  } finally { await world.stop(); }
});

for (const pack of ['none','qiandengji']) {
  test('practice is opt-in and reads capabilities from an isolated SDK on ' + pack, async t => {
    const { world, host, dataDir } = fixture(t,false,{},pack);
    t.mock.method(MinecraftAgentClient.prototype, 'connect', async () => {});
    let calls = 0;
    Object.assign(host, { cognition:{request:async()=>{calls++;return {text:'{}'};}} });
    assert.ok(!world.tools().some(t=>t.name==='mc_practice'));
    mkdirSync(join(dataDir,'runtime'));
    writeFileSync(join(dataDir,'runtime','mc-harness2.json'), JSON.stringify({
      enabled:true, distro:'Ubuntu', python:'/tmp/fixture/bin/python', workspace:'/tmp/game-practice'
    }));
    await world.start(host);
    try {
      const tool=world.tools().find(t=>t.name==='mc_practice')!;
      assert.ok(tool);
      if (pack === 'qiandengji') {
        const original = MinecraftAgentClient.prototype.status;
        t.mock.method(MinecraftAgentClient.prototype, 'status', function(this: MinecraftAgentClient) {
          return { ...original.call(this), connection: { ready:true,phase:'connected' } };
        });
      }
      const invoke=t.mock.method(MinecraftAgentClient.prototype,'beginTurn',()=>{throw Error('owned the live body')});
      const answer=await tool.handler({op:'help'}, {role:'main',round:1,signal:new AbortController().signal} as any);
      const body=typeof answer==='string'?answer:answer.text;
      assert.match(body,/resource-acquisition/);
      const help=world.tools().find(t=>t.name==='mc_tool_help')!;
      const detail=await help.handler({name:'mc_practice'},{role:'main',round:2,signal:new AbortController().signal} as any);
      assert.match(typeof detail==='string'?detail:detail.text,/resource-acquisition/);
      assert.doesNotMatch(body,/not configured/);
      assert.equal(calls,0);assert.equal(invoke.mock.calls.length,0);
    } finally { await world.stop(); }
  });
}

test('projects the active SDK scene hint without scanning facts or retaining it on stop', async t => {
  const { world, host } = fixture(t);
  t.mock.method(MinecraftAgentClient.prototype, 'connect', async () => {});
  t.mock.method(MinecraftAgentClient.prototype, 'disconnect', async () => {});
  const prototype = MinecraftAgentClient.prototype;
  const key = 'disclosureSceneHint';
  const original = Object.getOwnPropertyDescriptor(prototype, key);
  t.after(() => {
    if (original) Object.defineProperty(prototype, key, original);
    else Reflect.deleteProperty(prototype, key);
  });
  Reflect.deleteProperty(prototype, key);
  assert.equal(world.disclosureSceneHint(), null);
  await world.start(host);
  try {
    assert.equal(world.disclosureSceneHint(), null, 'older SDKs need no adapter shim');
    let hint: 'mc-building' | null = 'mc-building';
    Object.defineProperty(prototype, key, { configurable: true, value: () => hint });
    assert.equal(world.disclosureSceneHint(), 'mc-building');
    hint = null;
    assert.equal(world.disclosureSceneHint(), null);
    hint = 'mc-building';
  } finally {
    await world.stop();
  }
  assert.equal(world.disclosureSceneHint(), null);
});

test('the adapter uses one SDK body and speech bypasses a pending main tool', async t => {
  const { world, host } = fixture(t);
  const connect = t.mock.method(MinecraftAgentClient.prototype, 'connect', async () => {});
  const disconnect = t.mock.method(MinecraftAgentClient.prototype, 'disconnect', async () => {});
  t.mock.method(MinecraftAgentClient.prototype, 'beginTurn', () => ({ id: 'turn-a' }));
  const endTurn = t.mock.method(MinecraftAgentClient.prototype, 'endTurn', async () => {});
  let finish: (() => void) | undefined;
  const actionRunning = new Promise<void>(resolve => { finish = resolve; });
  const call = t.mock.method(MinecraftAgentClient.prototype, 'call', async (name: string) => {
    if (name === 'mc_do') await actionRunning;
    return { text: name === 'mc_do' || name === 'mc_analyze' ? 'Task accepted' : 'Chat sent' };
  });
  const tool = (name: string) => world.tools().find(item => item.name === name)!;
  const role = { role: 'main', round: 1, log: host.log };
  assert.deepEqual(await tool('mc_bag').handler({}, role), { text: 'Minecraft World is not connected.', failed: true,
    terminalNoRetry:true,trace:{outcomeKind:'fail_auth_guard',code:'DISCONNECTED'} });
  await world.start(host);
  await world.start(host);
  assert.ok(!world.tools().some(tool => tool.name === 'mc_choose'));
  const signal = new AbortController().signal;
  const action = tool('mc_do').handler({ steps: [{ skill: 'goto', at: [2, 64, 0] }] },
    { ...role, callId: 'action-1', signal });
  await Promise.resolve();
  assert.deepEqual(await tool('mc_chat').handler({ text: 'hello' }, { ...role, callId: 'chat-1', signal }), { text: 'Chat sent' });
  assert.match((await tool('mc_analyze').handler({ op: 'battle' }, { ...role, callId: 'analysis-1', signal }) as { text: string }).text, /Task accepted$/);
  assert.deepEqual(call.mock.calls.map(access => access.arguments[2]), [
    { requestId: 'action-1', signal, turnId: 'turn-a' }, { requestId: 'chat-1', signal, turnId: undefined },
    { requestId: 'analysis-1', signal, turnId: undefined },
  ]);
  finish?.();
  assert.match((await action as { text: string }).text, /^\[Minecraft · Sandbox\]\nTask accepted$/);
  world.onTurnEnded?.();
  await world.stop();
  await world.stop();
  assert.equal(connect.mock.callCount(), 1);
  assert.equal(disconnect.mock.callCount(), 1);
  assert.deepEqual(endTurn.mock.calls[0]?.arguments, ['turn-a']);
  assert.equal(connect.mock.calls[0]?.this, disconnect.mock.calls[0]?.this);
});

test('a cooldown receipt closes its inherited SDK turn while independent speech is pending', async t => {
  const { world, host } = fixture(t, false, {}, 'qiandengji');
  // Keep the real SDK call, barrier and turn bookkeeping. No engine or server connection.
  t.mock.method(MymcWorld.prototype, 'start', async () => {});
  t.mock.method(MymcWorld.prototype, 'stop', async () => {});
  t.mock.method(MymcWorld.prototype, 'onTurnEnded', () => {});
  t.mock.method(MinecraftAgentClient.prototype, 'status', () => ({ connection: { ready: true, phase: 'online' } }));
  const begin = t.mock.method(MinecraftAgentClient.prototype, 'beginTurn');
  const end = t.mock.method(MinecraftAgentClient.prototype, 'endTurn');
  let release!: () => void;
  const speech = new Promise<void>(resolve => { release = resolve; });
  t.mock.method(MymcWorld.prototype, 'tools', () => ['mymc_bag', 'mymc_cast', 'mymc_query', 'mymc_voice'].map(name => ({
    name, tags: ['read'], description: name, parameters: { type: 'object', properties: {} },
    handler: async () => {
      if (name === 'mymc_voice') await speech;
      return name === 'mymc_cast' ? { text: 'cooldown', failed: true, endsTurn: true } : { text: name };
    },
  })));
  await world.start(host);
  try {
    let round = 0;
    const invoke = (name: string) => world.tools().find(tool => tool.name === name)!.handler({},
      { role: 'main', round: ++round, log: host.log, callId: 'request-' + round });
    await invoke('mc_bag');
    const voice = invoke('mc_voice');
    try {
      await invoke('mc_query');
      assert.equal(end.mock.callCount(), 0);
      const result = await invoke('mc_cast') as { failed?: boolean; text: string };
      assert.equal(result.failed, true);
      assert.match(result.text, /cooldown/);
      assert.equal(end.mock.callCount(), 1);
      assert.equal(end.mock.calls[0].arguments[0], begin.mock.calls[0].result?.id);
      await invoke('mc_query');
      await invoke('mc_bag');
      assert.equal(begin.mock.callCount(), 2);
    } finally { release(); await voice; }
    assert.equal(end.mock.callCount(), 1);
  } finally { await world.stop(); }
});

test('late and unscoped end requests cannot close the next decision turn', async t => {
  const { world, host } = fixture(t, false, {}, 'qiandengji');
  t.mock.method(MinecraftAgentClient.prototype, 'connect', async () => {});
  t.mock.method(MinecraftAgentClient.prototype, 'disconnect', async () => {});
  t.mock.method(MinecraftAgentClient.prototype, 'status', () => ({ connection: { ready: true, phase: 'online' } }));
  let serial = 0;
  t.mock.method(MinecraftAgentClient.prototype, 'beginTurn', () => ({ id: 'turn-' + ++serial }));
  const end = t.mock.method(MinecraftAgentClient.prototype, 'endTurn', async () => {});
  let release!: () => void;
  const delayed = new Promise<void>(resolve => { release = resolve; });
  t.mock.method(MinecraftAgentClient.prototype, 'call', async (name: string) => {
    if (name === 'mymc_bag') return { text: 'bag' };
    if (name === 'mymc_cast') await delayed;
    return { text: 'rejected', failed: true, control: {
      endTurnRequested: true, ...(name === 'mymc_cast' ? { turnId: 'turn-1' } : {}),
    } };
  });
  await world.start(host);
  try {
    const invoke = (name: string) => world.tools().find(tool => tool.name === name)!.handler({},
      { role: 'main', round: 1, log: host.log });
    await invoke('mc_bag');
    const previous = invoke('mc_cast');
    world.onTurnEnded?.();
    await invoke('mc_bag');
    assert.equal(serial, 2);
    release();
    await previous;
    await invoke('mc_voice');
    assert.deepEqual(end.mock.calls.map(call => call.arguments), [['turn-1']]);
    world.onTurnEnded?.();
    assert.deepEqual(end.mock.calls.map(call => call.arguments), [['turn-1'], ['turn-2']]);
  } finally { release(); await world.stop(); }
});

test('an explicitly configured Responses port mounts the shared System 1 read tool in the planner turn', async t => {
  const { world, host } = fixture(t, false, {
    system1Protocol: 'openai-responses', system1Endpoint: 'http://127.0.0.1:7777/v1/responses', system1Model: 'fixture',
  });
  const connect = t.mock.method(MinecraftAgentClient.prototype, 'connect', async () => {});
  t.mock.method(MinecraftAgentClient.prototype, 'disconnect', async () => {});
  const beginTurn = t.mock.method(MinecraftAgentClient.prototype, 'beginTurn', () => ({ id: 'turn-advice' }));
  t.mock.method(MinecraftAgentClient.prototype, 'endTurn', async () => ({}));
  const call = t.mock.method(MinecraftAgentClient.prototype, 'call', async () => ({ text: 'fixture advice' }));
  await world.start(host);
  try {
    const choice = world.tools().find(item => item.name === 'mc_choose')!;
    const sdk = connect.mock.calls[0].this as MinecraftAgentClient;
    assert.deepEqual(choice.parameters, sdk.tools().find(item => item.name === 'mc_choose')?.parameters);
    const args = { category: 'route', goal: 'Choose a route', candidates: [
      { id: 'east', label: 'East', evidence: 'Bridge is visible', ready: true },
      { id: 'west', label: 'West', evidence: 'Approach flooded', ready: false },
    ] };
    await choice.handler(args, { role: 'main', round: 1, log: host.log, callId: 'advice-1' });
    assert.equal(beginTurn.mock.callCount(), 1);
    assert.deepEqual(call.mock.calls[0].arguments, ['mc_choose', args, { requestId: 'advice-1', signal: undefined, turnId: 'turn-advice' }]);
  } finally {
    await world.stop();
  }
});

test('the live observer delivers one scoped arrival hint and preserves a later actual wave', async t => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: 2_000_000 });
  const { world, host } = fixture(t);
  const connect = t.mock.method(MinecraftAgentClient.prototype, 'connect', async () => {});
  t.mock.method(MinecraftAgentClient.prototype, 'disconnect', async () => {});
  const call = t.mock.method(MinecraftAgentClient.prototype, 'call', async () => ({ text: 'Unexpected tool call' }));
  const push = t.mock.method(host, 'pushEvent');
  await world.start(host);
  try {
    const body = connect.mock.calls[0].this as unknown as { journal: { run: string }; options: MinecraftClientOptions };
    const observe = body.options.eventObservers![0];
    const facts = () => ({
      world: { schema: 'agent-mc-world-identity/v1' as const, key: 'minecraft:world_new', uuid: null, instanceId: null,
        dimensionType: 'overworld', source: 'vanilla-login' as const, revision: 1, observedAt: null },
      text: 'scene', snapshotTypes: [], decision: { sampledAtMs: Date.now(), state: {} },
    } satisfies WorldRequestFacts);
    const base = { source: 'minecraft', ts: new Date().toISOString(), run: body.journal.run, cursor: 292,
      type: 'minecraft.event', text: 'FixtureUser visibly approached.', senderKey: 'FixtureUser', origin: 'external',
      contextDelivery: 'deliver', trigger: 'flush' } satisfies EventEnvelope;
    const native = { schemaVersion: 1, kind: 'close', playerName: 'FixtureUser', visible: true, close: true,
      distance: 0.3, entityId: 2415039 };
    const row = { ...base, meta: { uname: 'FixtureUser', socialScope: 'minecraft-server', minecraftPlayerObservation: native } };
    observe(row, facts);
    const [received, delivery] = push.mock.calls[0].arguments;
    assert.equal(received.type, 'mc-task-agent.observation');
    assert.equal(received.senderKey, 'FixtureUser');
    assert.equal(received.meta?.world, 'minecraft:world_new');
    assert.equal(received.meta?.bodyCursor, 292);
    assert.deepEqual(delivery, { trigger: 'flush', deliver: undefined });
    assert.deepEqual(received.meta?.playerPresence, { account: 'FixtureUser', kind: 'close', visible: true,
      close: true, distance: 0.3, greetingOpportunity: true });
    assert.match(received.text, /简短打招呼/);

    observe({ ...row, cursor: 293 }, facts);
    assert.doesNotMatch(push.mock.calls[1].arguments[0].text, /打招呼/);
    const wave = { ...row, cursor: 294, meta: { ...row.meta, minecraftPlayerObservation: { ...native, kind: 'wave', distance: 0.8 } } };
    observe(wave, facts);
    assert.match(push.mock.calls[2].arguments[0].text, /简短打招呼/);
    observe({ ...wave, cursor: 295 }, facts);
    assert.doesNotMatch(push.mock.calls[3].arguments[0].text, /打招呼/);
    observe({ ...row, senderKey: 'OtherUser', cursor: 296 }, facts);
    observe({ ...row, run: 'old-body-run', cursor: 297 }, facts);
    observe({ ...row, ts: new Date(Date.now() - 11_000).toISOString(), cursor: 298 }, facts);
    assert.equal(push.mock.callCount(), 4);

    observe({ ...row, cursor: 299 }, () => ({ ...facts(), decision: { sampledAtMs: Date.now() - 3500, state: {} } }));
    const [ordinary, ordinaryDelivery] = push.mock.calls[4].arguments;
    assert.equal(ordinary.senderKey, 'mc-task-agent');
    assert.equal(ordinary.meta?.playerPresence, undefined);
    assert.equal(ordinaryDelivery?.trigger, 'flush');
    assert.match(ordinary.text, /FixtureUser visibly approached/);
    assert.doesNotMatch(ordinary.text, /打招呼/);
    t.mock.timers.tick(30);
    observe({ ...base, cursor: 300, ts: new Date().toISOString(), senderKey: undefined, text: 'Native world changed.',
      meta: { worldTransition: { from: 'minecraft:world_new', to: 'minecraft:overworld', dimensionType: 'overworld' } } }, facts);
    assert.equal(push.mock.callCount(), 6);
    observe({ ...row, cursor: 301 }, facts);
    assert.equal(push.mock.callCount(), 6, 'an observation from before the native world boundary stays in its original journal');
    assert.equal(call.mock.callCount(), 0);
  } finally {
    await world.stop();
  }
});

test('a failed SDK startup disconnects the same body before trying again', async t => {
  const { world, host } = fixture(t);
  t.mock.method(MinecraftAgentClient.prototype, 'connect', async () => { throw new Error('test startup failed'); });
  const disconnect = t.mock.method(MinecraftAgentClient.prototype, 'disconnect', async () => {});
  await assert.rejects(() => world.start(host), /test startup failed/);
  await world.stop();
  assert.equal(disconnect.mock.callCount(), 1);
});

test('construction submissions and exterior reviews pass through on the independent read/write lane', async t => {
  const { world, host } = fixture(t);
  t.mock.method(MinecraftAgentClient.prototype, 'connect', async () => {});
  t.mock.method(MinecraftAgentClient.prototype, 'disconnect', async () => {});
  const call = t.mock.method(MinecraftAgentClient.prototype, 'call', async () => ({ text: 'fixture result' }));
  const signal = new AbortController().signal;
  const submission = {
    key: 'fixture', job_id: 'fixture-job', site_mode: 'new', size_xyz: [2, 1, 2],
    ops: [{ op: 'set', at: [0, 0, 0], block: 'minecraft:oak_planks' }],
  };
  const review = { mode: 'third', focus: 'front entrance', purpose: 'build_critique' };
  await world.start(host);
  try {
    for (const [name, args] of [['mc_blueprint_submit', submission], ['mc_review_view', review]] as const) {
      const tool = world.tools().find(item => item.name === name)!;
      await tool.handler(args, { role: 'main', round: 1, log: host.log, callId: name, signal });
    }
    assert.deepEqual(call.mock.calls.map(row => row.arguments), [
      ['mc_blueprint_submit', submission, { requestId: 'mc_blueprint_submit', signal, turnId: undefined }],
      ['mc_review_view', review, { requestId: 'mc_review_view', signal, turnId: undefined }],
    ]);
  } finally {
    await world.stop();
  }
});

test('Stage receives only verified scoped samples, archived without waking the Agent', async t => {
  const { world, host } = fixture(t, true);
  t.mock.method(MinecraftAgentClient.prototype, 'connect', async () => {});
  t.mock.method(MinecraftAgentClient.prototype, 'disconnect', async () => {});
  const observedAt = Date.now();
  t.mock.method(MinecraftAgentClient.prototype, 'status', () => ({ connection: { ready: true }, facts: {
    world: { key: 'minecraft:fixture_world', source: 'vanilla-login', dimensionType: 'minecraft:overworld' },
    performanceActivity: { mode: 'travel', observedAt, activityId: 'walk-1', scopeId: 'native-private-scope' },
  } }));
  const push = t.mock.method(host, 'pushEvent');
  await world.start(host);
  try {
    assert.equal(push.mock.callCount(), 1);
    const [event, options] = push.mock.calls[0].arguments;
    assert.deepEqual(options, { deliver: false });
    assert.equal(event.type, 'mc-task-agent.activity');
    assert.equal(event.source, 'mc-task-agent');
    assert.equal(event.ts, new Date(observedAt).toISOString());
    assert.equal(event.meta?.world, 'minecraft:fixture_world');
    assert.equal(event.meta?.dimension, 'minecraft:overworld');
    assert.deepEqual(event.meta?.performanceActivity, {
      source: 'mc-task-agent', activityId: 'walk-1', observedAt, mode: 'travel',
      scopeId: (event.meta?.performanceActivity as { scopeId?: string }).scopeId,
    });
    assert.match((event.meta?.performanceActivity as { scopeId: string }).scopeId, /^[a-f0-9]{64}$/);
  } finally {
    await world.stop();
  }
});

test('mc_memory runs on the independent lane without blocking main body turns', async t => {
  const { world, host } = fixture(t);
  t.mock.method(MinecraftAgentClient.prototype, 'connect', async () => {});
  t.mock.method(MinecraftAgentClient.prototype, 'disconnect', async () => {});
  const beginTurn = t.mock.method(MinecraftAgentClient.prototype, 'beginTurn', () => ({ id: 'turn-never' }));
  const call = t.mock.method(MinecraftAgentClient.prototype, 'call', async () => ({ text: '{"entries":[]}' }));
  const signal = new AbortController().signal;
  await world.start(host);
  try {
    const tool = world.tools().find(item => item.name === 'mc_memory')!;
    const query = { action: 'search', query: 'camp chest', limit: 4 };
    await tool.handler(query, { role: 'main', round: 1, log: host.log, callId: 'mem-1', signal });
    assert.equal(beginTurn.mock.callCount(), 0);
    assert.deepEqual(call.mock.calls.map(row => row.arguments), [
      ['mc_memory', query, { requestId: 'mem-1', signal, turnId: undefined }],
    ]);
  } finally {
    await world.stop();
  }
});

for (const pack of ['none','qiandengji']) {
  test('raw HUD timer ticks are archived once without a model wake or a scene on '+pack, async t => {
    const { world, host } = fixture(t,false,{},pack);
    const connect = t.mock.method(MinecraftAgentClient.prototype, 'connect', async () => {});
    t.mock.method(MinecraftAgentClient.prototype, 'disconnect', async () => {});
    const push=t.mock.method(host,'pushEvent'), scene=t.mock.method(host,'pushDeferred');
    await world.start(host);
    try {
      const body=connect.mock.calls[0].this as unknown as {journal:{run:string}; options:MinecraftClientOptions};
      const observe=body.options.eventObservers![0];
      const source=pack==='none'?'minecraft':'mymc', at=new Date().toISOString();
      const tick={source,type:source+'.event',origin:'external',senderKey:'minecraft',run:body.journal.run,
        protocol:'agent-mc/v1',ts:at,cursor:7,text:'[Minecraft] Contest: 8m 59s left',
        contextDelivery:'archive-only',trigger:'piggyback',
        meta:{bossBar:{kind:'status',reason:'timer',id:'a'}}} as EventEnvelope;
      const before=push.mock.callCount(), deferred=scene.mock.callCount();
      observe(tick,()=>null);
      const old={...tick,contextDelivery:'deliver' as const,trigger:'debounce' as const,cursor:8};
      observe(old,()=>null);
      assert.equal(push.mock.callCount(),before+2);
      assert.equal(scene.mock.callCount(),deferred);
      for(const [i,c] of push.mock.calls.slice(-2).entries()) {
        const [row,opt]=c.arguments;
        assert.equal(row.ts,at);assert.equal(row.meta?.bodyCursor,7+i);
        assert.deepEqual(row.meta?.bossBar,tick.meta?.bossBar);
        assert.match(row.text,/8m 59s left/);
        assert.deepEqual(opt,{trigger:'piggyback',deliver:false});
      }
      observe({...tick,cursor:9,meta:{private:true}},()=>null);
      assert.equal(push.mock.callCount(),before+2);
      for(const [i,reason] of ['appeared','progress','deadline','timer-restarted','removed'].entries()) {
        observe({...old,cursor:10+i,meta:{bossBar:{kind:'status',reason,id:'a'}}},()=>null);
        assert.equal(push.mock.callCount(),before+3+i);
        assert.notEqual(push.mock.calls.at(-1)!.arguments[1]?.deliver,false);
      }
      for(const patch of [{senderKey:'other'},{trigger:'flush' as const},
        {meta:{bossBar:{kind:'boss',reason:'timer',id:'a'}}},
        {meta:{...tick.meta, extra:true}}]) {
        const n=push.mock.callCount();
        observe({...old,cursor:100+n,...patch},()=>null);
        assert.equal(push.mock.callCount(),n+1);
        assert.notEqual(push.mock.calls.at(-1)!.arguments[1]?.deliver,false);
      }
    } finally {await world.stop();}
  });
}

test('cached facts cannot reopen the departed world between a native transition and a fresh scene', async t => {
  const { world, host } = fixture(t);
  const connect = t.mock.method(MinecraftAgentClient.prototype, 'connect', async () => {});
  t.mock.method(MinecraftAgentClient.prototype, 'disconnect', async () => {});
  const from = 'minecraft:overworld';
  const to = 'minecraft:world_new';
  const scene = `世界 ${to}（主世界类型，与 minecraft:overworld 坐标不通用）`;
  const facts = (key: string, text: string, sampledAtMs = Date.now(), goal = '目标:#2 v1 登高[里程碑:0/2]'): WorldRequestFacts => ({
    world: { schema: 'agent-mc-world-identity/v1', key, uuid: null, instanceId: null, dimensionType: 'overworld',
      source: 'vanilla-respawn', revision: 1, observedAt: null },
    decision: { sampledAtMs, state: {} }, text, snapshotTypes: [], parts: [{ key: 'place', text }, { key: 'goals', text: goal }],
  });
  let latest = facts(from, 'old world coordinates', Date.now(), '目标:#1 v1 旧世界任务[里程碑:0/1]');
  t.mock.method(MinecraftAgentClient.prototype, 'status', () => ({ connection: { ready: true }, facts: latest }));
  const push = t.mock.method(host, 'pushEvent');
  const deferred = t.mock.method(host, 'pushDeferred');
  await world.start(host);
  try {
    const body = connect.mock.calls[0].this as unknown as { journal: { run: string }; options: MinecraftClientOptions };
    const observe = body.options.eventObservers![0];
    const at = new Date().toISOString();
    const event = { source: 'minecraft', protocol: 'agent-mc/v1', ts: at, run: body.journal.run, cursor: 42,
      type: 'minecraft.event', text: 'native transition', origin: 'external', contextDelivery: 'deliver',
      meta: { worldTransition: { from, to, dimensionType: 'minecraft:overworld' } } } as EventEnvelope;
    observe(event, () => latest);
    const receipt = { ...event, cursor: 43, text: 'receipt with old cached facts', meta: undefined };
    const assertUnbound = () => {
      const [e] = push.mock.calls.at(-1)!.arguments;
      assert.equal(e.meta?.world, undefined);
      assert.equal(e.meta?.contextScope, null);
      assert.equal(e.text, '[Minecraft · Sandbox] receipt with old cached facts');
      assert.equal(world.traceIdentity().serverScope, null);
      assert.equal(world.handoffState().scope, null);
      assert.doesNotMatch(JSON.stringify(world.handoffState()), /旧世界任务|old world coordinates/u);
    };
    observe(receipt, () => latest);
    assertUnbound();
    latest = facts(to, 'coordinates from a previous visit', Date.parse(at) - 1);
    observe({ ...receipt, cursor: 44 }, () => latest);
    assertUnbound();
    assert.equal(await deferred.mock.calls.at(-1)!.arguments[0].render(), null);
    latest = facts(to, scene);
    observe({ ...receipt, cursor: 45 }, () => latest);
    const [fresh] = push.mock.calls.at(-1)!.arguments;
    assert.equal(fresh.meta?.world, to);
    assert.equal(fresh.meta?.contextScope, world.traceIdentity().serverScope);
    assert.equal(world.handoffState().scope, world.traceIdentity().serverScope);
    assert.ok(world.handoffState().scope);
    // Going back should invalidate the destination just as quickly.
    const back = { ...event, cursor: 46, ts: new Date().toISOString(), meta: { worldTransition: { from: to, to: from, dimensionType: 'overworld' } } };
    observe(back, () => latest);
    observe({ ...receipt, cursor: 47 }, () => latest);
    assertUnbound();
    latest = facts(from, 'fresh on the original server');
    observe({ ...receipt, cursor: 48 }, () => latest);
    assert.equal(push.mock.calls.at(-1)!.arguments[0].meta?.world, from);
    const unknown = { ...event, cursor: 49, ts: new Date().toISOString(), meta: { worldTransition: { from, to: null, dimensionType: null } } };
    observe(unknown, () => latest);
    observe({ ...receipt, cursor: 50 }, () => latest);
    assertUnbound();
    const later = Date.parse(unknown.ts) + 5;
    latest = facts(to, scene, later);
    latest.world = { ...latest.world!, source: 'vanilla-login', observedAt: new Date(later).toISOString() };
    observe({ ...receipt, cursor: 51 }, () => latest);
    assert.equal(push.mock.calls.at(-1)!.arguments[0].meta?.world, to);
  } finally {
    await world.stop();
  }
});

test('a native transition delivers the destination key and retries its fresh scene once', async t => {
  const { world, host } = fixture(t);
  const connect = t.mock.method(MinecraftAgentClient.prototype, 'connect', async () => {});
  t.mock.method(MinecraftAgentClient.prototype, 'disconnect', async () => {});
  const from = 'minecraft:overworld';
  const to = 'minecraft:world_new';
  const scene = `世界 ${to}（主世界类型，与 minecraft:overworld 坐标不通用）`;
  const facts = (key: string, text: string, sampledAtMs = Date.now(), goal = '目标:#2 v1 登高[里程碑:0/2]'): WorldRequestFacts => ({
    world: { schema: 'agent-mc-world-identity/v1', key, uuid: null, instanceId: null, dimensionType: 'overworld',
      source: 'vanilla-respawn', revision: 1, observedAt: null },
    decision: { sampledAtMs, state: {} }, text, snapshotTypes: [], parts: [{ key: 'place', text }, { key: 'goals', text: goal }],
  });
  let latest = facts(from, 'old world coordinates', Date.now(), '目标:#1 v1 旧世界任务[里程碑:0/1]');
  t.mock.method(MinecraftAgentClient.prototype, 'status', () => ({ connection: { ready: true }, facts: latest }));
  const push = t.mock.method(host, 'pushEvent');
  const deferred = t.mock.method(host, 'pushDeferred');
  await world.start(host);
  try {
    const body = connect.mock.calls[0].this as unknown as { journal: { run: string }; options: MinecraftClientOptions };
    const observe = body.options.eventObservers![0];
    const at = new Date().toISOString();
    const event = { source: 'minecraft', protocol: 'agent-mc/v1', ts: at, run: body.journal.run, cursor: 42,
      type: 'minecraft.event', text: 'native transition', origin: 'external', contextDelivery: 'deliver',
      meta: { worldTransition: { from, to, dimensionType: 'minecraft:overworld' } } } as EventEnvelope;
    observe(event, () => latest);
    const [notice] = push.mock.calls.at(-1)!.arguments;
    assert.equal(notice.ts, at);
    assert.equal(notice.meta?.world, to);
    assert.match(notice.text, /^\[Minecraft · Sandbox · minecraft:world_new\]/u);
    assert.deepEqual(notice.meta?.worldTransition, event.meta?.worldTransition);
    assert.equal(await deferred.mock.calls.at(-1)!.arguments[0].render(), null);

    const beforeRetry = deferred.mock.callCount();
    const fresh = { ...event, type: 'minecraft.snapshot', cursor: 43, meta: undefined };
    latest = facts(to, 'coordinates from a previous visit to the destination', Date.parse(at) - 1);
    observe(fresh, () => latest);
    assert.equal(deferred.mock.callCount(), beforeRetry);

    latest = facts(to, scene);
    observe(fresh, () => latest);
    const arrival = await deferred.mock.calls.at(-1)!.arguments[0].render() as string;
    assert.match(arrival, /坐标不通用/u);
    assert.match(arrival, /目标:#2 v1 登高\[里程碑:0\/2\]/u);
    assert.doesNotMatch(arrival, /旧世界任务|old world coordinates/u);
    world.onRunPhase!({ state: 'handoff', running: [], enteredAt: new Date().toISOString() });
    const [baseline, scheduling] = deferred.mock.calls.at(-1)!.arguments;
    assert.equal(scheduling?.trigger, 'piggyback');
    latest = facts(to, scene, Date.now(), '目标:#2 v2 登高[里程碑:1/2]');
    const recovered = await baseline.render() as string;
    assert.match(recovered, /\[当前现场\]\n世界 minecraft:world_new/u,
      'handoff needs a fresh complete baseline even inside the normal debounce interval');
    assert.match(recovered, /目标:#2 v2 登高\[里程碑:1\/2\]/u);
    assert.doesNotMatch(recovered, /旧世界任务|旧世界坐标|里程碑:0\/2/u);
    const count = deferred.mock.callCount();
    observe({ ...fresh, cursor: 44 }, () => latest);
    assert.equal(deferred.mock.callCount(), count);

    observe({ ...event, cursor: 45, meta: { worldTransition: { from: to, to: null, dimensionType: null } } }, () => latest);
    const [unknownDestination] = push.mock.calls.at(-1)!.arguments;
    assert.equal(unknownDestination.meta?.world, undefined);
    assert.match(unknownDestination.text, /^\[Minecraft · Sandbox\] native transition$/u);
    assert.equal(deferred.mock.callCount(), count);
  } finally {
    await world.stop();
  }
});

test('mc_options and environmental mc_policy reach the SDK independently on non-qiandengji servers', async t => {
  const { world, host } = fixture(t);
  t.mock.method(MinecraftAgentClient.prototype, 'connect', async () => {});
  t.mock.method(MinecraftAgentClient.prototype, 'disconnect', async () => {});
  const beginTurn = t.mock.method(MinecraftAgentClient.prototype, 'beginTurn', () => ({ id: 'turn-never' }));
  const call = t.mock.method(MinecraftAgentClient.prototype, 'call', async () => ({ text: 'exploration options' }));
  const signal = new AbortController().signal;
  await world.start(host);
  try {
    const tool = world.tools().find(item => item.name === 'mc_options')!;
    assert.ok(tool);
    const query = { intent: 'explore' };
    await tool.handler(query, { role: 'main', round: 1, log: host.log, callId: 'opt-1', signal });
    const policy = { emergencyDrown: 'off' };
    const policyTool = world.tools().find(item => item.name === 'mc_policy')!;
    await policyTool.handler(policy, { role: 'main', round: 1, log: host.log, callId: 'policy-1', signal });
    assert.equal(beginTurn.mock.callCount(), 0);
    assert.deepEqual(call.mock.calls.map(row => row.arguments), [
      ['mc_options', query, { requestId: 'opt-1', signal, turnId: undefined }],
      ['mc_policy', policy, { requestId: 'policy-1', signal, turnId: undefined }],
    ]);
  } finally {
    await world.stop();
  }
});

test('System 1 combat driver stays disabled by default and polls hostTactics in shadow/act modes when System 1 is configured', async t => {
  const { host } = fixture(t);
  const calls: Array<Record<string, unknown>> = [];
  const fakeBody = {
    async hostTactics(args: { battlefield: true } | { choice: Record<string, unknown> }) {
      calls.push(args);
      return { text: '{}' };
    },
  };
  const fakeDecisions = {
    async request() {
      return { answers: {}, model: 'fixture', latency_ms: 5 };
    },
  };

  assert.equal(createSystem1CombatDriver({ system1CombatMode: 'off', system1TimeoutMs: 1200 }, fakeBody, fakeDecisions, undefined, host.log), null);
  assert.equal(createSystem1CombatDriver({ system1CombatMode: 'act', system1TimeoutMs: 1200 }, fakeBody, undefined, undefined, host.log), null);

  const driver = createSystem1CombatDriver({ system1CombatMode: 'shadow', system1TimeoutMs: 1200 }, fakeBody, fakeDecisions, undefined, host.log);
  assert.ok(driver);
  driver.start();
  await new Promise(r => setTimeout(r, 25));
  driver.stop();
  assert.deepEqual(calls[0], { battlefield: true });

  // World lifecycle also starts and stops the wired HostCombatDriver when system1CombatMode is shadow/act
  const { world, host: liveHost } = fixture(t, false, {
    system1Protocol: 'native',
    system1Endpoint: 'http://127.0.0.1:4000/v1/systemone',
    system1Model: 'fixture',
    system1CombatMode: 'shadow',
  });
  t.mock.method(MinecraftAgentClient.prototype, 'connect', async () => {});
  t.mock.method(MinecraftAgentClient.prototype, 'disconnect', async () => {});
  const hostTactics = t.mock.method(MinecraftAgentClient.prototype, 'hostTactics', async () => ({ text: '{}' }));
  await world.start(liveHost);
  await new Promise(r => setTimeout(r, 25));
  await world.stop();
  assert.ok(hostTactics.mock.callCount() >= 1);
  assert.deepEqual(hostTactics.mock.calls[0]?.arguments[0], { battlefield: true });
});

test('IdleReadinessWakePolicy flushes bounded initial and retry cues during continuous body idle even without presentationActivity', async t => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: 1_000_000 });
  const { world, host } = fixture(t, false);
  t.mock.method(MinecraftAgentClient.prototype, 'connect', async () => {});
  t.mock.method(MinecraftAgentClient.prototype, 'disconnect', async () => {});
  let mode: 'idle' | 'travel' = 'idle';
  t.mock.method(MinecraftAgentClient.prototype, 'status', () => ({
    connection: { ready: true },
    facts: {
      world: { key: 'minecraft:world_new', source: 'vanilla-login', dimensionType: 'minecraft:overworld' },
      performanceActivity: { mode, observedAt: Date.now(), activityId: `act:${mode}`, scopeId: 'native-scope' },
    },
  }));
  const push = t.mock.method(host, 'pushEvent');
  await world.start(host);
  try {
    assert.equal(push.mock.callCount(), 0);

    t.mock.timers.tick(5_000);
    assert.equal(push.mock.callCount(), 0);

    // 10s continuous idle emits 'initial' flush cue
    t.mock.timers.tick(5_000);
    assert.equal(push.mock.callCount(), 1);
    const [initialEvent, initialOpts] = push.mock.calls[0].arguments;
    assert.equal(initialEvent.type, 'mc-task-agent.observation');
    assert.deepEqual(initialOpts, { trigger: 'flush' });
    assert.equal(initialEvent.meta?.idleReadinessCue, 'initial');
    assert.equal(initialEvent.meta?.idleSeconds, 10);
    assert.match(initialEvent.text, /距首次空闲采样约 10 秒/);
    assert.doesNotMatch(initialEvent.text, /原地|重新提交|mc_bag/);
    assert.match(initialEvent.text, /按现有计划和授权继续下一步/);

    // 20s later emits single 'retry' flush cue, then stays quiet
    t.mock.timers.tick(20_000);
    assert.equal(push.mock.callCount(), 2);
    assert.equal(push.mock.calls[1].arguments[0].meta?.idleReadinessCue, 'retry');
    const retry = push.mock.calls[1].arguments[0].text;
    assert.match(retry, /不要只反复观察或记笔记/);
    assert.match(retry, /未执行，本轮修正后重新提交/);
    assert.match(retry, /只续未完成的部分/);
    assert.match(retry, /缺资料才查 mc_bag 或 mc_options {"intent":"explore"}/);
    assert.match(retry, /尊重停止要求和明确的等待条件/);

    t.mock.timers.tick(300_000);
    assert.equal(push.mock.callCount(), 2);

    // Native travel then idle again resets for a new initial cue.
    mode = 'travel';
    t.mock.timers.tick(5_000);
    mode = 'idle';
    t.mock.timers.tick(5_000); // first idle sample initializes idleSinceMs
    assert.equal(push.mock.callCount(), 2);
    t.mock.timers.tick(10_000);
    assert.equal(push.mock.callCount(), 3);
    assert.equal(push.mock.calls[2].arguments[0].meta?.idleReadinessCue, 'initial');
  } finally {
    await world.stop();
  }
});

test('idle cues require fresh samples and a known current World, and stop with the connection', async t => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: 1_000_000 });
  const { world, host } = fixture(t, false);
  t.mock.method(MinecraftAgentClient.prototype, 'connect', async () => {});
  t.mock.method(MinecraftAgentClient.prototype, 'disconnect', async () => {});
  let sampleAge = 0;
  let worldKnown = false;
  t.mock.method(MinecraftAgentClient.prototype, 'status', () => ({
    connection: { ready: true },
    facts: {
      ...(worldKnown ? { world: { key: 'minecraft:world_new', source: 'vanilla-login' } } : {}),
      performanceActivity: { mode: 'idle', observedAt: Date.now() - sampleAge, activityId: 'act:idle', scopeId: 'native-scope' },
    },
  }));
  const push = t.mock.method(host, 'pushEvent');
  await world.start(host);
  try {
    t.mock.timers.tick(120_000);
    assert.equal(push.mock.callCount(), 0);
    worldKnown = true;
    sampleAge = 12_000;
    t.mock.timers.tick(120_000);
    assert.equal(push.mock.callCount(), 0);
    sampleAge = 0;
    t.mock.timers.tick(5_000);
    t.mock.timers.tick(5_000);
    assert.equal(push.mock.callCount(), 0);
    t.mock.timers.tick(5_000);
    assert.equal(push.mock.callCount(), 1);
    assert.equal(push.mock.calls[0].arguments[0].meta?.world, 'minecraft:world_new');
  } finally {
    await world.stop();
  }
  t.mock.timers.tick(120_000);
  assert.equal(push.mock.callCount(), 1);
});

test('the published prompt matches the runtime policy for idle cues', () => {
  const prompt = readFileSync(new URL('../src/ENV_PROMPT.md', import.meta.url), 'utf8');
  const describe = JSON.parse(readFileSync(new URL('../describe.json', import.meta.url), 'utf8'));
  const published = describe.prompts.find((entry: { role: string }) => entry.role === 'envPrompt');
  assert.equal(published.content.replace(/\r\n/g, '\n'), prompt.replace(/\r\n/g, '\n'));
  assert.match(prompt, /explicit stop or hold, required approvals, and server rules/);
  assert.match(prompt, /intentional rest or a wait with a concrete condition/);
});

test('idle readiness resets on accepted physical work and verified terminal effects between polls', async t => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: 2_000_000 });
  const { world, host } = fixture(t, false);
  const connect = t.mock.method(MinecraftAgentClient.prototype, 'connect', async () => {});
  t.mock.method(MinecraftAgentClient.prototype, 'disconnect', async () => {});
  t.mock.method(MinecraftAgentClient.prototype, 'call', async () => ({ text: 'Task accepted',
    execution: { id: 'admitted:1', kind: 'task', phase: 'accepted', terminal: false, goalCompleted: false } }));
  const facts: WorldRequestFacts = {
    world: { schema: 'agent-mc-world-identity/v1', key: 'minecraft:world_new', uuid: null, instanceId: null, dimensionType: 'overworld',
      source: 'vanilla-login', revision: 1, observedAt: null },
    text: 'scene', snapshotTypes: [], parts: [{ key: 'place', text: 'scene' }],
  };
  t.mock.method(MinecraftAgentClient.prototype, 'status', () => ({
    connection: { ready: true },
    facts: {
      ...facts,
      performanceActivity: { mode: 'idle', observedAt: Date.now(), activityId: 'act:idle', scopeId: 'native-scope' },
    },
  }));
  const push = t.mock.method(host, 'pushEvent');
  await world.start(host);
  try {
    const body = connect.mock.calls[0].this as unknown as { journal: { run: string }; options: MinecraftClientOptions };
    const observe = body.options.eventObservers![0];

    // 1) Tick 5s (just before 10s threshold since initial poll at t=0), then dispatch accepted mc_do between 5s polls
    t.mock.timers.tick(5_000);
    assert.equal(push.mock.callCount(), 0);
    const mcDo = world.tools().find(item => item.name === 'mc_do')!;
    await mcDo.handler({ steps: [{ skill: 'goto', at: [1, 64, 1] }] }, { role: 'main', log: host.log });

    // Next 5s poll starts a fresh idle window instead of firing at original 10s
    t.mock.timers.tick(5_000);
    assert.equal(push.mock.callCount(), 0);

    // 2) Tick 5s into fresh window, then emit a verified native effect between polls.
    t.mock.timers.tick(5_000);
    observe({
      source: 'minecraft', protocol: 'agent-mc/v1', ts: new Date().toISOString(), run: body.journal.run, cursor: 101,
      type: 'minecraft.task', text: 'working', origin: 'external', contextDelivery: 'deliver',
      execution: { id: 'task-1', kind: 'task', phase: 'completed', terminal: true, goalCompleted: false,
        evidence: { steps: [{ skill: 'goto', outcome: 'ok',
          observedEffect: { schema: 'agent-mc-observed-effect/v1', changed: { position: true } } }] } },
    } as EventEnvelope, () => facts);

    // First poll at +5s initializes fresh idle window; second +5s poll (5s elapsed) stays quiet
    t.mock.timers.tick(5_000);
    t.mock.timers.tick(5_000);
    assert.equal(push.mock.calls.some(call => call.arguments[0].meta?.idleReadinessCue), false);

    // 10s after reset poll fires 'initial'
    t.mock.timers.tick(5_000);
    assert.deepEqual(push.mock.calls.flatMap(call => call.arguments[0].meta?.idleReadinessCue ?? []), ['initial']);
  } finally {
    await world.stop();
  }
});

test('idle recheck follows the same verified goal revision once after a proof gap', async t => {
  const now = 3_000_000;
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now });
  const { world, host } = fixture(t, false);
  t.mock.method(MinecraftAgentClient.prototype, 'connect', async () => {});
  t.mock.method(MinecraftAgentClient.prototype, 'disconnect', async () => {});
  t.mock.method(MinecraftAgentClient.prototype, 'status', () => ({
    connection: { ready: true },
    facts: {
      world: { key: 'minecraft:overworld', source: 'vanilla-login', dimensionType: 'minecraft:overworld' },
      performanceActivity: { mode: 'idle', observedAt: Date.now(), activityId: 'act:idle', scopeId: 'native-scope' },
      idleWork: { sampledAtMs: Date.now(), ...(Date.now() >= now + 43_000 && Date.now() < now + 65_000
        ? { admissionReview: [{ slot: 3, revision: 3 }, { slot: 4, revision: 2 }] }
        : { goal: { slot: 4, revision: 2, text: '远行', next: '前往目的地', completed: 0, total: 3 } }) },
    },
  }));
  const push = t.mock.method(host, 'pushEvent');
  await world.start(host);
  try {
    for (let n = 0; n < 40; n++) t.mock.timers.tick(5_000);
    const cues = push.mock.calls.map(call => call.arguments[0]).filter(row => row.meta?.idleReadinessCue);
    assert.deepEqual(cues.map(row => row.meta?.idleReadinessCue), ['initial', 'retry', 'recheck', 'recheck']);
    assert.deepEqual(cues[2].meta?.admissionReview, [{ slot: 3, revision: 3 }, { slot: 4, revision: 2 }]);
    assert.equal(cues[3].meta?.admissionRestored, true);
  } finally { await world.stop(); }
});

test('retains idle continuation after a read-only response, caps follow-up, and respects an operator stop', async t => {
  const now = 3_000_000;
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now });
  const { world, host } = fixture(t, false);
  t.mock.method(MinecraftAgentClient.prototype, 'connect', async () => {});
  t.mock.method(MinecraftAgentClient.prototype, 'disconnect', async () => {});
  t.mock.method(MinecraftAgentClient.prototype, 'call', async (name: string) => name === 'mc_stop' ? { text: 'stopped' }
    : { text: 'Task accepted', execution: { id: 'admitted:1', kind: 'task', phase: 'accepted', terminal: false, goalCompleted: false } });
  let completed = 0;
  let mode: 'idle' | 'busy' = 'idle';
  t.mock.method(MinecraftAgentClient.prototype, 'status', () => ({
    connection: { ready: true },
    facts: {
      world: { key: 'minecraft:world_new', source: 'vanilla-login', dimensionType: 'minecraft:overworld' },
      performanceActivity: { mode, observedAt: Date.now(), activityId: `act:${mode}`, scopeId: 'native-scope' },
      idleWork: { sampledAtMs: Date.now(), goal: { slot: 2, revision: 3, text: '备好远行工具', next: '补供给', completed, total: 3 },
        furnace: { at: [2, 64, 2], loadedAtMs: now - 1000, estimatedDoneAtMs: now + 600_000 } },
    },
  }));
  const push = t.mock.method(host, 'pushEvent');
  const cue = () => push.mock.calls.map(call => call.arguments[0]).filter(row => row.meta?.idleReadinessCue);
  await world.start(host);
  try {
    t.mock.timers.tick(10_000);
    assert.deepEqual(cue().map(row => row.meta?.idleReadinessCue), ['initial']);
    assert.match(cue()[0].text, /#2 v3.*补供给/);
    assert.match(cue()[0].text, /后台烧炼.*身体可以同时做别的事/);
    const mcDo = world.tools().find(item => item.name === 'mc_do')!;
    await mcDo.handler({ steps: [{ skill: 'observe', mode: 'voxels', bounds: [-1, 0, -1, 1, 1, 1] }] },
      { role: 'main', log: host.log });
    world.onTurnEnded?.();
    t.mock.timers.tick(15_000);
    mode = 'busy';
    t.mock.timers.tick(5_000);
    assert.equal(cue().length, 1);
    mode = 'idle';
    t.mock.timers.tick(5_000);
    assert.deepEqual(cue().map(row => row.meta?.idleReadinessCue), ['initial', 'retry']);
    t.mock.timers.tick(25_000);
    assert.deepEqual(cue().map(row => row.meta?.idleReadinessCue), ['initial', 'retry', 'recheck']);
    t.mock.timers.tick(150_000);
    assert.equal(cue().length, 3);

    completed=1;
    t.mock.timers.tick(10_000);
    assert.deepEqual(cue().map(row=>row.meta?.idleReadinessCue),['initial','retry','recheck','recheck']);
    completed=0; t.mock.timers.tick(30_000); completed=1; t.mock.timers.tick(90_000);
    assert.equal(cue().length,4);
    completed=2;
    const stop = world.tools().find(item => item.name === 'mc_stop')!;
    await stop.handler({}, { role: 'operator', log: host.log });
    t.mock.timers.tick(600_000);
    assert.equal(cue().length, 4);
    await mcDo.handler({ steps: [{ skill: 'goto', at: [1, 64, 1] }] }, { role: 'main', log: host.log });
    mode = 'busy';
    t.mock.timers.tick(70_000);
    assert.equal(cue().length, 4);
    mode = 'idle';
    t.mock.timers.tick(5_000);
    t.mock.timers.tick(10_000);
    assert.equal(cue().at(-1)?.meta?.idleReadinessCue, 'initial');
  } finally {
    await world.stop();
  }
});

test('an unresolved failure gets two late decisions, preserving the clock across no-op travel and end_turn', async t => {
  const at = 5_000_000;
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: at });
  const { world, host } = fixture(t);
  const connect = t.mock.method(MinecraftAgentClient.prototype, 'connect', async () => {});
  t.mock.method(MinecraftAgentClient.prototype, 'disconnect', async () => {});
  const call = t.mock.method(MinecraftAgentClient.prototype, 'call', async () => ({ text: 'accepted',
    execution: { kind: 'task', id: 'run:43', phase: 'accepted', terminal: false, goalCompleted: false } }));
  const facts = (): WorldRequestFacts & { readiness: unknown } => ({
    text: '', snapshotTypes: [],
    world: { schema: 'agent-mc-world-identity/v1', key: 'ridge', uuid: null, instanceId: null, dimensionType: 'overworld',
      source: 'vanilla-login', revision: 1, observedAt: null },
    liveQueue: { observedAt: Date.now(), running: null, waiting: [], hold: null },
    readiness: { at: Date.now(), gates: [], ...(Date.now() >= at + 60_000 ? {afterBlock:{slot:2, at:at - 2}} : {}) },
    performanceActivity: { mode: 'idle', observedAt: Date.now(), activityId:'idle', scopeId:'ridge' },
    idleWork: { sampledAtMs: Date.now(), goal: { slot: 2, revision: 3, text:'修箭楼', next:'回到地面', completed:0, total:2 } },
  });
  t.mock.method(MinecraftAgentClient.prototype, 'status', () => ({ connection: { ready:true }, facts:facts() }));
  const push = t.mock.method(host, 'pushEvent');
  const cues = () => push.mock.calls.map(row => row.arguments[0]).filter(e => e.meta?.idleReadinessCue);
  const tick = (seconds:number) => { for (let i = 0; i < seconds; i += 5) t.mock.timers.tick(5000); };
  await world.start(host);
  try {
    const body = connect.mock.calls[0].this as unknown as { journal:{run:string}; options:MinecraftClientOptions };
    const report = (id:number, phase:string, moved = false) => body.options.eventObservers![0]({
      source:'minecraft', type:'minecraft.task', origin:'external', text:'receipt', ts:new Date().toISOString(),
      run:body.journal.run, cursor:id,
      meta: phase === 'blocked' ? {repeatFailure:{scope:'target',attempts:2,observation:'unchanged'}} : {},
      execution: { id:'run:' + id, kind:'task', terminal:true, phase, goalCompleted:false,
        evidence: {steps: phase === 'blocked' ? [{skill:'collect',outcome:'fail'}] : [{skill:'goto',outcome:'ok',
          observedEffect:{schema:'agent-mc-observed-effect/v1',changed:{position:moved}}}]} },
    } as EventEnvelope, facts);
    report(42, 'blocked');
    tick(55);
    assert.deepEqual(cues().map(e => e.meta?.idleSeconds), [10,30,55]);
    world.onTurnEnded?.();
    tick(45);
    const go = world.tools().find(item => item.name === 'mc_do')!;
    await go.handler({steps:[{skill:'goto',at:[9,4]}]}, {role:'main',log:host.log});
    report(43, 'completed');
    tick(10);
    report(44, 'partial');
    tick(130);
    const escalates='takeIdleRecovery' in IdleReadinessWakePolicy.prototype;
    assert.deepEqual(cues().filter(e=>!e.meta?.idleRecoveryAttempt).map(e => e.meta?.idleSeconds), [10,30,55,120,240]);
    if(escalates) assert.deepEqual(cues().filter(e=>e.meta?.idleRecoveryAttempt).map(e=>e.meta?.idleSeconds),[180]);
    if ('followThrough' in IdleReadinessWakePolicy.prototype) {
      assert.equal(cues()[0].meta?.progressRecheck,undefined);
      assert.deepEqual(cues()[2].meta?.progressRecheck,{slot:2,revision:3,observations:3});
      assert.match(cues()[2].text,/还没有推进凭证/);
    }
    assert.match(cues()[3].text, /run:42[\s\S]*无需再等[\s\S]*停手[\s\S]*水平距离/);
    tick(395);
    assert.equal(cues().length, escalates ? 8 : 5);
    if(escalates){
      const late=cues().filter(e=>e.meta?.idleRecoveryAttempt);
      assert.deepEqual(late.map(e=>e.meta?.idleSeconds),[180,300,600]);
      assert.deepEqual(late.map(e=>e.meta?.idleRecoveryAttempt),[1,2,3]);
      for(const cue of late) assert.doesNotMatch(cue.text,/run:42|重新提交|继续重试/);
    }
    assert.equal(call.mock.callCount(), 1);
    report(45, 'completed', true);
    tick(15);
    assert.equal(cues().at(-1)?.meta?.idleReadinessCue, 'initial');
    assert.doesNotMatch(cues().at(-1)!.text, /run:42|无需再等/);
  } finally { await world.stop(); }
});

test('a same-connection native world change clears the earlier blocked cue', async t => {
  const now = 5_000_000;
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now });
  const { world, host } = fixture(t);
  const connect = t.mock.method(MinecraftAgentClient.prototype, 'connect', async () => {});
  t.mock.method(MinecraftAgentClient.prototype, 'disconnect', async () => {});
  let key = 'minecraft:first';
  const facts = (): WorldRequestFacts => ({
    text: '', snapshotTypes: [],
    world: { schema: 'agent-mc-world-identity/v1', key, uuid: null, instanceId: null, dimensionType: 'overworld',
      source: 'vanilla-login', revision: 1, observedAt: null },
    performanceActivity: { mode: 'idle', observedAt: Date.now(), activityId: `act:${key}`, scopeId: key },
  });
  t.mock.method(MinecraftAgentClient.prototype, 'status', () => ({ connection: { ready: true }, facts: facts() }));
  const push = t.mock.method(host, 'pushEvent');
  const cues = () => push.mock.calls.map(call => call.arguments[0]).filter(row => row.meta?.idleReadinessCue);
  await world.start(host);
  try {
    const body = connect.mock.calls[0].this as unknown as { journal: { run: string }; options: MinecraftClientOptions };
    body.options.eventObservers![0]({
      type: 'minecraft.task', text: 'blocked', source: 'minecraft', origin: 'external',
      ts: new Date().toISOString(), run: body.journal.run, cursor: 1,
      execution: { id: 'world-one:22', kind: 'task', terminal: true, phase: 'blocked', goalCompleted: false },
    }, facts);
    t.mock.timers.tick(10_000);
    assert.match(cues()[0].text, /world-one:22/);
    key = 'minecraft:second';
    t.mock.timers.tick(5_000);
    t.mock.timers.tick(10_000);
    assert.match(cues().at(-1)!.text, /minecraft:second/);
    assert.doesNotMatch(cues().at(-1)!.text, /world-one:22/);
    t.mock.timers.tick(20_000);
    t.mock.timers.tick(25_000);
    assert.deepEqual(cues().map(cue => cue.meta?.idleReadinessCue), ['initial', 'initial', 'retry']);
  } finally {
    await world.stop();
  }
});

test('opt-in parameter outlines retain native scheduling, exact mounted help and validation before starting a turn', async t => {
  const { world, host } = fixture(t, false, { deferToolParameters: true });
  const normal = fixture(t).world.tools();
  const disconnect = t.mock.method(MinecraftAgentClient.prototype, 'disconnect', async () => {});
  t.mock.method(MinecraftAgentClient.prototype, 'connect', async () => {});
  const begin = t.mock.method(MinecraftAgentClient.prototype, 'beginTurn', () => ({ id: 'turn-b' }));
  t.mock.method(MinecraftAgentClient.prototype, 'endTurn', async () => {});
  const call = t.mock.method(MinecraftAgentClient.prototype, 'call', async () => ({ text: 'native' }));
  await world.start(host);
  try {
    const tools = world.tools();
    assert.deepEqual(tools.map(t => t.name), normal.map(t => t.name));
    const find = (name: string) => tools.find(t => t.name === name)!;
    const scout = find('mc_scout');
    const before = normal.find(t => t.name === scout.name)!;
    assert.ok(JSON.stringify(scout.parameters).length < JSON.stringify(before.parameters).length);
    assert.deepEqual(scout.tags, before.tags);
    assert.equal(scout.barrierAfter, before.barrierAfter);
    assert.deepEqual(find('mc_do').parameters, normal.find(t => t.name === 'mc_do')!.parameters);
    const ctx = { role: 'main', round: 2, callId: 'native-7', log: host.log };
    const help = find('mc_tool_help');
    const exact = MINECRAFT_TOOL_DECLS.find(t => t.name === scout.name)!.parameters;
    const detail = await help.handler({ name: scout.name, full: true }, ctx) as { text: string; data?: { schema?: unknown } };
    assert.equal(JSON.parse(detail.text).exactSchema, 'data.schema');
    assert.equal(JSON.parse(detail.text).schema, undefined);
    assert.ok(detail.text.length <= 1_800);
    assert.deepEqual(detail.data?.schema, exact);
    const stepName = '/properties/steps/items/properties/skill';
    const skill = await help.handler({ name: scout.name, path: stepName, full: true }, ctx) as { text: string };
    const tree = exact as { properties: { steps: { items: { properties: { skill: unknown } } } } };
    assert.deepEqual(JSON.parse(skill.text).schema, tree.properties.steps.items.properties.skill);
    const names = JSON.parse((await help.handler({}, ctx) as { text: string }).text).tools.map((t: { name: string }) => t.name);
    assert.deepEqual(names, tools.map(t => t.name));
    assert.equal((await help.handler({ name: 'mc_cast', full: true }, ctx) as { failed?: boolean }).failed, true);
    const bad = await scout.handler({ steps: [{ skill: 'invalid' }] }, ctx) as { failed?: boolean; text: string };
    assert.equal(bad.failed, true);
    assert.equal(JSON.parse(bad.text).executed, false);
    await assert.rejects(async () => scout.handler({}, { ...ctx, signal: AbortSignal.abort() }));
    assert.equal(begin.mock.callCount(), 0);
    assert.equal(call.mock.callCount(), 0);
    await find('mc_policy').handler({}, ctx);
    assert.equal(call.mock.calls[0].arguments[0], 'mc_policy');
    assert.deepEqual(call.mock.calls[0].arguments[2], { requestId: 'native-7', signal: undefined, turnId: undefined });
    assert.equal(begin.mock.callCount(), 0);
  } finally { await world.stop(); }
  assert.equal(disconnect.mock.callCount(), 1);
});

test('a silent water transition refreshes travel on the next delivery without waking the host', async t => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: 1_000_000 });
  const { world, host } = fixture(t);
  let boat = '';
  t.mock.method(MinecraftAgentClient.prototype, 'connect', async () => {});
  t.mock.method(MinecraftAgentClient.prototype, 'disconnect', async () => {});
  t.mock.method(MinecraftAgentClient.prototype, 'status', () => ({ connection: { ready: true }, facts: {
    world: { key: 'minecraft:overworld', source: 'vanilla-login' },
    decision: { sampledAtMs: Date.now(), state: {} }, text: '', snapshotTypes: [],
    parts: [{ key: 'place', text: 'shore' }, ...(boat ? [{ key: 'travelOptions', text: boat }] : [])],
  } }));
  const push = t.mock.method(host, 'pushEvent');
  const deferred = t.mock.method(host, 'pushDeferred');
  const render = () => deferred.mock.calls.at(-1)!.arguments[0].render();
  await world.start(host);
  try {
    assert.match(await render() as string, /shore/);
    boat = 'boat id 451';
    t.mock.timers.tick(5_000);
    assert.equal(deferred.mock.calls.at(-1)!.arguments[1]?.trigger, 'piggyback');
    assert.match(await render() as string, /boat id 451/);
    boat = '';
    t.mock.timers.tick(5_000);
    assert.match(await render() as string, /失效.*travelOptions/);
    t.mock.timers.tick(5_000);
    assert.equal(deferred.mock.callCount(), 3);
    assert.equal(push.mock.callCount(), 0);
  } finally { await world.stop(); }
});

test('a stable parked boat can wake the planner without changing performance, driving or bypassing a stop', async t => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: 1_000_000 });
  const { world, host } = fixture(t, true);
  t.mock.method(MinecraftAgentClient.prototype, 'connect', async () => {});
  t.mock.method(MinecraftAgentClient.prototype, 'disconnect', async () => {});
  const call = t.mock.method(MinecraftAgentClient.prototype, 'call', async () => ({ text: 'stopped' }));
  let ready = true, key = 'minecraft:overworld', mode = 'busy', id: number | undefined, x = 0;
  t.mock.method(MinecraftAgentClient.prototype, 'status', () => ({
    connection: { ready },
    facts: {
      world: { key, source: 'vanilla-login' },
      performanceActivity: { mode, observedAt: Date.now(), activityId: 'occupied', scopeId: 'native',
        parkedBoatId: id, parkedBoatPosition: { x, y: 63, z: 9 } },
    },
  }));
  const push = t.mock.method(host, 'pushEvent');
  const cues = () => push.mock.calls.filter(row => row.arguments[0].meta?.idleReadinessCue);
  const tick = (ms: number) => { for (let n = 0; n < ms; n += 5_000) t.mock.timers.tick(5_000); };
  await world.start(host);
  try {
    tick(90_000); // legacy busy, unsafe body or another mount
    id = -1; tick(65_000);
    id = 7; x = NaN; tick(65_000);
    x = 0; mode = 'travel'; tick(65_000);
    mode = 'busy';
    for (let i = 0; i < 15; i++) { x += 0.11; tick(5_000); } // cumulative drift
    x = 5; tick(5_000);
    id = 8; tick(5_000);
    key = 'minecraft:world_new'; tick(5_000);
    ready = false; tick(5_000);
    ready = true; tick(5_000);
    id = undefined; tick(5_000); // busy safety sample interrupts the parked interval
    id = 8; tick(5_000);
    assert.equal(cues().length, 0);
    x += 0.01; tick(10_000);
    const [event, delivery] = cues()[0].arguments;
    assert.deepEqual(delivery, { trigger: 'flush' });
    assert.equal(event.meta?.idleSeconds, 10);
    assert.match(event.text, /仍在船上.*8.*驾驶.*归属/);
    assert.ok(push.mock.calls.some(row => (row.arguments[0].meta?.performanceActivity as { mode?: string })?.mode === 'busy'));
    assert.ok(!push.mock.calls.some(row => (row.arguments[0].meta?.performanceActivity as { mode?: string })?.mode === 'idle'));
    tick(360_000);
    assert.deepEqual(cues().map(row => row.arguments[0].meta?.idleReadinessCue), ['initial', 'retry']);
    assert.equal(call.mock.callCount(), 0);
    await world.tools().find(item => item.name === 'mc_stop')!.handler({}, { role: 'operator', log: host.log });
    id = 9; tick(300_000);
    assert.equal(cues().length, 2);
  } finally { await world.stop(); }
});

test('exposes resolved public join address via viewerServerAddress in envPromptVars', async t => {
  const dataDir = mkdtempSync(join(tmpdir(), 'mc-task-addr-'));
  t.after(() => rmSync(dataDir, { recursive: true, force: true }));
  writeFileSync(join(dataDir, 'client.json'), JSON.stringify({
    dataDir: './body',
    world: {
      host: 'play.simpfun.cn',
      port: 42539,
      viewerServerAddress: '9666.uno:42539',
      username: 'TestPlayer',
      version: '1.21.11',
    },
  }));
  const cfg = { ...definition.defaults(), enabled: true, clientConfig: 'client.json', scopeLabel: 'TIG' };
  const context: WorldContext<typeof cfg> = {
    cfg, id: definition.id, botName: 'Test Persona', timezone: 'UTC', botDir: dataDir,
    dataDir, packageDir: dataDir, repoRoot: dataDir, secret: () => '', storeSecret() {}, persist() {}, restart: async () => {},
  };
  const world = definition.create(context);
  const host: Parameters<World['start']>[0] = {
    log: nullLogger(),
    async pushEvent({ blobs: _blobs, ...event }) { return { ...event, cursor: 1, origin: event.origin ?? 'external' }; },
    pushDeferred() {}, drainPendingEvents: async () => [], reportUsage() {}, blob: () => null,
    store: { get: () => undefined, latestCursor: () => 0, range: () => [], around: () => [], grep: () => [] },
    modelFacts: { model: () => 'fixture', accepts: () => false, contextWindow: () => undefined },
  };
  t.mock.method(MinecraftAgentClient.prototype, 'connect', async () => {});
  t.mock.method(MinecraftAgentClient.prototype, 'disconnect', async () => {});

  assert.equal((await world.envPromptVars?.() as Record<string, string> | null)?.serverAddressLine, '');
  await world.start(host);
  try {
    const vars = (await world.envPromptVars?.()) as Record<string, string>;
    assert.equal(vars.serverAddressLine, ' Public join address: 9666.uno:42539.');
  } finally {
    await world.stop();
  }
});

test('onHandoffEnded re-arms a forced full scene baseline when facts already arrived', async t => {
  const { world, host } = fixture(t);
  t.mock.method(MinecraftAgentClient.prototype, 'connect', async () => {});
  t.mock.method(MinecraftAgentClient.prototype, 'disconnect', async () => {});
  t.mock.method(MinecraftAgentClient.prototype, 'status', () => ({
    connection: { ready: true },
    facts: {
      world: { key: 'minecraft:overworld', source: 'vanilla-login' },
      decision: { sampledAtMs: Date.now(), state: {} },
      parts: [{ key: 'place', text: 'pos=(1,64,2) overworld' }],
    },
  }));
  const deferred: Array<{ render: () => unknown }> = [];
  host.pushDeferred = (entry: { render: () => unknown }) => { deferred.push(entry); };
  await world.start(host);
  try {
    // Drain initial armScene snapshot so the next diff would normally be delta/null
    const first = deferred.at(-1)?.render();
    assert.ok(typeof first === 'string' && first.includes('[当前现场]'));
    deferred.length = 0;
    world.onHandoffEnded?.();
    assert.equal(deferred.length, 1);
    const reanchored = deferred[0]!.render();
    assert.ok(typeof reanchored === 'string' && reanchored.includes('[当前现场]'));
  } finally {
    await world.stop();
  }
});

test('System 1 accepts up to 5000ms timeout and reports usage cleanly when cached_input_tokens is null', async t => {
  const { host } = fixture(t);
  const cfg = {
    ...definition.defaults(),
    system1Protocol: 'native' as const,
    system1Endpoint: 'http://127.0.0.1:4000/v1/systemone',
    system1Model: 'StartLux-Decision-v1.1-2B-Instant',
    system1TimeoutMs: 2500,
  };
  assert.equal(system1Settings(cfg)?.timeoutMs, 2500);
  assert.equal(system1Settings({ ...cfg, system1TimeoutMs: 5000 })?.timeoutMs, 5000);
  assert.throws(() => system1Settings({ ...cfg, system1TimeoutMs: 5001 }), /100–5000/);

  const reported: Array<{ usage: unknown; meta: unknown }> = [];
  const emitted: Array<{ message: string }> = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async () => Response.json({
    model: 'StartLux-Decision-v1.1-2B-Instant',
    answers: { action: { type: 'choice', choice: 'keep', confidence: 0.9, probabilities: { keep: 0.9, flee: 0.1 } } },
    usage: { input_tokens: 1050, output_tokens: 1, cached_input_tokens: null },
  })) as typeof globalThis.fetch;
  try {
    const port = minecraftSystem1(cfg, {
      ...host,
      reportUsage(usage: unknown, meta: unknown) { reported.push({ usage, meta }); },
      log: { ...host.log, emit(_lvl: string, message: string) { emitted.push({ message }); } },
    } as Parameters<World['start']>[0], () => '');
    assert.ok(port);
    await port.request({
      state: { hp: 20 },
      questions: { action: { type: 'choice', instructions: 'pick', criteria: { keep: 'keep', flee: 'flee' } } },
    });
    assert.equal(reported.length, 1);
    assert.deepEqual(reported[0]!.usage, {
      promptTokens: 1050, completionTokens: 1, cacheHitTokens: 0, cacheMissTokens: 1050,
    });
    assert.equal(emitted.some(e => e.message.includes('unknown counters')), false);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('server adapter owns the environment prompt budget', () => {
  const prompt = readFileSync(new URL('../src/ENV_PROMPT.md', import.meta.url), 'utf8');
  assert.ok(prompt.length <= 8200, 'keep the default always-on guide under 8200 characters');
});
test('vanilla keeps its own connection policy',async t=>{
  const {world,host}=fixture(t);
  t.mock.method(MinecraftAgentClient.prototype,'connect',async()=>{});
  t.mock.method(MinecraftAgentClient.prototype,'disconnect',async()=>{});
  t.mock.method(MinecraftAgentClient.prototype,'status',()=>({connection:{ready:false,phase:'retrying'}}));
  const call=t.mock.method(MinecraftAgentClient.prototype,'call',async()=>({text:'called'}));
  await world.start(host);
  try {
    // A vanilla client must not acquire a named pack's login check.
    await world.tools().find(x=>x.name==='mc_observe')!.handler({}, {role:'main',log:host.log});
    assert.equal(call.mock.callCount(),1);
  } finally {await world.stop();}
});
test('an unsent voice draft marks only that main-loop call, leaving other actions and the public floor alone', async t => {
  const { world, host } = fixture(t);
  t.mock.method(MinecraftAgentClient.prototype, 'connect', async () => {});
  t.mock.method(MinecraftAgentClient.prototype, 'disconnect', async () => {});
  const denied = { status: 'noop', code: 'CHAT_RATE_LIMITED', sent: false, terminal: true, retryable: false };
  let voice: Record<string, unknown> = denied;
  t.mock.method(MinecraftAgentClient.prototype, 'call', async (name: string) => name === 'mc_voice'
    ? { text: 'speech', data: voice, ...(voice === denied ? { failed: true } : {}) }
    : { text: 'action accepted', data: { status: 'accepted' } });
  await world.start(host);
  try {
    const tools = world.tools();
    const invoke = async (name: string, role = 'main') =>
      await tools.find(x => x.name === name)!.handler(name === 'mc_voice'
        ? { action: 'speak', text: 'Hello' } : { steps: [{ skill: 'look', yaw: 90 }] },
        { role, log: host.log }) as { terminalNoRetry?: boolean; text: string; failed?: boolean };
    const [speech, action] = await Promise.all([invoke('mc_voice'), invoke('mc_do')]);
    assert.equal(speech.terminalNoRetry, true);
    assert.equal(speech.failed, true);
    assert.match(action.text, /action accepted/);
    assert.equal(action.terminalNoRetry, undefined);
    const chat = tools.find(x => x.name === 'mc_chat') as unknown as { availableToModel(): boolean };
    assert.equal(chat.availableToModel(), true);
    assert.equal((await invoke('mc_voice', 'operator')).terminalNoRetry, undefined);
    for (const result of [{ game: { state: 'accepted' } }, { game: { state: 'sent' } }, { status: 'reused-public-speech' }]) {
      voice = result;
      assert.equal((await invoke('mc_voice')).terminalNoRetry, undefined);
    }
  } finally { await world.stop(); }
});
test('a missing engine heartbeat must not diagnose an authentication failure or accept writes',async t=>{
  const {world,host}=fixture(t,false,{},'qiandengji');
  t.mock.method(MinecraftAgentClient.prototype,'connect',async()=>{});
  t.mock.method(MinecraftAgentClient.prototype,'disconnect',async()=>{});
  t.mock.method(MinecraftAgentClient.prototype,'status',()=>({connection:null}));
  const call=t.mock.method(MinecraftAgentClient.prototype,'call',async()=>({text:'called'}));
  await world.start(host);
  try {
    for (const name of ['mc_observe','mc_queue','mc_goal','mc_do']) {
      const r=await world.tools().find(x=>x.name===name)!.handler({},{role:'main',log:host.log}) as {text:string;pendingEventKey?:string;failed?:boolean;terminalNoRetry?:boolean};
      assert.match(r.text,/状态待刷新/);
      assert.equal(r.terminalNoRetry,true);
      assert.equal(!!r.pendingEventKey,name!=='mc_do');
      if(name==='mc_do')assert.equal(r.failed,true);
    }
    assert.equal(call.mock.callCount(),0);
  }finally{await world.stop();}
});
test('waits on the original action and yields a delivered combat scan without suppressing new observations',async t=>{
  const {world,host}=fixture(t,false,{},'qiandengji');
  t.mock.method(MinecraftAgentClient.prototype,'connect',async()=>{});
  t.mock.method(MinecraftAgentClient.prototype,'disconnect',async()=>{});
  t.mock.method(MinecraftAgentClient.prototype,'status',()=>({connection:{ready:true,phase:'online'}}));
  const call=t.mock.method(MinecraftAgentClient.prototype,'call',async(name:string,args:Record<string,unknown>)=>{
    if(name==='mymc_goal')return {text:'waiting',failed:true,
      data:{status:'waiting_for_task',waitingTaskId:13,executed:false,changed:false},
      feedback:{outcomeKind:'fail_precondition',code:'goal.milestone',terminalNoRetry:true}};
    if(name==='mymc_observe' && args.detail!=='full')return {text:'observed',
      feedback:{outcomeKind:'ok',code:'combat_scan_delivered',terminalNoRetry:true}};
    return {text:'fresh'};
  });
  await world.start(host);
  try {
    const invoke=async (name:string,args:Record<string,unknown>)=>await world.tools().find(x=>x.name===name)!.handler(args,
      {role:'main',log:host.log}) as {failed?:boolean;terminalNoRetry?:boolean};
    const pending=await invoke('mc_goal',{milestone:{slot:1,step:1,judgment:'seen'}});
    assert.equal(pending.failed,true);
    assert.equal(pending.terminalNoRetry,true);
    const scan=await invoke('mc_observe',{});
    assert.ok(!scan.failed);
    assert.equal(scan.terminalNoRetry,true);
    const fresh=await invoke('mc_observe',{detail:'full'});
    assert.ok(!fresh.failed && !fresh.terminalNoRetry);
    assert.equal(call.mock.callCount(),3);
  } finally {await world.stop();}
});

test('retrying uses one pending read key without claiming writes, then clears on ready', async t => {
  const {world,host}=fixture(t,false,{},'qiandengji');
  let ready=false;
  t.mock.method(MinecraftAgentClient.prototype,'connect',async()=>{});
  t.mock.method(MinecraftAgentClient.prototype,'disconnect',async()=>{});
  t.mock.method(MinecraftAgentClient.prototype,'status',()=>({connection:{ready,phase:ready?'online':'retrying'}}));
  const call=t.mock.method(MinecraftAgentClient.prototype,'call',async()=>({text:'called'}));
  await world.start(host);
  try {
    const invoke=async (name:string,args:Record<string,unknown>={})=>await world.tools().find(x=>x.name===name)!.handler(args,{role:'main',log:host.log}) as {pendingEventKey?:string;failed?:boolean;terminalNoRetry?:boolean};
    for(const name of ['mc_observe','mc_goal','mc_queue','mc_query','mc_map']) {
      const a=await invoke(name);
      assert.equal(a.terminalNoRetry, true);
      assert.ok(a.pendingEventKey);
      assert.equal((await invoke(name)).pendingEventKey,a.pendingEventKey);
    }
    for(const name of ['mc_goal','mc_map','mc_do']) {
      const a=await invoke(name,{add:{}});
      assert.ok(a.failed);
      assert.equal(a.pendingEventKey,undefined);
      assert.equal(a.terminalNoRetry,true);
    }
    assert.equal(call.mock.callCount(),0);
    ready=true;
    assert.equal((await invoke('mc_observe')).pendingEventKey,undefined);
    assert.equal(call.mock.callCount(),1);
  } finally { await world.stop(); }
});

test('operator reads only a bound companion ACK, once, without access to writes or message contents',async t=>{
  const {world,host}=fixture(t,false,{},'qiandengji');
  t.mock.method(MinecraftAgentClient.prototype,'connect',async()=>{});
  t.mock.method(MinecraftAgentClient.prototype,'disconnect',async()=>{});
  t.mock.method(MinecraftAgentClient.prototype,'status',()=>({connection:{ready:true,phase:'online'}}));
  const companionId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',operationId='test_123';
  const call=t.mock.method(MinecraftAgentClient.prototype,'call',async(name:string,args:unknown)=>{
    assert.equal(name,'mymc_companions');assert.deepEqual(args,{action:'receipt',operationAction:'ack',companionId,operationId});
    return {text:'untouched',data:{ok:true,data:{action:'ack',companionId,operationId,status:'unknown',
      observation:{effectsApplied:false},text:'private'}}};
  });
  await world.start(host);
  try{
    const read=(args:unknown[])=>world.webUi!()!.invoke!('account','maidAckReceipt',args);
    await assert.rejects(async()=>read([companionId,operationId,'ack']));
    assert.deepEqual(await read([companionId,operationId]),{verified:true,operationId,status:'unknown',effectsApplied:false,retryAllowed:false});
    await assert.rejects(async()=>read([companionId,operationId]));
    assert.equal(call.mock.callCount(),1);
  }finally{await world.stop();}
});

for (const rejection of ['PUBLIC_CHAT_SUPPRESSED','CHAT_DUPLICATE','CHAT_RATE_LIMITED','PRIVATE_DUPLICATE','OUTGOING']) test(rejection + ' survives unrelated wakes but fresh incoming chat reopens the tool immediately', async t => {
  t.mock.timers.enable({apis:['Date','setInterval'],now:2_000_000});
  const {world,host}=fixture(t,false,{},'qiandengji');
  const connect=t.mock.method(MinecraftAgentClient.prototype,'connect',async()=>{});
  t.mock.method(MinecraftAgentClient.prototype,'disconnect',async()=>{});
  t.mock.method(MinecraftAgentClient.prototype,'status',()=>({connection:{ready:true,phase:'online'}}));
  const direct=rejection==='CHAT_RATE_LIMITED'||rejection==='PRIVATE_DUPLICATE';
  const call=t.mock.method(MinecraftAgentClient.prototype,'call',async()=>rejection==='OUTGOING'?
    {text:'sent',meta:{chatDelivery:{status:'sent',boundary:'client-transport'},draftQuietUntil:Date.now()+25000}}:
    ({text:'not sent',failed:direct||rejection==='PUBLIC_CHAT_SUPPRESSED',
    data:{status:'noop',code:rejection==='PRIVATE_DUPLICATE'?'CHAT_DUPLICATE':rejection,terminal:true,retryable:false,sent:false,
      [direct?'outreachQuietUntil':'unsolicitedQuietUntil']:Date.now()+25000}}));
  await world.start(host);
  try {
    const body=connect.mock.calls[0].this as unknown as {journal:{run:string};options:MinecraftClientOptions};
    const observe=body.options.eventObservers![0];
    const chat=world.tools().find(x=>x.name==='mc_chat')!;
    const available=()=> (chat as unknown as {availableToModel:()=>boolean}).availableToModel();
    const submit=()=>chat.handler({text:'hello',...(direct?{to:'FixtureUser'}:{})},{role:'main',log:host.log});
    assert.equal(available(),true);
    assert.equal((await submit() as {terminalNoRetry?:boolean}).terminalNoRetry,rejection==='OUTGOING'?undefined:true);
    assert.equal(available(),false);
    const msg={source:'minecraft',ts:new Date().toISOString(),run:body.journal.run,cursor:7,
      type:'minecraft.chat',text:'fixture',senderKey:'FixtureUser',origin:'external',
      contextDelivery:'deliver',trigger:'flush'} satisfies EventEnvelope;
    const facts=()=>({text:'scene',snapshotTypes:[],decision:{sampledAtMs:Date.now(),state:{}}} satisfies WorldRequestFacts);
    observe({...msg,meta:{channel:'system'}},facts);
    observe({...msg,meta:{outgoing:true}},facts);
    t.mock.timers.tick(24000);
    assert.equal(available(),false);
    t.mock.timers.tick(1000);
    assert.equal(available(),true);
    await submit();
    observe({...msg,meta:{channel:'private'}},facts);
    assert.equal(available(),true);
    const inflight=submit();
    observe({...msg,cursor:8,meta:{channel:'nearby'}},facts);
    await inflight;
    assert.equal(available(),true);
    assert.equal(call.mock.callCount(),3);
  } finally {await world.stop();}
});

test('a stranded cursor wakes the planner after a stable quiet interval, never the body or a busy worker', async t => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: 1_000_000 });
  const { world, host } = fixture(t, true);
  t.mock.method(MinecraftAgentClient.prototype, 'connect', async () => {});
  t.mock.method(MinecraftAgentClient.prototype, 'disconnect', async () => {});
  const calls = t.mock.method(MinecraftAgentClient.prototype, 'call', async () => ({ text:'unused' }));
  let free: number | undefined;
  t.mock.method(MinecraftAgentClient.prototype, 'status', () => ({
    connection:{ready:true}, facts:{world:{key:'minecraft:overworld',source:'vanilla-login'},
      performanceActivity:{mode:'busy', observedAt:Date.now(), activityId:'busy',scopeId:'native',
        inventoryRecovery:free === undefined ? undefined : {item:'diamond_pickaxe',count:1,free}}}
  }));
  const push = t.mock.method(host, 'pushEvent');
  const cues = () => push.mock.calls.map(row=>row.arguments[0]).filter(e=>e.meta?.idleReadinessCue);
  const tick = (n:number) => {for(let i=0;i<n;i++) t.mock.timers.tick(5000);};
  await world.start(host);
  try {
    tick(6); free=7; tick(2); free=undefined; tick(2); free=7; tick(2);
    assert.equal(cues().length,0);
    tick(1); assert.match(cues()[0].text,/diamond_pickaxe.*organize.*returnCursor/);
    tick(20); assert.equal(cues().length,2);
    free=0; tick(3); assert.match(cues()[2].text,/没有空格/);
    assert.doesNotMatch(cues()[2].text,/organize|toss/);
    assert.equal(calls.mock.callCount(),0);
  } finally { await world.stop(); }
});

test('an archive-only mode or explicit dialogue read closes just the matching task without a wake', async t=>{
  const {world,host}=fixture(t,false,{},'qiandengji');
  const connect=t.mock.method(MinecraftAgentClient.prototype,'connect',async()=>{});
  t.mock.method(MinecraftAgentClient.prototype,'disconnect',async()=>{});
  const push=t.mock.method(host,'pushEvent');
  await world.start(host);
  try {
    const body=connect.mock.calls[0].this as unknown as {journal:{run:string};options:MinecraftClientOptions};
    const observe=body.options.eventObservers![0];
    const link={operationId:'req-2',companionId:'sample'};
    const mode={...link,action:'follow',kind:'mode-result',goalCompleted:false,status:'applied',effectsApplied:true};
    const archived={source:'mymc',type:'mymc.event',senderKey:'minecraft',origin:'external',ts:new Date().toISOString(),
      run:body.journal.run,cursor:1,contextDelivery:'archive-only',trigger:'piggyback',
      meta:{companionObservation:mode,receiptSource:'server-push'},text:'hidden dispatch details'} satisfies EventEnvelope;
    const facts=()=>({text:'scene',snapshotTypes:[],decision:{sampledAtMs:Date.now(),state:{}}} satisfies WorldRequestFacts);
    const matched=()=>push.mock.calls.filter(row=>row.arguments[0].meta?.taskOutcome);
    for (const bad of [{run:'old-run'},{source:'other'},{senderKey:'random'},{meta:{companionObservation:mode}},
      {meta:{...archived.meta,companionObservation:{...mode,effectsApplied:false}}}]) observe({...archived,...bad},facts);
    assert.equal(matched().length,0);
    observe(archived,facts);
    assert.equal(matched().length,1);
    const [report,delivery]=matched()[0].arguments;
    assert.equal(delivery?.deliver,false);
    assert.equal(delivery?.trigger,'piggyback');
    assert.equal(report.meta?.bodyRun,body.journal.run);
    assert.equal(report.meta?.bodyCursor,1);
    assert.doesNotMatch(report.text,/hidden dispatch/);
    const result=report.meta?.taskOutcome as Record<string,unknown>;
    assert.equal(result.skill,'companion.follow');
    assert.equal(result.terminalStatus,'done');
    assert.equal(result.goalMilestoneAdvanced,false);
    assert.match(String(result.taskId),/^companion:/);
    const msg={...link,operationId:'req-3',kind:'dialogue-result',status:'replied'};
    observe({...archived,cursor:2,meta:{receiptSource:'explicit-read',companionObservation:msg}},facts);
    assert.equal(matched().length,2);
    const [dialogue,options]=matched()[1].arguments;
    assert.equal(options?.deliver,false);
    const d=dialogue.meta?.taskOutcome as Record<string,unknown>;
    assert.equal(d.skill,'companion.chat');
    assert.notEqual(d.taskId,result.taskId);
    const denied={...link,operationId:'req-4',kind:'recall-rejection',action:'recall',error:'control_changed',
      status:'rejected',sampledAt:archived.ts,goalCompleted:false};
    observe({...archived,cursor:3,meta:{receiptSource:'explicit-read',companionObservation:denied}},facts);
    assert.equal(matched().length,2);
    observe({...archived,cursor:4,meta:{receiptSource:'server-push',companionObservation:denied}},facts);
    assert.equal(matched().length,3);
    const [refused,rejectedDelivery]=matched()[2].arguments;
    assert.equal(rejectedDelivery?.deliver,false);
    assert.equal(rejectedDelivery?.trigger,'piggyback');
    const receipt=refused.meta?.taskOutcome as Record<string,unknown>;
    assert.equal(receipt.skill,'companion.recall');
    assert.equal(receipt.terminalStatus,'failed');
    assert.equal(receipt.reason,'control_changed');
    assert.notEqual(receipt.taskId,d.taskId);
    const boundary={...link,operationId:'req-5',kind:'dialogue-boundary',action:'chat',
      from:'trial:rooms',to:'minecraft:overworld',status:'unknown',reason:'world_changed',goalCompleted:false};
    const ended={...archived,cursor:5,meta:{receiptSource:'scope-ended',companionObservation:boundary}};
    for (const bad of [{from:boundary.to},{to:'invalid'},{operationId:''},{companionId:''},
      {goalCompleted:true},{action:'follow'},{kind:'dialogue-result'},{status:'replied'},{reason:'other'}])
      observe({...ended,meta:{...ended.meta,companionObservation:{...boundary,...bad}}},facts);
    for (const receiptSource of ['server-push','explicit-read'])
      observe({...ended,meta:{...ended.meta,receiptSource}},facts);
    assert.equal(matched().length,3);
    observe(ended,facts);
    assert.equal(matched().length,4);
    const [exit,opts]=matched()[3].arguments;
    assert.equal(opts?.deliver,false);
    assert.equal(opts?.trigger,'piggyback');
    assert.equal(exit.meta?.world,boundary.from);
    assert.equal(exit.meta?.deliveryUnknown,true);
    assert.equal(exit.meta?.priorMap,true);
    const o=exit.meta?.taskOutcome as Record<string,unknown>;
    assert.equal(o.skill,'companion.chat');
    assert.equal(o.terminalStatus,'blocked');
    assert.equal(o.reason,'reply_unconfirmed:world_changed');
    assert.equal(o.goalMilestoneAdvanced,false);
    assert.notEqual(o.taskId,d.taskId);
    assert.equal(o.taskId,'companion:'+createHash('sha256')
      .update(JSON.stringify([body.journal.run,boundary.companionId,boundary.operationId])).digest('hex'));
    assert.doesNotMatch(JSON.stringify(exit),/hidden dispatch|req-5|sample"/);
  } finally {await world.stop();}
});

for (const pack of ['none','qiandengji']) test('archive cancelled map work without borrowing destination facts ('+pack+')', async t=>{
  const {world,host}=fixture(t,false,{},pack);
  const connect=t.mock.method(MinecraftAgentClient.prototype,'connect',async()=>{});
  t.mock.method(MinecraftAgentClient.prototype,'disconnect',async()=>{});
  const push=t.mock.method(host,'pushEvent');
  await world.start(host);
  try {
    const body=connect.mock.calls[0].this as unknown as {journal:{run:string};options:MinecraftClientOptions};
    const observe=body.options.eventObservers![0];
    const source=pack==='none'?'minecraft':'mymc';
    const id='01234567-89ab-4cde-af01-234567890abc:109';
    const e={run:body.journal.run,source,type:source+'.task',senderKey:'minecraft',origin:'external',
      cursor:8,ts:new Date().toISOString(),contextDelivery:'archive-only',trigger:'piggyback',
      nativeId:JSON.stringify(['task',id,'cancelled']),text:'old-location-never-forward',
      execution:{kind:'task',id,terminal:true,phase:'cancelled',goalCompleted:false,evidence:{receipt:'old-location-never-forward'}},
      meta:{priorMap:true,taskPhase:'cancelled',internalActionReceipt:true,taskSpeechVisibility:'silent'}} satisfies EventEnvelope;
    const facts=():never=>{throw new Error('prior task tried to read the destination world');};
    const matched=()=>push.mock.calls.filter(row=>row.arguments[0].meta?.taskOutcome);
    for(const bad of [{source:'other'},{senderKey:'other'},{run:'old'},{nativeId:'other'},
      {meta:{...e.meta,priorMap:false}},{meta:{...e.meta,taskPhase:'completed'}},
      {execution:{...e.execution,terminal:false}},{execution:{...e.execution,id:id+'9'}}])
      observe({...e,...bad},facts);
    assert.equal(matched().length,0);
    observe(e,facts);
    assert.equal(matched().length,1);
    const [event,delivery]=matched()[0].arguments;
    assert.deepEqual(delivery,{trigger:'piggyback',deliver:false});
    assert.equal(event.meta?.bodyCursor,8);
    assert.equal(event.meta?.priorMap,true);
    assert.equal(event.meta?.world,undefined);
    assert.equal(event.meta?.contextScope,undefined);
    assert.deepEqual(event.meta?.taskOutcome,{taskId:id,terminalStatus:'cancelled'});
    assert.doesNotMatch(JSON.stringify(event),/old-location-never-forward|new-map|minecraft:destination/);
  }finally{await world.stop();}
});

test('a tool kept across restart cannot send on the new body or present a late receipt as a definitive failure',async t=>{
  const {world,host}=fixture(t);
  t.mock.method(MinecraftAgentClient.prototype,'connect',async()=>{});
  t.mock.method(MinecraftAgentClient.prototype,'disconnect',async()=>{});
  let finish!:()=>void;
  const barrier=new Promise<void>(resolve=>{finish=resolve;});
  const call=t.mock.method(MinecraftAgentClient.prototype,'call',async()=>{
    await barrier;
    return {text:'old-receipt-private'};
  });
  await world.start(host);
  try{
    const role={role:'main',log:host.log};
    const old=world.tools().find(t=>t.name==='mc_bag')!;
    const pending=old.handler({},role);
    await new Promise<void>(resolve=>setImmediate(resolve));
    assert.equal(call.mock.calls.length,1);
    await world.stop();
    await world.start(host);
    const stale=await old.handler({},role);
    assert.equal(call.mock.calls.length,1);
    finish();
    const late=await pending;
    for(const r of [stale,late] as any[]){
      assert.equal(r.failed,true);
      assert.equal(r.terminalNoRetry,true);
      assert.deepEqual(r.trace,{outcomeKind:'fail_precondition',code:r===stale?'execution-context-changed':'receipt_missing'});
      assert.doesNotMatch(r.text,/old-receipt-private/);
    }
    assert.match((stale as any).text,/未发送/);
    assert.match((late as any).text,/结果未确认/);
  }finally{finish();await world.stop();}
});
test('worker diagnostic fields survive the host adapter without a false task or decision',async t=>{
  const {world,host,context}=fixture(t);
  context.secret=name=>name==='CORTICO_MINECRAFT_WORKER_MODEL'?'fixture'
    : name==='CORTICO_MINECRAFT_WORKER_URL'?'https://fixture.invalid/v1':'';
  t.mock.method(MinecraftAgentClient.prototype,'connect',async()=>{});
  t.mock.method(MinecraftAgentClient.prototype,'disconnect',async()=>{});
  t.mock.method(MinecraftTaskWorker.prototype,'status',()=>null);
  t.mock.method(MinecraftTaskWorker.prototype,'inspectTicket',()=>null);
  await world.start(host);
  try{
    const worker=world.tools().find(t=>t.name==='mc_worker')!;
    const role={role:'main',callId:'local',log:host.log};
    const invalid=await worker.handler({action:'status',id:37},role) as any;
    assert.deepEqual(invalid.trace,{outcomeKind:'fail_schema',code:'arguments.worker_handle'});
    // Legacy SDKs return plain failures. A current SDK also attaches the diagnostic.
    const missing=await worker.handler({action:'status',id:'fixture'},role) as any;
    assert.equal(missing.failed,true);
    if (missing.trace) {
      assert.deepEqual(missing.trace,{outcomeKind:'fail_precondition',code:'worker_ticket_unavailable'});
      assert.equal(missing.terminalNoRetry,true);
    }
  }finally{await world.stop();}
});

test('a fresh parked board keeps the explicit wait exit without a generic retry instruction or new wake loop', async t => {
  t.mock.timers.enable({apis:['setInterval','Date'], now:1_000_000});
  const {world,host}=fixture(t,false);
  t.mock.method(MinecraftAgentClient.prototype,'connect',async()=>{});
  t.mock.method(MinecraftAgentClient.prototype,'disconnect',async()=>{});
  t.mock.method(MinecraftAgentClient.prototype,'status',()=>({
    connection:{ready:true},
    facts:{
      world:{key:'minecraft:ridge',source:'vanilla-login',dimensionType:'minecraft:overworld'},
      performanceActivity:{mode:'idle',observedAt:Date.now(),activityId:'idle',scopeId:'native-scope'},
      idleWork:{sampledAtMs:Date.now(),parked:{slots:[2],item:'fishing_rod'}},
    }
  }));
  const push=t.mock.method(host,'pushEvent');
  await world.start(host);
  try {
    t.mock.timers.tick(10_000);
    t.mock.timers.tick(20_000);
    t.mock.timers.tick(300_000);
    assert.equal(push.mock.callCount(),2);
    for(const {arguments:[event]} of push.mock.calls){
      assert.match(event.text,/受命停手.*等人.*单次委托.*end_turn/);
      assert.doesNotMatch(event.text,/重新提交|重开|resume|先推进当前目标/);
    }
  }finally{await world.stop()}
});

for (const board of ['parked','blocked']) for(const pastBlock of [false,true])
test(`independent choice on a ${board} board (previous block=${pastBlock}) respects a stop and never sends a task`,async t=>{
  t.mock.timers.enable({apis:['setInterval','Date'],now:1_000_000});
  const {world,host}=fixture(t,false);
  const sdk = 'parkedOpportunity' in IdleReadinessWakePolicy.prototype;
  const connect=t.mock.method(MinecraftAgentClient.prototype,'connect',async()=>{});
  t.mock.method(MinecraftAgentClient.prototype,'disconnect',async()=>{});
  const sent=t.mock.method(MinecraftAgentClient.prototype,'call',async()=>({text:'stopped'}));
  t.mock.method(MinecraftAgentClient.prototype,'status',()=>({
    connection:{ready:true},
    facts:{
      world:{key:'minecraft:ridge',source:'vanilla-login',dimensionType:'minecraft:overworld'},
      performanceActivity:{mode:'idle',observedAt:Date.now(),activityId:'idle',scopeId:'native-scope'},
      idleWork:{sampledAtMs:Date.now(),...(board==='parked'?{parked:{slots:[2],item:'fishing_rod'}}
        :{obstacle:{slot:2,revision:3,reason:'unverified entrance'}})},
      readiness:{at:Date.now(),gates:[],...(board==='parked'?{pausedGoalsOnly:true}:{blockedGoalsOnly:[2]})},
      liveQueue:{observedAt:Date.now(),running:null,waiting:[],hold:null},
    }
  }));
  const push=t.mock.method(host,'pushEvent');
  const cues=()=>push.mock.calls.map(row=>row.arguments[0]).filter(e=>e.meta?.idleReadinessCue);
  await world.start(host);
  try {
    const tick=(n:number)=>{for(let i=0;i<n;i++)t.mock.timers.tick(5000)};
    if(pastBlock){
      const body=connect.mock.calls[0].this as unknown as { journal:{run:string}; options:MinecraftClientOptions; status():{facts:WorldRequestFacts} };
      body.options.eventObservers![0]({
        type:'minecraft.task',text:'blocked',source:'minecraft',origin:'external',
        ts:new Date().toISOString(),run:body.journal.run,cursor:1,
        execution:{id:'prior:8',kind:'task',terminal:true,phase:'blocked',goalCompleted:false},
      },()=>body.status().facts);
    }
    tick(23);
    assert.equal(cues().length,!sdk && pastBlock ? 3 : 2);
    tick(45);
    const escalates='takeIdleRecovery' in IdleReadinessWakePolicy.prototype;
    const expected=escalates?[10,30,120,180,300]:sdk?[10,30,120]:pastBlock?[10,30,55]:[10,30];
    if(escalates){
      assert.deepEqual(cues().filter(e=>e.meta?.idleRecoveryAttempt).map(e=>e.meta?.idleRecoveryAttempt),[1,2]);
      for (const e of cues().slice(3)) {
        assert.equal(e.meta?.independentChoice,true);
        assert.match(e.text,/持续自主权限.*停手.*等候约定/);
        assert.doesNotMatch(e.text,/resume|prior:8|重开/);
      }
    }
    assert.deepEqual(cues().map(e=>e.meta?.idleSeconds),expected);
    if(pastBlock)assert.match(cues()[1].text,/prior:8/);
    if(sdk){
      assert.deepEqual(cues().filter(e=>e.meta?.independentChoice && !e.meta?.idleRecoveryAttempt).map(e=>e.meta?.idleReadinessCue),['retry','recheck']);
      assert.match(cues()[2].text,board==='parked'?/停手.*等人.*end_turn.*#2.*钓竿/:/停手.*等人.*end_turn.*#2.*受阻/);
      assert.doesNotMatch(cues()[2].text,/resume|重开|先推进当前目标|inspire/);
    }
    assert.equal(sent.mock.callCount(),0);
    await world.tools().find(item=>item.name==='mc_stop')!.handler({}, {role:'operator',log:host.log});
    tick(60);
    assert.equal(cues().length,expected.length);
  } finally {await world.stop()}
});

test('a material-backed idle opportunity can interrupt a stale plan once, without inventing progress', async t=>{
  if (!('preparationOpportunity' in IdleReadinessWakePolicy.prototype)) return t.skip('older public SDK');
  t.mock.timers.enable({apis:['setInterval','Date'], now:4_000_000});
  const {world,host}=fixture(t,false);
  t.mock.method(MinecraftAgentClient.prototype,'connect',async()=>{});
  t.mock.method(MinecraftAgentClient.prototype,'disconnect',async()=>{});
  t.mock.method(MinecraftAgentClient.prototype,'status',()=>{
    const at=Date.now();
    return {connection:{ready:true},facts:{
      world:{key:'minecraft:overworld',source:'vanilla-login',dimensionType:'minecraft:overworld'},
      readiness:{at},liveQueue:{observedAt:at,running:null,hold:null,waiting:[]},
      performanceActivity:{mode:'idle',observedAt:at,activityId:'act:idle',scopeId:'native-scope'},
      idleWork:{sampledAtMs:at,goal:{slot:1,revision:4,text:'备战',next:'再查旧条件',completed:0,total:2},
        preparation:{kind:'craft',free:4,iron:64,cost:19,note:'空护甲槽，随身铁锭 64，需 19。',
          steps:[{skill:'craft',item:'iron_chestplate'},{skill:'equip',item:'iron_chestplate'}]}},
    }};
  });
  const push=t.mock.method(host,'pushEvent');
  const prep=()=>push.mock.calls.map(c=>c.arguments[0]).filter(e=>e.meta?.inventoryPreparation);
  await world.start(host);
  try{
    // MockTimers.tick reports the end of each tick to interval callbacks.
    for(let n=0;n<14;n++) t.mock.timers.tick(5_000);
    assert.equal(prep().length,0);
    for(let n=0;n<120;n++) t.mock.timers.tick(5_000);
    assert.equal(prep().length,1);
    assert.match(prep()[0].text,/随身铁锭 64.*iron_chestplate/);
    assert.doesNotMatch(prep()[0].text,/再查旧条件/);
  }finally{ await world.stop(); }
});

test('refreshing the tool list preserves the active subscription across foreground turns', async t => {
  const { world, host, context } = fixture(t);
  context.secret = name => name === 'CORTICO_MINECRAFT_WORKER_MODEL' ? 'fixture'
    : name === 'CORTICO_MINECRAFT_WORKER_URL' ? 'https://fixture.invalid/v1' : '';
  const connect = t.mock.method(MinecraftAgentClient.prototype, 'connect', async () => {});
  t.mock.method(MinecraftAgentClient.prototype, 'disconnect', async () => {});
  t.mock.method(MinecraftAgentClient.prototype, 'status', () => ({ connection: { ready: true } }));
  const binding = () => world.tools().find(t => t.name === 'mc_worker')!.handler;
  await world.start(host);
  try {
    const first = binding();
    assert.equal(binding(), first);
    await world.stop();
    await world.start(host);
    assert.notEqual(binding(), first);
    assert.equal(connect.mock.callCount(), 2);
    const stale = await first({action: 'status', id: 'prior'}, {role:'main', log:host.log});
    assert.ok(typeof stale === 'object' && stale?.failed);
  } finally { await world.stop(); }
});
