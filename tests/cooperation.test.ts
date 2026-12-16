import {it, expect, vi} from 'vitest';
import {partyStatusBrief} from '../integrations/qiandengji/engine/party-status.ts';
import { TrialRetry, Cooperation, trialEntry, invitationTarget } from '../integrations/qiandengji/engine/cooperation.ts';
import { QiandengjiEngine } from '../integrations/qiandengji/engine/world.ts';
import { TrialSearchState } from '../integrations/qiandengji/engine/trial-search.ts';
const uuid='00000000-0000-4000-8000-000000000001', peer=uuid.replace(/1$/u,'2');
const self={name:'Tester',uuid,scope:'attempt',world:'minecraft:overworld'};
const party={schemaVersion:1,action:'status',success:true,inParty:true,roster:[
  {uuid,online:true,companion:{loaded:true}},{uuid:peer,online:true}]};
const preview={schemaVersion:1,activityType:'trial_tower',recipient:self.name,active:false,participant:false,worldKey:self.world,
  assembly:{schemaVersion:1,groupRule:'party_on_platform',phase:'preview',runStarted:false,
    members:[{uuid,canEnterOnConfirmation:true},{uuid:peer,canEnterOnConfirmation:true}],admissibleOnConfirmationCount:2}};
it('requires self, a unique online player and current scope; never counts companions',()=>{
 const c=new Cooperation();
 for(const roster of [party.roster.slice(0,1),party.roster.slice(1),[...party.roster.slice(0,1),{uuid:peer,online:false}]]){
   c.observe('MC_PARTY_STATE '+JSON.stringify({...party,roster}),self,1);
   expect(c.players(self.scope,2,[peer])).toBe(1);
 }
 c.observe('MC_PARTY_STATE '+JSON.stringify(party),self,1);
 expect(c.players(self.scope,2,[peer])).toBe(2);
 expect(c.together(self.scope,2,[peer])).toBe(false);
 expect(c.players('other',2,[peer])).toBe(1);
 expect(c.players(self.scope,60002,[peer])).toBe(1);
 expect(c.players(self.scope,2,[])).toBe(1);
});
it('requires current self-scoped assembly, invalidates on new solo preview or disconnect',()=>{
 const c=new Cooperation();
 for(const bad of [{recipient:'someone'},{worldKey:'elsewhere'},{active:true},{assembly:{...preview.assembly,members:[preview.assembly.members[0]]}}]){
    c.observe('MC_TRIAL_STATE '+JSON.stringify({...preview,...bad}),self,1);
    expect(c.together(self.scope,2,[peer])).toBe(false);
 }
 c.observe('MC_TRIAL_STATE '+JSON.stringify(preview),self,1);
 expect(c.together(self.scope,2,[peer])).toBe(true);
 expect(c.together(self.scope,15002,[peer])).toBe(false);
 expect(c.together(self.scope,2,[])).toBe(false);
 c.observe('MC_TRIAL_ASSEMBLY '+JSON.stringify({...preview.assembly,phase:'confirmation_required',members:[preview.assembly.members[0]],admissibleOnConfirmationCount:1}),self,3);
 expect(c.together(self.scope,4,[peer])).toBe(false);
});
it('routes repeat trial entry and submitted invitations, leaves unrelated actions alone',()=>{
 expect(trialEntry('/mycli arena start confirm abc')).toBe(true);
 expect(trialEntry('/mycli arena status')).toBe(false);
 expect(invitationTarget('/mycli social party invite Guest --json')).toBe('Guest');
 expect(invitationTarget('/mycli guild party status')).toBeUndefined();
 const c=new Cooperation();
 const msg='MC_DUNGEON_START difficulty=test starter=Tester partySize=1 floor=1 recipient=Tester run='+peer+' revision=1';
 expect(c.observe(msg,self,2)).toBe(peer);
 expect(c.observe(msg.replace('recipient=Tester','recipient=Another'),self,2)).toBeUndefined();
});
it('gates starts and confirmations, never delays unrelated goals or independent practice',()=>{
 const p=QiandengjiEngine.prototype as any;
 const c=new Cooperation();
 const fixture={progressHere:()=>({cooperation:()=>({stale:false})}),goalTable:()=>({list:[] as {text:string}[]}),
   goalAdjustment:()=>({phase:'invite',cue:'ask Guest'}),cooperationIdentity:()=>self,cooperationParty:c,
   bridge:{bot:{players:{Guest:{uuid:peer}}}},readPartyOnce:()=>{}};
 const check=(cmd='/mycli arena start')=>p.cooperationGate.call(fixture,cmd);
 expect(check()).toContain('ask Guest');
 fixture.goalAdjustment=()=>({phase:'engaged',cue:''});
 expect(check()).toContain('不重复开场');
 expect(check('/mycli dungeon travel other')).toBeNull();
 fixture.goalAdjustment=()=>({phase:'ready',cue:''});
 expect(check('/mycli arena start confirm abc')).toContain('trial.status');
 c.observe('MC_TRIAL_STATE '+JSON.stringify(preview),self,Date.now());
 expect(check()).toContain('party status');
 c.observe('MC_PARTY_STATE '+JSON.stringify(party),self,Date.now());
 expect(check()).toBeNull();
 c.reset(); fixture.goalTable=()=>({list:[{text:'单人练习试炼'}]});
 expect(check()).toBeNull();
});

it('refreshes the contract once after contact, never across a changed attempt',()=>{
 vi.useFakeTimers();
 try{
   let scope='a';
   const refreshCooperation=vi.fn(), w={cooperationIdentity:()=>({scope}),progressHere:()=>({cooperation:()=>({})}),refreshCooperation};
   const schedule=(ms:number)=>(QiandengjiEngine.prototype as any).extensionGoalRecheckAfter.call(w,ms);
   schedule(75_000);schedule(300_000);
   vi.advanceTimersByTime(299_999);expect(refreshCooperation).not.toHaveBeenCalled();
   vi.advanceTimersByTime(1);expect(refreshCooperation).toHaveBeenCalledTimes(1);
   schedule(75_000);scope='b';vi.advanceTimersByTime(400_000);
   expect(refreshCooperation).toHaveBeenCalledTimes(1);
 }finally{vi.useRealTimers();}
});

const start='MC_DUNGEON_START partySize=1 recipient=Tester run='+peer+' revision=1';
const defeat={schemaVersion:1,activityType:'trial_tower',run:peer,recipient:'Tester',revision:10,
  floor:5,returnPending:false,status:'cancelled',reason:'party_defeated',outcome:'failed'};
const result=(fields={})=>'MC_TRIAL_RESULT '+JSON.stringify({...defeat,...fields});
it('defers only an actual one-player defeat in the same scope, bounded even on duplicate results',()=>{
  for(const invalid of [{run:uuid},{recipient:'Other'},{returnPending:true},{reason:'stop'},{revision:1},{status:'completed',outcome:'won'}]){
    const t=new TrialRetry();
    t.observe(start,self,1,()=>[7]);
    t.observe(result(invalid),self,2,()=>[7]);
    expect(t.current(self.scope,2)).toBeUndefined();
  }
  const t=new TrialRetry();
  t.observe(start.replace('partySize=1','partySize=2'),self,1,()=>[7]);
  t.observe(result(),self,2,()=>[7]);expect(t.current(self.scope,2)).toBeUndefined();
  t.observe(start,self,30,()=>[7]);t.observe(result(),self,40,()=>[7,41]);
  expect(t.current(self.scope,40)).toMatchObject({floor:5,goals:[7]});
  t.observe(result(),self,1000,()=>[9]);
  expect(t.current(self.scope,600040)).toBeUndefined();
  expect(t.current('other',40)).toBeUndefined();
  t.supersede();expect(t.current(self.scope,41)).toBeUndefined();
});
it('uses the shared goal mechanism outside an exam, preserving explicit practice and slot reuse',()=>{
  const t=new TrialRetry();
  const goal={target:'trial_tower',slot:2,text:'试炼塔冲层',status:'blocked',at:7};
  const w=Object.assign(Object.create(QiandengjiEngine.prototype),{
    goalTable:()=>({list:[goal]}),trialRetry:t,cooperationIdentity:()=>self,
    progressHere:()=>({cooperation:()=>undefined}),readPartyOnce:()=>{},
    goalAdjustment:()=>({phase:'invite',cue:'ask Guest'})});
  const now=Date.now();
  t.observe(start,self,now-2,()=>[7]);t.observe(result(),self,now-1,()=>[7]);
  expect(w.retryNeed(now).slots).toEqual([2]);
  expect(w.cooperationGate('/mycli arena start')).toContain('ask Guest');
  expect(w.cooperationGate('/mycli arena status')).toBeNull();
  goal.at=8;expect(w.cooperationGate('/mycli arena start')).toBeNull();
  goal.at=7;goal.text='试炼塔单人练习';expect(w.cooperationGate('/mycli arena start')).toBeNull();
});

const invite='/mycli guild party invite Guest';
const sent='[队伍 completed] 已向 Guest 发送邀请，需对方主动 accept，口头答应不算入队。';
const enter='/mycli arena start';
const decorated='MC_PARTY_STATE '+JSON.stringify({...party,selfUuid:uuid,location:{world:{key:self.world}}})+
  ' ⟨点击「https://example.org/」→打开链接 https://example.org/skin"}}}],"readyCount":1⟩';
function rig(){
  const goals=[{target:'trial_tower',slot:1,text:'挑战试炼',at:7,status:'active'}];
  const w=Object.assign(Object.create(QiandengjiEngine.prototype),{
    bridge:{bot:{username:self.name,players:{Guest:{uuid:peer}}}},
    cooperationParty:new Cooperation(),trialRetry:new TrialRetry(),trialSearch:new TrialSearchState(),
    combatSpells:{noteTargetFeedback:vi.fn()},progressHere:()=>undefined,
    cooperationIdentity:()=>self,goalTable:()=>({list:goals}),readPartyOnce:vi.fn(),
    noteGoalContact:vi.fn(),goalAdjustment:()=>({phase:'invite',cue:'ask Guest'}),
  });
  const receive=(line:string)=>w.extensionServerFeedback(line);
  const solo=(id:string,missing:string[]=[],practice=false)=>{
    receive('MC_TRIAL_ASSEMBLY '+JSON.stringify({...preview.assembly,runStarted:true,phase:'result',
      onboardingPractice:practice,members:[{uuid,status:'entered',missingEquipment:missing}]}));
    const run=uuid.replace(/1$/u,id);
    receive(start.replace(peer,run)+' difficulty=apocalypse');
    receive(result({run}));
  };
  const ready=(difficulty:string,missingEquipment:string[]=[])=>receive('MC_TRIAL_STATE '+JSON.stringify({
    ...preview,selectedDifficulty:difficulty,assembly:{...preview.assembly,admissibleOnConfirmationCount:1,
      members:[{uuid,canEnterOnConfirmation:true,missingEquipment}]}}));
  return {w,goals,receive,solo,ready};
}
it('keeps a delivered invite through renamed or removed goals, bounds silence without assuming rejection',()=>{
  vi.useFakeTimers();
  try{
    const {w,goals,receive}=rig();
    w.extensionCommandSubmitted(invite);
    expect(w.cooperationGate(enter)).toContain('送达待核');
    receive(sent);
    vi.advanceTimersByTime(5000);
    goals.pop();
    expect(w.cooperationGate(enter)).toContain('已向 Guest 发出邀请');
    vi.advanceTimersByTime(10_000);
    goals.push({target:'trial_tower',slot:1,text:'试炼塔单人练习',at:Date.now(),status:'active'});
    expect(w.cooperationGate(enter+' confirm token')).toContain('超时不代表拒绝');
    expect(w.cooperationGate(invite)).toContain('勿重复邀请');
    expect(w.cooperationGate('/mycli arena status')).toBeNull();
    expect(w.cooperationGate('/mycli dungeon start elsewhere')).toBeNull();
    vi.advanceTimersByTime(90_000);
    receive(sent);
    expect(w.cooperationGate('/mycli arena rest')).toContain('未确认同行');
    w.cooperationIdentity=()=>({...self,scope:'different-server'});
    expect(w.cooperationGate(enter)).toBeNull();
    w.cooperationIdentity=()=>self;
    vi.advanceTimersByTime(75_000);
    expect(w.cooperationGate(enter)).toBeNull();
  }finally{vi.useRealTimers();}
});
it('requires the same invited player on the native roster, online and admitted on the platform',()=>{
  const {w,receive}=rig();
  w.extensionCommandSubmitted(invite);
  receive('[队伍 player_offline] 目标不在线或名字不匹配');
  expect(w.cooperationGate(enter)).toBeNull();
  receive(sent);
  receive('MC_TRIAL_STATE '+JSON.stringify(preview));
  for(const invalid of [decorated.replace('"selfUuid":"'+uuid,'"selfUuid":"'+peer),
    decorated.replace(self.world,'other'),decorated+' extra','<player> '+decorated]){
    receive(invalid);
    expect(w.cooperationGate(enter)).toContain('未确认同行');
  }
  receive(decorated);
  expect(w.cooperationGate(enter)).toBeNull();
  w.bridge.bot.players={Other:{uuid:peer}};
  expect(w.cooperationGate(enter)).toContain('未确认同行');
  w.bridge.bot.players={Guest:{uuid:peer}};
  receive('MC_PARTY_STATE '+JSON.stringify({...party,roster:party.roster.slice(0,1)}));
  expect(w.cooperationGate(enter)).toContain('未确认同行');
});
it('backs off repeated identical solo defeats even without goals and unlocks on attested changes',()=>{
  vi.useFakeTimers();
  try{
    const {w,goals,receive,solo,ready}=rig();
    goals[0].text='单人练习试炼';
    solo('3');
    expect(w.cooperationGate(enter)).toBeNull();
    goals.pop();
    solo('4',['靴子']);
    solo('4',['靴子']);
    expect(w.cooperationGate(enter)).toContain('已败 2 场');
    expect(w.cooperationGate(enter+' confirm')).toContain('靴子');
    expect(w.cooperationGate('/mycli arena difficulty adventure')).toBeNull();
    ready('adventure',['靴子']);
    expect(w.cooperationGate(enter)).toBeNull();
    receive('MC_TRIAL_ASSEMBLY '+JSON.stringify({...preview.assembly,phase:'confirmation_required',
      admissibleOnConfirmationCount:1,members:[{uuid,canEnterOnConfirmation:true,missingEquipment:['靴子']}]}));
    expect(w.cooperationGate(enter+' confirm')).toBeNull();
    ready('apocalypse',['靴子']);
    expect(w.cooperationGate(enter)).toContain('15 分钟');
    ready('apocalypse');
    expect(w.cooperationGate(enter)).toBeNull();
    vi.advanceTimersByTime(15_000);
    expect(w.cooperationGate(enter)).toContain('已败 2 场');
    receive(decorated); receive('MC_TRIAL_STATE '+JSON.stringify(preview));
    expect(w.cooperationGate(enter)).toBeNull();
    vi.advanceTimersByTime(15*60_000);
    expect(w.cooperationGate(enter)).toBeNull();
    solo('5');
    expect(w.cooperationGate(enter)).toContain('30 分钟');
    vi.advanceTimersByTime(30*60_000);
    solo('6');
    expect(w.cooperationGate(enter)).toContain('60 分钟');
  }finally{vi.useRealTimers();}
});
it('excludes native onboarding practice and leaves a witnessed companion exam alone',()=>{
  const {w,goals,solo}=rig();
  goals.pop();
  solo('3',[],true);solo('4');
  expect(w.cooperationGate(enter)).toBeNull();
  solo('5');
  expect(w.cooperationGate(enter)).toContain('已败 2 场');
  w.progressHere=()=>({cooperation:()=>({stale:false,companionWitness:true})});
  w.goalAdjustment=()=>undefined;
  expect(w.cooperationGate(enter)).toBeNull();
});
it('counts a pending loss exactly once, only after the matching arrival at the same revision',()=>{
  const {receive,w,solo,goals}=rig();
  goals.pop();
  solo('3');
  receive(start+' difficulty=apocalypse');
  const arrival=(changes={})=>'MC_TRIAL_RETURN '+JSON.stringify({
    ...defeat,endedAt:123456,returnStatus:'arrived',...changes});
  receive(arrival());
  receive(result({returnPending:true,endedAt:123456}));
  for(const invalid of [{endedAt:999},{run:uuid},{recipient:'Other'},{revision:9},{floor:1},{returnStatus:'failed'}])
    receive(arrival(invalid));
  expect(w.cooperationGate(enter)).toBeNull();
  receive(arrival());receive(arrival());receive(result());
  expect(w.cooperationGate(enter)).toContain('已败 2 场');
});
it('does not attribute a later group defeat to the initial solo entry',()=>{
  const t=new TrialRetry();
  t.observe(start+' difficulty=normal',self,1,()=>[]);
  t.joined(self.scope,peer);
  t.observe(result(),self,2,()=>[1]);
  expect(t.current(self.scope,3)).toBeUndefined();
});

it('projects a long server roster before clipping and never executes returned prose or leaks credentials',()=>{
  const frame={...party,selfUuid:uuid,leaderUuid:uuid,memberCount:2,nextCommand:'/unsafe',
    roster:party.roster.map((m,i)=>({...m,dimension:self.world,position:[i*210,63,0],name:i?'Guest':'Tester',ready:i===0}))};
  const line='[MC 插件] MC_PARTY_STATE '+JSON.stringify({padding:'x'.repeat(1700),...frame});
  const b=partyStatusBrief(line)!;
  expect(b).toContain('Guest（相距210格');
  expect(b).toContain('仅队伍名单，未核同台');
  expect(b).not.toContain('人齐');
  expect(b).toContain('gather arena');
  for(const patch of [{action:'gather',gathering:{schemaVersion:1,event:'party_gather',goal:'here'}},{action:'ready',selfReady:true}]){
    const event={...frame,...patch};
    const line='MC_PARTY_STATE '+JSON.stringify(event);
    const summary=partyStatusBrief('[MC 插件] '+line);
    expect(summary).toContain(patch.action==='gather'?'已发集结':'本人已准备');
    expect(summary).not.toContain('gather arena');
    const c=new Cooperation();
    c.observe(line,self,1);
    expect(c.players(self.scope,2,[peer])).toBe(2);
    expect(c.assembled(self.scope,2,[peer])).toBe(false);
    expect(partyStatusBrief('[MC 插件] MC_PARTY_STATE '+JSON.stringify({...event,success:false}))).toBeUndefined();
    expect(partyStatusBrief('[MC 插件] MC_PARTY_STATE '+JSON.stringify({...event,action:'invite'}))).toBeUndefined();
  }
  expect(b).not.toContain('/unsafe');
  expect(b).not.toContain(uuid);
  expect(b.length).toBeLessThan(400);
  expect(partyStatusBrief(line.replace('210','2'))).toContain('桥上不算');
  expect(partyStatusBrief('<Guest> '+line)).toBeUndefined();
  expect(partyStatusBrief(line.replace('"memberCount":2','"memberCount":1'))).toBeUndefined();
});

it('checks both receipts for a team contract even if a third invite is still pending',()=>{
  const {w,goals,receive}=rig();
  goals[0].text='与两名玩家组队通关试炼塔第1层';
  receive(decorated);
  receive('MC_TRIAL_STATE '+JSON.stringify(preview));
  w.extensionCommandSubmitted('/mycli social party invite Third');
  expect(w.cooperationGate(enter)).toBeNull();
  receive('MC_TRIAL_STATE '+JSON.stringify({...preview,reason:'reach_trial_entrance',assembly:undefined}));
  expect(w.cooperationGate(enter)).toContain('本人还没到');
  expect(w.cooperationGate(enter)).not.toContain('尚未核实入场。先做独立任务');
});

it('makes one paired read on a real roster, and never starts, invites or refreshes a stale preview by polling',()=>{
  vi.useFakeTimers();
  try{
    const {w,goals,receive}=rig();
    goals[0].text='与两名玩家组队通关试炼塔第1层';
    Object.assign(w.bridge,{connected:true,connectionState:{ready:true}});
    w.bridge.bot._client={state:'play'};
    w.canReadAtSpawn=()=>true;
    w.queryServer=vi.fn(async()=>({}));
    w.emit=vi.fn();
    receive(decorated);receive(decorated);
    expect(w.queryServer).toHaveBeenCalledTimes(1);
    expect(w.queryServer).toHaveBeenCalledWith({query:'trial.status',arguments:[]});
    expect(w.extensionGoalRequirement(Date.now())).toMatchObject({confirmed:2,participationReady:false});
    receive('MC_TRIAL_STATE '+JSON.stringify(preview));
    expect(w.extensionGoalRequirement(Date.now())).toMatchObject({confirmed:2,participationReady:true});
    expect(w.cooperationGate(enter)).toBeNull();
    vi.advanceTimersByTime(16000);
    expect(w.extensionGoalRequirement(Date.now())).toMatchObject({confirmed:2,participationReady:false});
    expect(w.queryServer).toHaveBeenCalledTimes(1);
    expect(w.cooperationGate(enter)).toBeTruthy();
    expect(w.queryServer).toHaveBeenCalledTimes(2);
    w.bridge.connectionState.ready=false;
    vi.advanceTimersByTime(16000);
    receive(decorated);
    expect(w.queryServer).toHaveBeenCalledTimes(2);
  }finally{vi.useRealTimers();}
});

it('deduplicates the default here gathering independently of the arena and never treats a signal as entry',()=>{
  const {w,goals,receive}=rig();
  goals[0].text='与两名玩家组队通关试炼塔第1层';
  receive(decorated);
  w.extensionCommandSubmitted('/mycli social party gather --json');
  expect(w.cooperationGate('/mycli social party gather here --json')).toContain('未重发');
  expect(w.cooperationGate('/mycli social party gather arena --json')).toBeNull();
  expect(w.cooperationGate(enter)).toBeTruthy();
});

it('distinguishes going to a teammate from bringing them to the platform, and honours only correlated locate cooldowns',()=>{
  vi.useFakeTimers();
  try{
    const {w,receive}=rig(),to='/mycli locate tp Guest',reply='传送冷却还剩 7 秒；等待结束再传一次，/mycli locate list 可先核对队友。';
    expect(w.cooperationGate('/mycli locate tp '+self.name.toUpperCase())).toContain('只把本人');
    receive(reply);
    expect(w.cooperationGate(to)).toBeNull();
    w.extensionCommandSubmitted(to);
    receive(reply);
    expect(w.cooperationGate('/mycli locate tp Third')).toContain('7 秒');
    expect(w.cooperationGate('/mycli locate list')).toBeNull();
    expect(w.cooperationGate('/mycli goto arena')).toBeNull();
    w.cooperationIdentity=()=>({...self,scope:'new-connection'});
    expect(w.cooperationGate(to)).toBeNull();
    w.cooperationIdentity=()=>self;
    vi.advanceTimersByTime(7000);
    expect(w.cooperationGate(to)).toBeNull();
    w.extensionCommandSubmitted(to);
    vi.advanceTimersByTime(5001);
    receive(reply);
    expect(w.cooperationGate(to)).toBeNull();
    w.extensionCommandSubmitted(to);
    receive('✦ 队友传送术已生效，消耗 8 魔力。');
    receive(reply);
    expect(w.cooperationGate(to)).toBeNull();
  }finally{vi.useRealTimers();}
});

const groupFrame={...party,type:'party',partyId:'fixture',queryOnly:true,selfUuid:uuid,leaderUuid:uuid,
  location:{world:{key:self.world}},memberCount:2,
  roster:party.roster.map((m,i)=>({...m,name:i?'Guest':self.name,position:[i*220,68,3],dimension:self.world}))};
const rallyFrame={...groupFrame,action:'gather',notifiedMembers:2,
  gathering:{schemaVersion:1,event:'party_gather',leaderUuid:uuid,goal:'arena'}};
const partyLine=(r:object)=>'MC_PARTY_STATE '+JSON.stringify(r);
const rallyCommand='/mycli social party gather arena';

it('uses the actual self roster for a pending invite, never a display alias or a recycled account',()=>{
  const {w,receive}=rig();
  w.extensionCommandSubmitted(invite);
  receive(partyLine({...groupFrame,selfUuid:peer}));
  expect(w.cooperationParty.waiting(self.scope,Date.now())).toBeTruthy();
  receive(partyLine({...groupFrame,location:{world:{key:'different'}}}));
  expect(w.cooperationParty.waiting(self.scope,Date.now())).toBeTruthy();
  receive(partyLine(groupFrame));
  expect(w.cooperationParty.waiting(self.scope,Date.now())).toBeUndefined();
  expect(w.cooperationGate(invite)).toContain('已在本人队伍');
  expect(w.cooperationGate('/mycli social party invite guest')).toContain('未重邀');
  expect(w.cooperationGate('/party invite Guest')).toContain('未重邀');
  expect(w.cooperationGate('/vortexrpg:party invite guest')).toContain('未重邀');
  w.bridge.bot.players.Guest.uuid=uuid.replace(/1$/u,'3');
  w.bridge.bot.players.NewName={uuid:peer};
  expect(w.cooperationGate(invite)).toBeNull();
  expect(w.cooperationParty.joined('different',Date.now(),'Guest',peer)).toBe(false);
  expect(w.cooperationParty.joined(self.scope,Date.now()+61_000,'Guest',peer)).toBe(false);
});
it('does not convert an explicit server rejection into a wait for a teammate',()=>{
  const {w,receive}=rig();
  w.extensionCommandSubmitted(invite);
  receive('[队伍 party_rejected] 已经在队伍中');
  expect(w.cooperationParty.waiting(self.scope,Date.now())).toBeUndefined();
});
it('protects only a confirmed recent rally in the same group and lets the wait expire',()=>{
  vi.useFakeTimers();
  try {
    const {w,receive}=rig();
    const kick='/mycli social party kick Guest',disband='/mycli guild party disband';
    for(const row of [groupFrame,{...rallyFrame,notifiedMembers:0},{...rallyFrame,leaderUuid:peer}]){
      receive(partyLine(row));expect(w.cooperationGate(kick)).toBeNull();
    }
    receive(partyLine(rallyFrame));
    vi.advanceTimersByTime(18_000);
    receive(partyLine(groupFrame));
    expect(w.cooperationGate(kick)).toContain('未拆队');
    expect(w.cooperationGate(disband)).toContain('未拆队');
    expect(w.cooperationGate('/party kick Guest')).toContain('未拆队');
    expect(w.cooperationGate(rallyCommand)).toContain('未重发');
    expect(w.cooperationGate('/mycli social party kick Other')).toBeNull();
    expect(w.cooperationGate('/mycli social party ready on')).toBeNull();
    expect(partyStatusBrief('[MC 系统] '+partyLine(groupFrame),true)).not.toContain('gather arena');
    vi.advanceTimersByTime(160_000);
    expect(w.cooperationGate(kick)).toContain('未拆队');
    receive(partyLine(groupFrame));
    vi.advanceTimersByTime(2_001);
    expect(w.cooperationGate(kick)).toBeNull();
    receive(partyLine(rallyFrame));
    receive(partyLine({...groupFrame,partyId:'new'}));
    expect(w.cooperationGate(disband)).toBeNull();
  } finally { vi.useRealTimers(); }
});
it('throttles repeated locate lists briefly without carrying names over a world or account change',()=>{
  vi.useFakeTimers();
  try {
    const {w,receive}=rig(),cmd='/mycli locate list';
    expect(w.cooperationGate(cmd)).toBeNull();
    w.extensionCommandSubmitted(cmd);
    const row='MC_PLAYER name=Guest dimension=minecraft:overworld x=1 y=62 z=-1 uuid=';
    receive(row+uuid);
    expect(w.cooperationGate(cmd)).not.toContain('Guest');
    receive(row+peer);
    expect(w.cooperationGate(cmd)).toContain('Guest');
    w.bridge.bot.players.Guest.uuid=uuid;
    expect(w.cooperationGate(cmd)).not.toContain('Guest');
    w.cooperationIdentity=()=>({...self,scope:'elsewhere'});
    expect(w.cooperationGate(cmd)).toBeNull();
    w.cooperationIdentity=()=>self;
    vi.advanceTimersByTime(10_001);
    expect(w.cooperationGate(cmd)).toBeNull();
  } finally { vi.useRealTimers(); }
});

const guildTrial={itemId:'contract:example',sourceId:'example',sourceSystem:'contract',group:'guild',
  taskKey:'contract:example',state:'active',readOnly:true,journalState:'in_progress',phase:'active',
  target:1,progress:0,remaining:1,nextCommand:'/mycli arena status',partyRequirement:'teammate_or_companion_combat',
  companionEligible:true,requiredFloor:2,missingConditions:['与伙伴一起通关试炼第 2 层']};
const personal=(row:Record<string,unknown>=guildTrial)=>({filter:'mine',readOnly:true,scope:'self',subjectUuid:uuid,items:[row]});
function chooseCompanion(){
  const ctx=rig(),c:Cooperation=ctx.w.cooperationParty;
  c.bind(self.scope,'',self.uuid);
  ctx.goals[0]={...ctx.goals[0],text:'试炼委托，和伙伴参战清层',target:'contract:example'};
  c.intent.journal(personal(),Date.now(),self.world,uuid);
  return {...ctx,c};
}
it('offers a verified companion route only for the selected personal contract, never an extra player or a win',()=>{
  const {w,c,goals}=chooseCompanion();
  expect(c.intent.ruleHint(Date.now())).toContain('第2层');
  expect(c.intent.companionChat('我在试炼集合平台等你',Date.now())).toContain('参战');
  expect(w.extensionGoalRequirement(Date.now())).toBeUndefined();
  expect(w.cooperationGate(enter)).toBeNull();
  expect(w.cooperationGate('/mycli arena checkpoint')).toContain('跳过');
  expect(c.players(self.scope,Date.now(),[peer])).toBe(1);
  goals[0].target='contract:different';
  expect(w.cooperationGate(enter)).toContain('未开场');
  goals[0].target='contract:example';
  goals[0].text='和其他玩家组队通关试炼';
  expect(w.cooperationGate(enter)).toContain('未开场');
  goals[0].text='伙伴参战试炼';
  w.extensionCommandSubmitted(invite);
  expect(w.cooperationGate(enter)).toContain('未开场');
});
it('requires current positive evidence and never downgrades an explicit player or novice requirement',()=>{
  for(const changed of [{partyRequirement:'teammate',companionEligible:false},
      {partyRequirement:'novice_teammate',companionEligible:false},{companionEligible:'true'},
      {partyRequirement:'teammate'}, {expiresAt:10}, {acceptedAt:Date.now()+120000}, {target:9}, {runId:'new'}, {requiredFloor:0}, {requiredFloor:'1'}, {partyRequirement:undefined,companionEligible:undefined,requiredFloor:undefined}]){
    const {w,c}=chooseCompanion();
    c.intent.journal(personal({...guildTrial,...changed}),Date.now(),self.world,uuid);
    expect(w.cooperationGate(enter)).toContain('未开场');
    if(changed.partyRequirement==='novice_teammate')expect(c.intent.ruleHint(Date.now())).toContain('新人');
  }
});
it('does not persist permission across sessions, stale reads, other worlds or a released assignment',()=>{
  vi.useFakeTimers();
  try{
    const {w,c}=chooseCompanion();
    vi.advanceTimersByTime(120001);
    expect(w.cooperationGate(enter)).toContain('未开场');
    for(const page of [{...personal(),subjectUuid:peer},personal({...guildTrial,worldKey:'other'}),
      personal({...guildTrial,subjectUuid:peer}),{...personal(),filter:'all'},personal({...guildTrial,taskKey:'contract:foreign'})]){
      c.intent.journal(page,Date.now(),self.world,uuid);
      expect(w.cooperationGate(enter)).toContain('未开场');
    }
    c.intent.journal(personal(),Date.now(),self.world,uuid);
    expect(w.cooperationGate(enter)).toBeNull();
    c.bind('new generation','',self.uuid);
    expect(w.cooperationGate(enter)).toContain('未开场');
    c.intent.journal(personal(),Date.now(),self.world,uuid);
    c.intent.journal(personal({...guildTrial,remaining:0,journalState:'ready_to_claim'}),Date.now(),self.world,uuid);
    expect(c.intent.ruleHint(Date.now())).toBeUndefined();
  }finally{vi.useRealTimers();}
});

it('accepts only a coherent attempt key, and defers to a real teammate once they have joined',()=>{
  const {w,c,receive}=chooseCompanion();
  const entry={...guildTrial,runId:uuid,acceptedAt:Date.now()-2000,taskKey:guildTrial.itemId+':'+uuid};
  c.intent.journal(personal(entry),Date.now(),self.world,uuid);
  expect(w.cooperationGate(enter)).toBeNull();
  receive(decorated);
  expect(w.cooperationGate(enter)).toContain('未开场');
  receive('MC_TRIAL_STATE '+JSON.stringify(preview));
  expect(w.cooperationGate(enter)).toBeNull();
});

it('samples only active admission timers without querying, rebinding or extending expiry',()=>{
  vi.useFakeTimers();
  try {
    const {w,goals,solo,ready,receive}=rig();
    const at=Date.now();
    const timers=()=>w.extensionActionGates(Date.now());
    const soloGate=()=>timers().find((g:{tool:string})=>g.tool==='command:solo.apocalypse');
    goals.pop();
    solo('3');
    expect(soloGate()).toBeUndefined();
    solo('4',['靴子']);
    const until=at+15*60_000;
    expect(soloGate()?.until).toBe(until);
    vi.advanceTimersByTime(5000);
    expect(soloGate()?.until).toBe(until);
    ready('adventure',['靴子']);
    expect(soloGate()).toBeUndefined();
    ready('apocalypse');
    expect(soloGate()).toBeUndefined();
    ready('apocalypse',['靴子']);
    expect(soloGate()?.until).toBe(until);
    w.locateTrip={scope:self.scope,at,until:at+12_000};
    w.extensionCommandSubmitted(invite);
    expect(timers()).toEqual([{tool:'command:locate.tp',until:at+12_000},{tool:'command:invite',until:Date.now()+180_000}]);
    w.cooperationIdentity=()=>({...self,scope:'changed'});
    expect(timers()).toEqual([]);
    w.cooperationIdentity=()=>self;
    vi.advanceTimersByTime(180_001);
    expect(timers()).toEqual([{tool:'command:solo.apocalypse',until}]);
    receive(decorated);
    expect(soloGate()).toBeUndefined();
    vi.advanceTimersByTime(15*60_000);
    expect(timers()).toEqual([]);
    expect(w.readPartyOnce).not.toHaveBeenCalled();
  } finally {vi.useRealTimers();}
});
