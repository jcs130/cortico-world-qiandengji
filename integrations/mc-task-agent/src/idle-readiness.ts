import type { WorldRequestFacts } from 'agent-mc-world/client';

// The pinned SDK predates afterBlock. Only the SDK can attest that an
// actionable goal still exists and no later progress superseded the failure.
type IdleFacts = WorldRequestFacts & {
  readiness?: {
    at: number;
    afterBlock?: { slot: number; at: number };
    pausedGoalsOnly?: boolean; blockedGoalsOnly?: readonly number[]; collaboration?: unknown;
    submerged?: unknown; escaping?: boolean; engaging?: string; commandBusy?: boolean;
    windowId?: number; meal?: unknown;
  };
};

export interface RecentBlock {
  id: string;
  at: number;
  lateCues: number;
}

/** Gate the existing readiness poll, never start another timer or dispatch an action. */
export function blockedIdleDecision(facts: IdleFacts | null | undefined, block: RecentBlock) {
  const native = facts?.performanceActivity, work = facts?.idleWork;
  if (native?.mode !== 'idle' || work?.sampledAtMs !== native.observedAt || !work.goal
    || ('parked' in work && work.parked) || ('meal' in work && work.meal)) return;
  const ready = facts?.readiness, queue = facts?.liveQueue;
  if (ready && (ready.at !== native.observedAt || ready.collaboration || ready.pausedGoalsOnly
    || ready.blockedGoalsOnly?.length || ready.submerged || ready.escaping || ready.engaging
    || ready.commandBusy || ready.windowId != null || ready.meal)) return;
  if (queue && (queue.observedAt !== native.observedAt || queue.hold || queue.running || queue.waiting?.length !== 0)) return;
  const prior = ready?.afterBlock;
  // The task is indexed before the event is emitted. Allow one poll of
  // delivery skew, without associating arbitrary old failures with this goal.
  const due = block.lateCues === 0 ? 120_000 : 240_000;
  const late = block.lateCues < 2 && !!queue && !!prior && prior.slot === work.goal.slot
    && block.at >= prior.at && block.at - prior.at <= 5_000 && native.observedAt - block.at >= due;
  return { late };
}
