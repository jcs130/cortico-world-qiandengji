import assert from 'node:assert/strict';
import test from 'node:test';
import type { EventEnvelope, EventStoreReader } from 'cortico/core/types.ts';
import { desktopReceiptQuery, listReceipts } from '../src/desktop.ts';

const serverA = 'mc:1234567890abcdef12345678';
const serverB = 'mc:0123456789abcdef01234567';
const rows: EventEnvelope[] = [serverA, serverB].map((scope, i) => ({
  cursor: i + 1, ts: '2026-12-01T08:00:00Z', source: 'mc-task-agent', type: 'mc-task-agent.evidence',
  origin: 'internal', senderKey: 'mc-task-agent', text: 'not exposed',
  meta: { scope, bodyRun: 'run-one', execution: { id: 'same-id', kind: 'task', phase: 'completed', terminal: true } },
}));
const store: EventStoreReader = {
  get: cursor => rows.find(row => row.cursor === cursor),
  latestCursor: () => rows.length,
  range: () => rows,
  around: () => [],
  grep: () => [],
};

test('desktop results in the shared World use the active server scope, including exact cursors', async () => {
  let current = true;
  const tool = desktopReceiptQuery(store, serverA, () => current);
  const ctx = {} as Parameters<typeof tool.handler>[1];
  assert.deepEqual(listReceipts(store, serverA).map(row => row.cursor), [1]);
  assert.deepEqual(listReceipts(store, serverB).map(row => row.cursor), [2]);
  assert.deepEqual(await tool.handler({ id: 'same-id', cursor: 2 }, ctx), { text: '{"status":"unknown"}' });
  const result = await tool.handler({ id: 'same-id' }, ctx);
  assert.equal(typeof result === 'string' ? result : JSON.parse(result.text).receipt.scope, serverA);
  current = false;
  const stale = await tool.handler({ id: 'same-id', cursor: 1 }, ctx);
  assert.ok(typeof stale !== 'string' && stale.failed);
});
