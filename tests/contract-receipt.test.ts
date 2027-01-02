import {it,expect,vi} from 'vitest';
import {mkdtempSync,readdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ContractReadIndex} from '../integrations/qiandengji/engine/contract-read-index.ts';
import {contractReceipt} from '../integrations/qiandengji/engine/contract-receipt.ts';
import {MYMC_DEFAULTS} from '../integrations/qiandengji/config.ts';
import {QiandengjiEngine} from '../integrations/qiandengji/engine/world.ts';
import {RpgProgress,attemptScope,foreignGuildEvidence} from '../integrations/qiandengji/engine/rpg-progress.ts';
import {TrialSearchState} from '../integrations/qiandengji/engine/trial-search.ts';
import {QIANDENGJI_SERVER_QUERIES} from '../integrations/qiandengji/engine/server-query.ts';
const world='minecraft:overworld',me='00000000-0000-4000-8000-000000000001',other='00000000-0000-4000-8000-000000000002';
const id='tm_fixture',run='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',sessionId='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const scope=attemptScope(world,'contract',id,run);
const goal={slot:1,revision:3,text:'完成公会委托「测试灯」(tm_fixture，runId aaaaaaaa)',at:1000,target:id,evidenceScope:scope};
const common={scope:'self',contractId:id,runId:run,taskKey:'contract:'+id+':'+run,sessionId,schemaVersion:1,sequence:2,observedAt:8300,state:'completed'};
const live={...common,type:'MC_GUILD_RECEIPT',kind:'guild_contract',readOnly:false,committed:true,goalCompleted:true,playerUuid:me};
const past={...common,type:'MC_JOURNAL_RECEIPT',subjectUuid:me,historical:true,readOnly:true,endedAt:7000,storageUncertain:false};
const trial=new TrialSearchState().facts();
const wire=(x:typeof live|typeof past,d={})=>x.type+' '+JSON.stringify({...x,...d});
const fixture=()=>{
  const r=new RpgProgress();r.bind(world);
  const feed=(text:string,at=9100,owner=me)=>r.observe(text,'fixture',owner,at);
  const reason=(at=9200,c=goal,key=scope)=>r.rejection(c,'done',trial,undefined,key,at);
  return {r,feed,reason};
};
const supplyId='db_20260901_supply_bread';
const packet={contractId:supplyId,state:'active',taskKey:'contract:'+supplyId+':'+run,goalCompleted:false};
const accept='已接公会委托：补给测试。公会补给箱还有 0 个面包；交付 6 个。；完成后用 /mycli guild claim 领取声望与箱中物资。';
const board=supplyId+' 补给测试 · 公会补给箱还有 0 个面包；交付 6 个。 · 声望+7 / 绿宝石×2 [本人在办]';
const counter='正在进行：补给测试 [5/6]';
it('reserves the delivery total, never the empty box count or historical progress',()=>{
  const {r,feed,reason}=fixture();
  feed(wire(live,packet));
  expect(r.guildSupply(me,world,9100)).toBeUndefined();
  feed(accept,9101);
  expect(r.guildSupply(me,world,9200)).toEqual({item:'bread',need:6});
  expect(r.guildSupply(other,world,9200)).toBeUndefined();
  expect(r.guildSupply(me,'minecraft:elsewhere',9200)).toBeUndefined();
  feed(counter.replace('5/6','6/6')+'；可交付领取',10000);
  expect(reason(10100)).toBeTruthy();
  expect(r.guildSupply(me,world,10100)).toEqual({item:'bread',need:6});
  expect(r.guildSupply(me,world,130001)).toBeUndefined();
  feed(wire(live,{...packet,sequence:3,state:'completed',goalCompleted:true,observedAt:10200}),10300);
  expect(r.guildSupply(me,world,10300)).toBeUndefined();
});
it('does not reserve from an unrelated, expired, fabricated or replayed supply event',()=>{
  for(const bad of [{playerUuid:other},{sessionId:'x'},{scope:'other'},{readOnly:true},{storageUncertain:true},
     {sequence:0},{committed:false},{goalCompleted:true},{worldKey:'elsewhere'},{taskKey:'contract:'+id+':'+run}]){
    const {feed,r}=fixture();
    feed(wire(live,{...packet,...bad}));
    feed(accept);
    expect(r.guildSupply(me,world,9200)).toBeUndefined();
  }
  const {feed,r}=fixture();
  feed(wire(live,packet));feed(accept,12200);
  expect(r.guildSupply(me,world,12200)).toBeUndefined();
  feed(wire(live,packet),12201);feed(accept,12202);
  expect(r.guildSupply(me,world,12203)).toBeUndefined();
});
it('reacquires after reconnect only on a matching current personal board row and live status',()=>{
  for(const bad of [board.replace('本人在办','available'), board.replace('测试','其他'), board.replace('6 个','8 个'),
      board.replace('面包','苹果'),board+' 假', '<Someone> '+board]){
    const {r,feed}=fixture();
    feed(counter);feed(bad,9101);
    expect(r.guildSupply(me,world,9102)).toBeUndefined();
  }
  for(const reset of ['当前没有在办的委托。','委托交付成功！声望 +7，绿宝石 ×2及额外奖励已存入个人试炼箱。',
    '已接公会委托：别的任务。','正在进行：新任务 [0/6]','已放弃委托']){
    const {r,feed}=fixture();
    feed(board);
    expect(r.guildSupply(me,world,9101)).toBeUndefined();
    feed(counter,9102);feed(board,9103);
    expect(r.guildSupply(me,world,9104)).toEqual({item:'bread',need:6});
    feed(reset,9105);
    expect(r.guildSupply(me,world,9106)).toBeUndefined();
  }
});
it('checks the fresh backpack again before claim and never treats inventory as delivery',()=>{
  let carried:number|undefined=5;
  const w=Object.assign(Object.create(QiandengjiEngine.prototype),{
    housingViewer:()=>({ownerUuid:me,worldKey:world}),rpgProgress:{guildSupply:()=>({item:'bread',need:6})},
    materialReservations:()=>carried===undefined?[]:[{item:'bread',required:9,carried}],
    circuitAdmission:()=>null,checkStore:()=>null,
  });
  expect(w.extensionMaterialNeeds()).toEqual([{item:'bread',need:6}]);
  expect(w.extensionCommandAdmission('/mycli guild claim')).toContain('5/6');
  expect(w.extensionCommandAdmission('/mycli guild status')).toBeFalsy();
  carried=6;
  expect(w.extensionCommandAdmission('/mycli guild claim')).toBeFalsy();
  carried=undefined;
  expect(w.extensionCommandAdmission('/mycli guild claim')).toBeFalsy();
});
it('binds a durable receipt to the old target spelling only for the exact owner, scope, run and world',()=>{
  const {r,feed,reason}=fixture();
  expect(reason()).toBeTruthy();
  feed(wire(live));
  expect(reason()).toBeNull();
  expect(r.settlementHint([goal],9200)).toContain('本人已交单');
  expect(reason(9200,goal,attemptScope(world,'contract',id,sessionId))).toBeTruthy();
  expect(reason(9200,{...goal,text:goal.text+' 领奖'})).toBeTruthy();
  expect(reason(9200,{...goal,text:goal.text.replace('aaaaaaaa','cccccccc')})).toBeTruthy();
  expect(reason(9200,{...goal,at:20000})).toBeTruthy();
  expect(r.settlementHint([{...goal,status:'paused'}],9200)).toBeUndefined();
  expect(reason(129000)).toBeTruthy();
  r.bind('minecraft:demo');
  expect(reason()).toBeTruthy();
});
it.each([{playerUuid:other},{readOnly:true},{scope:'other'},{worldKey:'other'},{committed:false},{kind:'not_a_contract'},
  {state:'cancelled'},{goalCompleted:false},{sessionId:'bad'},{sequence:0},{taskKey:'contract:'+id},{observedAt:16000}])('rejects a mismatched or incomplete terminal %o',bad=>{
  const {feed,reason}=fixture();feed(wire(live,bad));expect(reason()).toBeTruthy();
});
it('historical readback is not a new claim, enrollment, reward or live contract',()=>{
  const {r,feed,reason}=fixture();
  feed(wire(past));
  expect(reason()).toBeNull();
  expect(r.scope({...goal,evidenceScope:undefined},trial,9200)).toBeUndefined();
  expect(r.settlementHint([goal],9200)).toContain('历史');
  expect(r.facts(trial,9200).some(x=>x.id===id)).toBe(false);
  expect(r.rejection(goal,'milestone',trial,'领取奖励',scope,9200)).toBeTruthy();
  feed(wire(past,{state:'unknown',endedAt:undefined,storageUncertain:true,sequence:3}));
  feed(wire(past));
  feed(wire(past,{sequence:4,sessionId:other}));
  expect(reason()).toBeTruthy();
});
it('uses only a typed read-only query for an exact pair, never a prefix or reply with an unrelated key',()=>{
  const q=QIANDENGJI_SERVER_QUERIES.find(x=>x.id==='journal.receipt')!,args=[id,run];
  expect(q.command(args)).toBe('/mycli journal receipt '+id+' '+run+' --json');
  for(const a of [[id,run.slice(0,8)],[id,run.toUpperCase()],[run,id],['other',run],[id,run,'--json']])expect(q.command(a)).toBeNull();
  expect(q.matchReply(wire(past),args,'fixture')?.ok).toBe(true);
  for(const d of [{endedAt:9300},{readOnly:false},{committed:true},{storageUncertain:true},{taskKey:'other'},{historical:false}]){
    expect(q.matchReply(wire(past,d),args,'fixture')).toBeNull();
    const {feed,reason}=fixture();feed(wire(past,d));expect(reason()).toBeTruthy();
  }
  expect(q.matchReply(wire(past),[id,other],'fixture')).toBeNull();
  expect(q.matchReply(wire(live),args,'fixture')).toBeNull();
});

it.each([live,past])('matches an exact journal taskKey on $type without crediting another attempt',receipt=>{
  const {r,feed,reason}=fixture();
  const saved={...goal,target:common.taskKey,text:'完成公会委托 tm_fixture，按日志核对交单'};
  expect(reason(9200,saved)).toBeTruthy();
  feed(wire(receipt));
  expect(reason(9200,saved)).toBeNull();
  expect(r.settlementHint([saved],9200)).toContain(receipt===live?'本人已交单':'历史已完成');
  expect(r.contractAdmission(saved,9200)).toContain('交单已结束');
  expect(reason(129000,saved)).toContain('journal.receipt');
  expect(r.scope({...saved,evidenceScope:undefined},trial,9200)).toBeUndefined();
  for(const target of [common.taskKey.slice(0,-1),common.taskKey+':extra',common.taskKey.replace(run,other),
    common.taskKey.replace(id,'tm_alternate'),'contract:'+id+':'+run.slice(0,8)]){
    expect(reason(9200,{...saved,target})).toBeTruthy();
  }
  expect(reason(9200,saved,attemptScope(world,'contract',id,other))).toBeTruthy();
  expect(reason(9200,{...saved,at:20000})).toBeTruthy();
  expect(r.rejection(saved,'milestone',trial,'已取出奖励',scope,9200)).toBeTruthy();
  expect(r.settlementHint([{...saved,status:'paused'}],9200)).toBeUndefined();
  r.bind('minecraft:separate');
  expect(reason(9200,saved)).toBeTruthy();
});

it('vetoes a contradictory full task key in text even when the short target matches',()=>{
  const {feed,reason}=fixture();
  feed(wire(live));
  expect(reason(9200,{...goal,text:goal.text+' '+common.taskKey.replace(run,other)})).toBeTruthy();
  expect(reason(9200,{...goal,text:goal.text+' '+common.taskKey+'。'})).toBeNull();
});

it('keeps the exact journal attempt across settlement and rejects a stale full target on admission',()=>{
  const {r,feed}=fixture();
  const counts={accepted:1,in_progress:1,paused:0,ready_to_turn_in:0,ready_to_claim:0,blocked:0,closed:0,available:0,sourcesPending:0};
  const item={group:'guild',sourceSystem:'contract',itemId:'contract:'+id,sourceId:id,state:'active',taskKey:common.taskKey,
    runId:run,title:'测试灯',acceptedAt:500,progress:0,target:1,available:true,journalState:'in_progress',nextCommand:'/mycli guild status'};
  const page={schemaVersion:1,type:'journal',scope:'self',subjectUuid:me,readOnly:true,sessionId,sequence:1,filter:'mine',
    pageSize:7,page:1,pages:1,groups:['guild','skills'],counts,items:[item],observedAt:8000};
  const draft={...goal,target:item.taskKey,text:'完成公会委托 tm_fixture',evidenceScope:undefined};
  expect(feed('MC_JOURNAL '+JSON.stringify(page),8100)).toBeTruthy();
  expect(r.scope(draft,trial,8200)).toBe(scope);
  const stale={...draft,target:common.taskKey.replace(run,other)};
  expect(r.scope(stale,trial,8200)).toBeUndefined();
  expect(r.contractAdmission(stale,8200)).toBeTruthy();
  const bound={...draft,evidenceScope:scope};
  feed(wire(live));
  expect(r.rejection(bound,'done',trial,undefined,scope,9200)).toBeNull();
  expect(r.rejection(stale,'done',trial,undefined,scope,9200)).toBeTruthy();
  expect(r.settlementHint([draft],9200)).toBeUndefined();
  expect(r.enrollmentHold([bound],9200)).toContain('勿返工');
  expect(r.settlementHint([{...bound,restartAttempt:true}],9200)).toBeUndefined();
  const replay=fixture();
  replay.feed(wire(live),9100,other);
  expect(replay.r.settlementHint([bound],9200)).toBeUndefined();
});

it('requires the session and sequence to remain continuous with a validated self journal',()=>{
  const {r,feed,reason}=fixture();
  const counts={accepted:0,in_progress:0,paused:0,ready_to_turn_in:0,ready_to_claim:0,blocked:0,closed:1,available:0,sourcesPending:0};
  const page={schemaVersion:1,type:'journal',scope:'self',subjectUuid:me,readOnly:true,sessionId,sequence:4,filter:'mine',
    pageSize:7,page:1,pages:1,groups:['guild','skills'],counts,items:[],observedAt:8000};
  expect(feed('MC_JOURNAL '+JSON.stringify(page),8100)).toBeTruthy();
  feed(wire(live));feed(wire(past,{sessionId:other,sequence:5}));
  expect(reason()).toBeTruthy();
  feed(wire(past,{sequence:6}));
  expect(reason()).toBeNull();
  feed('MC_JOURNAL '+JSON.stringify({...page,subjectUuid:other,sequence:7,observedAt:9300}),9300,other);
  expect(r.settlementHint([goal],9500)).toBeUndefined();
});

it('keeps a settled attempt out of acquisition and points to the next evidence without altering progress',()=>{
  const {r,feed,reason}=fixture();
  feed(wire(past));
  const pending={...goal,plan:{steps:[{state:'judged'},{state:'pending',judgment:'现场通断记录'}]}};
  const saved=JSON.stringify(pending);
  expect(r.contractAdmission(pending,9200)).toContain('交单已结束');
  expect(r.contractAdmission({...pending,evidenceScope:undefined},9200)).not.toContain('交单已结束');
  expect(r.settlementHint([pending],9200)).toContain('step=2');
  expect(r.enrollmentHold([pending],9200)).toContain('勿返工');
  expect(r.enrollmentHold([{...pending,status:'paused'}],9200)).toBeUndefined();
  expect(r.enrollmentHold([pending],129000)).toBeUndefined();
  expect(reason(129000)).toContain('journal.receipt');
  expect(reason(129000)).toContain(run);
  expect(r.settlementHint([pending],609000)).toBeUndefined();
  expect(r.settlementHint([{...pending,evidenceScope:attemptScope(world,'contract',id,other)}],129000)).toBeUndefined();
  expect(JSON.stringify(pending)).toBe(saved);
  feed(wire(past,{sequence:3,state:'cancelled',observedAt:130000}),130100);
  expect(r.settlementHint([pending],131000)).toBeUndefined();
});
it.each([past,live])('distinguishes the frozen claim label from a physical reward assertion ($type)',data=>{
  const {r,feed}=fixture();
  feed(wire(data));
  const check=(claim:string,judgment='领奖回执到账后再宣告完成')=>{
    const action='guild claim 交单领奖';
    return r.rejection(goal,'milestone',trial,action+' '+claim,scope,9200,{do:action,judgment,claim});
  };
  // Round-trip the exact evidence offered to the model by both kinds of receipt.
  const offered=r.settlementHint([goal],9200)?.split('。')[1];
  expect(offered).toContain('待入箱');
  expect(check(offered!+'。')).toBeNull();
  const correction=check('奖励已取出');
  expect(correction).toContain('待入箱');
  expect(check(correction!)).toBeNull();
  expect(check('本人原单交付，奖励已记账，待入箱')).toBeNull();
  expect(check('交单已完成')).toBeTruthy();
  for(const c of [
    '工程四路已核验。奖励已记账待入箱，未核实箱格或取出。',
    '原单回执 completed，已验收。奖励已记账待入箱，未核实箱格或提取。',
    '已记账待入箱，尚未确认具体槽位、实际领取。',
    '仅记入本人待入箱队列。没有取出。',
    '奖励已记账；未确认实际箱格或本人取出。',
    '奖励仅记账待入箱，未核实箱格或取出。'
  ]) expect(check(c),c).toBeNull();
  for(const c of [
    '奖励已记账待入箱，未核实箱格，已取出。',
    '奖励已记账待入箱，未核实箱格或取出。实收11个。',
    '奖励已记账，已入箱，未核实箱格或提取。',
    '奖励已记账，未核实箱格但领到了。',
    '奖励已记账，未核实箱格或提取后已经领到。',
    '奖励已记账，未取出；随后取走了。','奖励已记账，箱子里的奖励我拿到了。',
    '未核实箱格或取出。','并非未取出，奖励已记账。'
  ]) expect(check(c),c).toBeTruthy();
  expect(check('奖励已记账待入箱，未确认实际取出。','必须从个人箱取出奖励')).toBeTruthy();
  expect(check('奖励已记账','奖励已取出装进背包')).toBeTruthy();
  for(const c of ['奖励已记账，已入箱','奖励已记账，全部拿到','奖励已记账，已进箱','已记账并取出绿宝石','奖励已领','已到账'])
    expect(check(c)).toBeTruthy();
});

it('accepts a committed daily-board run on its own binding even after leaving the active list',()=>{
  const boardId='db_20260601_stick_day',key=attemptScope(world,'contract',boardId,run);
  const own={...goal,text:'细木工日：合成16根木棍并提交',target:'contract:'+boardId,evidenceScope:key};
  const receipt={contractId:boardId,taskKey:own.target+':'+run};
  const {r,feed,reason}=fixture();feed(wire(live,receipt));
  expect(reason(9300,own,key)).toBeNull();
  expect(reason(9300,{...own,target:receipt.taskKey},key)).toBeNull();
  expect(reason(9300,{...own,text:'完成 db_20260601_other'},key)).toBeTruthy();
  expect(reason(9300,{...own,text:'完成 tm_other'},key)).toBeTruthy();
  expect(reason(9300,own,scope)).toBeTruthy();
  expect(reason(9300,{...own,at:8400},key)).toBeTruthy();
  const revised={...own,revisionStartedAt:8400};
  expect(reason(9300,revised,key)).toBeTruthy();
  expect(reason(9300,{...own,text:'领取奖励'},key)).toBeTruthy();
  expect(r.enrollmentHold([own],9300)).toContain('勿返工');
  expect(reason(129000,own,key)).not.toContain('journal.receipt');
  expect(reason(129000,own,key)).toContain('勿重交');
});
it('keeps historical reads market-only and rejects malformed daily commits',()=>{
  for(const id of ['db_20260601_stick_day','db_20260230_stick_day','db_2026_misc','vq_neighbor','db_20260601_1']){
    const key=attemptScope(world,'contract',id,run),ref={contractId:id,taskKey:'contract:'+id+':'+run};
    const own={...goal,text:'完成公会委托',target:'contract:'+id,evidenceScope:key};
    for(const invalid of [{playerUuid:other},{storageUncertain:'false'},{scope:'party'},{committed:false},{goalCompleted:false},
        {state:'active'},{worldKey:'another'},...(id==='db_20260601_stick_day'?[]:[{}])]){
      const {feed,reason}=fixture();
      feed(wire(live,{...ref,...invalid}));
      expect(reason(9300,own,key)).toBeTruthy();
    }
    const {feed,reason}=fixture();feed(wire(past,ref));
    expect(reason(9300,own,key)).toBeTruthy();
  }
});

it.each([live,past])('matches the saved @ spelling on $type only with the full bound run',receipt=>{
  const {r,feed,reason}=fixture();
  const saved={...goal,target:'contract:'+id+'@'+run};
  feed(wire(receipt));
  expect(reason(9200,saved)).toBeNull();
  expect(r.settlementHint([saved],9200)).toContain(receipt===live?'本人已交单':'历史已完成');
  expect(r.rejection(saved,'milestone',trial,'已取出奖励',scope,9200)).toBeTruthy();
  for(const target of [saved.target.slice(0,-1),saved.target+':extra',saved.target.replace(run,other),
      saved.target.replace(id,'tm_different'),'contract:'+id+'@'+run.slice(0,8)]){
    expect(reason(9200,{...saved,target})).toBeTruthy();
  }
  expect(reason(9200,saved,attemptScope(world,'contract',id,other))).toBeTruthy();
  expect(reason(9200,{...saved,text:goal.text+' @'+other})).toBeTruthy();
  expect(reason(9200,{...saved,at:24000})).toBeTruthy();
  expect(reason(129000,saved)).toContain('journal.receipt');
  r.bind('minecraft:elsewhere');
  expect(r.settlementHint([saved],9200)).toBeUndefined();
});

it('offers an exact read on an empty self journal without credit, and never re-prompts on a negative receipt',()=>{
  const counts={accepted:0,in_progress:0,paused:0,ready_to_turn_in:0,ready_to_claim:0,blocked:0,closed:0,available:0,sourcesPending:0};
  const empty={schemaVersion:1,type:'journal',scope:'self',subjectUuid:me,readOnly:true,sessionId,sequence:1,filter:'mine',
    pageSize:7,page:1,pages:1,groups:['guild','skills'],counts,items:[],observedAt:8000,storageUncertain:false};
  const saved={...goal,target:'contract:'+id+'@'+run,status:'blocked'};
  const {r,feed,reason}=fixture();
  const hint=(g=saved,now=8200)=>r.settlementHint([g],now);
  expect(hint()).toBeUndefined();
  expect(feed('MC_JOURNAL '+JSON.stringify(empty),8100)).toBeTruthy();
  expect(hint()).toContain(JSON.stringify({query:'journal.receipt',arguments:[id,run]}));
  expect(reason(8200,saved)).toBeTruthy();
  expect(hint({...saved,target:common.taskKey})).toContain('journal.receipt');
  const compact={...saved,target:'contract:'+id,text:'本人委托 ID: contract:'+id+'@'+run+'，核对原单'};
  expect(hint(compact)).toContain(JSON.stringify({query:'journal.receipt',arguments:[id,run]}));
  expect(hint({...compact,text:common.taskKey+':stage_2'})).toContain('journal.receipt');
  expect(r.canReconcileReceipt(compact,8200)).toBe(false);
  for(const patch of [{text:common.taskKey+':'+other+' '+common.taskKey.replace(run,other)},
    {text:common.taskKey.replace(run,other)},{target:'contract:tm_other'},{text:common.taskKey+'1'},
    {text:common.taskKey.slice(0,-1)},{evidenceScope:attemptScope('elsewhere','contract',id,run)}]){
    expect(hint({...compact,...patch})).toBeUndefined();
  }
  expect(hint({...saved,target:common.taskKey.replace(run,other)})).toBeUndefined();
  expect(hint({...saved,status:'paused'})).toBeUndefined();
  expect(hint(saved,130000)).toBeUndefined();
  for(const patch of [{counts:{...counts,sourcesPending:1}},{storageUncertain:true},{pages:2},{filter:'ready'},{subjectUuid:other}]){
    const blocked=fixture();
    blocked.feed('MC_JOURNAL '+JSON.stringify({...empty,...patch}),8100);
    expect(blocked.r.settlementHint([saved],8200)).toBeUndefined();
  }
  feed(wire(past,{state:'cancelled'}));
  expect(hint(saved,9200)).toBeUndefined();
  expect(hint(compact,9200)).toBeUndefined();
  expect(reason(9200,saved)).toBeTruthy();
});

it.each([live,past])('allows a blocked, settled slot to resume evidence checks only ($type)',proof=>{
  const {r,feed}=fixture();
  feed(wire(proof));
  const engine=new QiandengjiEngine({cfg:structuredClone(MYMC_DEFAULTS) as never}) as any;
  const saved={...goal,realTime:new Date(goal.at).toISOString(),day:null,status:'blocked',target:'contract:'+id,blockerReason:'现场待核',
    plan:{steps:[{do:'到现场核对',state:'pending',judgment:'现场证据',blocker:'现场待核'},
      {do:'交付委托',state:'pending',judgment:'本人交付回执'}]}};
  const table={list:[saved]};
  engine.goalTable=engine.goals=()=>table;
  engine.rpgProgress=r;
  engine.progressHere=()=>r;
  const clock=vi.spyOn(Date,'now').mockReturnValue(9200);
  try{
    expect(r.settlementHint(table.list,9200)).toContain('{"resume":1}');
    expect(engine.setGoal({done:1})).toContain('{"resume":1}');
    expect(saved.status).toBe('blocked');
    expect(engine.extensionGoalAdmission(saved,[],1)).toContain('交单已结束');
    // Preview.357 does not invoke extensionGoalAdmission. Its fallback tests
    // cover the pack contract directly, the consuming SDK exercises setGoal.
    if(!('goalConflict' in engine)){
      expect(r.canReconcileReceipt(saved,9200)).toBe(true);
      expect(r.canReconcileReceipt({...saved,evidenceScope:attemptScope(world,'contract',id,other)},9200)).toBe(false);
      expect(r.canReconcileReceipt(saved,129000)).toBe(false);
      return;
    }
    expect(engine.setGoal({revise:{slot:1,expectedRevision:3,target:saved.target,text:'更改原委托',
      reason:'查验旧任务',plan:[{do:'再交一次',judgment:'重新交付'}]}})).toContain('交单已结束');
    const receipt=engine.setGoal({resume:1});
    expect(receipt).toContain('勿返工');
    expect(saved.status).toBe('active');
    expect(saved.evidenceScope).toBe(scope);
    expect(saved.plan.steps.map(s=>s.state)).toEqual(['pending','pending']);
    expect(engine.extensionGoalAdmission(saved,[],1)).toContain('交单已结束');
    expect(engine.setGoal({done:1})).toContain('还不能结案');
    expect(table.list).toHaveLength(1);
    expect(engine.setGoal({milestone:{slot:1,step:1,judgment:'奖励已取出'}})).toContain('另核');
    expect(saved.plan.steps[0].state).toBe('pending');
    saved.status='paused';
    saved.evidenceScope=attemptScope(world,'contract',id,other);
    engine.setGoal({resume:1});
    expect(saved.status).toBe('paused');
    saved.evidenceScope=scope;
    clock.mockReturnValue(129000);
    expect(engine.setGoal({resume:1})).toContain('journal.receipt');
    expect(saved.status).toBe('paused');
    feed(wire(past,{observedAt:129100,sequence:5}),129110);
    clock.mockReturnValue(129150);
    expect(engine.setGoal({resume:1})).toContain('勿返工');
    engine.setGoal({milestone:{slot:1,step:1,judgment:'现场已核过路径，地面通行正常'}});
    expect(saved.plan.steps[0].state).toBe('judged');
    engine.setGoal({milestone:{slot:1,step:2,judgment:'本人同场次交付已确认'}});
    expect(saved.plan.steps[1].state).toBe('judged');
    engine.setGoal({done:1});
    expect(table.list).toHaveLength(0);
  }finally{clock.mockRestore();}
});

const description={...goal,text:'完成公会委托 tm_fixture 第2阶段，核对机关。',target:'通过 tm_fixture 第2阶段验收并领奖',revisionStartedAt:2000};
const partition={realm:'fixture',account:'test',agent:'unit'};
function scratchIndex(test:(dir:string,index:ContractReadIndex)=>void){
  const dir=mkdtempSync(join(tmpdir(),'receipt-read-'));
  try{test(dir,new ContractReadIndex(dir,partition,world,me));}finally{rmSync(dir,{recursive:true,force:true});}
}
const selfJournal='MC_JOURNAL '+JSON.stringify({
  schemaVersion:1,type:'journal',scope:'self',subjectUuid:me,readOnly:true,sessionId,sequence:1,filter:'mine',
  pageSize:7,page:1,pages:1,groups:['guild','skills'],items:[],observedAt:8000,storageUncertain:false,
  counts:{accepted:0,in_progress:0,paused:0,ready_to_turn_in:0,ready_to_claim:0,blocked:0,closed:0,available:0,sourcesPending:0}
});
it.each([live,past])('recognizes a prose target only on a prebound attempt and leaves physical delivery independent ($type)',data=>{
  const {r,feed,reason}=fixture();
  feed(wire(data));
  expect(reason(9200,description)).toBeNull();
  expect(r.canReconcileReceipt(description,9200)).toBe(true);
  expect(r.settlementHint([description],9200)).toContain('独立条件');
  expect(r.settlementHint([description],129000)).toContain('journal.receipt');
  const check=(claim:string)=>r.rejection(description,'milestone',trial,claim,scope,9200,
    {do:'阶段2通过后领取奖励',judgment:'领奖回执',claim});
  for(const doStep of ['从个人箱领取奖励','领取奖励并取出','领取奖励到背包']){
    expect(r.rejection(description,'milestone',trial,doStep,scope,9200,
      {do:doStep,judgment:'领奖回执',claim:'奖励已记账待入箱'})).toBeTruthy();
  }
  expect(check('奖励已记账待入箱，未确认实际取出。')).toBeNull();
  expect(check('奖励已入背包')).toBeTruthy();
  for(const patch of [{target:'通过 tm_fixture.more'},{target:'tm_fixture:test'},{target:'tm_fixture@'+other},
    {target:'通过 xtm_fixture '},{target:'通过「tm_fixture」'},{target:'通过 tm_fixture 或 tm_other'},
    {text:'完成公会委托 tm_fixture 场次 '+other},{text:'公会委托下一阶段'},{text:'玩家委托 tm_fixture'},
    {revisionStartedAt:8400},{at:8400},{at:undefined},{restartAttempt:true},{evidenceScope:undefined},
    {evidenceScope:attemptScope(world,'contract',id,other)}]){
    expect(r.canReconcileReceipt({...description,...patch},9200),JSON.stringify(patch)).toBe(false);
  }
});
it('restores only a scoped receipt lookup after a fresh personal journal and retires negative reads',()=>{
  scratchIndex((dir,index)=>{
    const {r,feed,reason}=fixture();
    const commit=fixture();
    commit.r.observe(wire(live),'fixture',me,9100,undefined,undefined,v=>index.note(v,9100));
    const saved=new ContractReadIndex(dir,partition,world,me).load(9200);
    expect(saved).toEqual([{id,run,ended:8300}]);
    const lookup=(patch={})=>r.receiptRead([{...description,...patch}],saved,me,world,9200);
    expect(lookup()).toBeUndefined();
    expect(feed(selfJournal)).toBeTruthy();
    expect(lookup()?.command).toBe('/mycli journal receipt '+id+' '+run+' --json');
    expect(lookup({status:'blocked'})).toBeDefined();
    expect(reason(9200,description)).toBeTruthy();
    expect(r.settlementHint([description],9200)).toBeUndefined();
    for(const patch of [{status:'paused'},{restartAttempt:true},{target:other},{evidenceScope:undefined},{revisionStartedAt:8500}])
      expect(lookup(patch)).toBeUndefined();
    expect(r.receiptRead([description],saved,other,world,9200)).toBeUndefined();
    expect(r.receiptRead([description],saved,me,'elsewhere',9200)).toBeUndefined();
    r.observe(wire(past,{state:'unknown',endedAt:undefined}),'fixture',me,9300,undefined,undefined,v=>index.note(v,9300));
    expect(lookup()).toBeUndefined();
    expect(index.load(9400)).toEqual([]);
    expect(reason(9400,description)).toBeTruthy();
  });
});
it('limits receipt pointer lifetime, cardinality, trust and partition identity',()=>{
  scratchIndex((dir,index)=>{
    const proof=contractReceipt(live)!;
    index.note({...proof,owner:other},9200);
    index.note(contractReceipt(past)!,9200);
    expect(index.load(9200)).toEqual([]);
    for(let i=0;i<10;i++)index.note({...proof,id:'tm_job'+i},9200);
    expect(index.load(9200)).toHaveLength(8);
    expect(index.load(9200+72*3600000)).toEqual([]);
    expect(index.load(1)).toEqual([]);
    for(const [p,w,u] of [[partition,'other',me],[partition,world,other],[{...partition,realm:'other'},world,me],
      [{...partition,account:'other'},world,me],[{...partition,agent:'other'},world,me]] as const)
      expect(new ContractReadIndex(dir,p,w,u).load(9200)).toEqual([]);
    const folder=join(dir,'qiandengji-receipt-reads'),path=join(folder,readdirSync(folder)[0]);
    const doc=JSON.parse(readFileSync(path,'utf8'));
    expect(JSON.stringify(doc)).not.toContain(me);
    for(const text of [JSON.stringify({...doc,keys:[{id:'tm_x /op',run,ended:8100}]}),JSON.stringify({...doc,partition:'other'}),'{}','x'.repeat(9000)]){
      writeFileSync(path,text);
      expect(index.load(9200)).toEqual([]);
    }
  });
});

const otherWork='小屋安居考试仍 active、awaiting_structure，缺本人屋顶记录';
function boundReview(){
  const e=new QiandengjiEngine({cfg:structuredClone(MYMC_DEFAULTS) as never}) as any;
  const saved={...description,status:'blocked',realTime:new Date(1000).toISOString(),day:null,
    blockedSince:9100,blockerReason:otherWork,blockerKind:'other',plan:{steps:[
      {state:'pending',do:'现场验收',judgment:'阶段达标',blocker:{reason:otherWork,blockedAt:9100}},
      {state:'pending',do:'另查通路',judgment:'现场确认'}]}};
  const table={list:[saved]},view={connection:1,ownerUuid:me,worldKey:world,revision:2};
  const {r,feed}=fixture();
  e.goalTable=e.goals=()=>table;
  e.rpgProgress=r;e.progressHere=()=>r;
  e.housingViewer=()=>view;
  e.emit=vi.fn();
  e.pendingHoldRead={slot:1,view:{...view},scope,rev:3,since:9100,sent:9110};
  return {e,saved,feed,view};
}
it('separates native task subjects before accepting a blocker, reopen or assessment',()=>{
  const {e,saved}=boundReview(),before=structuredClone(saved);
  for(const op of [
    {block:{slot:1,reason:'小屋安居现场床已通过，但考试仍缺本人放置床记录'}},
    {block:{slot:1,step:1,reason:otherWork}},{reopen:{slot:1,step:1,reason:otherWork}},
    {milestone:{slot:1,step:1,judgment:otherWork}},{block:{slot:1,reason:'contract:tm_else 尚未交付'}}]){
    const reject=vi.fn();
    expect(e.setGoal(op,reject)).toContain('属于 tm_fixture');
    expect(reject).toHaveBeenCalledOnce();
    expect(saved).toEqual(before);
  }
});
it('allows independent blockers, multi-part jobs, explicit dependencies and real trial waits',()=>{
  for(const reason of ['未抵达工地，缺石砖','昨日小屋安居考试已完成，当前路线不通',
      '小屋安居考试是本单要求的前置','小屋安居考试与 tm_fixture 为同一任务'])
    expect(foreignGuildEvidence(description,reason)).toBeUndefined();
  expect(foreignGuildEvidence({...description,plan:{steps:[{do:'通过小屋安居考试'}]}},otherWork)).toBeUndefined();
  expect(foreignGuildEvidence({...description,evidenceScope:undefined},otherWork)).toBeUndefined();
  expect(foreignGuildEvidence({...description,evidenceScope:'trial:'+scope.slice(9)},'队友尚未报到')).toBeUndefined();
});
it('repairs one stale, foreign exam hold only after fresh personal settlement, preserving every milestone',()=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(9200);
  try{
    const {e,saved,feed}=boundReview();
    feed(wire(past));
    e.repairForeignHold(scope,9200);
    expect(saved.status).toBe('active');
    expect(saved.blockerReason).toBeNull();
    expect(saved.plan.steps.map(s=>s.state)).toEqual(['pending','pending']);
    expect(saved.evidenceScope).toBe(scope);
    expect(saved.revision).toBe(3);
    e.repairForeignHold(scope,9201);
    expect(e.emit).toHaveBeenCalledOnce();
    expect(e.setGoal({done:1})).toContain('done 不能代替 milestone');
  }finally{clock.mockRestore();}
});
it('does not clear valid holds, paused tasks, missing proof, delayed or mismatched entry reads',()=>{
  for(const mode of ['paused','material','subject','world','revision','missing','late','new-hold','multiple','route','local','review']){
    const {e,saved,feed,view}=boundReview();
    if(mode!=='missing')feed(wire(past));
    if(mode==='paused')saved.status='paused';
    if(mode==='material')saved.blockerKind='material_shortage';
    if(mode==='subject')view.ownerUuid=other;
    if(mode==='world')view.worldKey='minecraft:other';
    if(mode==='revision')saved.revision++;
    if(mode==='new-hold')saved.blockedSince++;
    if(mode==='multiple')saved.plan.steps[1].blocker={reason:otherWork,blockedAt:9100};
    if(mode==='route')Object.assign(saved.plan.steps[0],{verify:[{source:'path'}]});
    if(mode==='review')Object.assign(saved,{recheckHold:true});
    if(mode==='local')saved.blockerReason='现场缺电源';
    const before=structuredClone(saved);
    e.repairForeignHold(scope,mode==='late'?26000:9200);
    expect(saved,mode).toEqual(before);
    expect(e.emit,mode).not.toHaveBeenCalled();
  }
});

it.each([live,past])('binds the credit-only question to its original pending step and answer ($type)',data=>{
  const {r,feed}=fixture();
  feed(wire(data));
  const credit={do:'阶段2通过后领取奖励',judgment:'领奖回执',state:'pending'};
  const pending={...description,status:'active',plan:{steps:[
    {do:'本人交付',state:'judged'},credit,{do:'另验路线',state:'pending',verify:[{source:'path'}]},
  ]}};
  const frozen=structuredClone(pending);
  const hint=r.settlementHint([pending],9200);
  const cmd=JSON.parse(hint!.match(/mc_goal (\{"milestone":\{[^{}]+\}\})/u)![1]!).milestone;
  expect(cmd).toMatchObject({slot:1,step:2});
  const note=r.creditNote(pending,2,cmd.judgment,9200);
  expect(note).toContain('已记账待入箱');
  expect(note).toContain('未核实箱格或取出');
  const check=(claim:string)=>r.rejection(pending,'milestone',trial,credit.do+' '+claim,scope,9200,{...credit,claim});
  expect(check(note!)).toBeNull();
  expect(check(cmd.judgment)).toBeTruthy();
  expect(check('奖励已记账，具体箱格未核。')).toBeNull();
  expect(check('奖励已记账，奖励尚未核实入箱或取出。')).toBeNull();
  for(const claim of ['已记账，箱格未核但已经拿到','奖励已记账，已取出，箱格未核','奖励尚未核实入箱或取出，奖励已领取。'])expect(check(claim)).toBeTruthy();
  expect(r.creditNote(pending,3,cmd.judgment,9200)).toBeUndefined();
  expect(r.creditNote(pending,2,cmd.judgment,129000)).toBeUndefined();
  expect(r.creditNote(pending,2,cmd.judgment+'已领',9200)).toBeUndefined();
  for(const patch of [
    {slot:2},{revision:4},{status:'blocked'},{status:'paused'},
    {evidenceScope:attemptScope(world,'contract',id,other)},
    ...[{blocker:{}},{verify:[{}]},{dependsOn:[1]},{do:'领取奖励后存入箱子'},{judgment:'亲自取出'},{state:'judged'}]
      .map(mod=>({plan:{steps:[pending.plan.steps[0]!,{...credit,...mod}]}}))
  ])expect(r.creditNote({...pending,...patch},2,cmd.judgment,9200)).toBeUndefined();
  expect(pending).toEqual(frozen);
});

it('passes the server-derived credit through ordinary goal checks and never changes an independent step',()=>{
  const {e,saved,feed}=boundReview();
  feed(wire(past));
  Object.assign(saved,{status:'active',blockerReason:null,blockedSince:null,blockerKind:null});
  const credit={state:'pending',do:'领取奖励',judgment:'领奖回执'};
  saved.plan.steps[0]=credit;
  const before=structuredClone(saved),reject=vi.fn();
  const clock=vi.spyOn(Date,'now').mockReturnValue(9200);
  try{
    const hint=e.rpgProgress.settlementHint([saved],9200);
    const req=JSON.parse(hint.match(/mc_goal (\{"milestone":\{[^{}]+\}\})/u)[1]);
    const copy=structuredClone(req);
    e.setGoal({milestone:{...req.milestone,judgment:req.milestone.judgment+' ?'}},reject);
    expect(reject).toHaveBeenCalledOnce();
    expect(saved).toEqual(before);
    if(!('goalConflict' in e))return;
    const answer=e.setGoal(req);
    expect(req).toEqual(copy);
    expect(saved.plan.steps[0].state,answer).toBe('judged');
    expect(JSON.stringify(saved.plan.steps[0])).toContain('已记账待入箱');
    expect(JSON.stringify(saved.plan.steps[0])).not.toContain(req.milestone.judgment);
    expect(saved.plan.steps[1]).toEqual(before.plan.steps[1]);
    expect(saved.status).toBe('active');
    expect(e.setGoal(req)).toContain('未写入');
  }finally{clock.mockRestore();}
});
