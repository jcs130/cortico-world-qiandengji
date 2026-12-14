import assert from 'node:assert/strict';
import test from 'node:test';
import * as sdk from 'agent-mc-world/client';
import { blockedWorkProjection } from '../src/blocked-work.ts';
import { minecraftObservation } from '../src/observation.ts';

test('only current work receives bounded recovery advice on the existing task receipt', () => {
  const recovery = blockedWorkProjection();
  const now = Date.now();
  const facts = {world:{key:'level',uuid:'one'},idleWork:{sampledAtMs:now,goal:{slot:1,revision:1}}};
  let seq = 0;
  function send(meta={}) {
    const event = {type:'minecraft.task',ts:new Date(now).toISOString(),text:'result',run:'r',meta,
      execution:{kind:'task',id:String(++seq),terminal:true,phase:'blocked',goalCompleted:false,evidence:{
        steps:[{skill:'collect',outcome:'fail',decision:{reason:'target-not-visible'}}]}}};
    const hint = recovery.describe(event, facts, now);
    const row = minecraftObservation(event, new Map(), hint);
    assert.equal(row.meta.execution.goalCompleted, false);
    assert.equal(row.meta.execution.id, event.execution.id);
    return JSON.parse(row.text).obstacle;
  }
  assert.equal(send(),undefined);
  assert.equal(send({workerOwnedExecution:true}),undefined);
  assert.equal(send({priorMap:true}),undefined);
  assert.equal(send(),undefined);
  facts.world.uuid = 'two';
  assert.equal(send(),undefined);
  assert.equal(send(),undefined);
  facts.idleWork.goal.revision++;
  assert.equal(send(),undefined);
  assert.equal(send(),undefined);
  const hint = send();
  if (sdk.BlockedWorkFeedback) assert.match(hint,/collect.*3.*target-not-visible/);
  else assert.equal(hint,undefined);
  assert.equal(send(),undefined);
  assert.equal(send(),undefined);
  assert.equal(send({repeatFailure:{attempts:3,scope:'target',observation:'unchanged'}}),undefined);
  function detour() {
    recovery.describe({type:'minecraft.task',ts:new Date(now).toISOString(),run:'r',execution:{
      kind:'task',id:String(++seq),terminal:true,phase:'completed',goalCompleted:false,
      evidence:{steps:[{skill:'collect',outcome:'ok',observedEffect:{
        schema:'agent-mc-observed-effect/v1',changed:{inventory:true}}}]}}},facts,now);
  }
  const later = {...facts, idleWork:{...facts.idleWork,goal:{slot:1,revision:3}}};
  facts.idleWork = later.idleWork;
  send(); send(); send();
  detour();
  assert.equal(send(),undefined);
  assert.equal(send(),undefined);
  assert.equal(send(),undefined);
  send(); send();
  const escalated = send();
  if (sdk.BlockedWorkFeedback) assert.match(escalated,/改选/);
  recovery.reset();
  assert.equal(send(),undefined);
});
