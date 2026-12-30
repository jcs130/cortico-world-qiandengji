import { createHash } from 'node:crypto';
import * as client from 'agent-mc-world/client';

// A legacy SDK may lack the shared policy. A modern SDK declining a
// projection is authoritative and must not fall through to legacy logic.
type TravelSample={key:string;progress:number}|undefined;
type PollBridge={travelPoll:typeof travelPoll; movingSummaryPoll:typeof movingSummaryPoll;
  repeatReadKey?:typeof repeatReadKey};
const sharedPoll=(client as {createTurnPoll?:(digest:(text:string)=>string)=>PollBridge})
  .createTurnPoll?.(s=>createHash('sha256').update(s).digest('hex'));

type Dict = Record<string, unknown>;
function object(value: unknown): Dict | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Dict : undefined;
}

// The host compares *two* matching reads within one wake. A single observation,
// elapsed time, or an old receipt cannot establish that the body is advancing.
export function travelPoll(run: string, name: string, args: Dict, reply: {
  failed?: boolean; data?: unknown; meta?: unknown;
}, readQueue: () => unknown, now = Date.now()): TravelSample {
  if(sharedPoll)return sharedPoll.travelPoll(run,name,args,reply,readQueue,now);
  if (reply.failed || args.detail === 'full' || args.cursor != null) return;
  const data = object(reply.data);
  let fingerprint: unknown;
  if (name === 'mc_queue') {
    if (args.taskId != null || data?.protocol !== 'agent-mc/task-queue-read/v1') return;
    fingerprint = data.last;
  } else if (name === 'mc_observe') {
    if (data?.changed !== false || data.next_safe_read || data.status === 'invalid_arguments') return;
    fingerprint = [args, data.query_anchor];
  } else if (name === 'mc_memory' && (args.action === 'get' || args.action === 'search')) {
    const memory = object(object(reply.meta)?.gameMemory);
    if (!memory?.scopeKey || memory.nextOffset != null) return;
    const entries = args.action === 'get' ? [memory.entry] : memory.entries;
    if (!Array.isArray(entries) || entries.some(e => typeof e?.id !== 'string' || !Number.isInteger(e.revision))) return;
    fingerprint = [args, memory.scopeKey, memory.total, entries.map(e => [e.id, e.revision])];
  } else return;

  const queue = object(name === 'mc_queue' ? data?.current : readQueue());
  const active = object(queue?.running);
  const travel = object(active?.travel), pos = object(active?.pos);
  const target = travel?.destination;
  if (!queue || queue.hold || typeof queue.observedAt !== 'number' || !Number.isFinite(queue.observedAt)
      || now - queue.observedAt > 5000 || now < queue.observedAt - 1000
      || !active || !Number.isSafeInteger(active.id) || !Number.isSafeInteger(active.stepIndex)
      || !Array.isArray(queue.waiting)) return;
  // Compare verified units only within one unchanged task, step and target count.
  // The host requires a strict increase over a prior sample before yielding.
  const count = object(active.count);
  if (name === 'mc_queue' && (active.skill === 'tunnel' || active.skill === 'collect')
      && typeof count?.done === 'number' && Number.isSafeInteger(count.done)
      && typeof count.total === 'number' && Number.isSafeInteger(count.total)
      && count.done >= 0 && count.done < count.total) {
    const key = createHash('sha256').update(JSON.stringify([run, 'count', active.id,
      active.stepIndex, active.skill, count.total, queue.waiting, fingerprint])).digest('hex');
    return { key, progress: count.done };
  }
  if (!travel?.dimension || !Array.isArray(target) || ![2,3].includes(target.length)
      || !target.every(Number.isFinite) || !pos || typeof pos.x !== 'number' || typeof pos.z !== 'number') return;
  const distance = Math.hypot(pos.x - target[0], pos.z - target[target.length - 1]);
  // Near arrival the next read may matter for final placement or recovery.
  if (!Number.isFinite(distance) || distance < 8) return;
  const key = createHash('sha256').update(JSON.stringify([run, active.id, active.stepIndex,
    travel.dimension, target, queue.waiting, fingerprint])).digest('hex');
  return { key, progress: -Math.floor(distance / 2) };
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  const record=object(value);
  return record ? Object.fromEntries(Object.keys(record).sort().map(k=>[k,canonical(record[k])])) : value;
}

// This key identifies a read scope, never equivalence of its contents. The
// original observations and every changed field remain available to the host.
export function repeatReadKey(run:string,name:string,args:Dict,reply:{failed?:boolean;data?:unknown},
  scope?:{scope:string;realm?:string;world?:string}):string|undefined {
  // A declined projection must stay declined. Only older SDKs need the local fallback.
  if (sharedPoll?.repeatReadKey) return sharedPoll.repeatReadKey(run,name,args,reply,scope);
  if (!run || name!=='mc_observe' || reply.failed || !scope?.world?.trim() || !scope.scope
    || (args.detail ?? 'summary')!=='summary' || args.cursor!=null) return;
  const data=object(reply.data), anchor=data?.query_anchor;
  if (!data || (data.detail ?? 'summary')!=='summary' || data.next_safe_read!=null || data.next_cursor!=null
    || !['complete','partial','unchanged','throttled','reused','ok'].includes(String(data.status))
    || !Array.isArray(anchor) || anchor.length!==3 || !anchor.every(Number.isSafeInteger)) return;
  return createHash('sha256').update(JSON.stringify([run,scope.scope,scope.realm,scope.world,
    canonical({...args,detail:'summary'}),anchor])).digest('hex');
}

// Only queued native view jobs produce a later minecraft.analysis terminal
// event. Cached frames, completed analyses and free-form messages do not.
export function pendingEventKey(run:string,name:string,reply:{failed?:boolean;meta?:unknown}) {
  if (!run || name!=='mc_review_view' || reply.failed) return;
  const a=object(object(reply.meta)?.analysis);
  if (!a || a.kind!=='view' || (a.status!=='accepted' && a.status!=='running') || a.endedAt!=null
    || typeof a.acceptedAt!=='string' || !Number.isFinite(Date.parse(a.acceptedAt))
    || typeof a.jobId!=='string' || !a.jobId.trim()) return;
  return createHash('sha256').update(JSON.stringify([run,a.jobId])).digest('hex');
}

// Moving summary windows usually change every block. Preserve their complete
// replies, but let the host compare distance across reads of one safe route.
export function movingSummaryPoll(run:string, args:Dict, reply:{failed?:boolean;data?:unknown},
  facts:unknown, now=Date.now()):TravelSample {
  if(sharedPoll)return sharedPoll.movingSummaryPoll(run,args,reply,facts,now);
  if (!run || reply.failed || Object.keys(args).some(k=>!['mode','detail'].includes(k) || args[k]!=='summary')) return;
  const d=object(reply.data), read=object(d?.readout), anchor=d?.query_anchor;
  if (!d || d.mode!=='summary' || d.detail!=='summary' || !['complete','partial','unchanged'].includes(String(d.status))
      || d.next_safe_read || d.next_cursor || read?.scanComplete!==true || read.remainingCount!==0
      || !Array.isArray(anchor) || anchor.length!==3 || !anchor.every(Number.isSafeInteger)) return;
  const f=object(facts), world=object(f?.world), q=object(f?.liveQueue), a=object(q?.running);
  const decision=object(f?.decision), state=object(decision?.state), danger=object(state?.danger);
  const stability=object(f?.decisionStability), route=object(stability?.route), travel=object(a?.travel), pos=object(a?.pos);
  const fresh=(t:unknown)=>typeof t==='number' && t<=now+1000 && t>=now-2500;
  if (!world?.key || world.key!==read.worldKey || !fresh(q?.observedAt) || !fresh(decision?.sampledAtMs)
      || !fresh(stability?.sampledAtMs) || !route || !q || !a || !travel || !pos || !state || !danger
      || q.hold || !Array.isArray(q.waiting) || !Number.isSafeInteger(a.id) || !Number.isSafeInteger(a.stepIndex)
      || !Number.isSafeInteger(route.generation) || !Number.isSafeInteger(route.positionEpoch)
      || !Array.isArray(route.risks) || route.risks.length || route.fighting!==false || route.environment!==null
      || route.windowOpen!==false || route.cursorOccupied!==false || route.hold || route.journeyReason==='cue'
      || object(state.connection)?.ready!==true || object(state.constraints)?.body!==null || danger.hostileCount!==0
      || typeof state.health!=='number' || !(state.health>10) || typeof state.food!=='number' || !(state.food>6)
      || typeof route.speedBlocksPerSec!=='number' || !(route.speedBlocksPerSec>0)) return;
  // Core exposes swim.travel only on a verified breathable, horizontal leg.
  const foot=object(d.footing);
  if (a.skill==='goto') {
    if (danger.water!==false || foot?.kind!=='support' || foot.grounded!==true || object(route.task)?.id!==a.id) return;
  } else if (a.skill!=='swim' || route.surfaceWater!==true) return;
  const target=travel.destination;
  if (travel.dimension!==world.key || !Array.isArray(target) || ![2,3].includes(target.length) || !target.every(Number.isFinite)
      || ![pos.x,pos.y,pos.z].every((v,i)=>typeof v==='number' && Math.abs(v-anchor[i])<=2)) return;
  const distance=Math.hypot(Number(pos.x)-target[0],Number(pos.z)-target[target.length-1]);
  if (distance<8 || !Number.isFinite(distance)) return;
  const key=createHash('sha256').update(JSON.stringify([run,'moving-summary',world.key,route.generation,
    route.positionEpoch,a.id,a.stepIndex,a.skill,travel.dimension,target,q.waiting])).digest('hex');
  return {key,progress:-Math.floor(distance/2)};
}


// This governs the next model request only. The SDK still serves every read,
// including any other calls already issued in the same batch.
class LegacyObservationDisclosure {
  private key = '';
  private samples: { at: number; same: boolean }[] = [];
  private until = 0;
  epoch = 0;

  available(now=Date.now()) { return now >= this.until; }

  reset() {
    this.epoch++;
    this.key = '';
    this.until = 0;
    this.samples = [];
  }

  record(epoch:number, scope:string|undefined, args:Dict, result:unknown, now=Date.now()) {
    if (epoch !== this.epoch || !scope) return false;
    const data=object(result), anchor=data?.query_anchor;
    if (!data || args.cursor!=null || args.format==='dense' || (args.detail??'summary')!=='summary'
        || (data.detail??'summary')!=='summary' || !Array.isArray(anchor) || anchor.length!==3
        || !anchor.every(Number.isSafeInteger)) {
      this.reset();
      return false;
    }
    const key=JSON.stringify([scope,anchor]);
    if (key!==this.key) { this.samples=[]; this.until=0; this.key=key; }
    // The engine has already sampled the moving scene. Offer actions on the
    // next request without claiming an unchanged read or hiding a continuation.
    if (data.summaryPoll==='active_combat' && data.mode==='summary' && data.changed===true
        && (data.status==='complete'||data.status==='partial') && data.next_safe_read==null
        && data.next_cursor==null && object(data.readout)?.continuationAvailable!==true
        && Object.keys(args).every(k=>(k==='mode'||k==='detail') && args[k]==='summary')) {
      this.samples=[]; this.until=now+1500;
      return false;
    }
    const repeated=data.changed===false && ['unchanged','throttled','reused'].includes(String(data.status));
    this.samples=this.samples.filter(s=>now>=s.at && now-s.at<=30000).slice(-15);
    this.samples.push({at:now,same:repeated});
    // Never retire the tool on a page boundary or on fresh evidence.
    if (data.next_safe_read!=null || data.next_cursor!=null || object(data.readout)?.continuationAvailable===true
        || !repeated) {
      this.until=0;
      return false;
    }
    const recent=this.samples.slice(-2);
    const hot=recent.length===2 && recent.every(v=>v.same && now-v.at<10_000);
    if (!hot && (this.samples.length<8 || (data.status!=='throttled' && this.samples.filter(s=>s.same).length<2))) return false;
    this.until=now+25000;
    this.samples=[];
    return true;
  }
}


// Prefer the engine's fresh-evidence and repeat policy. The fallback keeps
// old installations working until their next SDK upgrade.
/** An SDK agent name is not the foreground session role. Pass the host role
 * only for direct observation, never from a tool argument or a delegated task. */
export function observationCaller(role:unknown, tool:string, delegated:boolean) {
  if (role==='dream') return {callerRole:'dream' as const};
  return role==='main' && tool==='mc_observe' && !delegated ? {callerRole:'main' as const} : {};
}

/** The live event tail can advance during inference. Only trust the frozen
 * decision frame from the host. Older hosts keep the existing queue contract. */
export function receiptFrameForDecision(ctx:unknown,source:string,session:string,now=Date.now()) {
  const view=ctx as {role?:string;latestDeliveredEvent?:(source:string,since:string)=>{ts:string}|undefined};
  if (view?.role!=='main' || !source || !session || typeof view.latestDeliveredEvent!=='function') return;
  try {
    const ref=view.latestDeliveredEvent(source,new Date(now-60_000).toISOString());
    const through=ref ? Date.parse(ref.ts) : 0;
    if (Number.isSafeInteger(through) && through>=0 && through<=now) return {session,through};
  } catch { /* host does not expose a usable view */ }
}

export type ObservationDisclosure = Pick<LegacyObservationDisclosure,'record'|'reset'|'available'|'epoch'> & {
  finishEvidence?():void;
  decisionText?(epoch:number,scope:string|undefined,name:string,args:Dict,
    reply:{text?:string;data?:unknown;failed?:boolean;execution?:unknown},
    digest:(text:string)=>string):string|undefined;
  goalReadback?(epoch:number, scope:string|undefined, round:number|undefined, args:Dict,
    reply:{text?:string;data?:unknown;failed?:boolean;execution?:unknown}, facts:unknown,
    digest:(payload:string)=>string):{text:string;terminalNoRetry?:true}|undefined;
  reviewRead?(epoch:number, scope:string|undefined, round:number|undefined, name:string, args:Dict,
    reply:{data?:unknown;failed?:boolean;execution?:unknown}, facts:unknown, reused?:boolean):'normal'|'decide'|'yield';
  recordForTurn?(epoch:number, scope:string, args:Dict, result:unknown, facts:unknown): 'normal'|'yield'|'alternative';
};
export const ObservationDisclosure: new () => ObservationDisclosure =
  (client as { ObservationDisclosure?: new () => ObservationDisclosure }).ObservationDisclosure
    ?? LegacyObservationDisclosure;

// Non-navigation jobs (e.g. fetching materials) may walk for a long time.
// Register a subscription, not a progress claim. Only a second matching
// single-tool request may yield, after delivering its current position.
export function runningQueueSubscription(run:string,scope:{scope:string;realm?:string;world?:string},
  args:Dict,result:unknown,now=Date.now()) {
  const d=object(result), q=object(d?.current), r=object(q?.running);
  if (!run || !scope.scope || !scope.world || args.taskId!=null || (args.detail??'summary')!=='summary'
      || d?.protocol!=='agent-mc/task-queue-read/v1' || d.requestedId!==null || !('last' in d)
      || !q || q.hold || !Array.isArray(q.waiting) || !r || !Number.isSafeInteger(r.id)
      || !Number.isSafeInteger(r.stepIndex) || typeof q.observedAt!=='number' || !Number.isFinite(q.observedAt)
      || q.observedAt>now+1000 || now-q.observedAt>5000) return;
  const {pos,elapsedMs,taskElapsedMs,...step}=r;
  return createHash('sha256').update(JSON.stringify([run,scope.scope,scope.realm,scope.world,
    canonical(step),canonical(q.waiting),canonical(d.last)])).digest('hex');
}

/** Older SDKs can retire a menu but cannot establish a safe alternative. */
export function rotatedRead<T extends {text:string; failed?:boolean; terminalNoRetry?:true}>(
  menu:ObservationDisclosure, epoch:number, scope:string, args:Dict, sample:unknown,
  idleEvidence:unknown, outcome:T, stableTools=false,
) {
  const rotation=menu.recordForTurn?.(epoch,scope,args,sample,idleEvidence)
    ?? (menu.record(epoch,scope,args,sample) ? 'yield' : 'normal');
  if (rotation==='normal') return;
  if (rotation==='alternative' && idleEvidence && !outcome.failed) {
    const {terminalNoRetry:_,...read}=outcome;
    const pause = stableTools ? '勿重复查' : '观察已收起';
    return {...read,text:outcome.text+'\n[现场] 同地复查无新增。'+pause+'，身体空闲。可推进当前目标，需等新消息就 end_turn。'};
  }
  const pause = stableTools ? '不再重复查' : '观察暂收起最多 25 秒';
  return {...outcome,terminalNoRetry:true as const,text:outcome.text+
    '\n[现场] 同地重复采样，'+pause+'。按证据行动或结束本轮，新任务或新消息可提前恢复。'};
}


/** Preserve the server/world and any raw JSON on the final line. Never
 * decorate unframed machine-readable receipts for independent consumers. */
export function presentDecisionRead(text:string,header:string|undefined,decision:'normal'|'decide'|'yield'|undefined,
  projection?:{text:string;terminalNoRetry?:true}) {
  const lead=header&&text.startsWith(header+'\n') ? header+'\n' : '';
  if(projection && lead)return {...projection,text:lead+projection.text};
  if(decision==='yield')return {text,terminalNoRetry:true as const};
  if(decision!=='decide'||!text||(!lead&&/^\s*[\[{]/u.test(text)))return {text};
  return {text:lead+'多轮只读。用已有证据推进一步。确需补查时只查缺项；若已在执行则等回执。\n'+text.slice(lead.length)};
}
