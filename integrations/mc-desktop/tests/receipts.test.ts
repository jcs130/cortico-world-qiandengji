import assert from 'node:assert/strict';
import test from 'node:test';
import type { EventEnvelope, EventRangeQuery, EventStoreReader } from 'cortico/core/types.ts';
import definition from '../src/index.ts';
import { findReceipt, listReceipts, normalizeReceipt } from '../src/receipts.ts';

const scope = 'mc:1234567890abcdef12345678';
const at = '2026-12-01T08:00:00.000Z';

function terminal(cursor = 42, meta: Record<string, unknown> = {}, patch: Partial<EventEnvelope> = {}): EventEnvelope {
  return {
    cursor, ts: at, source: 'mc-task-agent', type: 'mc-task-agent.evidence', origin: 'internal', senderKey: 'mc-task-agent',
    text: 'old raw text with /login private-placeholder',
    meta: {
      scope, bodyRun: 'run-one', scopeLabel: 'Test server', world: 'minecraft:overworld',
      execution: { id: 'run-one:1', kind: 'task', phase: 'blocked', terminal: true, goalCompleted: true,
        evidence: { steps: [
          { skill: 'goto', outcome: 'fail', reason: 'path-blocked', detail: '/login private-placeholder' },
          { skill: 'goto', outcome: 'unverified' },
        ] } },
      ...meta,
    },
    ...patch,
  };
}

function store(events: EventEnvelope[], last = 3000) {
  const queries: EventRangeQuery[] = [];
  return {
    queries,
    get: (cursor: number) => events.find(event => event.cursor === cursor),
    latestCursor: () => last,
    range(q: EventRangeQuery) {
      queries.push(q);
      return events.filter(event => event.source === q.source && event.cursor >= (q.fromCursor ?? 0)
        && event.cursor <= (q.toCursor ?? last)).slice(-Number(q.limit));
    },
    around: () => [],
    grep: () => [],
  } satisfies EventStoreReader & { queries: EventRangeQuery[] };
}

test('normalize only server-scoped native terminal facts and drop free-text or goal conclusions', () => {
  const receipt = normalizeReceipt(terminal());
  assert.deepEqual(receipt, {
    id: 'run-one:1', kind: 'task', phase: 'blocked', scope, scopeLabel: 'Test server', world: 'minecraft:overworld',
    bodyRun: 'run-one', cursor: 42, at, goalVerified: false,
    steps: [{ skill: 'goto', outcome: 'fail', reason: 'path-blocked' }],
  });
  assert.doesNotMatch(JSON.stringify(receipt), /private-placeholder/u);
  assert.equal(normalizeReceipt(terminal(42, {}, { source: 'desktop-pet' })), undefined);
  assert.equal(normalizeReceipt(terminal(42, {}, { type: 'mc-task-agent.chat' })), undefined);
  assert.equal(normalizeReceipt(terminal(42, { scope: 'fake' })), undefined);
  assert.equal(normalizeReceipt(terminal(42, { execution: { id: 'run-one:1', kind: 'task', phase: 'running' } })), undefined);
});

test('id lookup is bounded and leaves a missing terminal unknown; a cursor addresses exactly one event', () => {
  const archive = store([terminal(42), terminal(2990)]);
  assert.deepEqual(findReceipt(archive, 'missing'), { status: 'unknown' });
  assert.equal(findReceipt(archive, 'run-one:1').status, 'found');
  assert.deepEqual(archive.queries[0], { source: 'mc-task-agent', fromCursor: 953, toCursor: 3000, limit: 128 });
  assert.equal(findReceipt(archive, 'run-one:1', 42).receipt?.cursor, 42);
  assert.deepEqual(findReceipt(archive, 'different', 42), { status: 'unknown' });
  assert.equal(archive.queries.length, 2);
});

test('matching ids on different connections are ambiguous without an exact event reference', () => {
  const archive = store([terminal(2975), terminal(2990, { bodyRun: 'run-two' })]);
  assert.deepEqual(findReceipt(archive, 'run-one:1'), { status: 'ambiguous' });
  assert.equal(findReceipt(archive, 'run-one:1', 2990).receipt?.bodyRun, 'run-two');
});

test('panel deduplicates receipts without merging isolated run ids and limits the visible list', () => {
  const archive = store([
    ...Array.from({ length: 10 }, (_, i) => terminal(2960 + i, { bodyRun: 'run-' + i })),
    terminal(2988),
    terminal(2999),
  ]);
  const result = listReceipts(archive);
  assert.equal(result.length, 8);
  assert.equal(result[0].cursor, 2999);
  assert.equal(result.some(row => row.cursor === 2988), false);
  assert.equal(new Set(result.map(row => row.bodyRun)).size, 8);
});

test('extension defaults off and exposes only a read method with valid input', async () => {
  const archive = store([terminal(2990)]);
  const world = definition.create({ id: definition.id } as Parameters<typeof definition.create>[0]);
  const tool = world.tools()[0];
  const ctx = {} as Parameters<typeof tool.handler>[1];
  assert.deepEqual(definition.defaults(), { enabled: false });
  assert.deepEqual(tool.tags, ['read']);
  await world.start({ store: archive } as unknown as Parameters<typeof world.start>[0]);
  const panel = world.webUi!('zh').invoke!;
  const invalid = await tool.handler({ id: 'run-one:1', cursor: -1 }, ctx);
  assert.ok(typeof invalid !== 'string' && invalid.failed);
  const valid = await tool.handler({ id: 'run-one:1' }, ctx);
  assert.ok(typeof valid !== 'string' && JSON.parse(valid.text).status === 'found');
  assert.match(JSON.stringify(await panel('activity', 'list', [])), /run-one:1/u);
  await assert.rejects(() => panel('activity', 'delete', []), /Unknown/u);
  await world.stop();
  assert.deepEqual(await panel('activity', 'list', []), { receipts: [] });
});
