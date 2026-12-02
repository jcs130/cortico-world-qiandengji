import { MINECRAFT_TOOL_DECLS, minecraftLifeTool } from 'agent-mc-world/extension';
import { compactToolSchema, MINECRAFT_CHOICE_DECL } from 'agent-mc-world/client';
import { MYMC_TOOL_DECLS } from '#qiandengji';
import { SERVER_TOOLS } from '#qiandengji/engine';
import { publicPackName } from './server-pack.ts';

export const communicationNames = new Set(['mc_chat', 'mc_voice', 'mc_svc']);
export const independentNames = new Set([...communicationNames, 'mc_memory', 'mc_options', 'mc_analyze', 'mc_review_view', 'mc_blueprint_submit', 'mc_guide', 'mc_query', 'mc_query_receipt', 'mc_skills', 'mc_messages']);
export const worldChoice = MINECRAFT_CHOICE_DECL;

// Preserve the direct game's names and SDK schemas. The remaining SDK tools
// are available to SDK and MCP consumers without filling this World prefix.
const directNames = [
  'mc_do', 'mc_scout', 'mc_policy', 'mc_goal', 'mc_map', 'mc_blueprint', 'mc_check',
  'mc_view_map', 'mc_bag', 'mc_queue', 'mc_blocked', 'mc_stop', 'mc_escape',
  'mc_svc', 'mc_voice', 'mc_chat', 'mc_knowledge', 'mc_memory', 'mc_options', 'mc_command', 'mc_observe',
  'mc_script', 'mc_help', 'mc_tool_help', 'mc_review_view', 'mc_analyze', 'mc_blueprint_submit',
] as const;

// Keep the rules for body control, goal evidence and voice routing readable on
// the first call. The help tool also needs to describe how to expand a schema.
const detailedToolNames = new Set([
  'mc_do', 'mc_observe', 'mc_script', 'mc_bag', 'mc_queue', 'mc_stop', 'mc_escape',
  'mc_goal', 'mc_svc', 'mc_voice', 'mc_tool_help',
]);

const discoveryDescriptions: Record<string, string> = {
  mc_knowledge: 'Search Minecraft references by query. source:all returns relevant skills, guides, scoped notes and saved methods. Read a result by ID for details.',
  mc_memory: 'Search or update scoped game notes and inspect original experience receipts. Historical notes guide the next check; verify current facts in game.',
  mc_options: 'Discover a bounded shortlist of survival, vertical-access, exploration, or saved-method options by intent (food, equipment, travel, water, inventory, explore, method).',
  mc_help: 'Find Minecraft action skill manuals by skill, skills, or natural-language query. Empty arguments list the skill directory.',
};

export const worldTools = [
  ...directNames.map(name => {
    const tool = MINECRAFT_TOOL_DECLS.find(declaration => declaration.name === name);
    if (!tool) throw new Error(`Shared Minecraft SDK is missing the ${name} declaration.`);
    return tool;
  }),
  minecraftLifeTool(),
].map(({ name, description, parameters, tags, barrierAfter, interruptible, endsTurn }) => {
  const documented = (discoveryDescriptions[name] ?? description).replaceAll('minecraft.task event', 'mc-task-agent.evidence event')
    .replaceAll('minecraft.analysis', 'mc-task-agent.analysis');
  // Move repeated annotations behind shared SDK help. Inline structural
  // constraints and top-level parameter instructions remain in the prefix.
  const limits = detailedToolNames.has(name)
    ? { descriptionChars: 600, parameterChars: 350 }
    : { descriptionChars: 240, parameterChars: 120 };
  const projected = compactToolSchema({ name, description: documented }, parameters, {
    helpTool: 'mc_tool_help', ...limits,
    collapseProperties: Infinity, nestedCollapseProperties: Infinity,
  });
  return { name, description: projected.description, parameters: projected.schema as typeof parameters,
    tags, barrierAfter, interruptible, endsTurn };
});
// Extra tools come from the mounted server pack's declarations. They are
// advertised by the extension, and selected at runtime only for this body.
const qiandengjiNames = new Set([
  'mymc_cast', 'mymc_combat_tactic', 'mymc_flight_plan', 'mymc_guide', 'mymc_maids', 'mymc_messages',
  'mymc_photo', 'mymc_query', 'mymc_query_receipt', 'mymc_railway', 'mymc_skills', 'mymc_task_action',
  'mymc_visual', 'mymc_window',
]);
const nativeDeclarations = [...MYMC_TOOL_DECLS];
for (const tool of SERVER_TOOLS) {
  const name = tool.name.replace(/^mc_/u, 'mymc_');
  if (!nativeDeclarations.some(declaration => declaration.name === name)) nativeDeclarations.push({ ...tool, name });
}
export const qiandengjiTools = nativeDeclarations.filter(tool => qiandengjiNames.has(tool.name)).map(tool => {
  const name = publicPackName(tool.name);
  const describe = (text: string) => text.replace(/\bmymc_([a-z][a-z0-9_]*)\b/gu, 'mc_$1');
  const projected = compactToolSchema({ name, description: describe(tool.description) }, tool.parameters, {
    helpTool: 'mc_tool_help', descriptionChars: 240, parameterChars: 120,
    collapseProperties: Infinity, nestedCollapseProperties: Infinity,
  });
  // Keep literal enum/pattern values and examples within the schema intact.
  const { tags, barrierAfter, interruptible, endsTurn } = tool;
  return { name, description: projected.description, parameters: projected.schema as typeof tool.parameters,
    tags, barrierAfter, interruptible, endsTurn };
});
