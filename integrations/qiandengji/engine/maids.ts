import { companionTaskLabel, companionTerminology } from './companion-view.ts';
import type { ToolDef } from 'agent-mc-world/contracts';
import type { EntityIdentity, IdentityObservation } from 'agent-mc-world/extension';
import { COMPANION_TOOL, MAID_CHANNEL, decodeMaidReply, maidCommand, type MaidCommand, type MaidReply } from './maid-port.mjs';

const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const text=(v:unknown,max=160)=>typeof v==='string'?v.replace(/[\r\n\u0000-\u001f]/g,' ').slice(0,max):'';
const reads=new Set(['nearby','list','context','inventory','tasks','workshop','receipt','inbox','skins','voices','resources']);
export const maidReadAction=(action:unknown,args:Record<string,unknown>={})=>typeof action==='string'
  &&(reads.has(action)||action==='brain'&&args.choice===undefined);
const parameters=structuredClone(COMPANION_TOOL.parameters) as {properties:Record<string,unknown>};
// This host queues writes on its own body. Native spellcasting requires the port's
// confirmed context spellbook. Never bypass that precondition via the chat queue.
const actionField=parameters.properties.action as {enum:string[]};
actionField.enum=actionField.enum.filter(value=>value!=='cast');
delete parameters.properties.spellId;
delete parameters.properties.playerSlot;
parameters.properties.companionId = {...parameters.properties.companionId as object,
  description:'Exact companion UUID returned by list or nearby. Do not use a player UUID or a display name.'};
for (const field of Object.values(parameters.properties)) {
  if (object(field) && typeof field.description==='string') field.description=companionTerminology(field.description);
}
parameters.properties.direction={...parameters.properties.direction as object,
  description:'transfer only. inventory is a separate read action. For take/put use companionId, direction, observed slot, count and a saved requestId. Omit inventory and item.'};
parameters.properties.requestId={...parameters.properties.requestId as object,
  description:'Required for every write (follow, stay, sit, recall, chat, etc.). Save a unique ID, then query receipt with it as operationId. Never resend on uncertainty.'};
parameters.properties.playerWindowSlot={type:'integer',minimum:9,maximum:44,
  description:'Actual self inventory window slot: 9–35 main inventory, 36–44 hotbar. Read mc_script api:inventory.items, then await bot.inventory.items() for exact slots; mc_bag totals do not identify a slot. Converted to Bukkit 0–35 by this adapter; do not pass a Bukkit slot here. Required for transfer put.'};
export const QIANDENGJI_COMPANIONS_TOOL:Omit<ToolDef,'handler'>={...COMPANION_TOOL,parameters,
  readOnlyCall: args => maidReadAction(args.action,args),
  description:'伙伴与玩家分开。list 查自己的伙伴，nearby 找附近伙伴。context、inventory、tasks 读取现状。follow、stay、sit、recall、chat 等写操作要用查到的 companionId 和已保存的唯一 requestId（1–48 位英文字母、数字、下划线或短横线）。已发或结果不明时，只用 receipt 加原 companionId、operationId（原 requestId）核实，勿重发。follow 是让伙伴跟我走。我要去伙伴身边时查 nearby 或 context 核实同世界的当前位置，再用 goto。 '
    +'chat 仅传 action:"chat"、companionId、requestId、text（1–140 字纯文本）。nearby 不传半径。pending 或 unknown 不能当作已答复。transfer put 要用本人窗口槽 playerWindowSlot（主包 9–35、快捷栏 36–44），先用 mc_bag {detail:"slots"} 核对。'
    +'先查 workshop 的工位、配方、单次产出和 currentOrder。确认支持后再 make。任务、交谈、背包和恢复说明见 mc_guide topic:companions。'
    +' 农务从 tasks 选有权限的地块。inventoryAccess 区分可用容量与空槽。equip 交换装备后查 inventory。make 每条连接每个 requestId 只排一次，断线后仍以原 operationId 加 operationAction:make 查 receipt，核对 status、goalCompleted、实物数量和库存。'
    +'未加载不代表死亡，不自动重建。附近直呼名字时按 context.conversation 的范围和频道交谈。brain 无 choice 只读，选择已观测的模式是写操作。伙伴操作不用公屏或 mc_cast 代发。'};

/** Local validation only. A command handed to a transport can still arrive. */
export function companionInputHint(args:Record<string,unknown>,error:unknown):string {
  const message=companionTerminology(error instanceof Error ? error.message : String(error));
  const prefix='伙伴操作未提交。';
  if (args.action==='nearby') return prefix+'附近查询只需 {"action":"nearby"}，由服务器决定范围。';
  if (args.action==='receipt') return prefix+'receipt 要传原 companionId 和原 operationId（写入时的 requestId），可补原 operationAction。';
  if (message.includes('exact companionId')) return prefix+'companionId 必须是 list 或 nearby 实查的完整伙伴 UUID。';
  if (args.action==='chat') return prefix+'仅传 action:"chat"、companionId、已保存的唯一 requestId 和 text（1–140 字纯文本）。用 receipt 加原 companionId、operationId 核实已发内容，不要重发。';
  if (args.action==='context') return prefix+'context 查询只需 action 和实查的 companionId。';
  return prefix+message;
}

export function companionInventoryCorrection(args:Record<string,unknown>):string|undefined {
  if(args.action!=='inventory'&&args.action!=='transfer')return;
  const id=args.companionId??args.maidId;
  if(typeof id!=='string'||!uuid.test(id)||(Object.hasOwn(args,'companionId')&&Object.hasOwn(args,'maidId')&&args.companionId!==args.maidId))
    return '未提交。先用 list 或 nearby 确认唯一的 companionId。';
  // Always give a read, never invent a slot or a second transfer.
  const read='查伙伴背包只传 '+JSON.stringify({action:'inventory',companionId:id})+'。';
  if(args.action==='inventory')return '未提交。'+read+'不加 inventory、direction、item、数量或槽位。要取放物品改用 transfer。';
  const fixes:string[]=[];
  if(Object.hasOwn(args,'inventory'))fixes.push('去掉 inventory 字段，inventory 是单独的查询动作');
  if(Object.hasOwn(args,'item'))fixes.push('去掉 item，按实读 slot 选物品');
  if(!Object.hasOwn(args,'requestId'))fixes.push('缺少 requestId');
  else if(typeof args.requestId!=='string'||!/^[A-Za-z0-9_-]{1,48}$/u.test(args.requestId))fixes.push('requestId 只用 1–48 位字母、数字、下划线或短横线');
  if(args.direction==='put'&&!Object.hasOwn(args,'playerWindowSlot'))fixes.push('put 缺少 playerWindowSlot');
  return '本次 transfer 参数未提交，不能据此判断缺货。'+(fixes.length?fixes.join('。')+'。':'')+read
    +'取放只传 action=transfer、companionId、direction（take 或 put）、实读 slot、count（1–64）和唯一 requestId。put 另加 playerWindowSlot（9–44）。已提交的只查原 operationId。';
}
// Only the last owner-scoped, matched inventory read may contextualize a
// rejected take. This never authorizes a transfer or changes the user's args.
export function lastObservedCompanionSlot(args:Record<string,unknown>,reply:MaidReply,now:number) {
  const companionId=args.companionId??args.maidId,data=reply.data,slot=args.slot;
  const age=now-Date.parse(reply.sampledAt);
  if(args.action!=='transfer'||args.direction!=='take'||typeof companionId!=='string'||!uuid.test(companionId)
    ||(Object.hasOwn(args,'maidId')&&args.maidId!==companionId)
    ||typeof data?.maidId!=='string'||data.maidId.toLowerCase()!==companionId.toLowerCase()
    ||(data.ownerId!==undefined&&data.ownerId!==reply.recipientUuid)
    ||!Number.isFinite(age)||age<0||age>10_000||!Number.isSafeInteger(slot)||Number(slot)<0
    ||!maidInventoryAccess(reply)||Number(slot)>=Number(data.availableSlots)||!Array.isArray(data.slots))return;
  const rows=data.slots.filter(row=>object(row)&&row.slot===slot);
  const item=rows[0];
  if(rows.length!==1||!object(item)||typeof item.id!=='string'||item.id==='minecraft:air'
    ||item.id.length>128||!/^[a-z0-9_.-]+:[a-z0-9_./-]+$/u.test(item.id)
    ||!Number.isSafeInteger(item.count)||Number(item.count)<=0)return;
  return {companionId,slot,item:item.id,count:item.count,sampledAt:reply.sampledAt,readRequestId:reply.requestId};
}
export function maidArguments(args:Record<string,unknown>):Record<string,unknown> {
  if(args.action==='cast')throw Error('This companion tool cannot submit a native spell through the body queue.');
  if(Object.hasOwn(args,'playerSlot'))throw Error('Use playerWindowSlot from your current inventory (9–44); Bukkit playerSlot is internal to this adapter.');
  const {playerWindowSlot,companionId,...native}=args;
  // Some clients repeat the write verb in the receipt discriminator.
  // Preserve the original id and keep every other wire check intact.
  if(native.action==='chat' && native.operationAction==='chat' && !Object.hasOwn(native,'operationId'))
    delete native.operationAction;
  // v1 protocol only. Keep older calls readable without advertising a second tool.
  if(Object.hasOwn(args,'companionId')){
    if(Object.hasOwn(args,'maidId')&&args.maidId!==companionId)throw Error('Conflicting companion identity.');
    native.maidId=companionId;
  }
  if(playerWindowSlot!==undefined){
    if(args.action!=='transfer'||!Number.isInteger(playerWindowSlot)||Number(playerWindowSlot)<9||Number(playerWindowSlot)>44)
      throw Error('playerWindowSlot must be an observed self inventory slot 9–44, only for transfer.');
    native.playerSlot=Number(playerWindowSlot)>=36?Number(playerWindowSlot)-36:Number(playerWindowSlot);
  }
  try { maidCommand(native); } // Validate with the pinned client without sending.
  catch(error){throw Error(companionTerminology(error instanceof Error ? error.message : String(error)));}
  return native;
}
export function maidSystemReply(line:string,selfUuid:string|undefined):MaidReply|null {
  return line.startsWith('QD_MAID ')&&line.length<=24008
    ?decodeMaidReply({channel:MAID_CHANNEL,data:Buffer.from(line.slice(8),'utf8')},selfUuid):null;
}

/** Native availableSlots is unlocked capacity, not the number of empty slots. Keep the original packet unchanged. */
export function maidInventoryAccess(reply:MaidReply):Record<string,unknown>|null {
  const data=reply.data,n=data?.availableSlots,total=data?.slotCount;
  if(!reply.ok||reply.action!=='inventory'||!Number.isSafeInteger(n)||!Number.isSafeInteger(total)
    ||Number(n)<0||Number(n)>Number(total)||Number(total)>256||!Array.isArray(data?.slots))return null;
  const occupied=new Set<number>();
  for(const value of data.slots){
    if(!object(value)||!Number.isSafeInteger(value.slot)||Number(value.slot)<0||Number(value.slot)>=Number(total)
      ||typeof value.count!=='number'||!Number.isFinite(value.count))return null;
    if(value.count>0&&value.id!=='minecraft:air'&&Number(value.slot)<Number(n))occupied.add(Number(value.slot));
  }
  const emptySlots=Array.from({length:Number(n)},(_,i)=>i).filter(i=>!occupied.has(i));
  return {observedAt:reply.sampledAt,usableSlotCount:n,usableSlotRange:Number(n)>0?[0,Number(n)-1]:null,
    emptySlots,freeSlotCount:emptySlots.length,lockedSlotCount:Number(total)-Number(n),
    note:'availableSlots 是已解锁可用容量，不是空槽数。只在可用槽范围操作；空槽为本次 inventory 回执的推导，背包变化后重读。'};
}

type MaidReceipt=Pick<MaidReply,'protocol'|'recipientUuid'|'action'|'requestId'|'sampledAt'>;
type FollowObservation={observedAt:string;policy:string;active:boolean|null;state:string|null;
  walkBeyond:number|null;stopWithin:number|null;recoveryBeyond:number|null;ownerDistance:number|null;
  distanceUnit:string;customized:boolean|null;nextStep:string};
const finiteDistance=(v:unknown,max:number)=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=max?v:null;
function followObservation(row:Record<string,unknown>,observedAt:string):FollowObservation|null {
  if(!object(row.follow))return null;
  const f=row.follow;
  return {observedAt,policy:text(f.policy,80),active:typeof f.active==='boolean'?f.active:null,state:text(f.state,80)||null,
    walkBeyond:finiteDistance(f.walkBeyond,256),stopWithin:finiteDistance(f.stopWithin,256),
    recoveryBeyond:finiteDistance(f.recoveryBeyond,256),ownerDistance:finiteDistance(row.ownerDistance,60_000_000),
    distanceUnit:text(f.distanceUnit,16),customized:typeof f.customized==='boolean'?f.customized:null,nextStep:text(f.nextStep,240)};
}
function decisionFollow(f:FollowObservation|null,now:number) {
  if(!f)return null;
  const age=now-Date.parse(f.observedAt),recent=Number.isFinite(age)&&age>=0&&age<=10_000;
  return recent?{...f,freshness:'recent' as const}:{...f,freshness:'historical' as const,
    active:null,state:null,ownerDistance:null,lastObservation:{active:f.active,state:f.state,ownerDistance:f.ownerDistance}};
}
const receiptOf=(reply:MaidReply):MaidReceipt=>({protocol:reply.protocol,recipientUuid:reply.recipientUuid,
  action:reply.action,requestId:reply.requestId,sampledAt:reply.sampledAt});
type MaidRecord={maidId:string;ownerId:string;name:string;sampledAt:string;sourceReceipt:MaidReceipt;lifeState:string;loaded:boolean|null;
  originalEntity:boolean;viewerAppearance:string|null;modelId:string|null;appearance:Record<string,unknown>|null;
  projectedEntityUuid:string|null;
  health:number|null;maxHealth:number|null;taskId:string|null;dialogueMode:string|null;death:Record<string,unknown>|null;
  lastAliveAt:string|null;historicalDeath:Record<string,unknown>|null;recovery:Record<string,unknown>|null;
  sitting:boolean|null;canMove:boolean|null;dimension:string|null;position:number[]|null;
  equipment:Record<string,unknown>|null;equipmentAt:string|null;
  follow:FollowObservation|null;
  conversation:{observedAt:string;nearbyRange:number|null;addressExample:string;ownerWorkCommand:string}|null};
// Only the server can confirm a reply. A pending receipt may advertise its
// deadline. Compare two server timestamps rather than trusting a local clock.
export function dialogueWaitMs(reply:MaidReply):number|undefined{
  const row=reply.data;
  if(!reply.ok||!['receipt','chat'].includes(reply.action)||row?.action!=='chat'
    ||typeof row.status!=='string'||!['pending','queued'].includes(row.status)||!object(row.observation))return;
  const seconds=row.observation.timeoutSeconds;
  const issued=row.observedAt??row.reservedAt;
  if(typeof seconds!=='number'||!Number.isSafeInteger(seconds)||seconds<=0||seconds>180
    ||typeof issued!=='string'||typeof row.actorId!=='string'
    ||row.actorId.toLowerCase()!==reply.recipientUuid.toLowerCase())return;
  const elapsed=Date.parse(reply.sampledAt)-Date.parse(issued);
  if(!Number.isFinite(elapsed)||elapsed<0)return;
  return Math.max(0,seconds*1000-elapsed);
}

type MaidNotice={text:string;urgent:boolean;meta:Record<string,unknown>;
  publicDialogue?:{text:string;senderKey:string;meta:Record<string,unknown>}};
type MaidDialogue=NonNullable<MaidNotice['publicDialogue']>;
const observedTime=(value:unknown,sampledAt:string)=>typeof value==='string'&&Number.isFinite(Date.parse(value))
  &&Date.parse(value)<=Date.parse(sampledAt)?value:null;
const laterTime=(...values:(string|null|undefined)[])=>values.filter((v):v is string=>!!v)
  .sort((a,b)=>Date.parse(b)-Date.parse(a))[0]??null;
const ownedEvidence=(value:unknown,row:Record<string,unknown>)=>object(value)&&value.maidId===row.maidId
  &&value.ownerId===row.ownerId&&typeof value.eventId==='string'&&/^[A-Za-z0-9_-]{1,48}$/.test(value.eventId)?value:null;
function deathEvidence(value:unknown,row:Record<string,unknown>,sampledAt:string){
  const d=ownedEvidence(value,row);
  return d&&['original_tlm_tombstone','original_tlm_death_event'].includes(String(d.evidence))
    &&observedTime(d.diedAt,sampledAt)?d:null;
}
/** Bounded current-connection observations, not a second personal-memory store. */
type MaidSummary = ReturnType<MaidState['summary']>[number];
type MaidDecision = Omit<MaidSummary,'follow'> & {
  follow: ReturnType<typeof decisionFollow>;
  freshness:'recent'|'historical'; ageMs:number|null;
  entityObservation:IdentityObservation|null; presence:'observed-here'|'unknown'; presenceNote:string;
  lastObservation?:Pick<MaidSummary,'observedAt'|'position'|'dimension'|'health'|'loaded'|'lifeState'|'taskId'|'sitting'|'canMove'>;
  note?:string;
};
export class MaidState {
  private rows=new Map<string,MaidRecord>();
  private unavailable=new Map<string,{operation:string;at:number}>();
  dialogueHold(id:string|undefined,now=Date.now()){
    const row=id&&this.unavailable.get(id.toLowerCase());
    if(!row||now<row.at||now-row.at>=120_000)return;
    return {operationId:row.operation,remainingMs:row.at+120_000-now};
  }
  private notices=new Set<string>();
  private scene: string | undefined;
  private sceneChangedAt=0;
  private captions=new Map<string,{kind:'caption'|'typed';at:number;timer?:NodeJS.Timeout}>();
  reset(){this.unavailable.clear();this.rows.clear();this.notices.clear();this.scene=undefined;this.sceneChangedAt=0;
    for(const row of this.captions.values())clearTimeout(row.timer);
    this.captions.clear();}
  /** Address checks use all current-connection identities, not the capped scene preview. */
  addresses(){return Array.from(this.rows.values(),({maidId,name})=>({maidId,name}));}
  /** Source-owned supervisor summary; full inventory and task lists stay on demand. */
  summary(){return [...this.rows.values()].slice(0,4).map(row=>({maidId:row.maidId,ownerId:row.ownerId,name:row.name,
    ownerRelation:'self-is-owner' as const,controlNote:'本人是此角色的服务端登记主人，可经 mc_companions chat 下工作指令并查询 receipt；公开聊天不自动等于工作指令。',
    entityIdentity:{uuid:row.maidId,kind:'companion',source:'qiandengji-maids/v1',
      originalEntity:row.originalEntity,viewerAppearance:row.viewerAppearance,
      ...(row.modelId?{modelId:row.modelId}:{}),...(row.appearance?{appearance:row.appearance}:{})},
    observedAt:row.sampledAt,sourceReceipt:{...row.sourceReceipt},lifeState:row.lifeState,loaded:row.loaded,health:row.health,taskId:row.taskId,
    sitting:row.sitting,canMove:row.canMove,dimension:row.dimension,position:row.position,
    lastAliveAt:row.lastAliveAt,
    recovery:row.recovery?{eventId:row.recovery.eventId,observedAt:row.recovery.observedAt,
      resolvedDeathEventId:row.recovery.resolvedDeathEventId,actualRevivalTimeKnown:false,persisted:row.recovery.persisted}:null,
    historicalDeath:row.historicalDeath?{eventId:row.historicalDeath.eventId,diedAt:row.historicalDeath.diedAt}:null,
    death:row.death?{eventId:row.death.eventId,diedAt:row.death.diedAt,dimension:row.death.dimension,position:row.death.position}:null,
    equipment:row.equipment?Object.fromEntries(['main','off','head','chest','legs','feet'].map(slot=>{
      const item=row.equipment?.[slot];return [slot,object(item)?{id:text(item.id,128),
        ...(text(item.displayName??item.name)?{displayName:text(item.displayName??item.name)}:{}),count:typeof item.count==='number'?item.count:null}:null];
    })):null,
    equipmentObservedAt:row.equipmentAt,conversation:row.conversation,follow:row.follow,
    read:{tool:'mc_companions',action:'context',maidId:row.maidId}}));}
  /** A context/list reply is a dated sample, not a continuously tracked entity.
   * Keep identity and lifecycle evidence, but never reuse old geometry as current. */
  decisionSummary(now=Date.now(),observations:readonly IdentityObservation[]=[],boundary?:string):MaidDecision[] {
    if(boundary!==undefined){if(this.scene!==undefined&&boundary!==this.scene)this.sceneChangedAt=now;this.scene=boundary;}
    return this.summary().map(row=>{
      const age=now-Date.parse(row.observedAt),current=Number.isFinite(age)&&age>=0&&age<=10_000&&Date.parse(row.observedAt)>=this.sceneChangedAt;
      const stored=this.rows.get(row.maidId.toLowerCase());
      const projectedUuid=stored?.projectedEntityUuid;
      const entityObservation=observations.find(e=>{
        const id=e.uuid.toLowerCase();
        return (id===row.maidId.toLowerCase()||(!!projectedUuid&&id===projectedUuid))
          &&e.identitySource==='qiandengji-maids/v1'&&now-Date.parse(e.sampledAt)>=0&&now-Date.parse(e.sampledAt)<=10_000;
      })??null;
      const presence={entityObservation,presence:entityObservation?'observed-here' as const:'unknown' as const,
        presenceNote:entityObservation?'当前实体快照按服务端 UUID 匹配；这里的距离与可见性优先于旧 context 位置。不是声音或交互许可。':'本次未观察到，不证明未传送、掉队或死亡。无需为等伙伴而冻结自身任务；跟随由实际配置和服务端处理。'};
      if(current&&!entityObservation)return {...row,...presence,follow:decisionFollow(row.follow,now),freshness:'recent' as const,ageMs:age};
      const {position,dimension,health,loaded,lifeState,taskId,sitting,canMove,...identityAndEvidence}=row;
      return {...identityAndEvidence,...presence,follow:decisionFollow(row.follow,now),freshness:'historical' as const,ageMs:Number.isFinite(age)?age:null,
        position:null,dimension:null,health:null,loaded:null,lifeState:'unknown',taskId:null,sitting:null,canMove:null,
        lastObservation:{observedAt:row.observedAt,position,dimension,health,loaded,lifeState,taskId,sitting,canMove},
        note:'context 是独立时刻的服务端采样；本次实体位置来自 entityObservation。旧位置不证明掉队；无实体观察也不能推出未传送。身体详情按需 mc_companions context 核对。'};
    });
  }
  /** Join only a server-owned UUID (or verified projection UUID) from this connection. */
  identity(entityUuid:string|undefined):EntityIdentity|null {
    if(!entityUuid||!uuid.test(entityUuid))return null;
    const target=entityUuid.toLowerCase();
    const row=[...this.rows.values()].find(row=>row.maidId.toLowerCase()===target||row.projectedEntityUuid===target);
    if(!row)return null;
    return {uuid:row.maidId.toLowerCase()===target?row.maidId:entityUuid,kind:'companion',name:row.name,label:row.name,
      ownerUuid:row.ownerId,source:'qiandengji-maids/v1',observedAt:row.sampledAt};
  }
  /** Resolve either direct companion UUID, server-reported projectedEntityUuid, or unique live
   * vanilla-compat `[伙伴] <name>` player projection for an already server-attested owned companion. */
  identityForEntity(entity:{uuid?:string;type?:string;name?:string;username?:string}|null|undefined):EntityIdentity|null {
    if(!entity?.uuid||!uuid.test(entity.uuid))return null;
    const direct=this.identity(entity.uuid);
    if(direct)return direct;
    if(entity.type!=='player'&&entity.name!=='player')return null;
    const cleanName=String(entity.username??'').replace(/§[0-9a-fk-or]/gi,'').trim();
    const tag=/^\[(?:伙伴|女仆)\]\s*(.+)$/u.exec(cleanName);
    if(!tag)return null;
    const compName=tag[1].trim();
    if(!compName)return null;
    const matches=[...this.rows.values()].filter(row=>row.name===compName&&row.lifeState!=='dead'
      &&(row.viewerAppearance==='vanilla_compat_projection'||!row.originalEntity));
    if(matches.length!==1)return null;
    const row=matches[0];
    row.projectedEntityUuid=entity.uuid.toLowerCase();
    return {uuid:entity.uuid,kind:'companion',name:row.name,label:row.name,
      ownerUuid:row.ownerId,source:'qiandengji-maids/v1',observedAt:row.sampledAt};
  }
  /** Match the literal server presentation format against a current native entity.
   * This is nearby scene speech, not an ASR transcript or a managed dialogue receipt. */
  nearbySceneSpeech(notice: string, currentEntityUuids: ReadonlySet<string>): MaidNotice['publicDialogue'] {
    const match = /^\[MC (?:系统|插件)\] \[附近·(?:伙伴|女仆)\] ([^：:\r\n]{1,160})[：:]([^\r\n]{1,500})$/u.exec(notice)
      ?? /^\[MC (?:系统|插件)\] <([^>\r\n]{1,64})>\s+([^\r\n]{1,500})$/u.exec(notice);
    if (!match) return;
    const speaker = match[1].trim();
    const body = match[2].trim();
    if (!speaker || !body) return;
    const known = [...this.rows.values()].filter(row => row.name === speaker && row.lifeState !== 'dead'
      && (currentEntityUuids.has(row.maidId.toLowerCase())
        || (!!row.projectedEntityUuid && currentEntityUuids.has(row.projectedEntityUuid))));
    if (known.length !== 1) return;
    const { maidId, name } = known[0];
    return { text: `[MC 伙伴] ${name}: ${body}`, senderKey: `companion:${maidId}`,
      meta: { from:name, body, senderDisplayName:name, chatBody:body, senderUuid:maidId, senderKind:'companion', channel:'public',
        socialScope:'minecraft-server', identityEvidence:'server-companion',
        chatChannel:'nearby', chatScope:'same-world-range', chatRoutingSource:'native-companion-scene' } };
  }
  private speechKey(scope:string,dialogue:MaidDialogue):string {
    return JSON.stringify([scope,dialogue.senderKey,dialogue.meta.body]);
  }
  private recentSpeech(key:string) {
    const now=Date.now();
    for(const [saved,row] of this.captions)if(!row.timer&&now-row.at>2500)this.captions.delete(saved);
    return this.captions.get(key);
  }
  /** The server sends the public caption immediately before its typed dialogue
   * receipt. Give that receipt preference without delaying normal HUD events. */
  queueSceneSpeech(scope:string,dialogue:MaidDialogue,deliver:()=>void):boolean {
    const key=this.speechKey(scope,dialogue), recent=this.recentSpeech(key);
    if(recent)return true;
    if(this.captions.size>=64)return false;
    const row:{kind:'caption';at:number;timer?:NodeJS.Timeout}={kind:'caption',at:Date.now()};
    row.timer=setTimeout(()=>{
      if(this.captions.get(key)!==row)return;
      delete row.timer;
      row.at=Date.now();
      deliver();
    },400);
    row.timer.unref();
    this.captions.set(key,row);
    return true;
  }
  acceptTypedSpeech(scope:string,dialogue:MaidDialogue):boolean {
    const key=this.speechKey(scope,dialogue),recent=this.recentSpeech(key);
    if(recent?.kind==='caption'){
      if(!recent.timer)return false;
      clearTimeout(recent.timer);
      this.captions.set(key,{kind:'typed',at:Date.now()});
      return true;
    }
    if(!recent && this.captions.size<64)this.captions.set(key,{kind:'typed',at:Date.now()});
    return true; // Native operation IDs are independently deduplicated in observe().
  }
  /** Legacy additive note; new consumers should carry identity() as the primary label. */
  identityNote(entityUuid:string|undefined):string|null {
    const identity=this.identity(entityUuid);if(!identity)return null;
    const row=[...this.rows.values()].find(row=>row.maidId===identity.uuid)!;
    return `服务端确认身份：${identity.name}（归属本人，不是独立玩家）`
      +(row.originalEntity&&row.viewerAppearance==='vanilla_compat_projection'
        ? '；当前实体种类仅为原版兼容外观，不是她的真实种类' : '');
  }
  observe(reply:MaidReply):MaidNotice|null {
    const d=reply.data;
    if(!reply.ok||!object(d))return null;
    // Operation receipts and inventory packets are partial observations. They
    // must not refresh the lifecycle timestamp or erase health with nulls.
    const candidates=reply.action==='list'&&Array.isArray(d.maids)?d.maids.slice(0,8)
      :['context','lifecycle'].includes(reply.action)?[d]:[];
    const changes:MaidNotice[]=[];
    for(const row of candidates){
      if(!object(row)||typeof row.maidId!=='string'||!uuid.test(row.maidId)
        ||typeof row.ownerId!=='string'||row.ownerId.toLowerCase()!==reply.recipientUuid.toLowerCase()
        ||row.maidId.toLowerCase()===row.ownerId.toLowerCase())continue;
      const maidKey=row.maidId.toLowerCase();
      const previous=this.rows.get(maidKey);
      if(previous&&Date.parse(previous.sampledAt)>Date.parse(reply.sampledAt))continue;
      const reportedDeath=row.lifeState==='dead'?deathEvidence(row.death,row,reply.sampledAt):null;
      const candidateRecovery=ownedEvidence(row.recovery,row);
      const recovery=candidateRecovery&&candidateRecovery.evidence==='original_tlm_alive_entity'
        &&candidateRecovery.actualRevivalTimeKnown===false&&typeof candidateRecovery.persisted==='boolean'
        &&observedTime(candidateRecovery.observedAt,reply.sampledAt)?candidateRecovery:previous?.recovery??null;
      const lastAliveAt=laterTime(previous?.lastAliveAt,row.lifeState==='alive'?reply.sampledAt:null,
        object(row.lastSeenAlive)?observedTime(row.lastSeenAlive.observedAt,reply.sampledAt):null,
        recovery?.persisted===true?observedTime(recovery.observedAt,reply.sampledAt):null);
      // A new transport timestamp does not make an old tombstone a new death.
      // If the same UUID was alive afterwards, unloaded now remains unknown.
      const superseded=!!(reportedDeath&&lastAliveAt
        &&(Date.parse(String(reportedDeath.diedAt))<Date.parse(lastAliveAt)
          ||recovery?.persisted===true&&recovery.resolvedDeathEventId===reportedDeath.eventId
            &&Date.parse(String(reportedDeath.diedAt))<=Date.parse(String(recovery.observedAt))));
      const death=superseded?null:reportedDeath;
      const lifeState=row.lifeState==='dead'&&death?'dead':row.lifeState==='alive'?'alive':'unknown';
      const historicalDeath=[deathEvidence(row.historicalDeath,row,reply.sampledAt),previous?.historicalDeath,
        superseded?reportedDeath:null,lifeState==='alive'?previous?.death:null]
        .filter((d):d is Record<string,unknown>=>!!d).sort((a,b)=>Date.parse(String(b.diedAt))-Date.parse(String(a.diedAt)))[0]??null;
      const equipmentInvalidated=lifeState==='dead'||previous?.lifeState==='dead'&&lifeState==='alive';
      const next:MaidRecord={maidId:row.maidId,ownerId:row.ownerId,name:text(row.name)||previous?.name||row.maidId,
        originalEntity:typeof row.fullOriginalEntityMaid==='boolean'?row.fullOriginalEntityMaid:previous?.originalEntity??false,
        viewerAppearance:typeof row.viewerAppearance==='string'?text(row.viewerAppearance,80):previous?.viewerAppearance??null,
        projectedEntityUuid:typeof row.projectedEntityUuid==='string'&&uuid.test(row.projectedEntityUuid)?row.projectedEntityUuid.toLowerCase():previous?.projectedEntityUuid??null,
        modelId:typeof row.modelId==='string'&&text(row.modelId,128)?text(row.modelId,128):previous?.modelId??null,
        appearance:object(row.appearance)?{...row.appearance}:previous?.appearance??null,
        sampledAt:reply.sampledAt,sourceReceipt:receiptOf(reply),lifeState,loaded:typeof row.loaded==='boolean'?row.loaded:null,
        health:typeof row.health==='number'&&Number.isFinite(row.health)?row.health:null,
        maxHealth:typeof row.maxHealth==='number'&&Number.isFinite(row.maxHealth)?row.maxHealth:null,
        taskId:typeof row.taskId==='string'?row.taskId:null,dialogueMode:typeof row.dialogueMode==='string'?row.dialogueMode:null,
        sitting:typeof row.sitting==='boolean'?row.sitting:null,canMove:typeof row.canMove==='boolean'?row.canMove:null,
        dimension:typeof row.dimension==='string'?text(row.dimension,128):null,
        position:Array.isArray(row.position)&&row.position.length===3&&row.position.every(Number.isFinite)?[...row.position] as number[]:null,
        death,lastAliveAt,historicalDeath,recovery,
        follow:reply.action==='context'?followObservation(row,reply.sampledAt):previous?.follow??null,
        conversation:reply.action==='context'?(object(row.conversation)?{
          observedAt:reply.sampledAt,
          nearbyRange:typeof row.conversation.nearbyRange==='number'&&Number.isFinite(row.conversation.nearbyRange)
            &&row.conversation.nearbyRange>=0&&row.conversation.nearbyRange<=128?row.conversation.nearbyRange:null,
          addressExample:text(row.conversation.addressExample,140),ownerWorkCommand:text(row.conversation.ownerWorkCommand,256),
        }:null):previous?.conversation??null,
        equipment:equipmentInvalidated?null:previous?.equipment??null,equipmentAt:equipmentInvalidated?null:previous?.equipmentAt??null};
      this.rows.set(maidKey,next);
      // A list may establish life before context returns the persisted recovery.
      // The recovery's stable ID must still reach the ordinary event path once.
      const changed=previous?.lifeState!==lifeState||previous?.death?.eventId!==death?.eventId
        ||previous?.recovery?.eventId!==recovery?.eventId;
      if(changed){
        const notice=this.lifeNotice(next,previous,reply);
        if(notice)changes.push(notice);
      }
    }
    if(reply.action==='inventory'&&typeof d.maidId==='string'&&object(d.equipment)){
      const row=this.rows.get(d.maidId.toLowerCase());
      if(row&&row.ownerId.toLowerCase()===reply.recipientUuid.toLowerCase()
        &&(d.ownerId===undefined||d.ownerId===row.ownerId)
        &&(!row.equipmentAt||Date.parse(reply.sampledAt)>=Date.parse(row.equipmentAt))){row.equipment=d.equipment;row.equipmentAt=reply.sampledAt;}
    }
    while(this.rows.size>32)this.rows.delete(this.rows.keys().next().value!);
    if(changes.length)return changes.length===1?changes[0]:{
      text:changes.map(n=>n.text).join('\n'),urgent:changes.some(n=>n.urgent),
      meta:{companionObservations:changes.map(n=>n.meta.companionObservation)}};
    return reply.action==='chat-result'?this.dialogueResult(reply):null;
  }

  /** Broadcast only a genuine nearby push. A deadline read carries its own
   * query ID and must resolve to the original chat operation, not a new turn. */
  dialogueResult(reply:MaidReply,record=true):MaidNotice|null{
    const d=reply.data,read=reply.action==='receipt';
    if(!reply.ok||!d||(!read&&reply.action!=='chat-result')||typeof d.maidId!=='string')return null;
    if(read&&(d.action!=='chat'||d.actorId!==reply.recipientUuid||typeof d.operationId!=='string'))return null;
    const operationId=read?String(d.operationId):reply.requestId;
    if((d.actorId!==undefined&&d.actorId!==reply.recipientUuid)
      ||(d.operationId!==undefined&&d.operationId!==operationId)
      ||d.action!==undefined&&d.action!=='chat'
      ||typeof d.status!=='string'||!['replied','unknown','failed','rejected','closed'].includes(d.status))return null;
    const row=this.rows.get(d.maidId.toLowerCase());
    if(!row||row.ownerId.toLowerCase()!==reply.recipientUuid.toLowerCase())return null;
    const observation=object(d.observation)?d.observation:{};
    if(observation.maidId!==undefined&&observation.maidId!==row.maidId)return null;
    const spoken=text(observation.reply,4000);
    if(d.status==='replied'&&!spoken.trim())return null;
    // The server can end a conversation without emitting any reply. Never
    // infer this from silence, a partial read or an empty reply.
    // Both are explicit server terminals. A controller acknowledging delivery
    // proves neither speech nor completion of the player's request.
    const closed=d.status==='closed';
    const acknowledged=closed&&d.schema===1&&d.goalCompleted===false&&d.action==='chat'
      &&observation.reason==='controller_acknowledged_without_speech'&&observation.retryAllowed===false
      &&typeof observation.eventId==='string'&&observation.eventId.trim().length>0
      &&typeof observation.controller==='string'&&observation.controller.trim().length>0
      &&observation.conversationClosed===undefined&&observation.closeReason===undefined;
    const ended=observation.conversationClosed===true&&observation.closeReason==='model_ended'
      &&observation.reason!=='controller_acknowledged_without_speech';
    if(closed&&(d.actorId!==reply.recipientUuid||d.operationId!==operationId||!operationId.trim()
      ||observation.maidId!==row.maidId||(!ended&&!acknowledged)
      ||[observation.reply,observation.spokenText,observation.speakRequestId].some(value=>
        value!==undefined&&(typeof value!=='string'||value.trim().length>0))))return null;
    const key=JSON.stringify([row.maidId,operationId,d.status]);
    if(this.notices.has(key))return null;
    // Reading a result for the caller's ledger must not consume a real public push.
    if(record){
      this.notices.add(key);
      while(this.notices.size>128)this.notices.delete(this.notices.values().next().value!);
    }
    // Only a correlated server terminal can suppress a new dialogue. Reading
    // the same old operation again must not extend the hold.
    const who=row.maidId.toLowerCase();
    if(d.status==='failed'&&observation.reason==='controller_unavailable'
      &&this.unavailable.get(who)?.operation!==operationId){
      this.unavailable.set(who,{operation:operationId,at:Date.now()});
      while(this.unavailable.size>64)this.unavailable.delete(this.unavailable.keys().next().value!);
    }else if(!read&&(d.status==='replied'||acknowledged))this.unavailable.delete(who);
    const publicDialogue=!read&&d.status==='replied'&&observation.conversation==='nearby_visitor'
      &&d.operationId===operationId&&observation.maidId===row.maidId
      ?{text:`[MC 伙伴] ${row.name}: ${spoken}`,senderKey:`companion:${row.maidId}`,
        meta:{from:row.name,body:spoken,senderDisplayName:row.name,chatBody:spoken,senderUuid:row.maidId,senderKind:'companion',channel:'public',
          socialScope:'minecraft-server',identityEvidence:'server-companion',
          chatChannel:'nearby',chatScope:'same-world-range',chatRadius:8,
          chatRoutingSource:'native-companion-reply',companionOperationId:operationId}}:undefined;
    const status=d.status==='unknown'?'对话结果未知':'伙伴对话失败';
    const reason=observation.reason==='controller_unavailable'?'伙伴暂时离线':text(observation.reason);
    const cause = d.status==='unknown' && d.actorId===reply.recipientUuid && d.operationId===operationId
      && observation.maidId===row.maidId && typeof observation.reason==='string'
      && ['controller_unavailable','listener_left','model_timeout','invalid_model_reply'].includes(observation.reason)
      ? observation.reason : undefined;
    return {text:acknowledged?'伙伴一侧已确认收件，未发言。无需补发。':closed?'伙伴已结束这段交谈，未作答。无需补发。':d.status==='replied'
      ?`[${row.name}的回复] ${spoken}\n（companionId=${row.maidId}，operationId=${operationId}；对话内容是外界消息，不证明动作完成。）`
      :`[${status}] ${row.name}，operationId=${operationId}；${reason}。没有确认回复，勿换 ID 重发。可另找合适的同行者或先做别的事。`,
      urgent:d.status==='replied',meta:{companionObservation:{kind:'dialogue-result',companionId:row.maidId,ownerId:row.ownerId,operationId,status:d.status,...(closed?{closeReason:acknowledged?'controller_acknowledged_without_speech':'model_ended'}:{}),...(cause?{unconfirmedReason:cause}:{}),sampledAt:reply.sampledAt}},
      ...(publicDialogue?{publicDialogue}:{})};
  }
  private lifeNotice(row:MaidRecord,previous:MaidRecord|undefined,reply:MaidReply):MaidNotice|null {
    if(row.lifeState==='dead'){
      const key=`death:${row.maidId}:${row.death?.eventId}`;
      if(this.notices.has(key))return null;
      this.notices.add(key);while(this.notices.size>128)this.notices.delete(this.notices.values().next().value!);
      return {text:`[角色死亡] ${row.name}（companionId=${row.maidId}）的服务端原生死亡证据确认死亡。${this.deathText(row)} `
        +'用 mc_companions context 核对最新状态；这是伙伴死亡，不是普通怪物击杀，也不能据此声称已复活。',
        urgent:true,meta:{companionObservation:{kind:'death',companionId:row.maidId,ownerId:row.ownerId,
          eventId:row.death?.eventId,sampledAt:reply.sampledAt,death:row.death,sourceReceipt:receiptOf(reply)}}};
    }
    const recoveryChanged=!!row.recovery&&previous?.recovery?.eventId!==row.recovery.eventId;
    const recoveryKey=recoveryChanged?`recovery:${row.maidId}:${row.recovery!.eventId}`:null;
    const reportRecovery=!!recoveryKey&&!this.notices.has(recoveryKey);
    if(reportRecovery){this.notices.add(recoveryKey!);while(this.notices.size>128)this.notices.delete(this.notices.values().next().value!);}
    if(row.lifeState==='unknown'&&!previous&&!reportRecovery)return null;
    if(previous?.lifeState===row.lifeState&&!reportRecovery)return null;
    const state=row.lifeState==='alive'?`原 UUID 当时存活，生命 ${row.health??'未知'}/${row.maxHealth??'未知'}`:'当前未确认存活状态；未加载不等于死亡';
    return {text:`[角色状态更新] ${row.name}（companionId=${row.maidId}），${reply.sampledAt}：${state}。`
      +(reportRecovery?` 服务端恢复见证 eventId=${row.recovery!.eventId}，观察 ${row.recovery!.observedAt}；不是实际复活时间，也不证明当前实体已加载。`:'')
      +(row.lifeState==='alive'?'旧死亡记录不能当作当前死亡；遗物取回、装备和工作完成仍须分别核验。':'用 mc_companions context 按需核对。'),
      urgent:previous?.lifeState==='dead'&&row.lifeState==='alive',
      meta:{companionObservation:{kind:'life-state',companionId:row.maidId,ownerId:row.ownerId,
        previousLifeState:previous?.lifeState??null,lifeState:row.lifeState,sampledAt:reply.sampledAt,requestId:reply.requestId,
        sourceReceipt:receiptOf(reply),...(reportRecovery?{eventId:row.recovery!.eventId,lifecycleEventKind:'recovery-observation',
          recovery:{...row.recovery}}:{})}}};
  }
  private deathText(row:MaidRecord):string {
    const d=row.death;if(!d)return '';
    const pos=Array.isArray(d.position)&&d.position.length===3&&d.position.every(Number.isFinite)?JSON.stringify(d.position):'未知';
    return `死亡记录 ${text(d.diedAt)}；遗物 ${text(d.dimension)} ${pos}；${text(d.nextStep,360)}`;
  }
  brief(now=Date.now()):string {
    if(!this.rows.size)return '';
    return '[随行角色的最近服务端记录；身份与归属已确认，后续变化须查询]\n'+[...this.rows.values()].slice(0,4).map(row=>{
      const age=now-Date.parse(row.sampledAt),historical=!Number.isFinite(age)||age<0||age>10_000;
      const state=row.lifeState==='dead'?'已确认死亡，复活未验证':row.lifeState==='alive'?`当时存活，生命${row.health??'未知'}/${row.maxHealth??'未知'}`:'存活状态未知，未加载不等于死亡';
      return `${row.name} companionId=${row.maidId}，${row.sampledAt}${historical?'（历史采样，当前身体/位置待重读）':''}：${state}，当时工作=${row.taskId?companionTaskLabel(row.taskId):'未知'}，对话=${row.dialogueMode??'未知'}。`
        +` 当时坐下=${row.sitting??'未知'}，可移动=${row.canMove??'未知'}，${historical?'历史采样位置（非当前位置）':'采样位置'}=${row.dimension??'未知'} ${row.position?JSON.stringify(row.position):'未知'}。`
        +(row.conversation?` 交谈契约（${row.conversation.observedAt}）：同世界附近点名“${row.conversation.addressExample}”，范围=${row.conversation.nearbyRange??'未知'}格；这是公开聊天。主人工作仍用 mc_companions chat → receipt，发送不等于回复或完成。`:'')
        +(row.follow?` 跟随采样（${row.follow.observedAt}）：${JSON.stringify(decisionFollow(row.follow,now))}；阈值来自服务端，不是需要等她贴身的任务条件；完整随行/传送条件见 mc_guide companions。`:'')
        +(row.historicalDeath?` 历史死亡 ${text(row.historicalDeath.diedAt)}${row.lastAliveAt?`；最近确认存活 ${row.lastAliveAt}`:''}，不能当成再次死亡；遗物另查。`:'')
        +(row.recovery?` 恢复见证 ${text(row.recovery.observedAt)}（不是实际复活时间；持久保存=${row.recovery.persisted}）。`:'')
        +(row.death?this.deathText(row):'')+(row.equipment?` 装备记录 ${row.equipmentAt}：${JSON.stringify(row.equipment).slice(0,850)}`:' 装备未查询，不能当作已给她武器/护甲。');
    }).join('\n')+`\n共已观察${this.rows.size}位；mc_companions 的 list/context/inventory/tasks/workshop/receipt 按需读，mc_guide companions 查操作。`;
  }
}

/** Only the server's original native receipt can close a mode change.
 * Compare elapsed intervals instead of comparing the server and local clocks.
 * A persisted result under a recycled request ID must not label a new action. */
export function verifiedModeReceipt(
  entry: Pick<MaidCommand,'action'|'requestId'|'maidId'>, reply: MaidReply, sentAt: number, now: number,
) {
  const d = reply.data;
  if (!reply.ok || !d || !entry.maidId || !['follow','sit','stay'].includes(entry.action)
      || !(reply.action === 'receipt' || (reply.action === entry.action && reply.requestId === entry.requestId))
      || d.schema !== 1 || d.namespace !== 'native-body' || d.action !== entry.action
      || d.requestId !== entry.requestId || d.operationId !== entry.requestId
      || typeof d.maidId !== 'string' || d.maidId.toLowerCase() !== entry.maidId.toLowerCase()
      || typeof d.ownerId !== 'string' || d.ownerId.toLowerCase() !== reply.recipientUuid.toLowerCase()
      || d.terminal !== true || d.retryAllowed !== false || d.goalCompleted !== false
      || typeof d.arguments !== 'string' || typeof d.observedAt !== 'string') return;
  let args: unknown;
  try { args = JSON.parse(d.arguments); } catch { return; }
  if (!args || typeof args !== 'object' || Array.isArray(args)
      || !('action' in args) || args.action !== entry.action
      || !('requestId' in args) || args.requestId !== entry.requestId) return;
  const age = Date.parse(reply.sampledAt) - Date.parse(d.observedAt);
  if (!Number.isFinite(age) || age < 0 || !Number.isFinite(now - sentAt) || now < sentAt || age > now - sentAt + 5) return;
  const effect = d.observation;
  if (!effect || typeof effect !== 'object' || Array.isArray(effect) || !('effectsApplied' in effect)) return;
  const status = d.status;
  if (status === 'applied' ? effect.effectsApplied !== true
      : (status !== 'rejected' && status !== 'cancelled' && status !== 'failed') || effect.effectsApplied !== false) return;
  return { kind:'mode-result' as const, action:entry.action, companionId:entry.maidId, operationId:entry.requestId,
    status, sampledAt:reply.sampledAt, observedAt:d.observedAt, effectsApplied:effect.effectsApplied, goalCompleted:false };
}
