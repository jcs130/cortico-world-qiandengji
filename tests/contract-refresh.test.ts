import {afterEach,expect,it,vi} from 'vitest';
import {MYMC_DEFAULTS} from '../integrations/qiandengji/config.ts';
import {QiandengjiEngine} from '../integrations/qiandengji/engine/world.ts';
import {RpgProgress,attemptScope} from '../integrations/qiandengji/engine/rpg-progress.ts';

const me='00000000-0000-4000-8000-000000000001',world='minecraft:overworld',seen=100_000,now=seen+120_001;
const item={group:'guild',sourceSystem:'contract',itemId:'contract:fixture_lamp',sourceId:'fixture_lamp',state:'active',
  runId:'first-run-123',title:'灯台检查',acceptedAt:1000,progress:0,target:1,available:true,
  journalState:'in_progress',nextCommand:'/mycli guild status'};
const page=(extra:object={})=>'MC_JOURNAL '+JSON.stringify({
  schemaVersion:1,type:'journal',scope:'self',readOnly:true,subjectUuid:me,filter:'mine',groups:['guild','skills'],
  page:1,pages:1,pageSize:7,counts:{accepted:1,in_progress:1,paused:0,ready_to_turn_in:0,ready_to_claim:0,
    blocked:0,closed:2,available:3,sourcesPending:0},items:[{...item,...extra}]});
function fixture(extra:object={}){
  const r=new RpgProgress();
  r.bind(world);
  r.observe(page(extra),'fixture',me,seen);
  const goal={text:'交付公会委托「灯台检查」',target:item.itemId,slot:3,at:seen+1,revision:1,
    evidenceScope:attemptScope(world,'contract',item.sourceId,item.runId)};
  const engine=new QiandengjiEngine({cfg:structuredClone(MYMC_DEFAULTS) as never}) as any;
  const view={worldKey:world,ownerUuid:me,revision:2,connection:1};
  engine.bridge={bot:{_client:{state:'play'}}};
  engine.rpgProgress=r;
  engine.housingViewer=()=>({...view});
  engine.cfg.serverSafety={commands:{mode:'allowlist',allow:['mycli journal mine --json']}};
  engine.goalTable=()=>({list:[goal]});
  engine.queryServer=vi.fn(async()=>({text:'sent'}));
  return {engine,view,r,goal};
}
afterEach(()=>{vi.restoreAllMocks();});

it('plans a single read without granting admission, renews only from a real self journal',async()=>{
  vi.spyOn(Date,'now').mockReturnValue(now);
  const {engine,r,goal}=fixture();
  const plan=engine.extensionGoalRefresh(goal,now);
  expect(plan.key).toMatch(/^journal:100000:[a-f0-9]{64}$/);
  expect(engine.extensionGoalRefresh(goal,now+1).key).toBe(plan.key);
  expect(engine.queryServer).not.toHaveBeenCalled();
  await Promise.all([plan.read(),plan.read()]);
  expect(engine.queryServer.mock.calls).toEqual([[{query:'journal',arguments:['mine']}]]);
  expect(r.contractAdmission(goal,now)).toBeTruthy();
  r.observe(page(),'fixture',me,now);
  expect(r.contractAdmission(goal,now)).toBeNull();
  expect(engine.extensionGoalRefresh(goal,now)).toBeUndefined();
  expect(engine.extensionGoalRefresh(goal,now+120001).key).not.toBe(plan.key);
});

it('can re-read a legacy journal key without inventing a run or reaccepting a released contract',async()=>{
  vi.spyOn(Date,'now').mockReturnValue(now);
  const daily={runId:undefined,acceptedAt:undefined,readOnly:true,taskKey:item.itemId,sourceState:'active',
    phase:'active',remaining:1,submitCommand:'/mycli guild claim',detailsCommand:'/mycli guild status'};
  const {engine,goal,r}=fixture(daily);
  const key=r.contractIdentity({...goal,evidenceScope:undefined},seen+1)!;
  expect(key).toMatch(/^contract:/);
  goal.evidenceScope=key;
  await engine.extensionGoalRefresh(goal,now).read();
  expect(engine.queryServer.mock.calls).toEqual([[{query:'journal',arguments:['mine']}]]);
  r.observe(page(daily),'fixture',me,now);
  expect(r.contractAdmission(goal,now)).toBeNull();
  r.observe('当前没有在办的委托。','fixture',me,now+1);
  r.observe(page(daily),'fixture',me,now+2);
  expect(engine.extensionGoalRefresh(goal,now+120003)).toBeUndefined();
});

it('requires the same active slot, actual world, account, contract and attempt between TTL and deadline',()=>{
  const {engine,r,goal}=fixture();
  for(const at of [seen,seen+120000,seen+1800000,seen+1800001])expect(engine.extensionGoalRefresh(goal,at)).toBeUndefined();
  expect(r.contractRefreshKey(goal,'someone-else',world,now)).toBeUndefined();
  expect(r.contractRefreshKey(goal,me,'minecraft:other',now)).toBeUndefined();
  for(const edit of [{status:'paused'},{status:'blocked'},{recheckHold:true},{restartAttempt:true},{evidenceScope:undefined},
      {target:'contract:other'},{evidenceScope:attemptScope(world,'contract',item.sourceId,'wrong-run')}]){
    expect(engine.extensionGoalRefresh({...goal,...edit},now)).toBeUndefined();
  }
  for(const extra of [{deadlineAt:now},{expiresAt:now-1},{journalState:'blocked'},{state:'paused'},{state:'ready_to_claim'}]){
    expect(fixture(extra).engine.extensionGoalRefresh(goal,now)).toBeUndefined();
  }
});

it('rechecks live ownership, generation, slot revision, command permission and journal on dispatch',async()=>{
  vi.spyOn(Date,'now').mockReturnValue(now);
  for(const change of [
    ({view})=>view.connection++,({view})=>view.revision++,({view})=>view.ownerUuid='other',
    ({view})=>view.worldKey='minecraft:other',({goal})=>goal.revision++,({goal})=>goal.at++,
    ({engine})=>engine.cfg.serverSafety.commands.block=['mycli'],({engine})=>engine.bridge.bot={_client:{state:'play'}},
    ({r})=>r.observe(page(),'fixture',me,now),({r})=>r.observe('当前没有在办的委托。','fixture',me,now),
    ({r})=>r.observe('MC_TASK_STATE '+JSON.stringify({schemaVersion:1,kind:'task_transition',scope:'self',subjectUuid:me,
        sourceSystem:'contract',sourceId:item.sourceId,runId:item.runId,state:'completed',sessionId:'fixture',sequence:4,
        observedAt:now,durableConfirmed:true,readOnly:false}),'fixture',me,now),
  ] satisfies Array<(f:ReturnType<typeof fixture>)=>unknown>){
    const f=fixture(), plan=f.engine.extensionGoalRefresh(f.goal,now);
    change(f);
    await plan.read();
    expect(f.engine.queryServer,change.toString()).not.toHaveBeenCalled();
  }
});
const survey=(patch:object={})=>JSON.stringify({type:'MC_MARKET_STATUS',schemaVersion:1,
  phase:'find_target',summary:'勘察',task:item.sourceId,progress:0,target:1,remaining:1,
  command:'/mycli guild status',nextCommand:'/mycli guild status',
  nextAction:'前往主世界 X=-140、Z=430 的测试遗迹（直线约500格）；这是建筑参考位置，入口与安全路线未验证。',...patch});

it('binds the reference to one live, active goal and never derives completion from the point',()=>{
  const {r,goal}=fixture();
  const read=(g=[goal])=>r.routeReference(g,me,world,seen+10);
  expect(read()).toBeUndefined();
  r.observe(survey(),'fixture',me,seen+1);
  expect(read()).toEqual({world,slot:3,at:[-140,430],scope:goal.evidenceScope});
  expect(read([goal,goal])).toBeUndefined();
  expect(read([{...goal,evidenceScope:'contract:stale'}])).toBeUndefined();
  expect(r.routeReference([{...goal,status:'paused'}],me,world,seen+10)).toBeUndefined();
  expect(r.routeReference([goal],me+'2',world,seen+10)).toBeUndefined();
  expect(r.routeReference([goal],me,world,seen+120002)).toBeUndefined();
  r.observe(survey({phase:'return_to_required_dimension'}),'fixture',me,seen+3);
  expect(read()).toBeUndefined();
  r.observe(survey(),'fixture',me,seen+4);
  r.bind('minecraft:the_nether');
  expect(read()).toBeUndefined();
});

it('rejects forged, mismatched and malformed references, no board-only instructions',()=>{
  for(const patch of [{scope:'other'},{task:'unrelated'},{progress:1},{nextCommand:'/mycli guild claim'},
    {nextAction:JSON.parse(survey()).nextAction.replace('主世界','下界')},{target:0},
    {nextAction:'前往主世界 X=40、Z=-5 的伪造消息'}]){
    const {r,goal}=fixture();
    r.observe(survey(patch),'fixture',me,seen+1);
    expect(r.routeReference([goal],me,world,seen+2)).toBeUndefined();
  }
  const {r,goal}=fixture();
  r.observe(survey(),'fixture',me,seen+1);
  r.observe(page({runId:'second-run-123'}),'fixture',me,seen+2);
  expect(r.routeReference([goal],me,world,seen+3)).toBeUndefined();
});

it('scopes the one deferred status read to the authenticated entry and skips cancelled trips',async()=>{
  vi.useFakeTimers();
  try {
    vi.setSystemTime(seen);
    const {engine,view}=fixture();
    engine.cfg.serverSafety.commands.allow.push('mycli guild status');
    engine.refreshSurveyOnJournal();
    engine.refreshSurveyOnJournal();
    await vi.advanceTimersByTimeAsync(1600);
    engine.refreshSurveyOnJournal();
    await vi.advanceTimersByTimeAsync(1600);
    expect(engine.queryServer.mock.calls).toEqual([[{query:'guild.status',arguments:[]}]]);
    await vi.advanceTimersByTimeAsync(90_000);
    engine.refreshSurveyOnJournal();
    view.connection++;
    await vi.advanceTimersByTimeAsync(1600);
    expect(engine.queryServer).toHaveBeenCalledTimes(1);
  }finally{vi.useRealTimers();}
});
it('distinguishes a portal from a map pin and never copies a route to the other dimension',()=>{
  const {r,goal}=fixture();
  const hint=()=>r.contractReminder([goal],seen+30);
  r.observe(survey({phase:'return_to_required_dimension',nextAction:'先经已知门户或本人地点回下界；中转坐标不是探索目标。'}),'fixture',me,seen+5);
  expect(hint()).toContain('nether_portal');
  expect(hint()).toContain('transit.at');
  const blocked={...goal,status:'blocked',blockerReason:'找不到下界入口'};
  const lead=vi.fn(()=>({at:[-17,72,305]}));
  expect(r.contractReminder([blocked],seen+30,lead)).toContain('[-17,72,305]');
  expect(r.contractReminder([blocked],seen+30,lead)).toContain('{"resume":3}');
  expect(r.activeContractGoal([blocked],me,world,seen+30)).toBeUndefined();
  expect(r.activeContractGoal([blocked],me,world,seen+30,true)?.slot).toBe(3);
  expect(r.activeContractGoal([blocked],'another',world,seen+30,true)).toBeUndefined();
  expect(r.contractReminder([{...blocked,recheckHold:true}],seen+30,lead)).toBeUndefined();
  expect(r.contractReminder([{...blocked,blockerReason:'需要补给'}],seen+30,lead)).toBeUndefined();
  expect(r.contractReminder([{...blocked,status:'paused'}],seen+30,lead)).toBeUndefined();
  expect(lead).toHaveBeenCalledTimes(2);
  expect(r.routeReference([goal],me,world,seen+10)).toBeUndefined();
  r.bind('minecraft:the_nether');
  expect(hint()).toBeUndefined();
  r.observe(page(),'fixture',me,seen+11);
  r.observe(survey({nextAction:JSON.parse(survey()).nextAction.replace('主世界','下界')}),'fixture',me,seen+12);
  expect(r.routeReference([goal],me,'minecraft:the_nether',seen+15)).toBeUndefined();
  const next={...goal,evidenceScope:attemptScope('minecraft:the_nether','contract',item.sourceId,item.runId)};
  expect(r.routeReference([next],me,'minecraft:the_nether',seen+15)?.at).toEqual([-140,430]);
});

it('reads the current contract after travel when a historical slot is still on the board',async()=>{
  vi.useFakeTimers();
  try {
    vi.setSystemTime(seen);
    const {engine,goal}=fixture();
    engine.cfg.serverSafety.commands.allow.push('mycli guild status');
    engine.goalTable=()=>({list:[{...goal,slot:1,evidenceScope:'contract:old'},goal]});
    engine.refreshJournalOnEntry();
    await vi.advanceTimersByTimeAsync(4600);
    expect(engine.queryServer.mock.calls).toEqual([[{query:'guild.status',arguments:[]}]]);
    engine.rpgProgress.reset();
    engine.refreshJournalOnEntry();
    await vi.advanceTimersByTimeAsync(3100);
    expect(engine.queryServer.mock.calls.at(-1)).toEqual([{query:'journal',arguments:['mine']}]);
  }finally{vi.useRealTimers();}
});
it('waits for the authenticated destination when the bridge hides its bot during a crossing',async()=>{
  vi.useFakeTimers();
  try{
    vi.setSystemTime(seen);
    const {engine,view}=fixture(),bot=engine.bridge.bot;
    engine.rpgProgress.reset();
    engine.bridge.bot=null;
    engine.refreshJournalOnEntry(view.worldKey);
    engine.refreshJournalOnEntry(view.worldKey);
    await vi.advanceTimersByTimeAsync(3200);
    expect(engine.queryServer).not.toHaveBeenCalled();
    engine.bridge.bot=bot;
    await vi.advanceTimersByTimeAsync(7500);
    expect(engine.queryServer.mock.calls).toEqual([[{query:'journal',arguments:['mine']}]]);
    engine.refreshJournalOnEntry('minecraft:elsewhere');
    await vi.advanceTimersByTimeAsync(3200);
    engine.refreshJournalOnEntry(view.worldKey);
    engine.connectionGeneration++;
    await vi.advanceTimersByTimeAsync(3200);
    expect(engine.queryServer).toHaveBeenCalledTimes(1);
  }finally{vi.useRealTimers();}
});
it('requires actual displacement for the long-leg check and accepts no progress by distance',async()=>{
  vi.useFakeTimers();
  try {
    vi.setSystemTime(seen);
    const {engine,r,view}=fixture();
    const pos={at:[16,71,20]};
    Object.assign(view,pos);
    engine.cfg.serverSafety.commands.allow.push('mycli guild status');
    r.observe(survey(),'fixture',me,seen);
    expect(engine.extensionRouteReference().at).toEqual([-140,430]);
    engine.markSurveyCheckpoint();
    await vi.advanceTimersByTimeAsync(95_100);
    expect(engine.queryServer).not.toHaveBeenCalled();
    r.observe(survey(),'fixture',me,Date.now());
    engine.markSurveyCheckpoint();
    pos.at[0]+=50;
    await vi.advanceTimersByTimeAsync(95_100);
    expect(engine.queryServer.mock.calls).toEqual([[{query:'guild.status',arguments:[]}]]);
  }finally{vi.useRealTimers();}
});
