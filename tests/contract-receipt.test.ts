import {it,expect} from 'vitest';
import {RpgProgress,attemptScope} from '../integrations/qiandengji/engine/rpg-progress.ts';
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
