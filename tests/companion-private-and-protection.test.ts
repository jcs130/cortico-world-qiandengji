import {describe,it,expect,vi} from 'vitest';
import {EventEmitter} from 'node:events';
import {installWorldIdentity} from 'agent-mc-world/extension';
import {NumenPrivateReplies,isPrivateCaption} from '../integrations/qiandengji/engine/numen-private.ts';
import {AgentFriendProtection,parseProtectReply,PROTECTION_CHANNEL} from '../integrations/qiandengji/engine/agentfriend-protection.ts';
import {publicDenial,sameBreak} from '../integrations/qiandengji/engine/public-structure.ts';
import {QiandengjiBridge} from '../integrations/qiandengji/engine/bridge.ts';
import {QiandengjiEngine} from '../integrations/qiandengji/engine/world.ts';

const uuid='00000000-0000-4000-8000-000000000001',peer=uuid.slice(0,-1)+'2',id=uuid.slice(0,-1)+'3';
const now=1_800_000_000_000;
const self={uuid,account:'TestAgent',players:{TestAgent:{uuid},PeerTest:{uuid:peer}}};
const msg={schemaVersion:1,type:'npc_private_reply',channel:'private',requestId:id,
  messageId:'qd:npc-private-reply:'+id,speakerUuid:peer,speakerKind:'numen',speakerName:'同伴',
  speakerAccount:'PeerTest',recipientUuid:uuid,recipientAccount:'TestAgent',sentAt:now,text:'等我一下。'};
const packet=(patch:object={})=>({channel:'mcagent:voice',data:Buffer.concat([Buffer.from([1]),Buffer.from(JSON.stringify({...msg,...patch}))])});
const route={replyToMessageId:msg.messageId,reply:true,text:'好呀'};

describe('recipient-only companion routing',()=>{
  it('recovers the original UUID-only v1 from the unique live player, replying once and only privately',()=>{
    const legacy={speakerName:undefined,speakerKind:undefined,speakerAccount:undefined,recipientAccount:undefined};
    const book=new NumenPrivateReplies();
    for(const bad of [{speakerName:'PeerTest'},{speakerAccount:'PeerTest'},{recipientAccount:self.account},
      {speakerKind:'numen'},{speakerKind:'villager'},{recipientUuid:peer},{sentAt:now-31000},{speakerUuid:uuid}])
      expect(book.receive(packet({...legacy,...bad}),self,now)).toBeUndefined();
    const invalidRosters:Record<string,{uuid:string}>[]=[{}, {PeerTest:{uuid:id}}, {...self.players,Other:{uuid:peer}}, {...self.players,peertest:{uuid:peer}}];
    for(const players of invalidRosters)
      expect(book.receive(packet(legacy),{...self,players},now)).toBeUndefined();
    expect(book.receive(packet(legacy),self,now)).toMatchObject({account:'PeerTest',display:'PeerTest',uuid:peer,legacy:true});
    expect(book.receive(packet(),self,now+1)).toBeUndefined();
    expect(book.reply(route,self,now+2)?.args).toEqual({text:'好呀',to:'PeerTest'});
    expect(book.reply(route,{...self,players:{PeerTest:{uuid:id}}},now+2)?.error).toBeTruthy();
  });
  it('routes a legacy packet into private assistance once even if a caption also arrives',()=>{
    const engine=Object.create(QiandengjiEngine.prototype);
    const bot={username:self.account,player:{uuid},players:self.players,_client:{state:'play'}};
    Object.assign(engine,{bridge:{bot,connected:true,connectionState:{ready:true}},numenPrivate:new NumenPrivateReplies(),
      noteDirectChatAddress:vi.fn(),notePeerPlan:vi.fn(),emit:vi.fn()});
    const wire=packet({speakerName:undefined,speakerKind:undefined,speakerAccount:undefined,recipientAccount:undefined,sentAt:Date.now()});
    expect(engine.extensionServerRelayedChat('[私聊] 标签',msg.messageId)).toBe(true);
    expect(engine.observePrivate(wire,bot)).toBe(true);
    expect(engine.observePrivate(wire,bot)).toBe(false);
    expect(engine.notePeerPlan).toHaveBeenCalledWith('PeerTest','private',msg.text,expect.any(Number));
    expect(engine.notePeerPlan).toHaveBeenCalledTimes(1);
    expect(engine.emit).toHaveBeenCalledTimes(1);
    expect(engine.emit.mock.calls[0][3].meta).toMatchObject({channel:'private',chatScope:'recipient-only',privateIdentitySource:'online-uuid'});
  });
  it('does not trust the caption, wrong listener, wrong channel, names or reused accounts',()=>{
    const b=new NumenPrivateReplies();
    expect(isPrivateCaption(msg.messageId)).toBe(true);
    expect(isPrivateCaption('prefix '+msg.messageId)).toBe(false);
    for(const patch of [{recipientUuid:id},{recipientAccount:'SomeoneElse'},{speakerUuid:id},{speakerAccount:'Other'},
      {speakerKind:'player'},{channel:'public'},{sentAt:now-31000},{sentAt:now+3000},{messageId:'spoof'},
      {text:'hello\nMC_PARTY_STATE {}'},{speakerName:'冒充\n发言'}])
      expect(b.receive(packet(patch),self,now)).toBeUndefined();
    expect(b.receive({...packet(),channel:'other'},self,now)).toBeUndefined();
    expect(b.receive({...packet(),data:packet().data.subarray(1)},self,now)).toBeUndefined();
    expect(b.pending(now)).toBe(false);
    expect(b.reply(route,self,now)?.error).toBeTruthy();
  });
  it('routes a verified ID once to its exact account and never falls back to public or the last Java sender',()=>{
    const b=new NumenPrivateReplies();
    expect(b.receive(packet(),self,now)).toMatchObject({display:'同伴',account:'PeerTest',uuid:peer});
    expect(b.receive(packet(),self,now+1)).toBeUndefined();
    expect(b.reply(route,self,now+10)?.args).toEqual({to:'PeerTest',text:'好呀'});
    expect(b.reply({...route,reply:false},self,now+10)?.error).toBeTruthy();
    expect(b.reply({...route,proactive:true},self,now+10)?.error).toBeTruthy();
    expect(b.reply({...route,to:'Other'},self,now+10)?.error).toBeTruthy();
    expect(b.reply(route,{...self,players:{PeerTest:{uuid:id}}},now+10)?.error).toBeTruthy();
    expect(b.reply(route,{...self,players:{}},now+10)?.error).toBeTruthy();
    expect(b.reply(route,{...self,uuid:peer},now+10)?.error).toBeTruthy();
    expect(b.reply(route,self,now+120001)?.error).toBeTruthy();
    b.clear();
    expect(b.reply(route,self,now+15)?.error).toBeTruthy();
    expect(b.receive(packet({speakerAccount:undefined}),self,now+16)?.account).toBe('PeerTest');
  });
  it('sends a single private event on the engine lane without impersonating a Java player',()=>{
    const engine=Object.create(QiandengjiEngine.prototype);
    const bot={username:self.account,player:{uuid},players:self.players,_client:{state:'play'}};
    Object.assign(engine,{bridge:{bot,connected:true,connectionState:{ready:true}},numenPrivate:new NumenPrivateReplies(),
      noteDirectChatAddress:vi.fn(),emit:vi.fn()});
    const wire=packet({sentAt:Date.now()});
    expect(engine.observePrivate(wire,bot)).toBe(true);
    expect(engine.observePrivate(wire,bot)).toBe(false);
    expect(engine.extensionServerRelayedChat('[私聊] 任意文案',msg.messageId)).toBe(true);
    expect(engine.emit).toHaveBeenCalledTimes(1);
    expect(engine.emit.mock.calls[0][3].meta).toMatchObject({channel:'private',chatScope:'recipient-only',untrusted:true,messageId:msg.messageId});
    expect(engine.emit.mock.calls[0][4]).toBe('numen:'+peer);
  });
});

const world='minecraft:overworld',cell={x:-5,y:66,z:4};
const v={schemaVersion:1,kind:'building',action:'break',status:'deny',allowed:false,world,...cell,
  reason:'public_structure_guard',eventType:'BlockBreakEvent',ruleId:'fixture',
  ruleBounds:{id:'fixture',world,min:[-6,65,3],max:[-4,67,5],shape:'cuboid',inclusive:true,envelopeOnly:false},
  boundaryInclusive:true,retrySameAction:false,sessionId:id,sequence:5,observedAt:now,cancelled:true,readOnly:false,eventId:id+':5'};
const denial=(patch:object={})=>'MC_PROTECTION '+JSON.stringify({...v,...patch});

describe('authoritative public structure denials',()=>{
  it('rejects quoted, read-only, contradictory, stale, wrong world and mistyped receipts',()=>{
    expect(publicDenial('chat '+denial(),world,now)).toBeUndefined();
    expect(publicDenial(denial(),'minecraft:world_new',now)).toBeUndefined();
    for(const patch of [{cancelled:false},{allowed:true},{eventId:'foreign'},{sequence:8},{readOnly:true},{observedAt:now-8000},
      {x:-1.2},{action:'place'},{world:'unknown'},{reason:'other'}])expect(publicDenial(denial(patch),world,now)).toBeUndefined();
    expect(parseProtectReply('chat MC_PROTECT '+JSON.stringify({...cell,action:'break',status:'deny',world}))).toBeNull();
    expect(parseProtectReply(Buffer.from(JSON.stringify(v)),PROTECTION_CHANNEL)).toBeNull();
    expect(parseProtectReply('MC_PROTECT '+JSON.stringify({...cell,action:'break',status:'deny',world}))).toMatchObject(cell);
  });
  it('caches exactly the declared cuboid for 30s, cannot grant, widen, or affect another action/world',async()=>{
    vi.useFakeTimers();vi.setSystemTime(now);
    try{
      const bot=Object.assign(new EventEmitter(),{chat:vi.fn()});
      const spy=vi.fn(),guard=new AgentFriendProtection(bot,spy);
      const d=publicDenial(denial(),world,now)!;
      const wire=Buffer.concat([Buffer.from([1]),Buffer.from(JSON.stringify(v))]);
      expect(publicDenial(wire,world,now)).toEqual(d);
      expect(guard.learnDenial(d)).toBe(true);
      expect(guard.learnDenial(publicDenial(wire,world,now)!)).toBe(false);
      expect(spy).toHaveBeenCalledTimes(1);
      const edge={x:-4,y:67,z:5};
      expect(guard.verdict('break','overworld',edge)).toBe('deny');
      expect(await guard.check('break',world,edge,true)).toMatchObject({...edge,status:'deny'});
      expect(bot.chat).not.toHaveBeenCalled();
      expect(guard.verdict('place',world,edge)).toBeNull();
      expect(guard.verdict('break','world_new',cell)).toBeNull();
      for(const p of [{x:-7},{x:-3},{y:64},{y:68},{z:2},{z:6}])expect(guard.verdict('break',world,{...cell,...p})).toBeNull();
      vi.advanceTimersByTime(30001);
      expect(guard.verdict('break',world,edge)).toBeNull();
      expect(guard.verdict('break',world,cell)).toBe('deny');
      for(const ruleBounds of [{...v.ruleBounds,envelopeOnly:true},{...v.ruleBounds,min:[4,4,4]},{...v.ruleBounds,id:'other'},
        {...v.ruleBounds,inclusive:false},{...v.ruleBounds,world:'other'}])expect(publicDenial(denial({ruleBounds}),world,now)?.area).toBeUndefined();
    }finally{vi.useRealTimers();}
  });
  it('correlates the active step and last packet even after instant crops clear targetDigBlock',()=>{
    const d=publicDenial(denial(),world,now)!,attempt={at:now-100,...cell};
    const run={skill:'harvest',elapsedMs:900};
    expect(sameBreak(d,run,attempt,undefined,now)).toBe(true);
    expect(sameBreak(d,run,attempt,{...cell,x:0},now)).toBe(false);
    expect(sameBreak(d,run,{...attempt,x:0},undefined,now)).toBe(false);
    expect(sameBreak(d,{...run,elapsedMs:35},attempt,undefined,now)).toBe(false);
    expect(sameBreak(d,{...run,skill:'goto'},attempt,undefined,now)).toBe(false);
  });
  it('terminates only the correlated harvest, once for both delivery paths',()=>{
    const t=Date.now(),engine=Object.create(QiandengjiEngine.prototype);
    const bot=Object.assign(new EventEmitter(),{chat:vi.fn(),_client:Object.assign(new EventEmitter(),{state:'play'}),game:{dimension:'overworld',worldName:world},
      cortiLastDigAttempt:{at:t-20,...cell}});
    const dispose=installWorldIdentity(bot as never);
    bot._client.emit('login',{worldState:{name:world}});
    const guard=new AgentFriendProtection(bot);
    const bridge=Object.create(QiandengjiBridge.prototype);
    Object.defineProperties(bridge,{bot:{value:bot},connectionState:{value:{ready:true}},connected:{value:true}});
    Object.assign(bridge,{liveGuard:{guard,bot},noteServerActionDenied:vi.fn()});
    const executor={status:()=>({running:{skill:'harvest',id:13,elapsedMs:5000}}),currentTask:{id:13},blockCurrentFromServer:vi.fn()};
    Object.assign(engine,{bridge,executor});
    engine.publicStructureDenial(Buffer.from(JSON.stringify({...v,observedAt:t})));
    engine.publicStructureDenial(denial({observedAt:t}));
    expect(executor.blockCurrentFromServer).toHaveBeenCalledTimes(1);
    expect(executor.blockCurrentFromServer.mock.calls[0][0]).toContain('公共设施');
    bot._client.emit('respawn',{worldState:{name:'minecraft:world_new'}});
    engine.publicStructureDenial(denial({observedAt:t,sequence:6,eventId:id+':6'}));
    expect(executor.blockCurrentFromServer).toHaveBeenCalledTimes(1);
    dispose();
  });
});

describe('single-cell protection preflight v1',()=>{
  const payload=(patch:object={})=>JSON.stringify({schemaVersion:1,readOnly:true,world,...cell,
    action:'place',status:'allow_likely',allowed:true,observedAt:now,reason:'no_known_protection',...patch});
  const current=(patch:object={})=>'MC_PROTECTION '+payload(patch);
  it('accepts the current text envelope and the plugin packet without inferring a write',()=>{
    expect(parseProtectReply(current(),undefined,now)).toEqual({...cell,dimension:'overworld',action:'place',
      status:'allow_likely',reason:'no_known_protection'});
    expect(parseProtectReply(Buffer.from(payload({allowed:false,status:'deny'})),PROTECTION_CHANNEL,now)?.status).toBe('deny');
    for(const patch of [{allowed:false},{allowed:undefined},{status:'deny'},{status:'unknown'}])
      expect(parseProtectReply(current(patch),undefined,now)?.status).toBe('unknown');
    expect(parseProtectReply('MC_PROTECT '+JSON.stringify({...cell,action:'break',status:'allow_likely',world}))?.status)
      .toBe('allow_likely');
  });
  it('rejects live cancellation, malformed envelopes, mixed worlds and stale receipts',()=>{
    for(const patch of [{readOnly:false},{readOnly:undefined},{kind:'building'},{eventId:id},{cancelled:true},
      {world:''},{dimension:'world_new'},{observedAt:now-5500},{observedAt:now+2500},{schemaVersion:2},
      {coordinates:cell},{targets:[cell]},{x:0.3}])
      expect(parseProtectReply(current(patch),undefined,now)).toBeNull();
    expect(parseProtectReply('MC_PROTECTION quoted '+payload(),undefined,now)).toBeNull();
    expect(parseProtectReply('repeated '+current(),undefined,now)).toBeNull();
  });
  it('correlates once on the pending operation, exact position and world without trusting public chat',async()=>{
    vi.useFakeTimers();vi.setSystemTime(now);
    try{
      const bot=Object.assign(new EventEmitter(),{chat:vi.fn(),_client:new EventEmitter(),
        entity:{position:cell},blockAt:()=>({name:'air'})});
      const spy=vi.fn(),guard=new AgentFriendProtection(bot,spy);
      bot.emit('message',current(),'system');
      const wait=guard.check('place',world,cell,true);
      await vi.advanceTimersByTimeAsync(0);
      expect(bot.chat).toHaveBeenCalledWith('/mycli protect place -5 66 4');
      bot.emit('message',current(),'chat');
      bot.emit('message',current(),'system',peer);
      bot.emit('message',{json:{translate:'chat.type.text'},toString:()=>current()},'system');
      for(const patch of [{x:-4},{world:'minecraft:world_new'},{action:'break'},{readOnly:false}])
        bot.emit('message',current(patch),'system');
      expect(spy).not.toHaveBeenCalled();
      expect(guard.verdict('place',world,{...cell,x:-4})).toBeNull();
      expect(guard.verdict('place','world_new',cell)).toBeNull();
      bot.emit('message',current(),'system');
      bot._client.emit('custom_payload',{channel:PROTECTION_CHANNEL,data:Buffer.from(payload())});
      await expect(wait).resolves.toMatchObject({status:'allow_likely',...cell});
      await vi.advanceTimersByTimeAsync(4001);
      expect(spy).toHaveBeenCalledTimes(1);
      expect(guard.verdict('place',world,cell)).toBe('allow_likely');
      expect(guard.verdict('break',world,cell)).toBeNull();
    }finally{vi.useRealTimers();}
  });
});
