import {test} from 'node:test';
import assert from 'node:assert/strict';
import {contextScopeKey,currentHandoff,terminalChatNoop} from '../src/scope.ts';
import {formatSceneUpdate} from '../src/observation.ts';
test('handoffs bind the actual world and preserve unmet commitments without carrying prior scenes',()=>{
  const scope={scope:'mc:abc',scopeLabel:'Server',world:'minecraft:custom'};
  const state=currentHandoff(scope,{goals:'cabin',construction:'@0,1,2 112/159',commitments:'meet Alex',lastObstacle:'roof blocked'});
  assert.notEqual(state.scope,contextScopeKey({...scope,world:'minecraft:overworld'}));
  assert.notEqual(state.scope,contextScopeKey({...scope,scope:'mc:def'}));
  assert.deepEqual(state.receipts,['@0,1,2 112/159']);
  assert.deepEqual(state.pending,['meet Alex']);
  assert.deepEqual(state.blockers,['roof blocked']);
  assert.equal(currentHandoff(scope,null).scope,null);
});
test('a verified worker keeps its original ID and does not evict the compact goal board', () => {
  const scope = {scope:'mc:active',scopeLabel:'long name'.repeat(30),world:'minecraft:custom'};
  const parts = {goals:'目标'.repeat(300), commitments:'meet Alex'};
  const ticket = {id:'call_' + 'a'.repeat(43), goal:'gather'.repeat(30)};
  for (const resume of [true,false]) {
    const card = currentHandoff(scope, parts, {...ticket, resume});
    const row = card.pending[0];
    assert.ok(row.startsWith('id=' + ticket.id));
    assert.match(row, resume ? /同世界.*核对原单.*resume仅传id/ : /执行中.*勿重开/);
    assert.equal(card.pending[1], parts.commitments);
    assert.ok(row.length <= 84);
    assert.ok(card.goal!.includes(parts.goals.slice(0,265)));
    assert.ok(card.goal!.length + row.length <= 420);
  }
  const long = currentHandoff(scope,parts,{...ticket,id:ticket.id+'9'});
  assert.match(long.pending[0],/mc_worker list/);
  assert.ok(!long.pending[0].includes(ticket.id));
  assert.deepEqual(currentHandoff({...scope,world:undefined},parts,ticket).pending,[]);
});
test('terminal unsent drafts yield; errors, ambiguous sends and other tools never do',()=>{
  const data={status:'noop',code:'PUBLIC_CHAT_SUPPRESSED',sent:false,terminal:true,retryable:false};
  assert.equal(terminalChatNoop('mc_chat',data),true);
  assert.equal(terminalChatNoop('mc_chat',{...data,sent:undefined}),false);
  assert.equal(terminalChatNoop('mc_do',{...data,status:'failed'}),false);
  assert.equal(terminalChatNoop('mc_query',data),false);
});
test('only explicit unsent terminal voice receipts can yield, including mapped tool names', () => {
  const noop = { status: 'noop', code: 'CHAT_DUPLICATE', sent: false, terminal: true, retryable: false };
  for (const tool of ['mc_voice', 'mymc_voice']) {
    for (const code of ['CHAT_DUPLICATE', 'CHAT_RATE_LIMITED', 'PUBLIC_CHAT_SUPPRESSED']) {
      assert.equal(terminalChatNoop(tool, { ...noop, code }), true);
    }
    for (const patch of [{ sent: true }, { terminal: false }, { retryable: true },
      { status: 'reused-public-speech' }, { code: ['CHAT_DUPLICATE'] }, { code: 'VOICE_BUSY' }]) {
      assert.equal(terminalChatNoop(tool, { ...noop, ...patch }), false);
    }
    for (const state of ['accepted', 'sent', 'unknown', 'failed']) {
      assert.equal(terminalChatNoop(tool, { game: { state }, goal_completed: false }), false);
    }
  }
  assert.equal(terminalChatNoop('mc_svc', noop), false);
});
test('deduplicates minor movement and timestamps while retaining proximity, action and reward transitions',()=>{
  const original={place:'东边 3.2 格有 Alex',queue:'任务#1 已跑1s',nativeRpg:'state.x 2026-12-12T10:44:22.000Z 余额 110'};
  const last=formatSceneUpdate('a',original,undefined,100)!.next;
  const jitter={place:'东边 3.5 格有 Alex',queue:'任务#1 已跑10s',nativeRpg:'state.x 2026-12-12T10:44:24.000Z 余额 110'};
  assert.equal(formatSceneUpdate('a',jitter,last,4000),null);
  const update=formatSceneUpdate('a',{...jitter,place:'东边 4.1 格有 Alex',queue:'任务#2 已跑1s',nativeRpg:'state.x 2026-12-12T10:44:26.000Z 余额 120'},last,5000);
  assert.ok(update?.text.includes('4.1')&&update.text.includes('任务#2')&&update.text.includes('120'));
});

test('handoff keeps the live material readout before older job wording and drops it across a missing scope',()=>{
  const scope={scope:'mc:abc',scopeLabel:'A',world:'minecraft:custom'};
  const parts={goals:'gather torches',goalMaterials:'torch 16/4 已够',construction:'survey'};
  assert.deepEqual(currentHandoff(scope,parts).receipts,['torch 16/4 已够','survey']);
  assert.deepEqual(currentHandoff(undefined,parts).receipts,[]);
});

test('resumes a current step before travel logs, separating unresolved conditions from accepted work',()=>{
  const scope={scope:'mc:client',scopeLabel:'Server',world:'minecraft:custom'};
  const continuity={worldKey:scope.world,focus:'#4 v2 检查桥板缺口',index:'#4 v2当前 #5 v1阻',holds:['#5 v1 等候供料']};
  const parts={goals:'沿河绕行'.repeat(160),commitments:'meet Alex',lastObstacle:'水深'};
  const live=currentHandoff(scope,parts,undefined,continuity);
  assert.match(live.goal!,/#4 v2 检查桥板缺口/);
  assert.doesNotMatch(live.goal!,/沿河绕行/);
  assert.deepEqual(live.blockers,['#5 v1 等候供料','水深']);
  assert.deepEqual(live.pending,['meet Alex']);
  assert.doesNotMatch(JSON.stringify(currentHandoff({...scope,world:'minecraft:overworld'},parts,undefined,continuity)),/桥板|供料|沿河绕行/);
  assert.doesNotMatch(JSON.stringify(currentHandoff(scope,null,undefined,continuity)),/桥板|供料/);
});
