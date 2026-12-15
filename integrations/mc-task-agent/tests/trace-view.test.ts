import { test } from 'node:test';
import assert from 'node:assert/strict';
import { admissionTrace, dialogueOutcome, executionOutcome, workerOutcome } from '../src/trace.ts';
import { projectMinecraftBatch as render, type ProjectableEvent } from '../src/event-view.ts';
import { formatSceneUpdate, SNAPSHOT, SYSTEM, OBSERVATION } from '../src/observation.ts';
import { ObservationDisclosure } from '../src/travel-poll.ts';

function event(cursor:number,value:string,meta:Record<string,unknown>={},type=OBSERVATION):ProjectableEvent {
  return {cursor,source:'world',type,text:'[Minecraft · Sample · area:a] '+value,meta:{scope:'server-a',world:'area:a',
    serverPack:'qiandengji',bodyRun:'body-a',nativeType:'mymc.event',...meta}};
}
function scene(cursor:number,parts:Record<string,string>) {
  let spans:unknown;
  const value=formatSceneUpdate('a',parts,undefined,0,{onSegments:s=>spans=s})!;
  return event(cursor,value.header+'\n'+value.text,{sceneSpans:spans},SNAPSHOT);
}
const stamp=(at:string)=>'[原生 RPG 最近观测] mcagent:state.profession 2026-01-01T00:00:'+at+'Z；职业 样例。RPG等级与原版经验等级分别记录；技能资格查 mc_query。'+
  '\n[职业技能现读] a。mc_skills 读完整列表；长提示。' + '\n[职业成长] 2。学习点与天赋点独立；说明。';
test('one most recent native profession source per scope and batch; retain neighboring fields, transitions and dialogue',()=>{
  const batch=[scene(1,{nativeRpg:stamp('01'),goals:'keep-my-goal'}),event(2,stamp('05')),event(3,stamp('03')),
    event(4,stamp('06'),{world:'area:b'}),event(5,stamp('07'),{bodyRun:'another'}),event(6,stamp('08'),{serverPack:'none'}),
    event(7,stamp('09'),{},'mc-task-agent.chat'),scene(8,{place:'keep-my-position'}),event(9,stamp('02'),{worldTransition:true})];
  const before=JSON.stringify(batch),view=render(batch);
  assert.equal(JSON.stringify(batch),before);
  assert.match(view.get(1)!,/keep-my-goal/); assert.doesNotMatch(view.get(1)!,/职业/);
  assert.match(view.get(2)!,/00:00:05/);assert.doesNotMatch(view.get(2)!,/长提示|mc_query/);
  assert.equal(view.get(3),null);
  for (const k of [4,5,9]) assert.match(view.get(k)!,/职业 样例/);
  assert.equal(view.has(6),false);assert.equal(view.has(7),false);
  assert.notEqual(view.get(8),null);
  assert.match(render([batch[2]!]).get(3)!,/00:00:03/);
});
test('raw status ticks are retained in the archive; do not merge bar ids, resets, finished bars, or forged chat',()=>{
  const bar=(c:number,id:string,reason:string)=>event(c,'title '+c,{bossBar:{kind:'status',reason,id}});
  const batch=[bar(1,'a','appeared'),bar(2,'a','timer'),bar(3,'a','progress'),bar(4,'b','progress'),
    bar(5,'a','progress'),bar(6,'a','timer-restarted'),bar(7,'a','deadline'),bar(8,'a','removed'),
    event(9,'title',{bossBar:{reason:'timer',kind:'status'}},'mc-task-agent.chat')];
  const v=render(batch);
  assert.deepEqual([...v].filter(([,t])=>t===null).map(([k])=>k),[2,3]);
  assert.equal(v.has(9),false);
});
test('only trusted named server states are projected, incomplete and failed reads keep diagnostics',()=>{
  const party='[队伍] 在线 2 若约好组队试炼且尚未通知...';
  const batch=[event(1,party,{systemState:true},SYSTEM),event(2,party,{systemState:true},SYSTEM),event(3,party,{},SYSTEM),
    event(4,party,{systemState:true,serverPack:'none'},SYSTEM),event(5,'{"phase":"failed"}',{queryNotice:true}),
    event(6,'[当前现场]\nraw',{sceneSpans:[['nativeRpg',440]]},SNAPSHOT)];
  const v=render(batch);assert.equal(v.get(1),null); assert.equal(v.get(2)?.includes('若约好'),false);
  for(const i of [3,4,5,6])assert.equal(v.has(i),false);
});
test('only admission has submission provenance; completion cannot mark a milestone',()=>{
  const execution={kind:'task',id:'b:7',phase:'accepted',terminal:false,goalCompleted:false} as const;
  const reply={text:'ok',execution,meta:{experience:{id:'op'}}};
  const trace=admissionTrace('mc_do',{steps:[{skill:'goto'}]},reply,'b','call1');
  assert.deepEqual(trace,{taskId:'b:7',submitted:true,operationId:'op',decisionId:'call1',skill:'goto',outcomeKind:'ok'});
  assert.equal('submitted' in admissionTrace('mc_queue',{},reply,'b'),false);
  assert.equal(executionOutcome(execution),undefined);
  assert.deepEqual(executionOutcome({...execution,phase:'completed',terminal:true}),{taskId:'b:7',terminalStatus:'done',reason:null});
  assert.equal(executionOutcome({...execution,phase:'partial',terminal:true})?.terminalStatus,'partial');
  assert.equal(workerOutcome('worker:1','reported')?.terminalStatus,'partial');
  assert.equal(workerOutcome('worker:2','blocked')?.terminalStatus,'blocked');
});
test('companion chat requires an explicit native reply under the same target, request and connection',()=>{
  const c={companionId:'one',operationId:'req1',action:'chat',status:'queued',duplicate:false};
  const trace=(v:typeof c)=>admissionTrace('mc_companions',{}, {text:'pending',data:{companionOperation:v}},'run');
  const first=trace(c);assert.ok('submitted' in first && first.submitted);
  assert.equal('submitted' in trace({...c,duplicate:true}),false);
  assert.equal(dialogueOutcome({...c,kind:'dialogue-result'},'run'),undefined);
  const done={...c,kind:'dialogue-result',status:'replied'};
  assert.equal(dialogueOutcome(done,'run')?.taskId,first.taskId);
  assert.notEqual(dialogueOutcome(done,'run2')?.taskId,first.taskId);
  assert.notEqual(dialogueOutcome({...done,companionId:'two'},'run')?.taskId,first.taskId);
});
test('hide two hot unchanged reads, restore immediately on a new observation epoch',()=>{
  const g=new ObservationDisclosure(),v={query_anchor:[0,1,2],status:'reused',changed:false};
  assert.equal(g.record(g.epoch,'a',{},v,1000),false);
  assert.equal(g.record(g.epoch,'a',{},v,1340),true);
  assert.equal(g.available(1520),false);
  g.reset();assert.equal(g.available(1520),true);
});
