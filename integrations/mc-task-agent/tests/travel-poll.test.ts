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
test('counted work requires a strict native increase in one unfinished step',()=>{
  const sample=(done:number,total=3,extra:Record<string,unknown>={})=>({...q,running:{
    id:45,stepIndex:1,skill:'tunnel',count:{done,total},...extra}});
  const first=poll(sample(1))!;
  assert.equal(first.progress,1);
  assert.deepEqual(poll(sample(1,3,{pos:{x:900,z:1},elapsedMs:1234})),first);
  assert.deepEqual(poll(sample(2)),{...first,progress:2});
  assert.equal(poll(sample(0))!.progress,0);
  assert.notEqual(poll(sample(1,4))?.key,first.key);
  assert.notEqual(poll(sample(1,3,{stepIndex:2}))?.key,first.key);
  const collect=poll(sample(1,3,{skill:'collect'}))!;
  assert.equal(collect.progress,1);
  assert.notEqual(collect.key,first.key);
  for(const bad of [sample(-1),sample(0,0),sample(1.5),sample(3),sample(4),sample(1,Infinity),
    sample(1,3,{skill:'swim'}),{...sample(2),hold:'blocked'},{...sample(2),observedAt:0}])
    assert.equal(poll(bad),undefined);
  assert.equal(poll(sample(2),{detail:'full'}),undefined);
  assert.equal(poll(sample(2),{taskId:45}),undefined);
});

import { repeatReadKey, pendingEventKey } from '../src/travel-poll.ts';
test('summary hints follow observed world, parameters and anchor, not field order or floating scene changes',()=>{
  const scope={scope:'s',world:'minecraft:world_new'};
  const data={status:'complete',query_anchor:[-871,62,388],visible:2};
  const key=repeatReadKey('r','mc_observe',{b:1,a:2},{data},scope)!;
  assert.equal(key.length,64);
  assert.equal(key,repeatReadKey('r','mc_observe',{a:2,b:1,detail:'summary'},{data:{...data,visible:3,status:'throttled'}},scope));
  assert.notEqual(key,repeatReadKey('r','mc_observe',{a:3,b:1},{data},scope));
  assert.notEqual(key,repeatReadKey('r','mc_observe',{a:2,b:1},{data},{...scope,world:'other'}));
  assert.notEqual(key,repeatReadKey('r','mc_observe',{a:2,b:1},{data:{...data,query_anchor:[1,2,3]}},scope));
  for(const extra of [{next_safe_read:{}},{detail:'full'},{next_cursor:'a'},{status:'invalid_arguments'},
    {query_anchor:null},{query_anchor:[0,1]},{query_anchor:[1,2,NaN]}])
    assert.equal(repeatReadKey('r','mc_observe',{},{data:{...data,...extra}},scope),undefined);
  assert.equal(repeatReadKey('r','mc_observe',{cursor:'c'},{data},scope),undefined);
  assert.equal(repeatReadKey('r','mc_observe',{},{data,failed:true},scope),undefined);
  assert.equal(repeatReadKey('r','mc_observe',{},{data},{scope:'s'}),undefined);
});
test('only a live asynchronous review carries a duplicate pending event key',()=>{
  const a={jobId:'same',kind:'view',status:'accepted',acceptedAt:'2026-01-01T00:00:00Z'};
  const key=pendingEventKey('r','mc_review_view',{meta:{analysis:a}})!;
  assert.equal(key.length,64);
  assert.equal(key,pendingEventKey('r','mc_review_view',{meta:{analysis:{...a,status:'running'}}}));
  assert.notEqual(key,pendingEventKey('other','mc_review_view',{meta:{analysis:a}}));
  for(const extra of [{kind:'battle'},{status:'completed'},{endedAt:'now'},{jobId:''},{acceptedAt:null}])
    assert.equal(pendingEventKey('r','mc_review_view',{meta:{analysis:{...a,...extra}}}),undefined);
  assert.equal(pendingEventKey('r','mc_review_view',{meta:{submapReused:a}}),undefined);
  assert.equal(pendingEventKey('r','mc_review_view',{failed:true,meta:{analysis:a}}),undefined);
  assert.equal(pendingEventKey('r','mc_analyze',{meta:{analysis:a}}),undefined);
});
