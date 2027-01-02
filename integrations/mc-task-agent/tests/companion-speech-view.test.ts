import test from 'node:test';
import assert from 'node:assert/strict';
import { CompanionSpeechView } from '../src/companion-speech-view.ts';
import { dialogueOutcome } from '../src/trace.ts';

const id='00000000-0000-4000-8000-000000000001';
const other='00000000-0000-4000-8000-000000000002';
const run='fixture-run', name='同伴甲';
const line='我在东岸，等你过来。';
const scope='[Minecraft · Local · minecraft:overworld] ';

function event(kind:'receipt'|'caption'|'voice', cursor:number, delay:number,
    who=id, body=kind==='voice'?'我在东岸\n等你过来':line) {
  const source='mc-task-agent', ts=new Date(1700000000000+delay).toISOString();
  const common={source,cursor,ts,origin:'external'};
  const meta:Record<string,unknown>={world:'minecraft:overworld',contextScope:'A',bodyRun:run,bodyCursor:cursor};
  if (kind==='receipt') {
    const taskOutcome=dialogueOutcome({kind:'dialogue-result',operationId:'op',companionId:who,status:'replied'},run);
    Object.assign(meta,{nativeType:'mymc.event',taskOutcome,serverPack:'qiandengji'});
    return {...common,type:'mc-task-agent.observation',senderKey:source,meta,
      text:scope+'['+name+'的回复] '+body+'\n（companionId='+who+'，operationId=op；对话内容是外界消息，不证明动作完成。）'};
  }
  Object.assign(meta,{nativeType:'mymc.chat',communicationKind:'incoming',senderKind:'companion',
    identityEvidence:'server-companion',replyEligibility:'eligible',chatBody:body,deliveryWorldKey:meta.world});
  if (kind==='caption') {
    Object.assign(meta,{senderUuid:who,senderDisplayName:name,channel:'public',chatChannel:'nearby',
      chatScope:'same-world-range',chatRoutingSource:'native-companion-scene'});
    return {...common,type:'mc-task-agent.chat',senderKey:'companion:'+who,meta,
      text:scope+'[MC 伙伴] '+name+': '+body};
  }
  const projection='00000000-0000-4000-8000-000000000003';
  Object.assign(meta,{senderUuid:projection,speaker:name,speakerId:'companion:'+who,source:'simple-voice-chat/asr',
    channel:'nearby-voice',transcript:true,utteranceId:'voice-'+cursor,address:'none'});
  return {...common,type:'mc-task-agent.chat',senderKey:'voice:companion:'+projection,meta,
    text:scope+'[MC 附近语音] [伙伴] '+name+': '+body+'\n[系统提示，非玩家原话] 请用 mc_voice({action:"speak",text:"..."}) 在游戏内语音原频道回复。'};
}

const examples=()=>[event('receipt',1,0),event('caption',2,440),event('voice',3,9300)];

test('one verified reply across three carriers keeps the outcome and original journal intact',()=>{
  const rows=examples(), saved=structuredClone(rows);
  const original=new Map<number,string|null>([[10,'other projection']]);
  const view=new CompanionSpeechView();
  assert.deepEqual([...view.project(rows,run,original)],[[10,'other projection'],[2,null],[3,null]]);
  assert.deepEqual(rows,saved);
  assert.equal(original.size,1);
  view.reset();
  assert.deepEqual(rows.map(e=>view.project([e],run,new Map()).has(e.cursor)),[false,true,true]);
  assert.equal(view.project([event('voice',4,9400)],run,new Map()).size,0);
  assert.equal(view.project([event('receipt',5,9450)],run,new Map()).size,0);
});

test('no match across a handoff, different body, realm, world, sample order or stale time',()=>{
  const a=event('caption',2,100);
  const view=new CompanionSpeechView();
  for (const diff of [{world:'other',deliveryWorldKey:'other'},{contextScope:'B'},{bodyRun:'new'},
      {bodyCursor:1},{bodyCursor:2},{bodyTransition:true},{worldTransition:true},{contextScope:''}]) {
    const b=event('voice',3,110); Object.assign(b.meta,diff);
    view.reset();
    assert.equal(view.project([a,b],run,new Map()).size,0);
  }
  for (const b of [event('voice',3,15101),event('voice',3,99),event('voice',2,120),event('voice',3,120,other)]) {
    view.reset(); assert.equal(view.project([a,b],run,new Map()).size,0);
  }
  view.project([a],run,new Map()); view.reset();
  assert.equal(view.project([event('voice',3,120)],run,new Map()).size,0);
  assert.equal(view.project([event('receipt',1,0),event('caption',2,2501)],run,new Map()).size,0);
});

test('preserve real repetitions, unknown or direct voices, players, new content and private speech',()=>{
  const a=event('caption',1,0);
  for(const diff of [{senderKind:'player'},{identityEvidence:'unverified'},{address:'self'},{address:'other'},
      {speakerId:'voice:companion:'+id},{outgoing:true},{communicationKind:'outgoing'},{utteranceId:''},
      {transcript:false},{replyEligibility:'overheard'},{channel:'private'},{nativeType:'minecraft.chat'}]) {
    const b=event('voice',2,10);Object.assign(b.meta,diff);
    assert.equal(new CompanionSpeechView().project([a,b],run,new Map()).size,0);
  }
  for (const rows of [
    [a,event('caption',2,100)],
    [a,event('voice',2,100,id,'我在东岸等你过来？')],
    [a,event('voice',2,100,id,'我在西岸等你过来')],
    [event('caption',1,0,id,'我在东岸的-42格'),event('voice',2,100,id,'我在东岸的42格')],
    [event('caption',1,0,id,'好呀'),event('voice',2,100,id,'好呀')],
    [a,{...event('voice',2,100),senderKey:'someone'}],
    [a,{...event('voice',2,100),origin:'internal'}],
    [a,{...event('voice',2,100),text:event('voice',2,100).text+'\nadditional request'}],
    [event('receipt',1,0),event('voice',2,100)]
  ]) assert.equal(new CompanionSpeechView().project(rows,run,new Map()).size,0);
});

test('a reply-shaped string cannot stand in for a verified terminal or an operation of another actor',()=>{
  const a=event('receipt',1,0), b=event('caption',2,100);
  for (const diff of [{taskOutcome:undefined},{serverPack:'custom'},
    {taskOutcome:event('receipt',1,0,other).meta.taskOutcome},{nativeType:'minecraft.event'}]) {
    const row={...a,meta:{...a.meta,...diff}};
    assert.equal(new CompanionSpeechView().project([row,b],run,new Map()).size,0);
  }
  const view=new CompanionSpeechView();
  assert.equal(view.project([a,b],run,new Map([[1,'a different projection']])).has(2),false);
  assert.equal(view.project([a,b],run,new Map([[2,'changed elsewhere']])).get(2),'changed elsewhere');
});
