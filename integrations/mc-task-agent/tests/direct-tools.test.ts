import assert from 'node:assert/strict';
import test from 'node:test';
import { explorationActions, MINECRAFT_TOOL_DECLS } from 'agent-mc-world/extension';
import * as minecraftClientNamespace from 'agent-mc-world/client';
import { compactToolSchema } from 'agent-mc-world/client';
import definition from '../src/index.ts';

import { windowActionError, worldTools, qiandengjiTools, outlines } from '../src/tools.ts';

const baseRequired = [
  'mc_analyze', 'mc_bag', 'mc_blocked', 'mc_blueprint', 'mc_blueprint_submit', 'mc_chat', 'mc_check', 'mc_command', 'mc_desktop_result', 'mc_do', 'mc_escape',
  'mc_goal', 'mc_help', 'mc_knowledge', 'mc_life', 'mc_map', 'mc_memory', 'mc_messages', 'mc_observe', 'mc_options', 'mc_policy', 'mc_queue',
  'mc_review_view', 'mc_scout', 'mc_script', 'mc_social', 'mc_stop', 'mc_svc', 'mc_tool_help', 'mc_view_map', 'mc_voice', 'mc_window',
];

test('non-Qiandengji worldTools include generic mc_messages/mc_window and exclude all Qiandengji-only RPG tools', () => {
  const genericNames = new Set(worldTools.map(t => t.name));
  assert.ok(genericNames.has('mc_messages'));
  assert.ok(genericNames.has('mc_window'));
  for (const rpgOnly of ['mc_cast', 'mc_co_build', 'mc_combat_tactic', 'mc_guide', 'mc_companions', 'mc_query', 'mc_query_receipt', 'mc_skills', 'mc_task_action']) {
    assert.ok(!genericNames.has(rpgOnly), `${rpgOnly} must NOT leak into generic non-Qiandengji worldTools`);
    assert.ok(qiandengjiTools.some(t => t.name === rpgOnly), `${rpgOnly} must remain in qiandengjiTools`);
  }
});

test('the World declares the union of direct gameplay and explicit Qiandengji pack tools', () => {
  const exposed = definition.describe?.tools ?? [];
  const names = exposed.map(tool => tool.name);
  for (const name of baseRequired) assert.ok(names.includes(name), name);
  for (const name of ['mc_cast', 'mc_co_build', 'mc_combat_tactic', 'mc_guide', 'mc_companions', 'mc_query', 'mc_query_receipt', 'mc_skills', 'mc_window']) {
    assert.ok(names.includes(name), name);
  }
  const journal = exposed.find(t => t.name === 'mc_query')!;
  const params = journal.parameters as { properties?: { query?: { enum?: string[] } }; anyOf?: unknown[] };
  assert.match(journal.description, /counts\.accepted/);
  assert.match(journal.description, /itemId and runId/);
  const hasHistory = params.properties?.query?.enum?.includes('journal.receipt') === true;
  assert.equal(journal.description.includes('journal.receipt'), hasHistory);
  if (hasHistory) {
    const branch = params.anyOf?.find(alt => JSON.stringify(alt).includes('journal.receipt'));
    assert.ok(branch, 'exact receipt query must keep its argument guard');
    type Pair = { minItems: number; maxItems: number; items: { pattern: string } };
    const pair = (branch as { properties: { arguments: Pair } }).properties.arguments;
    assert.equal(pair.minItems, 2);
    assert.equal(pair.maxItems, 2);
    assert.equal(new RegExp(pair.items.pattern).test('00000000'), false);
  }
  const skills = exposed.find(t => t.name === 'mc_skills')!;
  assert.match(skills.description, /^mc_skills \{"id":"flight"\}/);
  assert.match(skills.description, /mc_skills \{\}/);
  assert.equal(names.includes('mc_skill'), false);
  assert.ok(names.every(name => name.startsWith('mc_')));
  assert.equal(exposed[0]?.name, 'mc_do');
  const action = exposed.find(tool => tool.name === 'mc_do')!.parameters as {properties?:Record<string,unknown>};
  const source = MINECRAFT_TOOL_DECLS.find(tool => tool.name === 'mc_do')!.parameters as {properties?:Record<string,unknown>};
  assert.equal(Boolean(action.properties?.lessonRef), Boolean(source.properties?.lessonRef),
    'preserve explicit lesson attribution when supported by the installed SDK');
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
  function assertArraysHaveItems(node: unknown, path: string): void {
    if (Array.isArray(node)) { node.forEach((child, idx) => assertArraysHaveItems(child, `${path}[${idx}]`)); return; }
    if (node === null || typeof node !== 'object') return;
    const obj = node as Record<string, unknown>;
    if (obj.type === 'array') assert.ok(obj.items !== undefined, `${path} array missing items`);
    for (const [key, child] of Object.entries(obj)) assertArraysHaveItems(child, `${path}.${key}`);
  }
  for (const sdk of MINECRAFT_TOOL_DECLS.filter(tool => baseRequired.includes(tool.name))) {
    const name = sdk.name;
    const mounted = exposed.find(tool => tool.name === name)!;
    assertArraysHaveItems(mounted.parameters, name);
    if (name === 'mc_do') {
      const decorated = explorationActions(() => null, () => null, () => undefined)({
        ...sdk, handler: async () => ({ text: 'unused' }),
      });
      assert.deepEqual(structure(mounted.parameters), structure(decorated.parameters), name);
      const wire = mounted.parameters as {required?: string[], properties: Record<string, any>};
      assert.ok(!wire.required?.includes('steps'));
      assert.deepEqual(wire.properties.steps.items.required, ['skill']);
      assert.ok(wire.properties.explore.properties.direction.enum.includes('north'));
      assert.equal(wire.properties.explore.properties.distance.maximum, 256);
      assert.match(mounted.description, /standalone explore/);
      continue;
    }
    assert.deepEqual(structure(mounted.parameters), structure(sdk.parameters), name);
  }
  const withoutDescriptions = (value: unknown) => JSON.stringify(value, (key, field) => key === 'description' ? undefined : field);
  for (const [name, parameterChars] of [['mc_policy', 120], ['mc_observe', 350]] as const) {
    const sdk = MINECRAFT_TOOL_DECLS.find(tool => tool.name === name)!;
    const previous = compactToolSchema(sdk, sdk.parameters, {
      parameterChars, collapseProperties: Infinity, nestedCollapseProperties: Infinity,
    });
    const mounted = exposed.find(tool => tool.name === name)!;
    assert.equal(withoutDescriptions(mounted.parameters), withoutDescriptions(previous.schema), name);
  }
  for (const name of ['mc_do', 'mc_scout']) {
    const full = JSON.stringify(MINECRAFT_TOOL_DECLS.find(tool => tool.name === name)!.parameters).length;
    const compact = JSON.stringify(exposed.find(tool => tool.name === name)!.parameters).length;
    assert.ok(compact < full / 2, `${name}: ${compact} vs. ${full}`);
  }
  const previousTools = new Set(['mc_do', 'mc_scout', 'mc_observe', 'mc_script', 'mc_bag', 'mc_goal']);
  for (const name of previousTools) {
    const sdk = MINECRAFT_TOOL_DECLS.find(tool => tool.name === name)!;
    const previous = compactToolSchema(sdk, sdk.parameters, {
      descriptionChars: name === 'mc_scout' ? 240 : 600, parameterChars: name === 'mc_scout' ? 120 : 350,
      collapseProperties: Infinity, nestedCollapseProperties: Infinity,
    });
    const mounted = exposed.find(tool => tool.name === name)!;
    assert.ok(JSON.stringify(mounted.parameters).length <= JSON.stringify(previous.schema).length, name);
  }
  const activeDirect = new Set(baseRequired.filter(n => n !== 'mc_desktop_result'));
  const directChars = exposed.filter(t => activeDirect.has(t.name)).reduce((s, t) => s + JSON.stringify(t).length, 0);
  assert.ok(directChars < 56000, `Expected ${activeDirect.size} active tools < 56000 chars, got ${directChars}`);
  const packChars = exposed.filter(t => !activeDirect.has(t.name) && t.name !== 'mc_desktop_result' && t.name !== 'mc_choose')
    .reduce((s, t) => s + JSON.stringify(t).length, 0);
  assert.ok(packChars < 22000, `Expected Qiandengji pack tools < 22000 chars, got ${packChars}`);
  const description = (name: string) => exposed.find(tool => tool.name === name)?.description ?? '';
  assert.match(description('mc_escape'), /ONLY for getting genuinely unstuck/);
  assert.match(description('mc_goal'), /directly establish its milestone result/);
  assert.match(description('mc_goal'), /pause:slot to defer/);
  assert.match(description('mc_goal'), /Permanent cancellation only: drop/);
  assert.match(description('mc_goal'), /judgment only.*verify auto-advances/);
  // The engine decides which scoped receipt types this build can issue.
  assert.match(description('mc_goal'), /evidenceId only from this step’s receipt/);
  assert.doesNotMatch(description('mc_goal'), /evidenceId only [^.]*landmark/);
  assert.match(description('mc_voice'), /Not audience commentary, private chat or shout/);
  assert.match(description('mc_voice'), /sent不代表听到.*status.*requestId.*禁换ID重播/);
  assert.match(description('mc_bag'), /slots.*不传at.*storage.*at:.*历史记录不证明所有权或现存量.*mc_do.*use.*勿传open/);
  assert.match(description('mc_svc'), /No body lease/);
  assert.match(description('mc_tool_help'), /full:true returns the exact selected node in structured data/);
  assert.match(description('mc_blueprint_submit'), /mc_tool_help/);
  assert.match(description('mc_tool_help'), /mc_tool_help \{"name":"mc_goal","full":true\}/);
  assert.match(description('mc_do'), /No steps\[i\]\.queue\./);
  for (const tool of exposed) assert.ok(!tool.description.endsWith(`…（完整说明与参数：mc_tool_help {"name":"${tool.name}"}）`));
  const goalContract = exposed.find(t=>t.name==='mc_goal')!.parameters;
  assert.equal(description('mc_goal').includes('equipment(slot,item)'), JSON.stringify(goalContract).includes('"equipment"'));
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
  assert.equal(options.system1Endpoint, '');
  assert.equal(options.retrievalEmbeddingsEndpoint, '');
});

test('exposes mixed retrieval, structured memory, and exact method promotion in the compact catalog', () => {
  const tools = definition.describe?.tools ?? [];
  const params = (name: string) => JSON.stringify(tools.find(tool => tool.name === name)?.parameters);
  assert.match(params('mc_knowledge'), /"all"/u);
  for (const name of ['mc_help', 'mc_tool_help']) assert.match(params(name), /"query"/u);
  assert.match(params('mc_memory'), /"distill"/u);
  const memory = worldTools.find(tool => tool.name === 'mc_memory')!;
  assert.match(memory.description, /action:"remember".*kind, summary, content, source.*top level/u);
  assert.match(memory.description, /action:"revise".*id\+expectedRevision/u);
  assert.match(memory.description, /agent_note.*user_report.*hypothesis/u);
  assert.match(memory.description, /action:"revise".*(?:four|四项).*id\+expectedRevision/iu);
  assert.match(memory.description, /user_report.*speaker (?:AND|和) reference/u);
  const act=worldTools.find(tool=>tool.name==='mc_do')!;
  assert.match(act.description, /steps.*skill.*standalone explore.*顶层.*只传 at/u);
  const guide = (minecraftClientNamespace as {EXPLORATION_ACTION_OUTLINE?:string}).EXPLORATION_ACTION_OUTLINE;
  if (guide) {
    assert.ok(act.description.startsWith(guide));
    assert.ok(act.description.includes('{"explore":{"at":[12,34]}}'));
    assert.ok(act.description.includes('take:item+count（at、from互斥）或at+all:true'));
    assert.ok(!act.description.slice(guide.length).includes('standalone explore'));
  }
  if (MINECRAFT_TOOL_DECLS.find(t=>t.name==='mc_do')!.description.includes('harvest:block+at')) {
    for (const cue of ['harvest:block+at','grindstone:item','实体不写 at','anvil combine/repair:item+with']) {
      assert.ok(act.description.includes(cue), 'explore decorator must preserve SDK hint '+cue);
    }
  }
  assert.match(params('mc_script'), /"promote"/u);
  assert.match(params('mc_script'), /"candidates"/u);
  assert.equal(tools.filter(tool => tool.name === 'mc_choose').length, 1);
});

test('the compact construction catalog exposes both blueprint inputs and the exact review choices', () => {
  const exposed = definition.describe?.tools ?? [];
  const properties = (name: string) => (exposed.find(tool => tool.name === name)!.parameters as {
    properties: Record<string, { type: string; enum?: string[]; maxItems?: number; maxLength?: number }>;
  }).properties;
  const submitTool = exposed.find(tool => tool.name === 'mc_blueprint_submit')!;
  const viewTool = exposed.find(tool => tool.name === 'mc_review_view')!;
  assert.ok(JSON.stringify(submitTool.parameters).length < 2700);
  assert.ok(JSON.stringify(viewTool.parameters).length < 350);
  assert.match(viewTool.description, /overview for seen terrain/i);
  const submit = properties('mc_blueprint_submit');
  assert.equal(submit.ops.type, 'array');
  assert.equal(submit.ops.maxItems, 256);
  assert.equal(submit.palette.type, 'array');
  assert.equal(submit.layers.type, 'array');
  assert.deepEqual(submit.fill_default.enum, ['air', 'structure_void']);
  const camera = properties('mc_review_view');
  assert.deepEqual(camera.mode.enum, ['first', 'third', 'godview', 'overview', 'submap']);
  assert.deepEqual(camera.purpose.enum, ['general', 'build_critique', 'prebuild_review', 'structure_survey']);
  assert.equal(camera.focus.maxLength, 200);
  assert.equal(camera.force_image.type, 'boolean');
  assert.equal(camera.godview.type, 'object');
});

test('snapshot projection explains close and rejects pseudo-actions without touching the window', () => {
  const tool = worldTools.find(t => t.name === 'mc_window')!;
  assert.match(tool.description, /Read only.*menu_close/);
  for (const args of [{}, {bookPage: 2}, {action:'read'}]) assert.equal(windowActionError(args), undefined);
  const close = windowActionError({action:'close'});
  assert.ok(close?.failed);
  assert.match(close.text, /mc_do .*"skill":"menu_close"/);
  assert.ok(windowActionError({action:'click',slot:1})?.failed);
});

test('goal outlines disclose attempt resets only if the installed validator supports them',()=>{
  const native = worldTools.find(t=>t.name==='mc_goal')!;
  const outline = outlines.get('mc_goal')!;
  const asideOf = (value:unknown)=>(value as {properties:{aside?:{description?:string}}}).properties.aside;
  const sourceAside = asideOf(MINECRAFT_TOOL_DECLS.find(t=>t.name==='mc_goal')!.parameters);
  const shortAside = asideOf(outline.parameters);
  assert.equal(Boolean(shortAside),Boolean(sourceAside));
  if (sourceAside?.description) {
    assert.equal(shortAside?.description,sourceAside.description);
    assert.ok(!outline.validate({aside:{text:'check the route',next:'walk to the path'}}));
    assert.ok(outline.validate({aside:{text:'check the route',next:3}}));
  }
  if ('GOAL_PLAN_OUTLINE' in minecraftClientNamespace) {
    assert.match(outline.description,/\{"add":\{"text":.*?"verify":\{"source":"inventory"/);
    assert.match(outline.description,/"judgment":"/);
    assert.match(JSON.stringify(outline.parameters), /Keep text and plan inside add/);
    assert.notEqual(outline.description.indexOf(' Nested constraints and examples:'),-1);
  }
  const schema = (value:unknown)=>(value as {properties:{revise:{required:string[],properties?:Record<string,unknown>}}}).properties.revise;
  const src=schema(native.parameters);
  const visible=schema(outline.parameters);
  assert.ok(JSON.stringify(outline.parameters).length < JSON.stringify(native.parameters).length);
  if (!src.properties?.restartAttempt) {
    assert.doesNotMatch(outline.description,/restartAttempt/);
    assert.equal(visible.properties?.restartAttempt,undefined);
    return;
  }
  assert.match(outline.description,/restartAttempt:true/);
  assert.deepEqual(visible.required,src.required);
  for (const k of ['slot','target','expectedRevision','text','restartAttempt']) assert.deepEqual(visible.properties?.[k],src.properties[k]);
  assert.deepEqual(visible.properties?.plan,{...(src.properties.plan as object),items:{type:'object'}});
  const body={slot:1,expectedRevision:1,text:'fixture',target:'fixture',restartAttempt:true,plan:[{do:'inspect',judgment:'observed'}]};
  assert.ok(!outline.validate({revise:body}));
  assert.ok(outline.validate({revise:{...body,restartAttempt:7}}));
});

test('policy help and deferred discovery advertise only the installed fight modes', () => {
  const native = MINECRAFT_TOOL_DECLS.find(t => t.name === 'mc_policy')!;
  const modes = (native.parameters as { properties: { fight?: { enum: string[] } } }).properties.fight?.enum;
  const direct = worldTools.find(t => t.name === 'mc_policy')!;
  const deferred = outlines.get('mc_policy');
  assert.ok(deferred);
  for (const tool of [direct, deferred]) {
    assert.doesNotMatch(tool.description, /no fight key/i);
    if (modes?.length) assert.ok(tool.description.includes('fight:' + modes.join('|')));
    else assert.doesNotMatch(tool.description, /\bfight:/);
    assert.match(tool.description, /fleeHealth:0\.\.20/);
    assert.match(tool.description, /onHurt:/);
  }
});
