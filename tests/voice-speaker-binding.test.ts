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
  intent:'dialogue', world:'minecraft:overworld', validForMs:35000,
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
    {intent:'combat'},{speakerUuid:binding.recipientUuid},{speakerUuid:'display-name'},{speakerKind:'unknown'},
    {world:'minecraft:world_new'},{validForMs:0},{validForMs:35001},{validForMs:1.5},
    {projectedEntityId:null},{projectedEntityUuid:null},{speechRequestId:''}]) {
    send(input); expect(speaker()).toBeUndefined();
  }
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
    const text='[MC 系统] [附近·女仆] example：早上好';
    engine.emit('minecraft.chat',text,false,{trigger:'piggyback',meta:{executionFeedback:executionFeedbackContext(text)}});
    expect(resolve()).toBeUndefined();
    await vi.advanceTimersByTimeAsync(400);
    expect(pushEvent).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(3000);
    send({speechRequestId:'r_2'}); expect(resolve()).toBe(actor.uuid);
    engine.connectionGeneration++;
    expect(resolve()).toBeUndefined();
  } finally { client.emit('end'); dispose(); vi.useRealTimers(); }
});
