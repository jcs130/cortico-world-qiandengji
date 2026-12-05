import type { EventEnvelope, WorldRequestFacts } from 'agent-mc-world/client';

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
const SCENE_PARTS = new Set(['place', 'clock', 'body', 'life', 'queue', 'explorationPulse']);
const EFFECT_CHANGE_KEYS = ['target', 'inventory', 'position', 'window'] as const;
const authenticationCommand = /\/(?:login|logon|l|register|reg|changepassword|authme)(?:\s|$)/iu;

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

function bound(text: string, max: number): string {
  return text.length > max ? text.slice(0, max - 1) + '…' : text;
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

export function minecraftObservation(event: EventEnvelope): Observation | null {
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
    return { type: SYSTEM, text: bound(event.text, 1000), trigger: 'piggyback' as const };
  }
  if (event.type === 'minecraft.analysis' && event.meta?.analysis && typeof event.meta.analysis === 'object') {
    const receipt = event.meta.analysis as Record<string, unknown>;
    return { type: ANALYSIS, text: bound(event.text, 1360), trigger: event.trigger ?? 'debounce' as const,
      meta: { analysis: { jobId: receipt.jobId, kind: receipt.kind, status: receipt.status } } };
  }
  if (event.type === 'minecraft.memory') {
    const mem = event.meta?.gamePlayerMemory as Record<string, unknown> | undefined;
    if (mem?.protocol === 'agent-mc/player-memory/v1' && mem.localOnly === true && mem.historical === true
      && mem.currentWorldVerified === false && Array.isArray(mem.entries) && mem.entries.length > 0) {
      return { type: MEMORY, text: bound(event.text, 1000), trigger: 'piggyback',
        meta: { gamePlayerMemory: mem } };
    }
    return null;
  }
  if (!OBSERVATIONS.has(event.type)) return null;
  if (event.execution) {
    if (!event.execution.terminal) return null;
    const { id, kind, phase, evidence } = event.execution;
    const stepViews = Array.isArray(evidence?.steps) ? evidence.steps.slice(0, 8).flatMap(step => {
      if (typeof step?.skill !== 'string' || !/^[a-z_]+$/u.test(step.skill) || typeof step.outcome !== 'string') return [];
      const summary = { skill: step.skill, outcome: bound(step.outcome, 32),
        ...(typeof step.decision?.reason === 'string' && /^[\w-]{1,60}$/u.test(step.decision.reason)
          ? { reason: step.decision.reason } : {}),
        ...(typeof step.detail?.text === 'string' && !/chat|say|command|voice/u.test(step.skill)
          && !authenticationCommand.test(step.detail.text)
          ? { detail: bound(step.detail.text, 120) } : {}),
      };
      const observedEffect = terminalEffect(step.observedEffect);
      return [{ summary, metadata: observedEffect ? { ...summary, observedEffect } : summary }];
    }) : [];
    const steps = stepViews.map(step => step.summary);
    const outcome = typeof evidence?.outcome === 'string' && /^[\w-]{1,60}$/u.test(evidence.outcome)
      ? evidence.outcome : undefined;
    const localId = typeof evidence?.localId === 'number' && Number.isSafeInteger(evidence.localId)
      ? evidence.localId : undefined;
    const terminal = { id, kind, phase, terminal: true, goalCompleted: false,
      evidence: { steps: stepViews.map(step => step.metadata),
        ...(localId !== undefined ? { localId } : {}), ...(outcome ? { outcome } : {}) } };
    return { type: EVIDENCE, text: JSON.stringify({ id, kind, phase, steps, ...(outcome ? { outcome } : {}) }),
      meta: { execution: terminal },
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

export function currentSceneParts(facts: WorldRequestFacts | null, after: number): Record<string, string> | null {
  const sampledAt = facts?.decisionStability?.sampledAtMs ?? facts?.decision?.sampledAtMs;
  if (sampledAt === undefined || !Number.isFinite(sampledAt) || sampledAt < after) return null;
  const parts = facts?.parts?.filter(part => SCENE_PARTS.has(part.key) && part.text.trim()) ?? [];
  const map: Record<string, string> = {};
  for (const part of parts) {
    const text = bound(part.text, 240);
    const prior = map[part.key];
    if (prior !== text) map[part.key] = prior ? bound(prior + '\n' + text, 240) : text;
  }
  return map;
}

export function currentScene(facts: WorldRequestFacts | null, after: number): string | null {
  const parts = currentSceneParts(facts, after);
  return parts && Object.keys(parts).length ? Object.values(parts).join('\n') : null;
}

export function formatSceneUpdate(
  key: string,
  parts: Record<string, string>,
  previous: SceneAnchor | undefined,
  now: number,
  opts?: { forceFull?: boolean; fullIntervalMs?: number },
): { header: '[当前现场]' | '[当前现场·变化]'; text: string; next: SceneAnchor } | null {
  const fullIntervalMs = opts?.fullIntervalMs ?? 180_000;
  const removed = previous?.key === key ? Object.keys(previous.parts).filter(k => !(k in parts)) : [];
  if (!Object.keys(parts).length && !removed.length) return null;
  const expired = removed.length ? ['以下旧信息已失效，本次无读数：' + removed.join('、')] : [];
  const needFull = !previous || previous.key !== key || opts?.forceFull === true || now - previous.fullAt >= fullIntervalMs;
  if (needFull) {
    return {
      header: '[当前现场]',
      text: [...Object.values(parts), ...expired].join('\n'),
      next: { key, at: now, fullAt: now, parts: { ...parts } },
    };
  }
  const changed: string[] = [...expired];
  for (const [k, text] of Object.entries(parts)) {
    if (previous.parts[k] !== text) changed.push(text);
  }
  if (!changed.length) return null;
  return {
    header: '[当前现场·变化]',
    text: changed.join('\n'),
    next: { key, at: now, fullAt: previous.fullAt, parts: { ...parts } },
  };
}
