import type { EventEnvelope, WorldRequestFacts } from 'agent-mc-world/client';
import * as sdk from 'agent-mc-world/client';
import type { MinecraftScope } from './scope.ts';

export const OBSERVATION = 'mc-task-agent.observation';
export const SNAPSHOT = 'mc-task-agent.snapshot';
export const EVIDENCE = 'mc-task-agent.evidence';
export const SYSTEM = 'mc-task-agent.system';
export const ANALYSIS = 'mc-task-agent.analysis';
export const CHAT_INTENT = 'mc-task-agent.chat.intent';
export const CHAT_REPLY = 'mc-task-agent.chat.reply';
export const MEMORY = 'mc-task-agent.memory';

const OBSERVATIONS = new Set([
  'minecraft.event', 'minecraft.world', 'minecraft.enter', 'minecraft.leave', 'minecraft.task', 'minecraft.method',
]);
// The scoped goal board carries current intent across handoffs without replaying tool or task history.
// Server-pack RPG parts (nativeRpg, guildState, companions, etc.) are only emitted by packs that support them (0 overhead on vanilla/TIG).
const SCENE_PARTS = new Set([
  'place', 'clock', 'body', 'life', 'queue', 'worker', 'ownBase', 'socialRoster', 'goals', 'explorationPulse', 'visualSight', 'travelOptions',
  'construction', 'goalMaterials', 'commitments', 'lastObstacle', 'rpgProgress', 'coBuild',
  'nativeRpg', 'guildState', 'currentTrial', 'trialHistory', 'companions', 'occupiedSites', 'adventureGatherings', 'communication', 'messages',
]);
const EFFECT_CHANGE_KEYS = ['target', 'inventory', 'position', 'window'] as const;
const authenticationCommand = /\/(?:login|logon|l|register|reg|changepassword|authme)(?:\s|$)/iu;
export const playerAccount = /^[.*]?[\p{L}\p{N}_.-]{1,16}$/u;
const playerPresenceKinds = new Set(['entered', 'visible', 'close', 'moved', 'looking', 'crouch', 'wave', 'arm_swing']);
const presenceAgeMs = 10_000;
const sceneAgeMs = 2_500;
const greetingCooldownMs = 90_000;

interface PresenceScene {
  scope: MinecraftScope;
  nowMs: number;
  sampledAtMs?: number;
  transition?: { key: string | null; at: number };
}

interface PlayerPresence {
  account: string;
  kind: string;
  visible: boolean;
  close: boolean;
  distance: number | null;
}

/** Drop invalid/obsolete observations. A missing frame keeps the ordinary native observation. */
export function scopedPlayerPresence(event: EventEnvelope, scene: PresenceScene): PlayerPresence | 'drop' | null {
  const account = event.senderKey;
  const raw = event.meta?.minecraftPlayerObservation;
  if (event.type !== 'minecraft.event' || raw === undefined) return null;
  if (event.source !== 'minecraft' || event.origin !== 'external' || event.contextDelivery === 'archive-only'
    || typeof account !== 'string' || !playerAccount.test(account)
    || event.meta?.uname !== account || event.meta.socialScope !== 'minecraft-server'
    || !raw || typeof raw !== 'object' || Array.isArray(raw)) return 'drop';
  const { schemaVersion, playerName, kind, visible, close, distance, handItemName } = raw as Record<string, unknown>;
  if (schemaVersion !== 1 || playerName !== account || typeof kind !== 'string' || !playerPresenceKinds.has(kind)
    || typeof visible !== 'boolean' || typeof close !== 'boolean' || (kind === 'close' && !(visible && close))
    || (kind === 'wave' && (!visible || typeof distance !== 'number' || distance > 6 || handItemName !== undefined))) return 'drop';
  if (visible ? typeof distance !== 'number' || !Number.isFinite(distance) || distance < 0 || distance > 24
    || (close && distance > 6) : distance !== null) return 'drop';

  const { scope, nowMs, sampledAtMs, transition } = scene;
  const at = Date.parse(event.ts);
  if (!Number.isFinite(nowMs) || !Number.isFinite(at) || at > nowMs || nowMs - at > presenceAgeMs
    || (transition && at < transition.at)) return 'drop';
  if (transition?.key && scope.world && scope.world !== transition.key) return 'drop';
  if (!scope.world || !worldKey(scope.world)
    || sampledAtMs === undefined || !Number.isFinite(sampledAtMs) || sampledAtMs > nowMs || nowMs - sampledAtMs > sceneAgeMs
    || (transition && (sampledAtMs < transition.at || transition.key === null))) return null;
  return { account, kind, visible, close, distance: typeof distance === 'number' ? distance : null };
}

/** Prefer one invitation per nearby encounter without suppressing a later explicit wave. */
export function takeNearbyGreeting(presence: PlayerPresence, scope: MinecraftScope, nowMs: number, offered: Map<string, number>): boolean {
  if (!presence.visible || presence.distance === null) return false;
  const reason = presence.kind === 'wave' && presence.distance <= 6 ? 'wave'
    : (presence.kind === 'entered' || presence.kind === 'close') && presence.close && presence.distance <= 4 ? 'arrival' : null;
  if (!reason) return false;
  const key = JSON.stringify([scope.scope, scope.world, presence.account.toLowerCase(), reason]);
  for (const [candidate, until] of offered) if (until <= nowMs) offered.delete(candidate);
  if (offered.has(key) || offered.size >= 128) return false;
  offered.set(key, nowMs + greetingCooldownMs);
  return true;
}

interface WorldTransition { from: string | null; to: string | null; dimensionType: string | null }

function worldKey(value: unknown): value is string | null {
  return value === null || typeof value === 'string' && /^[a-z0-9_./:-]{1,160}$/u.test(value);
}

/** The native transition names the destination before the cached scene catches up. */
export function nativeWorldTransition(event: Pick<EventEnvelope, 'type' | 'meta'>): WorldTransition | null {
  const transition = event.meta?.worldTransition;
  if (event.type !== 'minecraft.event' || !transition || typeof transition !== 'object'
    || !('from' in transition) || !('to' in transition) || !('dimensionType' in transition)
    || !worldKey(transition.from) || !worldKey(transition.to) || !worldKey(transition.dimensionType)) return null;
  return { from: transition.from, to: transition.to, dimensionType: transition.dimensionType };
}

// Old public SDKs do not expose the evidence-aware cap. Prefer an
// earlier complete line to forwarding a cut-through destination.
const excerpt=(sdk as typeof sdk & {evidenceExcerpt?:(text:string,max:number)=>string}).evidenceExcerpt;
export function bound(text: string, max: number): string {
  if(text.length<=max)return text;
  if(excerpt)return excerpt(text,max);
  const head=text.slice(0,Math.max(0,max-1));
  const line=Math.max(head.lastIndexOf('。'),head.lastIndexOf('\n'));
  return (line>max/2?head.slice(0,line+1):head).replace(/[\uD800-\uDBFF]$/u,'').trimEnd()+'…';
}

// The SDK may end a refusal with one short argument example. Keep the
// existing text as-is if the display limit would split that object. Never
// create an example from world text or tail data after the object.
function stepDetail(text:string, skill:string, outcome:string):string {
  if(skill==='excavate' && /搬家需|原大箱已拆分|背包净增/u.test(text))return bound(text,420);
  if((outcome==='fail'||outcome==='blocked')&&text.length>120&&text.length<=216){
    const start=text.indexOf('{"skill":"');
    if(start>=0&&start<119&&text.endsWith('}')){
      const suffix=text.slice(start);
      // Restrict the extra allowance to flat, non-prose parameters.
      if(/^\{"skill":"[a-z_]{1,32}"(?:,"[A-Za-z_]{1,32}":(?:"[a-z0-9_:.-]{1,48}"|-?\d{1,10}|true|false)){1,5}\}$/u.test(suffix))return text;
    }
  }
  return bound(text,120);
}

/** Keep actor, site IDs and coordinates out of the speech projection. */
function buildReading(value:unknown):string|undefined {
  if (!value || typeof value!=='object') return;
  const b=value as Record<string,unknown>;
  if (b.kind!=='build') return;
  if (b.effect==='trial') return '仅试算，未施工';
  if (b.effect==='already_matched') return '原格已符合，新增0格';
  if (!b.project || typeof b.project!=='object') return;
  const p=b.project as Record<string,unknown>;
  const count=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0&&n<=1_000_000;
  if (b.mode==='manual'&&count(p.outsideCells)&&p.outsideCells>0)
    return '图外目标'+p.outsideCells+'格，勿计主体';
  if (b.mode==='blueprint'&&count(p.matchedAfter)&&count(p.totalCells)&&p.totalCells>0&&p.matchedAfter<=p.totalCells) {
    const delta=count(p.matchedBefore)&&p.matchedBefore<=p.totalCells&&p.matchedDelta===p.matchedAfter-p.matchedBefore
      ? '，净变化'+p.matchedDelta+'格' : '，增量未核实';
    return '对上'+p.matchedAfter+'/'+p.totalCells+'格，余'+(p.totalCells-p.matchedAfter)+'格'+delta;
  }
}

function terminalEffect(effect: unknown): { changed: Partial<Record<typeof EFFECT_CHANGE_KEYS[number], boolean>> } | undefined {
  if (typeof effect !== 'object' || effect === null || !('schema' in effect)
    || effect.schema !== 'agent-mc-observed-effect/v1' || !('changed' in effect)) return undefined;
  const values = effect.changed;
  if (typeof values !== 'object' || values === null || Array.isArray(values)) return undefined;
  const changed: Partial<Record<typeof EFFECT_CHANGE_KEYS[number], boolean>> = {};
  for (const key of EFFECT_CHANGE_KEYS) {
    const value = (values as Record<string, unknown>)[key];
    if (typeof value === 'boolean') changed[key] = value;
  }
  return Object.keys(changed).length ? { changed } : undefined;
}

interface Observation {
  type: string; text: string; trigger: EventEnvelope['trigger']; origin?: EventEnvelope['origin'];
  senderKey?: string; deliver?: false; meta?: Record<string, unknown>;
}

function deathHistory(event: EventEnvelope) {
  const d = event.meta?.death as Record<string, unknown> | undefined;
  if (event.type !== 'minecraft.event' || event.execution?.kind !== 'observation'
    || event.execution.evidence?.outcome !== 'death' || !d || d.id !== event.execution.id) return;
  const p = d.position as Record<string, unknown> | null;
  const position = p && typeof p.dimension === 'string' && /^[\w.:-]{1,96}(?:\/[\w.-]+)*$/u.test(p.dimension)
    && [p.x,p.y,p.z].every(Number.isFinite)
    ? { dimension: p.dimension, xyz: [p.x,p.y,p.z].map(n => Math.floor(n as number)) } : undefined;
  const raw = (d.cause as { text?: unknown } | null)?.text;
  const cause = typeof raw === 'string' && !authenticationCommand.test(raw) ? bound(raw, 100) : undefined;
  return { position, cause, historical: true,
    next: '重生后核实现状。值得再挑战时可用 mc_options explore 回看历史，决定改变什么、怎样算比上次更进一步。' };
}

function historicalLesson(event: EventEnvelope, seen?: Map<string, number>) {
  const e = event.execution;
  if (event.type !== 'minecraft.task' || e?.kind !== 'task' || !['blocked','partial'].includes(e.phase)) return;
  const raw = event.meta?.recoveryLesson as Record<string, unknown> | undefined;
  if (!raw || typeof raw.id !== 'string' || !/^[\w.:-]{1,128}$/u.test(raw.id)
    || typeof raw.summary !== 'string' || !raw.summary.trim() || authenticationCommand.test(raw.summary)) return;
  const summary = bound(raw.summary.replace(/\s+/gu, ' ').trim(), 180);
  const ref = typeof raw.ref === 'string' && /^mc-memory:[a-f0-9-]{36}:[1-9]\d{0,13}$/u.test(raw.ref)
    && raw.ref.split(':')[1] === raw.id ? raw.ref : undefined;
  const key = JSON.stringify([event.run,raw.id,ref,summary]);
  const now = Date.parse(event.ts);
  if (seen && Number.isFinite(now)) {
    if (now - (seen.get(key) ?? -Infinity) < 120_000) return;
    seen.delete(key);
    seen.set(key,now);
    if (seen.size > 64) seen.delete(seen.keys().next().value!);
  }
  return { id: raw.id, summary, historical: true,
    ...(ref ? { lessonRef: ref, usage: '仅当确实据此调整行动，才在 mc_do 顶层带 lessonRef。效果看新回执。' } : {}) };
}

const reviewHint = '核对原单位置和阻碍。条件未变别重复派单，先换可达面或做独立步骤。必要时用 mc_analyze {"op":"diagnose"} 查因，保留反例用 mc_memory {"action":"experience","operation":"distill","input":{"maxLessons":1}}。';

// Only surface measurements produced by this terminal. No private scope, free text or plan data.
function projectReading(raw: unknown, id: string) {
  const receipt = raw as {task?:unknown; reference?:Record<string,unknown>;
    measurement?:Record<string,unknown>; conflicts?:unknown} | undefined;
  const ref = receipt?.reference, m = receipt?.measurement;
  if (!id || receipt?.task !== id || !ref || ![ref.slot,ref.revision,ref.step].every(Number.isSafeInteger)) return;
  const conflicts = Array.isArray(receipt.conflicts) ? receipt.conflicts.slice(0, 3).flatMap(cell => {
    const at = cell?.at;
    return Array.isArray(at) && at.length === 3 && at.every(Number.isSafeInteger) ? [at] : [];
  }) : [];
  const measured = m && [m.matched,m.total,m.delta].every(Number.isSafeInteger)
    && Number(m.matched) >= 0 && Number(m.total) >= Number(m.matched) && Number(m.total) > 0
    ? { matched:m.matched, total:m.total, delta:m.delta } : undefined;
  if (!measured && !conflicts.length) return;
  return { slot:ref.slot, revision:ref.revision, step:ref.step,
    ...(measured ? {measured} : {}), ...(conflicts.length ? {conflicts} : {}) };
}

// Presentation only. Different destinations can produce the same diagnosis without
// incrementing the body's identical-target retry counter. Never write a lesson here.
function offerRouteReview(seen: Map<string, number> | undefined, event: EventEnvelope, code: string, id: string) {
  const now = Date.parse(event.ts);
  if (!seen || !Number.isFinite(now) || !id) return false;
  const prefix = 'route:' + JSON.stringify([event.run,code]) + ':';
  const last = seen.get(prefix + 'offered');
  if (last !== undefined && now - last < 1_800_000) return false;
  const task = prefix + 'task:';
  if (seen.has(task + id)) return false;
  seen.set(task + id, now);
  if (seen.size > 64) seen.delete(seen.keys().next().value!);
  const hits = [...seen].filter(([key,at]) => key.startsWith(task) && at <= now && now - at <= 600_000);
  if (hits.length < 3) return false;
  for (const [key] of hits) seen.delete(key);
  seen.delete(prefix + 'offered');
  seen.set(prefix + 'offered', now);
  return true;
}

/** Only a bare, native weather or ambient sound notification can accompany
 * quiet time. Combat, messages, transitions and arbitrary server text cancel it. */
export function passiveAmbient(event: EventEnvelope): boolean {
  if (event.type !== 'minecraft.event' || event.source !== 'minecraft' || event.origin !== 'external'
    || event.senderKey !== 'minecraft' || event.trigger === 'interrupt' || event.execution || event.blobs?.length
    || event.tags?.length || Object.keys(event.meta ?? {}).length || event.text.length > 120) return false;
  return /^(?:天亮了|夜幕降临了,敌对生物会开始出现|开始下雨了|雨停了|[东西南北]{1,2}边有[\p{Script=Han}]{1,12}的动静)。?$/u.test(event.text);
}

// A clock sample is useful to the event ledger. Project it before the host
// wakes or arms a new scene. Do not infer this from title text, player identity,
// or a server profile. Older clients emitted timer-only rows with debounce.
export function isPassiveHudTimer(event: EventEnvelope): boolean {
  if (event.type !== 'minecraft.event' || event.source !== 'minecraft' || event.origin !== 'external'
      || event.senderKey !== 'minecraft' || event.execution || event.blobs?.length || event.tags?.length
      || !event.meta || Object.keys(event.meta).length !== 1 || !event.text.trim()
      || authenticationCommand.test(event.text)) return false;
  const bar = event.meta.bossBar;
  if (!bar || typeof bar !== 'object' || Array.isArray(bar)) return false;
  const { kind, reason, id } = bar as Record<string,unknown>;
  if (kind !== 'status' || reason !== 'timer' || !(id === null || typeof id === 'string')
      || Object.keys(bar).some(k => !['id','reason','kind'].includes(k))) return false;
  return event.contextDelivery === 'archive-only' && event.trigger === 'piggyback'
    || event.contextDelivery === 'deliver' && event.trigger === 'debounce';
}

export function minecraftObservation(event: EventEnvelope, seenLessons?: Map<string, number>, obstacle?: string): Observation | null {
  if (isPassiveHudTimer(event)) return { type: OBSERVATION, text: bound(event.text, 1000),
    trigger: 'piggyback', deliver: false };
  if (event.type === 'minecraft.event' && event.contextDelivery === 'archive-only') return null;
  if (event.type === 'minecraft.chat.reply' && event.text.trim()) {
    const archived = event.contextDelivery === 'archive-only';
    return { type: CHAT_REPLY, text: bound(event.text, 320), trigger: 'piggyback',
      ...(archived ? { deliver: false } : {}), meta: event.meta };
  }
  if (event.contextDelivery === 'archive-only' || !event.text.trim()) return null;
  if (event.type === 'minecraft.chat.intent' && event.senderKey) {
    return { type: CHAT_INTENT, text: bound(event.text, 1300), trigger: event.trigger ?? 'flush',
      origin: 'external', senderKey: event.senderKey, meta: event.meta };
  }
  // The SDK marks these lines before intent routing. They carry server
  // feedback while lacking a validated player author.
  if (event.type === 'minecraft.chat' && event.meta?.channel === 'system') {
    if (authenticationCommand.test(event.text)) return null;
    const isCompanionOrNpc = Boolean(event.meta?.companionSpeech)
      || event.meta?.senderKind === 'companion' || event.meta?.senderKind === 'npc';
    const urgentPluginEvent = (isCompanionOrNpc || event.senderKey === 'server-extension' || event.text.startsWith('[MC 插件]'))
      && (event.trigger === 'flush' || event.trigger === 'debounce');
    const decisionReceipt = event.meta.decisionReceipt === true && event.trigger === 'debounce';
    return { type: SYSTEM, text: bound(event.text, 1000), trigger: urgentPluginEvent || decisionReceipt ? event.trigger : 'piggyback' as const };
  }
  if (event.type === 'minecraft.analysis' && event.meta?.analysis && typeof event.meta.analysis === 'object') {
    const receipt = event.meta.analysis as Record<string, unknown>;
    const maxChars = receipt.kind === 'script' || receipt.kind === 'diagnose' ? 3600 : 1600;
    return { type: ANALYSIS, text: bound(event.text, maxChars), trigger: event.trigger ?? 'debounce' as const,
      meta: { analysis: { jobId: receipt.jobId, kind: receipt.kind, status: receipt.status } } };
  }
  if (event.type === 'minecraft.memory') {
    const mem = event.meta?.gamePlayerMemory as Record<string, unknown> | undefined;
    if (mem?.protocol === 'agent-mc/player-memory/v1' && mem.localOnly === true && mem.historical === true
      && mem.currentWorldVerified === false && Array.isArray(mem.entries) && mem.entries.length > 0) {
      return { type: MEMORY, text: bound(event.text, 1000), trigger: 'piggyback',
        meta: { gamePlayerMemory: mem, ...(typeof event.meta?.gamePlayerMemorySubjectRef==='string'
          && /^[a-f0-9]{32}$/u.test(event.meta.gamePlayerMemorySubjectRef)
          ? {gamePlayerMemorySubjectRef:event.meta.gamePlayerMemorySubjectRef} : {}) } };
    }
    return null;
  }
  if (!OBSERVATIONS.has(event.type)) return null;
  if (event.execution) {
    if (!event.execution.terminal) return null;
    const { id, kind, phase, evidence } = event.execution;
    const stepViews = Array.isArray(evidence?.steps) ? evidence.steps.slice(0, 8).flatMap(step => {
      if (typeof step?.skill !== 'string' || !/^[a-z_]+$/u.test(step.skill) || typeof step.outcome !== 'string') return [];
      const measured = step.skill==='build' ? buildReading(step.observation) : undefined;
      const summary = { skill: step.skill, outcome: bound(step.outcome, 32),
        ...(measured ? { measured } : {}),
        ...(typeof step.decision?.reason === 'string' && /^[\w-]{1,60}$/u.test(step.decision.reason)
          ? { reason: step.decision.reason } : {}),
        ...(typeof step.detail?.text === 'string' && !/chat|say|command|voice/u.test(step.skill)
          && !authenticationCommand.test(step.detail.text)
          ? { detail: stepDetail(step.detail.text,step.skill,step.outcome) } : {}),
      };
      const observedEffect = terminalEffect(step.observedEffect);
      return [{ summary, metadata: observedEffect ? { ...summary, observedEffect } : summary }];
    }) : [];
    const steps = stepViews.map(step => step.summary);
    const outcome = typeof evidence?.outcome === 'string' && /^[\w-]{1,60}$/u.test(evidence.outcome)
      ? evidence.outcome : undefined;
    const localId = typeof evidence?.localId === 'number' && Number.isSafeInteger(evidence.localId)
      ? evidence.localId : undefined;
    const requestId = typeof evidence?.requestId === 'string' && /^[a-zA-Z0-9_-]{8,48}$/.test(evidence.requestId)
      ? evidence.requestId : undefined;
    const terminal = { id, kind, phase, terminal: true, goalCompleted: false,
      evidence: { steps: stepViews.map(step => step.metadata),
        ...(requestId ? { requestId } : {}),
        ...(localId !== undefined ? { localId } : {}), ...(outcome ? { outcome } : {}) } };
    const speechVisibility = event.meta?.taskSpeechVisibility;
    const taskSpeech = event.type === 'minecraft.task' && kind === 'task'
      && (speechVisibility === 'silent' || speechVisibility === 'ambient');
    const taskSkills = taskSpeech && Array.isArray(event.meta?.taskSkills)
      ? event.meta.taskSkills.slice(0, 16).filter((skill): skill is string => typeof skill === 'string' && /^[a-z_]{1,40}$/u.test(skill))
      : [];
    const recoveryLesson = historicalLesson(event, seenLessons);
    const challenge = deathHistory(event);
    const failedTask = event.type === 'minecraft.task' && kind === 'task' && (phase === 'blocked' || phase === 'partial');
    const route = event.meta?.routeObstacle as Record<string, unknown> | undefined;
    const repeat = event.meta?.repeatFailure as Record<string, unknown> | undefined;
    const validRoute = failedTask && route && ['noStand','noSupport','sealed'].includes(String(route.code))
      && typeof route.reason === 'string' && !authenticationCommand.test(route.reason);
    const reviewRoute = validRoute && !event.meta?.recoveryLesson && offerRouteReview(seenLessons,event,String(route.code),id);
    const project = event.type === 'minecraft.task' && kind === 'task'
      ? projectReading(event.meta?.projectReceipt, id) : undefined;
    const context = {
      ...(project ? { project } : {}),
      ...(failedTask && obstacle && !reviewRoute && !recoveryLesson
        && !(repeat?.observation === 'unchanged' && repeat.attempts === 3)
        ? { obstacle } : {}),
      ...(recoveryLesson ? { recoveryLesson } : {}), ...(challenge ? { challenge } : {}),
      ...(validRoute ? { routeObstacle: { code: String(route.code), reason: bound(String(route.reason), 140),
        ...(reviewRoute ? { review: reviewHint } : {}) } } : {}),
      ...((failedTask || (repeat?.observation === 'unchanged' && repeat?.scope === 'target'))
        && repeat && typeof repeat.attempts === 'number' && Number.isSafeInteger(repeat.attempts)
        && repeat.attempts > 1 && ['unchanged','changed','unknown','unavailable'].includes(String(repeat.observation))
        ? { repeatFailure: { attempts: repeat.attempts, sameTarget: repeat.scope === 'target',
          observation: String(repeat.observation),
          ...(repeat.attempts === 3 && repeat.observation === 'unchanged' && !event.meta?.recoveryLesson && !reviewRoute
            ? { review: reviewHint } : {}) } } : {}),
    };
    return { type: EVIDENCE, text: JSON.stringify({ id, kind, phase, steps, ...(requestId ? { requestId } : {}), ...(outcome ? { outcome } : {}), ...context }),
      meta: { execution: terminal, ...context,
        ...(taskSpeech ? { taskPhase: phase, taskSpeechVisibility: speechVisibility,
          ...(taskSkills.length ? { taskSkills } : {}),
          ...(event.meta?.internalActionReceipt === true ? { internalActionReceipt: true } : {}) } : {}) },
      trigger: event.trigger ?? (phase === 'cancelled' || phase === 'superseded' ? 'piggyback' : 'flush') };
  }
  if (authenticationCommand.test(event.text)) return null;
  return { type: OBSERVATION, text: bound(event.text, 1000),
    trigger: event.trigger ?? 'debounce' as const };
}

export interface SceneAnchor {
  key: string;
  at: number;
  fullAt: number;
  parts: Record<string, string>;
}

/** Physical evidence for other worlds. No new model-visible snapshot text.
 * A delayed scene removal may have neither a fresh body nor a matching level. */
export function sceneFooting(facts: WorldRequestFacts | null | undefined, world: string, minSampleMs: number, now: number) {
  const sample = facts?.decisionStability;
  const footing = sample?.route?.footing;
  if (!sample || !footing || !world || sample.dimension !== world || facts?.world?.key !== world
      || !Number.isFinite(sample.sampledAtMs) || !Number.isFinite(now) || !Number.isFinite(minSampleMs)
      || sample.sampledAtMs < Math.max(minSampleMs, now - 1500) || sample.sampledAtMs > now
      || !['air', 'fluid', 'support'].includes(footing.kind)
      || !(footing.grounded === null || typeof footing.grounded === 'boolean')) return;
  return { sampledAtMs: sample.sampledAtMs, kind: footing.kind, grounded: footing.grounded };
}

export function currentSceneParts(facts: WorldRequestFacts | null, after: number): Record<string, string> | null {
  const sampledAt = facts?.decisionStability?.sampledAtMs ?? facts?.decision?.sampledAtMs;
  if (sampledAt === undefined || !Number.isFinite(sampledAt) || sampledAt < after) return null;
  const parts = facts?.parts?.filter(part => SCENE_PARTS.has(part.key) && part.text.trim()) ?? [];
  // Deliver a changed verified threshold ahead of lengthy descriptions. Keep
  // spans in the same order for downstream bounded snapshot consumers.
  const priority=(p:typeof parts[number])=>p.key==='goalMaterials'&&p.text.startsWith('当前已满足 ')?0:1;
  parts.sort((a,b)=>priority(a)-priority(b));
  const map: Record<string, string> = {};
  const partLimit = (key: string) =>
    key === 'rpgProgress' ? 500 : key === 'coBuild' ? 360 : key === 'construction' ? 380 : key === 'nativeRpg' ? 650
      : key === 'goals' ? 520 : key === 'goalMaterials' ? 380
        : key === 'guildState' || key === 'companions' ? 450
          : key === 'travelOptions' ? 420
            : key === 'explorationPulse' ? 360
              : key === 'visualSight' ? 220
              : key === 'currentTrial' ? 350
                : key === 'socialRoster' ? 280
                  : key === 'adventureGatherings' ? 260
                    : key === 'communication' ? 220
                      : key === 'messages' ? 200
                        : key === 'trialHistory' ? 180
                          : 240;
  for (const part of parts) {
    if (part.key === 'goals' && (/^目标:0 条/u.test(part.text) || authenticationCommand.test(part.text))) continue;
    const limit = partLimit(part.key);
    const normalizedText = part.text.replace(/\bmymc_([a-z][a-z0-9_]*)\b/gu, 'mc_$1');
    const text = part.key === 'goals'
      ? bound('登记意图，进度待核对，变化时用 mc_goal 订正。' + normalizedText, limit)
      : bound(normalizedText, limit);
    const prior = map[part.key];
    if (prior !== text) map[part.key] = prior ? bound(prior + '\n' + text, limit) : text;
  }
  return map;
}

export function currentScene(facts: WorldRequestFacts | null, after: number): string | null {
  const parts = currentSceneParts(facts, after);
  return parts && Object.keys(parts).length ? Object.values(parts).join('\n') : null;
}

/** Preserve the original measurement. Suppress timestamps and bounded jitter, never a phase,
 * identity, coordinate, proximity threshold, quantity or threat change. */
function sameSceneReading(key: string, a: string | undefined, b: string): boolean {
  const band = (n:number) => [2,4,6,8,12,16,24,32,48,64].find(x => n <= x) ?? Math.ceil(n/16)*16;
  if (!a || !['nativeRpg','guildState','companions','place','worker','queue','rpgProgress','coBuild'].includes(key)) return false;
  function stable(text: string): string {
    if (key === 'nativeRpg' || key === 'guildState' || key === 'companions') {
      text = text.replace(/(观测时间|采样|[a-z_.]+ )\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z/giu, '$1[采样]');
    }
    if (key === 'queue') text = text.replace(/(已跑|耗时)\s*\d+(?:\.\d+)?s/gu,'$1…');
    // Worker counters already exclude reads. Never suppress a real action increment.
    if ((key === 'companions' || key === 'place') && !/危险|受伤|敌对|濒死|爆炸|苦力怕|岩浆|攻击/u.test(text)) {
      if (key === 'companions' && text.startsWith('[伙伴当前观察；旧服务端采样不覆盖此项]\n')) {
        // A timestamp inside a quoted message is never an observation clock.
        // Only compare complete native observation records, keep the original
        // bytes for delivery and propagate any identity/LOS/vertical change.
        text = text.replace(/ 当前 (\{[^\r\n]*\})$/gmu, (line, json) => {
          try {
            const o=JSON.parse(json);
            if (o.source!=='entity-snapshot' || !Number.isSafeInteger(o.entityId)
              || typeof o.uuid!=='string' || typeof o.sampledAt!=='string'
              || !Number.isFinite(Date.parse(o.sampledAt)) || !Number.isFinite(o.distance) || o.distance<0) return line;
            return ' 当前 '+JSON.stringify({...o,sampledAt:'[采样]',distance:'≤'+band(o.distance)});
          } catch { return line; }
        });
      }
      text = text.replace(/(?<![-\d.])(\d+(?:\.\d+)?) 格(?=有|[，。；）])/gu, (_, n) => {
        const value = Number(n);
        return '≤' + band(value) + '格';
      });
    }
    return text;
  }
  return stable(a) === stable(b);
}

export function formatSceneUpdate(
  key: string,
  parts: Record<string, string>,
  previous: SceneAnchor | undefined,
  now: number,
  opts?: { forceFull?: boolean; fullIntervalMs?: number; onSegments?: (entries:[string,number][])=>void },
): { header: '[当前现场]' | '[当前现场·变化]'; text: string; next: SceneAnchor } | null {
  const fullIntervalMs = opts?.fullIntervalMs ?? 180_000;
  const removed = previous?.key === key ? Object.keys(previous.parts).filter(k => !(k in parts)) : [];
  if (!Object.keys(parts).length && !removed.length) return null;
  const expired = removed.length ? ['以下旧信息已失效，本次无读数：' + removed.join('、')] : [];
  const needFull = !previous || previous.key !== key || opts?.forceFull === true || now - previous.fullAt >= fullIntervalMs;
  const retired:[string,number][] = expired.map(value => ['expired',value.length]);
  if (needFull) {
    opts?.onSegments?.([...Object.entries(parts).map(([k,v]):[string,number]=>[k,v.length]),...retired]);
    return {
      header: '[当前现场]',
      text: [...Object.values(parts), ...expired].join('\n'),
      next: { key, at: now, fullAt: now, parts: { ...parts } },
    };
  }
  const changed: string[] = [...expired];
  const spans = [...retired];
  for (const [k, text] of Object.entries(parts)) {
    if (previous.parts[k] !== text && !sameSceneReading(k, previous.parts[k], text)) { changed.push(text); spans.push([k,text.length]); }
  }
  if (!changed.length) return null;
  opts?.onSegments?.(spans);
  return {
    header: '[当前现场·变化]',
    text: changed.join('\n'),
    next: { key, at: now, fullAt: previous.fullAt, parts: { ...parts } },
  };
}
