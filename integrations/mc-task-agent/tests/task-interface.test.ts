import assert from 'node:assert/strict';
import test from 'node:test';
import definition from '../src/index.ts';

test('fresh goal schema cannot solicit a caller-invented id, run or scope', () => {
  const start = definition.describe?.tools.find(tool => tool.name === 'mc_task_agent');
  assert.ok(start);
  assert.deepEqual(start.parameters.required, ['goal']);
  assert.deepEqual(Object.keys(start.parameters.properties ?? {}), ['goal']);
  assert.equal(start.parameters.additionalProperties, false);
});

test('control schema accepts only status and cancel with an entire receipt', () => {
  const control = definition.describe?.tools.find(tool => tool.name === 'mc_task_control');
  assert.ok(control);
  assert.deepEqual(control.parameters.required, ['action', 'id', 'run', 'scope']);
  const properties = control.parameters.properties as Record<string, { enum: string[] }>;
  assert.deepEqual(properties.action.enum, ['status', 'cancel']);
  assert.equal(control.parameters.additionalProperties, false);
});
