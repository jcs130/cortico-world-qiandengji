import assert from 'node:assert/strict';
import test from 'node:test';
import * as sdk from 'agent-mc-world/client';
import { blockedWorkProjection } from '../src/blocked-work.ts';
import { blockedIdleDecision } from '../src/idle-readiness.ts';
import { minecraftObservation } from '../src/observation.ts';

test('late recovery requires one fresh safe sample with an SDK-confirmed unresolved action and an open goal', () => {
  const now = 700_000, at = now - 120_000;
  const block = {id:'run:42',at,lateCues:0};
  const facts = {
    performanceActivity:{mode:'idle',observedAt:now},
    liveQueue:{observedAt:now,hold:null,running:null,waiting:[]},
    idleWork:{sampledAtMs:now,goal:{slot:2}},
    readiness:{at:now,afterBlock:{slot:2,at}},
  };
  const late = overrides => blockedIdleDecision({...facts,...overrides},block)?.late === true;
  assert.equal(late(),true);
  assert.equal(late({readiness:undefined}),false);
  assert.equal(late({liveQueue:undefined}),false);
  for (const guard of [{at:now-1}, {afterBlock:{slot:3,at}}, {afterBlock:{slot:2,at:at-60_000}},
    {afterBlock:undefined}, {pausedGoalsOnly:true}, {blockedGoalsOnly:[2]}, {collaboration:{phase:'waiting'}},
    {meal:{pending:true}}, {commandBusy:true}, {windowId:0}, {submerged:{}}, {engaging:'zombie'}, {escaping:true}]) {
    assert.equal(late({readiness:{...facts.readiness,...guard}}),false,JSON.stringify(guard));
  }
  for (const guard of [{observedAt:now-1},{running:{id:43}},{waiting:[{id:43}]},{hold:'player'}]) {
    assert.equal(late({liveQueue:{...facts.liveQueue,...guard}}),false);
  }
  for (const guard of [{sampledAtMs:now-1},{parked:{slots:[2]}},{goal:undefined},{meal:{pending:true}}]) {
    assert.equal(late({idleWork:{...facts.idleWork,...guard}}),false);
  }
  assert.equal(late({performanceActivity:{mode:'busy',observedAt:now}}),false);
  block.lateCues = 1;
  assert.equal(late(),false);
});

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
