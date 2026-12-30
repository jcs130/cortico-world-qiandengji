import { createHash } from 'node:crypto';
import * as client from 'agent-mc-world/client';
import * as decisions from 'agent-mc-world/decisions';
import type { MinecraftAgentClient, OperationAttribution } from 'agent-mc-world/client';

type Reply = Awaited<ReturnType<MinecraftAgentClient['call']>>;
type Row = Record<string, unknown>;

// The public compatibility pin predates the SDK's feedback hooks. Do not
// synthesize a cooldown, policy decision or strategy from receipt wording.
type Feedback = { outcomeKind:string; code?:string; redundantPoll?:boolean; terminalNoRetry?:boolean };
const hooks = client as {
  actionFeedback?(r:Reply): Feedback;
  stableActionStateText?(q:unknown, readiness:unknown, options:{
    observationPaused:boolean; outreachQuietUntil?:number; activePlan?:{stepCount:number}; continuingChoice?:string;
  }): string|null;
  actionStateText?(q:unknown, readiness:unknown, at?:number, prefix?:string, active?:{stepCount:number}, menu?:{observationPaused?:boolean;continuingChoice?:string}): string|null;
  unavailableVoiceChoices?(readiness:unknown, now?:number): {property:string;values:readonly string[]}|undefined;
  unavailableNoteChoices?(readiness:unknown, now?:number): {property:string;values:readonly string[]}|undefined;
};
export const { plannerAttribution } = decisions as {
  plannerAttribution?(args:{callId:string; sessionId:string; model:string; revision:string}): OperationAttribution;
};
export function requestStateText(facts?: {liveQueue?:unknown; readiness?:unknown} | null, pauseRead=false, active?:{stepCount:number}, continuingChoice?:string) {
  // Every clause uses the SDK's shared budget, including presentation hints.
  return hooks.actionStateText?.(facts?.liveQueue, facts?.readiness, undefined, undefined, active,
    pauseRead || continuingChoice ? {observationPaused:pauseRead,continuingChoice} : undefined) ?? null;
}
/** A legacy SDK keeps its existing visibility callbacks, even if requested. */
export const hasStableToolState = typeof hooks.stableActionStateText === 'function';

/** An attached body can temporarily lose its location after respawn.
 * Never reuse the previous world's queue, or describe missing telemetry as idle. */
export function requestBodyState(
  status:{connection?:{ready?:boolean}|null; facts?:{liveQueue?:unknown;readiness?:unknown}|null}|undefined,
  pauseRead=false, active?:{stepCount:number}, continuingChoice?:string, stable?:{outreachQuietUntil?:number},
) {
  if(status?.connection?.ready!==true)return '[STATE] busy_task=?\n连接或位置待同步，旧坐标和窗口不可用，等现场更新。';
  const text = stable && hasStableToolState
    ? hooks.stableActionStateText!(status.facts?.liveQueue, status.facts?.readiness, {
        observationPaused:pauseRead, activePlan:active, continuingChoice, outreachQuietUntil:stable.outreachQuietUntil,
      })
    : requestStateText(status.facts,pauseRead,active,continuingChoice);
  return text ?? '[STATE] busy_task=?\n任务队列待同步，不能据此判断空闲。';
}
/** Pause new playback only. Keep request-ID reads available while speaking. */
export function voiceRestriction(facts: unknown, now=Date.now()) {
  return hooks.unavailableVoiceChoices?.(row(facts).readiness,now);
}
/** Optional SDK capability, ignored on earlier hosts. Keep all reads, even
 * when two writes were already rejected against the same observed budget. */
export function noteRestriction(facts: unknown, now=Date.now()) {
  return hooks.unavailableNoteChoices?.(row(facts).readiness,now);
}
// Layout tools keep the complete data in the SDK and put the verified
// unchanged bit in feedback. Forward that bit to the same menu policy as
// other observations. Never derive sameness from prose, coordinates or time.
export function disclosureSample(data:unknown,feedback?:Feedback,failed=false):unknown {
  if(failed || feedback?.code!=='same_layout' || feedback.outcomeKind!=='ok_reused' || feedback.redundantPoll!==true) return data;
  const packet=row(data);
  if(packet.protocol!=='agent-mc-scene-graph/v1' && packet.protocol!=='agent-mc-camp-layout/v1')return data;
  return {...packet,query_anchor:packet.origin,status:'unchanged',changed:false};
}
export function replyFeedback(reply:Reply & {feedback?:Feedback}) { return reply.feedback; }
const row = (v: unknown): Row => v && typeof v === 'object' ? v as Row : {};
const id = (v: unknown) => typeof v === 'string' && v.length > 0 && v.length <= 256 ? v : undefined;
const key = (...parts: string[]) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');
type Status = 'done'|'partial'|'failed'|'blocked'|'cancelled';
type Facts = { taskId: string; terminalStatus: Status; reason: string | null; skill?: string; durationMs?: number; goalMilestoneAdvanced?: boolean };

function companionId(run: string, target: string, operation: string) {
  return 'companion:' + key(run, target, operation);
}

/** The native server may only have queued a command. Do not attribute the
 * completion of its transport job, status check or another player's operation. */
export function admissionTrace(name: string, args: Row, reply: Reply, run: string, planner?: string) {
  const f: Feedback = replyFeedback(reply) ?? hooks.actionFeedback?.(reply) ??
    { outcomeKind:reply.failed ? 'fail_exec' : 'ok' };
  const decisionId = id(reply.meta?.decisionId) ?? planner;
  const operationId = id(row(reply.meta?.experience).id);
  const base = {outcomeKind:f.outcomeKind, ...(f.code ? { code:f.code } : {}),
    ...(f.redundantPoll ? { redundantPoll:true as const } : {}),
    ...(decisionId ? {decisionId} : {}), ...(operationId ? {operationId} : {})};
  const native = reply.execution;
  if (name === 'mc_companions') {
    const c = row(reply.data?.companionOperation);
    const op = id(c.operationId), target = id(c.companionId);
    if (!op || !target) return base;
    const submitted = !reply.failed && c.duplicate === false && ['sent','queued'].includes(String(c.status));
    return { ...base, operationId:op, taskId:companionId(run,target,op), skill:'companion.'+String(c.action),
      ...(submitted ? {submitted:true as const} : {}),
      ...(c.duplicate === true && !reply.failed ? {outcomeKind:'ok_reused' as const} : {}) };
  }
  if (!native || native.kind === 'observation' || !id(native.id)) return base;
  const skills = Array.isArray(args.steps) ? args.steps.slice(0,16).map(s => id(row(s).skill)).filter(Boolean).join(',') : '';
  const explore = name==='mc_do' && !skills && Object.hasOwn(args,'explore')
    && row(reply.data?.exploration).skill==='goto' && native.kind==='task';
  // Reading, stopping and validating a program do not submit a body action.
  // Preserve its local correlation id, but never leave an orphan execution.
  // A short method may finish during an optional wait. Its terminal event
  // can precede the tool reply. Link only the original invocation explicitly
  // attested by the SDK. Status reads must never claim an earlier method.
  const waitedStart = name === 'mc_script' && native.kind === 'method' && native.terminal === true
    && row(native.evidence).methodStarted === true
    && ['completed','blocked','partial','cancelled'].includes(native.phase)
    && args.validate !== true && args.stop !== true && args.runId === undefined && args.call === undefined
    && (row(args.routine).op === 'run' || typeof args.code === 'string' || args.native != null || args.procedure != null);
  const pending = !native.terminal && (native.phase === 'accepted' || native.phase === 'running') &&
    (name === 'mc_do' || (name === 'mc_script' && args.validate !== true) || name === 'mc_task_action' || name === 'mc_body' && args.op === 'act');
  const submit = !reply.failed && f.outcomeKind !== 'ok_reused' && (pending || waitedStart);
  return { ...base, taskId:native.id, ...(submit ? { submitted:true as const, skill:explore ? 'goto' : skills || name } : {}) };
}

/** Close an old admission in the trace only. Its map cannot be inferred from today's body facts. */
export function archivedMapOutcome(event: client.EventEnvelope, source: 'mymc' | 'minecraft') {
  const e=event.execution;
  if (event.type!==source+'.task' || event.source!==source || event.origin!=='external' ||
      event.senderKey!=='minecraft' || event.trigger!=='piggyback' || event.contextDelivery!=='archive-only' ||
      !e?.terminal || e.kind!=='task' || e.goalCompleted!==false || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}:[1-9]\d{0,14}$/u.test(e.id) ||
      event.nativeId!==JSON.stringify(['task',e.id,e.phase]) ||
      event.meta?.priorMap!==true || event.meta.taskPhase!==e.phase ||
      event.meta.internalActionReceipt!==true || event.meta.taskSpeechVisibility!=='silent') return;
  // Never copy receipt text, coordinates, or an inferred goal effect into the next world's journal.
  const result=executionOutcome(e);
  if (result) return {taskId:result.taskId,terminalStatus:result.terminalStatus};
}

export function executionOutcome(native: Reply['execution'], projected?:unknown): Facts | undefined {
  if (!native?.terminal || native.kind === 'observation' || !id(native.id)) return;
  const terminalStatus = ({ completed:'done', partial:'partial', blocked:'blocked', rejected:'failed',
    cancelled:'cancelled', superseded:'cancelled' } as Record<string,Status>)[native.phase];
  if (!terminalStatus) return;
  const steps = Array.isArray(native.evidence?.steps) ? native.evidence.steps.map(row) : [];
  const skills = steps.map(s => id(s.skill)).filter(Boolean).slice(0,16).join(',');
  let at=steps.length-1;
  for(let i=at;i>=0;i--) {
    if (['fail','blocked','partial','cancelled'].includes(String(steps[i]?.outcome))) { at=i; break; }
  }
  const last=steps[at];
  const view=row(projected), safe=row(view.execution), seen=row(safe.evidence).steps;
  // SDK receipts nest the code in decision.reason and the raw text in detail.text.
  // Only use prose already scrubbed by minecraftObservation for this exact step.
  const shown = safe.id===native.id && safe.phase===native.phase && Array.isArray(seen)?row(seen[at]):{};
  const approved=shown.skill===last?.skill&&shown.outcome===last?.outcome;
  const reason = [row(view.routeObstacle).code, row(last?.decision).reason, last?.code, last?.reason,
    native.evidence?.code, native.evidence?.reason]
    .find((v):v is string => typeof v === 'string' && v!==native.phase && /^[\w.:-]{1,96}$/u.test(v))
    ?? (approved && typeof shown.detail==='string' && shown.detail.trim() ? shown.detail : undefined);
  // Preserve the native lifecycle success. Do not train a successful query,
  // a preview or an identical placement as newly constructed blocks.
  const buildOnly = steps.length > 0 && steps.every(s=>s.skill==='build' && row(s.observation).kind==='build');
  const effects = buildOnly ? steps.map(s=>row(s.observation).effect) : [];
  const noBuild = effects.length > 0 && effects.every(x=>x==='trial'||x==='already_matched');
  const milestone=row(native.evidence?.goalMilestone);
  // A verified subgoal can advance on a partial task. A terminal, a judgment
  // or goalCompleted alone never supplies this label.
  const witnessed = native.kind==='task' && (milestone.advanced===false || (
    milestone.advanced===true && ['position','inventory','block','equipment'].includes(String(milestone.source)) &&
    [milestone.slot,milestone.revision,milestone.step].every(v=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0)));
  if (noBuild && terminalStatus==='done' && !milestone.advanced) return {
    taskId:native.id, terminalStatus:'partial', skill:skills,
    goalMilestoneAdvanced:false, reason:effects.every(x=>x==='trial')?'build-preview':'already-satisfied',
  };
  return { taskId:native.id, terminalStatus, ...(skills ? {skill:skills} : {}),
    ...(witnessed?{goalMilestoneAdvanced:milestone.advanced===true}:{}),
    reason:terminalStatus === 'done'
      ? (native.kind==='method' && native.evidence?.code==='work_noop' ? 'work_noop' : null)
      : reason?.slice(0,360) ?? native.phase };
}

/** Verified by the server pack at the authenticated receipt boundary. A mode
 * application is never evidence that the companion arrived or a goal advanced. */
export function companionModeOutcome(observation: unknown, run: string): Facts | undefined {
  const c=row(observation), target=id(c.companionId), op=id(c.operationId);
  if (c.kind!=='mode-result' || !target || !op || c.goalCompleted!==false ||
      (c.action!=='follow' && c.action!=='sit' && c.action!=='stay')) return;
  const task={taskId:companionId(run,target,op),skill:'companion.'+c.action,goalMilestoneAdvanced:false};
  if (c.status==='applied' && c.effectsApplied===true) return {...task,terminalStatus:'done',reason:'mode_applied'};
  if (c.effectsApplied!==false) return;
  if (c.status==='cancelled') return {...task,terminalStatus:'cancelled',reason:'mode_cancelled'};
  if (c.status==='failed' || c.status==='rejected') return {...task,terminalStatus:'failed',reason:'mode_'+c.status};
}

/** Pre-journal refusal is a terminal failure of the original request, not
 * an arrival or a new task for the follow-up lookup. */
export function companionRecallRefusal(observation: unknown, run: string): Facts | undefined {
  const c=row(observation), target=id(c.companionId), op=id(c.operationId);
  if (c.kind!=='recall-rejection' || c.action!=='recall' || !target || !op || c.goalCompleted!==false ||
      c.status!=='rejected' || c.error!=='control_changed' || typeof c.sampledAt!=='string' || !Number.isFinite(Date.parse(c.sampledAt))) return;
  return {taskId:companionId(run,target,op),skill:'companion.recall',terminalStatus:'failed',
    reason:'control_changed',goalMilestoneAdvanced:false};
}

/** End the old verification window. Only the local pack's archive observer
 * may issue this result, separately from the peer's own dialogue result. */
export function interruptedDialogue(observation: unknown, run: string) {
  const c=row(observation), target=id(c.companionId), op=id(c.operationId), from=id(c.from), to=id(c.to);
  const level=/^[a-z0-9_.-]+:[a-z0-9_./-]+$/;
  if (!run || !target || !op || !from || !to || from===to || !level.test(from) || !level.test(to)
      || c.kind!=='dialogue-boundary' || c.action!=='chat' || c.status!=='unknown'
      || c.reason!=='world_changed' || c.goalCompleted!==false) return;
  const taskOutcome:Facts={taskId:companionId(run,target,op),skill:'companion.chat',
    terminalStatus:'blocked',reason:'reply_unconfirmed:world_changed',goalMilestoneAdvanced:false};
  return {from,to,taskOutcome};
}

export function dialogueOutcome(observation: unknown, run: string): Facts | undefined {
  const c = row(observation), target = id(c.companionId), op = id(c.operationId);
  if (c.kind !== 'dialogue-result' || !target || !op) return;
  const key = { taskId:companionId(run,target,op), skill:'companion.chat' };
  if (c.status === 'closed' && c.closeReason === 'controller_acknowledged_without_speech')
    return { ...key, terminalStatus:'cancelled', reason:c.closeReason };
  if (c.status === 'closed' && c.closeReason === 'model_ended')
    return { ...key, terminalStatus:'cancelled', reason:'conversation_closed' };
  // This is a confirmed blocker to verifying a response, never proof that
  // the peer did not receive the message or that a requested action happened.
  if (c.status === 'unknown' && typeof c.unconfirmedReason === 'string' &&
      ['controller_unavailable','listener_left','model_timeout','invalid_model_reply'].includes(c.unconfirmedReason))
    return { ...key, terminalStatus:'blocked', reason:'reply_unconfirmed:'+c.unconfirmedReason };
  const terminalStatus = c.status === 'replied' ? 'done' : c.status === 'failed' || c.status === 'rejected' ? 'failed' : null;
  if (!terminalStatus) return;
  return { ...key, terminalStatus, reason:String(c.status) };
}

/** An instance boundary invalidates old handles. Once handed off to the
 * SDK, don't infer whether a command took effect or replay it on a new body. */
export function connectionRefusal(phase:'offline'|'stale'|'unconfirmed'){
  if (phase==='offline') return {
    text:'Minecraft World is not connected.',failed:true as const,terminalNoRetry:true as const,
    trace:{outcomeKind:'fail_auth_guard' as const,code:'DISCONNECTED'},
  };
  const late=phase==='unconfirmed';
  return {
    text:late?'连接或世界已变，原操作结果未确认。先核对原回执与新现场，不要重发。':'连接或世界已变，未发送。等待新现场，不要对旧连接重试。',
    failed:true as const,terminalNoRetry:true as const,
    trace:{outcomeKind:'fail_precondition' as const,code:late?'receipt_missing':'execution-context-changed'},
  };
}

/** A running snapshot alone is not proof of a redundant read. */
export function workerReadFeedback(res:unknown,action:unknown){
  const reply=row(res), f=row(reply.feedback), snap=row(reply.data);
  if((action==='status'||action==='wait')&&!reply.failed&&snap.status==='running'&&typeof snap.id==='string'&&snap.id.trim()
     &&f.code==='worker_status_unchanged'&&f.outcomeKind==='ok_reused'&&f.redundantPoll===true&&f.terminalNoRetry===true)
    return {terminalNoRetry:true as const,trace:{outcomeKind:'ok_reused' as const,code:'worker_status_unchanged',redundantPoll:true as const}};
  if(reply.failed===true && snap.executed===false && snap.code===f.code){
    if(f.code==='worker_ticket_unavailable'&&f.outcomeKind==='fail_precondition'&&f.terminalNoRetry===true)
      return {terminalNoRetry:true as const,trace:{outcomeKind:'fail_precondition' as const,code:'worker_ticket_unavailable'}};
    if(f.outcomeKind==='fail_schema'&&(f.code==='arguments.worker_handle'||
      (action==='wait'&&f.code==='arguments.worker_wait')))
      return {trace:{outcomeKind:'fail_schema' as const,code:f.code}};
  }
  if(reply.failed===true&&f.code==='worker_busy'&&f.outcomeKind==='fail_busy'&&f.terminalNoRetry===true)
    return {terminalNoRetry:true as const,trace:{outcomeKind:'fail_busy' as const,code:'worker_busy'}};
}
// Worker reports cover a whole ticket, possibly across several attempts.
// Only the last returned step can substantiate an error for this boundary.
type WorkerStepRef = { requestId?:string; returned:boolean; failed?:boolean; requiresBody?:boolean;
  execution?:{terminal:boolean;phase:string;kind:string} };
export function workerBoundary(status: string, steps: readonly WorkerStepRef[], historicalError?: string, currentRequest?: string) {
  const last=steps.at(-1);
  if (!currentRequest || last?.requestId !== currentRequest) return {pending:false,error:undefined};
  const pending = status==='waiting_window' && !!last?.returned && last.requiresBody !== false
    && !last.failed && last.execution?.terminal===false && last.execution.kind!=='observation';
  const refused = last?.returned && (last.failed || last.execution?.phase==='blocked' || last.execution?.phase==='rejected');
  const error = refused && (status==='blocked'||status==='failed') ? historicalError : undefined;
  return { pending, error };
}
export function workerOutcome(attempt: string | undefined, status: string, durationMs?:number, reason?:string, initiallyMet=false): Facts | undefined {
  if (!attempt) return;
  // Verifying a pre-existing condition is a valid state report. It does not
  // establish progress by the submitted instructions, even on a fresh read.
  if (initiallyMet && (status === 'reported' || status === 'completed')) {
    return {taskId:attempt, terminalStatus:'partial', durationMs, reason:'already-satisfied', skill:'mc_worker'};
  }
  // 'reported' is a model claim without a verified goal predicate.
  const terminalStatus = status === 'completed' ? 'done' : status === 'cancelled' ? 'cancelled'
    : status === 'blocked' ? 'blocked' : ['failed','timed_out'].includes(status) ? 'failed' : 'partial';
  // A wait/turn budget, cancellation or success says nothing about a past failed step.
  const detail=(status==='failed'||status==='blocked') ? reason?.slice(0,360) : undefined;
  return {taskId:attempt, terminalStatus, durationMs, reason:detail || status, skill:'mc_worker'};
}
