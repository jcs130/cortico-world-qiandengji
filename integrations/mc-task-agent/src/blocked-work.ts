import * as sdk from 'agent-mc-world/client';
import type { EventEnvelope, WorldRequestFacts } from 'agent-mc-world/client';

/** Optional on older SDKs. The SDK owns aggregation, stages, deduplication
 * and evidence rules. This adapter only binds scope and renders a short cue. */
export function blockedWorkProjection() {
  type Feedback = { reset(): void; sample(scope: string, receipt: NonNullable<EventEnvelope['execution']>,
    at: number, now: number): { skill: string; reason: string; attempts: number; stage: 'inspect'|'replan'|'wait' } | undefined };
  const factory = (sdk as typeof sdk & { BlockedWorkFeedback?: new () => Feedback }).BlockedWorkFeedback;
  const feedback = factory && new factory();
  // The model may have just seen the same advice before a short successful
  // detour. Coalesce only its presentation, never the SDK evidence or stages.
  const shown = new Map<string, number>();
  const reset = () => { feedback?.reset(); shown.clear(); };
  return {
    reset,
    describe(event: EventEnvelope, facts: WorldRequestFacts | null | undefined, now: number) {
      if (!feedback || !event.execution?.terminal || event.type !== 'minecraft.task'
          || event.contextDelivery === 'archive-only' || event.meta?.workerOwnedExecution || event.meta?.priorMap) return;
      const world = facts?.world;
      if (!world?.key || world.key === '*') { reset(); return; }
      const work = sdk.currentIdleWork(facts ?? null, now);
      const plan = work && 'intention' in work ? work.intention as {id: string; revision: number} | undefined : undefined;
      const scope = JSON.stringify([event.run, world.key, world.uuid, world.instanceId, world.revision,
        work?.goal?.slot, work?.goal?.revision, plan?.id, plan?.revision]);
      const cue = feedback.sample(scope, event.execution, Date.parse(event.ts), now);
      if (!cue) return;
      const key = JSON.stringify([scope, cue.skill, cue.reason, cue.stage]);
      if ((shown.get(key) ?? -Infinity) > now) return;
      shown.delete(key);
      shown.set(key, now + 60_000);
      if (shown.size > 24) shown.delete(shown.keys().next().value!);
      const next = cue.stage === 'inspect' ? '先核对当前条件、可见目标或可达入口，避免照原参数再试。'
        : cue.stage === 'replan' ? '保留目的，改选可行的路线、材料来源或前置步骤。'
        : '可记下阻碍，先推进另一项能收尾的事，有新证据再回来。';
      return cue.skill + ' 同类受阻 ' + cue.attempts + ' 次（' + cue.reason + '，可能是不同目标）。' + next;
    },
  };
}
