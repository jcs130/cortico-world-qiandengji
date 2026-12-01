import type { EventEnvelope, EventStoreReader } from 'cortico/core/types.ts';

const WORLD = 'mc-task-agent';
const TERMINAL = 'mc-task-agent.evidence';
const PHASES = ['completed', 'partial', 'blocked', 'cancelled', 'superseded', 'rejected'] as const;
const OUTCOMES = ['ok', 'noop', 'partial', 'fail', 'skip', 'cut'] as const;
const ACTION_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u;
const SCOPE = /^mc:[a-f0-9]{24}$/u;
const TOKEN = /^[A-Za-z0-9_./:-]{1,96}$/u;
const REASON = /^[A-Za-z0-9_-]{1,60}$/u;

type Phase = typeof PHASES[number];
type Outcome = typeof OUTCOMES[number];

export interface Receipt {
  id: string;
  kind: 'task' | 'method';
  phase: Phase;
  scope: string;
  scopeLabel: string;
  world?: string;
  bodyRun: string;
  cursor: number;
  at: string;
  goalVerified: false;
  steps: Array<{ skill: string; outcome: Outcome; reason?: string }>;
}

const record = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;

function oneOf<T extends string>(values: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && (values as readonly string[]).includes(value);
}

export function validActionId(value: unknown): value is string {
  return typeof value === 'string' && ACTION_ID.test(value);
}

export function normalizeReceipt(event: EventEnvelope): Receipt | undefined {
  if (event.source !== WORLD || event.type !== TERMINAL || !Number.isSafeInteger(event.cursor)
    || event.cursor < 1 || !Number.isFinite(Date.parse(event.ts))) return;
  const meta = event.meta;
  const execution = record(meta?.execution);
  if (!execution || !meta || execution.terminal !== true || !validActionId(execution.id)
    || (execution.kind !== 'task' && execution.kind !== 'method') || !oneOf(PHASES, execution.phase)
    || typeof meta.scope !== 'string' || !SCOPE.test(meta.scope)
    || typeof meta.bodyRun !== 'string' || !TOKEN.test(meta.bodyRun)) return;
  const scopeLabel = typeof meta.scopeLabel === 'string' && meta.scopeLabel.trim()
    && meta.scopeLabel.length <= 64 && !/[\u0000-\u001f\u007f]/u.test(meta.scopeLabel)
    ? meta.scopeLabel : 'Minecraft';
  const evidence = record(execution.evidence);
  const steps = Array.isArray(evidence?.steps) ? evidence.steps.slice(0, 8).flatMap(value => {
    const step = record(value);
    if (!step || typeof step.skill !== 'string' || !/^[a-z_]{1,48}$/u.test(step.skill)
      || !oneOf(OUTCOMES, step.outcome)) return [];
    return [{ skill: step.skill, outcome: step.outcome,
      ...(typeof step.reason === 'string' && REASON.test(step.reason) ? { reason: step.reason } : {}),
    }];
  }) : [];
  return {
    id: execution.id, kind: execution.kind, phase: execution.phase, scope: meta.scope, scopeLabel,
    ...(typeof meta.world === 'string' && TOKEN.test(meta.world) ? { world: meta.world } : {}),
    bodyRun: meta.bodyRun, cursor: event.cursor, at: event.ts, goalVerified: false, steps,
  };
}

function recentReceipts(store: EventStoreReader): Receipt[] {
  const latest = store.latestCursor();
  if (!Number.isSafeInteger(latest) || latest < 1) return [];
  const rows = store.range({ source: WORLD, fromCursor: Math.max(1, latest - 2047), toCursor: latest, limit: 128 });
  return rows.flatMap(event => normalizeReceipt(event) ?? []).sort((a, b) => b.cursor - a.cursor);
}

const identity = (receipt: Receipt) => JSON.stringify([receipt.scope, receipt.bodyRun, receipt.kind, receipt.id]);

export function listReceipts(store: EventStoreReader, scope: string): Receipt[] {
  const distinct = new Map<string, Receipt>();
  for (const row of recentReceipts(store)) {
    if (row.scope !== scope) continue;
    const key = identity(row);
    if (!distinct.has(key)) distinct.set(key, row);
    if (distinct.size >= 8) break;
  }
  return [...distinct.values()];
}

export function findReceipt(store: EventStoreReader, scope: string, id: string, cursor?: number) {
  if (cursor !== undefined) {
    const event = store.get(cursor);
    const receipt = event && normalizeReceipt(event);
    return receipt?.id === id && receipt.scope === scope ? { status: 'found', receipt } : { status: 'unknown' };
  }

  const matches = recentReceipts(store).filter(receipt => receipt.id === id && receipt.scope === scope);
  const [receipt] = matches;
  if (!receipt) return { status: 'unknown' };
  if (matches.some(row => identity(row) !== identity(receipt))) return { status: 'ambiguous' };
  return { status: 'found', receipt };
}
