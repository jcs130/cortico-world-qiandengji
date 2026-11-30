import assert from 'node:assert/strict';
import test from 'node:test';
import { MINECRAFT_TOOL_DECLS } from 'agent-mc-world/extension';
import definition from '../src/index.ts';

test('the World exposes the stock gameplay subset and the existing communication tools', () => {
  const exposed = definition.describe?.tools ?? [];
  assert.deepEqual(exposed.map(tool => tool.name).sort(), [
    'mc_bag', 'mc_blocked', 'mc_blueprint', 'mc_chat', 'mc_check', 'mc_do', 'mc_goal', 'mc_map',
    'mc_policy', 'mc_queue', 'mc_scout', 'mc_stop', 'mc_svc', 'mc_view_map', 'mc_voice',
  ]);
  for (const tool of exposed) {
    const native = MINECRAFT_TOOL_DECLS.find(candidate => candidate.name === tool.name);
    if (native) assert.equal(tool.parameters, native.parameters, tool.name);
  }
});

test('the World needs a client profile and no model credentials', () => {
  assert.deepEqual(definition.defaults(), { enabled: false, clientConfig: '', scopeLabel: '' });
});
