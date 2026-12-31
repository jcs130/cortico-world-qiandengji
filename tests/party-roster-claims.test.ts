import { expect, it, vi } from 'vitest';
import { Cooperation } from '../integrations/qiandengji/engine/cooperation.ts';
import { QiandengjiEngine } from '../integrations/qiandengji/engine/world.ts';

const uuid='00000000-0000-4000-8000-000000000001', a=uuid.replace(/1$/u,'2'), b=uuid.replace(/1$/u,'3');
const self={uuid,name:'Tester',world:'minecraft:overworld',scope:'connection/world/owner'};
const claim='在集合平台吗？这边队伍名单有你我，就差你到场开场啦。';
const wrong='队伍名单有 Guest_B（在线，距187格），队友未入平台，等待回应。';

function rig(){
  const party=new Cooperation(), players={Guest_A:{uuid:a},Guest_B:{uuid:b}};
  const w=Object.assign(Object.create(QiandengjiEngine.prototype),{
    bridge:{bot:{username:self.name,players}}, cooperationParty:party,
    cooperationIdentity:()=>self,readPartyOnce:vi.fn(),checkStore:()=>null,
    goalTable:vi.fn(()=>({list:[{slot:1,text:'继续同行',target:'party'}]}))
  });
  const observe=(rows:any[]=[{name:'Guest_A',online:true,uuid:a}],attrs={})=>party.observe(
    'MC_PARTY_STATE '+JSON.stringify({schemaVersion:1,selfUuid:uuid,action:'status',success:true,inParty:true,
      roster:[{name:self.name,uuid,online:true},...rows],...attrs}),self,Date.now());
  observe();
  return {w,players,observe};
}

it('binds a present-tense second person roster assertion to the actual account, never a different online member',async()=>{
  const {w}=rig(),dispatch=vi.fn(async()=>({text:'sent'}));
  const stub=vi.spyOn(Object.getPrototypeOf(QiandengjiEngine.prototype),'tools')
    .mockReturnValue(['mc_chat','mc_voice','mc_goal','mc_command'].map(name=>({name,handler:dispatch})));
  const save=vi.spyOn(Object.getPrototypeOf(QiandengjiEngine.prototype),'setGoal').mockReturnValue('saved');
  try{
    const [chat,voice,,command]=w.tools();
    for(const text of [claim,'我这边组队名单里有你我，来平台里说一声就能开场','我们俩已经在同一个队里了！','你在我队里。']){
      expect((await chat.handler({text,to:'Guest_B'},{})).data).toMatchObject({sent:false,code:'PARTY_MEMBER_UNVERIFIED'});
    }
    const slash='/msg Guest_B '+claim;
    expect((await command.handler({action:'run',command:slash},{})).failed).toBe(true);
    expect((await chat.handler({text:slash},{})).failed).toBe(true);
    expect((await voice.handler({action:'speak',text:wrong},{})).failed).toBe(true);
    for(const args of [{block:{slot:1,step:1,reason:wrong}},{revise:{slot:1,text:'继续同行',reason:wrong}}]){
      const result=w.setGoal(args);
      expect(result).toContain('未写入');
      expect(result).toContain('Guest_A');
    }
    expect(dispatch).not.toHaveBeenCalled();
    expect(w.goalTable).not.toHaveBeenCalled();
    await chat.handler({to:'guest_A',text:claim},{});
    await voice.handler({action:'speak',text:'队伍名单里有 Guest_A。'},{});
    expect(save).not.toHaveBeenCalled();
    expect(w.setGoal({block:{slot:1,reason:wrong.replace('Guest_B','Guest_A')}})).toBe('saved');
    for(const text of ['你在我队里吗？','队伍名单里有你吗','如果名单里有你我，再同去','刚才队伍名单有你，现在还在吗？',
      '队伍名单里没有你，愿意加入吗？','队伍有空位，来玩吗？','听说你在我队里','等队伍名单里有 Guest_B 再出发',
      '我这边队伍名单有 Guest_A。你也要来吗？','我和你想组个队。']){
      await chat.handler({text,to:'Guest_B'},{});
    }
    expect(dispatch).toHaveBeenCalledTimes(12);
  }finally{stub.mockRestore();save.mockRestore();}
});

it('rechecks queued private messages when sessions, UUIDs or rosters change, without redirecting to another player',()=>{
  vi.useFakeTimers();
  try{
    const {w,players,observe}=rig();
    const line='/essentials:msg gUeSt_A '+claim;
    const gate=()=>w.extensionCommandAdmission(line);
    expect(gate()).toBeNull();
    expect(w.extensionCommandAdmission('/tell Guest_B '+claim)).toContain('名单');
    expect(w.extensionCommandAdmission('/w Guest_B 愿意一起玩吗？')).toBeNull();
    players.Guest_A.uuid=b;
    expect(gate()).toContain('名单');
    players.Guest_A.uuid=a;
    observe([{name:'Guest_A',uuid:a,online:false}]);
    expect(gate()).toContain('名单');
    observe();
    expect(gate()).toBeNull();
    vi.advanceTimersByTime(60001);
    expect(gate()).toContain('名单');
    observe();
    w.cooperationIdentity=()=>({...self,scope:'new-world'});
    expect(gate()).toContain('名单');
  }finally{vi.useRealTimers();}
});

it('keeps historical names out of current evidence and separates a companion from a player invitation',async()=>{
  const {w}=rig(),dispatch=vi.fn(async()=>({text:'sent'}));
  w.maids={addresses:()=>[{name:'同伴甲',maidId:b}]};
  const stub=vi.spyOn(Object.getPrototypeOf(QiandengjiEngine.prototype),'tools')
    .mockReturnValue(['mc_chat','mc_voice'].map(name=>({name,handler:dispatch})));
  const save=vi.spyOn(Object.getPrototypeOf(QiandengjiEngine.prototype),'setGoal').mockReturnValue(wrong);
  try{
    const [chat,voice]=w.tools();
    expect(w.setGoal({})).toContain('只代表当时');
    expect(w.setGoal({})).toContain(wrong);
    save.mockReturnValue('近期委托仍在进行');expect(w.setGoal({})).toBe('近期委托仍在进行');
    for(const text of ['同伴甲，来平台，然后我邀请你组队。','同伴甲，直接 /party invite 同伴甲 试试。']){
      expect(await chat.handler({text},{})).toMatchObject({failed:true,data:{sent:false}});
      expect(await voice.handler({action:'speak',text},{})).toMatchObject({failed:true,data:{sent:false}});
    }
    w.maidPort={};w.maidWrites=new Map();
    const result=await w.invokeMaidTool({action:'chat',companionId:b,requestId:'test-roster',text:'试试 /party invite 同伴甲'}, {});
    expect(result).toMatchObject({failed:true,data:{sent:false,terminal:true}});
    expect(w.maidWrites.size).toBe(0);
    expect(dispatch).not.toHaveBeenCalled();
    for(const text of ['同伴甲，过来一起打吧。','同伴甲，我不能邀请你组队','同伴甲，我先 /party invite Guest_A',
      'Guest_B，我邀请你组队！','同伴甲，你能帮我邀请朋友组队吗？']){
      expect(await chat.handler({text},{})).toEqual({text:'sent'});
    }
    w.bridge.bot.players['同伴甲']={uuid:a};
    expect(await chat.handler({text:'同伴甲，我邀请你组队！'},{})).toEqual({text:'sent'});
  }finally{stub.mockRestore();save.mockRestore();}
});
