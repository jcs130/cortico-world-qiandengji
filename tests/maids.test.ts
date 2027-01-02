import {expect,it,vi} from 'vitest';
import {EventEmitter} from 'node:events';
import {createHash} from 'node:crypto';
import {mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {MaidState,maidSystemReply,maidArguments,maidInventoryAccess,maidReadAction} from '../integrations/qiandengji/engine/maids.ts';
import {createMaidPort,maidCommand,MAID_CHANNEL} from '../integrations/qiandengji/engine/maid-port.mjs';
import source from '../integrations/qiandengji/engine/maid-port-source.mjs';
import {QiandengjiEngine,SERVER_TOOLS} from '../integrations/qiandengji/engine/world.ts';
import {MYMC_DEFAULTS} from '../integrations/qiandengji/config.ts';
import {readServerGuide} from '../integrations/qiandengji/server-guide.ts';
import {TacticalMinecraftWorld} from 'agent-mc-world/tactics';
import {inspectToolCall} from 'agent-mc-world/contracts';
import {minecraftCommunicationEvent,nullLogger} from 'agent-mc-world/client';
import {installWorldIdentity,observedEntityIdentity,observedEntityLabel} from 'agent-mc-world/extension';
import {executionFeedbackContext} from 'agent-mc-world/context';
import {Vec3} from 'vec3';
const owner='11111111-1111-4111-8111-111111111111',id='22222222-2222-4222-8222-222222222222';
const at='2026-11-06T14:25:34Z';
it('preserves server follow thresholds with their own timestamp without refreshing old distance on a later list',()=>{
  const state=new MaidState();
  state.observe(reply('context',{...context,ownerDistance:20,follow:{policy:'ranged_idle_companion',active:true,
    state:'within_follow_distance',walkBeyond:32,stopWithin:16,recoveryBeyond:64,distanceUnit:'blocks',customized:true}}));
  expect(state.decisionSummary(Date.parse(at)+1000)[0]).toMatchObject({follow:{observedAt:at,ownerDistance:20,
    walkBeyond:32,stopWithin:16,recoveryBeyond:64,active:true,state:'within_follow_distance'}});
  state.observe({...reply('list',{maids:[context]}),sampledAt:new Date(Date.parse(at)+20_000).toISOString()});
  expect(state.decisionSummary(Date.parse(at)+21_000)[0]).toMatchObject({freshness:'recent',follow:{
    observedAt:at,ownerDistance:null,active:null,state:null,walkBeyond:32,freshness:'historical',
    lastObservation:{ownerDistance:20,state:'within_follow_distance'}}});
  state.observe({...reply('context',{...context,follow:{walkBeyond:Infinity,stopWithin:-1,recoveryBeyond:999}}),
    sampledAt:new Date(Date.parse(at)+22_000).toISOString()});
  expect(state.summary()[0]?.follow).toMatchObject({walkBeyond:null,stopWithin:null,recoveryBeyond:null,ownerDistance:null});
  state.observe({...reply('context',context),sampledAt:new Date(Date.parse(at)+23_000).toISOString()});
  expect(state.summary()[0]?.follow).toBeNull();
});
const context={maidId:id,ownerId:owner,name:'同行者',lifeState:'alive',loaded:true,health:20,maxHealth:20,taskId:'touhou_little_maid:idle',dialogueMode:'native_model'};
const reply=(action='context',data:Record<string,unknown>=context,requestId='query-1',sampledAt=at)=>({schema:1 as const,protocol:'qiandengji-maids/v1' as const,recipientUuid:owner,action,requestId,ok:true,sampledAt,data});
function maidSpeechFixture(){
  const engine=new QiandengjiEngine({cfg:structuredClone(MYMC_DEFAULTS) as never});
  const bot=Object.assign(new EventEmitter(),{_client:Object.assign(new EventEmitter(),{state:'play'}),
    entities:{2:{uuid:id,isValid:true}},game:{dimension:'overworld'}});
  const dispose=installWorldIdentity(bot as never);
  bot._client.emit('login',{worldState:{name:'trial:ice'}});
  const pushEvent=vi.fn(async()=>{});
  Object.assign(engine,{host:{pushEvent,log:nullLogger()},bridge:{bot,connected:true}});
  (engine as any).observeMaidReply(reply());
  pushEvent.mockClear();
  const caption='[MC 系统] [附近·女仆] 同行者：那只骷髅贴得真近，留两步给我转身呀！';
  const emit=(text=caption,provenance=executionFeedbackContext(text))=>(engine as any).emit('minecraft.chat',text,false,
    {trigger:'piggyback',meta:{executionFeedback:provenance}});
  const structured=(requestId:string)=>(engine as any).observeMaidReply(reply('chat-result',{maidId:id,operationId:requestId,status:'replied',
    observation:{maidId:id,conversation:'nearby_visitor',reply:'那只骷髅贴得真近，留两步给我转身呀！'}},requestId));
  return {engine,bot,pushEvent,emit,structured,dispose};
}

it('carries a genuine nearby caption from the active connection as attributed text, not ASR or action feedback',async()=>{
  vi.useFakeTimers();
  const f=maidSpeechFixture();
  try{
    f.emit();
    expect(f.pushEvent).toHaveBeenCalledTimes(0);
    await vi.advanceTimersByTimeAsync(400);
    expect(f.pushEvent).toHaveBeenCalledTimes(1);
    expect(f.pushEvent).toHaveBeenCalledWith(expect.objectContaining({
      senderKey:`companion:${id}`,
      meta:expect.objectContaining({from:'同行者',senderUuid:id,senderKind:'companion',
        channel:'public',chatChannel:'nearby',chatRoutingSource:'native-companion-scene',
        body:'那只骷髅贴得真近，留两步给我转身呀！',deliveryWorldKey:'trial:ice'}),
    }),expect.anything());
    const [event]=f.pushEvent.mock.calls[0] as unknown as [{meta:Record<string,unknown>}];
    expect(event.meta).not.toHaveProperty('utteranceId');
    expect(event.meta).not.toHaveProperty('executionFeedback');
  }finally{f.dispose();vi.useRealTimers();}
});

it.each(['<同行者> 一起去村口吗？','[附近·伙伴] 同行者：一起去村口吗？','[附近·女仆] 同行者：一起去村口吗？'])('projects nearby speech to the host as companion text: %s',async caption=>{
  vi.useFakeTimers();
  const f=maidSpeechFixture();
  try{
    f.emit('[MC 系统] '+caption);
    await vi.advanceTimersByTimeAsync(410);
    const [event]=(f.pushEvent.mock.calls[0] as unknown as [Parameters<typeof minecraftCommunicationEvent>[0]]);
    expect(minecraftCommunicationEvent({...event,origin:"external"})).toMatchObject({kind:'incoming',senderKey:`companion:${id}`,
      text:'[MC 伙伴] 同行者: 一起去村口吗？',meta:{senderDisplayName:'同行者',chatBody:'一起去村口吗？',chatChannel:'nearby'}});
    expect(event.meta).not.toHaveProperty('uname');
  }finally{f.dispose();vi.useRealTimers();}
});
it('keeps ambient acknowledgments out of chat and still wakes for a real warning',async()=>{
  vi.useFakeTimers();
  const f=maidSpeechFixture();
  try{
    f.emit('[MC 系统] <同行者> 这只僵尸倒下了，干得漂亮！');
    f.emit('[MC 系统] <同行者> 这只僵尸倒下了，干得漂亮！小心后面！');
    await vi.advanceTimersByTimeAsync(410);
    const events=f.pushEvent.mock.calls.map(c=>{
      const [event,delivery]=c as unknown as [Parameters<typeof minecraftCommunicationEvent>[0], {trigger:'piggyback'|'flush'}];
      return {...event,origin:'external' as const,trigger:delivery.trigger};
    });
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({type:'minecraft.event',trigger:'piggyback',meta:{replyEligibility:'system'}});
    expect(minecraftCommunicationEvent(events[0])).toBeUndefined();
    expect(events[1]).toMatchObject({type:'minecraft.chat',trigger:'flush',meta:{replyEligibility:'eligible'}});
  }finally{f.dispose();vi.useRealTimers();}
});

it.each(['caption-first','typed-first','typed-late'])('forwards one native utterance when both receipt and caption arrive %s',async order=>{
  vi.useFakeTimers();
  const f=maidSpeechFixture();
  try{
    if(order==='typed-first')f.structured('speech-001');
    f.emit();
    if(order==='typed-late')await vi.advanceTimersByTimeAsync(800);
    if(order!=='typed-first')f.structured('speech-001');
    f.emit(); // A second transport may deliver the same caption again.
    await vi.advanceTimersByTimeAsync(450);
    expect(f.pushEvent).toHaveBeenCalledTimes(1);
    const [event]=f.pushEvent.mock.calls[0] as unknown as [{meta:Record<string,unknown>}];
    expect(event.meta.chatRoutingSource).toBe(order==='typed-late'?'native-companion-scene':'native-companion-reply');
  }finally{f.dispose();vi.useRealTimers();}
});

it('does not promote a stale roster name or a player collision into a replyable companion chat',async()=>{
  vi.useFakeTimers();
  const f=maidSpeechFixture();
  try {
    f.bot.entities[2].isValid=false;
    f.emit();
    f.bot.entities[2].isValid=true;
    Object.assign(f.bot,{players:{'同行者':{username:'同行者'}}});
    f.emit('[MC 系统] <同行者> 你好');
    await vi.advanceTimersByTimeAsync(450);
    expect(f.pushEvent).toHaveBeenCalledTimes(2);
    for(const [event] of f.pushEvent.mock.calls as unknown as [{meta:Record<string,unknown>}][]) {
      expect(event.meta.senderKind).not.toBe('companion');
      expect(event.meta.replyEligibility).not.toBe('eligible');
    }
  } finally {f.dispose();vi.useRealTimers();}
});

it('keeps ambient acknowledgments passive even if a structured reply supersedes the caption',async()=>{
  vi.useFakeTimers();
  const f=maidSpeechFixture();
  try{
    const body='这只僵尸倒下了，干得漂亮！';
    f.emit('[MC 系统] <同行者> '+body);
    (f.engine as any).observeMaidReply(reply('chat-result',{maidId:id,operationId:'ambient-1',status:'replied',
      observation:{maidId:id,conversation:'nearby_visitor',reply:body}},'ambient-1'));
    await vi.advanceTimersByTimeAsync(450);
    expect(f.pushEvent).toHaveBeenCalledTimes(1);
    expect(f.pushEvent).toHaveBeenCalledWith(expect.objectContaining({type:'minecraft.event',
      meta:expect.objectContaining({replyEligibility:'system'})}),expect.objectContaining({trigger:'piggyback'}));
  } finally {f.dispose();vi.useRealTimers();}
});

it('does not promote an untrusted or unloaded speaker caption, or forward one after changing worlds',async()=>{
  vi.useFakeTimers();
  const f=maidSpeechFixture();
  try{
    f.emit(undefined,executionFeedbackContext('another original'));
    f.bot.entities[2].isValid=false;
    // Mark maid dead so an unloaded/dead speaker caption is not promoted.
    (f.engine as any).observeMaidReply(reply('context',{...context,lifeState:'dead',death:{maidId:id,ownerId:owner,eventId:'d-1',diedAt:at,evidence:'original_tlm_death_event'}}));
    f.pushEvent.mockClear();
    f.emit();
    expect(f.pushEvent.mock.calls).toEqual([[expect.objectContaining({
      senderKey:'minecraft',meta:expect.objectContaining({channel:'system'}),
    }),expect.anything()]]);
    (f.engine as any).observeMaidReply(reply('context',{...context,lifeState:'alive'},'query-alive',new Date(Date.parse(at)+1000).toISOString()));
    f.pushEvent.mockClear();
    f.bot.entities[2].isValid=true;
    f.emit();
    f.bot._client.emit('respawn',{worldState:{name:'trial:desert'}});
    await vi.advanceTimersByTimeAsync(500);
    expect(f.pushEvent).toHaveBeenCalledTimes(0);
  }finally{f.dispose();vi.useRealTimers();}
});
it('joins current companion perception by UUID and invalidates pre-teleport geometry without inferring absence',()=>{
  const state=new MaidState();state.observe(reply('context',{...context,position:[1,64,2],dimension:'minecraft:overworld'}));
  const now=Date.parse(at)+1000;state.decisionSummary(now,[],'old-place');
  const presence={uuid:id,entityId:462,identitySource:'qiandengji-maids/v1',source:'entity-snapshot' as const,
    sampledAt:new Date(now+500).toISOString(),distance:1,direction:'east' as const,dy:0,visibility:'visible' as const,lineOfSight:true};
  const joined=state.decisionSummary(now+500,[presence],'new-place')[0];
  expect(joined).toMatchObject({position:null,presence:'observed-here',entityObservation:{uuid:id,distance:1},lastObservation:{position:[1,64,2]}});
  expect(state.decisionSummary(now+600,[],'new-place')[0]).toMatchObject({presence:'unknown',position:null});
  expect(state.decisionSummary(now+600,[{...presence,uuid:owner}],'new-place')[0].presence).toBe('unknown');
  expect(state.summary()[0].position).toEqual([1,64,2]);
});
const death={maidId:id,ownerId:owner,name:'同行者',eventId:'death-123',diedAt:at,dimension:'minecraft:overworld',position:[-591,69,-304],evidence:'original_tlm_tombstone',nextStep:'检查墓碑与胶片；祭坛复活尚未实现'};

it('distinguishes six unlocked maid slots from six free slots without changing native fields',()=>{
  const packet=reply('inventory',{maidId:id,slotCount:36,availableSlots:6,slots:Array.from({length:6},(_,slot)=>({slot,id:'minecraft:bone',count:64}))});
  expect(maidInventoryAccess(packet)).toMatchObject({usableSlotRange:[0,5],usableSlotCount:6,freeSlotCount:0,emptySlots:[],lockedSlotCount:30});
  expect(packet.data.availableSlots).toBe(6);
  expect(maidInventoryAccess(reply('inventory',{...packet.data,slots:[{slot:0,id:'minecraft:bone',count:1}]}))).toMatchObject({emptySlots:[1,2,3,4,5]});
  expect(maidInventoryAccess(reply('inventory',{maidId:id,slotCount:36,slots:[]}))).toBeNull();
});

it('retains the authenticated original write rejection for receipt reads without resending or hiding it behind receipt_missing',async()=>{
  const engine=new QiandengjiEngine({cfg:structuredClone(MYMC_DEFAULTS) as never});
  const request=vi.fn(async (args:Record<string,unknown>)=>({...reply('receipt',{},String(args.requestId)),ok:false,error:'receipt_missing'}));
  const rejected={...reply('transfer',{message:'slot 6 is unavailable'},'original-write'),ok:false,error:'slot_unavailable'};
  const enqueue=vi.fn(()=>{(engine as any).observeMaidReply(rejected);return {text:'accepted',data:{taskId:12}}});
  Object.assign(engine,{bridge:{bot:{player:{uuid:owner}}},maidPort:{request,close(){}},enqueueTool:enqueue});
  const tool=engine.tools().find(t=>t.name==='mc_companions')!,ctx={role:'test',log:nullLogger()};
  await tool.handler({action:'transfer',maidId:id,requestId:'original-write',direction:'put',slot:6,count:1,playerWindowSlot:35},ctx);
  const result=await tool.handler({action:'receipt',maidId:id,operationId:'original-write'},ctx);
  expect(result).toMatchObject({failed:true,data:{receiptSource:'current_connection_original_reply',reply:{error:'slot_unavailable',requestId:'original-write'},goalCompleted:false}});
  expect(request).toHaveBeenCalledTimes(1);expect(enqueue).toHaveBeenCalledTimes(1);
  await tool.handler({action:'receipt',maidId:owner,operationId:'original-write'},ctx);
  expect(request).toHaveBeenCalledTimes(2);
  // A read-only unknown ID still reconciles with the server; absence is never converted into rejection/success.
  await tool.handler({action:'receipt',maidId:id,operationId:'older-write'},ctx);
  expect(request).toHaveBeenCalledTimes(3);expect(enqueue).toHaveBeenCalledTimes(1);
  const conflict=await tool.handler({action:'transfer',maidId:id,requestId:'original-write',direction:'put',slot:5,count:1,playerWindowSlot:35},ctx);
  expect(conflict).toMatchObject({failed:true,text:expect.stringContaining('不同操作')});
  expect(enqueue).toHaveBeenCalledTimes(1);
  // Queued acknowledgements are not final receipts: always ask the server for their newer state.
  (engine as any).maidWrites.set('accepted-write',{entry:{action:'transfer',maidId:id,requestId:'accepted-write',command:'unchanged'}});
  (engine as any).observeMaidReply(reply('transfer',{maidId:id,status:'queued'},'accepted-write'));
  await tool.handler({action:'receipt',maidId:id,operationId:'accepted-write'},ctx);
  expect(request).toHaveBeenCalledTimes(4);
});

it('delivers only authenticated public companion replies as replyable chat, retaining identity and deduplicating the operation',()=>{
  const engine=new QiandengjiEngine({cfg:structuredClone(MYMC_DEFAULTS) as never});
  const emit=vi.spyOn(engine as any,'emit').mockImplementation(()=>undefined);
  (engine as any).observeMaidReply(reply());emit.mockClear();
  const publicReply=reply('chat-result',{maidId:id,operationId:'near-1',status:'replied',
    observation:{maidId:id,conversation:'nearby_visitor',reply:'我很好，可以一起走走。'}},'near-1');
  (engine as any).observeMaidReply(publicReply);
  expect(emit).toHaveBeenCalledTimes(1);
  expect(emit.mock.calls[0]).toEqual(['minecraft.chat','[MC 伙伴] 同行者: 我很好，可以一起走走。',true,
    {trigger:'flush',meta:expect.objectContaining({from:'同行者',body:'我很好，可以一起走走。',senderUuid:id,senderKind:'companion',channel:'public',
      identityEvidence:'server-companion',chatChannel:'nearby',companionOperationId:'near-1',replyEligibility:'eligible'})},`companion:${id}`]);
  expect((emit.mock.calls[0][3] as any).meta).not.toHaveProperty('uname');
  (engine as any).observeMaidReply(publicReply);expect(emit).toHaveBeenCalledTimes(1);
  (engine as any).observeMaidReply(reply('chat-result',{maidId:id,operationId:'owner-1',status:'replied',observation:{reply:'主人的私聊内容'}},'owner-1'));
  expect(emit.mock.calls[1][0]).toBe('minecraft.event');
  (engine as any).observeMaidReply({...publicReply,recipientUuid:id,requestId:'other-1'});
  expect(emit).toHaveBeenCalledTimes(2);
});

it.each(['pending','unknown'])('does not promote %s, incomplete, or unbound dialogue into public chat',status=>{
  const state=new MaidState();state.observe(reply());
  const result=state.observe(reply('chat-result',{maidId:id,operationId:'near-1',status,
    observation:{maidId:id,conversation:'nearby_visitor',reply:'not a completed reply'}},'near-1'));
  expect(result?.publicDialogue).toBeUndefined();
  expect(state.observe(reply('chat-result',{maidId:id,operationId:'wrong-operation',status:'replied',
    observation:{maidId:id,conversation:'nearby_visitor',reply:'unbound'}},'unbound'))?.publicDialogue).toBeUndefined();
});

it('binds native maid identity to core observations and proximity, while reconnect cleanup cannot erase the new connection',()=>{
  const makeBot=()=>Object.assign(new EventEmitter(),{
    _client:Object.assign(new EventEmitter(),{uuid:owner,write:vi.fn()}),
    entity:{id:1,position:new Vec3(0,64,0)},entities:{},players:{},
    world:{raycast:()=>null},inventory:{items:()=>[]},chat:vi.fn(),game:{dimension:'overworld'},
  });
  const engine=new QiandengjiEngine({cfg:structuredClone(MYMC_DEFAULTS) as never});
  const first=makeBot(),second=makeBot(),e={id:780,uuid:id,name:'allay',type:'mob',position:new Vec3(1,64,0)};
  const emit=vi.spyOn(engine as any,'emit').mockImplementation(()=>undefined);
  (engine as any).attachExtension(first);
  (engine as any).observeMaidReply(reply('context',{...context,fullOriginalEntityMaid:true,viewerAppearance:'vanilla_compat_projection'}));
  expect(observedEntityIdentity(first,e)).toMatchObject({kind:'companion',name:'同行者',source:'qiandengji-maids/v1'});
  expect(observedEntityLabel(first,e)).toBe('同行者');expect(e.name).toBe('allay');
  expect(observedEntityIdentity(first,{...e,uuid:owner})).toBeNull();
  expect(observedEntityLabel(first,{...e,type:'player',username:'live'})).toBe('live');
  first.entities[780]=e;(engine as any).proximityTick(first);
  expect(emit.mock.calls.some(c=>String(c[1]).includes('看见同行者'))).toBe(true);
  (engine as any).attachExtension(second);
  (engine as any).observeMaidReply(reply());first._client.emit('end');
  expect(observedEntityIdentity(first,e)).toBeNull();
  expect(observedEntityLabel(second,e)).toBe('同行者');
  second._client.emit('end');expect(observedEntityIdentity(second,e)).toBeNull();
});
it('clears connection-scoped identity and keeps missing projection evidence unknown',()=>{
  const state=new MaidState();state.observe(reply());
  expect(state.identity(id.toUpperCase())).toMatchObject({label:'同行者',kind:'companion',ownerUuid:owner,observedAt:at});
  expect(state.identityNote(id)).toContain('同行者（归属本人');
  expect(state.brief()).toContain('同行者');expect(state.brief()).not.toMatch(/本人女仆|普通悦灵/);
  expect(state.identity(owner)).toBeNull();
  expect(state.identity(undefined)).toBeNull();
  state.reset();expect(state.identity(id)).toBeNull();
});
it('retains compact native identity and equipment instance names alongside registry IDs',()=>{
  const state=new MaidState();state.observe(reply('context',{...context,fullOriginalEntityMaid:true,viewerAppearance:'vanilla_compat_projection'}));
  state.observe(reply('inventory',{maidId:id,equipment:{main:{id:'minecraft:iron_sword',name:'赤铜柄·闪现匕首',count:1}}}));
  expect(state.summary()[0]).toMatchObject({entityIdentity:{uuid:id,kind:'companion',source:'qiandengji-maids/v1',originalEntity:true,viewerAppearance:'vanilla_compat_projection'},
    equipment:{main:{id:'minecraft:iron_sword',displayName:'赤铜柄·闪现匕首',count:1}}});
});
it('binds vanilla_compat_projection [伙伴] player entities to the unique live owned companion for presence and scene speech',()=>{
  const state=new MaidState();
  state.observe(reply('context',{...context,name:'肥鱼',fullOriginalEntityMaid:true,viewerAppearance:'vanilla_compat_projection',lifeState:'alive'}));
  const projUuid='40000000-0000-2000-8000-000000000099';
  expect(state.identityForEntity({uuid:projUuid,type:'player',username:'Kirito'})).toBeNull();
  const resolved=state.identityForEntity({uuid:projUuid,type:'player',username:'§b[伙伴] §f肥鱼'});
  expect(resolved).toMatchObject({uuid:projUuid,kind:'companion',name:'肥鱼',label:'肥鱼',ownerUuid:owner});
  const now=Date.parse(at)+1000;
  const decisions=state.decisionSummary(now,[{
    uuid:projUuid,
    identitySource:'qiandengji-maids/v1',
    sampledAt:new Date(now).toISOString(),
  } as any]);
  expect(decisions[0]?.presence).toBe('observed-here');
  expect(state.nearbySceneSpeech('[MC 系统] <肥鱼> 可米，我就在你身后3格。',new Set([projUuid]))).toMatchObject({
    text:'[MC 伙伴] 肥鱼: 可米，我就在你身后3格。',
  });
});
it('projects the observed conversation route with its own timestamp without inventing absent capabilities',()=>{
  const state=new MaidState();state.observe(reply());
  expect(state.summary()[0].conversation).toBeNull();
  const conversation={nearbyRange:8,addressExample:'同行者，你好',ownerWorkCommand:`/qdmaid chat ${id} <requestId> <工作要求>`,privateHistory:'DO_NOT_PROJECT'};
  state.observe(reply('context',{...context,conversation},'new','2026-11-08T02:55:24Z'));
  expect(state.summary()[0].conversation).toEqual({observedAt:'2026-11-08T02:55:24Z',nearbyRange:8,addressExample:conversation.addressExample,ownerWorkCommand:conversation.ownerWorkCommand});
  expect(state.brief()).toContain('范围=8格');expect(state.brief()).toContain('主人工作仍用 mc_companions chat');
  expect(JSON.stringify(state.summary())).not.toContain('DO_NOT_PROJECT');
  state.observe(reply('list',{maids:[context]},'list-new','2026-11-08T02:56:24Z'));
  expect(state.summary()[0].conversation?.observedAt).toBe('2026-11-08T02:55:24Z');
  state.observe(reply('context',context,'older-server','2026-11-08T02:57:24Z'));
  expect(state.summary()[0].conversation).toBeNull();expect(state.brief()).not.toContain('范围=8格');
});

it('pins the public server client and exposes optional tools and on-demand guidance',()=>{
  expect(createHash('sha256').update(readFileSync(new URL('../integrations/qiandengji/engine/maid-port.mjs',import.meta.url))).digest('hex')).toBe(source.sha256);
  expect(SERVER_TOOLS.find(t=>t.name==='mc_companions')).toBeDefined();
  expect(readServerGuide('maids').text).toContain('playerWindowSlot');
});
it('exposes workshop as a read and queues crafting under the original operation ID',async()=>{
  const engine=new QiandengjiEngine({cfg:structuredClone(MYMC_DEFAULTS) as never});
  const request=vi.fn(async(args:Record<string,unknown>)=>reply('workshop',{maidId:id,workshops:[{id:'home',recipes:['minecraft:torch']}]},String(args.requestId)));
  const enqueue=vi.fn(()=>({text:'queued',data:{taskId:12}}));
  Object.assign(engine,{bridge:{bot:{player:{uuid:owner}}},maidPort:{request,close(){},workshopSupported:true},enqueueTool:enqueue});
  const tool=engine.tools().find(t=>t.name==='mc_companions')!,ctx={role:'test',log:nullLogger()};
  expect(maidReadAction('workshop')).toBe(true);
  const workshop=await tool.handler({action:'workshop',maidId:id},ctx);
  expect(JSON.parse(workshop.text)).toMatchObject({data:{workshops:[{id:'home'}]}});
  const make={action:'make',maidId:id,requestId:'craft-1',workshopId:'home',recipeId:'minecraft:torch',quantity:4};
  expect(maidReadAction('make',make)).toBe(false);
  expect(await tool.handler(make,ctx)).toMatchObject({data:{companionOperation:{operationId:'craft-1',goalCompleted:false}}});
  expect(request).toHaveBeenCalledTimes(1);
  expect(enqueue).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(enqueue.mock.calls[0])).toContain(`/qdmaid make ${id} craft-1 home minecraft:torch 4 chest`);
  await tool.handler(make,ctx);
  expect(enqueue).toHaveBeenCalledTimes(1);
  expect(await tool.handler({...make,quantity:8},ctx)).toMatchObject({failed:true});
  expect(enqueue).toHaveBeenCalledTimes(1);
});

const craftArgs={action:'make',maidId:id,requestId:'work-1',workshopId:'home',recipeId:'minecraft:torch',quantity:4};
const craftQuery={action:'receipt',maidId:id,requestId:'read-work',operationId:'work-1'};
const crafted={maidId:id,actorId:owner,operationId:'work-1',action:'make',status:'completed',goalCompleted:true,
  observation:{operationId:'work-1',recipeId:'minecraft:torch',workshopId:'home',itemId:'minecraft:torch',
    quantity:4,count:4,inventory:'chest',effectsApplied:true,verified:true}};

function workshopEngine(request: (args:Record<string,unknown>)=>Promise<unknown>, workshopSupported=true) {
  const engine=new QiandengjiEngine({cfg:structuredClone(MYMC_DEFAULTS) as never});
  const enqueue=vi.fn(()=>({text:'accepted',data:{status:'accepted',taskId:12}}));
  const port={request:vi.fn(request),close(){},workshopSupported};
  Object.assign(engine,{bridge:{bot:{player:{uuid:owner}}},maidPort:port,enqueueTool:enqueue});
  const tool=engine.tools().find(t=>t.name==='mc_companions')!;
  return {engine,enqueue,port,call:(args:Record<string,unknown>)=>tool.handler(args,{role:'test',log:nullLogger()})};
}

it.each(['unsupported_action','reply_timeout'])('does not queue make when the workshop probe returns %s',async reason=>{
  const {call,enqueue,port}=workshopEngine(async args=>reason==='unsupported_action'
    ? {...reply('workshop',{},String(args.requestId)),ok:false,error:reason}
    : {ok:false,status:'unavailable',reason},false);
  expect(await call(craftArgs)).toMatchObject({failed:true,data:{companionOperation:{status:'not_dispatched',reason,goalCompleted:false}}});
  expect(port.request).toHaveBeenCalledWith(expect.objectContaining({action:'workshop',maidId:id}));
  expect(enqueue).not.toHaveBeenCalled();
});

it('reserves a craft ID across concurrent capability reads and distinguishes queue admission from server completion',async()=>{
  let answer!: (value:unknown)=>void;
  const {call,enqueue,port}=workshopEngine(()=>new Promise(resolve=>{answer=resolve;}),false);
  const first=call(craftArgs);
  const duplicate=await call({...craftArgs,inventory:'chest'});
  expect(duplicate).toMatchObject({data:{companionOperation:{status:'checking_capability',duplicate:true,goalCompleted:false}}});
  expect(enqueue).not.toHaveBeenCalled();
  const queryId=String(port.request.mock.calls[0][0].requestId);
  answer(reply('workshop',{maidId:id,workshops:[]},queryId));
  expect(await first).toMatchObject({data:{companionOperation:{status:'queued',goalCompleted:false}}});
  expect(enqueue).toHaveBeenCalledTimes(1);
  expect(await call(craftArgs)).toMatchObject({data:{companionOperation:{status:'queued',duplicate:true,goalCompleted:false}}});
  expect(enqueue).toHaveBeenCalledTimes(1);
});

it('queries the original server receipt before consulting a previously received refusal',async()=>{
  let response:unknown=reply('receipt',crafted,'read-work');
  const {call,engine,port}=workshopEngine(async()=>response);
  await call(craftArgs);
  (engine as any).observeMaidReply({...reply('make',{message:'too far'},'work-1'),ok:false,error:'out_of_range'});
  expect(await call(craftQuery)).toMatchObject({data:{data:{status:'completed',goalCompleted:true}}});
  expect(port.request).toHaveBeenCalledOnce();
  response={ok:false,status:'unavailable',reason:'reply_timeout'};
  expect(await call(craftQuery)).toMatchObject({failed:true,data:{status:'unavailable',reason:'reply_timeout'}});
  response={...reply('receipt',{},'read-work'),ok:false,error:'receipt_missing'};
  expect(await call(craftQuery)).toMatchObject({failed:true,data:{receiptSource:'current_connection_original_reply',reply:{error:'out_of_range'},goalCompleted:false}});
});

it.each([
  ['original operation ID',{...crafted,operationId:'another-order'}],
  ['operation action',{...crafted,action:'follow'}],
  ['verified completion',{...crafted,observation:{...crafted.observation,verified:false}}],
  ['submitted quantity',{...crafted,observation:{...crafted.observation,count:8,quantity:8}}],
  ['submitted inventory',{...crafted,observation:{...crafted.observation,inventory:'backpack'}}],
])('does not report completion when a receipt mismatches the %s',async(_name,data)=>{
  const {call}=workshopEngine(async()=>reply('receipt',data,'read-work'));
  await call(craftArgs);
  expect(await call(craftQuery)).toMatchObject({failed:true,data:{status:'unavailable',reason:'reply_mismatch',goalCompleted:false}});
});
it('resolves the maid transfer slot guide against the actual public script API',async()=>{
  const engine=new QiandengjiEngine({cfg:structuredClone(MYMC_DEFAULTS) as never});
  const guide=readServerGuide('maids').text;
  const api=JSON.parse(guide.match(/mymc_script (\{"api":"[^"]+"\})/)![1]);
  const result=await engine.tools().find(t=>t.name==='mc_script')!.handler(api,{role:'test',log:nullLogger()});
  expect(JSON.stringify(result)).toContain('including slot and instance identity');
  expect(result).not.toHaveProperty('failed',true);
});
it('requires exact protocol, recipient and real server framing before using observations',()=>{
  const line='QD_MAID '+JSON.stringify(reply());
  expect(maidSystemReply(line,owner)?.data?.maidId).toBe(id);
  expect(maidSystemReply('<Player> '+line,owner)).toBeNull();
  expect(maidSystemReply(line,id)).toBeNull();
  expect(maidSystemReply(line.replace('qiandengji-maids/v1','qiandengji-maids/v2'),owner)).toBeNull();
});
it('keeps ownership and unloaded/dead/old observations separate, retaining native tombstone evidence once',()=>{
  const state=new MaidState();state.observe(reply());expect(state.brief()).toContain('装备未查询');
  state.observe(reply('context',{...context,ownerId:id,name:'other'}));expect(state.brief()).not.toContain('other');
  state.observe(reply('context',{...context,loaded:false,lifeState:'unloaded_or_unavailable'},'q2','2026-11-06T14:25:35Z'));
  expect(state.brief()).toContain('未加载不等于死亡');
  const event=reply('lifecycle',{...context,lifeState:'dead',loaded:false,death},'death-123','2026-11-06T14:25:36Z');
  expect(state.observe(event)).toMatchObject({urgent:true,meta:{companionObservation:{kind:'death',companionId:id,ownerId:owner,eventId:'death-123'}}});
  expect(state.observe({...event,sampledAt:'2026-11-06T14:25:37Z'})).toBeNull();
  state.observe(reply());expect(state.brief()).toContain('已确认死亡');expect(state.brief()).toContain('[-591,69,-304]');
  state.reset();expect(state.brief()).toBe('');expect(state.observe(event)).not.toBeNull();
});
it('does not manufacture death from a missing entity or unmatched tombstone',()=>{
  const state=new MaidState();state.observe(reply('lifecycle',{...context,lifeState:'dead',death:{...death,maidId:owner}},'bad-death'));
  expect(state.brief()).not.toContain('已确认死亡');
});
it('projects nested death and recovery IDs at the host boundary without modifying native evidence',()=>{
  const f=maidSpeechFixture();
  const recovery={eventId:'recovery-confirmed',maidId:id,ownerId:owner,observedAt:'2026-11-06T14:26:00Z',
    evidence:'original_tlm_alive_entity',actualRevivalTimeKnown:false,persisted:true,resolvedDeathEventId:death.eventId};
  const dead=reply('lifecycle',{...context,lifeState:'dead',loaded:false,death},'death-request','2026-11-06T14:25:36Z');
  const alive=reply('context',{...context,recovery,historicalDeath:death},'recovery-request','2026-11-06T14:27:00Z');
  const original=structuredClone([dead,alive]);
  try{
    for(const packet of [dead,alive,alive]) (f.engine as any).observeMaidReply(packet);
    const rows=f.pushEvent.mock.calls.map(args=>(args as unknown as [{meta:any}])[0].meta.companionObservation);
    expect(rows).toHaveLength(2);
    for(const [index,key] of ['death','recovery'].entries()){
      const packet=original[index]!;
      const {maidId,...evidence}=packet.data[key] as Record<string,unknown>;
      expect(rows[index]).toMatchObject({companionId:id,ownerId:owner,eventId:evidence.eventId,
        sourceReceipt:{protocol:packet.protocol,requestId:packet.requestId,recipientUuid:owner,action:packet.action}});
      expect(rows[index][key]).toEqual({...evidence,companionId:maidId});
    }
    expect([dead,alive]).toEqual(original);
  }finally{f.dispose();}
});

it('projects every row of a list notice while keeping the original per-companion IDs',()=>{
  const f=maidSpeechFixture(),second='33333333-3333-4333-8333-333333333333';
  const maids=[id,second].map((maidId,i)=>({...context,maidId,lifeState:'dead',loaded:false,
    death:{...death,maidId,eventId:'death-'+i}}));
  try{
    (f.engine as any).observeMaidReply(reply('list',{maids},'list-both','2026-11-06T14:25:40Z'));
    const [e]=f.pushEvent.mock.calls[0] as unknown as [{meta:any}];
    const rows=e.meta.companionObservations;
    expect(rows).toHaveLength(2);
    for(const [i,companionId] of [id,second].entries()){
      expect(rows[i]).toMatchObject({companionId,death:{companionId,eventId:'death-'+i},sourceReceipt:{requestId:'list-both'}});
      expect(rows[i].death).not.toHaveProperty('maidId');
      expect(maids[i]!.death.maidId).toBe(companionId);
    }
  }finally{f.dispose();}
});

it('keeps owned lifecycle in the supervisor summary and exposes detail as an indexed fact partition',()=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(Date.parse(at)+1000);
  const facts=vi.spyOn(TacticalMinecraftWorld.prototype,'requestFacts').mockReturnValue({text:'body',parts:[{key:'body',text:'body'}],snapshotTypes:[],decision:{sampledAtMs:100,state:{ready:true}}});
  try{
    const engine=new QiandengjiEngine({cfg:structuredClone(MYMC_DEFAULTS) as never});
    expect(engine.requestFacts()?.partKeys).toEqual(expect.arrayContaining(['body','companions','nativeRpg','communication']));
    expect(engine.requestFacts()?.parts?.some(p=>p.key==='companions')).toBe(false);
    (engine as any).observeMaidReply(reply('context',{...context,lifeState:'dead',loaded:false,death}));
    const reading=engine.requestFacts();
    expect(reading?.decision?.state).toMatchObject({ready:true,companionObservations:[{companionId:id,observedAt:at,lifeState:'dead',death:{position:death.position}}]});
    expect(reading?.parts?.[0].key).toBe('companions');
    expect(reading?.text).not.toContain('slots');
  }finally{facts.mockRestore();clock.mockRestore();}
});

it('keeps old companion geometry out of current decision fields while retaining identity and dated evidence',()=>{
  const observed={...context,dimension:'minecraft:overworld',position:[1,64,2]};
  const state=new MaidState();state.observe(reply('context',observed));
  expect(state.decisionSummary(Date.parse(at)+1000)[0]).toMatchObject({freshness:'recent',position:observed.position,lifeState:'alive'});
  const stale=state.decisionSummary(Date.parse(at)+11_000)[0];
  expect(stale).toMatchObject({freshness:'historical',position:null,dimension:null,health:null,lifeState:'unknown',lastObservation:{position:observed.position,lifeState:'alive',observedAt:at}});
  expect(stale.entityIdentity.uuid).toBe(id);expect(stale.read).toMatchObject({action:'context',maidId:id});
  expect(state.brief(Date.parse(at)+11_000)).toContain('非当前位置');
  expect(state.summary()[0].position).toEqual(observed.position);
});
it('delivers attributed native replies once without treating pending or quoted actions as completed',()=>{
  const state=new MaidState();state.observe(reply());
  expect(state.observe(reply('chat-result',{maidId:id,status:'pending'},'chat-1'))).toBeNull();
  const done=reply('chat-result',{maidId:id,status:'replied',observation:{reply:'我想拿一把剑。'}},'chat-1');
  const notice=state.observe(done);expect(notice?.text).toContain('我想拿一把剑');expect(notice?.text).toContain('不证明动作完成');
  expect(state.observe({...done,sampledAt:'2026-11-06T14:25:39Z'})).toBeNull();
});
it.each([[36,0],[44,8],[9,9],[35,35]])('converts self window slot %i to native slot %i without touching any items',(window,native)=>{
  const args=maidArguments({action:'transfer',maidId:id,requestId:'gear-1',direction:'put',slot:2,count:1,playerWindowSlot:window});
  expect(args.playerSlot).toBe(native);expect(maidCommand(args).command.endsWith(`put 2 1 ${native}`)).toBe(true);
});
it('rejects confused slot spaces and requires saved write IDs',()=>{
  expect(()=>maidArguments({action:'transfer',maidId:id,requestId:'x',direction:'put',slot:2,count:1,playerSlot:0})).toThrow('playerWindowSlot');
  expect(()=>maidArguments({action:'equip',maidId:id,slot:2,hand:'main'})).toThrow('requestId');
});
it('correlates read replies, ignores player quotes, and releases pending reads on disconnect',async()=>{
  const client=Object.assign(new EventEmitter(),{uuid:owner,write:vi.fn()});
  const bot=Object.assign(new EventEmitter(),{_client:client,chat:vi.fn()});
  const port=createMaidPort(bot,{timeoutMs:500});
  const pending=port.request({action:'context',maidId:id,requestId:'query-1'});
  expect(bot.chat).toHaveBeenCalledTimes(1);
  bot.emit('messagestr','QD_MAID '+JSON.stringify(reply()),'chat',{},id);
  let settled=false;void pending.then(()=>{settled=true});await Promise.resolve();expect(settled).toBe(false);
  client.emit('custom_payload',{channel:MAID_CHANNEL,data:Buffer.from(JSON.stringify(reply()))});
  expect(await pending).toMatchObject({ok:true,data:{maidId:id}});
  const waiting=port.request({action:'inventory',maidId:id,requestId:'query-2'});client.emit('end');
  expect(await waiting).toMatchObject({ok:false,status:'not_dispatched'});
  expect(bot.listenerCount('messagestr')).toBe(0);expect(client.listenerCount('custom_payload')).toBe(0);
});
it('routes inventory writes through the original body queue and never starts a separate bot or native write',async()=>{
  const engine=new QiandengjiEngine({cfg:structuredClone(MYMC_DEFAULTS) as never});
  const enqueue=vi.fn(()=>({text:'accepted',data:{taskId:42}})),native=vi.fn();
  Object.assign(engine,{bridge:{bot:{}},maidPort:{request:native,close(){}},enqueueTool:enqueue});
  const tool=engine.tools().find(t=>t.name==='mc_companions')!;
  const result=await tool.handler({action:'equip',maidId:id,requestId:'equip-1',hand:'main',slot:2},{role:'task-worker',log:{} as never});
  expect(native).not.toHaveBeenCalled();expect(enqueue).toHaveBeenCalledWith('mc_do',expect.objectContaining({queue:'append',steps:[{skill:'chat',text:`/qdmaid equip ${id} equip-1 main 2`}]}),expect.any(Function),undefined,'task-worker',undefined,expect.any(Object));
  expect(result).toMatchObject({data:{taskId:42,companionOperation:{operationId:'equip-1',goalCompleted:false}}});
});

it('declares the actual read branches for independent SDK and worker scheduling',()=>{
  const tool={...SERVER_TOOLS.find(t=>t.name==='mc_companions')!,handler:vi.fn()};
  for(const action of ['context','inventory','tasks','inbox','resources'])
    expect(inspectToolCall(tool,tool.name,{action,companionId:id})).toMatchObject({valid:true,readOnly:true,requiresBody:false,dispatched:false});
  expect(inspectToolCall(tool,tool.name,{action:'receipt',companionId:id,operationId:'gear-1'})).toMatchObject({readOnly:true,requiresBody:false});
  expect(inspectToolCall(tool,tool.name,{action:'equip',companionId:id,requestId:'gear-1',hand:'main',slot:0})).toMatchObject({readOnly:false,requiresBody:true});
  expect(inspectToolCall(tool,tool.name,{action:'nearby'})).toMatchObject({valid:true,readOnly:true,requiresBody:false});
  expect(inspectToolCall(tool,tool.name,{action:'brain',companionId:id})).toMatchObject({valid:true,readOnly:true,requiresBody:false});
  expect(inspectToolCall(tool,tool.name,{action:'brain',companionId:id,choice:'native',requestId:'mode-1'})).toMatchObject({valid:true,readOnly:false,requiresBody:true});
  expect(tool.handler).not.toHaveBeenCalled();
});
it('uses the independent query port for nearby and brain reads, while keeping brain selection in the body queue',async()=>{
  const engine=new QiandengjiEngine({cfg:structuredClone(MYMC_DEFAULTS) as never});
  const request=vi.fn(async args=>reply(args.action,args.action==='nearby'?{maids:[]}:{maidId:id,choices:[]}));
  (engine as any).maidPort={request};
  (engine as any).bridge={bot:{player:{uuid:owner}}};
  const queue=vi.spyOn(engine as any,'enqueueTool').mockReturnValue({text:'accepted',data:{goal_completed:false}});
  const tool=engine.tools().find(t=>t.name==='mc_companions')!,ctx={role:'test',log:nullLogger()};
  await tool.handler({action:'nearby'},ctx);await tool.handler({action:'brain',maidId:id},ctx);
  expect(request).toHaveBeenCalledTimes(2);expect(queue).not.toHaveBeenCalled();
  await tool.handler({action:'brain',maidId:id,choice:'native',requestId:'mode-1'},ctx);
  expect(request).toHaveBeenCalledTimes(2);expect(queue).toHaveBeenCalledTimes(1);
  expect(maidCommand({action:'nearby',requestId:'nearby-1'}).command).toBe('/qdmaid nearby nearby-1');
});

it('does not turn an inventory or operation receipt into a newer life observation',()=>{
  const state=new MaidState();state.observe(reply());
  state.observe(reply('inventory',{maidId:id,ownerId:owner,equipment:{main:{id:'minecraft:iron_sword',count:1}}},'inventory-1','2026-11-06T14:25:40Z'));
  state.observe(reply('receipt',{maidId:id,ownerId:owner,status:'applied',observation:{taskId:'touhou_little_maid:attack'}},'receipt-1','2026-11-06T14:25:41Z'));
  expect(state.summary()).toMatchObject([{lifeState:'alive',health:20,observedAt:at,equipmentObservedAt:'2026-11-06T14:25:40Z'}]);
  expect(state.brief()).toContain('minecraft:iron_sword');
});

it('delivers fresh life observations and restoration once without replaying old death',()=>{
  const state=new MaidState();
  const initial=state.observe(reply('list',{maids:[context]}));
  expect(initial?.text).toContain('存活');
  expect(state.observe(reply('context',context,'same-life','2026-11-06T14:25:35Z'))).toBeNull();
  const lost=reply('lifecycle',{...context,lifeState:'dead',loaded:false,death:{...death,diedAt:'2026-11-06T14:25:36Z'}},'death-123','2026-11-06T14:25:36Z');
  expect(state.observe(lost)?.meta).toMatchObject({companionObservation:{kind:'death',companionId:id}});
  const restored=state.observe(reply('context',context,'alive-2','2026-11-06T14:25:40Z'));
  expect(restored?.meta).toMatchObject({companionObservation:{kind:'life-state',previousLifeState:'dead',lifeState:'alive'}});
  expect(restored?.text).toContain('遗物');
  expect(state.summary()).toMatchObject([{lifeState:'alive',death:null}]);
  expect(state.observe(lost)).toBeNull();
  expect(state.observe(reply('context',context,'alive-3','2026-11-06T14:25:41Z'))).toBeNull();
});

it('cannot publish a stale or mismatched lifecycle event using a different cached observation',()=>{
  const state=new MaidState();
  state.observe(reply('context',{...context,lifeState:'dead',death},'new-death','2026-11-06T14:25:40Z'));
  expect(state.observe(reply('lifecycle',{...context,lifeState:'dead',death},'old-death',at))).toBeNull();
  expect(state.observe(reply('lifecycle',{...context,ownerId:id,lifeState:'dead',death},'wrong-owner','2026-11-06T14:25:41Z'))).toBeNull();
});

it('keeps actual sitting and empty equipment visible to the supervisor without loading full inventories',()=>{
  const state=new MaidState();
  state.observe(reply('context',{...context,sitting:true,canMove:false,dimension:'minecraft:overworld',position:[1,64,2]}));
  state.observe(reply('inventory',{maidId:id,slots:[{slot:0,id:'minecraft:book',privateDetails:'not-a-summary'}],equipment:{main:{id:'minecraft:air',count:0},head:{id:'minecraft:air',count:0}}},'inventory-1','2026-11-06T14:25:35Z'));
  expect(state.summary()).toMatchObject([{sitting:true,canMove:false,position:[1,64,2],equipment:{main:{id:'minecraft:air',count:0}}}]);
  expect(JSON.stringify(state.summary())).not.toContain('not-a-summary');
  state.observe(reply('context',{...context,loaded:false,lifeState:'unloaded_or_unavailable'},'unloaded','2026-11-06T14:25:36Z'));
  expect(state.summary()).toMatchObject([{lifeState:'unknown',sitting:null,canMove:null,position:null}]);
});

it('treats a late old tombstone after confirmed survival as history, then accepts a genuinely newer death',()=>{
  const state=new MaidState();state.observe(reply('context',context,'alive','2026-11-06T14:26:00Z'));
  const stale=state.observe(reply('lifecycle',{...context,loaded:false,lifeState:'dead',death},'death-123','2026-11-06T14:27:00Z'));
  expect(stale?.urgent).toBe(false);
  expect(state.summary()).toMatchObject([{lifeState:'unknown',death:null,lastAliveAt:'2026-11-06T14:26:00Z',historicalDeath:{eventId:'death-123'}}]);
  expect(state.brief()).toContain('不能当成再次死亡');
  const newDeath={...death,eventId:'death-456',diedAt:'2026-11-06T14:28:00Z'};
  expect(state.observe(reply('lifecycle',{...context,loaded:false,lifeState:'dead',death:newDeath},'death-456','2026-11-06T14:28:01Z'))?.meta)
    .toMatchObject({companionObservation:{kind:'death',eventId:'death-456'}});
});

it('projects server-persisted recovery and historical death after a fresh client start without claiming currently loaded',()=>{
  const state=new MaidState();
  const observedAt='2026-11-06T14:26:00Z';
  const recovery={eventId:'recovery-1',maidId:id,ownerId:owner,observedAt,resolvedDeathEventId:death.eventId,
    evidence:'original_tlm_alive_entity',actualRevivalTimeKnown:false,persisted:true};
  state.observe(reply('context',{...context,loaded:false,lifeState:'unloaded_or_unavailable',health:undefined,
    lastSeenAlive:{name:context.name,observedAt,dimension:'minecraft:overworld',position:[1,64,2]},historicalDeath:death,recovery},'fresh','2026-11-06T14:27:00Z'));
  expect(state.summary()).toMatchObject([{lifeState:'unknown',death:null,lastAliveAt:observedAt,
    historicalDeath:{eventId:death.eventId},recovery:{eventId:'recovery-1',observedAt,actualRevivalTimeKnown:false,persisted:true}}]);
  expect(state.brief()).toContain('不是实际复活时间');
  expect(state.brief()).toContain('遗物另查');
  state.observe(reply('context',{...context,loaded:false,lifeState:'unloaded_or_unavailable'},'sparse','2026-11-06T14:28:00Z'));
  expect(state.summary()[0].historicalDeath?.eventId).toBe(death.eventId);
  expect(state.summary()[0].lifeState).toBe('unknown');
});

it('accepts a newer original death event before its tombstone exists and retains the same episode',()=>{
  const state=new MaidState();state.observe(reply());
  const native={...death,eventId:'native-death-2',diedAt:'2026-11-06T14:26:00Z',evidence:'original_tlm_death_event'};
  const event=reply('lifecycle',{...context,loaded:false,lifeState:'dead',death:native},native.eventId,native.diedAt);
  const notice=state.observe(event);
  expect(notice?.meta).toMatchObject({companionObservation:{kind:'death',eventId:native.eventId}});
  expect(notice?.text).not.toContain('墓碑记录确认');
  expect(state.summary()).toMatchObject([{lifeState:'dead',death:{eventId:native.eventId}}]);
  expect(state.observe(reply('lifecycle',{...event.data,death:{...native,evidence:'original_tlm_tombstone',tombstoneId:'later'}},native.eventId,'2026-11-06T14:26:01Z'))).toBeNull();
});

it('does not trust foreign, future or invalid recovery evidence or promote historical death to current',()=>{
  const state=new MaidState();const sampledAt='2026-11-06T14:27:00Z';
  state.observe(reply('context',{...context,loaded:false,lifeState:'unloaded_or_unavailable',historicalDeath:{...death,ownerId:id},
    lastSeenAlive:{observedAt:'2099-01-01T00:00:00Z'},recovery:{eventId:'bad-recovery',maidId:id,ownerId:id,
      observedAt:'2026-11-06T14:26:00Z',evidence:'original_tlm_alive_entity',actualRevivalTimeKnown:false,persisted:true}},'bad-evidence',sampledAt));
  expect(state.summary()).toMatchObject([{lifeState:'unknown',lastAliveAt:null,historicalDeath:null,recovery:null}]);
  const historical=new MaidState();historical.observe(reply('context',{...context,lifeState:'unloaded_or_unavailable',loaded:false,historicalDeath:death},'legacy',sampledAt));
  expect(historical.summary()).toMatchObject([{lifeState:'unknown',death:null,historicalDeath:{eventId:death.eventId}}]);
  expect(historical.brief()).not.toContain('早于确认存活 null');
});

it('delivers a newly observed recovery ID after list already established life, with its exact receipt',()=>{
  const state=new MaidState();state.observe(reply('list',{maids:[context]},'list-first'));
  const recovery={eventId:'recovery-late',maidId:id,ownerId:owner,observedAt:'2026-11-06T14:26:00Z',
    evidence:'original_tlm_alive_entity',actualRevivalTimeKnown:false,persisted:true,resolvedDeathEventId:death.eventId};
  const observed=reply('context',{...context,recovery,historicalDeath:death},'context-later','2026-11-06T14:27:00Z');
  const notice=state.observe(observed);
  expect(notice?.meta).toMatchObject({companionObservation:{kind:'life-state',eventId:recovery.eventId,
    lifecycleEventKind:'recovery-observation',lifeState:'alive',recovery,
    sourceReceipt:{protocol:observed.protocol,recipientUuid:owner,requestId:'context-later',action:'context',sampledAt:observed.sampledAt}}});
  expect(notice?.text).toContain('不是实际复活时间');
  expect(state.observe({...observed,requestId:'duplicate',sampledAt:'2026-11-06T14:28:00Z'})).toBeNull();
  expect(state.summary()[0].sourceReceipt.requestId).toBe('duplicate');
  state.observe(reply('inventory',{maidId:id,equipment:{}},'inventory-new','2026-11-06T14:29:00Z'));
  expect(state.summary()[0].sourceReceipt.requestId).toBe('duplicate');
});

it('retains recovery-event attribution on a fresh unloaded reading without announcing a present revival',()=>{
  const state=new MaidState(),recovery={eventId:'recovery-unloaded',maidId:id,ownerId:owner,observedAt:at,
    evidence:'original_tlm_alive_entity',actualRevivalTimeKnown:false,persisted:true};
  const notice=state.observe(reply('context',{...context,loaded:false,lifeState:'unloaded_or_unavailable',recovery}));
  expect(notice?.meta).toMatchObject({companionObservation:{eventId:recovery.eventId,lifeState:'unknown'}});
  expect(notice?.text).toContain('未加载不等于死亡');
  expect(notice?.urgent).toBe(false);
  expect(state.observe(reply('context',{...context,loaded:false,lifeState:'unloaded_or_unavailable',recovery},'again'))).toBeNull();
});

it('keeps death receipt IDs distinct from stable lifecycle IDs and ignores a foreign recovery',()=>{
  const state=new MaidState();
  const notice=state.observe(reply('lifecycle',{...context,lifeState:'dead',death},'transport-query'));
  expect(notice?.meta).toMatchObject({companionObservation:{eventId:death.eventId,
    sourceReceipt:{requestId:'transport-query',action:'lifecycle',recipientUuid:owner}}});
  state.observe(reply('context',context,'alive','2026-11-06T14:26:00Z'));
  expect(state.observe(reply('context',{...context,recovery:{eventId:'foreign',maidId:id,ownerId:id,
    evidence:'original_tlm_alive_entity',actualRevivalTimeKnown:false,persisted:true,observedAt:at}},'foreign','2026-11-06T14:27:00Z'))).toBeNull();
});

it('dispatches a concurrent chat request ID once and distinguishes submission from delivery',async()=>{
  const {engine,call}=workshopEngine(async()=>undefined);
  const send=vi.fn();
  Object.assign(engine,{bridge:{connected:true,bot:{player:{uuid:owner},game:{dimension:"overworld"},chat:send}}});
  const chat={action:'chat',maidId:id,text:'一起散步吗',requestId:'hello-1'};
  const [first,again]=await Promise.all([call(chat),call(chat)]);
  expect(first.text).toContain('尚未确认送达');
  expect(again).toMatchObject({data:{companionOperation:{duplicate:true,operationId:'hello-1'}}});
  expect(again.text).toContain('未重发');
  await call(chat);
  expect(await call({...chat,text:'第二句话'})).toMatchObject({failed:true});
  expect(send).toHaveBeenCalledTimes(1);
});

it.each(['controller_unavailable','other_failure'])('reports failed chat delivery before long receipt metadata (%s)',async reason=>{
  const data={maidId:id,actorId:owner,operationId:'hello-2',action:'chat',status:'failed',goalCompleted:false,
    fingerprint:'a'.repeat(64),observation:{reason,retryAllowed:true}};
  const {call}=workshopEngine(async args=>reply('receipt',data,String(args.requestId)));
  const read=await call({action:'receipt',maidId:id,operationId:'hello-2',operationAction:'chat'});
  expect(read.failed).not.toBe(true);
  const {maidId:companionId,...fields}=data;
  expect(read.data).toMatchObject({ok:true,data:{...fields,companionId}});
  expect(JSON.parse(read.text).data).toEqual({...fields,companionId});
  expect(read.text.slice(0,100)).toContain(reason==='controller_unavailable'?'控制器离线':'对话失败');
  expect(read.text.includes('召回')).toBe(reason==='controller_unavailable');
});

it('publishes one companion tool and reads a legacy packet without leaking implementation keys or editing speech',async()=>{
  const engine=new QiandengjiEngine({cfg:structuredClone(MYMC_DEFAULTS) as never});
  const spoken='我的名字和原话里有女仆、maidId 和 mc_maids';
  const request=vi.fn(async(args:Record<string,unknown>)=>reply('context',{...context,
    fullOriginalEntityMaid:true,equipment:{id:'mod:maid_armor'},observation:{reply:spoken,maidId:id}},String(args.requestId)));
  Object.assign(engine,{bridge:{bot:{player:{uuid:owner}}},maidPort:{request,close(){}}});
  const tools=engine.tools(), tool=tools.find(t=>t.name==='mc_companions')!;
  expect(tools.filter(t=>/mc_(maids|companions)$/.test(t.name)).map(t=>t.name)).toEqual(['mc_companions']);
  expect(JSON.stringify(tool)).not.toMatch(/maid|女仆/i);
  const ctx={role:'test',log:nullLogger()};
  const outcome=await tool.handler({action:'context',companionId:id},ctx);
  expect(request.mock.calls[0]?.[0]).toMatchObject({action:'context',maidId:id});
  expect(request.mock.calls[0]?.[0]).not.toHaveProperty('companionId');
  expect(outcome.data).toMatchObject({data:{companionId:id,observation:{reply:spoken,companionId:id},equipment:{id:'mod:maid_armor'}}});
  expect(outcome.text).not.toMatch(/"(?:maidId|fullOriginalEntityMaid)":/);
  const reading=JSON.parse(outcome.text);
  expect(reading).toMatchObject({action:'context',ok:true,data:{currentTaskLabel:'空闲',observation:{reply:spoken,companionId:id},equipment:{id:'mod:maid_armor'}}});
  expect(reading).not.toHaveProperty('protocol');
  expect(reading.data).not.toHaveProperty('taskId');
  expect(outcome.data).toMatchObject({protocol:'qiandengji-maids/v1',data:{taskId:'touhou_little_maid:idle'}});
  const recall=await tool.handler({action:'recall',companionId:id},ctx);
  expect(recall).toMatchObject({failed:true,data:{status:'not_dispatched',reason:'invalid_request_id'}});
  expect(recall.text).toMatch(/context.*requestId.*receipt.*operationId/u);
  expect(await tool.handler({action:'context',companionId:id,maidId:owner},ctx)).toMatchObject({failed:true});
  expect(request).toHaveBeenCalledTimes(1);
  expect(readServerGuide('companions').text).toContain('companionId');
  expect(readServerGuide('companions').text).not.toMatch(/mc_maids|maidId|女仆|touhou_little_maid/iu);
  expect(readServerGuide('companions').text).toMatch(/`tasks`.*农场.*`task`.*`taskId`/u);
  expect(readServerGuide('maids')).toEqual(readServerGuide('companions'));
});

it('keeps the public companion vocabulary in both server-pack changelogs',()=>{
  for(const root of ['integrations','packages']){
    const notes=readFileSync(new URL('../'+root+'/qiandengji/CHANGELOG.md',import.meta.url),'utf8');
    expect(notes).not.toMatch(/\bmaids?\b|mc_maids|maidId|女仆|touhou_little_maid/iu);
  }
});

it('projects only verified system notices and binds both original and displayed content',()=>{
  const f=maidSpeechFixture();
  const raw='[MC 系统] [女仆·恢复] Example 已再次确认原UUID存活；观察于 2026-01-02，不是实际复活时间。当前状态用 /qdmaid context '+id+' 查询；勿按旧墓碑重复复活。';
  const original=executionFeedbackContext(raw);
  try{
    f.emit(raw,original);
    const out=(f.pushEvent.mock.calls as unknown as [{text:string;meta:Record<string,unknown>}][])[0][0];
    expect(out.text).toContain('[伙伴·恢复]');
    expect(out.meta.serverOriginalSha256).toBe(original.originalSha256);
    expect(out.meta.executionFeedback).toEqual(executionFeedbackContext(out.text));
    f.emit(raw,executionFeedbackContext('another source'));
    expect(f.pushEvent).toHaveBeenLastCalledWith(expect.objectContaining({text:raw}),expect.anything());
    (f.engine as any).emit('minecraft.chat',raw,false,{meta:{channel:'public',chatBody:raw,executionFeedback:original}});
    expect(f.pushEvent).toHaveBeenLastCalledWith(expect.objectContaining({text:raw}),expect.anything());
  }finally{f.dispose();}
});

it('uses an advertised companion command for both the queued body and immediate speech without changing the original ID',async()=>{
  const {call,port,engine,enqueue}=workshopEngine(async()=>undefined);
  const chat=vi.fn();
  Object.assign(port,{companionFields:true});
  Object.assign(engine,{bridge:{connected:true,bot:{player:{uuid:owner},game:{dimension:'overworld'},chat}}});
  const args={action:'chat',companionId:id,text:'同行吗？',requestId:'ask'};
  await call(args);
  expect(chat).toHaveBeenCalledWith('/qdcompanion chat '+id+' ask 同行吗？');
  Object.assign(port,{companionFields:false});
  await call(args);expect(chat).toHaveBeenCalledTimes(1);
  Object.assign(port,{companionFields:true});
  await call({action:'follow',companionId:id,requestId:'join'});
  expect(chat).toHaveBeenCalledWith('/qdcompanion follow '+id+' join');
  expect(enqueue).not.toHaveBeenCalled();
  await call({action:'recall',companionId:id,requestId:'recall-01'});
  expect(JSON.stringify(enqueue.mock.calls)).toContain('/qdcompanion recall '+id+' recall-01');
  expect((await call({action:'cast',companionId:id,requestId:'unsupported',spellId:'example'}))).toMatchObject({failed:true});
  expect(enqueue).toHaveBeenCalledTimes(1);
  const schema=engine.tools().find(t=>t.name==='mc_companions')!.parameters as {properties:Record<string,{enum?:string[]}>};
  expect(schema.properties.action!.enum).not.toContain('cast');
  expect(schema.properties.operationAction!.enum).toContain('cast'); // a verified operation may still be queried
  expect(JSON.stringify(schema)).not.toMatch(/spellId|maidId|playerSlot"/u);
});

function companionTransferFixture(){
  const f=maidSpeechFixture(),enqueue=vi.fn(()=>({text:'accepted',data:{status:'accepted',taskId:1}})),engine=f.engine as any;
  const ids=[{slot:4,count:64,id:'minecraft:string'},{slot:9,count:64,id:'minecraft:redstone'}];
  const packet=(args:Record<string,unknown>)=>reply('inventory',{maidId:id,slotCount:36,availableSlots:36,slots:ids},
    String(args.requestId),new Date().toISOString());
  const port={request:vi.fn(async(args:Record<string,unknown>)=>packet(args))};
  Object.assign(f.bot,{player:{uuid:owner}});
  Object.assign(engine,{maidPort:port,enqueueTool:enqueue});
  const tool=f.engine.tools().find(t=>t.name==='mc_companions')!;
  const call=(args:Record<string,unknown>)=>tool.handler(args,{role:'test',log:nullLogger()});
  const read={action:'inventory',companionId:id};
  const take={action:'transfer',companionId:id,direction:'take',slot:4,count:3,inventory:'backpack'};
  return {...f,call,port,enqueue,read,take,ids,packet};
}

it('distinguishes invalid transfer arguments from absence and reports the requested observed slot without submitting',async()=>{
  const f=companionTransferFixture();
  try{
    const pack=await f.call(f.read);
    expect(pack.data).toMatchObject({ok:true,inventoryAccess:{usableSlotCount:36}});
    for(const [slot,item] of [[4,'minecraft:string'],[9,'minecraft:redstone']] as const){
      const first=await f.call({...f.take,slot});
      expect(first.text).toMatch(/去掉 inventory.*requestId/u);
      const again=await f.call({...f.take,slot,requestId:'kept-id'});
      for(const result of [first,again]){
        expect(result).toMatchObject({failed:true,data:{status:'not_dispatched',goalCompleted:false,
          lastObservedSlot:{slot,item,count:64,companionId:id}}});
        expect(result.text).toContain(item+'×64');
        expect(result.text).toContain('不能据此判断缺货');
        expect(result.text).not.toContain('backpack');
      }
      expect(again.text).not.toContain('缺少 requestId');
    }
    expect(f.port.request).toHaveBeenCalledTimes(1);
    expect(f.enqueue).not.toHaveBeenCalled();
  }finally{f.dispose();}
});

it('withholds ambiguous, stale, foreign, locked and pre-write slot evidence',async()=>{
  const f=companionTransferFixture();
  const hidden=async(input:Record<string,unknown>=f.take)=>{
    const denied=await f.call(input);
    expect(denied).toMatchObject({failed:true});
    expect(denied.data).not.toHaveProperty('lastObservedSlot');
    expect(denied.text).not.toContain('minecraft:string');
  };
  try{
    await f.call(f.read);
    await hidden({...f.take,companionId:owner});
    await hidden({...f.take,maidId:owner});
    await hidden({...f.take,direction:'put'});
    await hidden({...f.take,slot:17});
    const now=Date.now();
    const clock=vi.spyOn(Date,'now').mockReturnValue(now+30_000);
    try{await hidden();}finally{clock.mockRestore();}
    f.ids.push({...f.ids[0]!});
    await f.call(f.read);await hidden();f.ids.pop();
    f.port.request.mockImplementationOnce(async a=>({...f.packet(a),data:{...f.packet(a).data,availableSlots:4}}));
    await f.call(f.read);await hidden();
    await f.call(f.read);
    f.bot._client.emit('respawn',{worldState:{name:'trial:other'}});
    await hidden();
    await f.call(f.read);
    await f.call({action:'transfer',companionId:id,direction:'take',slot:4,count:1,requestId:'first'});
    await hidden();
    expect(f.enqueue).toHaveBeenCalledTimes(1);
  }finally{f.dispose();}
});

it('keeps only the newest matched read and drops it across reconnects and account changes',async()=>{
  const f=companionTransferFixture();
  try{
    let resolveOld!:(v:ReturnType<typeof f.packet>)=>void;
    f.port.request.mockImplementationOnce(()=>new Promise(resolve=>{resolveOld=resolve;}));
    const old=f.call({...f.read,requestId:'older'});
    f.port.request.mockImplementationOnce(async args=>({...f.packet(args),data:{...f.packet(args).data,
      slots:[{slot:4,id:'minecraft:paper',count:5}]}}));
    await f.call({...f.read,requestId:'latest'});
    resolveOld(f.packet({requestId:'older'}));
    await old;
    const evidence=await f.call(f.take);
    expect(evidence.data).toMatchObject({lastObservedSlot:{item:'minecraft:paper',count:5,readRequestId:'latest'}});
    Object.assign(f.bot,{player:{uuid:id}});
    expect((await f.call(f.take)).data).not.toHaveProperty('lastObservedSlot');
    Object.assign(f.bot,{player:{uuid:owner}});
    Object.assign(f.engine,{maidPort:{...f.port}});
    expect((await f.call(f.take)).data).not.toHaveProperty('lastObservedSlot');
    expect(f.enqueue).not.toHaveBeenCalled();
  }finally{f.dispose();}
});

it('corrects mistaken inventory writes to a read-only call without guessing a slot or dispatching any write',async()=>{
  const {call,port,enqueue}=workshopEngine(async()=>undefined);
  const read={action:'inventory',companionId:id};
  for(const args of [{...read,inventory:'backpack'},{...read,direction:'take',item:'example',count:2},
    {...read,playerWindowSlot:12},{...read,action:'transfer',direction:'take',count:1,slot:0},
    {...read,action:'transfer',direction:'take',item:'example',playerWindowSlot:12,count:1,requestId:'write-01'}]){
    const result=await call(args);
    expect(result).toMatchObject({failed:true,data:{status:'not_dispatched',goalCompleted:false}});
    expect(result.text).toContain(JSON.stringify(read));
    expect(result.text).toContain('transfer');
    expect(result.text).not.toMatch(/maid|unexpected argument/i);
    if(args.action==='transfer')expect(result.text).toMatch(/slot.+requestId/u);
  }
  const conflict=await call({...read,maidId:owner});
  expect(conflict.text).not.toContain(id);
  expect(port.request).not.toHaveBeenCalled();expect(enqueue).not.toHaveBeenCalled();
});

it.each(['failed','rejected'] as const)('surfaces %s once as private evidence, never as a completed reply',status=>{
  const state=new MaidState();state.observe(reply());
  const event=reply('chat-result',{maidId:id,actorId:owner,operationId:'op',status,observation:{
    conversation:'nearby_visitor',reason:'controller_unavailable',reply:'should not surface',maidId:id}},'op');
  expect(state.observe({...event,requestId:'wrong'})).toBeNull();
  expect(state.observe({...event,data:{...event.data,actorId:id}})).toBeNull();
  expect(state.dialogueHold(id)).toBeUndefined();
  const first=state.observe(event);
  const hold=state.dialogueHold(id);
  expect(hold?.operationId).toBe(status==='failed'?'op':undefined);
  expect(state.dialogueHold(owner)).toBeUndefined();
  expect(state.dialogueHold(id,Date.now()+121_000)).toBeUndefined();
  expect(first?.text).toContain('对话失败');expect(first?.text).not.toContain('should not surface');
  expect(first?.publicDialogue).toBeUndefined();
  expect(first?.meta.companionObservation).toMatchObject({status,operationId:'op'});
  expect(state.observe(event)).toBeNull();
});

function dialogueFixture(){
  let answer='queued';
  const packet=(requestId:string,status=answer)=>reply('receipt',{
    actorId:owner,maidId:id,action:'chat',operationId:'wait-1',status,observedAt:at,
    observation:{maidId:id,timeoutSeconds:10,nextCommand:'/qdmaid receipt '+id+' wait-1',
      conversation:'nearby_visitor',reply:status==='replied'?'verified answer':undefined}},requestId,
    new Date(Date.parse(at)+2000).toISOString());
  const rig=workshopEngine(async args=>packet(String(args.requestId)));
  const send=vi.fn(),emit=vi.fn(),bot={player:{uuid:owner},game:{dimension:'overworld'},chat:send};
  Object.assign(rig.port,{transport:'plugin_message'});
  Object.assign(rig.engine,{bridge:{connected:true,bot},emit});
  (rig.engine as any).maids.observe(reply());
  const start=()=>rig.call({action:'chat',companionId:id,requestId:'wait-1',text:'一起看看吗'});
  const read=()=>rig.call({action:'receipt',operationId:'wait-1',operationAction:'chat',companionId:id});
  return {...rig,send,emit,start,read,set:(s:string)=>{answer=s;},bot,packet};
}

const ackSilent='controller_acknowledged_without_speech';
it('keeps the original operation for one controller turn even if a queued ask is reworded',async()=>{
  vi.useFakeTimers();
  const rig=dialogueFixture();
  try{
    const send=()=>rig.call({action:'chat',companionId:id,requestId:'wait-2',text:'可以一起去看一下吗'});
    const start=rig.start();
    const second=send();
    await start;
    const held={failed:true,data:{status:'not_dispatched',reason:'companion_dialogue_pending',
      previousOperationId:'wait-1',sent:false,retryable:false,terminal:true,goalCompleted:false}};
    expect(await second).toMatchObject(held);
    await vi.advanceTimersByTimeAsync(17_000);
    expect(await send()).toMatchObject(held);
    expect(rig.send).toHaveBeenCalledTimes(1);
    rig.set('replied');
    await rig.read();
    expect(await send()).not.toMatchObject({failed:true});
    expect(rig.send).toHaveBeenCalledTimes(2);
  }finally{vi.useRealTimers();}
});
it('scopes the dialogue hold to the addressee and connection, without extending its lifetime',async()=>{
  vi.useFakeTimers();
  const rig=dialogueFixture();
  try{
    await rig.start();
    const message={action:'chat',text:'another question',companionId:id,requestId:'wait-2'};
    await rig.call({...message,companionId:'33333333-3333-4333-8333-333333333333',requestId:'other-1'});
    expect(rig.send).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(119_950);
    expect(await rig.call(message)).toMatchObject({failed:true,data:{previousOperationId:'wait-1'}});
    await vi.advanceTimersByTimeAsync(50);
    await rig.call(message);
    expect(rig.send).toHaveBeenCalledTimes(3);
    rig.bot.game.dimension='the_nether';
    await rig.call({...message,requestId:'new-world'});
    expect(rig.send).toHaveBeenCalledTimes(4);
  }finally{vi.useRealTimers();}
});
function silentReceipt(rig:ReturnType<typeof dialogueFixture>,requestId:string){
  const packet=rig.packet(requestId,'closed');
  return {...packet,data:{...packet.data,schema:1,goalCompleted:false,observation:{
    maidId:id,eventId:'evt-1',controller:'fixture',reason:ackSilent,retryAllowed:false}}};
}

it.each(['deadline','explicit'] as const)('closes an acknowledged but unspoken request once by %s without replay',async mode=>{
  vi.useFakeTimers();
  try{
    const rig=dialogueFixture();await rig.start();
    if(mode==='deadline')await rig.read();
    rig.port.request.mockImplementationOnce(async a=>silentReceipt(rig,String(a.requestId)));
    if(mode==='explicit')await rig.read();
    await vi.advanceTimersByTimeAsync(240000);
    expect(rig.port.request).toHaveBeenCalledTimes(mode==='deadline'?2:1);
    expect(rig.send).toHaveBeenCalledTimes(1);
    expect(rig.emit).toHaveBeenCalledTimes(1);
    expect(rig.emit).toHaveBeenCalledWith('minecraft.event',expect.any(String),false,
      expect.objectContaining({...(mode==='explicit'?{deliver:false}:{}),meta:expect.objectContaining({
        receiptSource:mode+'-read',companionObservation:expect.objectContaining({
          kind:'dialogue-result',status:'closed',closeReason:ackSilent,operationId:'wait-1'})})}));
  }finally{vi.useRealTimers();}
});

it('requires the complete matching no-speech proof and rejects contradictory speech evidence',()=>{
  const state=new MaidState();state.observe(reply());
  const packet=silentReceipt(dialogueFixture(),'read-1');
  const direct=(data:Record<string,unknown>)=>state.dialogueResult({...packet,data:{...packet.data,...data}});
  for(const extra of [{schema:2},{actorId:id},{action:'transfer'},{goalCompleted:true},{maidId:owner},{operationId:''}])
    expect(direct(extra)).toBeNull();
  for(const extra of [{maidId:owner},{eventId:''},{controller:null},{reason:'delivered'},{retryAllowed:true},
      {reply:'hi'},{spokenText:'hi'},{reply:{}},{speakRequestId:'voice'},{conversationClosed:false},{closeReason:'model_ended'}])
    expect(direct({observation:{...packet.data.observation,...extra}})).toBeNull();
  expect(direct({})?.publicDialogue).toBeUndefined();
  expect(direct({})).toBeNull();
});

it('coalesces queued checks then reads only the same operation once after the server deadline if no push arrived',async()=>{
  vi.useFakeTimers();
  try{
    const rig=dialogueFixture();await rig.start();
    const first=await rig.read();
    expect(first.text).not.toContain('qdmaid');
    expect(first.text.slice(0,120)).toContain('8 秒');
    expect((await rig.read()).data).toMatchObject({queried:false,operationId:'wait-1',goalCompleted:false});
    expect(rig.port.request).toHaveBeenCalledTimes(1);
    rig.set('replied');await vi.advanceTimersByTimeAsync(8999);
    expect(rig.port.request).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(rig.port.request).toHaveBeenLastCalledWith(expect.objectContaining({action:'receipt',maidId:id,operationId:'wait-1',operationAction:'chat'}));
    expect(rig.emit).toHaveBeenCalledWith('minecraft.event',expect.stringContaining('verified answer'),true,
      expect.objectContaining({meta:expect.objectContaining({receiptSource:'deadline-read'})}));
    (rig.engine as any).observeMaidReply({...rig.packet('wait-1'),action:'chat-result'});
    await vi.advanceTimersByTimeAsync(120000);
    expect(rig.emit).toHaveBeenCalledTimes(1);
    expect(rig.send).toHaveBeenCalledTimes(1);expect(rig.port.request).toHaveBeenCalledTimes(2);
  }finally{vi.useRealTimers();}
});

it.each(['push','disconnect','changed','terminal','other-action'] as const)('does not replay pending dialogue after %s',async mode=>{
  vi.useFakeTimers();
  try{
    const rig=dialogueFixture();await rig.start();await rig.read();
    if(mode==='push')(rig.engine as any).observeMaidReply({...rig.packet('wait-1','failed'),action:'chat-result'});
    if(mode==='disconnect')(rig.engine as any).clearCompanionWrites();
    if(mode==='changed')(rig.engine as any).bridge.bot={...rig.bot};
    if(mode==='terminal'){rig.set('replied');await vi.advanceTimersByTimeAsync(5100);await rig.read();}
    if(mode==='other-action')rig.port.request.mockImplementationOnce(async args=>{
      const result=rig.packet(String(args.requestId),'replied');result.data.operationId='wrong';return result;});
    await vi.advanceTimersByTimeAsync(120000);
    expect(rig.send).toHaveBeenCalledTimes(1);
    expect(rig.port.request).toHaveBeenCalledTimes(mode==='terminal'||mode==='other-action'?2:1);
    expect(rig.emit).toHaveBeenCalledTimes(mode==='push'||mode==='terminal'?1:0);
    if(mode==='terminal'){
      expect(rig.emit).toHaveBeenCalledWith('minecraft.event',expect.not.stringContaining('verified answer'),false,
        expect.objectContaining({deliver:false,meta:expect.objectContaining({receiptSource:'explicit-read',
          companionObservation:expect.objectContaining({kind:'dialogue-result',status:'replied',operationId:'wait-1'})})}));
    }
  }finally{vi.useRealTimers();}
});

it('clarifies companion write IDs before queue admission and does not invent IDs or retry',async()=>{
  const {engine,call,enqueue,port}=workshopEngine(async()=>{throw Error('unexpected dispatch')});
  const tool=engine.tools().find(t=>t.name==='mc_companions')!;
  expect(tool.description.slice(0,220)).toMatch(/follow.*stay.*sit.*recall.*chat.*companionId.*requestId.*receipt.*operationId/u);
  expect(tool.parameters.properties.action.enum).not.toContain('cast');
  for(const action of ['follow','stay','sit','recall','chat','task']){
    const out=await call({action,companionId:id,...(action==='chat'?{text:'你好'}:{})});
    expect(out).toMatchObject({failed:true,data:{status:'not_dispatched',reason:'invalid_request_id',goalCompleted:false}});
    expect(out.text).toContain('伙伴 '+action+' 未提交');
    expect(out.text).toMatch(/context.*companionId.*requestId.*receipt.*operationId/u);
    expect(out.text).not.toMatch(/maid|女仆|Error:/iu);
  }
  const invalid=await call({action:'context',companionId:id,requestId:'bad id'});
  expect(invalid.text).toContain('省略 requestId');
  expect(enqueue).not.toHaveBeenCalled();
  expect(port.request).not.toHaveBeenCalled();
  await call({action:'recall',companionId:id,requestId:'recall-01'});
  expect(enqueue).toHaveBeenCalledOnce();
});

it.each(['follow','stay','sit'])('sends a %s mode once independently of the current player task and retains its request ID',async action=>{
  const {call,port,engine,enqueue}=workshopEngine(async()=>{throw Error('unexpected read')});
  const chat=vi.fn();
  Object.assign(engine,{bridge:{connected:true,bot:{player:{uuid:owner},game:{dimension:'overworld'},chat}}});
  const args={action,companionId:id,requestId:'mode-01'};
  const out=await call(args);
  expect(out).toMatchObject({data:{companionOperation:{action,status:'sent',operationId:'mode-01',goalCompleted:false}}});
  expect(out.text).toContain('未核实');
  expect(chat).toHaveBeenCalledWith('/qdmaid '+action+' '+id+' mode-01');
  expect(await call(args)).toMatchObject({data:{companionOperation:{status:'sent',duplicate:true}}});
  expect(await call({...args,action:'recall'})).toMatchObject({failed:true});
  expect(chat).toHaveBeenCalledOnce();
  expect(port.request).not.toHaveBeenCalled();
  expect(enqueue).not.toHaveBeenCalled();
});

it('reserves a paced mode change and rechecks the connection before writing',async()=>{
  const {call,port,engine,enqueue}=workshopEngine(async()=>{throw Error('unexpected read')});
  const chat=vi.fn();
  const args={action:'stay',companionId:id,requestId:'stay-04'};
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve});
  Object.assign(engine,{bridge:{connected:true,bot:{player:{uuid:owner},game:{dimension:'overworld'},chat}},
    paceConnectedCommand:async(_bot:unknown,_signal:unknown,send:()=>unknown)=>{await gate;return send()}});
  const change=call(args);
  expect(await call(args)).toMatchObject({data:{companionOperation:{duplicate:true,status:'dispatching'}}});
  expect(await call({action:'receipt',companionId:id,operationId:'stay-04'}))
    .toMatchObject({data:{companionOperation:{status:'dispatching'}}});
  Object.assign(engine,{maidPort:{...port}});
  release();
  expect(await change).toMatchObject({failed:true,data:{companionOperation:{status:'not_dispatched'}}});
  expect(chat).not.toHaveBeenCalled();
  expect(port.request).not.toHaveBeenCalled();
  expect(enqueue).not.toHaveBeenCalled();
});

it('does not retry ambiguous mode deliveries, and never writes on an inhibited connection',async()=>{
  const {call,engine,enqueue}=workshopEngine(async()=>undefined);
  const chat=vi.fn(()=>{throw Error('packet status unknown')});
  Object.assign(engine,{bridge:{connected:true,bot:{player:{uuid:owner},game:{dimension:'overworld'},chat}},bodyInhibitReason:'暂不可用'});
  const args={action:'sit',companionId:id,requestId:'sit-04'};
  expect(await call(args)).toMatchObject({failed:true,data:{companionOperation:{status:'not_dispatched'}}});
  expect(chat).not.toHaveBeenCalled();
  Object.assign(engine,{bodyInhibitReason:null});
  expect(await call(args)).toMatchObject({failed:true,data:{companionOperation:{status:'unknown'}}});
  expect(await call(args)).toMatchObject({failed:true,data:{companionOperation:{status:'unknown',duplicate:true}}});
  expect(chat).toHaveBeenCalledOnce();
  expect(enqueue).not.toHaveBeenCalled();
});

it('corrects companion identity before a missing-player-name diagnostic, without replacing an active task',async()=>{
  const {engine,port,enqueue}=workshopEngine(async()=>{throw Error('unexpected read')});
  const chat=vi.fn(),bot={player:{uuid:owner},game:{dimension:'overworld'},players:{},chat,registry:{entitiesByName:{wolf:{}}}};
  Object.assign(engine,{bridge:{connected:true,bot},maids:{addresses:()=>[{name:'Ally',maidId:id},{name:'wolf',maidId:'22222222-2222-4222-8222-222222222222'}]},
    extensionPositionVoiceIdentity:()=>undefined});
  const tool=engine.tools().find(t=>t.name==='mc_do')!;
  const call=(step:unknown)=>tool.handler({queue:'afterCheckpoint',steps:[{skill:'look',yaw:0},step]},{role:'test',log:nullLogger()});
  for(const step of [{skill:'follow',companionId:id},{skill:'follow',target:'Ally',timeoutMs:9000},
    {skill:'goto_player',target:id},{skill:'goto_player',maidId:id}]){
    const out=await call(step);
    expect(out).toMatchObject({failed:true,data:{status:'not_dispatched',code:'COMPANION_NOT_PLAYER',step:2,sent:false,terminal:true}});
    expect(String((out as {text:string}).text)).toMatch(/第 2 步未受理.*mc_companions follow.*companionId.*requestId.*同世界.*goto/);
    expect(JSON.stringify(out)).not.toMatch(/maidId|女仆|要 name/u);
  }
  expect(chat).not.toHaveBeenCalled();expect(port.request).not.toHaveBeenCalled();expect(enqueue).not.toHaveBeenCalled();
  for(const step of [{skill:'follow',target:'wolf'},{skill:'follow',target:'Unknown'},{skill:'goto_player',target:{name:'Ally'}}])
    expect(await call(step)).not.toMatchObject({data:{code:'COMPANION_NOT_PLAYER'}});
  Object.assign(bot.players,{Ally:{uuid:owner}});
  expect(await call({skill:'follow',target:'Ally'})).not.toMatchObject({data:{code:'COMPANION_NOT_PLAYER'}});
});

it('reconciles a lost dialogue push once even without a model-issued receipt request',async()=>{
  vi.useFakeTimers();
  try{
    const rig=dialogueFixture();await rig.start();
    rig.set('replied');
    await vi.advanceTimersByTimeAsync(120999);
    expect(rig.port.request).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(rig.port.request).toHaveBeenCalledWith(expect.objectContaining({
      action:'receipt',operationId:'wait-1',operationAction:'chat',maidId:id,requestId:expect.not.stringMatching(/^wait-1$/)}));
    await vi.advanceTimersByTimeAsync(240000);
    expect(rig.port.request).toHaveBeenCalledTimes(1);
    expect(rig.emit).toHaveBeenCalledTimes(1);
    expect(rig.emit).toHaveBeenCalledWith('minecraft.event',expect.stringContaining('verified answer'),true,
      expect.objectContaining({meta:expect.objectContaining({receiptSource:'deadline-read'})}));
    expect(rig.send).toHaveBeenCalledTimes(1);
  }finally{vi.useRealTimers();}
});

it.each(['closed','cross-world','mismatched','advertised','push-during-read'] as const)(
  'keeps the original operation and identity across %s',async mode=>{
  vi.useFakeTimers();
  try{
    const rig=dialogueFixture();await rig.start();
    const packet=rig.packet('wait-1','queued');
    const push=(p:unknown)=>(rig.engine as any).observeMaidReply(p);
    if(mode==='advertised'){
      push({...packet,action:'chat'});
      rig.set('failed');
      await vi.advanceTimersByTimeAsync(8999);
      expect(rig.port.request).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(rig.port.request).toHaveBeenCalledTimes(1);
    }
    if(mode==='closed'){
      const close={...packet,action:'chat-result',data:{...packet.data,status:'closed',observation:{
        maidId:id,conversationClosed:true,closeReason:'model_ended'}}};
      push({...close,data:{...close.data,actorId:id}});
      push({...close,data:{...close.data,observation:{maidId:id,conversationClosed:false}}});
      expect(rig.emit).not.toHaveBeenCalled();
      push(close);push(close);
      expect(rig.emit).toHaveBeenCalledWith('minecraft.event',expect.stringContaining('未作答'),false,
        expect.objectContaining({meta:expect.objectContaining({companionObservation:expect.objectContaining({
          kind:'dialogue-result',status:'closed',closeReason:'model_ended',operationId:'wait-1'})})}));
    }
    if(mode==='cross-world')rig.bot.game.dimension='the_nether';
    if(mode==='mismatched')rig.port.request.mockImplementationOnce(async a=>{
      const result=rig.packet(String(a.requestId),'replied');result.data.operationId='other';return result;});
    if(mode==='push-during-read')rig.port.request.mockImplementationOnce(async a=>{
      push({...rig.packet('wait-1','failed'),action:'chat-result'});
      return rig.packet(String(a.requestId),'replied');
    });
    await vi.advanceTimersByTimeAsync(300000);
    expect(rig.send).toHaveBeenCalledTimes(1);
    expect(rig.emit).toHaveBeenCalledTimes(mode==='mismatched'||mode==='cross-world'?0:1);
    expect(rig.port.request).toHaveBeenCalledTimes(mode==='cross-world'||mode==='closed'?0:1);
    expect(rig.emit.mock.calls.filter(a=>a[0]==='minecraft.chat')).toHaveLength(0);
  }finally{vi.useRealTimers();}
});

it.each(['before','during','late-push'] as const)('rejects a stale dialogue result on a world change %s',async mode=>{
  vi.useFakeTimers();
  try{
    const rig=dialogueFixture();
    await rig.start();
    rig.set('replied');
    if(mode==='during')rig.port.request.mockImplementationOnce(async args=>{
      rig.bot.game.dimension='the_nether';
      return rig.packet(String(args.requestId),'replied');
    });
    else rig.bot.game.dimension='the_nether';
    if(mode==='late-push'){
      (rig.engine as any).observeMaidReply({...rig.packet('wait-1','replied'),action:'chat-result'});
    }else{
      const result=await rig.read();
      expect(result).toMatchObject({failed:true,data:{reason:'world_changed',retryAllowed:false}});
      expect(result.text).not.toContain('verified answer');
    }
    await vi.advanceTimersByTimeAsync(200000);
    expect(rig.emit).not.toHaveBeenCalled();
    expect(rig.send).toHaveBeenCalledTimes(1);
    expect(rig.port.request).toHaveBeenCalledTimes(mode==='during'?1:0);
  }finally{vi.useRealTimers();}
});

function modeFixture(action='follow'){
  const requestId='mode-test';
  const packet=(readId:string)=>reply('receipt',{
    schema:1,namespace:'native-body',ownerId:owner,maidId:id,action,requestId,operationId:requestId,
    arguments:JSON.stringify({requestId,action}),status:'applied',terminal:true,retryAllowed:false,
    observedAt:at,goalCompleted:false,observation:{effectsApplied:true},
  },readId,at);
  const rig=workshopEngine(async args=>packet(String(args.requestId)));
  const chat=vi.fn(),emit=vi.fn(),bot={player:{uuid:owner},game:{dimension:'overworld'},chat};
  Object.assign(rig.engine,{bridge:{connected:true,bot},emit});
  const start=()=>rig.call({action,companionId:id,requestId});
  const read=()=>rig.call({action:'receipt',operationId:requestId,operationAction:action,companionId:id});
  return {...rig,bot,chat,emit,packet,start,read,requestId,
    notices:()=>emit.mock.calls.filter(c=>c[3]?.meta?.companionObservation?.kind==='mode-result')};
}

it.each(['follow','stay','sit'])('closes one %s request by ID without claiming arrival or waking the main loop',async action=>{
  const rig=modeFixture(action);
  await rig.start();
  expect(rig.notices()).toEqual([]);
  await rig.read();
  await rig.read();
  expect(rig.notices()).toEqual([['minecraft.event',expect.any(String),false,expect.objectContaining({
    deliver:false,trigger:'piggyback',meta:expect.objectContaining({
      receiptSource:'explicit-read',companionObservation:expect.objectContaining({
        kind:'mode-result',action,companionId:id,operationId:rig.requestId,status:'applied',effectsApplied:true,goalCompleted:false,
      }),
    }),
  })]]);
  expect(rig.chat).toHaveBeenCalledOnce();
  expect(rig.enqueue).not.toHaveBeenCalled();
});

it('rejects another connection, recycled ID, wrong owner, stale packet or unproven effects for mode labels',async()=>{
  const rig=modeFixture();
  await rig.read();
  expect(rig.notices()).toHaveLength(0);
  await rig.start();
  for(const patch of [{ownerId:id},{maidId:owner},{operationId:'other'},{requestId:'other'},{action:'sit'},
      {status:'unknown'},{namespace:'other'},{terminal:false},{goalCompleted:true},{retryAllowed:true},
      {observedAt:new Date(Date.parse(at)-60_000).toISOString()},{observedAt:'invalid'},
      {arguments:'{}'},{arguments:'invalid'},{observation:{effectsApplied:false}}]){
    rig.port.request.mockImplementationOnce(async args=>{
      const packet=rig.packet(String(args.requestId));
      return {...packet,data:{...packet.data,...patch}};
    });
    await rig.read();
    expect(rig.notices()).toHaveLength(0);
  }
  rig.bot.game.dimension='the_nether';
  const count=rig.port.request.mock.calls.length;
  expect(await rig.read()).toMatchObject({failed:true,data:{reason:'world_changed'}});
  expect(rig.port.request).toHaveBeenCalledTimes(count);
  expect(rig.notices()).toHaveLength(0);
});

it('can reconcile a native push before a read without publishing twice',async()=>{
  const rig=modeFixture();
  await rig.start();
  const push={...rig.packet(rig.requestId),action:'follow'};
  (rig.engine as any).observeMaidReply(push);
  await rig.read();
  expect(rig.notices()).toHaveLength(1);
  expect(rig.notices()[0]![3].meta.receiptSource).toBe('server-push');
});

it('distinguishes local companion input mistakes from attempted writes and never echoes extra fields',async()=>{
  const {call,port,enqueue,engine}=workshopEngine(async()=>{throw Error('unexpected dispatch')});
  const desc=engine.tools().find(t=>t.name==='mc_companions')!.description.slice(0,400);
  expect(desc).toMatch(/chat.*companionId.*requestId.*text/);
  const message={action:'chat',companionId:id,requestId:'dialogue-42',text:'private-line'};
  const common={failed:true,data:{status:'not_dispatched',sent:false,terminal:true,retryable:false,goalCompleted:false}};
  for (const [args,tip] of [
    [{...message,operationId:'older'},/chat.*companionId.*requestId.*text.*receipt/],
    [{...message,recipient:'discard'},/chat.*companionId.*requestId.*text/],
    [{...message,companionId:'display-name'},/companionId.*list.*nearby/],
    [{action:'nearby',radius:12},/\{"action":"nearby"\}/],
    [{action:'context',companionId:id,text:'irrelevant'},/context.*companionId/],
    [{action:'receipt',companionId:id,requestId:'read-only'},/receipt.*operationId/],
    [{action:'chat',companionId:id,text:'private-line'},/requestId.*receipt/],
    [{action:'inventory',companionId:id,inventory:'chest'},/inventory.*companionId/],
  ] as const) {
    const result=await call(args);
    expect(result).toMatchObject(common);
    expect(result).toMatchObject({data:{code:expect.stringMatching(/^arguments\./)}});
    expect(result.text).toMatch(tip);
    expect(result.text).not.toMatch(/private-line|display-name|discard|unexpected argument|maidId|女仆/iu);
  }
  expect(port.request).not.toHaveBeenCalled();
  expect(enqueue).not.toHaveBeenCalled();
  expect((engine as any).maidWrites.size).toBe(0);
  Object.assign(engine,{bridge:{connected:true,bot:{player:{uuid:owner},game:{dimension:'overworld'},chat:vi.fn()}}});
  await call(message);
  const conflict=await call({...message,text:'different'});
  expect(conflict).toMatchObject(common);
  expect(conflict).toMatchObject({data:{code:'request_id_conflict',previousRequest:'preserved'}});
  expect(conflict.text).toMatch(/receipt.*operationId/);
  expect(enqueue).not.toHaveBeenCalled();
  expect((engine as any).bridge.bot.chat).toHaveBeenCalledOnce();
  expect((engine as any).maidWrites.size).toBe(1);
});

it('never resends a dialogue after an ambiguous transport exception or through a replaced port',async()=>{
  const {call,engine,enqueue,port}=workshopEngine(async()=>undefined);
  const chat=vi.fn(()=>{throw Error('untrusted packet detail')});
  const bot={player:{uuid:owner},game:{dimension:'overworld'},chat};
  Object.assign(engine,{bridge:{connected:true,bot}});
  const args={action:'chat',companionId:id,requestId:'dialogue-uncertain',text:'hello'};
  for(const duplicate of [false,true]){
    const result=await call(args);
    expect(result).toMatchObject({failed:true,data:{companionOperation:{status:'unknown',duplicate,operationId:args.requestId}}});
    expect(result.text).toMatch(/receipt.*operationId/);
    expect(result.text).not.toMatch(/未提交对话|untrusted packet detail/);
  }
  expect(chat).toHaveBeenCalledOnce();
  expect(enqueue).not.toHaveBeenCalled();
  const next={...args,requestId:'dialogue-next'};
  let release!:()=>void;
  const wait=new Promise<void>(resolve=>{ release=resolve; });
  Object.assign(engine,{paceConnectedCommand:async(_bot:unknown,_signal:unknown,send:()=>unknown)=>{await wait;return send()}});
  const first=call(next);
  const second=await call(next);
  expect(second).toMatchObject({data:{companionOperation:{status:'dispatching',duplicate:true}}});
  Object.assign(engine,{maidPort:{...port}});
  release();
  expect(await first).toMatchObject({failed:true,data:{companionOperation:{status:'not_dispatched'}}});
  expect(chat).toHaveBeenCalledOnce();
  expect(port.request).not.toHaveBeenCalled();
});

function recallFixture() {
  const requestId='local-recall-1';
  const rig=workshopEngine(async args=>({...reply('receipt',{},String(args.requestId)),ok:false,error:'receipt_missing'}));
  const emit=vi.fn(), bot={player:{uuid:owner},game:{dimension:'overworld'}};
  Object.assign(rig.engine,{bridge:{connected:true,bot},emit});
  const packet={...reply('recall',{message:'ignored'},requestId),ok:false,error:'control_changed'};
  const send=()=>rig.call({action:'recall',companionId:id,requestId});
  const read=()=>rig.call({action:'receipt',operationAction:'recall',companionId:id,operationId:requestId});
  const push=(patch:Record<string,unknown>={})=>(rig.engine as any).observeMaidReply({...packet,...patch});
  const notices=()=>emit.mock.calls.filter(c=>c[3]?.meta?.companionObservation?.kind==='recall-rejection');
  return {...rig,send,read,push,bot,requestId,notices};
}
it.each(['early','normal'])('correlates a %s pre-journal recall refusal once, never resending its original ID',async timing=>{
  const f=recallFixture();
  if(timing==='early')f.enqueue.mockImplementationOnce(()=>{
    f.push();
    expect(f.notices()).toHaveLength(0);
    return {text:'accepted',data:{status:'accepted',taskId:12}};
  });
  expect(await f.send()).toMatchObject({data:{companionOperation:{status:'queued',duplicate:false}}});
  if(timing==='normal')f.push();
  f.push();
  expect(await f.send()).toMatchObject({data:{companionOperation:{duplicate:true}}});
  expect(await f.read()).toMatchObject({failed:true,data:{receiptSource:'current_connection_original_reply',reply:{error:'control_changed'}}});
  expect(f.enqueue).toHaveBeenCalledTimes(1);
  expect(f.notices()).toHaveLength(1);
  expect(f.notices()[0][3]).toMatchObject({trigger:'piggyback',deliver:false,meta:{receiptSource:'server-push',
    companionObservation:{action:'recall',status:'rejected',error:'control_changed',companionId:id,operationId:f.requestId,goalCompleted:false}}});
});
it('leaves recall unconfirmed on lookup failure, unrelated recipients, read envelopes and late responses',async()=>{
  const f=recallFixture();
  await f.send();
  await f.read();
  for(const patch of [{recipientUuid:id},{action:'receipt'},{requestId:'other'},{error:'receipt_missing'},
    {error:'recall_unconfirmed'},{data:{operationId:'other'}},{data:{maidId:owner}},{data:{arrived:true}},
    {data:{replayed:true}},{data:{effectsApplied:true}}])f.push(patch);
  f.bot.game.dimension='elsewhere';
  f.push();
  expect(await f.read()).toMatchObject({failed:true,data:{reason:'world_changed'}});
  expect(f.port.request).toHaveBeenCalledTimes(1);
  expect(f.notices()).toHaveLength(0);
});
it('never attributes a synchronous response to a locally refused or disconnected recall',async()=>{
  const f=recallFixture();
  f.enqueue.mockImplementationOnce(()=>{ f.push();return {text:'refused',data:{status:'not_dispatched',taskId:0},failed:true}; });
  expect(await f.send()).toMatchObject({failed:true});
  expect(await f.send()).toMatchObject({data:{companionOperation:{duplicate:false,status:'queued'}}});
  (f.engine as any).bridge.connected=false;
  f.push();
  expect(f.notices()).toHaveLength(0);
});

function savedRig(dir:string,realm='realm-1',account=owner){
  const rig=modeFixture();
  rig.bot.player.uuid=account;
  Object.assign(rig.engine,{dataDir:dir,serverRealmKey:()=>realm});
  return rig;
}
function temporaryLedger(onTestFinished:(cb:()=>void)=>void) {
  const dir=mkdtempSync(join(tmpdir(),'companion-ledger-'));
  onTestFinished(()=>rmSync(dir,{recursive:true,force:true}));
  return dir;
}

it('prevents a reused chat write ID from dispatching a mode after restart, without replaying or linking old effects',async({onTestFinished})=>{
  const dir=temporaryLedger(onTestFinished);
  const rig=savedRig(dir);
  const conversation='只给这个伙伴看的话';
  await rig.call({action:'chat',companionId:id,requestId:rig.requestId,text:conversation});
  expect(rig.chat).toHaveBeenCalledOnce();
  (rig.engine as any).clearCompanionWrites();
  const ledger=join(dir,'companion-request-ids');
  const [file]=readdirSync(ledger);
  const body=readFileSync(join(ledger,file),'utf8');
  expect(JSON.parse(body)).toEqual([expect.stringMatching(/^[a-f0-9]{64}$/)]);
  for(const text of [conversation,owner,id,rig.requestId,'realm-1'])expect(file+body).not.toContain(text);
  const next=savedRig(dir);
  next.bot.game.dimension='the_nether';
  expect(await next.start()).toMatchObject({failed:true,data:{code:'request_id_conflict',
    status:'not_dispatched',sent:false,retryable:false,goalCompleted:false}});
  expect(await next.call({...craftArgs,requestId:next.requestId})).toMatchObject({failed:true,data:{code:'request_id_conflict'}});
  expect(next.chat).not.toHaveBeenCalled();
  expect(next.enqueue).not.toHaveBeenCalled();
  expect(next.port.request).not.toHaveBeenCalled();
  await next.read();
  expect(next.port.request).toHaveBeenCalledOnce();
  expect(next.notices()).toHaveLength(0);
  expect(await next.call({action:'follow',companionId:id,requestId:'different-intent'})).not.toMatchObject({failed:true});
  expect(next.chat).toHaveBeenCalledOnce();
});

it('separates server, account and companion, remembers even uncertain sends, and keeps ID case',async({onTestFinished})=>{
  const dir=temporaryLedger(onTestFinished);
  const first=savedRig(dir);
  first.chat.mockImplementation(()=>{throw Error('delivery unknown')});
  expect(await first.start()).toMatchObject({failed:true,data:{companionOperation:{status:'unknown'}}});
  const next=savedRig(dir);
  expect(await next.start()).toMatchObject({failed:true,data:{code:'request_id_conflict'}});
  await next.call({action:'follow',companionId:owner,requestId:first.requestId});
  await next.call({action:'follow',companionId:id,requestId:first.requestId.toUpperCase()});
  expect(next.chat).toHaveBeenCalledTimes(2);
  for(const rig of [savedRig(dir,'realm-2'),savedRig(dir,'realm-1',id)]){
    await rig.start();
    expect(rig.chat).toHaveBeenCalledOnce();
  }
});

it('queues once after proven local non-admission and never reopens on a lost queue acknowledgement',async({onTestFinished})=>{
  const dir=temporaryLedger(onTestFinished);
  const rig=savedRig(dir);
  rig.enqueue.mockImplementationOnce(()=>({text:'blocked',failed:true}) as any);
  expect(await rig.call(craftArgs)).toMatchObject({failed:true});
  const ready=savedRig(dir);
  await ready.call(craftArgs);
  expect(ready.enqueue).toHaveBeenCalledOnce();
  const next=savedRig(dir);
  expect(await next.call(craftArgs)).toMatchObject({failed:true,data:{code:'request_id_conflict'}});
  expect(next.enqueue).not.toHaveBeenCalled();
  next.enqueue.mockImplementationOnce(()=>{throw Error('delivery unknown')});
  const unknown={...craftArgs,requestId:'unknown-order'};
  expect(await next.call(unknown)).toMatchObject({failed:true,data:{companionOperation:{status:'unknown'}}});
  expect(await savedRig(dir).call(unknown)).toMatchObject({failed:true,data:{code:'request_id_conflict'}});
});

it('keeps an unreadable request history intact and allows reads only',async({onTestFinished})=>{
  const dir=temporaryLedger(onTestFinished);
  await savedRig(dir).start();
  const folder=join(dir,'companion-request-ids');
  const file=join(folder,readdirSync(folder)[0]);
  writeFileSync(file,'corrupt');
  const rig=savedRig(dir);
  expect(await rig.start()).toMatchObject({failed:true,data:{code:'request_history_unavailable'}});
  await rig.read();
  expect(rig.port.request).toHaveBeenCalledOnce();
  expect(rig.chat).not.toHaveBeenCalled();
  expect(readFileSync(file,'utf8')).toBe('corrupt');
});

it.each(['pending','complete','different-account','new-connection','different-origin'] as const)(
  'only ends verification for this pending conversation and the departing world (%s)',async mode=>{
    vi.useFakeTimers();
    const rig=dialogueFixture(),engine=rig.engine as any;
    const client=Object.assign(new EventEmitter(),{state:'play'});
    const bot=Object.assign(new EventEmitter(),rig.bot,{_client:client});
    engine.bridge.bot=bot;
    const dispose=installWorldIdentity(bot as never);
    const from='trial:rooms',to='minecraft:overworld';
    const announce=(a:string,b:string)=>(QiandengjiEngine.prototype as any).emit.call(engine,
      'minecraft.event','world switch',true,{meta:{worldTransition:{from:a,to:b}}});
    try {
      client.emit('login',{worldState:{name:from}});
      await rig.start();
      if(mode==='complete'){
        rig.set('replied');await rig.read();
        expect(rig.emit).toHaveBeenCalledTimes(1);
        rig.emit.mockClear();
      }
      announce(from,to); // A claim before the native switch is insufficient.
      expect(rig.emit).not.toHaveBeenCalled();
      if(mode==='different-account')bot.player.uuid=id;
      if(mode==='new-connection')engine.connectionGeneration+=1;
      client.emit('respawn',{worldState:{name:to}});
      announce(to,to);
      expect(rig.emit).not.toHaveBeenCalled();
      const before=mode==='different-origin'?'trial:other':from;
      announce(before,to);
      announce(before,to);
      await vi.advanceTimersByTimeAsync(240000);
      expect(rig.send).toHaveBeenCalledTimes(1);
      expect(rig.port.request).toHaveBeenCalledTimes(mode==='complete'?1:0);
      expect(rig.emit).toHaveBeenCalledTimes(mode==='pending'?1:0);
      if(mode==='pending'){
        expect(rig.emit).toHaveBeenCalledWith('minecraft.event',expect.any(String),false,
          {deliver:false,trigger:'piggyback',meta:{receiptSource:'scope-ended',companionObservation:{
            kind:'dialogue-boundary',action:'chat',companionId:id,operationId:'wait-1',status:'unknown',
            reason:'world_changed',from,to,goalCompleted:false}}});
        client.emit('respawn',{worldState:{name:from}});
        engine.observeMaidReply({...rig.packet('wait-1','replied'),action:'chat-result'});
        expect(await rig.read()).toMatchObject({failed:true,data:{reason:'world_changed',retryAllowed:false}});
        expect(await rig.start()).toMatchObject({failed:true,data:{reason:'world_changed',retryAllowed:false}});
        expect(rig.send).toHaveBeenCalledTimes(1);
        expect(rig.port.request).not.toHaveBeenCalled();
        expect(rig.emit).toHaveBeenCalledTimes(1);
      }
    } finally { dispose();vi.useRealTimers(); }
  });

it('accepts a redundant chat verb while preserving receipt reads, strict validation and the write identity', async()=>{
  const args={action:'chat',companionId:id,text:'同行吗？',requestId:'ask-1',operationAction:'chat'};
  const native=maidArguments(args);
  expect(native).toEqual({action:'chat',maidId:id,requestId:'ask-1',text:'同行吗？'});
  expect(args.operationAction).toBe('chat');
  const receipt={action:'receipt',companionId:id,operationId:'ask-1',operationAction:'chat'};
  expect(maidArguments(receipt)).toMatchObject({action:'receipt',operationAction:'chat',operationId:'ask-1'});
  for(const patch of [{operationId:'ask-1'},{operationAction:'follow'},{chatCommand:'untrusted'},{action:'follow'},
    {text:'two\nlines'},{requestId:undefined},{companionId:'name'}])expect(()=>maidArguments({...args,...patch})).toThrow();
  const {call,port,engine}=workshopEngine(async()=>undefined);
  const chat=vi.fn();
  Object.assign(port,{companionFields:true});
  Object.assign(engine,{bridge:{connected:true,bot:{player:{uuid:owner},game:{dimension:'overworld'},chat}}});
  await call(args);
  expect(chat).toHaveBeenCalledWith('/qdcompanion chat '+id+' ask-1 同行吗？');
  await call({action:'chat',companionId:id,text:'同行吗？',requestId:'ask-1'});
  expect(chat).toHaveBeenCalledTimes(1);
});

it('routes a native type lookup failure for a known companion without guessing arrival or sending a message',()=>{
  const {engine,enqueue}=workshopEngine(async()=>{throw Error('unexpected read')});
  const chat=vi.fn(),bot={players:{},chat,registry:{entitiesByName:{wolf:{}}}};
  Object.assign(engine,{bridge:{connected:true,bot},maids:{addresses:()=>[{name:'Ally',maidId:id},{name:'wolf',maidId:id}]},
    extensionPositionVoiceIdentity:()=>undefined});
  const hint=(target:string,kind='blocked',skill='find')=>
    (engine as unknown as {localRecoveryAdvice(e:unknown):string|undefined}).localRecoveryAdvice(
      {kind,steps:[{skill,outcome:'fail',why:'不认识「'+target+'」这种方块或实体；检查输入'}]});
  expect(hint('Ally')).toContain('mc_companions list');
  expect(hint('Ally')).toContain('不代表已经会合');
  expect(hint('Ally','done')).toBeUndefined();
  expect(hint('Ally','blocked','attack')).toBeUndefined();
  expect(hint('wolf')).toBeUndefined();
  expect(hint('Unknown')).toBeUndefined();
  Object.assign(bot.players,{Ally:{uuid:owner}});
  expect(hint('Ally')).toBeUndefined();
  expect(chat).not.toHaveBeenCalled();
  expect(enqueue).not.toHaveBeenCalled();
});
