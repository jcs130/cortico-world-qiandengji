import test from 'node:test';
import { createHash } from 'node:crypto';
import * as coreClient from 'agent-mc-world/client';
import assert from 'node:assert/strict';
import { presentDecisionRead, travelPoll, ObservationDisclosure, rotatedRead, runningQueueSubscription } from '../src/travel-poll.ts';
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

import { movingSummaryPoll } from '../src/travel-poll.ts';
test('ordinary moving summaries compare confirmed travel progress without anchoring the key to each feet cell',()=>{
  function sample(z:number) {
    const travel={dimension:'custom',destination:[-684,61,435]};
    const running={id:146,stepIndex:0,skill:'goto',pos:{x:-684,y:61,z},travel};
    const route={generation:1,positionEpoch:1,risks:[] as string[],fighting:false,environment:null,windowOpen:false,
      cursorOccupied:false,hold:null,speedBlocksPerSec:4,task:{id:146}};
    return {reply:{data:{mode:'summary',detail:'summary',status:'partial',changed:true,query_anchor:[-684,61,z],
      readout:{worldKey:'custom',scanComplete:true,remainingCount:0,unknownCount:z%13},footing:{kind:'support',grounded:true}}},
      facts:{world:{key:'custom'},liveQueue:{observedAt:1000,running,hold:null,waiting:[]},
        decision:{sampledAtMs:1000,state:{connection:{ready:true},constraints:{body:null},danger:{hostileCount:0,water:false},health:21,food:20}},
        decisionStability:{sampledAtMs:1000,route}}};
  }
  const read=(s:ReturnType<typeof sample>,args:Record<string,unknown>={mode:'summary'})=>
    movingSummaryPoll('run',args,s.reply,s.facts,1100);
  const first=read(sample(460))!;
  assert.equal(first.key.length,64);
  for(const z of [457,455,453,451,449,447,445,443]){
    const s=sample(z), original=structuredClone(s), next=read(s)!;
    assert.equal(next.key,first.key);
    assert.ok(next.progress>first.progress);
    assert.deepEqual(s,original);
  }
  assert.deepEqual(read(sample(460),{}),first);
  assert.ok(read(sample(462))!.progress<first.progress);
  assert.equal(read(sample(439)),undefined);
  for(const args of [{detail:'full'},{mode:'rays'},{at:[0,0,0]},{cursor:'c'},{radius:2}])assert.equal(read(sample(460),args),undefined);
  for(const patch of [{risks:['low-health']},{fighting:true},{environment:'rescue'},{hold:'blocked'},{speedBlocksPerSec:0},
    {task:null},{journeyReason:'cue'},{windowOpen:true},{cursorOccupied:true}]){
    const s=sample(460);Object.assign(s.facts.decisionStability.route,patch);assert.equal(read(s),undefined);
  }
  for(const patch of [{next_safe_read:{}},{next_cursor:'c'},{status:'blocked'},{query_anchor:[3,2,1]},{footing:null}]){
    const s=sample(460);Object.assign(s.reply.data,patch);assert.equal(read(s),undefined);
  }
  const stale=sample(460);stale.facts.decision.sampledAtMs=-5000;assert.equal(read(stale),undefined);
  const other=sample(460);other.facts.world.key='other';assert.equal(read(other),undefined);
  const danger=sample(460);danger.facts.decision.state.danger.hostileCount=1;assert.equal(read(danger),undefined);
});


test('only fresh matching ongoing queue samples can wait for a task event',()=>{
  const s={scope:'a',realm:'1',world:'w'};
  const active={id:9,skill:'take',stepIndex:0,count:{done:0,total:2}};
  const q={observedAt:4000,waiting:[],running:active};
  const d={protocol:'agent-mc/task-queue-read/v1',requestedId:null,current:q,last:null};
  const key=runningQueueSubscription('r',s,{},d,5000);
  assert.ok(key);
  const changed=(r:object)=>runningQueueSubscription('r',s,{}, {...d,current:{...q,running:{...active,...r}}},5000);
  assert.equal(changed({pos:{x:1},elapsedMs:10,taskElapsedMs:44}),key);
  for(const change of [{id:10},{stepIndex:1},{count:{done:1,total:2}}])assert.notEqual(changed(change),key);
  assert.notEqual(runningQueueSubscription('r',{...s,realm:'2'},{},d,5000),key);
  for(const args of [{taskId:9},{detail:'full'}])assert.equal(runningQueueSubscription('r',s,args,d,5000),undefined);
  for(const change of [{running:null},{hold:'paused'},{observedAt:-1000}])
    assert.equal(runningQueueSubscription('r',s,{},{...d,current:{...q,...change}},5000),undefined);
});
test('alternating scans retire only on confirmed repeats, never on fresh reads, pages or changed anchors',()=>{
  const sample={query_anchor:[1,2,3],changed:false,status:'unchanged'};
  const g=new ObservationDisclosure();
  const scans=()=>{for(let i=0;i<7;i++)assert.equal(g.record(g.epoch,'a',{mode:i%2?'rays':'sites'},
    i===4?sample:{...sample,status:'partial',changed:true},1000+i),false)};
  scans();
  assert.equal(g.record(g.epoch,'a',{},sample,1008),true);
  assert.equal(g.available(26007),false);
  assert.equal(g.available(26008),true);
  g.reset();
  for (const fresh of [{changed:true},{query_anchor:[2,3,4]},{next_safe_read:{}},{readout:{continuationAvailable:true}}]){
    scans();assert.equal(g.record(g.epoch,'a',{},{...sample,...fresh},1008),false);g.reset();
  }
  for(const args of [{cursor:'c'},{detail:'full'},{format:'dense'}]){
    scans();assert.equal(g.record(g.epoch,'a',args,sample,1008),false);g.reset();
  }
  scans();
  assert.equal(g.record(g.epoch,'b',{},sample,1008),false);
  const previous=g.epoch;
  g.reset();scans();
  assert.equal(g.record(previous,'a',{},sample,1008),false);
  assert.equal(g.record(g.epoch,'a',{},sample,50000),false);
});

test('a combat burst rotates only the next brief disclosure, without claiming unchanged results',()=>{
  const g=new ObservationDisclosure();
  const sample={summaryPoll:'active_combat',query_anchor:[1,2,3],status:'complete',mode:'summary',changed:true};
  const take=(patch={},args={mode:'summary'})=>g.record(g.epoch,'s',args,{...sample,...patch},5000);
  assert.equal(take(),false);
  assert.equal(g.available(6100),false);
  assert.equal(g.available(6500),true);
  g.reset();
  for(const patch of [{next_safe_read:{}},{readout:{continuationAvailable:true}},{summaryPoll:null},{status:'blocked'}]){
    take(patch);assert.equal(g.available(5100),true);
  }
  take({},{mode:'sites'});assert.equal(g.available(5100),true);
  take();g.reset();assert.equal(g.available(5001),true);
});

test('rotating the menu offers an idle alternative only on explicit SDK evidence',()=>{
  const trace={outcomeKind:'ok_reused'};
  const read={text:'sample',terminalNoRetry:true as const,trace};
  let legacy=0;
  const old={epoch:2,record(){legacy++;return true;},reset(){},available(){return false;}};
  const f={body:'evidence'};
  const modern={...old,recordForTurn(epoch:number,scope:string,args:object,data:unknown,facts:unknown){
    assert.deepEqual([epoch,scope,args,data],[2,'scope',{},'packet']);
    return facts===f?'alternative' as const:'normal' as const;
  }};
  const sample=(m:ObservationDisclosure,input:unknown=f,receipt=read)=>rotatedRead(m,2,'scope',{},'packet',input,receipt);
  const fallback=sample(old);
  assert.ok(fallback && 'terminalNoRetry' in fallback && fallback.terminalNoRetry);
  assert.equal(sample(modern,null),undefined);
  const next=sample(modern);
  assert.ok(next && !('terminalNoRetry' in next));
  assert.match(next.text,/身体空闲/u);
  assert.equal(next.trace,trace);
  assert.equal(read.terminalNoRetry,true);
  const stable=rotatedRead(modern,2,'scope',{},'packet',f,read,true);
  assert.ok(stable && !('terminalNoRetry' in stable));
  assert.doesNotMatch(stable.text,/已收起/);
  assert.match(stable.text,/勿重复查/);
  const stableYield=rotatedRead({...old,record:()=>true},2,'scope',{},'packet',f,read,true);
  assert.ok(stableYield && 'terminalNoRetry' in stableYield && stableYield.terminalNoRetry);
  assert.doesNotMatch(stableYield.text,/暂收起/);
  const failed=rotatedRead(modern,2,'scope',{},'packet',f,{...read,failed:true});
  assert.ok(failed && 'terminalNoRetry' in failed && failed.terminalNoRetry);
  assert.equal(legacy,1);
});

test('read decisions keep the actual world header, raw receipt and the right to act',()=>{
  const h='[Minecraft · test · world:new]',payload='{"world":"world:new","count":2}',framed=h+'\n'+payload;
  const cue=presentDecisionRead(framed,h,'decide');
  assert.ok(cue.text.startsWith(h+'\n多轮只读'));
  assert.ok(cue.text.endsWith('\n'+payload));
  assert.equal(cue.terminalNoRetry,undefined);
  assert.deepEqual(presentDecisionRead(payload,undefined,'decide'),{text:payload});
  assert.deepEqual(presentDecisionRead(framed,h,'yield'),{text:framed,terminalNoRetry:true});
  assert.deepEqual(presentDecisionRead(framed,h,'normal',{text:'unchanged',terminalNoRetry:true}),
    {text:h+'\nunchanged',terminalNoRetry:true});
  assert.deepEqual(presentDecisionRead(framed,'[Minecraft · other]','normal',{text:'unchanged'}),{text:framed});
});

test('uses the installed SDK repeat key for full observations and respects its opt-outs',()=>{
  const sdk=(coreClient as {createTurnPoll?:(digest:(s:string)=>string)=>{repeatReadKey?:typeof repeatReadKey}})
    .createTurnPoll?.(s=>createHash('sha256').update(s).digest('hex'));
  const scope={scope:'a',world:'custom'}, at=[1,65,0], args={mode:'sites',detail:'full',sites:[at]};
  const data={kind:'sites',status:'partial',source:'client-visible-world',world:{key:scope.world},
    frame:{feet:[23,65,0]},coverage:{requestedSites:1,unknownTargets:1,observedTargets:0,remainingCount:0},
    sites:[{at,target:null}]};
  // Compare with the loaded SDK. Legacy runtimes have no full-read projection.
  const key=repeatReadKey('r','mc_observe',args,{data},scope);
  assert.equal(key,sdk?.repeatReadKey?.('r','mc_observe',args,{data},scope));
  for (const extra of [{next_safe_read:{}},{world:{key:'other'}},{sites:[{at,target:{block:'air'}}]}])
    assert.equal(repeatReadKey('r','mc_observe',args,{data:{...data,...extra}},scope),undefined);
});

test('uses the installed core projection without falling back on a declined observation',()=>{
  const sample=(y:number)=>poll({...q,running:{...q.running,pos:{x:1,y,z:0}}});
  if(!('createTurnPoll' in coreClient)){
    assert.equal(sample(48),undefined);
    return;
  }
  const a=sample(48),b=sample(52);
  assert.ok(a && b && b.key===a.key && b.progress>a.progress);
  assert.equal(sample(69),undefined);
  assert.equal(poll({...q,running:{...q.running,pos:{x:28,y:NaN,z:0}}}),undefined);
  const r=travelPoll('r','mc_observe',{}, {data:{changed:false,next_cursor:'keep-reading'}},()=>q,11000);
  assert.equal(r,undefined);
});
