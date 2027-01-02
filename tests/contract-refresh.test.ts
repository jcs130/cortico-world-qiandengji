import {afterEach,expect,it,vi} from 'vitest';
import {MYMC_DEFAULTS} from '../integrations/qiandengji/config.ts';
import {QiandengjiEngine} from '../integrations/qiandengji/engine/world.ts';
import {RpgProgress,attemptScope} from '../integrations/qiandengji/engine/rpg-progress.ts';

const me='00000000-0000-4000-8000-000000000001',world='minecraft:overworld',seen=100_000,now=seen+120_001;
const item={group:'guild',sourceSystem:'contract',itemId:'contract:fixture_lamp',sourceId:'fixture_lamp',state:'active',
  runId:'first-run-123',title:'灯台检查',acceptedAt:1000,progress:0,target:1,available:true,
  journalState:'in_progress',nextCommand:'/mycli guild status'};
const page=(extra:object={},pageFields:object={})=>'MC_JOURNAL '+JSON.stringify({
  schemaVersion:1,type:'journal',scope:'self',readOnly:true,subjectUuid:me,filter:'mine',groups:['guild','skills'],
  page:1,pages:1,pageSize:7,counts:{accepted:1,in_progress:1,paused:0,ready_to_turn_in:0,ready_to_claim:0,
    blocked:0,closed:2,available:3,sourcesPending:0},items:[{...item,...extra}],...pageFields});
function fixture(extra:object={},pageFields:object={}){
  const r=new RpgProgress();
  r.bind(world);
  r.observe(page(extra,pageFields),'fixture',me,seen);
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

it('hides idle repair suggestions on the same paused job only, then restores them when resumed',()=>{
  const {engine,goal,r}=fixture();
  engine.progressHere=()=>r;
  vi.spyOn(Date,'now').mockReturnValue(seen+10);
  vi.spyOn(Object.getPrototypeOf(QiandengjiEngine.prototype),'requestFacts').mockReturnValue({
    text:'body',parts:[{key:'body',text:'body'}],executionPartKeys:['body'],snapshotTypes:[],
    decision:{sampledAtMs:seen+10,state:{ready:true}}
  });
  engine.housing.engineering.parkedBrief=(_:unknown,match:(task:string,run:string)=>boolean)=>
    match(item.sourceId,item.runId)?'parked reading 2/4':undefined;
  engine.housing.engineering.recovery=()=> 'repair cue';
  engine.housing.engineering.circuitHint=()=> 'circuit inspection';
  const sample=()=>engine.requestFacts().parts.map((p:{text:string})=>p.text).join('\n');
  const state=()=>engine.projectParked(item.sourceId,item.runId,world,seen+10);
  expect(state()).toBe(false);
  expect(sample()).toContain('repair cue');
  Object.assign(goal,{status:'paused'});
  expect(state()).toBe(true);
  expect(sample()).toContain('parked reading 2/4');
  const blocked=vi.spyOn(engine.housing.engineering,'circuitHint');
  expect(sample()).not.toMatch(/repair cue|circuit inspection/);
  expect(blocked).not.toHaveBeenCalled();
  engine.housing.engineering.verificationIssue=()=> 'held';
  engine.housing.engineering.circuitHint=(_v:unknown,_p:unknown,_t:number,passive:boolean)=>passive?'observed':'repair cue';
  expect(engine.circuitAdmission('/mycli guild verify')).toBe('held observed');
  engine.housing.engineering.verificationIssue=()=>undefined;
  expect(engine.circuitAdmission('/mycli guild verify')).toBeUndefined();
  engine.housing.engineering.circuitHint=()=> 'circuit inspection';
  expect(engine.projectParked(item.sourceId,'different',world,seen+10)).toBe(false);
  expect(engine.projectParked(item.sourceId,item.runId,'minecraft:other',seen+10)).toBe(false);
  Object.assign(goal,{status:'active'});
  expect(state()).toBe(false);
  expect(sample()).toContain('repair cue');
});

it('defers only the matching personal circuit attempt and never a similarly named slot',()=>{
  const {engine,goal,r}=fixture();
  engine.progressHere=()=>r;
  const hold={task:item.sourceId,run:item.runId,reason:'waiting for circuit evidence'};
  engine.housing.engineering.stalledCircuit=()=>hold;
  expect(engine.extensionGoalDeferral(goal,seen+2)).toBe(hold.reason);
  expect(engine.extensionGoalDeferral({...goal,evidenceScope:attemptScope(world,'contract',item.sourceId,'other-run')},seen+2)).toBeUndefined();
  expect(engine.extensionGoalDeferral({text:'向村民打听灯台检查',target:'farmer'},seen+2)).toBeUndefined();
  engine.housingViewer=()=>undefined;
  expect(engine.extensionGoalDeferral(goal,seen+2)).toBeUndefined();
});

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

function blockedFixture(){
  const f=fixture(),{goal,engine}=f;
  const blocked={...goal,target:item.itemId+':'+item.runId,status:'blocked',slot:4,blockerReason:'还需补给，前方墙面挡路'};
  const other={slot:3,text:'整理背包',status:'active'};
  const list=[other,blocked];
  engine.goalTable=()=>({list});
  engine.cfg.serverSafety.commands.allow.push('mycli guild status');
  return {...f,blocked,list};
}
it('rechecks a blocked commission once on entry without taking over the current slot or giving a route',async()=>{
  vi.useFakeTimers();
  try{
    vi.setSystemTime(seen);
    const {engine,r,blocked,list}=blockedFixture(),original=structuredClone(list);
    engine.refreshJournalOnEntry(world);
    await vi.advanceTimersByTimeAsync(4600);
    expect(engine.queryServer.mock.calls).toEqual([[{query:'guild.status',arguments:[]}]]);
    r.observe(survey(),'fixture',me,Date.now());
    const note=r.contractReminder(list,Date.now());
    expect(note).toContain('目标 #4 委托参考点 minecraft:overworld [-140,430]');
    expect(note).toContain('只读');
    expect(note).toContain('仍有阻碍');
    expect(note).not.toContain('resume');
    expect(engine.extensionRouteReference()).toBeUndefined();
    expect(engine.extensionGoalRefresh(blocked,now)).toBeUndefined();
    expect(r.activeContractGoal(list,me,world,Date.now(),true)).toBeUndefined();
    expect(list).toEqual(original);
    engine.markSurveyCheckpoint();
    await vi.advanceTimersByTimeAsync(180000);
    expect(engine.queryServer).toHaveBeenCalledTimes(1);
    expect(r.contractReminder(list,Date.now())).toBeUndefined();
  }finally{vi.useRealTimers();}
});
it('reads mine once on stale entry and only a fresh scoped journal row can trigger the follow-up',async()=>{
  vi.useFakeTimers();
  try{
    vi.setSystemTime(now);
    const {engine,r}=blockedFixture();
    engine.refreshJournalOnEntry();
    await vi.advanceTimersByTimeAsync(3100);
    engine.refreshJournalOnEntry();
    await vi.advanceTimersByTimeAsync(120000);
    expect(engine.queryServer.mock.calls).toEqual([[{query:'journal',arguments:['mine']}]]);
    r.observe(page({runId:'another-run'}),'fixture',me,Date.now());
    engine.refreshSurveyOnJournal();
    engine.refreshJournalOnEntry();
    await vi.advanceTimersByTimeAsync(5000);
    expect(engine.queryServer).toHaveBeenCalledTimes(1);
    r.observe(page().replace('"mine"','"all"'),'fixture',me,Date.now());
    engine.refreshSurveyOnJournal();
    await vi.advanceTimersByTimeAsync(1600);
    engine.refreshSurveyOnJournal();
    await vi.advanceTimersByTimeAsync(1600);
    expect(engine.queryServer.mock.calls.slice(1)).toEqual([[{query:'guild.status',arguments:[]}]]);
  }finally{vi.useRealTimers();}
});
it('revalidates an independent blocked read immediately before issuing status',async()=>{
  vi.useFakeTimers();
  try{
    for(const change of [
      ({blocked})=>blocked.revision++,({blocked})=>Object.assign(blocked,{recheckHold:true}),
      ({blocked})=>blocked.target=item.itemId+':other-run',({blocked})=>blocked.evidenceScope='contract:wrong',
      ({blocked})=>blocked.status='active',({blocked})=>blocked.status='paused',
      ({view})=>view.connection++,({view})=>view.ownerUuid='other',({view})=>view.worldKey='minecraft:the_nether',
      ({engine})=>engine.cfg.serverSafety.commands.allow=[],
      ({r})=>r.observe(page({runId:'other'}),'fixture',me,seen+1),
      ({r})=>r.observe(page().replace('"mine"','"guild"'),'fixture',me,seen+1),
      ({r})=>r.observe('当前没有在办的委托。','fixture',me,seen+1),
    ] satisfies Array<(f:ReturnType<typeof blockedFixture>)=>unknown>){
      vi.setSystemTime(seen);
      const f=blockedFixture();
      f.engine.refreshSurveyOnJournal();
      change(f);
      await vi.advanceTimersByTimeAsync(1600);
      expect(f.engine.queryServer,change.toString()).not.toHaveBeenCalled();
    }
  }finally{vi.useRealTimers();}
});
it('shares an in-flight journal across entry and a regular active refresh even past the throttle window',async()=>{
  vi.useFakeTimers();
  try{
    vi.setSystemTime(now);
    const {engine,goal}=fixture();
    let finish!:()=>void;
    engine.queryServer.mockImplementation(()=>new Promise<void>(resolve=>{finish=resolve;}));
    const read=engine.extensionGoalRefresh(goal,now).read();
    engine.refreshJournalOnEntry();
    await vi.advanceTimersByTimeAsync(91_000);
    engine.refreshJournalOnEntry();
    await vi.advanceTimersByTimeAsync(4000);
    expect(engine.queryServer).toHaveBeenCalledTimes(1);
    finish();
    await read;
    await vi.advanceTimersByTimeAsync(240_000);
    expect(engine.queryServer).toHaveBeenCalledTimes(1);
  }finally{vi.useRealTimers();}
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

it('checks a short final approach once from the actual feet, without granting survey progress',async()=>{
  vi.useFakeTimers();
  try{
    vi.setSystemTime(seen);
    const {engine,r,view,goal}=fixture(),before=structuredClone(goal);
    engine.cfg.serverSafety.commands.allow.push('mycli guild status');
    const at=[-122,106,430];
    Object.assign(view,{at});
    await engine.readSurvey(view,'guild.status');
    r.observe(survey(),'fixture',me,Date.now());
    engine.markSurveyCheckpoint();
    vi.spyOn(Object.getPrototypeOf(QiandengjiEngine.prototype),'onTaskReport').mockImplementation((report:any)=>{
      engine.lastFinishedTask=report;
    });
    const ended=(kind:string,skill='goto')=>engine.onTaskReport({taskId:7,kind,text:'',steps:[{skill}]});
    ended('done');
    at[0]=-140;
    ended('cancelled');ended('done','observe');
    expect(engine.queryServer).toHaveBeenCalledTimes(1);
    ended('done'); ended('done');
    await vi.advanceTimersByTimeAsync(100);
    expect(engine.queryServer.mock.calls).toEqual(Array(2).fill([{query:'guild.status',arguments:[]}]));
    at[0]=-123;
    r.observe(survey(),'fixture',me,Date.now());engine.markSurveyCheckpoint();
    at[0]=-140;ended('done');
    await vi.advanceTimersByTimeAsync(96_000);
    expect(engine.queryServer).toHaveBeenCalledTimes(2);
    expect(goal).toEqual(before);
  }finally{vi.useRealTimers();}
});

it('does not arm from the reference itself, a stale attempt, a different view or a held goal',()=>{
  vi.useFakeTimers();
  try{
    vi.setSystemTime(seen);
    for(const change of ['near','connection','dimension','hold','expired','same-command-in-flight']){
      const {engine,r,view,goal}=fixture();
      engine.cfg.serverSafety.commands.allow.push('mycli guild status');
      const at=[change==='near'?-140:-122,70,430];
      Object.assign(view,{at});
      vi.setSystemTime(seen);
      r.observe(survey(),'fixture',me,seen);
      engine.markSurveyCheckpoint();
      if(change==='connection')view.connection++;
      if(change==='dimension')view.worldKey='minecraft:other';
      if(change==='hold')Object.assign(goal,{recheckHold:true});
      if(change==='expired')vi.setSystemTime(seen+120_001);
      if(change==='same-command-in-flight')void engine.readSurvey(view,'guild.status');
      at[0]=-140; engine.checkSurveyArrival();
      expect(engine.queryServer,change).toHaveBeenCalledTimes(change==='same-command-in-flight'?1:0);
    }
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

it('recovers read-only return hints after respawn for the unique revised attempt, even on a full blocked board',async()=>{
  vi.useFakeTimers();
  try {
    vi.setSystemTime(seen+10);
    const {r,goal,engine}=fixture();
    const held={...goal,slot:4,target:item.itemId+'@'+item.runId,status:'blocked',recheckHold:true,
      blockerReason:'需核实真实下界入口和食物'};
    const other={slot:1,status:'blocked',text:'待核实旧施工材料'};
    const list=[held,other];
    const original=structuredClone(list);
    engine.goalTable=()=>({list});
    engine.cfg.serverSafety.commands.allow.push('mycli guild status');
    engine.refreshSurveyOnJournal();
    await vi.advanceTimersByTimeAsync(1600);
    expect(engine.queryServer.mock.calls).toEqual([[{query:'guild.status',arguments:[]}]]);
    const lead=vi.fn(()=>({at:[-26,70,401]}));
    expect(r.contractReminder(list,Date.now(),lead)).toBeUndefined();
    r.observe(survey({phase:'return_to_required_dimension',nextAction:'先经已知门户或本人地点回下界；中转坐标不是探索目标。'}),'fixture',me,Date.now());
    const hint=r.contractReminder(list,Date.now(),lead);
    expect(hint).toContain('[-26,70,401]');
    expect(hint).toContain('先补给');
    expect(hint).not.toMatch(/resume|goto|transit|已解除/);
    expect(r.activeContractGoal(list,me,world,Date.now(),true)).toBeUndefined();
    expect(r.routeReference(list,me,world,Date.now())).toBeUndefined();
    expect(r.blockedSurveyGoal(list,'other',world,Date.now())).toBeUndefined();
    expect(r.blockedSurveyGoal(list,me,'minecraft:the_nether',Date.now())).toBeUndefined();
    for(const bad of [[{...held,target:item.itemId+'@another'},other],
      [held,{...other,status:'active'}],[held,{...other,recheckHold:true}],[{...held,status:'paused'},other]])
      expect(r.contractReminder(bad,Date.now(),lead)).toBeUndefined();
    expect(lead).toHaveBeenCalledTimes(1);
    expect(list).toEqual(original);
    engine.refreshSurveyOnJournal();
    await vi.advanceTimersByTimeAsync(121000);
    expect(engine.queryServer).toHaveBeenCalledTimes(1);
    expect(r.contractReminder(list,Date.now(),lead)).toBeUndefined();
    expect(r.blockedEntryRead(list,me,world,Date.now())).toBe(true);
  }finally{vi.useRealTimers();}
});

it('earns one read per personal journal by moving, without polling in place or continuing after a different assignment',async()=>{
  const {engine,view,goal,r}=fixture(),sourceId='tm_hill_walk';
  const exact={sourceId,itemId:'contract:'+sourceId,taskKey:'contract:'+sourceId+':'+item.runId};
  const feed=(t:number)=>r.observe(page(exact,{storageUncertain:false}),'fixture',me,t);
  const clock=vi.spyOn(Date,'now');
  Object.assign(goal,{status:'active',target:exact.itemId,evidenceScope:attemptScope(world,'contract',sourceId,'accept-100')});
  const arrive=(t:number,x:number)=>{
    clock.mockReturnValue(t);Object.assign(view,{at:[x,90,5]});engine.checkTerrainJournal();
  };
  feed(seen+1);
  arrive(seen+100,0);arrive(seen+70_000,88);arrive(seen+95_000,3);
  expect(engine.queryServer).not.toHaveBeenCalled();
  arrive(seen+97_000,45);
  expect(engine.queryServer.mock.calls).toEqual([[{query:'journal',arguments:['mine']}]]);
  await Promise.resolve();await Promise.resolve();
  // A failure to refresh does not keep earning reads against the same sample.
  arrive(seen+197_000,105);
  expect(engine.queryServer).toHaveBeenCalledTimes(1);
  feed(seen+200_000);
  arrive(seen+201_000,100);arrive(seen+299_000,163);
  expect(engine.queryServer).toHaveBeenCalledTimes(2);
  await Promise.resolve();await Promise.resolve();
  r.observe(page(),'fixture',me,seen+301_000);
  arrive(seen+302_000,170);arrive(seen+420_000,230);
  expect(engine.queryServer).toHaveBeenCalledTimes(2);
});

it('never earns a journey refresh across reconnection, pause, lack of permission or world changes',()=>{
  const {engine,view,goal}=fixture({sourceId:'tm_hill_walk',itemId:'contract:tm_hill_walk'},{storageUncertain:false});
  Object.assign(goal,{status:'active',target:'contract:tm_hill_walk'});
  const clock=vi.spyOn(Date,'now');
  const move=(t:number,x:number)=>{
    clock.mockReturnValue(t);Object.assign(view,{at:[x,90,5]});engine.checkTerrainJournal();
  };
  move(seen,0);view.connection++;move(seen+99_000,50);
  Object.assign(goal,{status:'paused'});move(seen+120_000,110);
  Object.assign(goal,{status:'active'});move(seen+124_000,160);
  engine.canReadAtSpawn=()=>false;move(seen+127_000,220);
  view.worldKey='minecraft:world_new';engine.canReadAtSpawn=()=>true;move(seen+129_000,300);move(seen+227_000,420);
  expect(engine.queryServer).not.toHaveBeenCalled();
});

it('only a new inspection of this nearby blocked site can surface a diagnosis without unpausing it',()=>{
  const {engine,goal}=fixture();
  engine.repairLead=()=>undefined;
  const state={...goal,status:'blocked'};
  engine.goalTable=()=>({list:[state]});
  engine.housing.engineering.deckFault=()=>({task:item.sourceId,run:item.runId});
  expect(engine.projectParked(item.sourceId,item.runId,world,seen+2)).toBe(false);
  expect(state.status).toBe('blocked');
  engine.housing.engineering.deckFault=()=>({task:item.sourceId,run:'other'});
  expect(engine.projectParked(item.sourceId,item.runId,world,seen+3)).toBe(true);
  engine.housing.engineering.deckFault=()=>({task:item.sourceId,run:item.runId});
  state.status='paused';
  expect(engine.projectParked(item.sourceId,item.runId,world,seen+4)).toBe(true);
});

it('reconciles an earlier access hold only against a fresh grant for that exact attempt',()=>{
  const {engine,goal,view}=fixture();
  Object.assign(goal,{status:'blocked',blockedSince:seen,blockerReason:'缺少地块授权，已查 housing.status'});
  const p={viewer:view,task:item.sourceId,run:item.runId,stage:2,at:seen+2,observed:seen+1};
  engine.housing.engineering.site=p;
  const before=structuredClone(goal);
  const read=()=>engine.freshSiteCorrection(seen+10);
  expect(read()).toContain('#3 fixture_lamp 第2阶段');
  expect(read()).toContain('不代表验收通过');
  expect(goal).toEqual(before);
  expect(engine.queryServer).not.toHaveBeenCalled();
  expect(engine.freshSiteCorrection(seen+90002)).toBeUndefined();
  for(const edits of [{run:'other'},{observed:seen},{observed:seen+11},{viewer:{...view,revision:3}},
    {viewer:{...view,worldKey:'minecraft:other'}},{viewer:{...view,ownerUuid:'other'}},
    {viewer:{...view,connection:2}}]){
    engine.housing.engineering.site={...p,...edits};
    expect(read()).toBeUndefined();
  }
  engine.housing.engineering.site=p;
  for(const edits of [{status:'paused'},{status:'active'},{evidenceScope:undefined},
    {blockerReason:'缺木料'},{blockedSince:undefined},{blockedSince:seen+4}]){
    engine.goalTable=()=>({list:[{...goal,...edits}]});
    expect(read()).toBeUndefined();
  }
});
