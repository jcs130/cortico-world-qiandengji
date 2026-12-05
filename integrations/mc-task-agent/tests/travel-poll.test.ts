import test from 'node:test';
import assert from 'node:assert/strict';
import { travelPoll } from '../src/travel-poll.ts';
const q = { observedAt: 10000, hold: null, waiting: [], running: { id: 1, stepIndex: 0,
  pos: { x: 40, z: 0 }, travel: { dimension: 'custom', destination: [0,70,0] } } };
function poll(current: unknown, args = {}) {
  return travelPoll('r','mc_queue',args,{data:{protocol:'agent-mc/task-queue-read/v1',current}},()=>null,11000);
}
test('travel progress tracks remaining horizontal distance and separates job changes', () => {
  const first = poll(q)!;
  assert.equal(first.progress,-20);
  const next = poll({...q,running:{...q.running,pos:{x:35,z:0}}})!;
  assert.equal(next.key,first.key);
  assert.ok(next.progress>first.progress);
  assert.notEqual(poll({...q,waiting:[{id:4}]})?.key,first.key);
  assert.notEqual(poll({...q,running:{...q.running,id:3}})?.key,first.key);
  assert.notEqual(poll({...q,running:{...q.running,travel:{...q.running.travel,dimension:'other'}}})?.key,first.key);
});
test('no hint for stale, held, terminal, detailed or targeted queries', () => {
  for (const current of [null,{...q,observedAt:0},{...q,hold:'blocked'},{...q,running:null},
      {...q,running:{...q.running,pos:{x:1,z:1}}}]) assert.equal(poll(current),undefined);
  assert.equal(poll(q,{detail:'full'}),undefined);
  assert.equal(poll(q,{taskId:2}),undefined);
});
test('only repeated identical read evidence qualifies, never writes, changed facts or paging',()=>{
  const mem=(action:string,revision:number)=>travelPoll('r','mc_memory',{action},
    {meta:{gameMemory:{scopeKey:'s',entries:[{id:'e',revision}]}}},()=>q,11000);
  assert.ok(mem('search',1));
  assert.notEqual(mem('search',1)?.key,mem('search',2)?.key);
  assert.equal(mem('remember',1),undefined);
  const obs=(data:unknown)=>travelPoll('r','mc_observe',{}, {data},()=>q,11000);
  assert.ok(obs({changed:false}));
  assert.equal(obs({changed:true}),undefined);
  assert.equal(obs({changed:false,next_safe_read:{cursor:1}}),undefined);
});
