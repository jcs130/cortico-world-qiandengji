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
test('terminal unsent drafts yield; errors, ambiguous sends and other tools never do',()=>{
  const data={status:'noop',code:'PUBLIC_CHAT_SUPPRESSED',sent:false,terminal:true,retryable:false};
  assert.equal(terminalChatNoop('mc_chat',data),true);
  assert.equal(terminalChatNoop('mc_chat',{...data,sent:undefined}),false);
  assert.equal(terminalChatNoop('mc_do',{...data,status:'failed'}),false);
  assert.equal(terminalChatNoop('mc_query',data),false);
});
test('deduplicates minor movement and timestamps while retaining proximity, action and reward transitions',()=>{
  const original={place:'东边 3.2 格有 Alex',queue:'任务#1 已跑1s',nativeRpg:'state.x 2026-12-12T10:44:22.000Z 余额 110'};
  const last=formatSceneUpdate('a',original,undefined,100)!.next;
  const jitter={place:'东边 3.5 格有 Alex',queue:'任务#1 已跑10s',nativeRpg:'state.x 2026-12-12T10:44:24.000Z 余额 110'};
  assert.equal(formatSceneUpdate('a',jitter,last,4000),null);
  const update=formatSceneUpdate('a',{...jitter,place:'东边 4.1 格有 Alex',queue:'任务#2 已跑1s',nativeRpg:'state.x 2026-12-12T10:44:26.000Z 余额 120'},last,5000);
  assert.ok(update?.text.includes('4.1')&&update.text.includes('任务#2')&&update.text.includes('120'));
});
