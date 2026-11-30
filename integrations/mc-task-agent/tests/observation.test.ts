import assert from 'node:assert/strict';
import test from 'node:test';
import type { EventEnvelope } from 'agent-mc-world/client';
import { currentScene, EVIDENCE, minecraftObservation, OBSERVATION } from '../src/observation.ts';

const now = '2026-11-30T06:00:00.000Z';
function event(type: string, extra: Partial<EventEnvelope> = {}): EventEnvelope {
  return { type, ts: now, source: 'minecraft', origin: 'external', cursor: 1, run: 'current',
    text: 'Scene cue.', contextDelivery: 'deliver', ...extra };
}

test('native day and threat cues preserve the decision wake; routine deltas piggyback', () => {
  assert.deepEqual(minecraftObservation(event('minecraft.event', { text: 'The sun set.', trigger: 'flush' })),
    { type: OBSERVATION, text: 'The sun set.', trigger: 'flush' });
  assert.equal(minecraftObservation(event('minecraft.world', { trigger: 'piggyback' }))?.trigger, 'piggyback');
  assert.equal(minecraftObservation(event('minecraft.enter'))?.trigger, 'debounce');
  assert.equal(minecraftObservation(event('minecraft.event', { text: 'x'.repeat(1600) }))?.text.length, 1000);
});

test('archived, private transport and high-frequency progress stay out of the observation bridge', () => {
  assert.equal(minecraftObservation(event('minecraft.event', { contextDelivery: 'archive-only' })), null);
  for (const type of ['minecraft.chat', 'minecraft.voice', 'minecraft.task.progress', 'minecraft.memory']) {
    assert.equal(minecraftObservation(event(type)), null);
  }
});

test('direct native action terminals retain the original wake and omit raw commands', () => {
  const execution: NonNullable<EventEnvelope['execution']> = {
    kind: 'task', id: 'run:7', phase: 'completed', terminal: true, goalCompleted: false,
    evidence: { steps: [{ skill: 'chat', outcome: 'ok', detail: { text: 'private contents' } }], receipt: 'Old raw text' },
  };
  const result = minecraftObservation(event('minecraft.task', { execution, text: 'Raw command or private text.', trigger: 'flush' }));
  assert.deepEqual(result, { type: EVIDENCE,
    text: JSON.stringify({ id: 'run:7', kind: 'task', phase: 'completed', steps: [{ skill: 'chat', outcome: 'ok' }] }),
    trigger: 'flush' });
  assert.equal(minecraftObservation(event('minecraft.task', { execution: { ...execution, terminal: false } })), null);
  assert.equal(minecraftObservation(event('minecraft.task', { text: 'Body recovered.', trigger: 'flush' }))?.trigger, 'flush');
  assert.equal(minecraftObservation(event('minecraft.task', { trigger: 'piggyback', execution: { ...execution, phase: 'cancelled' } }))?.trigger, 'piggyback');
  assert.equal(minecraftObservation(event('minecraft.event', { text: '/login synthetic-test-secret' })), null);
  const blocked = minecraftObservation(event('minecraft.task', { execution: {
    ...execution, phase: 'blocked', evidence: { steps: [{ skill: 'goto', outcome: 'blocked', decision: { reason: 'no_route' },
      detail: { text: 'x'.repeat(240) } }] },
  } }));
  assert.equal(blocked?.trigger, 'flush');
  assert.equal(JSON.parse(blocked?.text ?? '{}').steps[0].reason, 'no_route');
  assert.equal(JSON.parse(blocked?.text ?? '{}').steps[0].detail.length, 120);
});

test('the current scene uses bounded present-tense facts and leaves historical notes to their own tools', () => {
  const nowMs = Date.parse(now);
  assert.equal(currentScene(null, nowMs), null);
  const scene = { text: 'everything', snapshotTypes: [], decision: { sampledAtMs: nowMs, state: {} }, parts: [
    { key: 'lastTask', text: 'old receipt' }, { key: 'place', text: 'fresh position' },
    { key: 'carriedInventory', text: 'complete backpack' }, { key: 'body', text: 'fresh vitals' },
  ] };
  assert.equal(currentScene(scene, nowMs), 'fresh position\nfresh vitals');
  assert.equal(currentScene(scene, nowMs + 1), null, 'Earlier daylight readings cannot follow a new night cue');
});
