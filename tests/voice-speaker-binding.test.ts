import { EventEmitter } from 'node:events';
import { expect, it, vi } from 'vitest';
import { installWorldIdentity, type MinecraftBot } from 'agent-mc-world/extension';
import { executionFeedbackContext } from 'agent-mc-world/context';
import { nullLogger } from 'agent-mc-world/client';
import { QiandengjiEngine } from '../integrations/qiandengji/engine/world.ts';
import { MYMC_DEFAULTS } from '../integrations/qiandengji/config.ts';
import { PositionVoiceBindings } from '../integrations/qiandengji/engine/voice-speaker-binding.ts';

const binding = {
  schemaVersion: 1, type:'speaker_binding', transport:'simple_voice_chat_position',
  recipientUuid:'20000000-0000-4000-8000-000000000001', channelId:'30000000-0000-4000-8000-000000000001',
  speakerUuid:'10000000-0000-4000-8000-000000000001', speakerKind:'maid', speechRequestId:'r_example',
  intent:'reply', world:'minecraft:overworld', validForMs:35000,
  projectedEntityUuid:'40000000-0000-4000-8000-000000000001', projectedEntityId:42,
};

function given() {
  const client = Object.assign(new EventEmitter(),{state:'play',uuid:binding.recipientUuid,write:vi.fn()});
  const actor = {id:42,uuid:binding.projectedEntityUuid,name:'allay',displayName:'example',isValid:true};
  const replacement = {...actor,id:43,uuid:'50000000-0000-4000-8000-000000000001'};
  const bot = Object.assign(new EventEmitter(),{_client:client,entity:{id:1},entities:{42:actor,43:replacement}});
  const live = {current:true,key:binding.world,revision:7,now:0};
  const body=bot as unknown as MinecraftBot;
  const table=new PositionVoiceBindings(body,()=>live.current?{key:live.key,revision:live.revision}:undefined,()=>live.now);
  const send=(delta:Record<string,unknown>={},version=1,channel='mcagent:voice')=>client.emit('custom_payload',
    {channel,data:Buffer.concat([Buffer.from([version]),Buffer.from(JSON.stringify({...binding,...delta}))])});
  const speaker=()=>table.resolve(body,binding.channelId);
  return {client,actor,replacement,bot,live,table,send,speaker};
}

it('registers only the shared voice channel and requires current server evidence, not IDs or names alone',()=>{
  const {client,actor,table,send,speaker,live}=given();
  expect(client.write.mock.calls).toEqual([['custom_payload',{channel:'minecraft:register',data:Buffer.from('mcagent:voice')}]]);
  expect(speaker()).toBeUndefined();
  send();
  expect(speaker()).toBe(actor.uuid);
  expect(table.resolve({} as MinecraftBot,binding.channelId)).toBeUndefined();
  expect(table.resolve({} as MinecraftBot,actor.uuid)).toBeUndefined();
  live.current=false;
  expect(speaker()).toBeUndefined();
  live.current=true;
  actor.uuid='70000000-0000-4000-8000-000000000001';
  expect(speaker()).toBeUndefined();
  actor.uuid=binding.projectedEntityUuid; actor.isValid=false;
  expect(speaker()).toBeUndefined();
  actor.isValid=true; client.uuid=actor.uuid;
  expect(speaker()).toBeUndefined();
  table.close();
  expect(client.write).toHaveBeenCalledTimes(1);
});

it('ignores wrong recipient, world, payload, version, channel, malformed IDs, self echoes and combat',()=>{
  const {client,send,speaker,table}=given();
  send({},0); send({},1,'example:voice');
  client.emit('custom_payload',{channel:'mcagent:voice',data:Buffer.from([1,0xff])});
  client.emit('custom_payload',{channel:'mcagent:voice',data:Buffer.alloc(4200,1)});
  expect(speaker()).toBeUndefined();
  for (const input of [{recipientUuid:binding.speakerUuid},{schemaVersion:2},{transport:'other'},{type:'nearby_voice'},
    {intent:'combat'},{intent:'ambient'},{intent:'dialogue'},{intent:'unknown'},
    {speakerUuid:binding.recipientUuid},{speakerUuid:'display-name'},{speakerKind:'unknown'},
    {world:'minecraft:world_new'},{validForMs:0},{validForMs:35001},{validForMs:1.5},
    {projectedEntityId:null},{projectedEntityUuid:null},{speechRequestId:''}]) {
    send(input); expect(speaker()).toBeUndefined();
  }
  table.close();
});

it.each(['reply','social_reply','owner_reply'])('allows only a live %s and revokes a channel reused for ambient sound',intent=>{
  const {actor,send,speaker,table}=given();
  send({intent});
  expect(table.speakerForProjection(actor.uuid)).toBe(binding.speakerUuid);
  expect(speaker()).toBe(actor.uuid);
  send({intent:'ambient'});
  expect(speaker()).toBeUndefined();
  expect(table.speakerForProjection(actor.uuid)).toBeUndefined();
  table.close();
});

it('requires one unambiguous speaker for the projected body and rejects self even with another UUID',()=>{
  const {actor,send,speaker,table,bot}=given();
  send();
  send({channelId:'90000000-0000-4000-8000-000000000001',speakerUuid:'90000000-0000-4000-8000-000000000002'});
  expect(speaker()).toBeUndefined();
  expect(table.speakerForProjection(actor.uuid)).toBeUndefined();
  bot.entity.id=actor.id;
  send();
  expect(speaker()).toBeUndefined();
  table.close();
});

it('suppresses caption-first projection audio only in the same world revision',()=>{
  const {actor,send,speaker,table,live}=given();
  table.noteCaption(actor.uuid);
  send();
  expect(speaker()).toBeUndefined();
  live.revision++;
  send();
  expect(speaker()).toBe(actor.uuid);
  table.close();
});

it('uses server identity for a Citizens PLAYER even without tab entry, never a display-name guess',()=>{
  const {actor,send,speaker,table,bot,live}=given();
  Object.assign(actor,{type:'player',name:'player',username:'[伙伴] wrong'});
  const identity=(id=actor.uuid)=>table.identity(bot as unknown as MinecraftBot,id,()=>undefined);
  expect(identity()).toBeUndefined();
  send({projectionKind:'player',speakerName:'访客'});
  expect(identity()).toEqual({name:'访客'});
  expect(identity(binding.recipientUuid)).toBeUndefined();
  expect(speaker()).toBe(actor.uuid);
  send({projectedEntityUuid:null,projectedEntityId:null});
  expect(identity()).toBeNull();
  send({projectionKind:'player',speakerName:'invalid\nname'});
  expect(identity()).toBeNull();
  send({projectionKind:'player',speakerName:'访客'});
  live.now=35_000;
  expect(identity()).toBeNull();
  table.close();
});

it('joins only an authenticated nearby observation with the exact projected id and UUID, not its operation ID',()=>{
  const {actor,send,table,bot,live}=given();
  Object.assign(actor,{type:'player',name:'player'});
  const identity=()=>table.identity(bot as unknown as MinecraftBot,actor.uuid,()=>undefined);
  const nearby=(delta:Record<string,unknown>={},recipientUuid=binding.recipientUuid)=>table.observeNearby({
    schema:1,protocol:'qiandengji-maids/v1',recipientUuid,ok:true,sampledAt:new Date().toISOString(),
    action:'nearby',requestId:'other-request',data:{maids:[{maidId:binding.speakerUuid,name:'同伴',
      projectedEntityUuid:actor.uuid,projectedEntityId:actor.id,projectionKind:'player',...delta}]},
  });
  send();
  expect(identity()).toBeNull();
  nearby({},binding.speakerUuid);
  expect(identity()).toBeNull();
  nearby({projectedEntityId:actor.id+1});
  expect(identity()).toBeNull();
  nearby({projectedEntityUuid:binding.speakerUuid});
  expect(identity()).toBeNull();
  nearby();
  expect(identity()).toEqual({name:'同伴'});
  live.revision++;
  send();
  expect(identity()).toBeNull();
  table.close();
});

it('projection changes are authoritative, untracking or entity loss revokes, and a refresh cannot extend the same utterance',()=>{
  const {actor,replacement,send,speaker,live,bot,table}=given();
  send(); live.now=2000;
  const update={projectedEntityUuid:replacement.uuid,projectedEntityId:replacement.id};
  send(update);
  bot.emit('entityGone',actor);
  expect(speaker()).toBe(replacement.uuid);
  live.now=35000;
  expect(speaker()).toBeUndefined();
  send({speechRequestId:'r_2'});
  expect(speaker()).toBe(actor.uuid);
  send({projectedEntityUuid:null,projectedEntityId:null});
  expect(speaker()).toBeUndefined();
  send(update); bot.emit('entityGone',replacement);
  expect(speaker()).toBeUndefined();
  table.close();
});

it('rejects a stale world revision even if the current dimension type matches and tears down listeners on disconnect',()=>{
  const {client,bot,live,send,speaker}=given();
  send();
  live.key='minecraft:world_new';
  expect(speaker()).toBeUndefined();
  live.key=binding.world; live.revision++;
  expect(speaker()).toBeUndefined();
  send(); client.emit('respawn');
  expect(speaker()).toBeUndefined();
  send(); client.emit('end');
  expect(speaker()).toBeUndefined();
  expect(client.listenerCount('custom_payload')).toBe(0);
  expect(bot.listenerCount('entityGone')).toBe(0);
  expect(bot.listenerCount('spawn')).toBe(0);
});

it('a companion caption before a position frame or during ASR suppresses a second answer for that companion only',()=>{
  const {table,send,speaker,live}=given();
  table.noteCaption(binding.speakerUuid);
  send(); expect(speaker()).toBeUndefined();
  live.now=5000;
  send(); expect(speaker()).toBeUndefined();
  send({speechRequestId:'r_2'}); expect(speaker()).toBe(binding.projectedEntityUuid);
  table.noteCaption('50000000-0000-4000-8000-000000000001');
  expect(speaker()).toBe(binding.projectedEntityUuid);
  table.noteCaption(binding.speakerUuid);
  expect(speaker()).toBeUndefined();
  table.close();
});

it('the pack uses the active world, one authenticated transport and the native caption path while ASR is in flight',async()=>{
  vi.useFakeTimers({toFake:['Date','setTimeout','clearTimeout','performance']});
  const {table,bot,client,actor,send}=given();
  table.close();
  const dispose=installWorldIdentity(bot as unknown as MinecraftBot);
  client.emit('login',{worldState:{name:binding.world}});
  const engine=new QiandengjiEngine({cfg:structuredClone(MYMC_DEFAULTS) as never}) as any;
  const pushEvent=vi.fn(async()=>{});
  const bridge={bot,connected:true,connectionState:{ready:true}};
  Object.assign(engine,{bridge,host:{pushEvent,log:nullLogger()}});
  try {
    engine.attachExtension(bot);
    engine.observeMaidReply({schema:1,protocol:'qiandengji-maids/v1',recipientUuid:client.uuid,action:'context',
      requestId:'query-1',ok:true,sampledAt:new Date().toISOString(),
      data:{maidId:binding.speakerUuid,ownerId:client.uuid,name:'example',lifeState:'alive',loaded:true}});
    pushEvent.mockClear();
    const resolve=()=>engine.extensionPositionVoiceSpeaker(bot,binding.channelId);
    bridge.connectionState.ready=false;
    send();
    bridge.connectionState.ready=true;
    expect(resolve()).toBeUndefined();
    send(); expect(resolve()).toBe(actor.uuid);
    expect(engine.extensionPositionVoiceIdentity(bot,actor.uuid)).toEqual({name:'example'});
    const text='[MC 系统] [附近·女仆] example：早上好';
    engine.emit('minecraft.chat',text,false,{trigger:'piggyback',meta:{executionFeedback:executionFeedbackContext(text)}});
    expect(resolve()).toBeUndefined();
    expect(engine.extensionPositionVoiceIdentity(bot,actor.uuid)).toBeNull();
    await vi.advanceTimersByTimeAsync(400);
    expect(pushEvent).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(3000);
    send({speechRequestId:'r_2'}); expect(resolve()).toBe(actor.uuid);
    engine.connectionGeneration++;
    expect(resolve()).toBeUndefined();
  } finally { client.emit('end'); dispose(); vi.useRealTimers(); }
});

it('binds the canonical companion voice to its current projection only',()=>{
  const {actor,table,send,speaker}=given();
  send({speakerKind:'companion'});
  expect(speaker()).toBe(actor.uuid);
  send({speakerKind:'player'});
  expect(speaker()).toBeUndefined();
  table.close();
});

function nearbyCaption(now:number) {
  const speech='60000000-0000-3000-8000-000000000000';
  return {schemaVersion:1,type:'npc_spoken_text',transport:'simple_voice_chat_entity',
    state:'active',scope:'nearby',speakerKind:'villager',speechId:speech,messageId:'qdv:'+speech,
    actorUuid:binding.speakerUuid,senderUuid:binding.projectedEntityUuid,channelId:binding.channelId,
    recipientUuid:binding.recipientUuid,worldKey:binding.world,worldUuid:'90000000-0000-4000-8000-000000000001',
    range:16,occurredAt:now-800,issuedAt:now,expiresAt:now+35000,speakerName:'港口向导',text:'今晚有雾。'};
}
it.each([true,false])('matches only a delivered subtitle and the same native sender/channel (subtitle first %s)',first=>{
  const {table,bot,send,client,live}=given();
  const now=Date.now(),row=nearbyCaption(now),body=bot as unknown as MinecraftBot;
  const played=()=>table.noteNpcCaption('§7[港口向导]§r 今晚有雾。',row.messageId);
  const covered=(sender=row.senderUuid,channel=row.channelId)=>table.hasCaption(body,sender,channel,now);
  try {
    if(first)played();else send(row);
    expect(covered()).toBe(false);
    if(first)send(row);else played();
    expect(covered()).toBe(true);
    expect(covered(row.actorUuid)).toBe(false);
    expect(covered(row.senderUuid,row.actorUuid)).toBe(false);
    expect(table.resolve(body,row.channelId)).toBeUndefined();
    live.revision++;expect(covered()).toBe(false);
    live.revision--;client.emit('respawn');expect(covered()).toBe(false);
    table.close();send(row);played();expect(covered()).toBe(false);
  } finally {table.close();}
});
it('rejects stale, malformed, mismatched and untrusted NPC subtitles without hiding a player',()=>{
  const {table,bot,send}=given(),now=Date.now(),row=nearbyCaption(now);
  const covered=()=>table.hasCaption(bot as unknown as MinecraftBot,row.senderUuid,row.channelId,now);
  const line='[港口向导] 今晚有雾。';
  try {
    table.noteNpcCaption(line,row.messageId);
    for(const patch of [{recipientUuid:row.actorUuid},{worldKey:'minecraft:other'},{channelId:row.senderUuid},
      {speakerKind:'player'},{messageId:'qdv:'+row.actorUuid},{issuedAt:now+15000},
      {expiresAt:now+35001},{issuedAt:now-1000,occurredAt:now-1000,expiresAt:now-1},
      {schemaVersion:2},{state:'revoked'},{scope:'global'},{actorUuid:'bad'},{worldUuid:''}]){
      send({...row,...patch});expect(covered()).toBe(false);
    }
    send(row,1,'unrelated');expect(covered()).toBe(false);
    table.noteNpcCaption('[港口向导] 明天有雾。',row.messageId);
    send(row);expect(covered()).toBe(false);
    table.noteNpcCaption(line,undefined);
    table.noteNpcCaption(line,'qdv:'+row.actorUuid);
    expect(covered()).toBe(false);
    table.noteNpcCaption(line,row.messageId);expect(covered()).toBe(true);
  } finally {table.close();}
});
it('keeps receipts for late ASR only for audio captured before revocation, clearing with the connection',()=>{
  const {table,bot,send,client}=given(),now=Date.now(),row=nearbyCaption(now);
  const clock=vi.spyOn(Date,'now').mockReturnValue(now);
  const covered=(at:number)=>table.hasCaption(bot as unknown as MinecraftBot,row.senderUuid,row.channelId,at);
  try {
    send(row);table.noteNpcCaption('[港口向导] 今晚有雾。',row.messageId);
    expect(covered(now-2000)).toBe(false);expect(covered(now)).toBe(true);
    clock.mockReturnValue(now+500);
    send({...row,state:'revoked',senderUuid:row.actorUuid,text:undefined,speakerName:undefined});
    expect(covered(now+500)).toBe(true);
    send({...row,state:'revoked',text:undefined,speakerName:undefined});
    send(row);
    clock.mockReturnValue(now+700);
    expect(covered(now+500)).toBe(false);
    expect(covered(now+700)).toBe(false);
    expect(covered(now)).toBe(true);
    clock.mockReturnValue(now+60001);expect(covered(now)).toBe(false);
    client.emit('end');expect(covered(now)).toBe(false);
  } finally {clock.mockRestore();table.close();}
});

it('links voice only with current server speaker evidence and never replaces the original projection identity',()=>{
  const {table,send,bot,actor,live}=given();
  const key='voice:companion:'+actor.uuid;
  const meta={senderUuid:actor.uuid,speakerId:key,senderKind:'companion',channel:'nearby-voice',
    source:'simple-voice-chat/asr',transcript:true,replyEligibility:'eligible',speaker:'Traveler'};
  const check=(extra={})=>table.conversationIdentity(bot as unknown as MinecraftBot,key,{...meta,...extra});
  expect(check()).toBeUndefined();
  send();
  expect(check()).toEqual({speakerId:'companion:'+binding.speakerUuid,identityEvidence:'server-companion'});
  expect(meta.senderUuid).toBe(actor.uuid);
  expect(check({speakerId:'companion:'+binding.speakerUuid})).toBeUndefined();
  expect(check({replyEligibility:'bystander'})).toBeUndefined();
  expect(check({senderKind:'player'})).toBeUndefined();
  live.revision++;
  expect(check()).toBeUndefined();
  live.revision--;
  send({channelId:'70000000-0000-4000-8000-000000000001',speakerUuid:'80000000-0000-4000-8000-000000000001'});
  expect(check()).toBeUndefined();
  live.now=36000;
  expect(check()).toBeUndefined();
  table.close();
});
