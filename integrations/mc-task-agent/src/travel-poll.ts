import { createHash } from 'node:crypto';

type Dict = Record<string, unknown>;
function object(value: unknown): Dict | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Dict : undefined;
}

// The host compares *two* matching reads within one wake. A single observation,
// elapsed time, or an old receipt cannot establish that the body is advancing.
export function travelPoll(run: string, name: string, args: Dict, reply: {
  failed?: boolean; data?: unknown; meta?: unknown;
}, readQueue: () => unknown, now = Date.now()) {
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
      || !travel?.dimension || !Array.isArray(target) || ![2,3].includes(target.length)
      || !target.every(Number.isFinite) || !pos || typeof pos.x !== 'number' || typeof pos.z !== 'number'
      || !Array.isArray(queue.waiting)) return;
  const distance = Math.hypot(pos.x - target[0], pos.z - target[target.length - 1]);
  // Near arrival the next read may matter for final placement or recovery.
  if (!Number.isFinite(distance) || distance < 8) return;
  const key = createHash('sha256').update(JSON.stringify([run, active.id, active.stepIndex,
    travel.dimension, target, queue.waiting, fingerprint])).digest('hex');
  return { key, progress: -Math.floor(distance / 2) };
}
