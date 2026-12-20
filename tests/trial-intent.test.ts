import {mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {afterEach,describe,expect,it,vi} from 'vitest';
import {executionFeedbackContext} from 'agent-mc-world/context';
import {GuildContracts} from '../integrations/qiandengji/engine/guild-contracts.ts';
import {Cooperation} from '../integrations/qiandengji/engine/cooperation.ts';
import {attemptScope,RpgProgress} from '../integrations/qiandengji/engine/rpg-progress.ts';
import {QiandengjiEngine} from '../integrations/qiandengji/engine/world.ts';
import {TrialSearchState} from '../integrations/qiandengji/engine/trial-search.ts';

const uuid='00000000-0000-4000-8000-000000000001', peer=uuid.replace(/1$/u,'2');
const world='minecraft:overworld', enter='/mycli arena start',confirm=enter+' confirm '+peer;
const rule='邀请一位伙伴组队（需两人都在线），一起通关试炼第 1 层。';
const dir=()=>mkdtempSync(join(tmpdir(),'trial-intent-'));
let folder:string|undefined;
afterEach(()=>{vi.useRealTimers();if(folder)rmSync(folder,{recursive:true});folder=undefined;});
function rig(scope='old',owner='host-A:'+uuid){
  const goals:any[]=[],progress=new RpgProgress();progress.bind(world);
  const bot={username:'Tester',player:{uuid},players:{Guest:{uuid:peer}},chat:vi.fn()};
  const cooperationParty=new Cooperation();
  const w=Object.assign(Object.create(QiandengjiEngine.prototype),{
    bridge:{bot},cooperationParty,trialSearch:new TrialSearchState(),combatSpells:{noteTargetFeedback:vi.fn()},
    progressHere:()=>progress,goalTable:()=>({list:goals}),readPartyOnce:vi.fn(),noteGoalContact:vi.fn(),
    goalAdjustment:()=>({phase:'invite',cue:'改约 Guest'}),maidPort:{},maidWrites:new Map(),
    paceConnectedCommand:(_b:unknown,_s:unknown,send:()=>void)=>send(),
    cooperationIdentity:()=>{cooperationParty.bind(scope,folder??'',owner);return {name:bot.username,uuid,world,scope};},
    checkStore:()=>null
  });
  const receive=(line:string)=>w.extensionServerFeedback(line);
  const check=(command=enter)=>w.extensionCommandAdmission(command);
  const roster=()=>receive('MC_PARTY_STATE '+JSON.stringify({schemaVersion:1,selfUuid:uuid,action:'status',success:true,
    inParty:true,roster:[{uuid,online:true},{uuid:peer,online:true}]}));
  const platform=(others:string[])=>receive('MC_TRIAL_ASSEMBLY '+JSON.stringify({schemaVersion:1,phase:'confirmation_required',
    groupRule:'party_on_platform',runStarted:false,admissibleOnConfirmationCount:others.length+1,
    requiresConfirmation:true,confirmationId:peer,expiresAt:Date.now()+5000,
    members:[uuid,...others].map(uuid=>({uuid,canEnterOnConfirmation:true}))}));
  return {check,bot,w,goals,receive,roster,platform};
}
const offerStatus={type:'MC_MARKET_STATUS',schemaVersion:1,task:'tm_companion_trial',phase:'perform_action',
  progress:0,target:1,remaining:1,command:'/mycli arena status',nextCommand:'/mycli arena status',
  nextAction:'至少两名队友共同通关试炼场第 2 层；一般也可一个人单独练习。'};
function server(w:any,line:string,source?:string){
  w.emit('minecraft.chat',line,false,{meta:{executionFeedback:executionFeedbackContext(line)}},source);
}
it('does not suggest a stranger while the current party is unknown, including after roster expiry',()=>{
  vi.useFakeTimers();
  const {w,receive}=rig();
  const line='[MC 插件] '+JSON.stringify(offerStatus);
  const need=()=>w.extensionGoalRequirement(Date.now());
  server(w,line,'Guest');
  expect(w.readPartyOnce).not.toHaveBeenCalled();
  server(w,line,'server-extension');
  expect(w.readPartyOnce).toHaveBeenCalledTimes(1);
  expect(need()).toMatchObject({recheckOnly:true,verify:expect.stringContaining('party.status')});
  receive('MC_PARTY_STATE '+JSON.stringify({schemaVersion:1,selfUuid:uuid,action:'status',success:true,
    inParty:true,roster:[{uuid,online:true},{name:'Guest',uuid:peer,online:true}]}));
  server(w,line,'server-extension');
  expect(w.readPartyOnce).toHaveBeenCalledTimes(1);
  expect(need()).toMatchObject({confirmed:2,participationReady:false,verify:expect.stringContaining('帮对方')});
  vi.advanceTimersByTime(60_001);
  expect(need().recheckOnly).toBe(true);
  server(w,line,'server-extension');
  expect(w.readPartyOnce).toHaveBeenCalledTimes(2);
  receive('MC_PARTY_STATE '+JSON.stringify({schemaVersion:1,selfUuid:uuid,action:'status',success:true,
    inParty:false,roster:[]}));
  expect(need().recheckOnly).toBeUndefined();
  expect(need().invite).toContain('"to":"{account}"');
});
it('uses the authenticated personal market status, never a copied notice, to require two eligible entrants',()=>{
  vi.useFakeTimers();
  const {w,check,roster,platform,receive}=rig();
  const line='[MC 插件] '+JSON.stringify(offerStatus);
  server(w,line,'Guest');
  server(w,'[MC 插件] '+JSON.stringify({...offerStatus,progress:1}),'server-extension');
  expect(check()).toBeNull();
  server(w,line,'server-extension');
  expect(check()).toContain('未开场');
  roster();platform([]);expect(check(confirm)).toContain('未开场');
  platform([peer]);expect(check(confirm)).toBeNull();
  receive('已放弃公会委托：结伴向前。');
  expect(check()).toBeNull();
});
it('checks stale party speakers against a fresh named roster before suggesting help, and drops late or mismatched lines',()=>{
  vi.useFakeTimers();
  const {w,receive}=rig();
  const help=w.notePeerPlan=vi.fn(()=>true);
  const line='[MC 系统] 千灯纪 » [Party] ★ Guest: 我在找山地，装备也缺几件，先缓缓。';
  const roster=(name:string)=>receive('MC_PARTY_STATE '+JSON.stringify({schemaVersion:1,selfUuid:uuid,action:'status',success:true,
    inParty:true,roster:[{uuid,online:true,name:'Tester'},{uuid:peer,online:true,name}]}));
  server(w,line,'Guest');expect(w.readPartyOnce).not.toHaveBeenCalled();
  server(w,line);expect(help).not.toHaveBeenCalled();
  expect(w.readPartyOnce).toHaveBeenCalledOnce();
  roster('Other');expect(help).not.toHaveBeenCalled();
  vi.advanceTimersByTime(61_000);
  server(w,line);vi.advanceTimersByTime(31_000);roster('Guest');
  expect(help).not.toHaveBeenCalled();
  vi.advanceTimersByTime(61_000);
  server(w,line);vi.advanceTimersByTime(350);roster('Guest');
  expect(help).toHaveBeenCalledWith('Guest','party','我在找山地，装备也缺几件，先缓缓。',Date.now()-350);
  server(w,line);expect(help).toHaveBeenCalledTimes(2);
});
it('keeps two concurrent party proposals separate while waiting for membership',()=>{
  vi.useFakeTimers();
  const {w,bot,receive}=rig();
  const id2=uuid.replace(/1$/u,'3');
  Object.assign(bot.players,{Scout:{uuid:id2}});
  const help=w.notePeerPlan=vi.fn((_account:string)=>true);
  server(w,'[MC 系统] 千灯纪 » [Party] Guest: 我还缺头盔。');
  server(w,'[MC 系统] 千灯纪 » [Party] Scout: 我想找一片森林。');
  receive('MC_PARTY_STATE '+JSON.stringify({schemaVersion:1,selfUuid:uuid,action:'status',success:true,
    inParty:true,roster:[{uuid,online:true,name:'Tester'},{uuid:peer,online:true,name:'Guest'},{uuid:id2,online:true,name:'Scout'}]}));
  expect(help.mock.calls.map(c=>c[0])).toEqual(['Guest','Scout']);
});
it('checks a rendezvous before bouncing back to the trial while leaving emergency exits available',()=>{
  vi.useFakeTimers();
  const {w,bot,receive,check}=rig();
  Object.assign(bot,{health:20,entity:{}});
  server(w,'[MC 插件] '+JSON.stringify(offerStatus),'server-extension');
  w.extensionCommandSubmitted('/mycli locate tp Guest');
  receive('已安全抵达 Guest 身边。 dimension=minecraft:overworld x=7 y=65 z=15');
  expect(check('/mycli goto arena')).toContain('刚到 Guest');
  expect(check('/mycli goto guild')).toBeNull();
  Object.assign(bot,{health:7});
  expect(check('/mycli goto arena')).toBeNull();
  Object.assign(bot,{health:20});
  vi.advanceTimersByTime(12_000);
  expect(check('/mycli goto arena')).toBeNull();
});
it('never describes a one-person party as an accepted invitation in chat or voice',async()=>{
  vi.useFakeTimers();
  const {w,receive,roster}=rig(),send=vi.fn(async()=>({text:'sent'}));
  const stub=vi.spyOn(Object.getPrototypeOf(QiandengjiEngine.prototype),'tools')
    .mockReturnValue(['mc_chat','mc_voice'].map(name=>({name,handler:send})));
  try{
    const [chat,voice]=w.tools();
    const text='队伍邀请你接受了，来平台吧！';
    w.extensionCommandSubmitted('/mycli social party invite Guest');
    receive('MC_PARTY_STATE '+JSON.stringify({schemaVersion:1,selfUuid:uuid,action:'status',success:true,
      inParty:true,roster:[{uuid,online:true}]}));
    expect((await chat.handler({text,to:'Guest'},{})).failed).toBe(true);
    expect((await voice.handler({action:'speak',text},{})).failed).toBe(true);
    expect(send).not.toHaveBeenCalled();
    for(const question of ['你已经入队了吗？','你接受组队邀请了吗？','邀请发了，方便一起玩吗？'])
      await chat.handler({text:question,to:'Guest'},{});
    expect(send).toHaveBeenCalledTimes(3);
    roster();
    await chat.handler({text,to:'gUeST'},{});
    await voice.handler({action:'speak',text},{});
    expect(send).toHaveBeenCalledTimes(5);
    expect((await chat.handler({text,to:'Other'},{})).failed).toBe(true);
    vi.advanceTimersByTime(61_000);
    expect((await voice.handler({action:'speak',text},{})).failed).toBe(true);
  }finally{stub.mockRestore();}
});
it('keeps the player contract and dispatched maid invitation through restart but discards prior roster evidence',async()=>{
  vi.useFakeTimers();folder=dir();
  const a=rig();
  a.receive('已接公会委托：结伴向前。'+rule);
  const args={action:'chat',maidId:peer,requestId:'ask-1',text:'伙伴，公会委托要两人组队通关试炼第1层。我在集合平台等你，一起开场吧！'};
  expect((await a.w.invokeMaidTool(args,{})).text).toContain('不计入参赛玩家数');
  await a.w.invokeMaidTool(args,{});
  expect(a.bot.chat).toHaveBeenCalledTimes(1);
  expect(readFileSync(join(folder,readdirSync(folder)[0]),'utf8')).not.toContain('等你');
  vi.advanceTimersByTime(2000);
  expect(a.check()).toContain('改约 Guest');
  expect(a.w.extensionGoalRequirement(Date.now())).toMatchObject({required:2,confirmed:1,slots:[]});
  a.roster();a.platform([peer]);expect(a.check()).toBeNull();
  const b=rig('new');
  expect(b.check(confirm)).toContain('伙伴');
  expect(rig('new','host-B:'+uuid).check(confirm)).toBeNull();
  expect(rig('new','host-A:'+peer).check(confirm)).toBeNull();
  b.roster();b.platform([]);expect(b.check(confirm)).toContain('trial.status');
  b.platform([peer]);expect(b.check(confirm)).toBeNull();
  expect(b.check(enter+' confirm '+uuid)).toContain('未开场');
  vi.advanceTimersByTime(5000);expect(b.check(confirm)).toContain('未开场');
  vi.advanceTimersByTime(181000);
  expect(b.check(confirm)).toContain('试炼');
  b.goals.push({slot:1,text:'另开试炼塔单人练习',at:Date.now(),status:'active'});
  expect(b.check()).toBeNull();
  b.goals.pop();expect(b.check()).toContain('未开场');
  b.receive('已放弃公会委托：结伴向前。');expect(b.check()).toBeNull();
});
it('recognizes verified self missing conditions without a run ID, never offers or another player',()=>{
  const a=rig();
  const page=(subjectUuid=uuid,more={})=>'MC_JOURNAL '+JSON.stringify({
    schemaVersion:1,type:'journal',scope:'self',readOnly:true,subjectUuid,filter:'mine',groups:['guild','skills'],
    page:1,pages:1,pageSize:7,counts:{accepted:1,in_progress:1,paused:0,ready_to_turn_in:0,ready_to_claim:0,blocked:0,closed:2,available:3,sourcesPending:0},
    items:[{group:'guild',sourceSystem:'contract',itemId:'contract:sample',sourceId:'sample',title:'任意标题',state:'active',
      progress:0,target:1,journalState:'in_progress',nextCommand:enter,missingConditions:[rule],...more}]});
  a.receive(page(peer));a.receive(page(uuid,{journalState:'available'}));expect(a.check()).toBeNull();
  a.receive(page());expect(a.check(confirm)).toContain('参赛玩家');
  a.w.progressHere=()=>({cooperation:()=>({stale:false,companionWitness:true}),observe:()=>undefined});
  expect(a.check()).toContain('参赛玩家');
  a.w.goalAdjustment=()=>undefined;
  a.receive('当前没有在办的委托。');expect(a.check()).toBeNull();
});
it('rejects display labels and self before either native party alias can bypass admission',()=>{
  const a=rig();
  for(const route of ['guild','social']){
    const prefix='/mycli '+route+' party invite ';
    for(const target of ['站点商人·甲','TESTER','Guest Other','']){
      expect(a.check(prefix+target)).toContain('保留目标');
      expect(a.w.extensionAdmission([{skill:'chat',text:prefix+target}])).toContain('未发邀请');
    }
    expect(a.check(prefix+'Guest --json')).toBeNull();
    expect(a.check('/mycli '+route+' party status')).toBeNull();
  }
  expect(a.bot.chat).not.toHaveBeenCalled();
});
it('resumes pending native invites without reissuing or counting silence as acceptance',()=>{
  vi.useFakeTimers();folder=dir();
  const invite='/mycli social party invite Guest';
  rig().w.extensionCommandSubmitted(invite);
  const b=rig('after');
  expect(b.check(confirm)).toContain('送达待核');
  expect(b.check(invite)).toContain('勿重复');
  expect(b.check('/mycli arena status')).toBeNull();
  vi.advanceTimersByTime(180001);
  expect(b.check('/mycli social party invite Other')).toBeNull();
  expect(b.check()).toBeNull();
  expect(b.bot.chat).not.toHaveBeenCalled();
});
it('preserves a witnessed companion route, isolates undispatched chat and bounds a local promise',async()=>{
  vi.useFakeTimers();
  const a=rig();
  const invite={action:'chat',maidId:peer,requestId:'come-1',text:'试炼集合平台等你，一起开场吧！'};
  const pace=a.w.paceConnectedCommand;
  a.w.paceConnectedCommand=()=>({failed:true,text:'offline'});
  await a.w.invokeMaidTool(invite,{});
  expect(a.check()).toBeNull();
  a.w.paceConnectedCommand=pace;
  await a.w.invokeMaidTool(invite,{});
  expect(a.check()).toContain('未开场');
  vi.advanceTimersByTime(180000);expect(a.check()).toBeNull();
  a.w.progressHere=()=>({cooperation:()=>({stale:false,companionWitness:true})});
  a.w.goalAdjustment=()=>undefined;
  expect((await a.w.invokeMaidTool({...invite,requestId:'come-2'},{})).text).toContain('参战与清层');
  expect(a.check()).toBeNull();
});
it('does not let an older practice slot override a team commitment, but allows deliberate refocus',()=>{
  const a=rig();
  const practice={slot:1,at:10,text:'单人练习试炼',resumedAt:0};
  a.goals.push(practice,{slot:2,at:20,text:'组队通关试炼塔第一层'});
  expect(a.check()).toContain('未开场');
  practice.resumedAt=30;
  expect(a.check()).toBeNull();
});
it('keeps the specific team floor after a reconnect without a fresh journal',()=>{
  const a=rig();
  const goal={slot:1,at:10,text:'试炼塔委托：与一名在线真人玩家组队通关第 1 层'};
  a.goals.push(goal);
  a.roster();a.platform([peer]);
  expect(a.check('/mycli arena rest')).toContain('跳过目标层');
  expect(a.check(enter)).toBeNull();
  goal.text='试炼塔委托：组队通关第 11 层';
  expect(a.check('/mycli arena rest')).toBeNull();
});
it('checks both arena names and all checkpoint aliases against the actual required floor',()=>{
  for(const closed of ['已放弃「并肩」，本次进度清零；可重新接单。','委托交付成功！声望 +8，绿宝石 ×3及额外奖励已存入个人试炼箱。']){
    const a=rig();
    a.receive('已接公会委托：并肩。和至少一位队友一起通关试炼第 2 层。');
    expect(a.check('/mycli 试炼 start')).toContain('未开场');
    a.roster();a.platform([peer]);
    for(const arena of ['arena','试炼']){
      for(const sub of ['checkpoint','驿站','rest'])
        expect(a.check('/mycli '+arena+' '+sub+' confirm '+peer)).toContain('跳过目标层');
      expect(a.check('/mycli '+arena+' start')).toBeNull();
    }
    a.receive(closed);
    expect(a.check('/mycli 试炼 驿站')).toBeNull();
  }
});

it('separates verified companions and players before sending in chat, speech and native dialogue',async()=>{
  const {w,receive,bot}=rig(),send=vi.fn(async()=>({text:'sent'}));
  const stub=vi.spyOn(Object.getPrototypeOf(QiandengjiEngine.prototype),'tools')
    .mockReturnValue(['mc_chat','mc_voice'].map(name=>({name,handler:send})));
  w.maids={summary:()=>[{name:'同伴甲',maidId:peer}]};
  try{
    receive('已接公会委托：示例。'+rule);
    const [chat,voice]=w.tools();
    for(const [tool,args] of [[chat,{text:'同伴甲快入队！站在平台上我就能开场了'}],
      [chat,{text:'你入队了我们就可以开场了',to:'同伴甲'}],
      [voice,{text:'还差一位队友，邀请同伴甲一起来通关试炼第1层',action:'speak'}]] as const){
      const result=await tool.handler(args,{});
      expect(result).toMatchObject({failed:true,data:{sent:false,terminal:true,retryable:false}});
      expect(result.text).toContain('玩家');
    }
    const result=await w.invokeMaidTool({action:'chat',maidId:peer,requestId:'test-1',text:'还差一位队友，邀请你一起通关试炼第1层'}, {});
    expect(result).toMatchObject({failed:true,data:{sent:false,terminal:true}});
    expect(bot.chat).not.toHaveBeenCalled();expect(send).not.toHaveBeenCalled();
    expect(w.maidWrites.size).toBe(0);
    for(const text of ['同伴甲，一起散步吧','同伴甲，玩家才能入队，我们先补给。','同伴甲，你能请朋友入队吗？',
      '同伴甲乙快入队！','Guest 快入队，同伴甲在旁边等。','同伴甲，来一起参战吧。','同伴甲，别再等我入队了']){
      expect(await chat.handler({text},{}),text).toEqual({text:'sent'});
    }
    expect(await chat.handler({to:'Guest',text:'快入队吧，同伴甲会在旁边等。'},{})).toEqual({text:'sent'});
    bot.players['同伴甲']={uuid:uuid};
    await chat.handler({text:'同伴甲快入队！'},{});
    expect(send).toHaveBeenCalledTimes(9);
    await w.invokeMaidTool({action:'chat',maidId:peer,requestId:'test-2',text:'同伴甲，一起散步吧。'},{});
    expect(bot.chat).toHaveBeenCalledTimes(1);
  }finally{stub.mockRestore();}
});

it('makes a refused start terminal without dispatch and does not cache a negative decision after new evidence',async()=>{
  const {w,receive,roster,platform}=rig(),send=vi.fn(async()=>({text:'submitted'}));
  const stub=vi.spyOn(Object.getPrototypeOf(QiandengjiEngine.prototype),'tools')
    .mockReturnValue([{name:'mc_command',handler:send}]);
  try{
    receive('已接公会委托：示例。'+rule);
    const [cmd]=w.tools(),call=()=>cmd.handler({action:'run',command:enter},{});
    const first=await call();
    expect(first).toMatchObject({failed:true,data:{sent:false,terminal:true,retryable:false}});
    const second=await call();
    expect(second.text).toContain('未开场');
    expect(second.text).toContain('未变化');
    expect(send).not.toHaveBeenCalled();
    roster();platform([peer]);
    expect((await call()).text).toBe('submitted');
    expect(send).toHaveBeenCalledTimes(1);
  }finally{stub.mockRestore();}
});

it('clarifies a legacy online player slot only for an active self journal and a known companion',async()=>{
  vi.useFakeTimers();
  const {w,receive}=rig(),send=vi.fn(async()=>({text:'sent'}));
  const stub=vi.spyOn(Object.getPrototypeOf(QiandengjiEngine.prototype),'tools')
    .mockReturnValue(['mc_chat','mc_voice'].map(name=>({name,handler:send})));
  w.maids={summary:()=>[{name:'伙伴甲',maidId:peer}]};
  const data={type:'journal',schemaVersion:1,readOnly:true,subjectUuid:uuid,scope:'self',filter:'mine',groups:['guild','skills'],pages:1,page:1,
    pageSize:7,counts:{accepted:1,in_progress:1,paused:0,ready_to_turn_in:0,ready_to_claim:0,blocked:0,closed:0,available:0,sourcesPending:0},
    items:[{group:'guild',sourceSystem:'contract',itemId:'contract:demo',sourceId:'demo',taskKey:'contract:demo',nextCommand:enter,title:'约定',state:'active',
      phase:'active',readOnly:true,remaining:1,target:1,progress:0,journalState:'in_progress',missingConditions:[rule]}]};
  try{
    const [chat,voice]=w.tools();
    const text='伙伴甲，公会委托需要两个人一起通关试炼第1层，你现在有空吗？';
    expect(await chat.handler({text},{})).toMatchObject({text:'sent'});
    receive('MC_JOURNAL '+JSON.stringify(data));
    const intent=w.cooperationParty.intent;
    expect(intent.journalHint({ok:true,data},uuid,Date.now())).toContain('玩家队友');
    expect(intent.journalHint({ok:true,data},peer,Date.now())).toBeUndefined();
    expect(intent.journalHint({ok:true,data:{...data,items:[]}},uuid,Date.now())).toBeUndefined();
    expect(await chat.handler({text},{})).toMatchObject({failed:true,data:{sent:false,terminal:true}});
    expect(await voice.handler({action:'speak',text:'伙伴甲！公会委托需要两人一起通关试炼第1层，一起去吗？'},{}))
      .toMatchObject({failed:true,data:{sent:false,terminal:true}});
    for(const msg of ['Guest，公会委托需要两人一起通关试炼第1层，一起去吗？','伙伴甲，陪我一起去试炼吧。','伙伴甲，公会委托需要两人一起通关试炼第1层，你能帮我叫人吗？'])
      expect(await chat.handler({text:msg},{})).toMatchObject({text:'sent'});
    vi.advanceTimersByTime(121_000);
    expect(await chat.handler({text},{})).toMatchObject({text:'sent'});
    receive('MC_JOURNAL '+JSON.stringify({...data,items:[{...data.items[0],requiredFloor:1,partyRequirement:'teammate_or_companion_combat',companionEligible:true}]}));
    expect(intent.ruleHint(Date.now())).toContain('伙伴参战');
    expect(await chat.handler({text},{})).toMatchObject({text:'sent'});
  }finally{stub.mockRestore();}
});

it('keeps companion display names out of player whispers through the chat, command and queued paths',async()=>{
  const {w,bot,check}=rig(),send=vi.fn(async()=>({text:'sent'}));
  const stub=vi.spyOn(Object.getPrototypeOf(QiandengjiEngine.prototype),'tools')
    .mockReturnValue(['mc_chat','mc_command'].map(name=>({name,handler:send})));
  let records=[{name:'同伴甲',maidId:peer},{name:'SamplePet',maidId:'00000000-0000-4000-a000-000000000005'}];
  w.maids={addresses:()=>records,summary:()=>[]};
  try{
    const [chat,command]=w.tools(),raw='/msg 同伴甲 同伴甲～我这边有个委托要两人组队通关试炼第1层，你愿意跟我一起去吗？';
    for(const [tool,args] of [[chat,{text:raw}],[chat,{to:'同伴甲',text:'你好'}],[command,{action:'run',command:raw}],
        [command,{action:'run',command:'/tell SamplePet hi'}],[command,{action:'run',command:'/minecraft:w samplepet hi'}]] as const){
      const result=await tool.handler(args,{});
      expect(result).toMatchObject({failed:true,data:{status:'not_dispatched',sent:false,terminal:true,retryable:false}});
      expect(result.text).toContain('mc_companions');
      expect(result.text).not.toContain('你好');
    }
    expect(check(raw)).toContain('伙伴');
    const display='11111111-1111-4111-8111-111111111111';
    expect(check('/msg '+display+' hi')).toContain('UUID');
    bot.players.Screen={uuid:display};
    w.extensionPositionVoiceIdentity=(_bot:unknown,value:string)=>value===display?{name:'同伴甲'}:undefined;
    expect(check('/msg '+display+' hi')).toContain('伙伴');
    w.extensionPositionVoiceIdentity=()=>undefined;
    expect(check('/msg '+display+' hi')).toBeNull();
    expect(w.extensionAdmission([{skill:'chat',text:raw}])).toContain('伙伴');
    expect(check('/party invite SamplePet')).toContain('伙伴');
    expect(send).not.toHaveBeenCalled();
    expect(bot.chat).not.toHaveBeenCalled();
    expect(await command.handler({action:'run',command:'/msg Guest 你看到同伴甲了吗？'},{})).toEqual({text:'sent'});
    expect(await chat.handler({text:'同伴甲乙，一起走吗？'},{})).toEqual({text:'sent'});
    expect(await command.handler({action:'run',command:'/msg SamplePetTwo hi'},{})).toEqual({text:'sent'});
    bot.players.SamplePet={uuid:records[1].maidId};
    expect(check('/msg SamplePet hi')).toContain('伙伴');
    bot.players.SamplePet={uuid};
    expect(await command.handler({action:'run',command:'/msg SamplePet hi'},{})).toEqual({text:'sent'});
    records=[];
    expect(check(raw)).toBeNull();
  }finally{stub.mockRestore();}
});

it('uses only a matching verified full party packet for a 4096-character rendering cut',async()=>{
  const {w,receive,bot}=rig();
  const packet='MC_PARTY_STATE '+JSON.stringify({
    schemaVersion:1,selfUuid:uuid,leaderUuid:uuid,action:'status',inParty:true,memberCount:2,success:true,
    roster:[{uuid,online:true,companion:{maidId:uuid,appearance:{extra:'x'.repeat(4400)}}},
            {uuid:peer,name:'Guest',online:true}]});
  const line='[MC 插件] '+packet.slice(0,4096)+' ⟨点击「link」→打开链接 https://example.invalid/⟩';
  expect(w.partyNotice(line,bot)).toContain('不完整');
  receive(packet);
  expect(w.partyNotice(line,{})).toContain('不完整');
  expect(w.partyNotice(line.replace('xxx','yyy'),bot)).toContain('不完整');
  const valid=w.partyNotice(line,bot);
  expect(valid).toContain('[队伍] 在线 2/2');
  expect(valid).not.toMatch(/maidId|appearance|链接/u);
  expect(w.partyNotice(line,bot)).toContain('不完整');
  receive(packet);
  await Promise.resolve();
  expect(w.partyNotice(line,bot)).toContain('不完整');
  expect(w.partyNotice('<Guest> '+line,bot)).toBeUndefined();
  expect(w.partyNotice('[MC 插件] '+packet,bot)).toBeUndefined();
});

it('ties the planning hold to the exact current personal contract even with a paraphrased title',()=>{
  vi.useFakeTimers();
  const {w,goals,roster,platform,check}=rig();
  w.cooperationIdentity();
  const intent=w.cooperationParty.intent;
  const now=Date.now();
  const row={group:'guild',sourceSystem:'contract',itemId:'contract:example',sourceId:'example',taskKey:'contract:example',
    state:'active',phase:'active',readOnly:true,remaining:1,target:1,progress:0,journalState:'in_progress',missingConditions:[rule]};
  const mine={schemaVersion:1,readOnly:true,subjectUuid:uuid,scope:'self',filter:'mine',items:[row]};
  goals.push({slot:1,text:'与一名在线玩家完成公会委托，邀请一位在线伙伴组队并一起通关试炼第1层',target:row.itemId,at:now-4000},
    {slot:2,text:'在家补充食物',at:now-3000},
    {slot:3,text:'同名的其他事情',target:row.itemId+'-old'},
    {slot:4,text:'暂不做',status:'paused',target:row.itemId},
    {slot:5,text:'受阻',status:'blocked',target:row.itemId});
  const before=JSON.stringify(goals);
  intent.journal({...mine,subjectUuid:peer},now,world,uuid);
  expect(intent.need(goals,now)).toBeUndefined();
  intent.journal(mine,now,world,uuid);
  expect(w.extensionGoalRequirement(now)).toMatchObject({slots:[1],required:2,confirmed:1,participationReady:false});
  expect(JSON.stringify(goals)).toEqual(before);
  goals[0].text='换成不提人数的标题';
  expect(intent.need(goals,now)).toMatchObject({slots:[1],since:now});
  roster();platform([peer]);
  expect(check()).toBeNull();
  expect(w.extensionGoalRequirement(now)).toMatchObject({confirmed:2,participationReady:true});
  expect(intent.need(goals,now+120000)?.slots).toEqual([]);
  intent.notice('当前没有在办的委托。',now+120001);
  expect(intent.need(goals,now+120002)).toBeUndefined();
});

it('defers another titled tower commission while leaving player requests and independent activities available',()=>{
  const {w}=rig();
  const next=(text:string)=>w.extensionGoalAdmission({text});
  for(const title of ['领取「测试」委托并通关试炼塔第 5 层','接下《休整》委托，补齐晋升公会履历'])
    expect(next(title)).toContain('可接不等于已接');
  for(const title of ['帮同伴钓鱼','领取「试炼塔」玩家委托','领取「木料」委托','领取村庄委托并路过试炼塔',
    '整理公会储物箱','核对公会赠礼，领取「试炼塔」奖励'])
    expect(next(title)).toBeNull();
});

it('reads legacy outreach timestamps once without writing the old key or treating it as consent',()=>{
  vi.useFakeTimers();folder=dir();
  const a=rig();a.w.cooperationIdentity();const now=Date.now();
  const intent=a.w.cooperationParty.intent;
  intent.companionChat('一起去试炼吗',now);
  const file=join(folder!,readdirSync(folder!)[0]!);
  expect(JSON.parse(readFileSync(file,'utf8'))).toEqual({companionContactAt:now});
  writeFileSync(file,JSON.stringify({maid:now-500}));
  const b=rig('other');b.w.cooperationIdentity();
  expect(b.w.extensionGoalRequirement(now)).toMatchObject({confirmed:1,slots:[]});
  expect(b.check()).toContain('未开场');
  b.w.cooperationParty.intent.companionChat('一起去试炼吗',now);
  expect(JSON.parse(readFileSync(file,'utf8'))).toEqual({companionContactAt:now});
  expect(b.w.cooperationParty.intent.need([],now+180000)).toBeUndefined();
});

it('distinguishes a registered companion from a player movement target before replacing work',()=>{
  const {w,bot}=rig();
  const pet='11111111-1111-4111-8111-111111111111';
  const records=[{name:'CompanionA',maidId:pet},{name:'wolf',maidId:uuid}];
  w.maids={addresses:()=>records};
  w.extensionPositionVoiceIdentity=()=>undefined;
  w.checkHousing=()=>null;
  const players=bot.players as Record<string,{uuid:string}>;
  for(const skill of ['follow','goto_player']){
    const test=(name:string)=>w.extensionAdmission([{skill:'look',yaw:0},{skill,name}]);
    const correction=test('companionA');
    expect(correction).toMatch(/第 2 步未受理.*伙伴.*mc_companions follow.*companionId.*requestId.*同世界.*goto/u);
    expect(correction).not.toMatch(/不在线|已完成/u);
    expect(test(pet)).toContain('目标是伙伴');
    expect(test('CompanionAX')).toBeNull();
    expect(test('Guest')).toBeNull();
    expect(test('00000000-0000-4000-8000-000000000099')).toBeNull();
    Object.assign(bot,{registry:{entitiesByName:{wolf:{id:33}}}});
    expect(test('wolf')).toBeNull();
    players.CompanionA={uuid:pet};
    expect(test('CompanionA')).toContain('目标是伙伴');
    players.CompanionA={uuid:peer};
    expect(test('CompanionA')).toBeNull();
    delete players.CompanionA;
  }
  records.splice(0);
  expect(w.extensionAdmission([{skill:'follow',name:'CompanionA'}])).toBeNull();
  expect(bot.chat).not.toHaveBeenCalled();
});

it('never carries a positive platform hint across a changed contract or an expired confirmation',()=>{
  vi.useFakeTimers();
  const {w,roster,platform}=rig();
  w.cooperationIdentity();
  const now=Date.now();
  roster();platform([peer]);
  const party=w.cooperationParty;
  expect(party.assemblyHint('old',now,[peer],now)).toContain('有同一名可入场队友');
  expect(party.assemblyHint('old',now+1,[peer],now+1)).toBeUndefined();
  expect(party.assembled('old',now+5000,[peer])).toBe(false);
  expect(party.assemblyHint('old',now+5000,[peer])).toContain('未核实');
  vi.advanceTimersByTime(6000);
  roster();platform([peer]);
  expect(party.assembled('old',Date.now(),[peer],now+1)).toBe(true);
});

it('recognizes a two-seat goal despite a changed unit after reconnect, without certifying presence or progress',()=>{
  const now=Date.now();
  const text='完成试炼塔第2层结伴委托，需至少两位队员一起通关第2层。';
  const {w,goals,roster}=rig();
  const goal={slot:2,text,target:'contract:example',at:now-5000,status:'active'};
  goals.push(goal);
  const intent=w.cooperationParty.intent;
  expect(intent.need(goals,now)).toMatchObject({slots:[2]});
  roster();
  expect(w.extensionGoalRequirement(Date.now())).toMatchObject({slots:[2],required:2,confirmed:2,participationReady:false});
  for(const variant of ['需二名队员共同通关试炼','与 2 位队友一起过关试炼塔','试炼需要两位玩家在线']){
    expect(intent.need([{...goal,text:variant}],now)).toMatchObject({slots:[2]});
  }
  for(const variant of ['试炼无需两位队员一起通关','两位队员打完试炼，改日再去','找两位队友一起完成农场','试炼不需要两位队员一起通关']){
    expect(intent.need([{...goal,text:variant}],now)).toBeUndefined();
  }
  for (const status of ['paused','blocked']) expect(intent.need([{...goal,status}],now)).toBeUndefined();
  expect(goals).toEqual([{slot:2,text,target:'contract:example',at:now-5000,status:'active'}]);
});

it('keeps only a matched waiting draft subject to assembly when the journal is cold',()=>{
  const {w,goals,roster}=rig(), now=Date.now();
  const bound={slot:2,text:'试炼塔第2层结伴练习，需至少两位队员一起通关第2层。',
    target:'contract:tm_companion_trial',evidenceScope:'contract:'+'a'.repeat(64),at:now-30000};
  const wait={slot:4,text:'在试炼平台等队友到场，组队开场结伴练习通关第2层',at:now-100};
  const intent=w.cooperationParty.intent;
  const before=intent.need([bound],now);
  expect(before?.slots).toEqual([2]);
  goals.push(bound,wait);roster();
  expect(intent.need(goals,now)).toEqual({...before,slots:[2,4]});
  expect(w.extensionGoalRequirement(Date.now())).toMatchObject({slots:[2,4],confirmed:2,participationReady:false});
  expect(intent.need([wait],now)).toBeUndefined();
  expect(intent.need([{...bound,status:'paused'},wait],now)).toBeUndefined();
  for(const change of [{text:wait.text.replace('2','3')},{status:'paused'},{status:'blocked'},{target:'other'}]){
    expect(intent.need([bound,{...wait,...change}],now)?.slots).toEqual([2]);
  }
  expect(intent.need([{...bound,evidenceScope:undefined},wait],now)?.slots).toEqual([2]);
  expect(intent.need([bound,{...bound,slot:1},wait],now)?.slots).toEqual([2,1]);
  expect(goals).toEqual([bound,wait]);
});


// This older wire shape contains neither a typed partyRequirement nor
// "试炼" in the goal or condition. The journal, world and run are decisive.
describe('legacy assembly planning without free-form goal matching',()=>{
  const run='d552cd99-0162-4c61-93e3-999a011cd411',id='tm_companion_trial';
  const target='contract:'+id;
  const goal=()=>({slot:2,status:'active',kind:'guild',target,text:'结伴练习在办，等正式队友。',
    evidenceScope:attemptScope(world,'contract',id,run),at:Date.now()-30000});
  const journal=(row={},page={})=>'MC_JOURNAL '+JSON.stringify({
    schemaVersion:1,type:'journal',scope:'self',readOnly:true,subjectUuid:uuid,filter:'mine',groups:['guild','skills'],
    page:1,pages:1,pageSize:7,counts:{accepted:1,in_progress:1,paused:0,ready_to_turn_in:0,ready_to_claim:0,blocked:0,closed:0,available:0,sourcesPending:0},
    items:[{group:'guild',sourceSystem:'contract',itemId:target,sourceId:id,runId:run,taskKey:target+':'+run,
      state:'active',sourceState:'active',phase:'active',reason:'observed',readOnly:true,title:'临时标题',
      stage:1,stages:2,progress:0,target:1,remaining:1,journalState:'in_progress',nextCommand:'/mycli arena status',
      missingConditions:['还需 1；至少两位队员一起通关第 2 层。（从第1层开始）（从第1层开始）'],...row}],...page});
  it('retains a bound assembly prerequisite through title rewrites without claiming arrival or changing admission',()=>{
    vi.useFakeTimers();
    const a=rig(),now=Date.now();
    a.goals.push(goal());
    expect(a.w.extensionGoalRequirement(now)).toBeUndefined();
    a.receive(journal());a.roster();
    expect(a.w.extensionGoalRequirement(now)).toMatchObject({slots:[2],attempt:goal().evidenceScope,confirmed:2,participationReady:false});
    expect(a.w.cooperationParty.intent.need(a.goals,now)).toBeUndefined();
    a.goals[0].text='重新商量下一步';
    expect(a.w.extensionGoalRequirement(now+119999)).toMatchObject({slots:[2]});
    expect(a.w.extensionGoalRequirement(now+120000)).toMatchObject({slots:[2],recheckOnly:true,
      verify:expect.stringMatching(/修订.*mc_query.*journal.*mine.*保留约定/)});
    expect(a.w.extensionGoalRequirement(now+1800000)).toBeUndefined();
    expect(a.bot.chat).not.toHaveBeenCalled();
  });
  it('requires a single exact active binding, the correct body scope and a current self entry',()=>{
    vi.useFakeTimers();const now=Date.now();
    const first=rig(), {status:_,...implicitActive}=goal();
    first.goals.push(implicitActive);first.receive(journal());
    expect(first.w.extensionGoalRequirement(now)).toMatchObject({slots:[2]});
    for(const patch of [{status:'paused'},{status:'blocked'},{recheckHold:true},{target:'contract:other'},{evidenceScope:undefined},
      {evidenceScope:attemptScope(world,'contract',id,'other')},{evidenceScope:attemptScope('minecraft:other','contract',id,run)}]){
      const a=rig();a.goals.push({...goal(),...patch});a.receive(journal());expect(a.w.extensionGoalRequirement(now)).toBeUndefined();
    }
    const duplicate=rig();duplicate.goals.push(goal(),{...goal(),slot:3});duplicate.receive(journal());
    expect(duplicate.w.extensionGoalRequirement(now)).toBeUndefined();
    for(const [row,page] of [[{}, {subjectUuid:peer}],[{worldKey:'minecraft:other'},{}],[{stage:2},{}],
      [{sourceId:'else'},{}],[{readOnly:false},{}],[{partyRequirement:'unknown'},{}],[{nextCommand:'/mycli guild claim'},{}],
      [{remaining:0},{}],[{missingConditions:['无需至少两位队员一起通关第 2 层。']},{}]]){
      const a=rig();a.goals.push(goal());a.receive(journal(row,page));expect(a.w.extensionGoalRequirement(now)).toBeUndefined();
    }
  });
  it('retires planning-only party cues on an authenticated step advance or readiness without treating it as a reward',()=>{
    const at=Date.now();
    const packet={type:'MC_MARKET_CHECK',schemaVersion:1,subjectUuid:uuid,task:id,runId:run,
      command:'/mycli guild claim',ready:true,phase:'ready_to_submit',reason:'ready',progress:1,target:1};
    for(const line of ['阶段已交付，继续：临时标题。',JSON.stringify(packet),
      JSON.stringify({...packet,type:'MC_MARKET_STATUS',command:'/mycli guild status'})]){
      const c=new GuildContracts(),page=JSON.parse(journal().slice('MC_JOURNAL '.length));
      c.journal(page,world,at);
      for(const patch of [{subjectUuid:peer},{runId:'other'},{task:'other'},{worldKey:'minecraft:other'},{progress:0}])
        c.notice(JSON.stringify({...packet,...patch}),at+10,uuid,world);
      c.notice('正在进行：临时标题。',at+20,uuid,world);
      expect(c.partyPlan(at+20)).toMatchObject({id,run});
      c.notice(line,at+30,uuid,world);
      c.journal(page,world,at+25);
      expect(c.partyPlan(at+31)).toBeUndefined();
      expect(c.current(at+31)).toMatchObject({id,run});
      expect(c.delivery(goal(),at+31)).toBeUndefined();
    }
  });
  it('expires on the server deadline, settlement, a replacement or a confirmed release',()=>{
    vi.useFakeTimers();const now=Date.now(),a=rig();a.goals.push(goal());
    a.receive(journal({expiresAt:now+7000}));expect(a.w.extensionGoalRequirement(now)).toMatchObject({expiresAt:now+7000});
    expect(a.w.extensionGoalRequirement(now+7000)).toBeUndefined();
    for(const change of [journal({stage:2}),journal({runId:'new-take',taskKey:target+':new-take'}),
        journal({journalState:'ready_to_turn_in',remaining:0,progress:1}),'当前没有在办的委托。']){
      const x=rig();x.goals.push(goal());x.receive(journal({nextCommand:enter}));
      expect(x.w.extensionGoalRequirement(now)).toMatchObject({slots:[2]});
      x.receive(change);expect(x.w.extensionGoalRequirement(now)).toBeUndefined();
    }
  });
});
