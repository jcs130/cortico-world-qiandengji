import {mkdtempSync,readFileSync,readdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {afterEach,expect,it,vi} from 'vitest';
import {Cooperation} from '../integrations/qiandengji/engine/cooperation.ts';
import {RpgProgress} from '../integrations/qiandengji/engine/rpg-progress.ts';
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
  expect(b.check(confirm)).toContain('女仆');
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
