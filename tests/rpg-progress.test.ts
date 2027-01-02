import { expect,it } from 'vitest';
import { mkdtempSync,rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { RpgProgress } from '../integrations/qiandengji/engine/rpg-progress.ts';
import { TrialSearchState } from '../integrations/qiandengji/engine/trial-search.ts';
import { GuildProgress } from '../integrations/qiandengji/guild-progress.ts';
const uuid='00000000-0000-4000-8000-000000000002';
const none=new TrialSearchState().facts();
const task={schemaVersion:1,kind:'task_transition',scope:'self',subjectUuid:uuid,sessionId:'s',sequence:3,
 sourceSystem:'contract',sourceId:'repair',runId:'first',state:'active',durableConfirmed:true,observedAt:1200};
const exam={schemaVersion:1,type:'status',scope:'self',subjectUuid:uuid,examId:'shelter_basic',
  state:'submitted',runId:'exam1',expiresAt:3000,gradeIndex:1,available:true,nextCommand:'/mycli guild exam status'};
function create(){const r=new RpgProgress();r.bind('minecraft:overworld');return r;}
it('puts the trusted live exam clock ahead of an old slot deadline without transferring the slot or its outcome',()=>{
 const r=create();
 const stale={slot:2,status:'blocked',text:'公会晋升考试，旧记录显示已过期',evidenceScope:'trial:prior'};
 const status={...exam,state:'active',phase:'awaiting_structure',startedAt:1000,expiresAt:73100,canSubmit:false};
 r.observe('MC_GUILD_EXAM '+JSON.stringify(status),'me',uuid,1100);
 const cue=(now:number)=>r.examContinuity(r.facts(none,now),[stale]);
 expect(cue(1100)).toContain('服务端本场截止');
 expect(cue(1100)).toContain('08:01:13（北京时间）');
 expect(cue(13100)).toBe(cue(1100));
 expect(cue(13100)).toContain('勿重复报名');
 expect(cue(13100)).toContain('#2 绑定其他场次');
 expect(r.facts(none,13100)[0].verified).toBe(false);
 expect(r.rejection(stale,'done',none,undefined,stale.evidenceScope,13100)).toContain('场次已变更');
 expect(cue(73100)).not.toMatch(/本场截止|勿重复报名/);
 expect(stale.evidenceScope).toBe('trial:prior');
 for(const change of [{missingProofs:['bed']},{available:false}]){
   r.observe('MC_GUILD_EXAM '+JSON.stringify({...exam,state:'passed',...change}),'me',uuid,1400);
   expect(r.facts(none,1400)[0].verified).toBe(false);
 }
});
it('separates building materials, postmortems and an actual promotion attempt across a reused slot',()=>{
 const r=create(),line=(v={})=>'MC_GUILD_EXAM '+JSON.stringify({...exam,...v});
 r.observe(line({state:'active',runId:'12345678-abcd'}),'me',uuid,1100);
 const supply={text:'考试小屋备料：work-exam-home-v2 蓝图木板、原木和玻璃'};
 const review={text:'公会晋升考试失败复盘：记录失败原因'};
 const goal={text:'公会晋升实操考试 runId 12345678 为 active awaiting_structure'};
 const live=r.scope(goal,none,1200);
 expect(live).toMatch(/^exam:/);
 expect(r.scope({...supply,text:'考试小屋备料：exam-home-v2 蓝图材料'},none,1200)).toBeUndefined();
 expect(r.scope(review,none,1200)).toBeUndefined();
 expect(r.rejection(supply,'done',none,undefined,'exam:old',1200)).toBeNull();
 expect(r.rejection(goal,'done',none,undefined,'trial:old',1200)).toContain('场次已变更');
 const rows=r.facts(none,1200);
 const old={...goal,slot:2,status:'blocked',evidenceScope:'trial:old'};
 const cue=r.examContinuity(rows,[old,{...supply,slot:3,evidenceScope:'exam:old'}]);
 expect(cue).toContain('#2 绑定其他场次');expect(cue).not.toContain('#3');
 expect(old.evidenceScope).toBe('trial:old');
 expect(r.examContinuity(rows,[{...old,evidenceScope:live}])).toContain('核实障碍');
 const together=r.examContinuity(rows,[old,{...old,slot:5,evidenceScope:live}]);
 expect(together).toContain('已登记 #5');expect(together).not.toContain('单列本场');
 expect(r.examContinuity(r.facts(none,3001),[old])).not.toContain('勿重复报名');
 expect(r.examContinuity([], [old])).toContain('其他任务凭据');
 expect(r.revisionConflict(old,goal)).toBe(true);
 expect(r.revisionConflict({...old,evidenceScope:live},goal)).toBe(false);
 expect(r.scope({text:'公会晋升实操考试已通过，失败复盘'},none,1200)).toBe(live);
 r.observe(line({state:'passed',runId:'abcd1234-next'}),'me',uuid,2100);
 expect(r.scope(goal,none,2200)).toBeUndefined();
 expect(r.rejection(goal,'done',none,undefined,live,2200)).toContain('未匹配当前考试');
});
it('rejects stale, expired, quoted or mismatched evidence and distinguishes submission from exam acceptance',()=>{
 const r=create(),goal={text:'通过公会考试 shelter_basic'};
 const line=(v={})=>'MC_GUILD_EXAM '+JSON.stringify({...exam,...v});
 r.observe(line({subjectUuid:'else'}),'me',uuid,1000);
 r.observe('[chat] '+line(),'me',uuid,1000);
 r.observe(line({worldKey:'minecraft:else'}),'me',uuid,1000);
 expect(r.facts(none,1000)).toEqual([]);
 r.observe(line(),'me',uuid,1100);
 const binding=r.scope(goal,none,1100);
 expect(r.rejection(goal,'done',none,undefined,binding,1200)).toContain('submitted');
 expect(r.brief(r.facts(none,3001))).toContain('旧场次续建');
 expect(r.rejection({kind:'build',target:'exam-cabin',text:'通过公会考试'},'done',none,undefined,undefined,2000)).toContain('蓝图名不是考题 ID');
 expect(r.facts(none,3001)[0]).toMatchObject({phase:'expired',next:'guild.exam.status',verified:false});
 r.observe(line({state:'passed',runId:'exam2'}),'me',uuid,2000);
 expect(r.rejection(goal,'done',none,undefined,binding,2050)).toContain('场次已变更');
 expect(r.rejection(goal,'done',none,undefined,undefined,2050)).toBeNull();
 expect(r.facts(none,200000)).toEqual([]);
});
it('keeps an outstanding cooperation certificate separate from a dungeon result and a promotion',()=>{
 const r=create(),goal={kind:'quest',text:'考下守约协作证书晋升白银 III',at:1100};
 const sample={...exam,examId:'cooperation_basic',purpose:'certificate',state:'active',startedAt:1000,
   evaluationPolicy:'two_track_v1',reason:'awaiting_contract',canSubmit:false,practiceProofs:[],
   missingPracticeProofs:['party_clear','rescue'],requirements:{id:'cooperation_basic',enabled:true,
     allProofs:false,proofs:['rescue','party_clear']}};
 r.observe('MC_GUILD_EXAM '+JSON.stringify(sample),'me',uuid,1200);
 expect(r.cooperation(1201)).toEqual({attempt:sample.runId,expiresAt:sample.expiresAt,stale:false});
 expect(r.cooperation(3000)).toBeUndefined();
 const newer=create();
 const upgraded={...sample,reason:'awaiting_team_clear',certificateState:'awaiting_team_clear',certificateIssuedThisRun:false};
 for(const companionCombatWitnessed of [false,true]){
   const at=companionCombatWitnessed?1300:1200;
   newer.observe('MC_GUILD_EXAM '+JSON.stringify({...upgraded,companionCombatWitnessed}),'me',uuid,at);
   expect(newer.cooperation(at)?.companionWitness).toBe(companionCombatWitnessed);
   const cue=newer.examContinuity(newer.facts(none,at),[]);
   expect(cue).toContain(companionCombatWitnessed?'已见伙伴参战':'伙伴仅随行不算');
   expect(cue).not.toContain('普通副本结算不能抵扣');
 }
 newer.observe('MC_GUILD_EXAM '+JSON.stringify({...upgraded,state:'ready',reason:'ready',canSubmit:true,
   certificateState:'awaiting_submission',practiceProofs:['party_clear']}),'me',uuid,1400);
 expect(newer.cooperation(1401)).toBeUndefined();
 const task='共同通关一层试炼或救起倒地队友';
 const claim='共同通关亡灵墓穴副本，服务端显示已结算';
 expect(r.examContinuity(r.facts(none,1201),[])).toContain('本场考证，晋级另核');
 expect(r.examContinuity(r.facts(none,1201),[])).toContain('任选一项');
 const tower={kind:'task',text:'二人小队通关试炼塔一层，补全守约协作考试的 party_clear 与 rescue 证明',at:1100};
 expect(r.rejection(tower,'milestone',none,'冷却结束后同场开试炼，组队通关一层',undefined,1201)).toContain('伙伴可同行');
 expect(r.rejection(tower,'done',none,undefined,undefined,1201)).toContain('同层存活');
 expect(r.rejection({kind:'task',text:'查询守约协作考试条件'},'done',none,undefined,undefined,1201)).toBeNull();
 expect(r.rejection(tower,'milestone',none,'补给到达平台',undefined,1201)).toBeNull();
 expect(r.rejection(goal,'milestone',none,task+' '+claim,undefined,1201,
   {do:task,judgment:'考试状态出现对应协作凭证',claim})).toContain('普通副本结算不能抵扣');
 expect(r.rejection(goal,'milestone',none,'备好护甲和口粮',undefined,1201)).toBeNull();
 expect(r.scope({...goal,at:999},none,1201)).toBeUndefined();
 expect(r.examContinuity(r.facts(none,3001),[])).not.toContain('本场考证');
 expect(r.rejection(goal,'milestone',none,task,undefined,3001)).toBeNull();
 r.observe('MC_GUILD_EXAM '+JSON.stringify({...sample,state:'ready',canSubmit:true,practiceProofs:['rescue']}),'me',uuid,1600);
 expect(r.examContinuity(r.facts(none,1601),[])).not.toContain('还缺协作凭证');
 expect(r.rejection(goal,'milestone',none,task,undefined,1601)).toBeNull();
});
it('ties a durable task result to subject, exact run and sequence, clearing when leaving a world',()=>{
 const r=create(),goal={kind:'contract',target:'repair',text:'交付公会委托'};
 const feed=(v={})=>r.observe('MC_TASK_STATE '+JSON.stringify({...task,...v}),'me',uuid,1500);
 feed();feed({state:'completed',sequence:2});feed({durableConfirmed:false,state:'completed',sequence:4});
 expect(r.rejection(goal,'done',none,undefined,undefined,1700)).toContain('active');
 feed({state:'completed',sequence:4});
 expect(r.rejection(goal,'done',none,undefined,undefined,1800)).toBeNull();
 expect(r.rejection({...goal,text:'领取奖励'},'done',none,undefined,undefined,1800)).toContain('未确认奖励');
 r.bind('minecraft:another');expect(r.facts(none,1800)).toEqual([]);
});
it('keeps a separate dungeon delivery out of local, completed and legacy dungeon checklists',()=>{
 const r=create(),step={do:'提交副本委托',judgment:'journal 显示 dungeon:sample 完成',state:'judged'};
 const goal={text:'前往古祭台',plan:{steps:[step]}};
 expect(r.rejection(goal,'milestone',none,'到达入口',undefined,1550)).toBeNull();
 expect(r.rejection(goal,'milestone',none,'已核对',undefined,1550,{...step,claim:'已确认'})).toContain('独立委托');
 expect(r.rejection(goal,'milestone',none,'已确认',undefined,1550,
   {do:'结算',judgment:null,claim:'地下城的委托已提交'})).toContain('独立委托');
 expect(r.rejection(goal,'done',none,undefined,undefined,1700)).toContain('独立委托');
 expect(r.rejection({...goal,target:'dungeon:sample'},'done',none,undefined,'dungeon:test',1700)).toContain('独立委托');
 expect(r.rejection({text:'核实是否提交副本委托'},'done',none,undefined,undefined,1800)).toBeNull();
 expect(r.rejection({text:'前往古祭台'},'done',none,undefined,undefined,1800)).toBeNull();
});
it('checks the actual contract and run, not a submitted action or unrelated receipt',()=>{
 const r=create(),goal={kind:'contract',target:'repair',text:'交付公会委托'};
 const feed=(state:string,sequence:number)=>r.observe('MC_TASK_STATE '+JSON.stringify({...task,state,sequence}),'me',uuid,1500);
 feed('active',3);
 const binding=r.scope(goal,none,1550);
 expect(binding).toMatch(/^contract:/);
 const test=(scope:string|undefined)=>r.rejection(goal,'milestone',none,'已核对',scope,1700,
   {do:'提交副本委托',judgment:null,claim:'完成'});
 expect(test(binding)).not.toBeNull();
 feed('completed',4);
 expect(test(undefined)).toContain('独立委托');
 expect(test('contract:another')).not.toBeNull();
 expect(test(binding)).toBeNull();
});

it('does not upgrade a single layer or failed run to cleared, nor resurrect a terminal run',()=>{
 const s=new TrialSearchState(),r=create();
 const m={recipient:'me',schemaVersion:1,activityType:'trial_tower',run:'r',active:true,participant:true,floor:6,maxFloor:15,revision:3,remainingMobs:1};
 const state='MC_TRIAL_STATE '+JSON.stringify(m);
 s.observe(state,'me',1000);
 const g={text:'试炼塔到第6层'};
 expect(r.rejection(g,'done',s.facts(1001),undefined,undefined,1001)).toBeNull();
 expect(r.rejection({text:'试炼塔到第7层'},'done',s.facts(1001),undefined,undefined,1001)).toContain('目标层');
 const result={...m,revision:4,status:'cancelled',outcome:'failed',reason:'party_defeated'};
 s.observe('MC_TRIAL_RESULT '+JSON.stringify(result),'me',1002);
 s.observe('MC_TRIAL_STATE '+JSON.stringify({...m,revision:5}),'me',1003);
 expect(s.facts(1004)).toMatchObject({active:false,terminal:{outcome:'failed'}});
 expect(r.rejection(g,'done',s.facts(1004),undefined,undefined,1004)).toContain('failed');
});
const startGoal={text:'试炼塔冷却后可开场，组队再战'};
const checkpoint={do:'等待试炼冷却结束',judgment:'trial.status 显示 canStart:true',claim:'护甲已穿齐四件'};
const readyWire=(extra:Record<string,unknown>={})=>'MC_TRIAL_STATE '+JSON.stringify({
  schemaVersion:1,recipient:'self',activityType:'trial_tower',worldKey:'minecraft:overworld',
  active:false,participant:false,floor:0,maxFloor:15,remainingMobs:0,canStart:true,
  lastOutcome:{run:'old',revision:9,outcome:'won',canStart:true},...extra
});
it('only accepts fresh native pre-start eligibility, not an armor claim or the prior trial result',()=>{
 const s=new TrialSearchState(),r=create();
 const check=(now=1002)=>r.rejection(startGoal,'milestone',s.facts(now),checkpoint.do+' '+checkpoint.claim,undefined,now,checkpoint);
 expect(check()).toContain('canStart:true');
 s.observe(readyWire({recipient:'someone-else'}),'self',1000);
 expect(check()).toContain('canStart:true');
 for(const change of [{canStart:false},{canStart:undefined},{canStart:'true'},{participant:true,active:true},{worldKey:'minecraft:elsewhere'}]){
   s.observe(readyWire(change),'self',1000);
   expect(check()).toContain('canStart:true');
 }
 s.observe(readyWire(),'self',1001);
 expect(s.facts(1002)).toMatchObject({canStart:true,run:null});
 expect(check()).toBeNull();
 expect(check(61001)).toContain('canStart:true');
 const expired=s.facts(61001);
 expect('canStart' in expired?expired.canStart:undefined).toBeUndefined();
 r.bind('minecraft:elsewhere');
 expect(check()).toContain('canStart:true');
});
it('does not rebind an older trial or treat a start permit as proof of other criteria',()=>{
 const s=new TrialSearchState(),r=create();
 s.observe(readyWire({active:true,participant:true,run:'old',revision:3,floor:1,canStart:false}),'self',1000);
 const binding=r.scope(startGoal,s.facts(1001),1001);
 expect(binding).toMatch(/^trial:/);
 s.observe(readyWire(),'self',1002);
 expect(r.rejection(startGoal,'milestone',s.facts(1003),'整备',binding,1003,checkpoint)).toContain('原绑定场次');
 expect(r.rejection(startGoal,'milestone',s.facts(1003),'整备',undefined,1003,
  {...checkpoint,judgment:'trial.status 显示 canStart=true 且一名队员在场'})).toContain('独立步骤');
 expect(r.rejection(startGoal,'milestone',s.facts(1003),'通关第2层',undefined,1003,
  {...checkpoint,claim:'通关第2层'})).toContain('有效场次');
});
it.each(['确认本场可开场','已经可以进入试炼塔','trial.status 显示 canStart=true','"canStart": true'])(
 'checks explicit trial eligibility %s even when it is only in the registered step or claim',statement=>{
 const r=create();
 for(const field of ['do','judgment','claim']){
   const step={do:'整备',judgment:null,claim:'整备完成',[field]:statement};
   expect(r.rejection(startGoal,'milestone',none,'整备',undefined,1000,step)).toContain('canStart:true');
 }
});
it.each(['检查是否可开场','确认能否入场','查询可开场条件','能进入吗？','确认 canStart 为 false','trial.status 返回 canStart:false','穿齐护甲'])(
 'does not gate a question, preparation or a negative status %s on positive entry evidence',statement=>{
 const step={do:statement,judgment:'已完成检查',claim:'当前不可开场'};
 expect(create().rejection(startGoal,'milestone',none,statement,undefined,1000,step)).toBeNull();
});
it('scopes commission observations by server, account and native world without relabeling legacy data',()=>{
 const dir=mkdtempSync(join(tmpdir(),'guild-scope-'));
 try{
 const g=new GuildProgress('srv:me',dir,true);
 g.bind('abc');g.observe('[MC 系统] 已接公会委托：巡逻。',new Date(Date.now()-121000).toISOString());
 expect(g.facts()).toContain('过期');
 g.observe('[MC 系统] 已接公会委托：调查。',new Date().toISOString());
 g.bind('def');expect(g.facts()).toBe('');
 g.bind('abc');expect(g.facts()).toContain('调查');
 const alt=new GuildProgress('srv:other',dir,true);alt.bind('abc');expect(alt.facts()).toBe('');
 }finally{rmSync(dir,{recursive:true,force:true});}
});
it('limits single-cell and supply observations to the site context and never infers a project handoff',()=>{
 const r=create();
 r.observe('MC_LAND_ACCESS '+JSON.stringify({action:'place',world:'minecraft:overworld',x:1,y:2,z:3,status:'deny',allowed:false,reason:'denied'}),'me',uuid,1100);
 r.observe('MC_GUILD_CHEST_EVENT '+JSON.stringify({schemaVersion:1,type:'guild_chest_access',action:'deposit',actorUuid:uuid,category:'a',deposited:[{material:'stone',quantity:3}]}),'me',uuid,1150);
 expect(r.coBuild(false,1300)).toBeUndefined();
 expect(r.coBuild(true,1300)?.text).toContain('禁放');
 expect(r.coBuild(true,1300)?.text).toContain('stone×3');
 expect(r.coBuild(true,121151)?.supply).toBeUndefined();
 const check={action:'place',world:'minecraft:overworld',x:1,y:2,z:3,status:'allow_likely'};
 r.observe('MC_LAND_ACCESS '+JSON.stringify({...check,allowed:true}),'me',uuid,1400);
 expect(r.coBuild(true,1401)?.site?.allowed).toBe(true);
 r.observe('MC_LAND_ACCESS '+JSON.stringify({...check,allowed:false}),'me',uuid,1402);
 expect(r.coBuild(true,1403)?.site).toBeUndefined();
});

it('exposes journal incompatibility without adopting an unbound history as a valid exam',()=>{
 const r=create();
 const msg={schemaVersion:1,type:'journal',scope:'self',readOnly:true,subjectUuid:uuid,filter:'all',groups:['guild','skills'],page:1,pages:1,pageSize:7,items:[
  {itemId:'assessment:exam_a',sourceId:'exam_a',sourceSystem:'assessment',group:'guild',state:'unavailable',phase:'interrupted',
   reason:'exam_contract_incompatible',runId:'previous',nextCommand:'/mycli journal'}]};
 r.observe('MC_JOURNAL '+JSON.stringify(msg),'me',uuid,1500);
 expect(r.facts(none,1501)).toMatchObject([{kind:'exam',blockedBy:'exam_contract_incompatible',verified:false}]);
 expect(r.scope({text:'通过公会考试 exam_a'},none,1502)).toBeUndefined();
});

// Sanitized wire shapes: the publisher of a commission has no delivery task,
// and a journal stage count is not a dungeon clear or a reward claim.
const journal=(items:Record<string,unknown>[])=>'MC_JOURNAL '+JSON.stringify({
 schemaVersion:1,type:'journal',scope:'self',readOnly:true,subjectUuid:uuid,filter:'all',groups:['guild','skills'],
 page:1,pages:1,pageSize:7,items:items.map(row=>({group:'guild',itemId:row.sourceSystem+':'+row.sourceId,
 state:'active',nextCommand:'/mycli journal',reason:'observed',...row}))});
it('uses one live journal assessment as a read hint, never as a goal binding or an action',()=>{
 const r=create(),row={sourceSystem:'assessment',sourceId:'shelter_basic',state:'active',phase:'awaiting_structure',
   journalState:'in_progress',runId:'exam1',nextCommand:'/mycli guild exam submit'};
 const goal={text:'完成小屋安居',kind:'quest',target:'guild.exam.shelter_basic',at:1050};
 for(const items of [[row,{...row,runId:'another'}],[row,{...row,sourceId:'other'}],
   [{...row,worldKey:'minecraft:other'}],[{...row,state:'submitted'}],[{...row,phase:'expired'}],
   [{...row,deadlineAt:999}],[{...row,journalState:'passed'}],[{...row,runId:null}]]){
   r.observe(journal(items),'me',uuid,1100);
   expect(r.journalShelter(1100)).toBeUndefined();
 }
 r.observe(journal([row]),'me',uuid,1200);
 expect(r.journalShelter(1201)).toBe('exam1');
 expect(r.journalShelter(121202)).toBeUndefined();
 expect(r.scope(goal,none,1201)).toBeUndefined();
 r.observe('MC_GUILD_EXAM '+JSON.stringify({...exam,state:'active',startedAt:1000}),'me',uuid,1300);
 expect(r.journalShelter(1301)).toBeUndefined();
 const scope=r.scope(goal,none,1301);
 expect(scope).toMatch(/^exam:/);
 expect(r.scope({...goal,at:999},none,1301)).toBeUndefined();
 expect(r.scope({...goal,target:'guild.exam.wrong'},none,1301)).toBeUndefined();
 expect(r.scope({...goal,target:'work-guild.exam.shelter_basic'},none,1301)).toBeUndefined();
 expect(r.rejection(goal,'done',none,undefined,'exam:old',1301)).toContain('场次已变更');
 r.observe('MC_GUILD_EXAM '+JSON.stringify({...exam,state:'passed',startedAt:1000}),'me',uuid,1400);
 expect(r.scope(goal,none,1401)).toBeUndefined();
 expect(r.rejection(goal,'done',none,undefined,scope,1401)).toBeNull();
 expect(r.rejection({...goal,at:999},'done',none,undefined,undefined,1401)).toContain('早于本场开考');
});
it('keeps dated domain evidence and its original lifetime across stale or empty v1 journal views',()=>{
 const r=create(),goal={kind:'contract',target:'repair',text:'领取奖励'};
 r.observe('MC_TASK_STATE '+JSON.stringify({...task,state:'completed',rewardClaimed:true}),'me',uuid,1200);
 const binding=r.scope(goal,none,1201);
 for(const view of [journal([{sourceSystem:'contract',sourceId:'repair',runId:'first'}]),journal([])]){
  r.observe(view,'me',uuid,1500);
  expect(r.facts(none,1501)).toMatchObject([{phase:'completed',reward:'claimed',verified:true,observedAt:1200}]);
  expect(r.rejection(goal,'done',none,undefined,binding,1501)).toBeNull();
 }
 expect(r.facts(none,121201)).toEqual([]);
});
it('never stitches unversioned v1 pages or accepts an older observation over a newer one',()=>{
 const r=create();
 const page=(index:number,key:string,observedAt?:number)=>{
  const msg=JSON.parse(journal([{sourceSystem:'contract',sourceId:key}]).slice('MC_JOURNAL '.length));
  return 'MC_JOURNAL '+JSON.stringify({...msg,page:index,pages:2,observedAt});
 };
 r.observe(page(1,'old'),'me',uuid,1400);
 r.observe(page(2,'recent'),'me',uuid,1600);
 r.observe(page(1,'late',1500),'me',uuid,1700);
 expect(r.facts(none,1701).map(row=>row.id)).toEqual(['recent']);
 r.observe(page(1,'new'),'me',uuid,1800);
 expect(r.facts(none,1801).map(row=>row.id)).toEqual(['new']);
 r.bind('minecraft:other');
 expect(r.facts(none,1802)).toEqual([]);
});
it('does not revive an expired run from a delayed active page and accepts a distinct new run',()=>{
 const r=create(),entry={sourceSystem:'contract',sourceId:'repair',runId:'first'};
 r.observe(journal([{...entry,deadlineAt:1300}]),'me',uuid,1200);
 r.observe(journal([entry]),'me',uuid,1400);
 expect(r.facts(none,1401)).toMatchObject([{phase:'expired',verified:false}]);
 expect(r.scope({text:'公会委托 repair'},none,1401)).toBeUndefined();
 r.observe(journal([{...entry,runId:'second'}]),'me',uuid,1600);
 expect(r.facts(none,1601)).toMatchObject([{phase:'active',runId:'second'}]);
});
it('disambiguates issued commissions from obligations and retains exact zero counts and the current story stage',()=>{
 const r=create();
 r.observe(journal([
  {sourceSystem:'commission',sourceId:'pc_123',phase:'accepted',acceptedAt:500,progress:0,target:6,
   nextAction:'本人发布的托管委托，等待接单者实际交付',nextCommand:'/mycli guild commission info pc_123'},
  {sourceSystem:'story',sourceId:'act3_test',phase:'active',stages:[
   {id:'first',current:false,done:true},{id:'second',current:true,done:false}]},
  {sourceSystem:'contract',sourceId:'errand',phase:'active',progress:0,target:1,remaining:1},
  {sourceSystem:'dungeon',sourceId:'cave',phase:'fighting',runId:'visit',stage:3,stages:3}
 ]),'me',uuid,1200);
 const rows=r.facts(none,1300);
 expect(rows).toMatchObject([
  {kind:'dungeon',stage:3,stages:3,verified:false},
  {kind:'contract',target:1,progress:0,blockedBy:null},
  {kind:'main',currentStage:'second',stages:2,verified:false},
  {kind:'commission',issuer:true,progress:0,target:6,acceptedAt:500,blockedBy:null,verified:false}]);
 expect(r.brief(rows)).toContain('本人发布，等接单者交付 进度0/6');
 expect(r.rejection({text:'玩家委托 pc_123'},'done',none,undefined,undefined,1300)).toContain('没有');
 expect(r.rejection({text:'通关副本',target:'dungeon:cave'},'done',none,undefined,undefined,1300)).toContain('fighting');
});
it('fails closed on a foreign nested subject, a mismatched journal entry, and conflicting durable results',()=>{
 const r=create();
 const base={sourceSystem:'commission',sourceId:'pc_456',phase:'completed',state:'completed',runId:'a',
  progress:3,target:4,durableConfirmed:true};
 r.observe(journal([{...base,subjectUuid:'other'},{...base,itemId:'commission:other'},
   {...base,worldKey:'minecraft:other'}]),'me',uuid,1500);
 expect(r.facts(none,1501)).toEqual([]);
 r.observe(journal([base]),'me',uuid,1600);
 expect(r.facts(none,1601)[0].verified).toBe(false);
 r.observe(journal([{...base,progress:4,deadlineAt:1599}]),'me',uuid,1600);
 expect(r.facts(none,1601)[0]).toMatchObject({verified:false,phase:'expired'});
 r.observe(journal([{...base,progress:4,state:'unavailable'}]),'me',uuid,1610);
 expect(r.facts(none,1611)[0].verified).toBe(false);
});
const site=(payload:Record<string,unknown>)=>'MC_SITE_DUNGEON_STATE '+JSON.stringify({
 schemaVersion:1,activityType:'site_dungeon',commandRoot:'/mycli dungeon',recipient:'me',id:'cave',...payload});
const ownerCounts={accepted:2,in_progress:1,paused:0,ready_to_turn_in:0,ready_to_claim:1,blocked:0,
  closed:4,available:3,sourcesPending:1};
function ownerPage(more:Record<string,unknown>={}){
  return 'MC_JOURNAL '+JSON.stringify({schemaVersion:1,type:'journal',filter:'mine',scope:'self',readOnly:true,subjectUuid:uuid,
    groups:['guild','skills'],page:1,pages:2,pageSize:7,total:2,counts:ownerCounts,items:[{
      itemId:'contract:repair',group:'guild',sourceSystem:'contract',sourceId:'repair',runId:'first',taskKey:'contract:repair:first',
      journalState:'in_progress',nextCommand:'/mycli guild status'}],...more});
}
it('uses only owner totals, not filtered totals or page size, and invalidates them at a real transition',()=>{
 const r=create();
 r.observe(ownerPage(),'me',uuid,1000);
 expect(r.taskCounts(1001)).toEqual(ownerCounts);
 expect(r.facts(none,1001)).toMatchObject([{kind:'contract',phase:'in_progress',verified:false}]);
 const text=r.brief(r.facts(none,1001),1001);
 expect(text).toContain('暂见已接 2');
 expect(text).toContain('待领奖 1');
 expect(text).toContain('数量未齐');
 r.observe(ownerPage({subjectUuid:'00000000-0000-4000-8000-000000000003',counts:{...ownerCounts,closed:99}}),'me',uuid,1100);
 expect(r.taskCounts(1150)?.closed).toBe(4);
 r.observe('MC_TASK_STATE '+JSON.stringify(task),'me',uuid,1200);
 expect(r.taskCounts(1201)).toBeUndefined();
 expect(r.facts(none,1201)).toMatchObject([{phase:'active'}]);
});
it('does not infer completion or empty counts from history, a legacy view, expiry or another world',()=>{
 const r=create();
 r.observe(ownerPage({filter:'history',total:4,items:[{group:'guild',sourceSystem:'assessment',sourceId:'hut',
   itemId:'assessment:hut',runId:'old',journalState:'passed',nextCommand:'/mycli guild exam status'}]}),'me',uuid,1000);
 expect(r.facts(none,1001)[0]?.verified).toBe(false);
 expect(r.taskCounts(1001)?.accepted).toBe(2);
 expect(r.taskCounts(121001)).toBeUndefined();
 r.observe(journal([]),'me',uuid,121002);
 expect(r.taskCounts(121003)).toBeUndefined();
 r.observe(ownerPage(),'me',uuid,121004);
 r.bind('minecraft:other');
 expect(r.taskCounts(121005)).toBeUndefined();
 expect(r.facts(none,121005)).toEqual([]);
});
it('redirects a contradictory legacy story step to status only for its already active contract',()=>{
 const r=create();
 const story={sourceSystem:'story',sourceId:'act_test',nextCommand:'/mycli guild accept repair'};
 r.observe(journal([story,{sourceSystem:'contract',sourceId:'repair',runId:'first',phase:'active'}]),'me',uuid,1200);
 expect(r.facts(none,1201).find(x=>x.kind==='main')?.next).toBe('/mycli guild status');
 r.observe(journal([story,{sourceSystem:'contract',sourceId:'other',runId:'second',phase:'active'}]),'me',uuid,1300);
 expect(r.facts(none,1301).find(x=>x.kind==='main')?.next).toBe(story.nextCommand);
});
it('keeps room clears and prizes out of typed travel and information checkpoints on local goals',()=>{
 const r=new RpgProgress();r.bind('minecraft:overworld');
 const goal={text:'遗迹初访，按步骤尝试'};
 const enter={do:'/mycli dungeon travel cave 前往集合点',judgment:'reach_receipt'};
 const query={do:'查 dungeon.info cave 了解房间机制与奖励',judgment:'server_read'};
 for(const step of [enter,{...enter,judgment:'reach'},query]){
  for(const claim of ['第二室已清场，系统提示前往下一室','已经通关','奖励结算完成','本场余怪 0','领取奖励前已击败首领']){
   const problem=r.rejection(goal,'milestone',none,claim,undefined,1000,{...step,claim});
   expect(problem).toContain(step===query?'资料读数':'到达入口');
  }
  for(const claim of ['到达入口，尚未清场','资料显示可领奖，是否已通关待核','上次已清场，本次未确认','没有证据说明本场已清场','已到入口，当前为第二室']){
   expect(r.rejection(goal,'milestone',none,claim,undefined,1000,{...step,claim})).toBeNull();
  }
 }
});

it('does not infer an arrival rule from an untrusted claim or convert a combined step into a travel gate',()=>{
 const r=new RpgProgress();r.bind('minecraft:overworld');
 const claim='已清场，路过 /mycli dungeon travel cave';
 for(const [step,proof] of [['本层战斗','dungeon_status'],['读地图','server_read'],['核实路标','reach'],
   ['dungeon travel cave 到达入口并清场','reach_receipt'],['dungeon.info cave','follow_up']]){
  const checkpoint={do:step!,judgment:proof!,claim};
  expect(r.rejection({text:'途中观察'},'milestone',none,claim,undefined,1100,checkpoint)).toBeNull();
 }
});

const active={phase:'moving',active:true,participant:true,run:'one',participantRun:'one',stage:3,stages:3,
 remainingSeconds:800,remainingMobs:0,statusCommand:'/mycli dungeon status cave --json'};
const ended={phase:'ended',active:false,participant:false,outcomeKnown:true,endedAt:1800,endReason:'completed',
 lastOutcome:{id:'cave',active:false,lifecycle:'ended',run:'one',endedAt:1800,reason:'completed',rewardStatus:'ready',
  requiredRooms:3,clearedRooms:3,attendance:3,missingRooms:[],unverifiedRooms:[],nextCommands:['/mycli dungeon claim cave']}};
it('keeps a dungeon run bound when the goal explicitly excludes the tower',()=>{
 const r=create();
 r.observe(site(active),'me',uuid,1200);
 const dungeon={kind:'explore',target:'dungeon:cave',text:'通关副本 cave'};
 const scope=r.scope(dungeon,none,1300);
 expect(scope).toMatch(/^dungeon:/);
 r.observe(site(ended),'me',uuid,1990);
 for(const exclude of ['非试炼塔','不含试炼塔','不是试炼塔','排除 trial_tower']){
  const goal={...dungeon,text:'通过副本探险（'+exclude+'）获取经验'};
  expect(r.scope(goal,none,2000)).toBe(scope);
  expect(r.rejection(goal,'done',none,undefined,scope,2000)).toBeNull();
  expect(r.rejection(goal,'done',none,undefined,'dungeon:other-run',2000)).toBeTruthy();
 }
 for(const text of ['未通关试炼塔','通关试炼塔（非普通副本）','普通副本（非试炼塔），随后通关试炼塔']){
  expect(r.rejection({...dungeon,text},'done',none,undefined,undefined,2000)).toContain('试炼目标仍指向普通副本');
 }
});
it('requires participant-bound dungeon evidence before accepting the same completed run; ready is not claimed',()=>{
 const r=create(),goal={text:'通关副本 cave'};
 const observe=(v:Record<string,unknown>,ts=1200)=>r.observe(site(v),'me',uuid,ts);
 observe({...active,recipient:'other'});observe({...active,participantRun:'other'});
 observe({...active,subjectUuid:'other'});observe({...active,worldKey:'other'});
 expect(r.facts(none,1201)).toEqual([]);
 observe(active);
 expect(r.facts(none,1300)[0]).toMatchObject({kind:'dungeon',runId:'one',phase:'moving',stage:3,stages:3,
  remainingMobs:0,expiresAt:801200,verified:false});
 const scope=r.scope(goal,none,1300);
 expect(scope).toMatch(/^dungeon:/);
 observe({...ended,lastOutcome:{...ended.lastOutcome,run:'old'}},1900);
 expect(r.facts(none,1901)[0].phase).toBe('moving');
 observe({...ended,lastOutcome:{...ended.lastOutcome,attendance:2,missingRooms:[1]}},1950);
 expect(r.facts(none,1951)[0].verified).toBe(false);
 observe(ended,1990);
 expect(r.rejection(goal,'done',none,undefined,scope,2000)).toBeNull();
 const claim={text:'副本 cave 领取奖励'};
 expect(r.rejection(claim,'done',none,undefined,scope,2000)).toContain('未确认奖励');
 observe({...ended,lastOutcome:{...ended.lastOutcome,rewardStatus:'claimed'}},2010);
 expect(r.rejection(claim,'done',none,undefined,scope,2011)).toBeNull();
 r.bind('minecraft:another');
 observe(ended,2100);
 expect(r.facts(none,2101)[0]).toMatchObject({phase:'history',verified:false});
});
it('does not turn historical results, even recently re-read ones, into wins',()=>{
 const r=create();
 r.observe(site(active),'me',uuid,1200);
 r.observe(site(ended),'me',uuid,200000);
 expect(r.facts(none,200001)[0]).toMatchObject({phase:'history',verified:false,next:null});
 expect(r.scope({text:'通关副本 cave'},none,200001)).toBeUndefined();
});
it('stops showing our active room when the site is occupied by a different party',()=>{
 const r=create();
 r.observe(site(active),'me',uuid,1200);
 r.observe(site({...active,participant:false,participantRun:'',run:'two'}),'me',uuid,1300);
 expect(r.facts(none,1301)).toEqual([]);
 r.observe(site(ended),'me',uuid,1900);
 expect(r.facts(none,1901)[0]).toMatchObject({phase:'history',verified:false});
});

it('distinguishes correcting a trial target from restarting a new attempt, without rebinding either on read',()=>{
 const s=new TrialSearchState(),r=create(),world='minecraft:overworld';
 const goal={slot:1,kind:'trial',text:'通关试炼塔第 5 层',target:'trial_tower'};
 const stale={...goal,target:'dungeon:fixture'};
 const enter=(run:string,now:number)=>s.observe(readyWire({active:true,participant:true,run,revision:1,
   floor:1,remainingMobs:2,canStart:false}),'self',now,world);
 enter('old',1000);
 const binding=r.scope(goal,s.facts(1001),1001);
 expect(binding).toMatch(/^trial:/);
 const check=(now:number)=>r.rejection(stale,'milestone',s.facts(now),'清怪冲层，从第 1 层打到第 5 层',binding,now);
 expect(check(1001)).toContain('target:"trial_tower"');
 expect(check(1001)).not.toContain('restartAttempt');
 s.observe(readyWire(),'self',1100,world);
 expect(check(1101)).toContain('先补给或组队');
 expect(check(1101)).not.toContain('restartAttempt');
 enter('new',1200);
 const hint=check(1201);
 for(const field of ['场次已变更','trial.status','mc_goal revise','expectedRevision','target:"trial_tower"',
   'restartAttempt:true','每层单列','不带 #','省略 evidenceId'])expect(hint).toContain(field);
 const old={...stale,evidenceScope:binding};
 expect(r.brief(r.facts(s.facts(1201),1201),1201,{goal:{slot:1,next:'冲层'},goals:[old]})).toContain(hint);
 expect(old.evidenceScope).toBe(binding);
 expect(r.scope(stale,s.facts(1201),1201)).toBeUndefined();
 const revised={...goal,restartAttempt:true};
 const fresh=r.scope(revised,s.facts(1201),1201);
 expect(fresh).toMatch(/^trial:/);
 expect(fresh).not.toBe(binding);
 expect(r.scope({...revised,target:'wrong'},s.facts(1201),1201)).toBeUndefined();
 expect(r.scope(revised,{...s.facts(1201),source:'server-room-transition'},1201)).toBeUndefined();
 expect(r.rejection(stale,'done',s.facts(1201),undefined,'dungeon:old',1201)).toContain('不能改作试炼');
 expect(r.rejection(goal,'done',s.facts(1201),undefined,binding,1201)).toContain('场次已变更');
 s.observe('MC_TRIAL_RESULT '+JSON.stringify({schemaVersion:1,recipient:'self',activityType:'trial_tower',run:'new',
   revision:2,floor:15,status:'completed',outcome:'won',reason:'cleared'}),'self',1300,world);
 expect(r.scope(revised,s.facts(1301),1301)).toBeUndefined();
 expect(r.rejection(goal,'done',s.facts(1301),undefined,binding,1301)).toContain('场次已变更');
 expect(r.rejection(goal,'done',s.facts(1301),undefined,undefined,1301)).toContain('原场次绑定');
 expect(r.rejection(goal,'done',s.facts(1301),undefined,fresh,1301)).toBeNull();
 r.bind('minecraft:other');
 expect(r.facts(s.facts(1301),1301)).toEqual([]);
});
it('does not promote an arrival or a single clear to a multi-floor checkpoint',()=>{
 const s=new TrialSearchState(),r=create(),world='minecraft:overworld';
 const goal={kind:'trial',text:'通关试炼塔第 5 层',target:'trial_tower'};
 const state={active:true,participant:true,run:'one',revision:1,floor:5,remainingMobs:0,canStart:false};
 s.observe(readyWire(state),'self',1000,world);
 const binding=r.scope(goal,s.facts(1001),1001);
 expect(r.rejection({...goal,text:'到达第 5 层'},'done',s.facts(1001),undefined,binding,1001)).toBeNull();
 expect(r.rejection(goal,'done',s.facts(1001),undefined,binding,1001)).toContain('尚无第5层清场凭据');
 const checkpoint={do:'到达第 5 层',judgment:'floorCleared=true',claim:'到达第 5 层'};
 expect(r.rejection(goal,'milestone',s.facts(1001),checkpoint.do,binding,1001,checkpoint)).toContain('尚无第5层清场凭据');
 s.observe(readyWire({...state,revision:2,reason:'wait_next_floor',nextFloor:6}),'self',1100,world);
 expect(r.rejection(goal,'done',s.facts(1101),undefined,binding,1101)).toBeNull();
 expect(r.rejection(goal,'milestone',s.facts(1101),'第五层清怪',binding,1101)).toBeNull();
 expect(r.rejection(goal,'milestone',s.facts(1101),'第十五层清怪',binding,1101)).not.toBeNull();
 for(const step of ['清怪冲层，从第 1 层打到第 5 层','通关第1-5层','通关第一至五层','通关第一层到第五层'])
   expect(r.rejection(goal,'milestone',s.facts(1101),step,binding,1101)).toContain('每层单列');
});
it('retains proven participant floor clears across transit without preserving room targets or assigning kills',()=>{
 const user='test_user', world='minecraft:overworld', r=create(), s=new TrialSearchState();
 const feed=(t:string,now:number)=>{
   s.observe(t,user,now,world);r.observe(t,user,uuid,now);r.noteTrialFloor(s.facts(now));
 };
 const state=(floor:number,revision:number,remainingMobs:number,run='same-run')=>'MC_TRIAL_STATE '+JSON.stringify({
   schemaVersion:1,recipient:user,activityType:'trial_tower',run,revision,active:true,participant:true,
   worldKey:world,remainingMobs,maxFloor:15,floor,selfFloor:floor,
   ...(remainingMobs?{}:{reason:'wait_next_floor',nextFloor:floor+1}),
 });
 const goal={text:'试炼塔清第1层怪',at:900};
 feed(state(1,1,3),1000);
 const binding=r.scope(goal,s.facts(1001),1001);
 expect(binding).toBeTruthy();
 const check=(ms:number,claim:string,id=binding)=>r.rejection(goal,'milestone',s.facts(ms),claim,id,ms);
 expect(check(1010,'清第1层怪')).not.toBeNull();
 const pending={state:'pending',do:'清完第1层所有怪物',judgment:'本人在该层清怪完成'};
 const board={...goal,slot:2,plan:{steps:[pending]},evidenceScope:binding};
 const reminder=(ms:number)=>r.trialCheckpointReminder([board],s.facts(ms),ms);
 expect(reminder(1010)).toBeUndefined();
 feed(state(1,2,0),1100);
 expect(reminder(1101)).toContain('目标 #2 步骤 1');
 for(const patch of [{at:1101},{status:'paused'},{evidenceScope:'trial:other'},
   {text:'组队通关第1层试炼塔'},{plan:{steps:[{...pending,state:'judged'}]}},
   {plan:{steps:[{...pending,judgment:'领取奖励'}]}}]){
   expect(r.trialCheckpointReminder([{...board,...patch}],s.facts(1101),1101)).toBeUndefined();
 }
 s.relocate(user,world,1120);
 expect(s.facts(1121).fresh).toBe(false);
 expect(s.read(1121)).toBeUndefined();
 expect(check(1121,'第1层已通关')).toBeNull();
 expect(check(1121,'第1层亲手击杀所有怪物')).toContain('击杀归属');
 expect(check(1121,'第1层已通关，奖励已领取')).toContain('未确认奖励');
 expect(check(1121,'第1层已通关','trial:other')).not.toBeNull();
 feed(state(2,3,2),1200);
 expect(check(1201,'第1层已清场')).toBeNull();
 expect(reminder(1201)).toContain('第1层本人在场');
 expect(reminder(602000)).toBeUndefined();
 expect(check(1201,'第2层已清场')).not.toBeNull();
 s.relocate(user,world,1210);
 feed('MC_TRIAL_RESULT '+JSON.stringify({schemaVersion:1,activityType:'trial_tower',recipient:user,revision:4,run:'same-run',
   floor:2,status:'cancelled',outcome:'failed',reason:'party_defeated'}),1211);
 expect(s.facts(1212)).toMatchObject({active:false,terminal:{outcome:'failed'}});
 expect(check(1212,'第1层已清场')).toBeNull();
 expect(check(1212,'第2层已清场')).not.toBeNull();
 expect(check(1212,'第1层已清场并整塔通关')).not.toBeNull();
 expect(check(602000,'第1层已清场')).not.toBeNull();
 feed(state(1,1,1,'second-run'),1300);
 expect(check(1301,'第1层已清场')).not.toBeNull();
 expect(reminder(1301)).toBeUndefined();
 r.bind('minecraft:elsewhere');s.reset();
 expect(check(1302,'第1层已清场')).not.toBeNull();
});
it('does not correlate a terminal after a world change, a new start or transit timeout',()=>{
 for(const mode of ['world','next','expired']){
  const s=new TrialSearchState(),world='minecraft:overworld';
  const data={schemaVersion:1,activityType:'trial_tower',recipient:'test_user',run:'r',floor:1};
  s.observe('MC_TRIAL_STATE '+JSON.stringify({...data,active:true,participant:true,remainingMobs:1,maxFloor:15,revision:1}),'test_user',1000,world);
  s.relocate('test_user',world,1200);
  if(mode==='next')s.observe('MC_DUNGEON_START recipient=test_user run=second','test_user',1250);
  s.observe('MC_TRIAL_RESULT '+JSON.stringify({...data,revision:2,status:'cancelled',outcome:'failed',reason:'party_defeated'}),
    'test_user',mode==='expired'?33000:1400,mode==='world'?'minecraft:other':world);
  expect(s.facts(33100)).not.toHaveProperty('terminal');
 }
});

function settlementFixture(){
  const r=create(),s=new TrialSearchState(),user='test_user',world='minecraft:overworld';
  const goal={kind:'trial',target:'trial_tower',text:'开新一轮冲层',at:900};
  const state='MC_TRIAL_STATE '+JSON.stringify({schemaVersion:1,activityType:'trial_tower',run:'matching',revision:26,
    recipient:user,active:true,participant:true,remainingMobs:0,floor:14,selfFloor:14,maxFloor:15,worldKey:world});
  const result={schemaVersion:1,activityType:'trial_tower',recipient:user,run:'matching',revision:30,
    floor:15,status:'completed',reason:'cleared',outcome:'won',returnPending:true};
  const finish=(extra={},now=76000)=>r.observe('MC_TRIAL_RESULT '+JSON.stringify({...result,...extra}),user,uuid,now);
  s.observe(state,user,1000,world);r.observe(state,user,uuid,1000);r.noteTrialFloor(s.facts(1000));
  const binding=r.scope(goal,s.facts(1001),1001);
  expect(binding).toBeTruthy();
  s.relocate(user,world,39000);
  expect(s.facts(76000).fresh).toBe(false);
  return {r,s,goal,finish,binding,user};
}
it('keeps a personal win for the bound goal after last-floor transit and an inactive status echo',()=>{
  const {r,s,goal,finish,binding,user}=settlementFixture();
  finish();
  const idle='MC_DUNGEON status participant=false globalActive=false selfFloor=0 globalFloor=0 remainingMobs=0';
  s.observe(idle,user,91000);r.observe(idle,user,uuid,91000);r.noteTrialFloor(s.facts(91000));
  const facts=s.facts(91010);
  expect(r.scope(goal,facts,91010)).toBeUndefined();
  expect(r.facts(facts,91010).filter(x=>x.kind==='trial')).toEqual([]);
  expect(r.rejection(goal,'done',facts,undefined,binding,91010)).toBeNull();
  expect(r.rejection(goal,'done',facts,undefined,undefined,91010)).not.toBeNull();
  expect(r.rejection(goal,'done',facts,undefined,'trial:other',91010)).not.toBeNull();
  expect(r.rejection({...goal,at:80000},'done',facts,undefined,binding,91010)).not.toBeNull();
  for(const text of ['试炼塔亲手击杀','试炼塔领奖','试炼塔组队通关','试炼塔通关第16层'])
    expect(r.rejection({...goal,text},'done',facts,undefined,binding,91010)).not.toBeNull();
  finish({},675999);
  expect(r.rejection(goal,'done',facts,undefined,binding,676000)).not.toBeNull();
  r.observe('MC_DUNGEON_START recipient=test_user run=other revision=1 floor=1',user,uuid,92000);
  expect(r.rejection(goal,'done',facts,undefined,binding,92001)).not.toBeNull();
});
it('does not accept an unrelated, stale, losing, missing or unversioned settlement',()=>{
  for (const extra of [{revision:26},{run:'different'},{recipient:'other'},{worldKey:'minecraft:world_new'},
    {activityType:'cavern'},{outcome:'lost'},{floor:12},{schemaVersion:0},{reason:'unknown'},{status:'cancelled'}]){
    const {r,goal,finish,binding}=settlementFixture();
    finish(extra);
    expect(r.rejection(goal,'done',none,undefined,binding,91000)).not.toBeNull();
  }
  for (const reason of ['realm','account','expired','lost']){
    const {r,goal,finish,binding}=settlementFixture();
    if(reason==='lost')finish({outcome:'lost',reason:'party_defeated'});
    finish({},reason==='expired'?601000:77000);
    if(reason==='realm'){r.bind('minecraft:world_new');r.bind('minecraft:overworld');}
    if(reason==='account')r.observe('MC_DUNGEON status','someone',uuid+'a',78000);
    expect(r.rejection(goal,'done',none,undefined,binding,602000)).not.toBeNull();
  }
});
it('requires current participant evidence for an opening claim, not a cached pre-start observation',()=>{
  const {r,goal,binding}=settlementFixture();
  const step={do:'开启新挑战',judgment:'trial.status 显示 active 且 floor>0',claim:'已确认入场'};
  expect(r.rejection(goal,'milestone',none,step.do,binding,80000,step)).toContain('勿重发');
  const s=new TrialSearchState();
  s.observe('MC_TRIAL_STATE '+JSON.stringify({schemaVersion:1,activityType:'trial_tower',run:'matching',revision:27,
    recipient:'me',active:true,participant:true,remainingMobs:2,floor:15,selfFloor:15,maxFloor:15,worldKey:'minecraft:overworld'}),'me',80000);
  expect(r.rejection(goal,'milestone',s.facts(80000),step.do,binding,80001,step)).toBeNull();
  expect(r.rejection(goal,'milestone',s.facts(80000),step.do,'trial:wrong',80001,step)).not.toBeNull();
});

it('closes a checked pre-run inventory and skill list without claiming participation or inheriting a live run',()=>{
 const s=new TrialSearchState(),r=create();
 const steps=[
  {do:'检查护甲和武器是否齐全',judgment:'mc_observe查看装备',state:'judged',evidence:{note:'护甲齐全'}},
  {do:'到补给箱取箭矢和口粮',judgment:'mc_bag确认有箭矢和食物',state:'judged',evidence:{note:'随身已有箭和食物'}},
  {do:'确认战斗技能已准备',judgment:'mc_query skills.status确认技能已准备',state:'judged',evidence:{note:'技能已准备'}},
 ];
 const goal={text:'试炼塔开场前准备：检查装备、补给和技能',plan:{steps}};
 const done=(g:Parameters<typeof r.rejection>[0],binding?:string)=>r.rejection(g,'done',none,undefined,binding,1001);
 expect(done(goal)).toBeNull();
 expect(done({...goal,plan:{steps:[{...steps[0],state:'pending'}]}})).toContain('尚有未核对');
 expect(done({...goal,plan:{steps:[{...steps[1],blocker:{reason:'missing'}}]}})).toContain('受阻');
 s.observe(readyWire({active:true,participant:true,run:'current',revision:3,floor:1,canStart:false}),'self',1000);
 expect(r.scope({...goal,target:'trial_tower'},s.facts(1001),1001)).toBeTruthy();
 expect(r.scope(goal,s.facts(1001),1001)).toBeUndefined();
 expect(r.rejection(goal,'milestone',none,checkpoint.do,undefined,1001,checkpoint)).toContain('canStart:true');
 expect(done(goal,'trial:old')).toBeTruthy();
 for(const add of [{target:'trial_tower'},{kind:'trial'},{restartAttempt:true},{evidenceScope:'trial:old'},
  {text:'试炼塔开场前准备：装备与通关'},{plan:{steps:[]}},
  {plan:{steps:[...steps,{do:'检查装备后入场',state:'judged'}]}},
  {plan:{steps:[{...steps[0],judgment:'canStart:true'}]}},
  {plan:{steps:[{...steps[0],evidence:{note:'已组队通关'}}]}}]){
   expect(done({...goal,...add})).toBeTruthy();
 }
});

it('separates an agreed starting floor from an admission or clear, without granting server credit',()=>{
 const r=create();
 const goal={kind:'trial',target:'trial_tower',text:'和同伴约好一起试炼'};
 const step={do:'与同伴确认结伴意向',judgment:'收到对方的明确答复',claim:'伙伴已回复，同意一起从第1层打结伴练习'};
 const check=(v=step)=>r.rejection(goal,'milestone',none,v.do+' '+v.claim,undefined,1201,v);
 expect(check()).toBeNull();
 const order={kind:'contract',target:'repair',text:'交付公会委托'};
 expect(r.rejection(order,'milestone',none,step.do+' '+step.claim,undefined,1201,step)).toBeNull();
 expect(r.rejection(order,'done',none,undefined,undefined,1201)).toBeTruthy();
 expect(r.scope(goal,none,1201)).toBeUndefined();
 expect(r.rejection(goal,'done',none,undefined,undefined,1201)).toBeTruthy();
 for(const extra of ['，已过第1层','，共同通关了','，已入场','，开场成功','，已获得协作凭证','，floorCleared=true']){
   expect(check({...step,claim:step.claim+extra})).toBeTruthy();
 }
 expect(check({...step,do:'约好并一起通关第1层'})).toBeTruthy();
 expect(check({...step,claim:'约好到第1层'})).toBeTruthy();
 expect(check({...step,judgment:'已实际进入第1层'})).toBeTruthy();
});
