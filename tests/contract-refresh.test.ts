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
