import {EventEmitter} from 'node:events';
import {afterEach, expect, it} from 'vitest';
import {
  APPEARANCE_CHANNEL, PAPER_YSM_JAR_SHA256, createViewerAppearanceBridge,
} from '../integrations/qiandengji/engine/viewer-appearance.mjs';

const playerUuid='00000000-0000-4000-8000-000000000001';
const epoch='00000000-0000-4000-8000-000000000002';
const original={id:42,uuid:playerUuid,position:{x:1,y:2,z:3}};
const transient={schemaVersion:1,playerUuid,transient:true,epoch,entityId:42};
const permanent={schemaVersion:1,playerUuid};
const cleanups:Array<()=>void>=[];
afterEach(()=>{for(const dispose of cleanups.splice(0))dispose();});

function fixture() {
  let time=0;
  const protocol=new EventEmitter();
  const entities:Record<number,typeof original>={42:original};
  const bot=Object.assign(new EventEmitter(),{_client:protocol,entities,version:'1.21.1'});
  const bridge=createViewerAppearanceBridge(bot,{now:()=>time});
  cleanups.push(bridge.dispose);
  const messages:Array<{name:string,value:unknown}>=[];
  const events=(key:string)=>messages.filter(({name})=>name===key).map(({value})=>value);
  bridge.subscribeSocket({emit:(name,value)=>messages.push({name,value})});
  const attest=(changes:Record<string,unknown>={})=>protocol.emit('custom_payload',{
    channel:APPEARANCE_CHANNEL,data:Buffer.from(JSON.stringify({
      schemaVersion:1,type:'state',source:'freesia_worker',epoch,playerUuid,entityId:42,
      available:true,ysmVersion:'2.4.1',protocolVersion:'2.4.0',jarSha256:PAPER_YSM_JAR_SHA256,
      modelId:'fixture',texture:'original',mandatory:false,animation:'idle',...changes,
    })),
  });
  const spawn=(entity:typeof original)=>{entities[entity.id]=entity;bot.emit('entitySpawn',entity);};
  return {bot,bridge,events,attest,spawn,advance:(ms:number)=>{time+=ms;}};
}

it('sends one transient removal per bound object and restores a still-fresh projection',()=>{
  const {bot,bridge,events,attest,spawn,advance}=fixture();
  attest();
  bot.emit('entityGone',original);
  bot.emit('entityGone',original);
  // The native emitter may not yet have removed the object from bot.entities.
  expect(bridge.snapshot()).toEqual([]);
  expect(events('appearanceRemove')).toEqual([transient]);
  const secondClient:string[]=[];
  bridge.subscribeSocket({emit:name=>secondClient.push(name)});
  advance(1000);
  const replacement={...original};
  spawn(replacement);
  bot.emit('entityGone',original);
  expect(events('appearanceState')).toHaveLength(2);
  expect(secondClient).toContain('appearanceState');
  expect(bridge.snapshot()).toMatchObject([{playerUuid,entityId:42,epoch}]);
  expect(events('appearanceRemove')).toEqual([transient]);
  delete bot.entities[42];
  bot.emit('entityGone',replacement);
  expect(events('appearanceRemove')).toEqual([transient,transient]);
});

it('ignores unbound, replaced, unavailable, and wrong-ID objects',()=>{
  const {bot,bridge,events,attest,spawn}=fixture();
  bot.emit('entityGone',original);
  delete bot.entities[42];
  attest();
  bot.emit('entityGone',original);
  spawn({...original,id:43});
  spawn({...original,uuid:epoch});
  expect(bridge.snapshot()).toEqual([]);
  expect(events('appearanceState')).toEqual([]);
  spawn(original);
  bot.emit('entityGone',{...original,id:43});
  bot.entities[42]={...original};
  bot.emit('entityGone',original);
  attest({available:false});
  bot.emit('entityGone',bot.entities[42]);
  expect(events('appearanceRemove')).toEqual([]);
});

it('uses the original attestation age even after multiple retracks and permanently expires in a gap',()=>{
  const {bot,bridge,events,attest,spawn,advance}=fixture();
  attest();
  bot.emit('entityGone',original);
  advance(15000);
  spawn(original);
  expect(bridge.snapshot()).toHaveLength(1);
  bot.emit('entityGone',original);
  advance(1);
  spawn({...original});
  expect(bridge.snapshot()).toEqual([]);
  expect(events('appearanceState')).toHaveLength(2);
  expect(events('appearanceRemove')).toEqual([transient,transient,permanent]);
});

it('never resurrects a withdrawn or expired appearance',()=>{
  const {bot,bridge,events,attest,spawn,advance}=fixture();
  attest();
  bot.emit('entityGone',original);
  attest({type:'remove'});
  spawn(original);
  expect(bridge.snapshot()).toEqual([]);
  attest();
  advance(15001);
  expect(bridge.snapshot()).toEqual([]);
  spawn(original);
  expect(events('appearanceRemove')).toEqual([transient,permanent,permanent]);
  expect(events('appearanceState')).toHaveLength(2);
});

it.each(['respawn','login','end'])('clears the previous appearance and transient marker on %s',event=>{
  const {bot,bridge,events,attest,spawn}=fixture();
  attest();
  bot.emit('entityGone',original);
  bot.emit(event);
  spawn(original);
  expect(bridge.snapshot()).toEqual([]);
  expect(events('appearanceReset').at(-1)).toEqual({schemaVersion:1});
  attest({epoch:playerUuid});
  expect(bridge.snapshot()).toMatchObject([{epoch:playerUuid}]);
  expect(events('appearanceRemove')).toEqual([transient]);
});
