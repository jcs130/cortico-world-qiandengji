import {expect,it} from 'vitest';
import {saleQuotaIssue,trialSaleConflict,submissionRef,GuildContracts, duplicateContractAdvice, guildDraft, matchingContractSlot, unboundContractTitle} from '../integrations/qiandengji/engine/guild-contracts.ts';
import {RpgProgress,attemptScope} from '../integrations/qiandengji/engine/rpg-progress.ts';
import {TrialSearchState} from '../integrations/qiandengji/engine/trial-search.ts';
import {QiandengjiEngine} from '../integrations/qiandengji/engine/world.ts';
import {MYMC_DEFAULTS} from '../integrations/qiandengji/config.ts';

const me='00000000-0000-4000-8000-000000000001',other='00000000-0000-4000-8000-000000000002';
const world='minecraft:overworld',none=new TrialSearchState().facts();
const counts={accepted:1,in_progress:1,paused:0,ready_to_turn_in:0,ready_to_claim:0,blocked:0,closed:2,available:3,sourcesPending:0};
const item={group:'guild',sourceSystem:'contract',itemId:'contract:fixture_lamp',sourceId:'fixture_lamp',state:'active',
  runId:'first-run-123',title:'灯台检查',acceptedAt:1000,progress:0,target:1,available:true,
  journalState:'in_progress',nextCommand:'/mycli guild status'};
const goal={text:'交付公会委托「灯台检查」（fixture_lamp@first-ru）',target:'工地',at:1600};
const page=(items:object[],more:object={})=>'MC_JOURNAL '+JSON.stringify({
  schemaVersion:1,type:'journal',scope:'self',readOnly:true,subjectUuid:me,filter:'mine',groups:['guild','skills'],
  page:1,pages:1,pageSize:7,counts,items,...more});
const task=(more:object={})=>'MC_TASK_STATE '+JSON.stringify({
  schemaVersion:1,kind:'task_transition',scope:'self',subjectUuid:me,sourceSystem:'contract',sourceId:item.sourceId,
  state:'complete',sessionId:'test',sequence:4,observedAt:2000,durableConfirmed:true,readOnly:false,...more});
const paid='公会生活委托完成！公会声望 +1；绿宝石与小礼物已进入个人试炼箱。生活技艺 见习';
function fixture(){
  const r=new RpgProgress();r.bind(world);
  const feed=(s:string,at:number,who=me)=>r.observe(s,'fixture',who,at);
  return {r,feed};
}

it('treats life counts as fresh progress only for a current matching attempt, never as settlement',()=>{
  const c=new GuildContracts();
  const line='公会生活委托：探险家公会「灯台检查」 3/3';
  c.notice(line,1100,me,world);
  expect(c.current(1100)).toBeUndefined();
  c.journal(JSON.parse(page([item]).slice('MC_JOURNAL '.length)),world,1500);
  expect(c.current(1600)?.seen).toBe(1500);
  c.notice(line.replace('3/3','4/3'),1700,me,world);
  expect(c.current(1750)?.seen).toBe(1500);
  c.notice(line,1800,me,world);
  expect(c.current(1800)?.seen).toBe(1800);
  expect(c.delivery(goal,1800)).toBeUndefined();
  c.notice(line,122000,me,world);
  expect(c.current(122000)).toBeUndefined();
});

it('binds a runless daily party contract for planning, never for credit on a previous run',()=>{
  const daily={...item,runId:undefined,acceptedAt:undefined,available:undefined,title:'结伴同行',
    readOnly:true,taskKey:item.itemId,sourceState:'active',phase:'active',remaining:1,
    submitCommand:'/mycli guild claim',detailsCommand:'/mycli guild status'};
  const plan={text:'试炼塔委托「结伴同行」：与一名在线真人玩家组队通关第 1 层'};
  const otherPlan={text:'完成公会委托「结伴同行」：邀请玩家组队并交付'};
  const {r,feed}=fixture();
  feed(page([daily]),1500);
  const key=r.scope(plan,none,1550);
  expect(key).toMatch(/^contract:/);
  expect(r.contractAdmission(otherPlan,1600)).toBeNull();
  expect(r.contractIdentity(otherPlan,1600)).toBe(key);
  expect(r.facts(none,1600)).toMatchObject([{id:item.sourceId,verified:false,runId:null}]);
  expect(r.rejection(otherPlan,'done',none,undefined,key,1610)).toBeTruthy();
  feed(page([daily]),1800);
  expect(r.contractIdentity(otherPlan,1900)).toBe(key);
  feed('已放弃「结伴同行」，本次进度清零；可重新接单。',2000);
  feed(page([daily]),2500);
  expect(r.contractIdentity(otherPlan,2600)).not.toBe(key);
  expect(r.contractAdmission({...otherPlan,evidenceScope:key},2600)).toBeTruthy();
  for (const invalid of [page([daily],{filter:'available'}),page([daily],{subjectUuid:other}),
    page([{...daily,subjectUuid:other}]),page([{...daily,taskKey:'contract:other'}]),
    page([{...daily,worldKey:'other'}]),page([{...daily,remaining:0}]),page([daily,daily])]){
    const test=fixture();test.feed(invalid,2600);
    expect(test.r.contractAdmission(otherPlan,2700)).toBeTruthy();
  }
});
it('binds the owner journal attempt by ID or title and defers a different trial contract',()=>{
  const {r,feed}=fixture();
  const trial={target:'trial',text:'交付「深谷巡逻」委托：通关试炼塔第3层'};
  feed(page([item]),1500);
  const scope=r.scope(goal,none,1600);
  expect(scope).toMatch(/^contract:/);
  expect(r.contractIdentity({text:'完成灯台检查委托'},1601)).toBe(scope);
  expect(r.contractIdentity({text:'公会委托',target:'contract:fixture_lamp'},1601)).toBe(scope);
  for(const text of [trial.text,'试炼塔清到第3层交付深谷巡逻委托']){
    expect(r.contractAdmission({...trial,text},1700)).toContain('contract:fixture_lamp');
    expect(r.scope({...trial,text},none,1700)).toBeUndefined();
  }
  expect(r.contractAdmission({text:'试炼塔清到第3层'},1700)).toBeNull();
  expect(r.contractAdmission({text:'收集灯台用材料'},1700)).toBeNull();
  expect(r.contractAdmission({text:'交付玩家委托 pc_abc'},1700)).toBeNull();
  expect(r.contractAdmission({...goal,text:'公会委托 contract:fixture_lamp@wrong-run'},1700)).toBeTruthy();
  expect(r.contractAdmission({...goal,at:900},1700)).toBeTruthy();
  feed(page([],{filter:'ready'}),1800);
  expect(r.scope(goal,none,1801)).toBe(scope);
  expect(r.contractAdmission(goal,121501)).toContain('未核实');
});
it('separates offers from active work across journal views and never upgrades a history page to settlement',()=>{
  const {r,feed}=fixture();
  feed(page([item]),1500);
  const scope=r.scope(goal,none,1600);
  feed(page([{...item,itemId:'offer:walk',sourceId:'walk',sourceSystem:'offer',phase:'available',
    journalState:'available',title:'远足'}],{filter:'available'}),1700);
  const facts=r.facts(none,1701);
  expect(r.brief(facts,1701)).toContain('未接单 walk');
  expect(facts).toMatchObject([{id:item.sourceId,runId:item.runId,phase:'active'}]);
  expect(r.contractAdmission({text:'交付公会委托 walk'},1701)).toContain(item.sourceId);
  feed(page([{...item,state:'completed',phase:'completed',journalState:'completed',durableConfirmed:true,
    progress:1}],{filter:'history'}),1800);
  expect(r.rejection(goal,'done',none,undefined,scope,1801)).toBeTruthy();
  feed(page([],{counts:{...counts,accepted:0,in_progress:0}}),1900);
  expect(r.contractAdmission(goal,1901)).toContain('未核实');
});
it('does not transfer a delivery to an older instance with the same name',()=>{
  const {r,feed}=fixture();
  feed(page([item]),1500);
  const same={text:'交付公会委托 fixture_lamp'};
  const older=r.scope(same,none,1600);
  feed(page([{...item,runId:'second-run',acceptedAt:1700}]),1800);
  const newer=r.scope(same,none,1900);
  expect(newer).not.toBe(older);
  feed(paid,1999);feed(task(),2000);
  expect(r.rejection(same,'done',none,undefined,older,2100)).toBeTruthy();
  expect(r.rejection(same,'done',none,undefined,newer,2100)).toBeNull();
});
it('requires live ownership, unique contract, matching world, unexpired deadline and consistent task key',()=>{
  for(const line of [page([item],{subjectUuid:other}),page([item],{filter:'history'}),page([item],{filter:'available'}),
    page([{...item,worldKey:'another'}]),page([{...item,journalState:'available'}]),page([{...item,deadlineAt:1400}]),
    page([{...item,taskKey:'contract:fixture_lamp:different'}]),page([item,{...item,runId:'second'}]),
    page([{...item,itemId:'offer:fixture_lamp',sourceSystem:'offer',journalState:'available'}])]){
    const {r,feed}=fixture();feed(line,1500);
    expect(r.contractAdmission(goal,1600)).toBeTruthy();
    expect(r.scope(goal,none,1600)).toBeUndefined();
  }
});
it('links runless life settlement to just the previously bound self attempt, preserving reward and time boundaries',()=>{
  const {r,feed}=fixture();feed(page([item]),1500);
  const scope=r.scope(goal,none,1600);
  feed(paid,1999);
  expect(r.rejection(goal,'done',none,undefined,scope,1999)).toBeTruthy();
  feed(task(),2000);feed(page([],{counts:{...counts,accepted:0,in_progress:0}}),2050);
  expect(r.scope(goal,none,2051)).toBeUndefined();
  expect(r.facts(none,2051)).toMatchObject([{id:item.sourceId,runId:item.runId,verified:true,reward:'deposited'}]);
  expect(r.rejection(goal,'milestone',none,'委托已交付',scope,2100)).toBeNull();
  expect(r.rejection(goal,'done',none,undefined,scope,2100)).toBeNull();
  expect(r.rejection({...goal,text:'交付公会委托 fixture_lamp 并领奖'},'done',none,undefined,scope,2100)).toContain('取出');
  expect(r.rejection({...goal,text:'完成公会委托 contract:different'},'done',none,undefined,scope,2100)).toBeTruthy();
  for(const stale of [undefined,'contract:stale'])expect(r.rejection(goal,'done',none,undefined,stale,2100)).toBeTruthy();
  expect(r.rejection(goal,'done',none,undefined,scope,122001)).toBeTruthy();
  r.bind('other');expect(r.rejection(goal,'done',none,undefined,scope,2100)).toBeTruthy();
});
it('does not infer life completion from partial, stale, replayed or conflicting transitions',()=>{
  for(const fields of [{subjectUuid:other},{durableConfirmed:false},{sourceId:'other'},{runId:'different'},
      {state:'active'},{readOnly:true},{blockedBy:'missing'},{sequence:2},{observedAt:1300},{worldKey:'elsewhere'}]){
    const {r,feed}=fixture();feed(task({sequence:2,state:'active',observedAt:1200}),1200);
    feed(page([item]),1500);const scope=r.scope(goal,none,1600);
    feed(paid,1999);feed(task(fields),2000);
    expect(r.rejection(goal,'done',none,undefined,scope,2100)).toBeTruthy();
  }
});
const check=JSON.stringify({type:'MC_MARKET_CHECK',schemaVersion:1,task:'fixture_trip',ready:true,reason:'ready',
  phase:'ready_to_submit',command:'/mycli guild claim',progress:2,target:2});
const success='委托交付成功！声望 +1，绿宝石 ×1及额外奖励已存入个人试炼箱。';
const deposit=(more:object={})=>'MC_GUILD_DELIVERY '+JSON.stringify({schemaVersion:1,status:'success',item:'minecraft:apple',
  amount:2,boxes:[{x:0,y:1,z:2}],...more});
const early={text:'公会委托：采集果实，采完交差',at:2000};
function trip(){
  const {r,feed}=fixture();
  feed('已接公会委托：郊外散步 · 1/2 采集果实。亲手采集。',1500);
  feed('[委托] 郊外散步（fixture_trip），共2阶段；奖励。',1501);
  const scope=r.scope(early,none,2000);
  expect(scope).toMatch(/^contract:/);
  return {r,feed,scope};
}
it('retires the accepted stage on the quoted guild cancellation receipt without claiming delivery',()=>{
  const {r,feed,scope}=trip();
  feed('已放弃「郊外散步 · 1/2 采集果实」，本次进度清零；可重新接单。',2400);
  expect(r.scope(early,none,2500)).toBeUndefined();
  expect(r.rejection(early,'done',none,undefined,scope,2500)).toBeTruthy();
});
it('binds the accepted stage title across a stage handoff without fabricating a server run or crediting a box alone',()=>{
  const {r,feed,scope}=trip();
  feed(check,2500);feed('阶段已交付，继续：郊外散步 · 2/2 送水果。按要求交。',2600);
  expect(r.rejection(early,'done',none,undefined,scope,2700)).toBeTruthy();
  feed('正在进行：郊外散步 · 2/2 送水果 [0/2]',2800);
  feed(check,3000);feed(success,3001);feed(deposit(),3002);feed('当前没有在办的委托。',3050);
  expect(r.facts(none,3100)).toMatchObject([{id:'fixture_trip',runId:null,verified:true}]);
  expect(r.rejection(early,'done',none,undefined,scope,3100)).toBeNull();
  expect(r.rejection(early,'done',none,undefined,undefined,3100)).toBeTruthy();
  expect(r.scope(early,none,3100)).toBeUndefined();
});
it('rejects unrelated, stale or incomplete delivery evidence and clears it when the account changes',()=>{
  for(const messages of [[deposit()],[check,deposit()],[success,deposit()],[check,success],
    [check,success,deposit({amount:3})],[check,success,deposit({status:'failed'})],[check,success,deposit({subjectUuid:other})],
    [check,success,deposit({task:'other'})],[check,success,deposit({boxes:[]})],[check,success,'当前没有在办的委托。',deposit()]]){
    const {r,feed,scope}=trip();messages.forEach((s,i)=>feed(s,3000+i));
    expect(r.rejection(early,'done',none,undefined,scope,3100)).toBeTruthy();
  }
  const {r,feed,scope}=trip();
  feed(check,3000);feed(success,3001);feed(deposit(),6001);
  expect(r.rejection(early,'done',none,undefined,scope,6100)).toBeTruthy();
  feed(check,7000);feed(success,7001);feed(deposit(),7002,other);
  expect(r.rejection(early,'done',none,undefined,scope,7100)).toBeTruthy();
});
it('wires admission and identity to trusted world feedback without using public board text to accept an offer',()=>{
  const engine=new QiandengjiEngine({cfg:structuredClone(MYMC_DEFAULTS) as never}) as any;
  const {r}=fixture();
  engine.progressHere=()=>r;engine.bridge={bot:{username:'fixture',player:{uuid:me}}};
  engine.extensionServerFeedback('fixture_lamp 灯台检查 · 测试 [available]');
  expect(engine.extensionGoalAdmission(goal)).toBeTruthy();
  engine.extensionServerFeedback(page([item]));
  expect(engine.extensionGoalAdmission(goal)).toBeNull();
  expect(engine.extensionGoalIdentity(goal)).toBe(engine.extensionGoalScope(goal));
  expect(engine.extensionGoalIdentity(goal)).toMatch(/^contract:/);
});

it('renews a legacy planning key across idle gaps, never the right to settle, and revises a stale slot explicitly',()=>{
  const daily={...item,runId:undefined,acceptedAt:undefined,readOnly:true,taskKey:item.itemId,sourceState:'active',
    phase:'active',remaining:1,submitCommand:'/mycli guild claim',detailsCommand:'/mycli guild status'};
  const plan={text:'完成公会委托「灯台检查」'};
  const {r,feed}=fixture();
  feed(page([daily]),1500);
  const key=r.scope(plan,none,1501)!;
  expect(key).toMatch(/^contract:/);
  for(const t of [150000,390000,840000]){
    expect(r.contractAdmission(plan,t-1)).toBeTruthy();
    feed(page([daily]),t);
    expect(r.contractIdentity(plan,t+10)).toBe(key);
    expect(r.contractAdmission({...plan,evidenceScope:key},t+10)).toBeNull();
    expect(r.rejection(plan,'done',none,undefined,key,t+20)).toBeTruthy();
  }
  feed('已放弃「灯台检查」，本次进度清零；可重新接单。',841000);
  const active={...item,acceptedAt:841100,taskKey:item.itemId+':'+item.runId};
  feed(page([active]),842000);
  const stale={...plan,at:1700,evidenceScope:key};
  expect(r.contractPlanKey(stale,842001)).toBe(r.contractPlanKey(plan,842001));
  expect(r.contractAdmission(stale,842001)).toContain('restartAttempt:true');
  const edit={...stale,restartAttempt:true,target:item.itemId};
  expect(r.contractAdmission(edit,842001)).toBeNull();
  expect(r.scope(edit,none,842001)).toBe(r.scope(plan,none,842001));
  expect(r.scope(edit,none,842001)).not.toBe(key);
  const revised={...edit,restartAttempt:false,evidenceScope:r.scope(edit,none,842001)};
  expect(r.contractAdmission(revised,842002)).toBeNull();
  expect(r.contractAdmission({...revised,evidenceScope:key},842002)).toBeTruthy();
  expect(r.contractAdmission({...revised,evidenceScope:undefined},842002)).toBeTruthy();
  expect(r.rejection(revised,'done',none,undefined,revised.evidenceScope,842002)).toBeTruthy();
  expect(r.scope({...edit,target:'contract:forged'},none,842001)).toBeUndefined();
  expect(r.rejection(plan,'done',none,undefined,key,842001)).toBeTruthy();
});

it('accepts a title-only completion only for the exact verified owner attempt',()=>{
  const {r,feed}=fixture();
  const title={text:'完成公会委托「灯台检查」',at:1600};
  feed(page([item]),1500);
  const scope=r.scope(title,none,1600)!;
  feed(task({runId:item.runId,state:'completed',phase:'completed',progress:1,target:1}),2000);
  expect(r.facts(none,2100).some(x=>x.verified)).toBe(true);
  expect(r.rejection(title,'done',none,undefined,scope,2100)).toBeNull();
  for(const key of [undefined,'contract:wrong'])expect(r.rejection(title,'done',none,undefined,key,2100)).toBeTruthy();
  expect(r.rejection({...title,target:'contract:elsewhere'},'done',none,undefined,scope,2100)).toBeTruthy();
  expect(r.rejection({...title,text:title.text+'并领取奖励'},'done',none,undefined,scope,2100)).toBeTruthy();
});

it('keeps a pending external job across a pause, an expired page or an incomplete journal',()=>{
  const {r,feed}=fixture();feed(page([item]),1500);
  const bound={...goal,slot:4,revision:2,evidenceScope:r.scope(goal,none,1600)!};
  expect(r.contractDropRejection(bound,1700)).toContain('仍在办');
  expect(r.contractDropRejection(goal,1700)).toContain('仍在办');
  expect(r.contractDropRejection({text:'钓鱼'},1700)).toBeNull();
  expect(r.contractReminder([],1700)).toContain('contract:fixture_lamp');
  expect(r.contractReminder([bound],1700)).toBeUndefined();
  expect(r.contractReminder([{...bound,evidenceScope:undefined}],1700)).toContain('#4 v2');
  expect(r.contractDropRejection(bound,122000)).toContain('还未核实');
  const empty={...counts,accepted:0,in_progress:0};
  for(const more of [{pages:2},{counts:{...empty,sourcesPending:1}},{filter:'ready'}]){
    feed(page([],{counts:empty,...more}),122500);
    expect(r.contractDropRejection(bound,122501)).toBeTruthy();
  }
  feed(page([],{counts:empty}),123000);
  expect(r.contractDropRejection(bound,123001)).toBeNull();
  expect(r.contractReminder([],123001)).toBeUndefined();
  expect(r.contractDropRejection(bound,244000)).toBeTruthy();
});
it('can retire a former obligation when another one is confirmed, never treating replacement as a win',()=>{
  const {r,feed}=fixture();feed(page([item]),1500);
  const bound={...goal,evidenceScope:r.scope(goal,none,1600)!};
  feed(page([{...item,sourceId:'new_lamp',itemId:'contract:new_lamp',title:'路灯',runId:'next-run-123',acceptedAt:2030}]),2100);
  expect(r.contractDropRejection(bound,2101)).toBeNull();
  expect(r.contractReminder([],2101)).toContain('contract:new_lamp');
});


it('replays unbound shorthand goals against the correct slot without binding them, even after a reconnect',()=>{
  const {r,feed}=fixture(); feed(page([item]),1500);
  const engine=new QiandengjiEngine({cfg:structuredClone(MYMC_DEFAULTS) as never}) as any;
  engine.progressHere=()=>r;
  engine.rpgProgress=r;
  const original={text:'公会委托「灯台检查」：先登高',target:item.itemId,slot:3,revision:11,evidenceScope:r.scope(goal,none,1600)!};
  const drafts=[1,2,4,5].map((slot,i)=>({text:'委托「灯台检查」：'+['从西边去','从东边去',' 从东边去','从营地登高'][i],
    slot,revision:1,plan:{steps:[{state:'pending'}]}}));
  const list=[drafts[0],original,...drafts.slice(1)];
  engine.goalTable=()=>({list});
  const before=JSON.stringify(list);
  for(const draft of drafts){
    expect(engine.extensionGoalAdmission(draft,[original])).toContain('#3 v11');
    expect(engine.extensionGoalRejection(draft,'done')).toContain('#3 v11');
    expect(engine.extensionGoalRejection(draft,'milestone','领取奖励')).toContain('#3 v11');
    expect(r.scope(draft,none,1700)).toBeUndefined();
    expect(r.contractAdmission(draft,1800)).toContain(item.itemId);
    expect(r.rejection(draft,'done',none,undefined,undefined,1800)).toBeTruthy();
    expect(r.contractDropRejection(draft,1800)).toBeNull();
  }
  expect(duplicateContractAdvice(list)).toContain('#1 v1、#2 v1、#4 v1、#5 v1');
  const bare={...drafts[0],text:'灯台检查：从东边观察'};
  expect(engine.extensionGoalAdmission(bare,[original])).toContain('#3 v11');
  expect(engine.extensionGoalRejection(bare,'done')).toContain('#3 v11');
  expect(duplicateContractAdvice([bare,original])).toContain('#1 v1');
  expect(r.contractAdmission(bare,1800)).toContain(item.itemId);
  expect(r.scope(bare,none,1800)).toBeUndefined();
  for(const text of ['灯台检查二期：登高','顺便灯台检查：登高','不做灯台检查：登高','灯台检查：村民委托','灯台检查'])
    expect(matchingContractSlot({text},[original])).toBeUndefined();
  expect(r.contractReminder(list,1800)).toBeUndefined();
  expect(r.contractReminder(drafts,1800)).not.toContain('#1 v1');
  expect(duplicateContractAdvice([original,{...drafts[0],revision:2},{...drafts[1],progress:{current:1}},
    {...drafts[2],plan:{steps:[{state:'verified'}]}},{...drafts[3],signAnchor:{}}])).toBeUndefined();
  expect(r.contractDropRejection(original,1800)).toContain('仍在办');
  expect(r.contractAdmission(original,1800)).toBeNull();
  expect(JSON.stringify(list)).toBe(before);
});
it('never equates titles across private jobs, independent builds, conflicting IDs or submission attempts',()=>{
  const {r,feed}=fixture(); feed(page([item]),1500);
  const bound={slot:2,text:'公会委托「灯台检查」',target:item.itemId,evidenceScope:r.scope(goal,none,1600)!};
  const draft={text:'委托「灯台检查」：路上观察'};
  const other={...draft,text:'委托「灯台检查二期」：继续观察'};
  for(const candidate of [other,{text:'村民'+draft.text},{text:'玩家'+draft.text},{text:'托管'+draft.text},
    {text:'村庄'+draft.text},{text:'不做'+draft.text},{text:'记录'+draft.text},{text:draft.text+' 玩家委托'},
    {...draft,kind:'commission'},{...draft,projectId:'house'},{...draft,siteId:'site'},{...draft,structureId:'bridge'},
    {...draft,blueprint:'house'},{...draft,evidenceScope:'trial:abc'},{...draft,target:'contract:other'}])
    expect(matchingContractSlot(candidate,[bound])).toBeUndefined();
  expect(unboundContractTitle({text:'委托《灯台检查》'})).toBe('灯台检查');
  expect(matchingContractSlot(draft,[])).toBeUndefined();
  expect(matchingContractSlot(draft,[bound,{...bound,slot:4}])).toBeUndefined();
  expect(matchingContractSlot(draft,[{...bound,evidenceScope:undefined}])).toBeUndefined();
  expect(r.scope({text:'公会'+other.text},none,1700)).toBeUndefined();
  expect(r.scope({text:'公会'+draft.text,target:'contract:other'},none,1700)).toBeUndefined();
  expect(r.contractAdmission(other,1800)).toBeNull();
});

const job={...item,itemId:'contract:tm_fixture',sourceId:'tm_fixture',title:'城镇巡查 · 2/2 灯台检查'};
const plan={slot:4,revision:3,text:'灯台检查委托推进：观察山地，不靠村庄垫柱达标。',status:'blocked'};
const short={...plan,slot:2,target:job.sourceId,text:plan.text+'完成后/mycli guild claim领取奖励。'};
const stageDraft={...plan, text:'灯台检查委托 2/2 灯台检查，进度0/1。先探路。'};
it('only recognizes anchored, self-consistent stage labels and keeps unrelated errands independent',()=>{
  const {r,feed}=fixture();feed(page([job]),1500);
  const key=r.contractPlanKey(short,1600);
  expect(key).toMatch(/^contract:/);
  for(const text of ['灯台检查委托 2/2 灯台检查，进度0/1。','灯台检查委托 1/3 灯台检查']){
    expect(r.contractPlanKey({text},1600)).toBe(key);
    expect(r.scope({text},none,1600)).toBeUndefined();
  }
  for(const text of ['灯台检查探路记录','灯台检查委托 2/2 灯台检查站','灯台检查委托 2/2 其他检查',
    '玩家委托 2/2 玩家','灯台检查委托 3/2 灯台检查','灯台检查委托 0/2 灯台检查',
    '灯台检查委托 2/2 灯台检查，@friend 一起玩','灯台检查委托 2/2 灯台检查，tm_other']){
    expect(r.contractPlanKey({text},1600)).toBeUndefined();
  }
  expect(r.contractPlanKey({...stageDraft,target:'tm_other'},1600)).toBeUndefined();
});
it('links shorthand only for planning, never treating the stage label or a claim command as completion',()=>{
  const {r,feed}=fixture(); feed(page([job]),1500);
  const verified={...plan,target:job.itemId,restartAttempt:true};
  const key=r.scope(verified,none,1600);
  expect(key).toMatch(/^contract:/);
  expect(r.contractAdmission(verified,1600)).toBeNull();
  for(const draft of [plan,short,stageDraft,{...short,text:'查验后 /mycli guild claim'}]){
    expect(r.contractPlanKey(draft,1600)).toBe(key);
    expect(r.contractIdentity(draft,1600)).toBeUndefined();
    expect(r.scope({...draft,restartAttempt:true},none,1600)).toBeUndefined();
    expect(r.contractAdmission(draft,1600)).toContain(job.itemId);
    expect(r.rejection(draft,'milestone',none,'已到 2/2',undefined,1600)).toBeTruthy();
    expect(r.rejection(draft,'done',none,undefined,undefined,1600)).toBeTruthy();
    expect(r.contractReminder([draft],1600)).toContain('#'+draft.slot+' v3');
    expect(r.contractReminder([draft],1600)).not.toContain('缺这项');
  }
  expect(r.rejection(verified,'done',none,undefined,key,1600)).toBeTruthy();
  expect(r.contractReminder([plan,short],1600)).toContain('多条');
  expect(r.contractReminder([{...verified,evidenceScope:key},short],1600)??'').not.toContain('草稿');
});
it('sends a canonical add back to the blocked source slot but permits a checked revision',()=>{
  const {r,feed}=fixture(),now=Date.now();
  feed(page([job]),now-10);
  const engine=new QiandengjiEngine({cfg:structuredClone(MYMC_DEFAULTS) as never}) as any;
  engine.progressHere=()=>r;
  engine.rpgProgress=r;
  const bound={text:'领取并完成公会委托',target:job.itemId};
  expect(engine.extensionGoalIdentity(short)).toMatch(/^contract:/);
  expect(engine.extensionGoalIdentity(bound)).toBe(engine.extensionGoalIdentity(short));
  expect(engine.extensionGoalAdmission(short,[])).toContain(job.itemId);
  expect(engine.extensionGoalAdmission({...bound,restartAttempt:true},[])).toBeNull();
  engine.progressHere=()=>undefined;
  expect(engine.extensionGoalRejection(short,'done')).toContain('未连接');
});
it('uses the bound slot even if its current text no longer names the stage',()=>{
  const {r,feed}=fixture(),now=Date.now();
  feed(page([job]),now-10);
  const engine=new QiandengjiEngine({cfg:structuredClone(MYMC_DEFAULTS) as never}) as any;
  engine.progressHere=()=>r;
  const target=job.itemId, key=r.scope({target,text:'公会委托'},none,now)!;
  const bound={slot:1,revision:9,target,text:'补充装备后继续探路',evidenceScope:key};
  const owners=[bound,short], before=JSON.stringify(owners);
  const hint=engine.extensionGoalAdmission(stageDraft,owners);
  expect(hint).toContain('#1 v9');
  expect(hint).not.toContain('restartAttempt:true');
  expect(r.contractPlanKey(stageDraft,now)).toBe(key);
  expect(r.scope(stageDraft,none,now)).toBeUndefined();
  expect(r.rejection(stageDraft,'done',none,undefined,undefined,now)).toBeTruthy();
  expect(JSON.stringify(owners)).toBe(before);
  const unrelated={...bound,evidenceScope:'contract:'+'e'.repeat(64)};
  expect(engine.extensionGoalAdmission(stageDraft,[unrelated])).not.toContain('#1 v9');
  expect(engine.extensionGoalAdmission({...stageDraft,text:'灯台检查委托 2/2 灯台检查，tm_other'},owners)).not.toContain('#1 v9');
  const ambiguous=engine.extensionGoalAdmission(stageDraft,[bound,{...bound,slot:5}]);
  expect(ambiguous).toContain('多个');
  expect(ambiguous).not.toContain('restartAttempt:true');
});
it('distinguishes same-attempt edits from a verified new run',()=>{
  const {r,feed}=fixture();feed(page([job]),1500);
  const bound={text:'公会委托',target:job.itemId};
  const evidenceScope=r.scope(bound,none,1600)!;
  expect(r.contractAdmission({...bound,evidenceScope},1600)).toBeNull();
  expect(r.contractAdmission({...bound,evidenceScope,restartAttempt:true},1600)).toContain('不传 restartAttempt');
  expect(r.contractAdmission({...bound,restartAttempt:true},1600)).toBeNull();
  expect(r.contractAdmission({...bound,evidenceScope:'contract:'+'b'.repeat(64),restartAttempt:true},1600)).toBeNull();
});
it('requires a current personal source and matching IDs to locate an old unbound slot',()=>{
  const {r,feed}=fixture();
  feed(page([job]),1400,other);
  expect(r.contractPlanKey(short,1500)).toBeUndefined();
  feed(page([job]),1600);
  for(const draft of [{...short,target:'tm_other'},{...short,text:short.text+' tm_other'},
    {...short,text:'灯台检查二期委托推进：实测'}]){
    expect(r.contractPlanKey(draft,1700)).toBeUndefined();
    expect(r.contractAdmission(draft,1700)).not.toContain(job.itemId);
  }
  expect(r.contractPlanKey(short,1700)).toBeTruthy();
  expect(r.contractPlanKey(short,124000)).toBeUndefined();
  expect(r.rejection(short,'done',none,undefined,undefined,124000)).toBeTruthy();
  r.bind('minecraft:the_nether');
  expect(r.contractPlanKey(short,1700)).toBeUndefined();
});
it('excludes personal, villager and construction plans from source aliasing',()=>{
  for(const draft of [{...plan,kind:'build'},{...plan,projectId:'demo'},{...short,siteId:'test'},
    {...plan,text:'灯台检查委托推进：玩家委托'},{...plan,text:'村民委托推进：灯台检查'},
    {...plan,text:'私人委托推进：灯台检查'},{...plan,text:'灯台检查委托推进：@someone'},
    {...plan,text:'灯台检查：去村庄问路'},{...plan,target:'vq_job'},{...plan,target:'minecraft:lantern'}]){
    expect(guildDraft(draft)).toBeUndefined();
  }
});
it('keeps unbound wait variants linked to just the same board, exercise and floor without claiming participation',()=>{
  const bound={slot:3,revision:7,text:'试炼塔第2层结伴练习共同过关委托，需两位队员一起通关第2层',
    kind:'guild',target:'contract:tm_companion_trial',evidenceScope:'contract:'+'c'.repeat(64)};
  const drafts=['等队友Guest到试炼平台，组队开场结伴练习通关第2层',
    '在试炼平台等 Guest 到场，组队开场结伴练习通关第 2 层'].map((text,i)=>({
      slot:i+1,text,plan:{steps:[{state:'pending'}]}}));
  const goals=[bound,...drafts],before=structuredClone(goals);
  const w=Object.assign(Object.create(QiandengjiEngine.prototype),{goalTable:()=>({list:goals})});
  for(const draft of drafts){
    expect(matchingContractSlot(draft,goals)).toBe(bound);
    expect(w.extensionGoalAdmission(draft,[bound])).toContain('#3 v7');
    expect(w.extensionGoalRejection(draft,'milestone')).toContain('未绑定');
    expect(matchingContractSlot(draft,[bound,{...bound,slot:4}])).toBeUndefined();
    expect(matchingContractSlot(draft,[{...bound,evidenceScope:undefined}])).toBeUndefined();
    expect(matchingContractSlot(draft,[{...bound,target:'contract:other'}])).toBeUndefined();
  }
  const d=drafts[0],text=d.text;
  for(const candidate of [{...d,kind:'social'},{...d,target:'Guest'},{...d,text:text.replace('2','3')},
    {...d,text:text.replace('结伴练习','开场热身')},{...d,text:text+'和第3层'},
    {...d,text:'私人约定，'+text},{...d,text:'下一场'+text},{...d,text:'村民委托'+text}]){
    expect(matchingContractSlot(candidate,goals)).toBeUndefined();
  }
  expect(duplicateContractAdvice(goals)).toContain('#1 v1、#2 v1');
  expect(goals).toEqual(before);
});

it('keeps inventory acquisition separate from a duplicate completion goal under any slot order',()=>{
  const bound={slot:5,target:'contract:trader_supply:proof-one',text:'在办公会单',revision:5,
    evidenceScope:'contract:'+'b'.repeat(64),status:'paused'};
  for(const candidate of [
    {text:'完成收购单第二笔：向第二位不同职业村民出售物资。'},
    {text:'补足村庄收购单第二笔。先查价格。',target:'山地商人'},
    {text:'村庄收购单第二笔：换个职业出售。'},
  ]){
    for(const target of [bound.target,'contract:trader_supply']){
      const owner={...bound,target};
      expect(matchingContractSlot(candidate,[owner])).toBe(owner);
      expect(matchingContractSlot(candidate,[owner,{...owner,slot:4}])).toBeUndefined();
      expect(matchingContractSlot(candidate,[{...owner,evidenceScope:undefined}])).toBeUndefined();
      expect(matchingContractSlot(candidate,[{...owner,target:'contract:trader_supply_copy'}])).toBeUndefined();
      for(const diff of [{text:candidate.text+'私人委托'},{target:'vq_0011223344556677'},{target:'s-00112233'},
        {kind:'build'},{projectId:'other'},{blueprint:'build'},{evidenceScope:'different'}])
        expect(matchingContractSlot({...candidate,...diff},[owner])).toBeUndefined();
    }
  }
  for(const text of ['补足收购单第二笔所需小麦：先找食物','准备材料推进收购单第二笔：钓鱼','维护自家麦田并保证随身小麦','完成收购单第二笔：玩家委托收购'])
    expect(matchingContractSlot({text},[bound])).toBeUndefined();
});

it('holds the old slot while a fresh owner journal has an exclusive, different attempt',()=>{
  const {r,feed}=fixture();
  const old={text:'旧任务',target:'contract:db_20260101_desk',evidenceScope:attemptScope(world,'contract','db_20260101_desk','old')};
  const same={text:'本人在办',target:'contract:fixture_lamp',evidenceScope:attemptScope(world,'contract',item.sourceId,item.runId)};
  expect(r.otherAssignment(old,me,world,1400)).toBeUndefined();
  feed(page([item]),1500);
  expect(r.otherAssignment(old,me,world,1600)).toContain('不补做');
  expect(r.guildClaimHold(me,world,1600,'db_20260101_desk')).toContain('未发交付');
  expect(r.guildClaimHold(me,world,1600,'fixture_lamp')).toBeUndefined();
  expect(r.otherAssignment(same,me,world,1600)).toBeUndefined();
  expect(r.otherAssignment({...old,target:undefined},me,world,1600)).toBeUndefined();
  expect(r.otherAssignment({...old,evidenceScope:undefined},me,world,1600)).toBeUndefined();
  expect(r.otherAssignment(old,me,'nether',1600)).toBeUndefined();
  expect(r.otherAssignment(old,other,world,1600)).toBeUndefined();
  expect(r.otherAssignment(old,me,world,130000)).toBeUndefined();
  expect(r.guildClaimHold(me,world,130000,'db_20260101_desk')).toBeUndefined();
});

it('recognizes guild and journal submissions for the same attempt without conflating exam and village actions',()=>{
  const {r,feed}=fixture();
  feed(page([item]),1500);
  for(const cmd of ['/mycli journal submit contract:db_20260101_lamp','/mycli guild claim db_20260101_lamp --json',
      '/agentfriend:mycli guild submit db_20260101_lamp','/mycli journal submit contract:fixture_lamp:other']){
    const ref=submissionRef(cmd)!;
    expect(r.guildClaimHold(me,world,1600,ref.id,ref.run)).toContain('未发交付');
  }
  expect(submissionRef('/mycli guild claim --json')).toEqual({});
  expect(submissionRef('/mycli journal submit contract:fixture_lamp:first-run-123')).toEqual({id:'fixture_lamp',run:'first-run-123'});
  for(const cmd of ['/mycli guild village submit','/mycli journal submit exam:test','/mycli journal mine','/mycli guild claim --help'])
    expect(submissionRef(cmd)).toBeUndefined();
});

it('hypsometry hints require a current personal attempt in an eligible world, not a title or a stale card',()=>{
  const {r,feed}=fixture(),id='tm_hill_walk';
  const summit={...item,itemId:'contract:'+id,sourceId:id};
  const binding={text:'目标',target:'contract:'+id,evidenceScope:attemptScope(world,'contract',id,summit.runId)};
  expect(r.elevationAim([binding],me,world,1300)).toBeUndefined();
  feed(page([summit]),1500);
  expect(r.elevationAim([binding],me,world,1600)?.minimumY).toBe(120);
  expect(r.elevationAim([{...binding,status:'blocked'}],me,world,1600)?.minimumY).toBe(120);
  expect(r.elevationAim([{...binding,status:'paused'}],me,world,1600)).toBeUndefined();
  expect(r.elevationAim([{...binding,evidenceScope:undefined}],me,world,1600)).toBeUndefined();
  expect(r.elevationAim([binding],other,world,1600)).toBeUndefined();
  expect(r.elevationAim([binding],me,'elsewhere',1600)).toBeUndefined();
  expect(r.elevationAim([binding],me,world,150_000)).toBeUndefined();
  feed(page([item]),2500);
  expect(r.elevationAim([binding],me,world,2700)).toBeUndefined();
});

const handIn = (patch:object={})=>JSON.stringify({
  type:'MC_MARKET_STATUS',schemaVersion:1,phase:'perform_action',task:item.sourceId,
  nextAction:'将 COD 备在本人随身背包，再用 /mycli guild claim 主动交付；普通材料和特色物品按原物品规则区分。需要补给先查看公会公共箱。',
  command:'/mycli guild status',nextCommand:'/mycli guild status',progress:0,target:3,remaining:3,...patch
});

it('distinguishes an active hand-in from three catches, and expires on phase, login or attempt change',()=>{
  const {r,feed}=fixture();
  feed(handIn(),1300);
  expect(r.ordinaryDelivery(me,world,1350)).toBeUndefined();
  feed(page([item]),1400);
  for(const patch of [{task:'some_other_order'},{playerUuid:other},{runId:'unrelated-run'},{worldKey:'minecraft:other'},
    {nextAction:'亲自钓三条鱼'},{nextAction:'将 COD 备在本人随身背包，再用 /mycli guild claim 主动交付；发给其他人。'},
    {target:0},{remaining:2},{progress:4}]) {
    feed(handIn(patch),1500);
    expect(r.ordinaryDelivery(me,world,1510)).toBeUndefined();
  }
  feed(handIn(),1600);
  expect(r.guildSupply(me,world,1650)).toEqual({item:'cod',need:3});
  expect(r.ordinaryDelivery(other,world,1650)).toBeUndefined();
  expect(r.ordinaryDelivery(me,'minecraft:elsewhere',1650)).toBeUndefined();
  expect(r.ordinaryDelivery(me,world,130000)).toBeUndefined();
  feed('阶段已交付，继续：灯台检查 · 3/3 点亮。',1700);
  expect(r.ordinaryDelivery(me,world,1710)).toBeUndefined();
  feed(handIn(),1800);
  feed(page([{...item,runId:'second-run-222',acceptedAt:1870}]),1900);
  expect(r.ordinaryDelivery(me,world,1910)).toBeUndefined();
  r.reset();
  expect(r.ordinaryDelivery(me,world,2000)).toBeUndefined();
});

it('preflights a stow-then-claim batch and rechecks actual variants after a new acquisition',()=>{
  const {r,feed}=fixture(),now=Date.now()-400;
  feed(page([{...item,stage:2,stages:2}]),now);
  const ref=submissionRef('/mycli journal submit contract:fixture_lamp:first-run-123:stage_1');
  expect(ref).toEqual({id:item.sourceId,run:item.runId,stage:1});
  expect(r.guildClaimHold(me,world,now+1,item.sourceId,item.runId,1)).toContain('第 2 阶段');
  expect(r.guildClaimHold(me,world,now+1,item.sourceId,item.runId,2)).toBeUndefined();
  feed(handIn({type:'MC_MARKET_CHECK',ready:false,reason:'action_progress_incomplete'}),now+50);
  const e=new QiandengjiEngine({cfg:structuredClone(MYMC_DEFAULTS) as never}) as any;
  e.rpgProgress=r;
  e.housingViewer=()=>({ownerUuid:me,worldKey:world});
  const slots=Array(46).fill(null);
  const cod={name:'cod',count:1,components:[],componentMap:new Map()};
  slots[45]={...cod,count:8}; // offhand
  slots[36]=cod;
  slots[13]={...cod,components:[{type:'custom_data'}]};
  slots[14]={...cod,componentMap:new Map([['custom_name',{data:'trophy'}]])};
  slots[15]={...cod,nbt:{tag:'named'}};
  Object.defineProperty(e,'bridge',{value:{bot:{inventory:{slots}}},configurable:true});
  const claim={skill:'chat',text:'/mycli guild claim'};
  expect(e.deliveryCheck(now+100)).toMatchObject({counts:{plain:0,bar:1,custom:3}});
  expect(e.extensionEligibleStock(now+100).get('cod')).toBe(1);
  const rule=e.extensionTransferRule(now+100);
  expect(rule).toMatchObject({item:'cod',need:3,mainOnly:false});
  expect(rule.accepts(cod)).toBe(true);
  for (const item of [slots[13],slots[14],slots[15],{...cod,removedComponents:['lore']}])
    expect(rule.accepts(item)).toBe(false);
  expect(e.extensionTransferRule(now+121_000)).toBeUndefined();
  e.housingViewer=()=>({ownerUuid:me,worldKey:'minecraft:elsewhere'});
  expect(e.extensionTransferRule(now+100)).toBeUndefined();
  e.housingViewer=()=>({ownerUuid:me,worldKey:world});
  expect(e.extensionEligibleStock(now+121_000)).toBeUndefined();
  expect(e.extensionCommandAdmission(claim.text)).toContain('特殊 3 不计');
  expect(e.extensionAdmission([{skill:'stow',item:'cod',count:3},claim])).toContain('整单未执行');
  // Player storage spans 9..44. Do not leave qualifying items behind
  // or ask for a redundant slot move when the last item is on the bar.
  slots[10]={...cod,count:2};
  expect(e.deliveryCheck(Date.now()).hint).toContain('3/3（含快捷栏 1）');
  expect(e.deliveryCheck(Date.now()).hint).toContain('单独用');
  expect(e.extensionEligibleStock(Date.now()).get('cod')).toBe(3);
  expect(e.extensionCommandAdmission(claim.text)).toBeFalsy();
  expect(e.extensionAdmission([{skill:'stow',item:'sand',count:3},claim])).toBeFalsy();
  slots[10]=null;
  slots[44]={...cod,count:2};
  expect(e.extensionEligibleStock(Date.now()).get('cod')).toBe(3);
  expect(e.extensionCommandAdmission(claim.text)).toBeFalsy();
  slots[44]=null;
  expect(e.extensionCommandAdmission(claim.text)).toContain('未发交付');
});

it('uses a fresh personal journey for terrain only when a pre-reconnect slot still carries a provisional key',()=>{
  const {r,feed}=fixture(),id='tm_hill_walk';
  const next={...item,itemId:'contract:'+id,sourceId:id,runId:'real-run-after-accept'};
  const old={slot:5,revision:4,text:'计划',status:'active',target:'contract:'+id,
    evidenceScope:attemptScope(world,'contract',id,'accept-1400')};
  const advice=(change:object={},t=1600)=>r.terrainAim([{...old,...change}],me,world,t);
  expect(advice()).toBeUndefined();
  feed(page([next],{storageUncertain:true}),1450);
  expect(advice({},1455)).toBeUndefined();
  feed(page([next],{storageUncertain:false}),1500);
  expect(r.elevationAim([old],me,world,1600)).toBeUndefined();
  expect(advice()?.minimumY).toBe(120);
  expect(r.contractReminder([old],1600)).toContain('restartAttempt:true');
  expect(r.contractAdmission(old,1600)).toContain('场次已失效');
  expect(r.activeContractGoal([old],me,world,1600)).toBeUndefined();
  expect(r.rejection(old,'done',none,undefined,old.evidenceScope,1600)).toBeTruthy();
  expect(r.scope({...old,restartAttempt:true},none,1600)).toBe(attemptScope(world,'contract',id,next.runId));
  for(const change of [{status:'paused'},{status:'blocked'},{target:old.target+'@other-run'},{target:'different'},
    {evidenceScope:undefined},{recheckHold:true}])expect(advice(change)).toBeUndefined();
  expect(r.terrainAim([old,{...old,slot:2}],me,world,1600)).toBeUndefined();
  expect(r.terrainAim([old],other,world,1600)).toBeUndefined();
  expect(r.terrainAim([old],me,'minecraft:world_new',1600)).toBeUndefined();
  expect(advice({},150000)).toBeUndefined();
  feed(page([next],{filter:'all',storageUncertain:false}),1700);
  expect(advice({},1800)).toBeUndefined();
  feed(page([{...next,journalState:'ready_to_turn_in'}],{storageUncertain:false}),1900);
  expect(advice({},2000)).toBeUndefined();
  expect(old.evidenceScope).toBe(attemptScope(world,'contract',id,'accept-1400'));
});

it('repairs a lost target only as a same-board hint and never as permission to finish',()=>{
  const {r,feed}=fixture();
  const stale={slot:4,revision:3,text:'灯台检查：登上平台',target:'灯台检查',status:'blocked',recheckHold:true,
    evidenceScope:attemptScope(world,'contract',item.sourceId,'prior-run')};
  const canonical={text:'查验灯台',target:'contract:fixture_lamp'};
  expect(r.contractReminder([stale],1400)).toBeUndefined();
  expect(r.rejection(stale,'done',none,undefined,stale.evidenceScope,1400)).toBeTruthy();
  feed(page([item]),1500);
  const hint=r.contractReminder([stale],1600);
  expect(hint).toContain('#4 v3');
  expect(hint).toContain('target:"contract:fixture_lamp"');
  expect(hint).toContain('restartAttempt:true');
  expect(hint).not.toContain('缺这项');
  expect(r.contractAdmission(canonical,1600,[stale])).toContain('#4 v3');
  expect(r.contractAdmission({...canonical,restartAttempt:true,evidenceScope:stale.evidenceScope},1600)).toBeNull();
  expect(r.activeContractGoal([stale],me,world,1600)).toBeUndefined();
  expect(r.rejection(stale,'milestone',none,'已完成',stale.evidenceScope,1600)).toBeTruthy();
  expect(r.rejection(stale,'done',none,undefined,stale.evidenceScope,1600)).toBeTruthy();
  const valid={...stale,evidenceScope:attemptScope(world,'contract',item.sourceId,item.runId)};
  expect(r.contractReminder([valid],1600)).toContain('target:"contract:fixture_lamp"');
  expect(r.contractReminder([valid],1600)).not.toContain('restartAttempt:true');
  expect(r.contractReminder([stale,{...stale,slot:7}],1600)).toContain('多条');
  expect(r.contractReminder([stale],121501)).toBeUndefined();
  r.bind('minecraft:other');
  expect(r.contractReminder([stale],1650)).toBeUndefined();
});

it('does not fold unrelated requests, partial titles, unbound notes or other references into a guild job',()=>{
  const {r,feed}=fixture();
  feed(page([item]),1500);
  const stale={slot:4,text:'灯台检查：登上平台',target:'灯台检查',evidenceScope:attemptScope(world,'contract',item.sourceId,'prior-run')};
  for(const patch of [{evidenceScope:'contract:oops'},{evidenceScope:undefined},{evidenceScope:attemptScope(world,'exam','fixture','prior')},
    {text:'灯台检查：玩家委托'},{text:'灯台检查：村民委托'},{text:'灯台检查：另一个 tm_unrelated'},
    {text:'其他目标：灯台检查'},{target:'灯台'},{projectId:'separate'},{kind:'build'}]){
    const separate={...stale,...patch};
    expect(r.contractReminder([separate],1600)).not.toContain('#4');
    expect(r.contractAdmission({text:'查验灯台',target:'contract:fixture_lamp'},1600,[separate])).toBeNull();
  }
});

it('keeps the journal reference when a plan revision is only changing a display title',()=>{
  const {r}=fixture();
  const bound={text:'检查',target:'contract:fixture_lamp',evidenceScope:attemptScope(world,'contract',item.sourceId,item.runId)};
  const engine=new QiandengjiEngine({cfg:structuredClone(MYMC_DEFAULTS) as never}) as any;
  engine.rpgProgress=r;
  engine.goalTable=()=>({list:[{...bound,slot:4,revision:3}]});
  let denied=0;
  for(const target of [null,'灯台检查','查看灯台的情况','']){
    const revise={slot:4,expectedRevision:3,text:'灯台检查：登上平台',target};
    expect(engine.setGoal({revise},()=>denied++)).toContain('target');
  }
  expect(denied).toBe(4);
  expect(r.revisionConflict(bound,{text:'更换路线'})).toBe(false);
  expect(r.revisionConflict(bound,{text:'更换路线',target:bound.target})).toBe(false);
  expect(r.revisionConflict({...bound,evidenceScope:undefined},{text:'行走',target:'平台'})).toBe(false);
});

it('keeps the exact personal attempt when a journal command in prose names the new stage',()=>{
  const {r,feed}=fixture();
  const key='contract:'+item.sourceId+':'+item.runId;
  const raw={...goal,text:'交付公会委托「灯台检查」',target:'contract:'+item.sourceId};
  feed(page([{...item,stage:1,stages:2,taskKey:key}]),1500);
  const evidenceScope=r.scope(raw,none,1600);
  expect(evidenceScope).toMatch(/^contract:/u);
  const next={...raw,evidenceScope,text:raw.text+'第二阶段，交付 '+key+':stage_2。'};
  expect(r.contractAdmission(next,1600)).toContain('第 1 阶段');
  feed(page([{...item,title:item.title+' · 2/2 点亮夜路',stage:2,stages:2,taskKey:key,progress:3,target:4}]),1800);
  expect(r.contractAdmission(next,1900)).toBeNull();
  expect(r.scope(next,none,1900)).toBe(evidenceScope);
  expect(r.rejection(next,'done',none,undefined,evidenceScope,1900)).toBeTruthy();
  expect(r.guildClaimHold(me,world,1900,item.sourceId,item.runId,1)).toContain('第 2 阶段');
  expect(r.contractAdmission({...next,target:key+':stage_2'},1900)).toBeTruthy();
  for(const ref of [key+':stage_0',key+':stage_1',key+':stage_2:stage_2',key+':extra',
    key.replace(item.runId,'other-run-123')+':stage_2',key.replace(item.sourceId,'other')+':stage_2']){
    expect(r.contractAdmission({...next,text:raw.text+' '+ref},1900)).toBeTruthy();
  }
});

it('limits a light placement cue to the verified unfinished personal stage, including blocked work',()=>{
  const {r,feed}=fixture();
  const id='tm_lantern_evening',target='contract:'+id;
  const entry={...item,sourceId:id,itemId:target,title:'点灯',stage:2,stages:2,progress:3,target:4,taskKey:target+':'+item.runId};
  const raw={...goal,text:'交付公会委托「点灯」',target};
  feed(page([entry],{storageUncertain:false}),1500);
  const live={...raw,evidenceScope:r.scope(raw,none,1600),status:'active'};
  const available=(edit:object={},now=1600)=>r.needsStandingLight([{...live,...edit}],me,world,now);
  expect(available()).toBe(true);
  expect(available({status:'blocked'})).toBe(true);
  for(const edit of [{status:'paused'},{evidenceScope:'contract:'+'0'.repeat(64)},{recheckHold:true},{target:'other'}]){
    expect(available(edit)).toBe(false);
  }
  expect(r.needsStandingLight([live,live],me,world,1600)).toBe(false);
  expect(r.needsStandingLight([live],other,world,1600)).toBe(false);
  expect(r.needsStandingLight([live],me,'minecraft:world_new',1600)).toBe(false);
  expect(available({},121501)).toBe(false);
  feed(page([{...entry,progress:4}],{storageUncertain:false}),1900);
  expect(available({},2000)).toBe(false);
  feed(page([{...entry,stage:1}],{storageUncertain:false}),2100);
  expect(available({},2200)).toBe(false);
});

const deliveryRequirement={itemId:'minecraft:stone_bricks',quantity:24,progress:7,remaining:17,inventory:'player_storage',plainOnly:true};
const deliveryRow={...item,readOnly:true,taskKey:item.itemId+':'+item.runId,sourceState:'active',phase:'active',target:24,
  progress:7,remaining:17,deliveryRequirement};
const personalPage=(row:object=deliveryRow,extra={})=>page([row],{storageUncertain:false,...extra});
it('binds a material requirement to a single self journal attempt and expires it on replacement',()=>{
  const {r,feed}=fixture();
  feed(personalPage(),1300);
  expect(r.deliveryDemand(me,world,1301)).toEqual({item:'stone_bricks',need:24,taskKey:deliveryRow.taskKey});
  expect(r.deliveryDemand(other,world,1301)).toBeUndefined();
  expect(r.deliveryDemand(me,'minecraft:other',1301)).toBeUndefined();
  expect(r.deliveryDemand(me,world,121301)).toBeUndefined();
  feed(personalPage({...deliveryRow,deliveryRequirement:undefined}),1800);
  expect(r.deliveryDemand(me,world,1801)).toBeUndefined();
  feed(personalPage(),2000);
  feed(personalPage({...deliveryRow,runId:'other-run',taskKey:item.itemId+':other-run',deliveryRequirement:undefined}),2200);
  expect(r.ordinaryDelivery(me,world,2201)).toBeUndefined();
  feed(personalPage(),2400);
  r.bind('minecraft:other');
  expect(r.ordinaryDelivery(me,world,2500)).toBeUndefined();
});
it('never turns stale, public, partial or inconsistent requirements into stock reservations',()=>{
  const bad=(x:object)=>({deliveryRequirement:{...deliveryRequirement,...x}});
  for(const patch of [bad({itemId:'mod:stone_bricks'}),bad({plainOnly:false}),bad({quantity:23}),bad({progress:0}),
    bad({remaining:0}),bad({inventory:'stash'}),bad({itemId:'minecraft:stone bricks'}),bad({itemId:'minecraft:air'}),
    {readOnly:false},{available:false},{blockedBy:'hold'},{subjectUuid:other},{worldKey:'minecraft:elsewhere'},
    {taskKey:'mismatched'},{taskKey:undefined},{journalState:'ready_to_claim'}, {state:'paused'}]){
    const {r,feed}=fixture();
    feed(personalPage({...deliveryRow,...patch}),1400);
    expect(r.ordinaryDelivery(me,world,1500),JSON.stringify(patch)).toBeUndefined();
  }
  for(const extra of [{storageUncertain:true},{filter:'all'},{filter:'available'},{readOnly:false},{subjectUuid:other},
    {observedAt:1},{counts:{...counts,sourcesPending:1}}]){
    const {r,feed}=fixture();
    feed(personalPage(deliveryRow,extra),130_000);
    expect(r.ordinaryDelivery(me,world,130_100),JSON.stringify(extra)).toBeUndefined();
  }
});
// Native professions may be temporarily offline while the guild source
// has already returned a fully identified personal delivery.
const nativePending={itemId:'native_task:unavailable',group:'guild',sourceSystem:'native_task',
  sourceId:'unavailable',journalState:'source_unavailable',state:'unavailable',available:false,
  readOnly:true,nextCommand:'/mycli tasks status'};
const alongsidePending=(patch:object={},row:object=nativePending,delivery:object=deliveryRow)=>
  page([delivery,row],{storageUncertain:false,total:2,counts:{...counts,sourcesPending:1},...patch});
it('retains the positive delivery proof when only professions are unavailable',()=>{
  const {r,feed}=fixture();
  feed(alongsidePending(),1400);
  expect(r.ordinaryDelivery(me,world,1500)).toEqual({item:'stone_bricks',need:24});
  expect(r.deliveryDemand(me,world,1500)?.taskKey).toBe(deliveryRow.taskKey);
  expect(r.ordinaryDelivery(other,world,1500)).toBeUndefined();
  expect(r.ordinaryDelivery(me,'minecraft:other',1500)).toBeUndefined();
  feed(alongsidePending({},{...nativePending},{...deliveryRow,deliveryRequirement:undefined}),1800);
  expect(r.ordinaryDelivery(me,world,1900)).toBeUndefined();
});
it('keeps a pending source isolated from missing, incomplete, stale or ambiguous donation records',()=>{
  for (const raw of [
    alongsidePending({total:3}),alongsidePending({pages:2}),alongsidePending({storageUncertain:true}),
    alongsidePending({counts:{...counts,sourcesPending:2}}),
    alongsidePending({counts:{...counts,sourcesPending:1,accepted:2,paused:1}}),
    alongsidePending({}, {...nativePending,readOnly:false}),
    alongsidePending({}, {...nativePending,journalState:'paused'}),
    alongsidePending({}, {...nativePending,sourceSystem:'contract',itemId:'contract:unavailable'}),
    alongsidePending({},nativePending,{...deliveryRow,taskKey:'contract:other:1'}),
    alongsidePending({},nativePending,{...deliveryRow,phase:'paused'}),
    alongsidePending({},nativePending,{...deliveryRow,blockedBy:'pending'}),
    alongsidePending({},nativePending,{...deliveryRow,remaining:3}),
    alongsidePending({},nativePending,{...deliveryRow,expiresAt:1300})
  ]){
    const {r,feed}=fixture();feed(raw,1400);
    expect(r.ordinaryDelivery(me,world,1500),raw).toBeUndefined();
  }
});
it('maintains a ready personal delivery as a reservation only, not a completion',()=>{
  const {r,feed}=fixture();
  feed(personalPage({...deliveryRow,journalState:'ready_to_turn_in',progress:24,remaining:0,
    deliveryRequirement:{...deliveryRequirement,progress:24,remaining:0}}),1300);
  expect(r.ordinaryDelivery(me,world,1301)).toEqual({item:'stone_bricks',need:24});
  expect(r.deliveryDemand(me,world,1301)?.taskKey).toBe(deliveryRow.taskKey);
  feed(personalPage({...deliveryRow,journalState:'ready_to_claim'}),1400);
  expect(r.ordinaryDelivery(me,world,1401)).toBeUndefined();
});
it('uses structured status only for the already bound actor and task, never as a new admission',()=>{
  const {r,feed}=fixture();
  const status=(patch={})=>'MC_GUILD_STATUS '+JSON.stringify({schemaVersion:1,scope:'self',type:'MC_GUILD_STATUS',
    actorId:me,queryOnly:true,activeId:item.sourceId,kind:'adventure',status:'active',runId:item.runId,
    taskKey:deliveryRow.taskKey,progress:7,target:24,deliveryRequirement,...patch});
  feed(status(),1200);
  expect(r.ordinaryDelivery(me,world,1201)).toBeUndefined();
  feed(personalPage({...deliveryRow,deliveryRequirement:undefined}),1400);
  for(const patch of [{actorId:other},{activeId:'other'},{runId:'different'},{observedAt:1300},{queryOnly:false},{scope:'public'},
    {status:'expired'},{taskKey:'mismatch'},{worldKey:'minecraft:other'}]){
    feed(status(patch),1500);
    expect(r.ordinaryDelivery(me,world,1501)).toBeUndefined();
  }
  feed(status(),1600);
  expect(r.ordinaryDelivery(me,world,1601)).toEqual({item:'stone_bricks',need:24});
});
it('only a fresh committed self admission may request a personal journal read and replays do not re-arm it',()=>{
  const {r}=fixture(),reads:string[]=[],id='db_20260101_supply_test',run='00000000-0000-4000-8000-000000000003';
  const admit=(patch={})=>'MC_GUILD_RECEIPT '+JSON.stringify({schemaVersion:1,kind:'guild_contract',type:'MC_GUILD_RECEIPT',
    playerUuid:me,scope:'self',readOnly:false,sessionId:other,sequence:32,observedAt:50000,contractId:id,runId:run,
    taskKey:'contract:'+id+':'+run,state:'active',goalCompleted:false,committed:true,...patch});
  for(const patch of [{observedAt:20_000},{playerUuid:other},{taskKey:'oo'},{scope:'public'},{committed:false},
      {readOnly:true},{worldKey:'minecraft:other'},{storageUncertain:true},{goalCompleted:true},{sequence:0}]){
    r.observe(admit(patch),'fixture',me,50000,undefined,key=>reads.push(key));
  }
  expect(reads).toHaveLength(0);
  for(const sequence of [32,32,31])r.observe(admit({sequence}),'fixture',me,50000,undefined,key=>reads.push(key));
  expect(reads).toEqual(['contract:'+id+':'+run]);
  expect(r.deliveryDemand(me,world,50001)).toBeUndefined();
});

it('does not turn trade counts into profession credit or trial evidence',()=>{
  const engine=new QiandengjiEngine({cfg:structuredClone(MYMC_DEFAULTS) as never}) as any;
  const legacy={text:'补足村庄收购单第三笔：已查试炼塔共享材料箱，准备换粮。',evidenceScope:'trial:'+'a'.repeat(64)};
  const copy=structuredClone(legacy);
  for(const text of ['核对村庄收购单第三笔的成交成果','补足村庄收购单第3笔','完成公会村庄收购单第四笔：卖小麦']){
    const warning=engine.extensionGoalAdmission({text});
    expect(warning).toContain('两种不同职业');
    expect(warning).toContain('本人');
  }
  expect(engine.extensionGoalAdmission(legacy)).toContain('试炼');
  expect(engine.extensionGoalRejection(legacy,'done',undefined,legacy.evidenceScope)).toContain('两种不同职业');
  expect(legacy).toEqual(copy);
  expect(saleQuotaIssue({...legacy,target:'vq_0011223344556677'})).toBeUndefined();
  for(const text of ['卖出第三笔小麦','帮朋友做村庄收购单第三笔','自用村庄收购单第三笔',
    '调查村庄收购单的第一笔','完成个人交易：已做了第三笔，核对收购单'])
    expect(saleQuotaIssue({text})).toBeUndefined();
});

it('a human target copied into a revision cannot turn a third sale into contract progress',()=>{
  const engine=new QiandengjiEngine({cfg:structuredClone(MYMC_DEFAULTS) as never}) as any;
  const legacy={text:'核对村庄收购单第三笔的实际成交成果，并补足食物',evidenceScope:'trial:'+'d'.repeat(64)};
  for(const target of ['村庄收购单第三笔','村庄收购单第３笔','村庄收购单','公会村庄收购单第三笔','contract:trader_supply:run1']){
    const proposed={...legacy,target},copy=structuredClone(proposed);
    expect(engine.extensionGoalAdmission(proposed,[],1)).toContain('两种不同职业');
    expect(engine.extensionGoalRejection(proposed,'milestone')).toContain('试炼');
    expect(engine.extensionGoalRejection(proposed,'done')).toContain('两种不同职业');
    expect(proposed).toEqual(copy);
  }
  for (const target of ['vq_123','contract:another','pc_abc','tm_example','村庄收购单第三笔的私人备忘'])
    expect(saleQuotaIssue({...legacy,target})).toBeUndefined();
  for (const text of ['核对村庄收购单第三笔的私人支出','核对村庄收购单，确认两种不同职业','完成个人交易第三笔','村庄收购单第三笔记'])
    expect(saleQuotaIssue({...legacy,text,target:'村庄收购单第三笔'})).toBeUndefined();
});

it('treats a sale target retained across title changes as incompatible with trial evidence',()=>{
  const engine=new QiandengjiEngine({cfg:structuredClone(MYMC_DEFAULTS) as never}) as any;
  const old={text:'核对村庄收购单第三笔',target:'村庄收购单第三笔实际成交',evidenceScope:'trial:'+'3'.repeat(64)};
  const copy=structuredClone(old);
  for(const text of ['保留收购单第三笔核对：先筹备物资','待确认交易','调整路线，过试炼塔时取材料']){
    const next={...old,text};
    const issue=engine.extensionGoalAdmission(next,[],1);
    expect(issue).toContain('pause');
    expect(issue).not.toContain('trial.status');
    for(const op of ['done','milestone']){
      expect(engine.extensionGoalRejection(next,op,'材料齐了',old.evidenceScope)).toBe(issue);
      expect(engine.rpgProgress.rejection({text,target:old.target},op,none,'',old.evidenceScope)).toBe(issue);
    }
  }
  expect(old).toEqual(copy);
});

it('never binds an active trial to a sale target during implicit board refresh',()=>{
  const r=new RpgProgress();r.bind(world);
  const active={kind:'trial',id:'trial_tower',runId:'fresh',phase:'active'};
  Object.assign(r,{match:()=>active});
  const text='经过试炼塔，登记当前进度';
  expect(r.scope({text,target:'trial_tower'},none)).toBe(attemptScope(world,'trial',active.id,active.runId));
  for(const target of ['村庄收购单','村庄收购单第２笔','公会村庄收购单第３笔实际成交','村庄收购单第四笔实际成交与随身补给']){
    expect(r.scope({text,target},none)).toBeUndefined();
  }
});

it('requires both an explicit sale target and an exact conflicting attempt, never just a mention',()=>{
  const g={text:'个人交易，已核对。',target:'村庄收购单第三笔实际成交',evidenceScope:'trial:'+'4'.repeat(64)};
  for(const target of ['contract:trader_supply','contract:trader_supply:valid','村庄收购单第一笔',g.target])
    expect(trialSaleConflict({...g,target})).toContain('不能');
  for(const evidenceScope of [undefined,'trial:old','contract:'+'4'.repeat(64),'village:'+'4'.repeat(64)])
    expect(trialSaleConflict({...g,evidenceScope})).toBeUndefined();
  for(const target of [undefined,'trial_tower','村庄收购单第三笔的私人备忘','contract:trader_supply_alt','vq_fixture'])
    expect(trialSaleConflict({...g,target,text:'途经村庄收购单第三笔'})).toBeUndefined();
  expect(saleQuotaIssue(g)).toBeUndefined();
});

it('points a vetoed edit to the one bound order without reassigning the draft',()=>{
  const p=Object.create(QiandengjiEngine.prototype);
  const owner={slot:2,revision:9,text:'完成公会委托 tm_fixture 第二阶段',evidenceScope:'contract:'+'a'.repeat(64)};
  const draft={slot:3,revision:17,text:'查阅施工说明',target:'minecraft:overworld'};
  const change={...draft,text:'委托第二阶段缺供电',target:'tm_fixture 第二阶段'};
  const before=JSON.stringify([owner,draft]);
  const refs:unknown[]=[];
  const denial=p.extensionGoalAdmission(change,[owner],draft.slot,(row:unknown)=>refs.push(row));
  expect(refs).toHaveLength(1);
  expect(refs[0]).toBe(owner);
  expect(denial).toContain('原槽 #2 v9');
  expect(denial).not.toContain('重复 add');
  expect(p.extensionGoalAdmission(change,[owner])).toContain('重复 add');
  expect(JSON.stringify([owner,draft])).toBe(before);
  p.progressHere=()=>undefined;
  p.extensionGoalAdmission(change,[owner,{...owner,slot:4}],3,(row:unknown)=>refs.push(row));
  p.extensionGoalAdmission({...change,target:'tm_different'},[owner],3,(row:unknown)=>refs.push(row));
  expect(refs).toHaveLength(1);
});

it('answers a revised sales quota even after a second verb, supply suffix or trial detour',()=>{
  const engine=new QiandengjiEngine({cfg:structuredClone(MYMC_DEFAULTS) as never}) as any;
  const detour={evidenceScope:'trial:'+'3'.repeat(64)};
  for(const proposal of [
    {text:'核对村庄收购单第三笔的实际成交成果，并补足库存。已去试炼塔搜集粮食。',target:'村庄收购单第三笔成交成果与随身补给'},
    {text:'核对并补足村庄收购单第三笔。材料尚未卖出。',target:'村庄收购单第三笔实际成交'}
  ]){
    const g={...detour,...proposal};
    expect(engine.extensionGoalAdmission(g)).toContain('两种不同职业');
    expect(engine.extensionGoalRejection(g,'milestone')).toContain('试炼');
    expect(engine.extensionGoalScope(g)).toBeUndefined();
    expect(g.evidenceScope).toEqual(detour.evidenceScope);
    expect(saleQuotaIssue({...g,target:'个人交易'})).toBeUndefined();
    expect(saleQuotaIssue({...g,text:'朋友委托：'+g.text})).toBeUndefined();
  }
});

it('distinguishes a merchant coordinate from actual addressees in a quota revision',()=>{
  const text='核对并补足村庄收购单第三笔。查小麦报价 @(-123,65,-45) 报价有变';
  const g={text,target:'村庄收购单第三笔实际成交',evidenceScope:'trial:'+'3'.repeat(64)};
  expect(saleQuotaIssue(g)).toContain('试炼场次');
  for(const suffix of [' @Alex',' ＠Alex',' @(1,2)',' @(1,2,3)Alex',' @张三 私单']){
    expect(saleQuotaIssue({...g,text:text+suffix})).toBeUndefined();
  }
});

it('uses a fresh contract plot and scoped owner to reroute a renamed circuit plan, never free text alone',()=>{
  const engine=new QiandengjiEngine({cfg:structuredClone(MYMC_DEFAULTS) as never}) as any;
  const project={task:'tm_example',run:'sample-9',plot:{min:[3,65,6],max:[10,69,16]},outputs:new Map([['4,65,8','piston']])};
  const worldKey='minecraft:demo';
  const owner={slot:2,revision:7,text:'当前委托，机关验证阶段',
    evidenceScope:attemptScope(worldKey,'contract',project.task,project.run)};
  const draft={text:'调试机关并确认通断证据',plan:{steps:[
    {do:'走到拉杆 (3,66,7) 附近并操作'},{do:'在工地 guild verify 验收'},{do:'guild claim 交付'}]}};
  const revised={text:'备料后检查拉杆 [4, 66, 8] 旁的电路',target:'场内机关验收待补活塞/开关记录',plan:{steps:[
    {do:'确认活塞伸出'},{do:'阶段通过后领取奖励',judgment:'以 guild verify 与奖励回执为准'}]}};
  engine.housingViewer=()=>({worldKey});
  engine.housing.engineering.current=()=>project;
  engine.goalTable=()=>({list:[owner]});
  for(const candidate of [draft,revised]){
    let tried;
    expect(engine.extensionGoalAdmission(candidate,[owner],undefined,(row:unknown)=>tried=row)).toContain('#2 v7');
    expect(tried).toBe(owner);
    expect(engine.extensionGoalRejection(candidate,'done')).toContain('未绑定');
  }
  const detached={...draft,plan:{steps:[{do:'查备料库存，核对活塞'},{do:'走到拉杆 [3,66,7]'}]}};
  for(const g of [detached,{...draft,text:'帮朋友操作机关'},{...draft,target:'pc_house'},{...draft,target:'目录/key'},{...draft,siteId:'outside'},
      {...draft,plan:{steps:[{do:'在 [3,66,22] 调试机关'},{do:'guild verify'},{do:'guild claim'}]}}])
    expect(engine.extensionGoalAdmission(g,[owner])??'').not.toContain('#2 v7');
  for(const rows of [[{...owner,evidenceScope:'contract:'+'d'.repeat(64)}],[owner,{...owner,slot:4}]]){
    expect(engine.extensionGoalAdmission(draft,rows)??'').not.toContain('#2 v7');
  }
  engine.housingViewer=()=>({worldKey:'minecraft:elsewhere'});
  expect(engine.extensionGoalAdmission(draft,[owner])??'').not.toContain('#2 v7');
  engine.housing.engineering.current=()=>undefined;
  engine.housingViewer=()=>({worldKey});
  expect(engine.extensionGoalAdmission(draft,[owner])??'').not.toContain('#2 v7');
});

it('blocks delivery aliases, including queued chat, when a fresh personal journal still requires verification',()=>{
  const {r,feed}=fixture(),now=Date.now()-200;
  const pending={...item,stage:2,stages:2,requiresVerification:true,nextCommand:'/mycli guild verify'};
  feed(page([pending]),now);
  const engine=new QiandengjiEngine({cfg:structuredClone(MYMC_DEFAULTS) as never}) as any;
  engine.rpgProgress=r;
  engine.housingViewer=()=>({ownerUuid:me,worldKey:world});
  Object.defineProperty(engine,'bridge',{value:{bot:{inventory:{slots:Array(46).fill(null)}}},configurable:true});
  const command='/mycli journal submit contract:fixture_lamp:first-run-123:stage_2';
  for(const text of [command,'/mycli guild claim','/mycli guild submit fixture_lamp']){
    expect(engine.extensionCommandAdmission(text)).toContain('未发交付');
    expect(engine.extensionAdmission([{skill:'chat',text}])).toContain('未发交付');
  }
  expect(r.guildClaimHold(me,world,now+1000,item.sourceId,item.runId,2)).toContain('0/1');
  expect(r.guildClaimHold(other,world,now+1)).toBeUndefined();
  expect(r.guildClaimHold(me,'minecraft:other',now+1)).toBeUndefined();
  expect(r.guildClaimHold(me,world,now+30_001)).toBeUndefined();
  for(const [index,fix] of [{progress:1},{requiresVerification:false},{canSubmit:true},{nextCommand:'/mycli guild claim'},
    {journalState:'ready_to_claim'},{state:'ready_to_claim'}].entries()){
    const time=now+1000+index;
    feed(page([{...pending,...fix}]),time);
    expect(r.guildClaimHold(me,world,time+1,item.sourceId,item.runId,2)).toBeUndefined();
  }
});

it('reviews the matching public title before a dated side activity without relabelling the trial',()=>{
  const engine=new QiandengjiEngine({cfg:structuredClone(MYMC_DEFAULTS) as never}) as any;
  const evidenceScope='trial:'+'e'.repeat(64);
  const target='村庄收购单第三笔实际成交';
  const rows=[
    {target:target+'与随身补给',text:'核对村庄收购单第三笔的实际成交成果。原目标先保留。2026-09-11 08:01 随身补给已独立整理，存了皮革。'},
    {target,text:'原目标：核对并补足村庄收购单第三笔；2026-09-11 08:02 已看报价。候选独立试验场地还缺材料。'},
  ];
  for(const row of rows){
    const g={...row,evidenceScope},snapshot=structuredClone(g);
    expect(saleQuotaIssue(g)).toContain('两种不同职业');
    expect(engine.extensionGoalAdmission(g,[],1)).toContain('pause');
    expect(engine.extensionGoalRejection(g,'done')).toContain('试炼');
    expect(g).toEqual(snapshot);
    for(const bad of [
      {target:'村庄收购单第四笔'},{target:'contract:other'},{target:undefined},
      {evidenceScope:'trial:invalid'},{evidenceScope:undefined},{evidenceScope:'contract:'+'e'.repeat(64)},
      {text:'代办'+row.text},{text:'独立'+row.text},{text:row.text+' @friend'},
      {text:row.text+' 另行卖出第三笔。'},{text:row.text+' 当前是个人交易。'},
      {text:row.text.replace(/2026-09-11/,'昨天')},{text:row.text+' 朋友委托。'},
    ])expect(saleQuotaIssue({...g,...bad})).toBeUndefined();
  }
});

it('keeps nearby but distinct builds, personal errands, conflicting dimensions and stale identities separate',()=>{
  const engine=Object.create(QiandengjiEngine.prototype);
  const worldKey='minecraft:fixture',task='tm_demo',run='run-8';
  const project={task,run,plot:{min:[3,65,6],max:[10,69,16]},outputs:new Map([['4,65,8','piston']])};
  engine.housingViewer=()=>({worldKey});
  engine.housing={engineering:{current:()=>project}};
  const owner={slot:1,text:'在办委托',evidenceScope:attemptScope(worldKey,'contract',task,run)};
  const region={min:[2,65,7],max:[6,67,11],dimension:worldKey};
  const position={source:'position',region};
  const block={source:'block',at:[3,65,8],is:'stone_bricks'};
  function plan(probes:unknown[],text='按工地冻结布局安装红石机关，验收并领取本阶段奖励'){
    return {text,plan:{steps:[{do:'去现场',verify:probes},{do:'核实通断',judgment:'实测'}]}};
  }
  const draft=plan([position,block]);
  const match=(g:typeof draft)=>engine.engineeringOwner(g,[owner]);
  expect(match(draft)).toBe(owner);
  for(const change of [{dimension:'minecraft:other'},{min:[1,65,7]},{max:[3,66,11]},{min:[8,68,9]}])
    expect(match(plan([{source:'position',region:{...region,...change}},block]))).toBeUndefined();
  for(const probes of [[position],[block],[position,{...block,at:[3,65,17]}],[position,block,{source:'path'}],
      [position,block,{source:'position',region:{...region,dimension:'minecraft:other'}}],[position,{...block,at:[3,65]}]])
    expect(match(plan(probes))).toBeUndefined();
  for(const text of ['在工地补红石和拉杆','个人另建机关并验收领取阶段奖励','替朋友到工地工程验收并领取阶段奖励',
      '在邻接工地按冻结布局架设另一套活塞并验收领取阶段奖励','去工地验收机关，不领取奖励','工地验收机关并领取奖励 [8,65,19]'])
    expect(match(plan([position,block],text))).toBeUndefined();
  for(const flags of [{projectId:'unrelated'},{siteId:'home'},{kind:'personal'},{target:'pc_other'},{evidenceScope:'old'}])
    expect(match({...draft,...flags})).toBeUndefined();
  expect(engine.engineeringOwner(draft,[owner,{...owner,slot:5}])).toBeUndefined();
  expect(engine.engineeringOwner(draft,[{...owner,evidenceScope:attemptScope(worldKey,'contract',task,'other')}])).toBeUndefined();
});
