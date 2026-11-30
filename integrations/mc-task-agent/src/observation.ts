import type { EventEnvelope, WorldRequestFacts } from 'agent-mc-world/client';

export const OBSERVATION = 'mc-task-agent.observation';
export const SNAPSHOT = 'mc-task-agent.snapshot';
export const EVIDENCE = 'mc-task-agent.evidence';

const OBSERVATIONS = new Set([
  'minecraft.event', 'minecraft.world', 'minecraft.enter', 'minecraft.leave', 'minecraft.task',
]);
const SCENE_PARTS = new Set(['place', 'clock', 'body', 'life', 'queue']);

function bound(text: string, max: number): string {
  return text.length > max ? text.slice(0, max - 1) + '…' : text;
}

export function minecraftObservation(event: EventEnvelope) {
  if (!OBSERVATIONS.has(event.type) || event.contextDelivery === 'archive-only' || !event.text.trim()) return null;
  if (event.execution) {
    if (!event.execution.terminal) return null;
    // The goal's async result wakes the host. Native substeps are supporting
    // evidence, so they travel with another batch instead of waking it again.
    const { id, kind, phase, evidence } = event.execution;
    const steps = Array.isArray(evidence?.steps) ? evidence.steps.slice(0, 8).flatMap(step =>
      typeof step?.skill === 'string' && /^[a-z_]+$/u.test(step.skill) && typeof step.outcome === 'string'
        ? [{ skill: step.skill, outcome: bound(step.outcome, 32) }] : []) : [];
    return { type: EVIDENCE, text: JSON.stringify({ id, kind, phase, steps }),
      trigger: 'piggyback' as const };
  }
  return { type: OBSERVATION, text: bound(event.text, 1000),
    trigger: event.trigger ?? 'debounce' as const };
}

export function currentScene(facts: WorldRequestFacts | null, after: number): string | null {
  const sampledAt = facts?.decisionStability?.sampledAtMs ?? facts?.decision?.sampledAtMs;
  if (sampledAt === undefined || !Number.isFinite(sampledAt) || sampledAt < after) return null;
  const parts = facts?.parts?.filter(part => SCENE_PARTS.has(part.key) && part.text.trim()) ?? [];
  if (!parts.length) return null;
  return parts.map(part => bound(part.text, 240)).join('\n');
}
