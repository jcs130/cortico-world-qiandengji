import { test } from 'node:test';
import assert from 'node:assert/strict';
import { requestStateText, requestBodyState, noteRestriction, voiceRestriction, disclosureSample, admissionTrace, dialogueOutcome, companionModeOutcome, companionRecallRefusal, executionOutcome, workerBoundary, workerOutcome, workerReadFeedback } from '../src/trace.ts';
import { DisplayedScene, projectedSystemPacket, projectMinecraftBatch as render, type ProjectableEvent } from '../src/event-view.ts';
import { formatSceneUpdate, SNAPSHOT, SYSTEM, OBSERVATION, EVIDENCE } from '../src/observation.ts';
import { TrackingBarCadence, SkillTitleCadence, trialArchiveField } from '#qiandengji';
import { ObservationDisclosure } from '../src/travel-poll.ts';
import * as sdk from 'agent-mc-world/client';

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
  assert.deepEqual(admissionTrace('mc_do',{explore:{}},{...reply,data:{exploration:{skill:'goto'}}},'b','call1'), trace);
  assert.deepEqual(admissionTrace('mc_do',{explore:{skill:'goto'}},reply,'b','call1'),{...trace,skill:'mc_do'});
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

test('failure uses the actual failing step and never includes raw command or authentication text',()=>{
  const native={kind:'task',phase:'blocked',terminal:true,id:'r:3',
    evidence:{steps:[{skill:'eat',outcome:'fail',decision:{reason:'food-consumption-unconfirmed'},detail:{text:'private'}},
      {skill:'goto',outcome:'skipped'}]}} as any;
  assert.equal(executionOutcome(native)?.reason,'food-consumption-unconfirmed');
  delete native.evidence.steps[0].decision;
  const shown={execution:{id:'r:3',phase:'blocked',evidence:{steps:[{skill:'eat',outcome:'fail',detail:'hunger unchanged'}]}}};
  assert.equal(executionOutcome(native,shown)?.reason,'hunger unchanged');
  assert.equal(executionOutcome(native,{routeObstacle:{code:'noSupport'}})?.reason,'noSupport');
  shown.execution.id='r:4';
  assert.equal(executionOutcome(native,shown)?.reason,'blocked');
  assert.equal(executionOutcome(native)?.reason,'blocked');
});

test('native state from both supported transports shares an observation, not another dimension or another NPC',()=>{
 const packet=event(1,stamp('04')),status=event(2,stamp('06').replace('mcagent:state.profession','MC_RPG status')),
   old=scene(3,{nativeRpg:stamp('05'),place:'still-here'}),again=event(4,stamp('07'),{world:'area:z'});
 const view=render([packet,status,old,again]);
 assert.equal(view.get(1),null);
 assert.match(view.get(2)!,/MC_RPG status.*00:00:06/);
 assert.doesNotMatch(view.get(3)!,/职业|00:00:05/);
 assert.match(view.get(3)!,/still-here/);
 assert.match(view.get(4)!,/00:00:07/);
});
test('preserve precise blocked detail, code, history and guidance when projecting the terminal',()=>{
 const data={id:'body:69',kind:'task',phase:'blocked',steps:[{skill:'goto',outcome:'fail',detail:'cannot stand (2,4,6)',reason:'noSupport'}],
   recoveryLesson:{id:'memo',historical:true,summary:'check first',usage:'lookup'}};
 const e=event(13,JSON.stringify(data)+'\n[恢复方法] keep',{execution:{...data,terminal:true},taskOutcome:{taskId:data.id}},'mc-task-agent.evidence');
 const compact=render([e]).get(13)!;
 for(const s of ['body:69','blocked','goto','cannot stand (2,4,6)','noSupport','历史经验 memo','check first','恢复方法'])assert.ok(compact.includes(s));
 assert.ok(compact.length<e.text.length);
 assert.equal(render([{...e,meta:{...e.meta,execution:{...data,terminal:true,id:'body:70'}}}]).size,0);
});

function scoped(cursor:number, parts:Record<string,string>, at=cursor*1000, patch:Record<string,unknown>={}) {
  const e=scene(cursor,parts);
  return {...e,ts:new Date(at).toISOString(),meta:{...e.meta,contextScope:'server-a/area:a',...patch}};
}

function shown(h:DisplayedScene,e:ProjectableEvent) {
  const patch=render([e],h);
  return patch.has(e.cursor)?patch.get(e.cursor)??'':e.text;
}

test('repeated automatic scene refresh is reduced only within a delivered connection',()=>{
  const h=new DisplayedScene();
  const first={body:'HP 11',place:'first cell',goals:'goal A'};
  assert.match(shown(h,scoped(1,first)),/HP 11/u);
  const again=render([scoped(2,{...first,place:'second cell'})],h);
  assert.match(again.get(2)!,/变化.*\nsecond cell/u);
  assert.doesNotMatch(again.get(2)!,/goal A|HP/u);
  assert.equal(render([scoped(3,first)],h).get(3)?.includes('first cell'),true);
  assert.equal(render([scoped(4,first)],h).get(4),null);
  for(const [i,meta] of [{world:'area:b'},{realm:'realmB'},{bodyRun:'another'},{bodyTransition:true},{worldTransition:true}].entries()){
    assert.match(shown(h,scoped(10+i,first,10000+1000*i,meta)),/goal A/);
  }
  h.reset();
  assert.match(shown(h,scoped(20,first)),/HP/u);
  assert.match(shown(h,scoped(21,first,321000)),/HP/u);
  assert.match(shown(h,scoped(22,first,320000)),/HP/u);
});

test('expired readings explicitly clear their baseline, including when the next value is identical',()=>{
  const h=new DisplayedScene();
  render([scoped(1,{queue:'working',lastObstacle:'blocked A'})],h);
  const expired=shown(h,scoped(2,{expired:'以下旧信息已失效，本次无读数：lastObstacle'}));
  assert.match(expired,/已失效/u);
  const after=render([scoped(3,{queue:'working',lastObstacle:'blocked A'})],h);
  assert.match(after.get(3)??'',/blocked A/);
  assert.doesNotMatch(after.get(3)??'',/working/);
  const forged=event(5,'[当前现场]\nworking',{sceneSpans:[['queue',7]]},'mc-task-agent.chat');
  assert.equal(render([forged],h).size,0);
});

test('bounded packet views keep loading and settlement apart and distrust unrelated chat, failures and unknown versions',()=>{
  const data={schemaVersion:1,action:'teleport',success:false,reason:'loading',manaCost:3,spentMana:0,status:'pending',
    point:{id:'sample',name:'A',worldName:'zone-one',dimension:'area:a',x:1,y:64,z:-8,available:true,landingChecked:false}};
  const make=(patch:Record<string,unknown>)=>'[MC 系统] MC_WAYPOINT_RESULT '+JSON.stringify({...data,...patch});
  const first=event(1,make({}),{systemState:true},SYSTEM);
  const next=event(2,make({success:true,reason:'ok',status:'success',spentMana:3}),{systemState:true},SYSTEM);
  const view=render([first,next]);
  assert.match(view.get(1)!,/pending\/loading.+落脚未核.+0\/3/u);
  assert.match(view.get(2)!,/success\/ok.+3\/3/u);
  assert.equal(render([event(3,make({}),{},SYSTEM)]).size,0);
  assert.deepEqual(projectedSystemPacket(make({schemaVersion:2})),{});
  assert.deepEqual(projectedSystemPacket(make({status:'failed'})),{});
  assert.deepEqual(projectedSystemPacket(make({})+' and some chat'),{});
});

test('self channel policy is summarized from the untruncated native message, never from chat-like text',()=>{
  const channel={schemaVersion:1,kind:'communication',scope:'self',playerUuid:'player-a',sessionId:'session-a',readOnly:true,observedAt:1000,
    communication:{schema:'agent-mc/chat-policy/v1',defaultChannel:'nearby',nearby:{scope:'same-world-range',radius:48},shout:{scope:'server',prefix:'!'},
      private:{scope:'single-recipient',command:'/msg <player> <text>'},mentionsExpandScope:false,deliveryAcknowledged:false,worldKey:'area:a',
      permissionNodes:{'essentials.chat.shout':false,'essentials.msg':true}}};
  const raw='[MC 系统] MC_COMMUNICATION '+JSON.stringify(channel)+' ⟨点击「label」→打开链接 hidden⟩';
  const compact=projectedSystemPacket(raw);
  assert.ok(compact.systemProjection);
  assert.doesNotMatch(JSON.stringify(compact),/player-a|session-a|hidden/);
  const clipped=raw.slice(0,88)+'…';
  const row=event(1,clipped,{...compact,systemState:true},SYSTEM);
  const shown=render([row]).get(1);
  assert.match(shown!,/48格.+全服!无权限.+\/msg有权限.+无送达证明/u);
  assert.equal(render([event(2,clipped,{...compact,systemState:true},'mc-task-agent.chat')]).size,0);
  assert.deepEqual(projectedSystemPacket(clipped),{});
  assert.equal(render([event(3,clipped,{...compact,systemState:true,serverPack:'none'},SYSTEM)]).size,0);
});

test('does not elide a first blocker, change the archived id or turn movement segments into proof of arrival',()=>{
  const h=new DisplayedScene();
  const steps=[{skill:'goto',outcome:'fail',reason:'noStand',detail:'target A'}];
  const data={id:'fixture:3',kind:'task',phase:'blocked',steps};
  const row=event(1,JSON.stringify(data),{contextScope:'server-a/area:a',execution:{...data,terminal:true,evidence:{steps}}},'mc-task-agent.evidence');
  row.ts=new Date(1000).toISOString();
  const unchanged=JSON.stringify(row);
  const changes=render([row,scoped(2,{lastObstacle:'最近一次任务#3 blocked：goto noStand target A'}),
    event(3,'往东走了 2 格,现在在 (1, 2, 3)',{nativeType:'minecraft.world'}),
    event(4,'往北走了 4 格,现在在 (1, 2, 7)',{nativeType:'minecraft.world'})],h);
  assert.match(changes.get(1)!,/noStand target A/);
  assert.match(changes.get(2)!,/上次#3 受阻（noStand）/);
  assert.equal(changes.get(3),null);
  assert.match(changes.get(4)!,/末段北4格 @\(1, 2, 7\)/);
  assert.equal(JSON.stringify(row),unchanged);
});

test('only an explicit measured step witness can advance a milestone in the terminal index',()=>{
  const t={kind:'task',id:'epoch:37',phase:'partial',terminal:true,goalCompleted:false} as const;
  const witness={advanced:true,slot:1,revision:2,step:3,source:'position'};
  const value=(goalMilestone:unknown)=>executionOutcome({...t,evidence:{goalMilestone}})?.goalMilestoneAdvanced;
  assert.equal(value(witness),true);
  assert.equal(value({...witness,source:'equipment'}),true);
  assert.equal(value({advanced:false}),false);
  assert.equal(value({advanced:true}),undefined);
  assert.equal(value({...witness,source:'judgment'}),undefined);
  assert.equal(value({...witness,step:0}),undefined);
  assert.equal(value(null),undefined);
});

test('role and travel updates retain changed readings without carrying them into another realm',()=>{
  const h=new DisplayedScene();
  const read=(n:number,mp:string,opt:Record<string,unknown>={})=>shown(h,scoped(n,{
    nativeRpg:'[原生 RPG 最近观测] mcagent:state.profession 2026-01-01T00:00:0'+n+'Z；职业 测试；RPG战斗等级 12，经验 120；学习点 1；当前准备技能 skill_a；魔力 '+mp+'/25；服务端余额 9',
  },n*1000,opt));
  assert.match(read(1,'12'),/职业 测试/u);
  const changed=read(2,'13.5');
  assert.match(changed,/职业增量 00:00:02Z.*魔力 13\.5\/25/u);
  assert.doesNotMatch(changed,/经验|余额/u);
  assert.match(read(3,'13.5',{realm:'other'}),/职业 测试/u);
  assert.match(read(4,'13.5',{realm:'other',bodyRun:'body2'}),/经验 120/u);
  assert.match(read(5,'13.5',{serverPack:'vanilla'}),/原生 RPG 最近观测/u);
  assert.match(read(6,'14'),/魔力 14/u);
  shown(h,scoped(7,{expired:'以下旧信息已失效，本次无读数：nativeRpg'}));
  assert.match(read(8,'15'),/余额9/u);
});
test('new observed companion state survives while only identical stale samples can fold',()=>{
  const h=new DisplayedScene();
  const changed=(n:number,fact:string,past:string)=>shown(h,scoped(n,{companions:'[伙伴现况]\n'+fact+'\n[伙伴旧采样]\n'+past}));
  assert.match(changed(1,'seen','older'),/older/u);
  assert.match(changed(2,'unknown','older'),/unknown\n旧采样未变，非现况/u);
  assert.match(changed(3,'gone','newer'),/newer/u);
  h.reset();
  assert.match(changed(4,'seen','newer'),/newer/u);
});

test('keeps task guidance and counts, avoids merging exceptions and restricts talent projection to known records',()=>{
  const item={type:'MC_MARKET_STATUS',schemaVersion:1,phase:'travel',summary:'本阶段已记录 2/3，还差 1',nextAction:'走到第三处后复核',
    task:'sample',progress:2,target:3,remaining:1,command:'/mycli guild status',nextCommand:'/mycli guild status'};
  const e=(n:number,patch={})=>event(n,'[MC 系统] '+JSON.stringify({...item,...patch}),{systemState:true},SYSTEM);
  const out=render([e(1),e(2),e(3,{error:true}),e(4,{progress:0})]);
  assert.equal(out.get(1),null);
  assert.match(out.get(2)!,/委托读数.*sample travel 2\/3.*走到第三处后复核/u);
  for(const n of [3,4])assert.match(out.get(n)!,/MC_MARKET_STATUS/u);
  const data={nodes:{a:{id:'a',displayName:'示例能力',cost:1}},allocated:{example:[]},talentPoints:0,
    summary:'天赋点 0；a 示例能力(1点)。查看条件：/mycli skills info <ID>'};
  const pack=(patch={})=>projectedSystemPacket('[MC 系统] MC_RPG '+JSON.stringify({...data,...patch})).systemProjection;
  assert.match(pack()!.text,/0点 已配 无。未配 a 示例能力/u);
  assert.equal(pack({error:'denied'}),undefined);
  assert.equal(pack({extra:true}),undefined);
  const plugin=(patch={})=>projectedSystemPacket('[MC 插件] MC_RPG '+JSON.stringify({...data,...patch})).systemProjection;
  assert.deepEqual(plugin(),pack());
  assert.equal(plugin({error:'denied'}),undefined);
  assert.equal(pack({allocated:{example:['unknown']}}),undefined);
});

test('a repeated intent only reuses identical labels, never blockers, unknown lines, revisions or authority',()=>{
  const h=new DisplayedScene();
  const goals=(rev=3,note='供料待核')=>'登记意图，进度待核对，变化时用 mc_goal 订正。目标:#1 v2 施工 里程碑:1/3 下一步:找木料 · #1 v2当前 #2 v'+rev+'阻 · #2 v'+rev+'阻塞:'+note+' · #2 v'+rev+' 备用计划\n原条件待查';
  assert.match(shown(h,scoped(1,{goals:goals()})),/备用计划/u);
  const d=shown(h,scoped(2,{goals:goals(3,'需凭证')}));
  assert.match(d,/#1 v2 1\/3 续:找木料/u);
  assert.match(d,/需凭证.*\n原条件待查/u);
  assert.doesNotMatch(d,/备用计划/u);
  assert.match(shown(h,scoped(3,{goals:goals(4)})),/#2 v4 备用计划/u);
  assert.match(shown(h,scoped(4,{goals:goals(4)},4000,{bodyRun:'next'})),/施工.*备用计划/u);
  assert.match(shown(h,scoped(5,{goals:goals(4)},405000)),/施工.*备用计划/u);
});

test('only a matching trusted label can be reused before expiry',()=>{
  const h=new DisplayedScene();
  const next=(n:number, at=n*1000, patch={})=>scoped(n,{place:'草地 脚下草 @('+n+',2,3) 主世界 朝东'},at,patch);
  assert.match(shown(h,next(1)),/Sample · area:a/u);
  assert.match(shown(h,next(2)),/地形同前 @\(2,2,3\)/u);
  assert.match(shown(h,next(3,91000)),/Sample · area:a/u);
  assert.match(shown(h,next(4,92000,{bodyRun:'two'})),/Sample · area:a.*\n草地/u);
  h.reset();
  assert.match(shown(h,next(5,93000,{bodyRun:'two'})),/Sample · area:a/u);
  const other=next(6,94000,{bodyRun:'two'});
  other.text=other.text.replace('Sample','Other');
  assert.match(shown(h,other),/Other · area:a/u);
});

test('trial and protection packets require exact unverified or denied state, retain instructions and all changes',()=>{
  const h=new DisplayedScene();
  const trial=(f:boolean)=>'[当前试炼；历史成绩不能当作本次通关]\n'+JSON.stringify({source:'server',fresh:f,status:'unverified',floorCleared:null,query:'trial.status'});
  assert.match(shown(h,scoped(1,{currentTrial:trial(false)})),/未验层数.*trial.status/u);
  assert.match(shown(h,scoped(2,{currentTrial:trial(true)})),/fresh":true/u);
  const make=(patch:Record<string,unknown>)=>'[MC 系统] MC_PROTECTION '+JSON.stringify({schemaVersion:1,kind:'building',action:'place',status:'deny',
    allowed:false,reason:'outside_area',world:'area:a',x:1,y:2,z:-3,retrySameAction:false,nextAction:'停止操作；取得主人授权或更换目标后重新查询。',
    detailCommand:'/mycli protect place 1 2 -3 --verbose --json',detailAvailable:true,...patch});
  assert.match(projectedSystemPacket(make({})).systemProjection!.text,/outside_area 拒绝.*停止操作.*place 1 2 -3/u);
  for(const patch of [{allowed:true},{extra:true},{subject:'other'},{x:2},{suppressedNotices:1},{retrySameAction:true}])
    assert.deepEqual(projectedSystemPacket(make(patch)),{});
  const plain=event(6,make({}),{systemState:true},'mc-task-agent.chat');
  assert.equal(shown(h,plain),plain.text);
});

test('movement notifications retain both positions and unknown cause, including identical-looking player text',()=>{
  const s='位置突然变了:从 (1, 2, 3) 更新到 (2, 3, 4),相差 2 格。这是服务端位置更新，原因与发起者未由此事件确认；可能是自己发起的移动/传送，也可能是外部影响，须对照原动作与服务端回执。';
  const v=shown(new DisplayedScene(),event(1,s));
  assert.match(v,/服务端移位 \(1, 2, 3\)→\(2, 3, 4\).*发起者未知/u);
  const player=event(2,s,{},'mc-task-agent.chat');
  assert.equal(shown(new DisplayedScene(),player),player.text);
});

test('an installed observation policy owns repeat detection when the SDK provides it',()=>{
  if (!('ObservationDisclosure' in sdk)) {
    assert.equal(typeof new ObservationDisclosure().record,'function');
    return;
  }
  assert.equal(ObservationDisclosure,sdk.ObservationDisclosure);
  const g=new ObservationDisclosure();
  const args={mode:'rays'};
  const hit={...args,query_anchor:[1,2,3],changed:true,status:'complete',summaryPoll:'same_ray_hits'};
  assert.equal(g.record(g.epoch,'a',args,hit,1000),false);
  assert.equal(g.record(g.epoch,'a',args,hit,1450),true);
  assert.equal(g.record(g.epoch,'a',args,{...hit,summaryPoll:undefined},1500),false);
  assert.equal(g.available(1501),true);
});

test('projects only known inaccessible board offers and preserves the raw event, scope, and advertised rewards',()=>{
  const row='[MC 系统] tm_amber_road 琥珀之路 · 到指定地点完成委托，须先向公会确认路线。 [another_contract_active] · 声望+18 / 绿宝石×5';
  const e=(cursor:number,value=row,extra={})=>event(cursor,value,{systemState:true,...extra},SYSTEM);
  const first=e(1);
  const next=e(2);
  const newer=e(3,row.replace('须先','出发前先'));
  const diff=e(4,row,{world:'area:b'});
  const skill=e(5,row.replace('another_contract_active','skill_required:survey'));
  const views=render([first,next,newer,diff,skill]);
  assert.equal(views.get(1),null);
  assert.match(views.get(2)!,/tm_amber_road 琥珀之路 .*another_contract_active.*声望\+18 绿宝石×5/u);
  for(const n of [2,3,4,5]) assert.doesNotMatch(views.get(n)!,/指定地点/u);
  assert.match(views.get(5)!,/skill_required:survey/u);
  assert.ok(first.text.endsWith(row));
  for(const reason of ['in_progress','可接','ready_to_claim','future_rule','completed_once] [额外奖励']) {
    const x=e(6,row.replace('another_contract_active',reason));
    assert.equal(render([x]).get(6)??x.text,x.text);
  }
  for(const x of [e(7,row,{systemState:false}),e(8,row,{serverPack:'none'}),e(9,row+' 截止今晚'),
      event(10,row,{systemState:true},'mc-task-agent.chat')]) assert.equal(render([x]).get(x.cursor)??x.text,x.text);
});

test('retains scoped destination and denial semantics without repeating private link metadata',()=>{
  const denied={schemaVersion:1,action:'teleport',success:false,status:'denied',reason:'unsafe_landing',
    errorCode:'UNSAFE_LANDING',errorMessage:'落点不安全或角色没有站稳。',retryable:false,
    nextAction:'检查落点，不拆私产。',nextCommands:['/mycli waypoint list'],
    retryPolicy:'先按nextCommands解决条件；不自动重放动作',manaCost:6,spentMana:0,
    point:{id:'sample',name:'A',worldName:'zone-one',dimension:'area:a',x:1,y:64,z:-8,available:true,landingChecked:false,shareCode:'EXAMPLE'}};
  const make=(patch={})=>projectedSystemPacket('[MC 系统] MC_WAYPOINT_RESULT '+JSON.stringify({...denied,...patch}));
  assert.match(make().systemProjection!.text,/denied.*unsafe_landing.*zone-one.*落脚未核.*0\/6.*禁止自动重试。检查落点，不拆私产/u);
  assert.doesNotMatch(make().systemProjection!.text,/EXAMPLE/u);
  for (const p of [{retryable:true},{unknown:1},{spentMana:2},{errorCode:'OTHER'},{nextCommands:[]}]) assert.deepEqual(make(p),{});
  const row=(n:number,a:string)=>event(n,'[MC 系统] MC_'+a,{systemState:true},SYSTEM);
  const coord='dimension=minecraft:world_new x=-54 y=64 z=88';
  const sample='GUILD_SHARED id=tools name=工具 world=new '+coord+' scope=public slots=54';
  const x=render([row(1,sample),row(2,sample),row(3,'GUILD_SHARED_OVERFLOW category=tools group=3 '+coord+' scope=public slots=54'),
    row(4,'TRAVEL id=home mana=7 '+coord),row(5,'WAYPOINT id=library '+coord)]);
  assert.equal(x.get(1),null);
  assert.match(x.get(2)!,/tools 工具 容量54 minecraft:world_new\/new @\(-54,64,88\)/u);
  assert.match(x.get(3)!,/溢出箱.*组3 容量54/u);
  assert.match(x.get(4)!,/路线.*home 魔力7/u);
  assert.match(x.get(5)!,/路标.*library/u);
  for(const v of [sample+' full=true',sample.replace('public','private'),'WAYPOINT id=library '+coord+' danger=true']) {
    assert.equal(render([row(1,v)]).size,0);
  }
});

test('adjacent locked offers share one legend without losing item facts or crossing a delivery boundary',()=>{
  const e=(n:number,extra={},reason='another_contract_active')=>event(n,
    '[MC 系统] tm_way_'+n+' 路段'+n+' · 保持路线。 ['+reason+'] · 声望+'+(11+n)+' / 绿宝石×'+n,
    {systemState:true,...extra},SYSTEM);
  const list=[1,2,3,4,5].map(n=>e(n));
  const saved=JSON.stringify(list);
  const view=render(list);
  assert.equal(JSON.stringify(list),saved);
  assert.match(view.get(1)!,/another_contract_active.*奖励预览.*声望.*绿宝石/u);
  for(const x of list){
    assert.ok(view.get(x.cursor)!.includes('tm_way_'+x.cursor+' 路段'+x.cursor+' '+(11+x.cursor)+'/'+x.cursor));
    if(x.cursor>1)assert.doesNotMatch(view.get(x.cursor)!,/another_contract_active/u);
  }
  for(const split of [e(3,{world:'area:other'}),e(3,{scope:'different'}),e(3,{bodyRun:'other'}),
      e(3,{},'completed_once'),e(3,{},'available'),e(3,{systemState:false}),event(3,'chat',{},'mc-task-agent.chat')]){
    const chunks=render([e(1),e(2),split,e(4),e(5)]);
    for(const n of [1,2,4,5])assert.match(chunks.get(n)!,/another_contract_active.*声望/u);
  }
  assert.match(render([e(6)]).get(6)!,/another_contract_active.*声望/u);
});

test('typed ground blockers preserve the vertical target and a single executable XZ repair without loss of other fields',()=>{
  for(const code of ['noStand','noSupport']){
    const detail=(code==='noStand'?'目标那一格站不进人，不代表整条路线不通':'目标附近有能容身的空位 (6, 19, -6)，但脚下缺少支撑；没有核实到该高度可站立的落点')
      +'（仅水平接近可用二维 at:[5,-6]，精确落脚先核对实际脚部高度）;探路到 (5, 20, -6):\n以下仅…';
    const suffix='\n[恢复方法] 仅水平探路可改用 goto at:[5,-6]；指定高度任务保留原目标。';
    const obstacle={code,reason:(code==='noStand'?'目标格被占':'目标脚下缺少支撑')+'，若只需水平接近改用二维 [x,z]，精确落脚先核对高度'};
    const make=(d=detail,t=suffix,obj:Record<string,unknown>=obstacle)=>{
      const data={id:'body:29',kind:'task',phase:'blocked',steps:[{skill:'goto',outcome:'fail',reason:code,detail:d}],routeObstacle:obj,
        repeatFailure:{attempts:2,sameTarget:true,observation:'changed'}};
      return event(12,JSON.stringify(data)+t,{execution:{...data,terminal:true}},EVIDENCE);
    };
    const emit=(e:ReturnType<typeof make>)=>render([e]).get(12)??e.text;
    const original=make(), old=JSON.stringify(original), output=emit(original);
    assert.equal(JSON.stringify(original),old);
    assert.match(output,/blocked body:29.*goto fail no/u);
    assert.match(output,/\(5,20,-6\).*指定高度保留目标.*受阻2次/u);
    assert.doesNotMatch(output,/恢复方法|routeObstacle|以下仅/u);
    if(code==='noSupport')assert.match(output,/\(6,19,-6\)缺支撑/u);
    assert.deepEqual(JSON.parse(output.match(/\{"steps".*\}/u)![0]), {steps:[{skill:'goto',at:[5,-6]}]});
    assert.ok(emit(make(detail,'\n另一条建议')).includes('另一条建议'));
    for (const e of [make(detail.replace('以下仅…','路径经过未记录的危险区域。')),make(detail.replace('[5,-6]','[7,-6]')),
       make(detail,suffix,{...obstacle,extra:'keep'})])assert.match(emit(e),/routeObstacle/u);
  }
});

test('compact only consecutive identical validated lock rows on the same active context, never a changed reward or new handoff',()=>{
  const list=(start=0,patch={},secs=0,last=1)=>Array.from({length:6},(_,i)=>({
    ...event(start+i,'[MC 系统] tm_way_'+i+' 路段'+i+' · 详细说明 [another_contract_active] · 声望+8 / 绿宝石×'+(i===5?last:1),
      {systemState:true,contextScope:'ctx',...patch},SYSTEM),ts:new Date(1750000000000+secs*1000+i).toISOString()}));
  const h=new DisplayedScene();
  const first=list();
  assert.match(render(first,h).get(1)!,/tm_way_1/);
  const same=render(list(30,{},600),h);
  assert.equal(same.get(30),null);
  assert.match(same.get(35)!,/锁定条目与上次一致 ×6/);
  // Refresh is relative to the full table, not the last cache hit.
  assert.match(render(list(40,{},900),h).get(40)!,/tm_way_0/);
  assert.match(render(list(50,{},910,2),h).get(55)!,/tm_way_5 路段5 8\/2/);
  assert.match(render(list(60,{world:'area:b'},920,2),h).get(60)!,/tm_way_0/);
  h.reset();
  assert.match(render(list(70,{world:'area:b'},930,2),h).get(70)!,/tm_way_0/);
  const gap=list(80,{world:'area:b'},940,2); gap[3]!.cursor=99;
  assert.match(render(gap,h).get(80)!,/tm_way_0/);
  const other=list(100,{world:'area:b'},950,2);
  other[2]!.text=other[2]!.text.replace('another_contract_active','in_progress');
  assert.ok((render(other,h).get(102)??other[2]!.text).includes('in_progress'));
});

test('a rotated observation menu is visible to the model without fake change claims or a stale queue',()=>{
  const f={liveQueue:{running:null,waiting:[],hold:null,observedAt:Date.now()}};
  const base=requestStateText(f);
  if (!('actionStateText' in sdk)) {assert.equal(base,null);return;}
  const next=requestStateText(f,true)!;
  assert.ok(base&&next.startsWith(base));
  assert.match(next,/暂收起 mc_observe/u);
  assert.doesNotMatch(next,/未变/u);
  assert.ok(next.length<=148&&next.split('\n').length<=3);
  assert.equal(requestStateText({liveQueue:{...f.liveQueue,observedAt:Date.now()-20000}},true),null);
  assert.equal(requestStateText(f),base);
});

test('large mixed locked boards form an on-demand index at the last source, not a decision or payout',()=>{
  const list=(start=0,patch={},last=1)=>Array.from({length:15},(_,i)=>({
    ...event(start+i,'[MC 系统] tm_path_'+i+' 路段'+i+' · 提示文字 ['+(i<7?'another_contract_active':'skill_required:arc')+'] · 声望+8 / 绿宝石×'+(i===12?last:1),
      {systemState:true,contextScope:'ctx',...patch},SYSTEM),ts:new Date(1750000000000+start+i).toISOString()}));
  const h=new DisplayedScene();
  const batch=list(),raw=JSON.stringify(batch),views=render(batch,h);
  assert.equal(JSON.stringify(batch),raw);
  for(let i=0;i<14;i++)assert.equal(views.get(i),null);
  assert.match(views.get(14)!,/锁定 ×15 another_contract_active×7 skill_required:arc×8.*仅预览.*mc_messages/);
  const change=render(list(15,{},3),h);
  assert.match(change.get(27)!,/tm_path_12 路段12 8\/3/);
  const active=list(35);active[6]!.text=active[6]!.text.replace('another_contract_active','in_progress');
  const split=render(active,h);
  assert.ok(split.get(36)!.includes('tm_path_1'));
  assert.ok(split.get(41)!.includes('in_progress'));
  const alt=list(60);alt[7]!.meta!.world='area:b';
  assert.ok(render(alt,h).get(61)!.includes('tm_path_1'));
  const untagged=list(80,{serverPack:'none'});
  assert.ok(render(untagged,h).get(94)?.includes('tm_path_14'));
  const unknown=list(105);unknown[4]!.text+=' / 特殊条件';
  assert.match(render(unknown,h).get(109)!,/特殊条件/);
});

test('project only the exact unchanged automatic tidy receipt, never changed, manual, destructive or ambiguous results',()=>{
  const synthetic=(digit:string)=>[8,4,4,4,12].map(n=>digit.repeat(n)).join('-');
  const original={schemaVersion:1,playerUuid:synthetic('1'),requestId:synthetic('2'),
    action:'tidy',success:true,reason:'unchanged',serverOperator:false,dryRun:false,automatic:true,discardCommon:false,
    changed:false,beforeOccupied:35,afterOccupied:35,freedSlots:0,mergedItems:0,discarded:[],nextCommand:'/mycli trade recycle list --json'};
  const packet=(patch={})=>'[MC 系统] MC_INVENTORY_TIDY '+JSON.stringify({...original,...patch});
  const v=render([event(1,packet(),{systemState:true},SYSTEM)]).get(1)!;
  assert.match(v,/自动整理.*35\/36格.*未销毁/);
  assert.ok(!v.includes(original.requestId));
  for(const patch of [{afterOccupied:34},{freedSlots:1},{automatic:false},{discardCommon:true},{changed:true},
    {discarded:[{}]},{dryRun:true},{success:false},{playerUuid:''},{extra:true}])assert.deepEqual(projectedSystemPacket(packet(patch)),{});
});

test('gated container hints, movements and combat updates retain counts and changes',()=>{
  const hint='[MC 插件] 【背包快满】随身背包只剩 2 格。个人箱 133/200 格，余 67 格。箱内 900 件（武器及法器 10、防具 4、消耗品 60、其他 826）。 建议 /mycli inventory store，整批成功远程存入只耗2魔力。若只存一类，可先存「种子」×3，用 /mycli arena stash putslot 4 3。 清杂物 /mycli inventory clean，捐余物 /mycli inventory donate；均可加 --dry-run。';
  const notice=(n:number,s:string)=>event(n,s,{systemState:true},SYSTEM);
  const combat='还在打:3 只在附近(最近的是蜘蛛),刀 6 次命中 4 次,远程发射 2 次命中 1 次,手里是石剑,生命 13/20。';
  const batch=[notice(1,hint),notice(2,hint),notice(3,hint.replace('putslot 4 3','putslot 4 1')),
    event(4,combat),event(5,combat,{},'mc-task-agent.chat'),
    event(6,'往东走了 5 格,现在在 (1, 3, 6);包里少了 石头×1(剩 2)',{nativeType:'minecraft.world'}),
    event(7,'往东走了 3 格,现在在 (4, 3, 6)',{nativeType:'minecraft.world'})];
  const view=render(batch);
  assert.equal(view.get(1),null);
  assert.match(view.get(2)!,/余2格.*133\/200格余67.*种子.*putslot 4 3.*--dry-run/);
  assert.ok(view.get(3)?.includes('putslot 4 1'));
  assert.match(view.get(4)!,/近蜘蛛.*周围3.*4\/6.*1\/2.*石剑.*13\/20/);
  assert.equal(view.has(5),false);
  assert.ok(view.get(6)?.includes('包里少了 石头×1(剩 2)'));
  assert.ok(view.get(7)?.includes('末段东3格'));
});

test('silent endings and confirmed verification blockers never give dialogue success credit',()=>{
  const base={kind:'dialogue-result',companionId:'one',operationId:'op'};
  const status=(value:Record<string,string>)=>dialogueOutcome({...base,...value},'session');
  assert.equal(status({status:'unknown'}),undefined);
  assert.equal(status({status:'closed'}),undefined);
  const silent='controller_acknowledged_without_speech';
  const ack=status({status:'closed',closeReason:silent});
  assert.equal(ack?.reason,silent);
  assert.equal(ack?.terminalStatus,'cancelled');
  assert.equal(ack?.taskId,status({status:'replied'})?.taskId);
  assert.equal(status({status:'unknown',closeReason:silent}),undefined);
  assert.equal(status({status:'closed',closeReason:'model_ended'})?.terminalStatus,'cancelled');
  assert.equal(status({status:'unknown',unconfirmedReason:'invented'}),undefined);
  assert.equal(status({status:'unknown',unconfirmedReason:'listener_left'})?.terminalStatus,'blocked');
  assert.equal(status({status:'unknown',unconfirmedReason:'model_timeout'})?.reason,'reply_unconfirmed:model_timeout');
});

test('a fresh repeated note refusal narrows only two choices and clears with the actual state',()=>{
  const f={readiness:{at:100,gates:[{tool:'memory:write',busy:true,repeated:true}]}};
  assert.equal(noteRestriction(null),undefined);
  assert.equal(noteRestriction(f,10100),undefined);
  assert.equal(noteRestriction({readiness:{at:500,gates:[]}},500),undefined);
  if (!('unavailableNoteChoices' in sdk)) return;
  assert.deepEqual(noteRestriction(f,101),{property:'action',values:['remember','revise']});
});

test('shortens only verified read-only recycle rows, preserving slots, value, durability and account identity',()=>{
  const requestId=[8,4,4,4,12].map(n=>'1'.repeat(n)).join('-');
  const item={id:'minecraft:iron_helmet',quantity:1,name:'头盔',damage:2,maxDurability:65,remainingDurability:63,
    componentHash:'a'.repeat(64),enchantments:['unbreaking:1'],serializedItemBase64:'YSs='};
  const sample={schemaVersion:1,requestId,queryOnly:true,success:true,action:'recycle_list',reason:'ok',pending:false,
    balanceAvailable:true,balance:17,currency:'金币',balanceCommand:'/mycli trade wallet',walletAlias:'/mycli arena wallet',
    source:'chest',slot:35,unitPrice:7,item,quantity:0};
  const raw=(v:unknown)=>'[MC 系统] MC_ARENA_ECONOMY '+JSON.stringify(v);
  const input=raw(sample), e=event(1,input,{systemState:true},SYSTEM);
  const body=render([e]).get(1)!;
  assert.ok(body.length<input.length*.6);
  assert.match(body,/只读非成交.*chest槽35.*iron_helmet.*×1.*63\/65.*unbreaking:1.*参考单价7.*17金币/);
  assert.ok(body.includes(requestId) && body.includes(item.componentHash));
  assert.ok(!body.includes(item.serializedItemBase64));
  assert.ok(e.text.endsWith(input));
  const {source,slot,unitPrice,...meta}=sample;
  const end={...meta,action:'recycle_list_end',item:null,page:1,pages:2,quantity:13,total:13};
  assert.match(render([event(2,raw(end),{systemState:true},SYSTEM)]).get(2)!,/页尾.*1\/2.*13/);
  const next=event(2,raw({...sample,slot:36}),{systemState:true},SYSTEM);
  assert.match(render([e,next]).get(2)!,/chest槽36/);
  for(const patch of [{action:'sell'},{action:'quote'},{success:false},{balance:null},{pending:true},{balanceAvailable:false},
    {additional:true},{slot:541},{item:{...item,remainingDurability:80}},{queryOnly:false},{requestId:''},{reason:'unknown'}]){
    assert.deepEqual(projectedSystemPacket(raw({...sample,...patch})),{});
  }
  for(const meta of [{serverPack:'none',systemState:true},{serverPack:'qiandengji',systemState:false}]) {
    const copy=event(3,input,meta,SYSTEM);
    assert.ok((render([copy]).get(3)??copy.text).includes('serializedItemBase64'));
  }
});

test('trade quote, settlement and an undelivered purchase stay distinct even when the text was clipped',()=>{
  const requestId=[8,4,4,4,12].map(n=>'1'.repeat(n)).join('-');
  const quoteId=requestId.replaceAll('1','2');
  const item={id:'minecraft:iron_helmet',quantity:1,name:'头盔',damage:2,maxDurability:65,remainingDurability:63,
    componentHash:'a'.repeat(64),enchantments:[{id:'unbreaking',level:1}],serializedItemBase64:'YWJj'.repeat(600)};
  const common={schemaVersion:1,requestId,item,quantity:1,quoteId,queryOnly:false,success:true,reason:'ok',pending:false,
    balanceAvailable:true,balance:17,currency:'金币',balanceCommand:'/mycli trade wallet',walletAlias:'/mycli arena wallet'};
  const quote={...common,action:'quote',source:'chest',slot:35,price:7,expiresAt:5000000,validForSeconds:300,maxOutstandingQuotes:32,
    confirmCommand:'/mycli trade recycle sell '+quoteId,refreshCommand:'/mycli trade recycle quote chest 35 1'};
  const sell={...common,action:'sell',earned:7,requestedCredit:7,requestedQuantity:1};
  const buy={...common,action:'buy',quoteId:'shop:'+quoteId,transactionId:'shop:'+quoteId,offerId:'helmet',daily:false,
    reason:'queued_for_personal_chest',requestedSpend:8,spent:8,pending:true,paymentPending:false,pendingCount:1,
    transferredToInventory:false,deliveryStatus:'queued',destination:'pending_rewards',
    nextAction:'arena stash collect',nextSafeRead:'arena stash summary'};
  const raw=(v:unknown)=>'[MC 系统] MC_ARENA_ECONOMY '+JSON.stringify(v);
  const rows=[quote,sell,buy].map((v,i)=>event(i+1,raw(v).slice(0,1000),{systemState:true,...projectedSystemPacket(raw(v))},SYSTEM));
  const copy=JSON.stringify(rows);
  const texts=render(rows);
  assert.equal(JSON.stringify(rows),copy);
  assert.match(texts.get(1)!,/报价·未成交.*chest槽35.*7金币.*300秒.*5000000.*32份/);
  assert.ok(texts.get(1)!.includes(quote.confirmCommand));
  assert.ok(texts.get(1)!.includes(quote.refreshCommand));
  assert.match(texts.get(2)!,/回收成交.*入账7金币.*已用报价.*17金币/);
  assert.match(texts.get(3)!,/已扣款·待入个人箱.*扣8金币.*未进背包.*勿重复买.*stash summary.*stash collect/);
  for (const i of [1,2,3]){
    const text=texts.get(i)!;
    assert.ok(text.length<600 && text.includes(requestId) && text.includes(quoteId));
    assert.match(text,/iron_helmet.*63\/65.*unbreaking/);
    assert.ok(text.includes(item.componentHash) && !text.includes('serializedItemBase64'));
    assert.ok(!text.includes(item.serializedItemBase64.slice(0,20)));
  }
  for (const invalid of [{...quote,confirmCommand:quote.refreshCommand},{...quote,source:'bag',slot:36},
    {...quote,refreshCommand:quote.refreshCommand+'0'},{...sell,reason:'quote_unknown_or_consumed',success:false},
    {...sell,requestedCredit:8},{...sell,pending:true},{...buy,transactionId:'shop:'+requestId},
    {...buy,paymentPending:true},{...buy,pending:false},{...buy,transferredToInventory:true},{...buy,spent:7},
    {...buy,destination:'inventory'},{...buy,nextAction:'unexpected'},{...quote,extra:'new field'}])
    assert.deepEqual(projectedSystemPacket(raw(invalid)),{});
  for(const v of [quote,sell,buy]) {
    for(const patch of [{schemaVersion:2},{queryOnly:true},{requestId:''},{warning:'x'},{quantity:0},{success:false}]){
      assert.deepEqual(projectedSystemPacket(raw({...v,...patch})),{});
    }
    const str=raw(v);assert.deepEqual(projectedSystemPacket(str.slice(0,1000)),{});
    const chat=event(4,str,{systemState:false},SYSTEM);
    assert.ok((render([chat]).get(4)??chat.text).includes('serializedItemBase64'));
  }
});

test('distinguishes an empty stash operation from a plan, confirmed storage or a partial transfer',()=>{
  const init={schemaVersion:1,action:'store',success:true,reason:'preview',dryRun:true,playerUuid:[8,4,4,4,12].map(n=>'2'.repeat(n)).join('-'),
    moved:0,freedSlots:0,manaSpent:0,plannedItems:3,plannedFreedSlots:1,quotedMana:2,leftForCapacity:0,leftForUnavailableChest:0,
    items:{'minecraft:carrot':3}};
  const raw=(patch:object)=>'[MC 系统] MC_INVENTORY_BATCH '+JSON.stringify({...init,...patch});
  const text=(patch:object)=>render([event(1,raw(patch),{systemState:true},SYSTEM)]).get(1)!;
  assert.match(text({}),/预览·未执行.*预计3件.*1格.*魔力消耗2.*carrot×3/);
  const done={reason:'completed',dryRun:false,moved:3,freedSlots:1,manaSpent:2,requestId:[8,4,4,4,12].map(n=>'4'.repeat(n)).join('-')};
  assert.ok(text(done).includes(done.requestId));
  assert.match(text(done),/已存3件.*carrot×3/);
  assert.match(text({reason:'nothing_to_move',dryRun:false,items:{},plannedItems:0,plannedFreedSlots:0,quotedMana:0}),/未移动/);
  for(const patch of [{...done,requestId:null},{requestId:done.requestId},{...done,leftForCapacity:1},{...done,moved:1},{...done,manaSpent:1},{success:false},{action:'clean'},
    {action:'donate'},{moved:1},{unknown:true},{items:{}},{playerUuid:''},{reason:'completed'}])
    assert.deepEqual(projectedSystemPacket(raw(patch)),{});
});

test('worker progress remains independent while native readings share the same scoped batch',()=>{
  function working(cursor:number,id:string,seq:number,text:string) {
    const item=scene(cursor,{nativeRpg:stamp('0'+cursor),worker:text,queue:'步骤'+seq,lastObstacle:'受阻'+seq});
    item.ts='2026-01-01T00:00:0'+cursor+'Z';
    Object.assign(item.meta!,{contextScope:'a',workerTaskId:id,workerStepCount:seq});
    return item;
  }
  const a=working(1,'first',1,'核对木板'),b=working(2,'second',2,'清点物资');
  const before=JSON.stringify([a,b]);
  const history=new DisplayedScene();
  const changed=render([a,b],history);
  const frames=[a,b].map(x=>changed.has(x.cursor)?changed.get(x.cursor):x.text);
  assert.match(frames[0]!,/核对木板/); assert.match(frames[1]!,/清点物资/);
  assert.match(frames[0]!,/受阻1/); assert.match(frames[1]!,/受阻2/);
  assert.equal((frames.join('').match(/职业技能现读/g)??[]).length,1);
  assert.equal(JSON.stringify([a,b]),before);
  const c=working(3,'third',3,'清点物资');
  const next=render([c],history);
  assert.match(next.get(3)??c.text,/清点物资/);
  const again=working(4,'fourth',4,'重新观测');
  again.meta!.world='other';
  assert.match(render([again],history).get(4)??again.text,/职业技能现读/);
  for (const patch of [{sceneSpans:[['worker',1]]},{workerStepCount:-1},{contextScope:null},{taskOutcome:{}},{playerPresence:true}]) {
    const invalid=working(5,'bad',5,'保留');
    Object.assign(invalid.meta!,patch);
    assert.equal(render([invalid]).has(invalid.cursor),false);
  }
  const callback=working(6,'other',6,'回执');
  callback.type=OBSERVATION;
  assert.equal(render([callback]).has(6),false);
});

test('requires a verified running subscription to mark a redundant read, not prose or a legacy status',()=>{
  const feedback={outcomeKind:'ok_reused',code:'worker_status_unchanged',redundantPoll:true,terminalNoRetry:true};
  const data={id:'task',status:'running'};
  assert.deepEqual(workerReadFeedback({data,feedback},'status'),
    {terminalNoRetry:true,trace:{outcomeKind:'ok_reused',code:'worker_status_unchanged',redundantPoll:true}});
  for(const invalid of [{data,text:'worker_status_unchanged'}, {data,feedback:{...feedback,terminalNoRetry:false}},
    {data:{id:'task',status:'reported'},feedback},{data:{...data,id:''},feedback},{data,feedback,failed:true}]){
    assert.equal(workerReadFeedback(invalid,'status'),undefined);
    assert.equal(workerReadFeedback(invalid,'wait'),undefined);
  }
  assert.deepEqual(workerReadFeedback({data,feedback},'wait'), workerReadFeedback({data,feedback},'status'));
  for(const other of ['resume','start','cancel','steer'])assert.equal(workerReadFeedback({data,feedback},other),undefined);
  assert.deepEqual(workerReadFeedback({failed:true,feedback:{outcomeKind:'fail_busy',code:'worker_busy',terminalNoRetry:true}},'resume'),
    {terminalNoRetry:true,trace:{outcomeKind:'fail_busy',code:'worker_busy'}});
});

test('only archives continuous tracking samples, delivering arrival, separation and discontinuities',()=>{
  const bar={id:[8,4,4,4,12].map(n=>'1'.repeat(n)).join('-'),kind:'status',reason:'stage'};
  const msg=(n:number,x=0,name='Player')=>'[Minecraft] 追踪 '+name+' ↑ '+n+' 格 · 同一高度 · '+x+', 20, -20 状态条进度为 100%。';
  const clip=new TrackingBarCadence();
  let now=0;
  const check=(n:number, x=0, name='Player',b:unknown=bar,p='a')=>clip.archiveOnly(p,b,msg(n,x,name),now+=1000);
  assert.equal(check(52),false);
  for(const n of [48,44,40,36,32,28])assert.equal(check(n),true);
  assert.equal(check(24),false);
  assert.equal(check(25),true);
  assert.equal(check(16),true);
  assert.equal(check(6),false);
  for(const n of [7,6,2,2,8])assert.equal(check(n),true);
  assert.equal(check(12),false);
  assert.equal(check(14),true);
  assert.equal(check(124),false);
  assert.equal(check(123,2),true);
  assert.equal(check(123,9),false);
  assert.equal(check(123,9,'Second'),false);
  assert.equal(check(123,9,'Second',bar,'b'),false);
  for(let n=0;n<29;n++)assert.equal(check(123,9,'Second',bar,'b'),true);
  assert.equal(check(123,9,'Second',bar,'b'),false);
  assert.equal(check(123,9,'Second',{...bar,reason:'appeared'},'b'),false);
  assert.equal(check(123,9,'Second',{...bar,kind:'boss'},'b'),false);
  assert.equal(check(123,9,'Second',{...bar,deadline:3},'b'),false);
  assert.equal(check(122,9,'Second',bar,'b'),false);
  assert.equal(clip.archiveOnly('b',bar,msg(121,9,'Second')+' 危险',now+=500),false);
  assert.equal(check(121,9,'Second',bar,'b'),false);
  assert.equal(clip.archiveOnly('b',bar,msg(121,9,'Second'),now-500),false);
  clip.reset();
  assert.equal(check(121,9,'Second',bar,'b'),false);
});

test('preserves every merchant quotation before clipping, never derives an entity id or a sale from a quote',()=>{
  const item={id:'minecraft:bread',name:'面包',details:'',count:6,enchantments:{}};
  const id=(n:number)=>[8,4,4,4,12].map(k=>String(n).repeat(k)).join('-');
  const offers=[1,2,3,4].map(n=>({
    merchantId:(n===1?'s-':'v-')+id(n).slice(0,8),uuid:id(n),entityUuid:id(n===1?5:n),
    name:'摊位'+n,profession:'农民',source:n===1?'shopkeepers':'vanilla',recipe:n,direction:'player_buys',
    costs:[{...item,id:'minecraft:emerald',name:'绿宝石',count:n}],result:item,outOfStock:n===2,
    ...(n===1?{}:{remainingUses:n===2?0:7}),observedAt:123,priceScope:n===1?'viewer_quote':'current_recipe_reference',
    location:{world:n===4?'world_2':'world',x:10*n,y:64,z:30},
  }));
  const page={schema:1,type:'offers',mode:'buy',query:'bread',scope:'loaded_merchants_only',page:1,pages:2,
    total:6,merchantCount:6,observedAt:123,truncated:false,unavailableMerchants:0,shopkeepers:'ready',
    nextStep:'trade info <商人ID> 查看，trade locate <商人ID> 定位，步行到场右键交易。',offers};
  const raw=(patch={})=>'[MC 系统] MC_TRADE '+JSON.stringify({...page,...patch});
  const view=projectedSystemPacket(raw());
  const prefix=raw().slice(0,1000)+'…';
  assert.ok(view.systemProjection && raw().length>2000);
  const display=render([event(1,prefix,{...view,systemState:true},SYSTEM)]).get(1)!;
  assert.ok(display.length<900 && !display.includes(id(1)));
  for(const o of offers) assert.ok(display.includes(o.merchantId));
  assert.match(display,/个人报价.*绿宝石.*×1→.*bread.*×6/);
  assert.match(display,/配方参考余0.*缺货/);
  assert.match(display,/world_2 \[40,64,30\]/);
  assert.match(display,/非成交.*页1\/2/);
  assert.match(display,/整数 entityId/);
  for(const change of [{error:'busy'},{truncated:true},{requestId:'a'},{mode:'sell'},{type:'execution'},
    {offers:[{...offers[0],entityUuid:'x'}]},{offers:[{...offers[0],condition:'unknown'}]},
    {offers:[{...offers[0],result:{...item,details:'unique'}}]}])assert.deepEqual(projectedSystemPacket(raw(change)),{});
  assert.ok(!render([event(1,prefix,{...view,systemState:true,serverPack:'none'},SYSTEM)]).get(1)?.includes('买入报价'));
});

test('only folds identical verified task status with both channels kept distinct',()=>{
  const status={type:'MC_MARKET_STATUS',schemaVersion:1,phase:'perform_action',summary:'本阶段已记录 0/1，还差 1',
    nextAction:'同行条件。'.repeat(60),task:'trial',progress:0,target:1,remaining:1,command:'/mycli arena status',nextCommand:'/mycli arena status'};
  const e=(n:number,patch={},channel='插件')=>event(n,'[MC '+channel+'] '+JSON.stringify({...status,...patch}),{systemState:true},SYSTEM);
  const out=render([e(1),e(2),e(3,{},'系统'),e(4,{error:true}),e(5,{nextAction:'条件变化'})]);
  assert.equal(out.get(1),null);
  for(const n of [2,3]) assert.ok(out.get(n)?.includes(status.nextAction));
  assert.match(out.get(4)!,/MC_MARKET_STATUS/);
  assert.match(out.get(5)!,/条件变化/);
});

test('keeps the whole original trial reading in the ledger and shows a scoped fresh / stale view, never a sliced proof',()=>{
  const header='[当前试炼；历史成绩不能当作本次通关]\n';
  const sample={source:'MC_TRIAL_STATE',run:'sample',revision:42,fresh:true,status:'observed',participant:true,active:true,
    floor:4,remainingMobs:1,canStart:false,worldKey:'area:a',observedAtMs:1234,requiresStatusRead:false,
    floorCleared:false,party:{presentCount:2,presentPlayers:1,presentCompanions:1},
    guidance:{source:'server',automaticExecution:false,reason:'check',nextAction:'read actual status',nextCommand:'/mycli arena status'},
    meaning:'历史非凭证。'.repeat(20),query:'trial.status'};
  const raw=(patch={})=>header+JSON.stringify({...sample,...patch});
  const keep=(s:string)=>trialArchiveField(s.slice(0,349)+'…',s);
  const h=new DisplayedScene();
  const source=keep(raw());
  assert.equal(source,raw());
  const snapshot=scoped(1,{currentTrial:source}), before=JSON.stringify(snapshot);
  const label=shown(h,snapshot);
  assert.equal(JSON.stringify(snapshot),before);
  assert.match(label,/试炼采样.*场次sample 版42.*参赛.*4层 余怪1 本层未验通过.*可开场否.*玩家1 伙伴1.*非协作验收.*建议未执行.*trial.status/u);
  assert.ok(label.length<350);
  const stale=raw({status:'stale',fresh:false,canStart:undefined,requiresStatusRead:true,floorCleared:null,guidance:null,party:undefined});
  assert.equal(keep(stale),stale);
  const next=shown(h,scoped(2,{currentTrial:stale}));
  assert.match(next,/旧采样.*过期.*重查 trial.status/);
  assert.doesNotMatch(next,/arena status|可开场否|本层已清/);
  for (const patch of [{error:true},{terminal:{outcome:'failed'}},{floorCleared:true},{fresh:false},{guidance:{automaticExecution:true}}]) {
    const s=raw(patch);
    assert.equal(keep(s),s.slice(0,349)+'…');
  }
  assert.equal(trialArchiveField('earlier scope',raw()),'earlier scope');
});

test('native mode result matches the original submission but carries no goal or arrival credit',()=>{
  const mode={operationId:'a1',companionId:'buddy',action:'follow',duplicate:false,status:'sent'};
  const first=admissionTrace('mc_companions',{}, {text:'sent',data:{companionOperation:mode}},'run');
  assert.ok('submitted' in first && first.submitted);
  const ok={...mode,kind:'mode-result',status:'applied',effectsApplied:true,goalCompleted:false};
  assert.deepEqual(companionModeOutcome(ok,'run'),{
    taskId:first.taskId,skill:'companion.follow',terminalStatus:'done',reason:'mode_applied',goalMilestoneAdvanced:false});
  assert.equal(dialogueOutcome(ok,'run'),undefined);
  assert.notEqual(companionModeOutcome(ok,'next')?.taskId,first.taskId);
  for (const bad of [{kind:'dialogue-result'},{effectsApplied:false},{goalCompleted:true},{status:'pending'},{action:'recall'}])
    assert.equal(companionModeOutcome({...ok,...bad},'run'),undefined);
  assert.equal(companionModeOutcome({...ok,status:'rejected',effectsApplied:false},'run')?.terminalStatus,'failed');
});

test('busy voice can query status and only pauses new sends on an SDK with fresh voice evidence',()=>{
  const f={readiness:{at:100,gates:[{tool:'voice',busy:true}]}};
  assert.equal(voiceRestriction(f,1600),undefined);
  assert.equal(noteRestriction(f,101),undefined);
  if ('unavailableVoiceChoices' in sdk) assert.deepEqual(voiceRestriction(f,101),{property:'action',values:['speak','upload']});
});

test('fresh trial samples retain run, layer, holder and previous outcome, falling back on unsafe or unknown fields',()=>{
  const id='01234567-89ab-cdef-0123-456789abcdef';
  const v='[MC 系统] MC_DUNGEON status participant=true selfState=participating globalActive=true globalState=fighting startAvailability=in_progress canStart=false activityType=trial_tower activityLabel=试炼塔 globalDifficulty=normal challengeTier=1 selectedDifficulty=normal difficultyMode=manual recommendedDifficulty=normal adventurerRank=3 globalFloor=1 maxFloor=15 selfFloor=1 remainingMobs=6 trackedMobs=6 missingMobs=0 outsideMobs=0 downed=false anomaly=none searchAdvice=search_remaining_mobs lastOutcome=failed lastFloor=3 lastReason=party_defeated lastRunParticipant=true recipient=sample run='+id+' revision=1';
  const e=(n:number,t:string)=>event(n,t,{systemState:true},SYSTEM);
  const changes=[v+' unknown=1',v+' globalFloor=3',v.replace('missingMobs=0','missingMobs=1'),v.replace('downed=false','downed=true'),v.replace('selfFloor=1','selfFloor=2'),v.replace(id,'?')];
  const packet=[e(1,v),e(2,v.replace('revision=1','revision=2')),e(3,v),...changes.map((t,i)=>e(i+4,t))];
  const archive=structuredClone(packet);
  const out=render(packet);
  for(const i of [1,2,3]){
    const text=out.get(i)!;
    assert.ok(text.includes('sample 本人参战 run='+id+' revision='+(i===2?2:1)));
    assert.match(text,/全服fighting.*同层1\/15.*余怪6.*上次 failed 层3.*party_defeated/u);
  }
  changes.forEach((_,i)=>assert.match(out.get(i+4)!,/MC_DUNGEON status/));
  assert.deepEqual(packet,archive);
});
test('projects an ordinary active rescue reading only, preserving the human instruction and all emergency packets',()=>{
  const v={schema:1,downed:false,radius:4,seconds:10,instruction:'可见且在范围内才救援。',active:true,team:'trial:example',rescueActive:true,participants:2,
    rescueEnabled:true,lifeState:'alive',keepInventory:true,companionRevivesRemaining:1,companionRescueWindowSeconds:25,companionPresent:true,
    companionVulnerable:false,companionDefeated:false,companionHealth:25,companionCombatWitnessed:true,downedTeammates:[],rescueNeeded:false};
  const e=(n:number,patch={})=>event(n,'[MC 系统] MC_TRIAL_RESCUE_STATE '+JSON.stringify({...v,...patch}),{systemState:true},SYSTEM);
  const out=render([e(1),e(2,{rescueNeeded:true}),e(3,{companionVulnerable:true}),e(4,{downedTeammates:['test']}),e(5,{newField:'opaque'}),e(6,{companionHealth:0})]);
  assert.match(out.get(1)!,/trial:example.*参战2人.*生命25.*复起余1次.*25秒.*可见且在范围内/u);
  for(let i=2;i<=6;i++)assert.match(out.get(i)!,/MC_TRIAL_RESCUE_STATE/u);
  const companions=render([e(7,{downedCompanions:[]}),e(8,{downedCompanions:[{uuid:'opaque'}]})]);
  assert.match(companions.get(7)!,/无人倒地/u);
  assert.match(companions.get(8)!,/MC_TRIAL_RESCUE_STATE/u);
});
test('a repeated market instruction requires an exact delivered copy in the same world and expires from the original',()=>{
  const h=new DisplayedScene(), advice='先在原地核对同行人再前往目标。'.repeat(6);
  const entry=(n:number,age:number,nextAction=advice,bodyRun='body-a')=>({
    ...event(n,'[MC 插件] '+JSON.stringify({type:'MC_MARKET_STATUS',schemaVersion:1,phase:'travel',summary:'本阶段已记录 2/3，还差 1',
      nextAction,task:'sample',progress:2,target:3,remaining:1,command:'/mycli guild status',nextCommand:'/mycli guild status'}),
      {systemState:true,contextScope:'scope',bodyRun},SYSTEM),ts:new Date(5000+age).toISOString()
  });
  const take=(e:ProjectableEvent)=>render([e],h).get(e.cursor)!;
  assert.ok(take(entry(1,0)).includes(advice));
  assert.match(take(entry(2,111000)),/sample travel 2\/3，余1。建议同前 \/mycli guild status/u);
  assert.ok(take(entry(3,120000)).includes(advice));
  assert.ok(take(entry(4,125000,advice+'注意')).includes(advice+'注意'));
  assert.ok(take(entry(5,126000,advice+'注意','body-b')).includes(advice+'注意'));
  h.reset();
  assert.ok(take(entry(6,126100,advice+'注意','body-b')).includes(advice+'注意'));
});

test('layout polling forwards the SDK same-layout marker to the request menu while the consumer retains full data',()=>{
  const f={code:'same_layout',outcomeKind:'ok_reused',redundantPoll:true};
  for (const mode of ['scene_graph','camp']){
    const v={protocol:mode==='camp'?'agent-mc-camp-layout/v1':'agent-mc-scene-graph/v1',origin:[10,64,20],facilities:{count:1}};
    const copy=structuredClone(v);
    const g=new ObservationDisclosure();
    const record=(n:number,data:unknown,opts={})=>g.record(g.epoch,'a',{mode,...opts},data,n);
    assert.equal(record(0,disclosureSample(v)),false);
    assert.equal(record(500,disclosureSample(v,f)),false);
    assert.equal(record(800,disclosureSample(v,f)),true);
    assert.equal(g.available(900),false);
    assert.equal(record(1000,disclosureSample(v)),false);
    assert.equal(g.available(1001),true);
    assert.equal(record(1100,disclosureSample(v,f)),false);
    assert.equal(record(1200,disclosureSample(v,f),{detail:'full'}),false);
    assert.equal(record(1300,disclosureSample(v,f)),false);
    assert.equal(record(1400,disclosureSample({...v,origin:[10,64,21]},f)),false);
    assert.equal(disclosureSample(v,f,true),v);
    assert.equal(disclosureSample(v,{...f,code:'other'}),v);
    assert.equal(disclosureSample(v,{...f,redundantPoll:false}),v);
    const other={...v,protocol:'unknown'};
    assert.equal(disclosureSample(other,f),other);
    assert.deepEqual(v,copy);
  }
});

test('an unlocated body never leaks a stale queue or looks idle during respawn',()=>{
  const live={liveQueue:{observedAt:Date.now(),running:null,hold:null,waiting:[{id:34,skill:'goto'}]}};
  for (const status of [undefined,{facts:live},{connection:{ready:false},facts:live}]) {
    const text=requestBodyState(status,true,{stepCount:9});
    assert.match(text,/^\[STATE\] busy_task=\?\n连接或位置待同步/u);
    assert.doesNotMatch(text,/none|goto|#34|计数9|暂停观察|暂收起/u);
    assert.ok(text.length<=80);
  }
  const connection={ready:true};
  assert.match(requestBodyState({connection}),/队列待同步/u);
  assert.match(requestBodyState({connection,facts:{liveQueue:{...live.liveQueue,observedAt:Date.now()-20000}}}),/队列待同步/u);
  if(requestStateText(live))assert.equal(requestBodyState({connection,facts:live}),requestStateText(live));
});

test('limits wakeups to exact non-critical skill captions per body without sliding the window',()=>{
  const cadence=new SkillTitleCadence(),msg='[Minecraft] 屏幕大字:柔和的光，抚平伤痛';
  assert.equal(cadence.piggyback('body-a',msg,10),false);
  assert.equal(cadence.piggyback('body-a',msg,60_009),true);
  assert.equal(cadence.piggyback('body-a',msg,60_010),false);
  assert.equal(cadence.piggyback('body-a',msg+'，生命过低',60_011),false);
  assert.equal(cadence.piggyback('body-b',msg,60_011),false);
  assert.equal(cadence.piggyback('body-b',msg,600),false);
  assert.equal(cadence.piggyback('body-b',msg,601),true);
  cadence.reset();
  assert.equal(cadence.piggyback('body-b',msg,602),false);
});

test('keeps party success separate from credit, and retains complete confirmation and unexpected packets',()=>{
  const m={name:'Sample',uuid:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',status:'entered',reason:'',detail:'',
    canEnterOnConfirmation:true,nextCommand:'/mycli arena status',missingEquipment:[]};
  const entry={schemaVersion:1,phase:'result',groupRule:'party_on_platform',runStarted:true,onboardingPractice:false,
    targetFloor:3,world:'test_area',bounds:{min:[-1,1,1],maxBlock:[9,10,12]},members:[m],
    eligibleCount:1,fullyReadyCount:1,admissibleOnConfirmationCount:1,enteredCount:1};
  const e=(i:number,p={})=>event(i,'[MC 系统] MC_TRIAL_ASSEMBLY '+JSON.stringify({...entry,...p}),{systemState:true},SYSTEM);
  const v=render([e(1),e(2,{phase:'confirmation_required'}),e(3,{newField:'stop'}),e(4,{enteredCount:2}),
    e(5,{members:[{...m,missingEquipment:['boots']}]}),e(6,{members:[{...m,detail:'warning'}]})]);
  assert.match(v.get(1)!,/已开场，目标3层，非通关.*test_area.*Sample@aaaaaaaa.*arena status/u);
  for(let i=2;i<=6;i++)assert.match(v.get(i)!,/MC_TRIAL_ASSEMBLY/u);
});

test('does not alternate full stash and commission instructions or suppress changed inventory or unknown guidance',()=>{
  const h=new DisplayedScene();
  const hint='[MC 系统] 【背包快满】随身背包只剩 3 格。个人箱 111/200 格，余 89 格。箱内 900 件（武器及法器 10、防具 4、消耗品 60、其他 826）。 用 /mycli inventory store --dry-run 查看可存物资。多个快捷栏放着同类普通材料时，/mycli help inventory store 可查按材料指定随身保留数量的用法。 清杂物 /mycli inventory clean，捐余物 /mycli inventory donate；均可加 --dry-run。';
  const task='[MC 插件] '+JSON.stringify({type:'MC_MARKET_STATUS',schemaVersion:1,phase:'travel',summary:'本阶段已记录 2/3，还差 1',
    nextAction:'核对委托后再准备。'.repeat(9),task:'sample',progress:2,target:3,remaining:1,command:'/mycli guild status',nextCommand:'/mycli guild status'});
  const entry=(n:number,text:string,world='area:a')=>({...event(n,text,{systemState:true,contextScope:'scope',world},SYSTEM),ts:new Date(n*1000).toISOString()});
  const read=(e:ProjectableEvent)=>render([e],h).get(e.cursor)!;
  assert.match(read(entry(1,hint)),/箱111\/200格余89 共900件.*预览.*--dry-run/u);
  assert.match(read(entry(2,task)),/核对委托/u);
  assert.match(read(entry(3,hint)),/明细及预览建议同前/u);
  assert.match(read(entry(4,task)),/建议同前/u);
  assert.match(read(entry(5,hint.replace('剩 3','剩 1'))),/包余1格.*--dry-run/u);
  assert.match(read(entry(6,hint)),/--dry-run/u);
  assert.match(read(entry(7,hint.replace('900 件','990 件'))),/【背包快满】/u);
  assert.match(read(entry(8,hint+' 另见')),/另见/u);
  assert.match(read(entry(9,hint,'area:b')),/--dry-run/u);
  assert.match(read(entry(129,hint,'area:b')),/--dry-run/u);
});

test('does not turn previous guild terms into the current stage or drop changed evidence',()=>{
  const h=new DisplayedScene(), stamp='2026-01-02T10:00:00.000+08:00';
  const boilerplate='（从第1层开始，清层自动下楼；非遗迹dungeon）';
  const delivery=(n:number,stage:string,hist='结伴练习')=>{
    const first=scene(n,{guildState:stamp+' 最新服务端状态原文（阶段以此为准）：'+stage+'\n'+stamp+
      ' 历史接单及验收要求原文（不代表当前阶段；阶段变化后以最新状态为准）：已接公会委托：'+hist+boilerplate.repeat(2)});
    const entry={...first,ts:new Date(n*1000).toISOString(),meta:{...first.meta,contextScope:'scope'}};
    return render([entry],h).get(n)!;
  };
  const first=delivery(1,'0/2');
  assert.equal(first.split(boilerplate).length,2);
  assert.match(first,/历史接单·非现阶段/u);
  assert.match(delivery(2,'改为护送'),/改为护送\n历史接单条件同前/u);
  assert.match(delivery(3,'受阻','改为收集'),/受阻\n.*改为收集/u);
  assert.match(delivery(163,'失败','改为收集'),/失败\n.*改为收集/u);
});

test('keeps actual world, both endpoints, participation and cooldown in public arena readouts',()=>{
  const entry='[MC 系统] MC_DUNGEON entrance dimension=minecraft:test_area x=-7 y=21 z=9 chestX=-8 chestY=21 chestZ=8 scope=public participant=';
  const wait='[MC 系统] 本人试炼：未参赛；全服试炼：目前冷却中，结束后可主动开场。只有参赛者获得本轮奖励。本人下一步：试炼开场冷却还剩25秒，先做其他冒险。建议命令：/mycli dungeon list。';
  const e=(i:number,s:string,serverPack='qiandengji')=>event(i,s,{systemState:true,serverPack},SYSTEM);
  const v=render([e(1,entry+'false'),e(2,entry+'true'),e(3,entry+'true changed=true'),e(4,wait),e(5,wait+'额外条件'),e(6,entry+'false','other')]);
  assert.match(v.get(1)!,/minecraft:test_area \(-7,21,9\) 箱\(-8,21,8\) 本人未参赛/u);
  assert.match(v.get(2)!,/本人参赛/u);
  assert.match(v.get(3)!,/MC_DUNGEON.*changed/u);
  assert.match(v.get(4)!,/冷却余25秒.*dungeon list/u);
  assert.match(v.get(5)!,/额外条件/u);
  assert.equal(v.has(6),false); // No override at all for another server pack.
});

test('only a proved original recall refusal closes the accepted operation',()=>{
  const c={operationId:'r-1',companionId:'companion-A',action:'recall',status:'queued',duplicate:false};
  const link=admissionTrace('mc_companions',{}, {text:'ok',data:{companionOperation:c}},'session');
  assert.ok('submitted' in link && link.submitted);
  const refused={...c,kind:'recall-rejection',status:'rejected',goalCompleted:false,error:'control_changed',sampledAt:'2026-12-16T08:00:00Z'};
  assert.deepEqual(companionRecallRefusal(refused,'session'),{taskId:link.taskId,skill:'companion.recall',terminalStatus:'failed',
    reason:'control_changed',goalMilestoneAdvanced:false});
  for(const bad of [{action:'receipt'},{action:'stay'},{goalCompleted:true},{kind:'dialogue-result'},{error:'receipt_missing'},
    {status:'queued'},{operationId:''},{companionId:''},{sampledAt:'?'}])assert.equal(companionRecallRefusal({...refused,...bad},'session'),undefined);
  assert.notEqual(companionRecallRefusal(refused,'other')?.taskId,link.taskId);
  assert.notEqual(companionRecallRefusal({...refused,companionId:'other'},'session')?.taskId,link.taskId);
});

test('an initial unbound profession does not stand in for the first actual world reading',()=>{
  const time='2026-01-01T02:00:00.000Z';
  const body='[原生 RPG 最近观测] mcagent:state.profession '+time+'；职业 测试；RPG战斗等级 3\n'+
    '[职业技能现读] mcagent:state.profession '+time+'；职业可用：sample\n'+
    '[职业成长] 天赋点与天赋树尚未读取。';
  const first=event(1,body,{realm:'realm',world:undefined,contextScope:null});
  const bound=event(2,body,{realm:'realm',contextScope:'ctx'});
  const raw=JSON.stringify([first,bound]);
  const changes=render([first,bound],new DisplayedScene());
  assert.match(changes.get(1)!,/世界未确认/);
  assert.doesNotMatch(changes.get(1)!,/职业 测试/);
  assert.match(changes.get(2)!,/职业 测试/);
  assert.equal(JSON.stringify([first,bound]),raw);
  const mixed={...first,text:first.text+'\n[额外消息] untouched'};
  assert.match(render([mixed]).get(1)??mixed.text,/untouched/);
});

function previews(cursor:number,variant=0,offset=0,kind='daily',count=4) {
  return Array.from({length:count},(_,i)=>{
    const daily=kind==='daily',life=kind==='life';
    const id=(daily?'db_20260101_':'')+kind+'_'+i;
    const reward=life?'公会声望+3 [another_contract_active]':'声望+8 / 绿宝石×3 '+(daily?'[可接]':'[规划|可接]');
    const body='[MC 系统] '+id+' 名称'+i+' · 采集 '+(i===0?variant+1:1)+' 份材料 · '+reward;
    return {...event(cursor+i,body,{realm:'realm',contextScope:'ctx',systemState:true},SYSTEM),
      ts:new Date(1750000000000+offset+i).toISOString()};
  });
}
test('independent board previews require complete ordered rows and refresh changed conditions, expiry and scope',()=>{
  const h=new DisplayedScene();
  const display=(rows:ProjectableEvent[])=>{
    const before=JSON.stringify(rows);
    const changes=render(rows,h);
    assert.equal(JSON.stringify(rows),before);
    return rows.map(e=>changes.has(e.cursor)?changes.get(e.cursor):e.text).join('\n');
  };
  const original=display(previews(1));
  assert.match(original,/采集 1 份材料/);
  assert.match(original,/绿宝石×3 \[可接\]/);
  assert.match(display(previews(10,0,20,'life')),/another_contract_active/);
  assert.match(display(previews(20,0,30,'permanent')),/\[规划\|可接\]/);
  assert.match(display(previews(30,0,40)),/奖励预览未变 ×4/);
  assert.match(display(previews(40,0,50,'life')),/奖励预览未变 ×4/);
  assert.match(display(previews(50,1,60)),/采集 2 份材料/);
  assert.match(display(previews(60,0,70)),/采集 1 份材料/);
  assert.match(display(previews(70,0,300_080)),/采集 1 份材料/);
  assert.match(display(previews(80,0,300_090).map(e=>({...e,meta:{...e.meta,world:'other'}}))),/采集 1 份材料/);
  assert.match(display(previews(90,0,300_100)),/采集 1 份材料/);
  h.reset();
  assert.match(display(previews(100,0,300_110)),/采集 1 份材料/);
});
test('partial, interrupted, untrusted and unscoped boards stay readable at their own cursors',()=>{
  const h=new DisplayedScene();
  render(previews(1),h);
  const partial=previews(10,0,20,'daily',3);
  const split=previews(20,0,30);
  split[1]!.text+=' 领奖失败';
  const unknown=previews(30,0,40).map(e=>({...e,meta:{...e.meta,contextScope:null}}));
  const untrusted=previews(40,0,50).map(e=>({...e,meta:{...e.meta,systemState:false}}));
  const repeatedId=previews(50,0,60);
  repeatedId[3]!.text=repeatedId[2]!.text;
  const other=previews(60,0,70).map(e=>({...e,meta:{...e.meta,serverPack:'vanilla'}}));
  for (const events of [partial,split,unknown,untrusted,repeatedId,other]) {
    const changes=render(events,h);
    for(const e of events) {
      const text=changes.has(e.cursor)?changes.get(e.cursor):e.text;
      assert.match(text??'',/采集 1 份材料/);
      if (e.cursor===21) assert.match(text!,/领奖失败/);
      if (e.cursor>=40 && e.cursor<=43) assert.equal(text,e.text);
    }
  }
});

test('occupied slot outranks generic accept banners only for this live body and world',()=>{
  const now=1750000000000;
  const banner='[MC 系统] /mycli guild engineering <ID> 看步骤与坐标；guild accept <ID> 接单；guild verify 验收；guild claim 交付。';
  const rows=[...previews(1),event(5,banner,{systemState:true,contextScope:'ctx'},SYSTEM)];
  const occupied={tool:'command:accept',occupied:true,until:now+5_000};
  const live={source:'world',bodyRun:'body-a',world:'area:a',contextScope:'ctx',readiness:{at:now,gates:[occupied]},now};
  const before=JSON.stringify(rows);
  const text=(state:Parameters<typeof render>[2],events=rows,history=new DisplayedScene())=>{
    const changes=render(events,history,state);
    return events.map(e=>changes.has(e.cursor)?changes.get(e.cursor):e.text).join('\n');
  };
  const h=new DisplayedScene();
  const msg=text(live,rows,h);
  assert.match(msg,/已有在办/);
  assert.match(msg,/db_20260101_daily_3 名称3/);
  assert.match(msg,/guild verify/);
  assert.doesNotMatch(msg,/guild accept|可接|绿宝石/);
  assert.equal(JSON.stringify(rows),before);
  assert.match(text(undefined,previews(10),h),/绿宝石/);
  for(const patch of [{source:'other'},{world:'area:b'},{contextScope:'else'},{bodyRun:'else'},
    {now:now-1},{now:now+1500},{readiness:{at:now,gates:[{...occupied,until:now}]}},
    {readiness:{at:now,gates:[{...occupied,occupied:false}]}},
    {readiness:{at:now,gates:[{...occupied,tool:'command:abandon'}]}}]) {
    const raw=text({...live,...patch});
    assert.match(raw,/guild accept/);
    assert.match(raw,/绿宝石/);
    assert.doesNotMatch(raw,/投递时/);
  }
  assert.match(text(live,[...rows,event(6,'transition',{worldTransition:true})]),/guild accept/);
  const changed=previews(24);
  changed[0]!.text=changed[0]!.text.replace('[可接]','[今日已完成]');
  assert.match(text(live,changed),/\[今日已完成\]/);
  changed[1]!.text=changed[1]!.text.replace('[可接]','[已领取]');
  assert.match(text(live,changed),/\[已领取\]/);
});

test('command sync on login preserves an unbound warning, not a second current profession',()=>{
  const boot='[原生 RPG 最近观测] MC_RPG status 2026-01-01T00:00:01.000Z；职业 测试；RPG战斗等级 3，经验 1；距下级 9；魔力 1/3；服务端余额 10。RPG等级与原版经验等级分别记录；技能资格查 mc_query {"query":"skills.status"}，完整状态查 mc_query {"query":"status"}。\n'+
    '[职业成长] 天赋点与天赋树尚未读取。学习点与天赋点独立；学习候选为空不表示天赋或职业进阶已完成。mc_query skills.tree 读天赋；profession.info 加本人职业ID读成长/进阶条件；单项 skills.info。被动无需施法，按目标选择后才用服务端明确的 learn/进阶入口，回查实际点数和能力。\n'+
    '服务端建议数据（沿用本次状态观察时间，未执行）：'+JSON.stringify({step:'survival',reason:'low_health',nextAction:'检查实况',queryOnly:true,requiresWorldAction:null,missing:null});
  const first=event(1,boot,{realm:'server',world:undefined,contextScope:null});
  const bound=event(2,stamp('02'),{realm:'server',contextScope:'scope'});
  const before=JSON.stringify([first,bound]);
  const labels=render([first,bound],new DisplayedScene());
  assert.match(labels.get(1)!,/世界未确认/);
  assert.match(labels.get(1)!,/low_health/);
  assert.doesNotMatch(labels.get(1)!,/职业 测试/);
  assert.match(labels.get(2)!,/职业 样例/);
  assert.equal(JSON.stringify([first,bound]),before);
  const current=event(1,boot,{realm:'server',contextScope:'scope'});
  assert.match(render([current]).get(1)??current.text,/职业 测试/);
  const other=event(1,boot,{realm:'server',world:undefined,contextScope:null,serverPack:'none'});
  assert.match(render([other]).get(1)??other.text,/职业 测试/);
  // A profession packet can land before the login poll resolves. Nothing
  // from the unbound observation may become the next world's baseline.
  const overlap=boot.replace('；魔力','；学习点 4；当前准备技能 sample；魔力')
    .replace('\n[职业成长]', '\n[职业技能现读] mcagent:state.profession 2026-01-01T00:00:00.983Z；职业可用：sample、other；通用/可学习清单尚未读取。mc_skills 读完整列表；mc_query {"query":"skills.info","arguments":["技能ID"]} 查目标/效果/消耗。已学不等于已编排，mc_combat_tactic 可按当前条件组合；发送不等于生效。\n[职业成长]');
  const mixed=event(3,overlap,{realm:'server',world:undefined,contextScope:null});
  const snap=scene(4,{nativeRpg:stamp('03'),goals:'keep-goal'});
  for(const items of [[mixed,snap],[snap,mixed]]){
    const frozen=JSON.stringify(items);
    const rendered=render(items,new DisplayedScene());
    const body=items.map(v=>rendered.has(v.cursor)?rendered.get(v.cursor):v.text).join('\n');
    assert.equal(body.match(/\[RPG /gu)?.length,1);
    assert.match(body,/keep-goal/);
    assert.match(body,/世界未确认/);
    assert.match(body,/low_health/);
    assert.doesNotMatch(body,/职业 测试|学习点 4|sample、other/);
    assert.equal(JSON.stringify(items),frozen);
  }
  const onServer=event(5,overlap,{realm:'server',contextScope:'bound'});
  assert.match(render([onServer]).get(5)??onServer.text,/职业 测试/);
  const extra=event(6,overlap+'\n[新字段] keep-alarm',{realm:'server',world:undefined,contextScope:null});
  assert.match(render([extra]).get(6)??extra.text,/keep-alarm/);
});

test('rows of a personal stash keep their global slot, inventory boundary and sample time across delivery',()=>{
  const slot=(cursor:number,n:number,patch={},tail='name=- enchants=-')=>({
    ...event(cursor,'[MC 系统] MC_STASH slot='+n+' id=minecraft:birch_log count=4 '+tail,
      {systemState:true,nativeType:'mymc.chat',realm:'sample',contextScope:'key',...patch},SYSTEM),
    ts:'2026-03-01T01:01:01.103+08:00'
  });
  const page=[slot(1,55),slot(2,57),slot(3,58),slot(4,59,{},'name=林木 enchants=sample:1,other:2'),slot(5,60)];
  const text=(arr:typeof page,h=new DisplayedScene())=>{
    const view=render(arr,h);
    return arr.map(t=>view.has(t.cursor)?view.get(t.cursor):t.text).join('\n');
  };
  const original=JSON.stringify(page);
  const h=new DisplayedScene();
  const group=text(page,h);
  assert.equal(group.match(/个人箱采样/g)?.length,1);
  assert.match(group,/2026-03-01T01:01:01\+08:00/);
  assert.match(group,/第2页/);
  assert.match(group,/非随身/);
  assert.match(group,/55 birch_log×4/);
  assert.match(group,/59 birch_log×4 name=林木 enchants=sample:1,other:2/);
  assert.doesNotMatch(group,/56 birch_log|已取|领取成功/);
  assert.equal(group.match(/birch_log×4/g)?.length,5);
  assert.equal(JSON.stringify(page),original);
  assert.equal(text(page.map(t=>({...t,cursor:t.cursor+10})),h).match(/birch_log×4/g)?.length,5);
  const next=slot(6,109);
  assert.match(text([...page,next]),/第3页/);
  for(const isolated of [slot(6,61,{world:'world:b'}),slot(6,61,{contextScope:'another'}),
    slot(6,61,{bodyRun:'body-b'}),{...slot(6,61),ts:'2026-03-01T01:01:02.000+08:00'}]){
    assert.equal(text([...page,isolated]).match(/个人箱采样/g)?.length,2);
  }
  for(const raw of [
    slot(1,0),slot(1,541),slot(1,55,{},'name=- enchants=- tier=rare'),
    slot(1,55,{serverPack:'none'}),slot(1,55,{systemState:false}),
    slot(1,55,{contextScope:null,world:undefined}),slot(1,55,{nativeType:'minecraft.event'}),
    {...slot(1,55),type:'mc-task-agent.chat'}, {...slot(1,55),ts:'unknown'},
    slot(1,55,{},'name=物品 enchants=a:1\n[额外消息] 保留'),slot(1,55,{},'name=unknown enchants=-…')
  ])assert.match(text([raw]),/MC_STASH slot=/);
});

test('worker handoff carries only confirmed ticket errors, never another tool result or a fabricated trace',()=>{
  const fail=(code:string,outcomeKind:string,extra:object={})=>({
    failed:true,feedback:{outcomeKind,code,...extra},data:{executed:false,code,debug:'private'},
  });
  const missing=fail('worker_ticket_unavailable','fail_precondition',{terminalNoRetry:true});
  const wait=fail('arguments.worker_wait','fail_schema');
  const handle=fail('arguments.worker_handle','fail_schema');
  assert.deepEqual(workerReadFeedback(missing,'status'),{terminalNoRetry:true,trace:{outcomeKind:'fail_precondition',code:'worker_ticket_unavailable'}});
  assert.deepEqual(workerReadFeedback(wait,'wait'),{trace:{outcomeKind:'fail_schema',code:'arguments.worker_wait'}});
  assert.deepEqual(workerReadFeedback(handle,'cancel'),{trace:{outcomeKind:'fail_schema',code:'arguments.worker_handle'}});
  for(const wrong of [{...missing,failed:false},{...missing,data:{executed:true}},
    fail('other','fail_schema'),fail('worker_ticket_unavailable','fail_schema'),
    fail('worker_ticket_unavailable','fail_precondition'),wait]){
    assert.equal(workerReadFeedback(wrong,'status'),undefined);
  }
});

test('script validation is not a body admission and a normal return can still describe blocked work',()=>{
  const e={id:'method:9',kind:'method',phase:'accepted',terminal:false,goalCompleted:false} as const;
  const reply={text:'ok',execution:e};
  const check=admissionTrace('mc_script',{validate:true},reply,'run');
  assert.ok(!('submitted' in check) || check.submitted===undefined);
  assert.ok('taskId' in check && check.taskId===e.id);
  const submit=admissionTrace('mc_script',{validate:false},reply,'run');
  assert.ok('submitted' in submit && submit.submitted===true);
  assert.equal(executionOutcome({...e,terminal:true,phase:'validated'}),undefined);
  assert.deepEqual(executionOutcome({...e,phase:'blocked',terminal:true,evidence:{code:'missing_torch'}}),
    {taskId:e.id,terminalStatus:'blocked',reason:'missing_torch'});
  assert.deepEqual(executionOutcome({...e,phase:'completed',terminal:true,evidence:{code:'work_noop'}}),
    {taskId:e.id,terminalStatus:'done',reason:'work_noop'});
});
test('binds an in-call method completion only to its proven original invocation',()=>{
  const reply={text:'ok',execution:{id:'method:17',kind:'method',phase:'blocked',terminal:true,goalCompleted:false,
    evidence:{localId:17,methodStarted:true}}} as const;
  const routine={op:'run',id:'camp_torch_patrol'},args={routine,params:{},waitMs:1000};
  const trace=admissionTrace('mc_script',args,reply,'run');
  assert.ok('submitted' in trace&&trace.submitted===true);
  assert.ok('taskId' in trace&&trace.taskId==='method:17');
  for(const probe of [
    admissionTrace('mc_script',{runId:17},reply,'run'),
    admissionTrace('mc_script',{routine:{op:'read',id:'camp_torch_patrol'}},reply,'run'),
    admissionTrace('mc_script',{...args,validate:true},reply,'run'),
    admissionTrace('mc_script',{...args,runId:17},reply,'run'),
    admissionTrace('mc_script',args,{...reply,execution:{...reply.execution,evidence:{localId:17}}},'run'),
    admissionTrace('mc_script',args,{...reply,execution:{...reply.execution,phase:'validated'}},'run'),
    admissionTrace('mc_script',args,{...reply,execution:{...reply.execution,phase:'rejected'}},'run'),
    admissionTrace('mc_do',args,reply,'run'),
    admissionTrace('mc_script',{...args,stop:true},reply,'run'),
  ]) assert.ok(!('submitted' in probe)||!probe.submitted);
  for(const setup of [{code:'return 1'},{native:{}},{procedure:{handle:'x',revision:'z'}}]) {
    const admitted=admissionTrace('mc_script',setup,{...reply,execution:{...reply.execution,phase:'completed'}},'run');
    assert.ok('submitted' in admitted&&admitted.submitted===true);
  }
});

test('a finished wait is not an earlier error or the original body terminal', () => {
  const stale = 'mc_do: earlier argument rejection';
  for (const status of ['waiting_window','interrupted','paused','limit','reported','completed','cancelled','timed_out']) {
    const outcome=workerOutcome('attempt',status,100,stale);
    assert.equal(outcome?.reason,status);
    assert.equal(outcome?.taskId,'attempt');
  }
  assert.equal(workerOutcome('attempt','waiting_window',80,stale)?.terminalStatus,'partial');
  assert.equal(workerOutcome('attempt','blocked',80,stale)?.reason,stale);
  assert.equal(workerOutcome(undefined,'waiting_window',80,stale),undefined);
});

test('worker admission remains unsettled, while only a final step rejection supports the error label',()=>{
  const refused={requestId:'r',returned:true,failed:true};
  const active={requestId:'a',returned:true,requiresBody:true,execution:{terminal:false,kind:'task',phase:'accepted'}};
  assert.deepEqual(workerBoundary('waiting_window',[refused,active],'old','a'),{pending:true,error:undefined});
  assert.deepEqual(workerBoundary('waiting_window',[refused,{...active,requiresBody:false}],'old','a'),{pending:false,error:undefined});
  assert.deepEqual(workerBoundary('waiting_window',[refused,{...active,execution:{...active.execution,kind:'observation'}}],'old','a'),{pending:false,error:undefined});
  assert.deepEqual(workerBoundary('blocked',[refused,{requestId:'b',returned:true}],'old','b'),{pending:false,error:undefined});
  assert.deepEqual(workerBoundary('blocked',[refused],'last','r'),{pending:false,error:'last'});
  assert.deepEqual(workerBoundary('blocked',[],'old','r'),{pending:false,error:undefined});
  assert.equal(workerBoundary('failed',[{...active,execution:{...active.execution,terminal:true,phase:'blocked'}}],'last','a').error,'last');
  assert.equal(workerBoundary('failed',[refused],'old','other').error,undefined);
  assert.equal(workerBoundary('failed',[refused],'old').error,undefined);
  assert.equal(workerBoundary('waiting_window',[active],'old','other').pending,false);
});

test('a state check that was already true is not proof of new worker progress', () => {
  for (const status of ['completed','reported']) {
    assert.deepEqual(workerOutcome('a',status,43,'old failure',true),{
      taskId:'a',durationMs:43,reason:'already-satisfied',skill:'mc_worker',terminalStatus:'partial',
    });
  }
  assert.equal(workerOutcome('a','completed',43)?.terminalStatus,'done');
  assert.equal(workerOutcome('a','blocked',43,'blocked',true)?.terminalStatus,'blocked');
  assert.equal(workerOutcome('a','cancelled',43,undefined,true)?.terminalStatus,'cancelled');
  assert.equal(workerOutcome(undefined,'completed',43,undefined,true),undefined);
});

test('completed inspections or already-matching builds are not physical construction credit',()=>{
  const receipt=(...effects:string[])=>executionOutcome({kind:'task',id:'body:1',phase:'completed',terminal:true,
    goalCompleted:false,evidence:{steps:effects.map(effect=>({skill:'build',outcome:'ok',observation:{kind:'build',effect}}))}});
  assert.equal(receipt('trial')?.reason,'build-preview');
  assert.equal(receipt('already_matched','trial')?.terminalStatus,'partial');
  assert.equal(receipt('already_matched')?.reason,'already-satisfied');
  assert.equal(receipt('already_matched','placed')?.terminalStatus,'done');
});

test('coalesces timed maintenance advisories on this connection while keeping the original evidence',()=>{
  const now=Date.parse('2026-08-01T00:01:04.500Z');
  const live={source:'world',bodyRun:'body-a',world:'area:a',contextScope:'ctx',now,readiness:{at:now,gates:[]}};
  const make=(cursor:number,line:string,ago:number,patch={},type=SYSTEM as string)=>({
    ...event(cursor,'[MC 系统] '+line,{systemState:true,contextScope:'ctx',nativeType:'mymc.chat',realm:'test',...patch},type),
    ts:new Date(now-ago).toISOString(),
  });
  const preview='[维护预告] 1分钟后更新重启至 1.2.3.4。请回到安全处，结束当前操作，暂勿开启新副本。';
  const cancel='[维护取消] 本次重启已取消；请等待新的维护通知。';
  const early=make(1,preview,10_000),stop=make(2,cancel,2_000);
  const show=(events:typeof early[],state:typeof live|undefined=live)=>{
    const changes=render(events,new DisplayedScene(),state);
    return events.map(t=>changes.has(t.cursor)?changes.get(t.cursor):t.text).join('\n');
  };
  const initial=JSON.stringify([early,stop]);
  const output=show([early]);
  assert.match(output,/维护预告.*1分钟后.*1\.2\.3\.4.*安全.*暂勿开启新副本/u);
  assert.match(output,/临时通知.*长期/u);
  for(const events of [[early,stop],[stop,early]]){
    const last=show(events);
    assert.match(last,/维护取消.*本次.*原目标/u);
    assert.doesNotMatch(last,/新副本|1\.2\.3\.4/u);
  }
  assert.equal(JSON.stringify([early,stop]),initial);
  assert.match(show([stop,make(3,preview,500)]),/维护预告/u);
  assert.match(show([make(4,preview,60_000)]),/预告时间已过.*未确认/u);
  assert.doesNotMatch(show([make(4,preview,60_000)]),/已取消|已经重启/u);
  assert.match(show([make(5,preview,60_000),make(6,cancel,45_000,{worldTransition:true})]),/1分钟后/u);
  for(const patch of [{bodyRun:'b'},{world:'other'},{contextScope:'alt'},{serverPack:'none'},{realm:''},{nativeType:'mc.chat'},{systemState:false}])
    assert.doesNotMatch(show([make(8,preview,100,patch)]),/临时通知/u);
  for(const row of [make(9,preview,-10),make(10,preview+'附言',20),make(11,preview,50,{},'mc-task-agent.chat'),make(12,cancel,600_000)])
    assert.doesNotMatch(show([row]),/临时通知|原目标/u);
  assert.equal(render([early],new DisplayedScene()).get(1)??early.text,early.text);
});
