import { MINECRAFT_TOOL_DECLS, minecraftLifeTool } from 'agent-mc-world/extension';
import { compactToolSchema } from 'agent-mc-world/client';

export const communicationNames = new Set(['mc_chat', 'mc_voice', 'mc_svc']);
export const independentNames = new Set([...communicationNames, 'mc_analyze', 'mc_review_view', 'mc_blueprint_submit']);

// Preserve the direct game's names and SDK schemas. The remaining SDK tools
// are available to SDK and MCP consumers without filling this World prefix.
const directNames = [
  'mc_do', 'mc_scout', 'mc_policy', 'mc_goal', 'mc_map', 'mc_blueprint', 'mc_check',
  'mc_view_map', 'mc_bag', 'mc_queue', 'mc_blocked', 'mc_stop', 'mc_escape',
  'mc_svc', 'mc_voice', 'mc_chat', 'mc_knowledge', 'mc_command', 'mc_observe',
  'mc_script', 'mc_help', 'mc_tool_help', 'mc_review_view', 'mc_analyze', 'mc_blueprint_submit',
] as const;

export const worldTools = [
  ...directNames.map(name => {
    const tool = MINECRAFT_TOOL_DECLS.find(declaration => declaration.name === name);
    if (!tool) throw new Error(`Shared Minecraft SDK is missing the ${name} declaration.`);
    return tool;
  }),
  minecraftLifeTool(),
].map(({ name, description, parameters, tags, barrierAfter, interruptible, endsTurn }) => {
  const documented = description.replaceAll('minecraft.task event', 'mc-task-agent.evidence event')
    .replaceAll('minecraft.analysis', 'mc-task-agent.analysis');
  // Move repeated annotations behind shared SDK help. Inline structural
  // constraints and top-level parameter instructions remain in the prefix.
  const projected = compactToolSchema({ name, description: documented }, parameters, {
    helpTool: 'mc_tool_help', descriptionChars: 1200, parameterChars: 5000,
    collapseProperties: Infinity, nestedCollapseProperties: Infinity,
  });
  return { name, description: projected.description, parameters: projected.schema as typeof parameters,
    tags, barrierAfter, interruptible, endsTurn };
});
