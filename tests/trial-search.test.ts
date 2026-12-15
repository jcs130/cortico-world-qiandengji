import {expect,it} from 'vitest';
import {TrialSearchState} from '../integrations/qiandengji/engine/trial-search.ts';
it('requests only a scoped, once-per-floor self read on broadcast, never a synthetic clearance',()=>{
  const s=new TrialSearchState(),world='minecraft:example',notice='【试炼塔·第3层】 第 3/15 层已通关。';
  const read=()=>s.requestClearCheck(notice,'Guest',world,2300);
  expect(read()).toBe(false);
  const start='MC_DUNGEON_START recipient=Guest floor=3 revision=1 run=';
  s.observe(start+'one','Guest',1000,world);
  expect(s.requestClearCheck(notice,'Other',world,2100)).toBe(false);
  expect(s.requestClearCheck(notice,'Guest','minecraft:other',2100)).toBe(false);
  expect(s.requestClearCheck(notice.replace('第3层','第2层'),'Guest',world,2100)).toBe(false);
  expect(read()).toBe(true);
  expect(read()).toBe(false);
  expect(s.facts(2300).floorCleared).not.toBe(true);
  s.observe(start+'two','Guest',2200,world);
  expect(read()).toBe(true);
  s.observe(start+'three','Guest',2200,world);
  s.relocate('Guest',world,2250);
  expect(read()).toBe(false);
  s.reset();
  expect(read()).toBe(false);
});
it('turns native self participation and remaining count into expiring search intent, never coordinates',()=>{
  const s=new TrialSearchState();
  const line='本人试炼：参赛中；全服试炼：第 12/15 层 · 沉潮书库，战斗中〔普通〕。奖励存进你的个人箱子，不自动进入背包。本层剩余 1 只怪物。';
  s.observe(line,'me',1000);expect(s.read(1001)).toMatchObject({remaining:1,observedAtMs:1000});
  expect(s.read(61000)).toBeUndefined();
  s.observe('玩家：'+line,'me',62000);expect(s.read(62000)).toBeUndefined();
  s.observe(line,'me',63000);s.observe('第 12/15 层已通关','me',64000);expect(s.read(64000)).toBeUndefined();
});
it('rejects another recipient, global-only state and clears dead/disconnected generations',()=>{
  const s=new TrialSearchState(),v={schemaVersion:1,activityType:'trial_tower',recipient:'me',active:true,participant:true,floor:4,maxFloor:15,remainingMobs:2};
  s.observe('MC_TRIAL_STATE '+JSON.stringify({...v,recipient:'other'}),'me',1000);expect(s.read(1000)).toBeUndefined();
  s.observe('MC_TRIAL_STATE '+JSON.stringify(v),'me',2000);expect(s.read(2000)?.remaining).toBe(2);
  s.observe('MC_TRIAL_STATE '+JSON.stringify({...v,participant:false}),'me',3000);expect(s.read(3000)).toBeUndefined();
  s.observe('MC_TRIAL_STATE '+JSON.stringify(v),'me',4000);s.reset();expect(s.read(4000)).toBeUndefined();
});

const active={schemaVersion:1,activityType:'trial_tower',recipient:'me',active:true,participant:true,
  run:'current',revision:29,floor:15,selfFloor:15,maxFloor:15,remainingMobs:1};
const terminal={schemaVersion:1,activityType:'trial_tower',recipient:'me',run:'current',revision:31,
  status:'completed',outcome:'won',reason:'cleared',floor:15};
const legacy='MC_DUNGEON status participant=false selfState=not_participating globalActive=false globalState=idle activityType=trial_tower selfFloor=15 remainingMobs=0 recipient=me';

// Sanitized 01:13:26 tower reply and its immediate text echo. The platform
// admitted a single player. The floor subsequently counted a companion too.
const party={presentCount:2,presentPlayers:1,presentCompanions:1};
const legacyParty={presentCount:2,presentPlayers:1,presentMaidAgents:1};
const trialRun='542b8c66-0000-4000-8000-000000000001';
const nativeParty=(change:Record<string,unknown>={})=>'MC_TRIAL_STATE '+JSON.stringify({
  ...active,run:trialRun,revision:3,worldKey:'minecraft:overworld',floor:2,selfFloor:2,remainingMobs:5,
  lifecycle:'active',canStart:false,startAvailability:'in_progress',groupRule:'party_on_platform',
  reason:'fight_remaining',nextCommand:'/mycli arena status',...legacyParty,
  lastOutcome:{run:'previous',revision:4,recipient:'me',outcome:'failed',reason:'party_defeated',floor:2},...change});
const echo='MC_DUNGEON status participant=true selfState=participating globalActive=true globalState=fighting'
  +' startAvailability=in_progress canStart=false activityType=trial_tower globalFloor=2 maxFloor=15 selfFloor=2'
  +' remainingMobs=5 trackedMobs=5 missingMobs=0 outsideMobs=0 downed=false lastOutcome=failed'
  +' lastFloor=2 lastReason=party_defeated recipient=me run='+trialRun+' revision=3';
function partyAt(s:TrialSearchState,now:number){
  const facts=s.facts(now);
  return 'party' in facts?facts.party:undefined;
}
it('reads a single companion count across server versions and rejects contradictory counts',()=>{
  for (const row of [{presentMaidAgents:undefined,presentCompanions:1},{presentCompanions:1}]) {
    const s=new TrialSearchState();
    s.observe(nativeParty(row),'me',1000);
    expect(partyAt(s,1001)).toStrictEqual(party);
  }
  const conflict=new TrialSearchState();
  conflict.observe(nativeParty({presentCompanions:2}),'me',1000);
  expect(partyAt(conflict,1001)).toBeUndefined();
});
it('retains current players and companions separately through an identical versioned echo without renewing the observation',()=>{
  const s=new TrialSearchState();
  s.observe('MC_TRIAL_ASSEMBLY {"schemaVersion":1,"phase":"result","runStarted":true,"enteredCount":1}','me',900);
  s.observe('MC_DUNGEON_START starter=me partySize=1 floor=1 recipient=me run='+trialRun+' revision=1','me',910);
  expect(partyAt(s,910)).toBeUndefined();
  s.observe(nativeParty(),'me',1000,'minecraft:overworld');
  expect(partyAt(s,1001)).toStrictEqual(party);
  s.observe('本人试炼：参赛中；全服试炼：第 2/15 层 · 沙漠遗迹，战斗中〔末日〕。奖励存进你的个人箱子，不自动进入背包。本层剩余 5 只怪物。','me',1002);
  s.observe(echo,'me',1030);
  expect(s.facts(1030)).toMatchObject({source:'MC_TRIAL_STATE',run:trialRun,revision:3,observedAtMs:1000,
    floor:2,remainingMobs:5,requiresStatusRead:false,guidance:{nextCommand:'/mycli arena status'}});
  expect(partyAt(s,60999)).toStrictEqual(party);
  s.observe(echo,'me',61000);
  expect(s.facts(61000)).toMatchObject({fresh:false,observedAtMs:1000});
  expect(partyAt(s,61000)).toBeUndefined();
});
it('retains a preparing-stage census when the localized echo omits the mob count, but accepts conflicting evidence',()=>{
  const s=new TrialSearchState();
  s.observe(nativeParty({remainingMobs:0}),'me',1000);
  const line='本人试炼：参赛中；全服试炼：第 2/15 层 · 沙漠遗迹，准备刷怪〔末日〕。奖励存进你的个人箱子，不自动进入背包。';
  s.observe(line,'me',1002);
  s.observe(echo.replace('fighting','preparing').replace('remainingMobs=5','remainingMobs=0'),'me',1004);
  expect(s.facts(1020)).toMatchObject({source:'MC_TRIAL_STATE',observedAtMs:1000,party});
  s.observe(line.replace('2/15','3/15'),'me',1050);
  expect(partyAt(s,1050)).toBeUndefined();
});
it('updates dynamic counts on a same-revision native observation and drops them on a conflicting summary',()=>{
  const s=new TrialSearchState();
  s.observe(nativeParty(),'me',1000);
  s.observe(nativeParty({presentPlayers:2,presentMaidAgents:0}),'me',1100);
  expect(partyAt(s,1100)).toStrictEqual({presentCount:2,presentPlayers:2,presentCompanions:0});
  s.observe(nativeParty({revision:2}),'me',1110);
  expect(s.facts(1110)).toMatchObject({revision:3,observedAtMs:1100,party:{presentPlayers:2}});
  s.observe(echo.replace('remainingMobs=5','remainingMobs=1'),'me',1200);
  expect(s.facts(1200)).toMatchObject({remainingMobs:1,observedAtMs:1200,requiresStatusRead:true});
  expect(partyAt(s,1200)).toBeUndefined();
});
it('keeps the participants through both wait_next_floor echoes, including the last tick without a countdown',()=>{
  for(const timer of [{intermission:true,nextFloor:3,waitSeconds:8},{}]){
    const s=new TrialSearchState();
    s.observe(nativeParty({reason:'wait_next_floor',remainingMobs:0,...timer}),'me',500);
    s.observe('本人试炼：参赛中；全服试炼：第 2/15 层 · 试炼室，约 0 秒后自动下楼〔普通〕。奖励存进你的个人箱子，不自动进入背包。','me',501);
    s.observe(echo.replace('fighting','cleared').replace('remainingMobs=5','remainingMobs=0'),'me',502);
    expect(s.facts(503)).toMatchObject({floorCleared:true,source:'MC_TRIAL_STATE',party,observedAtMs:500,requiresStatusRead:false});
  }
});
it('does not infer a floor clear from no mobs, waiting for spawn, or contradictory floor data',()=>{
  for(const change of [{reason:'wait_spawn'},{reason:'wait_clear'},{globalState:'fighting'},{floor:3},{nextFloor:4},{participant:false},{run:undefined}]){
    const s=new TrialSearchState();
    s.observe(nativeParty({reason:'wait_next_floor',remainingMobs:0,...change}),'me',1000);
    expect(s.facts(1001).floorCleared).toBe(false);
  }
});
it('does not carry a floor census into a different run, floor, terminal or reset',()=>{
  const result='MC_TRIAL_RESULT '+JSON.stringify({...terminal,run:trialRun,revision:6,floor:3,
    status:'cancelled',outcome:'failed',reason:'party_defeated'});
  for(const line of ['【试炼塔·第3层】 进入第 3/15 层',result,
    nativeParty({run:'next',revision:1,presentPlayers:undefined}),
    echo.replace('revision=3','revision=4'),echo.replace(trialRun,'next')]){
    const s=new TrialSearchState();
    s.observe(nativeParty(),'me',1000);
    expect(partyAt(s,1001)).toStrictEqual(party);
    s.observe(line,'me',1100);
    expect(partyAt(s,1100),line).toBeUndefined();
  }
  const s=new TrialSearchState();
  s.observe(nativeParty(),'me',1000);s.reset();
  expect(partyAt(s,1100)).toBeUndefined();
});
it('does not infer attendance from missing, malformed, contradictory or foreign counters',()=>{
  for(const change of [{recipient:'other'},{activityType:'site_dungeon'},{active:false},{participant:false},
    {run:undefined},{revision:undefined},{presentCount:undefined},{presentPlayers:undefined},{presentMaidAgents:undefined},
    {presentPlayers:'1'},{presentCount:3},{presentCount:1},{presentPlayers:-1,presentMaidAgents:3},
    {presentPlayers:0.5,presentMaidAgents:1.5},{presentCount:null},{presentPlayers:3,presentMaidAgents:-1}]){
    const s=new TrialSearchState();
    s.observe(nativeParty(change),'me',1000);
    expect(partyAt(s,1001),JSON.stringify(change)).toBeUndefined();
  }
});
it('keeps native guidance when the same query emits an unversioned legacy echo, without extending its lifetime',()=>{
  const s=new TrialSearchState();
  s.observe('MC_TRIAL_STATE '+JSON.stringify({...active,run:undefined,revision:undefined,active:false,participant:false,remainingMobs:0,
    reason:'reach_trial_entrance',nextCommand:'/mycli goto arena',canStart:false}),'me',1000);
  s.observe(legacy,'me',1040);
  expect(s.facts(1040)).toMatchObject({source:'MC_TRIAL_STATE',observedAtMs:1000,guidance:{nextCommand:'/mycli goto arena'},requiresStatusRead:false});
  s.observe(legacy,'me',61000);
  expect(s.facts(61000)).toMatchObject({fresh:false,guidance:null,requiresStatusRead:true,observedAtMs:1000});
  s.observe(legacy.replace('participant=false','participant=true').replace('globalActive=false','globalActive=true').replace('remainingMobs=0','remainingMobs=2'),'me',62000);
  expect(s.facts(62000)).toMatchObject({source:'MC_DUNGEON status',participant:true,remainingMobs:2,guidance:null,requiresStatusRead:true});
});
it('does not resurrect a native completed run from an unversioned summary',()=>{
  const s=new TrialSearchState();s.observe('MC_TRIAL_STATE '+JSON.stringify(active),'me',1000);
  s.observe('MC_TRIAL_RESULT '+JSON.stringify(terminal),'me',2000);
  s.observe(legacy.replace('participant=false','participant=true').replace('globalActive=false','globalActive=true').replace('remainingMobs=0','remainingMobs=1'),'me',2100);
  expect(s.read(2100)).toBeUndefined();expect(s.facts(2100)).toMatchObject({source:'MC_TRIAL_RESULT',run:'current',revision:31,requiresStatusRead:true});
});
it('retires the matching active room on native terminal without claiming pickup or exit',()=>{
  const s=new TrialSearchState();s.observe('MC_TRIAL_STATE '+JSON.stringify(active),'me',1000);
  s.observe('MC_TRIAL_RESULT '+JSON.stringify(terminal),'me',2000);
  expect(s.read(2000)).toBeUndefined();
  expect(s.facts(2000)).toMatchObject({active:false,participant:false,floorCleared:false,remainingMobs:null,
    terminal:{outcome:'won'},query:'trial.status'});
  s.observe('MC_TRIAL_STATE '+JSON.stringify(active),'me',2100);
  expect(s.facts(2100)).toMatchObject({active:false,revision:31});
});
it.each([{recipient:'other'},{run:'old'},{revision:28},{activityType:'dungeon'},{schemaVersion:2},{status:'running'},{outcome:'unknown'}])
('ignores uncorrelated or invalid terminal %j',change=>{
  const s=new TrialSearchState();s.observe('MC_TRIAL_STATE '+JSON.stringify(active),'me',1000);
  s.observe('MC_TRIAL_RESULT '+JSON.stringify({...terminal,...change}),'me',2000);
  expect(s.read(2000)?.remaining).toBe(1);expect(s.facts(2000)).toMatchObject({active:true});
});
it.each(['null','[]','{}','broken'])('ignores malformed terminal %s',text=>{
  const s=new TrialSearchState();s.observe('MC_TRIAL_STATE '+JSON.stringify(active),'me',1000);
  expect(()=>s.observe('MC_TRIAL_RESULT '+text,'me',2000)).not.toThrow();expect(s.read(2000)?.remaining).toBe(1);
});
it('projects trusted current travel guidance, expires it and replaces it on new state',()=>{
  const s=new TrialSearchState();const value={...active,run:undefined,revision:undefined,active:false,participant:false,
    floor:0,remainingMobs:0,reason:'reach_trial_entrance',nextCommand:'/mycli goto arena',nextAction:'Return using the server route',canStart:false};
  s.observe('MC_TRIAL_STATE '+JSON.stringify(value),'me',1000);
  expect(s.facts(1001)).toMatchObject({guidance:{source:'server',automaticExecution:false,nextCommand:'/mycli goto arena',
    entryTravel:{step:{skill:'server_travel',at:[-590,91,-314]}}}});
  expect(s.read(1001)).toBeUndefined();expect(s.facts(61000)).toMatchObject({guidance:null});
  s.observe('MC_TRIAL_STATE '+JSON.stringify(active),'me',62000);
  expect(s.facts(62000)).toMatchObject({guidance:null});
});
it('retires trial mode on return without death and accepts only a correlated next room',()=>{
 const room='minecraft:overworld', s=new TrialSearchState();
 const entered='【试炼塔·第2层】 已传送 1 位登记参赛者进入第 2/15 层：沙漠遗迹。';
 const start='MC_DUNGEON_START partySize=1 floor=1 recipient=me run='+trialRun+' revision=1';
 s.observe(entered,'me',2);expect(s.inRoom(3)).toBe(false);
 s.observe(start,'me',10,room);expect(s.inRoom(11)).toBe(true);
 s.observe('【试炼塔·第1层】 第 1/15 层已通关。','me',20);expect(s.inRoom(21)).toBe(false);
 s.relocate('me',room,11000);expect(s.inRoom(11001)).toBe(false);
 s.observe(entered,'me',11004);expect(s.inRoom(11005)).toBe(true);
 s.relocate('me',room,42000);expect(s.inRoom(42001)).toBe(false);
 s.observe('MC_TRIAL_RESULT '+JSON.stringify({...terminal,run:trialRun,revision:4,status:'cancelled',outcome:'failed',floor:2}),'me',42116,room);
 s.observe(entered.replaceAll('2','3'),'me',42118);expect(s.inRoom(42119)).toBe(false);
 expect(s.inRoom(50000)).toBe(false);
});
it('rejects stale or unrelated transitions, expires trial mode and honours personal status',()=>{
 const s=new TrialSearchState();
 s.observe(nativeParty(),'me',1000);expect(s.inRoom(1001)).toBe(true);
 s.observe('MC_TRIAL_RESULT '+JSON.stringify({...terminal,run:'other'}),'me',1100);expect(s.inRoom(1101)).toBe(true);
 s.observe(legacy,'me',1200);expect(s.inRoom(1201)).toBe(false);
 s.observe(nativeParty(),'me',2000);expect(s.inRoom(182000)).toBe(false);
 s.relocate('me','minecraft:elsewhere',182010);
 s.observe('已传送 1 位登记参赛者进入第 3/15 层：下一层。','me',182014);expect(s.inRoom(182015)).toBe(false);
 s.observe(nativeParty(),'me',183000);expect(s.inRoom(183001)).toBe(true);
 s.observe('MC_TRIAL_RESULT '+JSON.stringify({...terminal,run:trialRun,revision:4}),'me',183010);
 expect(s.inRoom(183011)).toBe(false);
});

it('keeps a reused pre-entry read from being treated as fresh participant evidence',()=>{
  const s=new TrialSearchState();
  const receipt={phase:'replied',reused:true,endedAt:new Date(1000).toISOString()};
  s.observe('MC_DUNGEON_START recipient=other run=run-a revision=1 floor=1','self',1100);
  expect(s.predatesStart(receipt)).toBe(false);
  s.observe('MC_DUNGEON_START recipient=self run=run-b revision=1 floor=1','self',1200);
  expect(s.predatesStart(receipt)).toBe(true);
  expect(s.predatesStart({...receipt,reused:false})).toBe(false);
  expect(s.predatesStart({...receipt,endedAt:new Date(1300).toISOString()})).toBe(false);
  s.reset();
  expect(s.predatesStart(receipt)).toBe(false);
});

it('shows one companion count in query data and both text copies without rewriting raw evidence or chat',async()=>{
  const {presentCensus,censusLine}=await import('../integrations/qiandengji/engine/companion-view.ts');
  const raw={...legacyParty,description:'presentMaidAgents is a literal player message'};
  for(const [query,tag] of [['trial.status','MC_TRIAL_STATE'],['dungeon.status','MC_SITE_DUNGEON_STATE']]){
    const line=tag+' '+JSON.stringify(raw);
    const envelope={requestId:'test',query,phase:'replied',reply:{ok:true,text:line,data:raw}};
    const before=JSON.stringify(envelope);
    const updated=presentCensus('observed\n'+before,envelope)!;
    expect(updated.data.reply.data).toEqual({...party,description:raw.description});
    expect(JSON.parse(updated.text.split('\n')[1])).toEqual(updated.data);
    expect(updated.data.reply.text).toEqual(tag+' '+JSON.stringify({...raw,presentMaidAgents:undefined,presentCompanions:1}));
    expect(JSON.stringify(envelope)).toBe(before);
    expect(censusLine('<player> '+line)).toBe('<player> '+line);
    expect(censusLine('[MC 插件] '+line)).toContain('"presentCompanions":1');
  }
});
