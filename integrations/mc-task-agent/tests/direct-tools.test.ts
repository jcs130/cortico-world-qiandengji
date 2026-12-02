import assert from 'node:assert/strict';
import test from 'node:test';
import { MINECRAFT_TOOL_DECLS } from 'agent-mc-world/extension';
import definition from '../src/index.ts';

const baseRequired = [
  'mc_analyze', 'mc_bag', 'mc_blocked', 'mc_blueprint', 'mc_blueprint_submit', 'mc_chat', 'mc_check', 'mc_command', 'mc_desktop_result', 'mc_do', 'mc_escape',
  'mc_goal', 'mc_help', 'mc_knowledge', 'mc_life', 'mc_map', 'mc_observe', 'mc_policy', 'mc_queue',
  'mc_review_view', 'mc_scout', 'mc_script', 'mc_stop', 'mc_svc', 'mc_tool_help', 'mc_view_map', 'mc_voice',
];

test('the World declares the union of direct gameplay and explicit Qiandengji pack tools', () => {
  const exposed = definition.describe?.tools ?? [];
  const names = exposed.map(tool => tool.name);
  for (const name of baseRequired) assert.ok(names.includes(name), name);
  for (const name of ['mc_cast', 'mc_combat_tactic', 'mc_guide', 'mc_maids', 'mc_query', 'mc_query_receipt', 'mc_skills', 'mc_window']) {
    assert.ok(names.includes(name), name);
  }
  assert.ok(names.every(name => name.startsWith('mc_')));
  assert.equal(exposed[0]?.name, 'mc_do');
  assert.equal(new Set(exposed.map(tool => tool.name)).size, exposed.length);
});

test('compact model-facing schemas retain structural signatures, with exact SDK help for dense gameplay', () => {
  // Descriptions, examples, and display annotations don't define validation.
  function structure(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(structure);
    if (value === null || typeof value !== 'object') return value;
    return Object.fromEntries(Object.entries(value).filter(([key]) => !['description', 'title', 'examples'].includes(key) && !key.startsWith('x-'))
      .map(([key, child]) => [key, structure(child)]));
  }
  const exposed = definition.describe?.tools ?? [];
  const exactHelp = exposed.find(tool => tool.name === 'mc_tool_help')!;
  assert.match(JSON.stringify(exactHelp.parameters), /"full"/);
  for (const sdk of MINECRAFT_TOOL_DECLS.filter(tool => baseRequired.includes(tool.name))) {
    const name = sdk.name;
    const mounted = exposed.find(tool => tool.name === name)!;
    assert.deepEqual(structure(mounted.parameters), structure(sdk.parameters), name);
  }
  for (const name of ['mc_do', 'mc_scout']) {
    const full = JSON.stringify(MINECRAFT_TOOL_DECLS.find(tool => tool.name === name)!.parameters).length;
    const compact = JSON.stringify(exposed.find(tool => tool.name === name)!.parameters).length;
    assert.ok(compact < full / 2, `${name}: ${compact} vs. ${full}`);
  }
  const activeDirect26 = new Set(baseRequired.filter(n => n !== 'mc_desktop_result'));
  const direct26Chars = exposed.filter(t => activeDirect26.has(t.name)).reduce((s, t) => s + JSON.stringify(t).length, 0);
  // The construction DSL adds a typed operation record to the existing catalog.
  assert.ok(direct26Chars < 48500, `Expected active 26 tools < 48500 chars, got ${direct26Chars}`);
  const description = (name: string) => exposed.find(tool => tool.name === name)?.description ?? '';
  assert.match(description('mc_escape'), /ONLY for getting genuinely unstuck/);
  assert.match(description('mc_goal'), /directly establish its milestone result/);
  assert.match(description('mc_voice'), /Not audience commentary, private chat or shout/);
  assert.match(description('mc_svc'), /No body lease/);
  assert.match(description('mc_tool_help'), /full:true returns that exact original schema node/);
});

test('a fresh World starts disabled with an empty custom connection and a compatible advanced profile field', () => {
  const options = definition.defaults();
  assert.equal(options.enabled, false);
  assert.equal(options.serverPreset, 'custom');
  assert.equal(options.serverAddress, '');
  assert.equal(options.username, '');
  assert.equal(options.clientConfig, '');
  assert.equal(options.presentationActivity, false);
  assert.equal(options.desktopInteraction, false);
  assert.equal(options.viewerPort, 0);
});

test('the compact construction catalog exposes both blueprint inputs and the exact review choices', () => {
  const exposed = definition.describe?.tools ?? [];
  const properties = (name: string) => (exposed.find(tool => tool.name === name)!.parameters as {
    properties: Record<string, { type: string; enum?: string[]; maxItems?: number; maxLength?: number }>;
  }).properties;
  const submitTool = exposed.find(tool => tool.name === 'mc_blueprint_submit')!;
  const viewTool = exposed.find(tool => tool.name === 'mc_review_view')!;
  assert.ok(JSON.stringify(submitTool.parameters).length < 2700);
  assert.ok(JSON.stringify(viewTool.parameters).length < 275);
  assert.match(viewTool.description, /Overview needs a viewer restricted to seen terrain/);
  const submit = properties('mc_blueprint_submit');
  assert.equal(submit.ops.type, 'array');
  assert.equal(submit.ops.maxItems, 256);
  assert.equal(submit.palette.type, 'array');
  assert.equal(submit.layers.type, 'array');
  assert.deepEqual(submit.fill_default.enum, ['air', 'structure_void']);
  const camera = properties('mc_review_view');
  assert.deepEqual(camera.mode.enum, ['first', 'third', 'overview']);
  assert.deepEqual(camera.purpose.enum, ['general', 'build_critique']);
  assert.equal(camera.focus.maxLength, 200);
  assert.equal(camera.force_image.type, 'boolean');
});
