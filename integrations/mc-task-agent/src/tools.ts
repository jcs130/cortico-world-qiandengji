import { isDeepStrictEqual } from 'node:util';
import { MESSAGE_TOOL, MINECRAFT_TOOL_DECLS, explorationActions, minecraftLifeTool } from 'agent-mc-world/extension';
import * as minecraftClient from 'agent-mc-world/client';
import { deferToolParameters, compactToolSchema, MINECRAFT_CHOICE_DECL, type CompactCatalogOptions } from 'agent-mc-world/client';
import { MYMC_TOOL_DECLS } from '#qiandengji';
import { QIANDENGJI_PACK_TOOLS, SERVER_TOOLS } from '#qiandengji/engine';
import { publicPackName } from './server-pack.ts';

export const communicationNames = new Set(['mc_chat', 'mc_voice', 'mc_svc']);
export const independentNames = new Set([
  'mc_practice',
  'mc_co_build',
  ...communicationNames, 'mc_worker', 'mc_server', 'mc_goal', 'mc_map', 'mc_memory', 'mc_options', 'mc_policy',
  'mc_social', 'mc_analyze', 'mc_review_view', 'mc_blueprint_submit', 'mc_guide', 'mc_query', 'mc_query_receipt',
  'mc_skills', 'mc_messages', 'mc_cast', 'mc_combat_tactic', 'mc_flight_plan', 'mc_railway', 'mc_photo', 'mc_visual',
  'mc_window',
]);
export const worldChoice = MINECRAFT_CHOICE_DECL;

export const serverControlTool = {
  name: 'mc_server',
  tags: ['act'] as const,
  description: 'List configured Minecraft servers or switch to another configured server on your own (each server keeps isolated world state, inventory, blueprints, and viewer). Use action:"list" to view available servers, or action:"switch" with server:"<id>" and a brief reason.',
  parameters: {
    type: 'object',
    additionalProperties: false,
    properties: {
      action: { type: 'string', enum: ['list', 'switch'], description: 'list = inspect configured servers; switch = disconnect current server and connect target server.' },
      server: { type: 'string', description: 'Target server profile ID from action:"list" (required when action:"switch").' },
      reason: { type: 'string', description: 'Brief first-person reason for switching servers (e.g. 想换去另一台服务器体验不同玩法).' },
    },
    required: ['action'],
  },
};

// Preserve the direct game's names and SDK schemas. The remaining SDK tools
// are available to SDK and MCP consumers without filling this World prefix.
const directNames = [
  'mc_do', 'mc_scout', 'mc_policy', 'mc_goal', 'mc_map', 'mc_blueprint', 'mc_check',
  'mc_view_map', 'mc_bag', 'mc_window', 'mc_queue', 'mc_blocked', 'mc_stop', 'mc_escape',
  'mc_svc', 'mc_voice', 'mc_chat', 'mc_knowledge', 'mc_memory', 'mc_social', 'mc_options', 'mc_command', 'mc_observe',
  'mc_script', 'mc_help', 'mc_tool_help', 'mc_review_view', 'mc_analyze', 'mc_blueprint_submit',
] as const;

// Keep the rules for body control, goal evidence and voice routing readable on
// the first call. The help tool also needs to describe how to expand a schema.
const detailedToolNames = new Set([
  'mc_do', 'mc_observe', 'mc_script', 'mc_bag', 'mc_queue', 'mc_stop', 'mc_escape',
  'mc_goal', 'mc_svc', 'mc_voice', 'mc_tool_help',
]);

type OutlineNode = {description?:string; type?:string; enum?:readonly unknown[]; anyOf?:readonly OutlineNode[]; properties?:Record<string,OutlineNode>; required?:string[]; items?:OutlineNode};
// Publish only choices actually available from the loaded SDK. Active engagement
// and reacting after taking damage are different settings.
const policySchema = MINECRAFT_TOOL_DECLS.find(tool => tool.name === 'mc_policy')?.parameters as OutlineNode | undefined;
const engagement = policySchema?.properties?.fight?.enum;
const engagementHint = engagement?.length ? 'fight:' + engagement.join('|') + '. ' : '';
const goalSchema = MINECRAFT_TOOL_DECLS.find(tool => tool.name === 'mc_goal')?.parameters as OutlineNode | undefined;
const revisionSchema = goalSchema?.properties?.revise;
const goalCheck = goalSchema?.properties?.add?.properties?.plan?.items?.properties?.verify;
const gearHint = goalCheck?.anyOf?.some(probe => probe.properties?.source?.enum?.includes('equipment'))
  ? ' Verify worn items with equipment(slot,item).' : '';
// The current SDK provides both standalone examples. Older releases only advertise direction.
const explorationGuide = (minecraftClient as {EXPLORATION_ACTION_OUTLINE?:string}).EXPLORATION_ACTION_OUTLINE;
const planGuide = (minecraftClient as {GOAL_PLAN_OUTLINE?:string}).GOAL_PLAN_OUTLINE;
const revisionHint = revisionSchema?.properties?.restartAttempt
  ? ' Verified new attempt only: revise same slot with target, restartAttempt:true and new plan. Progress resets.'
  : '';
const discoveryDescriptions: Record<string, string> = {
  // Reserve room for changing SDK contracts. Keep evidence boundaries and
  // retry instructions here so a provider never cuts them off mid-sentence.
  mc_bag: '只读，不动身体或队列。detail:"slots"查随身36格、手持与装备，不传at。item按名称筛选，requirements中required为总量、keep为预留。'
    + '仅detail:"storage"可带at:[x,y,z]查上次箱内存量。detail:"camp"列营地，加camp名查上次设施和库存，可带item、offset。'
    + '历史记录不证明所有权或现存量。现场开箱用mc_do steps:[{skill:"use",at:[x,y,z]}]，勿传open。windowSlot/pages仅用于detail:"book"。',
  mc_voice: 'Nearby players only. Not audience commentary, private chat or shout. {}查可用性和模式。{action:"speak",text,requestId?}发一句。'
    + '已认证的mcagent按服选音，限200 UTF-16单元，仅游戏。SVC本地合成≤30s。仅同步已确认的附近文字，禁改发公屏或私聊。'
    + 'live-and-game同音频另排直播。分查game/nearbyText/broadcast，sent不代表听到。超时用{action:"status",requestId}查原单，结果不明禁换ID重播。',
  mc_goal: 'One op. {} lists slots. add:{text,plan:[{do,verify|judgment}],target?,kind?}, revise:{slot,expectedRevision,text,plan,reason' + (revisionSchema?.required?.includes('reason') ? '' : '?') + '}, milestone:{slot,step,judgment}, step from 1, judgment only. verify auto-advances. evidenceId only from this step’s receipt. '
    + 'Verify must directly establish its milestone result. If stuck, adapt, block:{slot,reason,step?} or pause:slot to defer. Recheck to resume:slot. '
    + 'done:slot after all milestones. Permanent cancellation only: drop:{slot,expectedRevision,reason}. mc_tool_help: reopen, anchorSign, project fields.' + revisionHint + gearHint,
  mc_knowledge: 'source:all searches skills, guides, memories and methods. Details by ID.',
  mc_chat: 'Game text. {text} public, {text,to} private, {text,reply:true} same verified whisper. When mc_chat cooldown is shown, skip proactive public sends. Never retry or switch channels to bypass it. Movement continues.',
  mc_memory: 'action:"remember": kind, summary, content, source at top level. action:"revise" needs all four + id+expectedRevision. summary<=180, content<=6000. source:{"kind":"agent_note"} or user_report + speaker AND reference or hypothesis. topic only for help.',
  mc_social: 'View/edit contacts, aliases and notes.',
  mc_queue: 'Missing receipts only, read once per turn. {} summary, taskId for the original in this world, detail:"full" for latest. Wait for task events. Do not poll or resubmit.',
  mc_svc: 'Native SVC. {} handshake. After UDP auth upload(audio_handle,requestId?) PCM16 WAV 0.1–30s. songs lists vocals, perform(trackId,requestId) async, status/cancel by requestId. Speech takes priority. No body lease. sent only confirms UDP writes. Use mc_voice for speech.',
  mc_map: 'List/mark ≤24 landmarks (set:[{name,pos,kind(家/床/箱/工作站/危险区/资源点/门户/农田/地标),note,radius}], camp:{name,pos,radius}, drop, rename). Call {} to list.',
  mc_analyze: 'Async view/blueprint/battle/diagnose/script. status/cancel use original job_id.',
  mc_options: 'Read intent:inspire for varied activities, explore for frontiers, travel for access.',
  mc_help: 'Action manual for mc_do. {"skill":"use"} or {"skills":["eat","take"]} (max 4), or query alone. {} lists actions. For tool parameters use mc_tool_help with name.',
  mc_policy: engagementHint + 'onHurt:default|fight|flee|report|ignore. fleeHealth:0..20|default. posture, avoidBlocks/Mobs, noFight.',
  mc_messages: 'List, search or read scoped server/chat history.',
  mc_window: 'Read only. Close via mc_do menu_close.',
};

const denseCompactNames = new Set([
  'mc_do', 'mc_goal', 'mc_scout', 'mc_script', 'mc_policy',
  'mc_blueprint', 'mc_blueprint_submit', 'mc_observe', 'mc_memory',
  'mc_bag', 'mc_map', 'mc_messages', 'mc_window',
]);

// Do not turn a snapshot tool into a body action. A rejected pseudo-close
// must not touch the storage window or extend its idle timer.
export function windowActionError(args: Record<string, unknown>) {
  if (args.action === undefined || args.action === 'read') return;
  return { failed: true as const, text: 'mc_window 只读，未执行窗口操作。关窗用 mc_do {"steps":[{"skill":"menu_close"}]}，确认已关闭再发命令。点击用 menu_click。' };
}

function projectTool(name: string, description: string, parameters: unknown, limits: CompactCatalogOptions) {
  const tool = { name, description };
  const options = { helpTool: 'mc_tool_help', ...limits, collapseProperties: 24, nestedCollapseProperties: 8 };
  const compact = compactToolSchema(tool, parameters, options);
  const exact = compactToolSchema(tool, parameters, { ...options, collapseProperties: Infinity, nestedCollapseProperties: Infinity });
  // Some wide nodes contain per-action or nested array contracts. Keep the
  // exact wire shape whenever collapse would change any advertised constraint.
  const result = isDeepStrictEqual(compact.schema, exact.schema) ? compact : exact;
  // Publish one worked example at the help entry. Shorten only the SDK's
  // generated link for this tool, never an authored instruction or a schema.
  const link = `…（完整说明与参数：mc_tool_help {"name":"${name}"}）`;
  if (name === options.helpTool) {
    result.description += ' Example: mc_tool_help {"name":"mc_goal","full":true}.';
  } else if (result.description.endsWith(link)) {
    result.description = result.description.slice(0, -link.length) + '… mc_tool_help';
  } else if ((result === exact || denseCompactNames.has(name)) && !result.description.includes(options.helpTool)) {
    result.description += ' mc_tool_help';
  }
  return result;
}

const declarations: Array<(typeof MINECRAFT_TOOL_DECLS)[number]> = [
  ...directNames.map(name => {
    const tool = MINECRAFT_TOOL_DECLS.find(declaration => declaration.name === name);
    if (!tool) throw new Error(`Shared Minecraft SDK is missing the ${name} declaration.`);
    if (name !== 'mc_do') return tool;
    // Both player adapters mount the SDK's exploration decorator. Derive
    // metadata from that same decorator, never expose a declaration handler.
    const { parameters } = explorationActions(() => null, () => null, () => undefined)({
      ...tool, handler: async () => { throw new Error('Metadata only'); },
    });
    return { ...tool, parameters,
      description: (explorationGuide ?? 'Use steps with skill. No steps[i].queue. Or standalone explore {"explore":{"direction":"east","distance":32}} 顶层，勿放步骤或加 queue。定点 explore 只传 at。') + tool.description };
  }),
  MESSAGE_TOOL,
  minecraftLifeTool(),
];
export const worldTools = declarations.map(({ name, description, parameters, tags, barrierAfter, interruptible, endsTurn }) => {
  const documented = (discoveryDescriptions[name] ?? description).replaceAll('minecraft.task event', 'mc-task-agent.evidence event')
    .replaceAll('minecraft.analysis', 'mc-task-agent.analysis');
  // Move repeated annotations and long option lists behind mc_tool_help while
  // keeping required fields, enums, array shapes, and key safety hints inline.
  const limits = detailedToolNames.has(name)
    ? {
        descriptionChars: name === 'mc_goal' ? 780 : name === 'mc_do' && explorationGuide ? 620 : 600,
        parameterChars: denseCompactNames.has(name) ? 0 : 240,
        ...(['mc_do', 'mc_scout'].includes(name) ? { signatureChars: 800 } : {}),
      }
    : {
        descriptionChars: 240,
        parameterChars: 0,
      };
  const projected = projectTool(name, documented, parameters, limits);
  return { name, description: projected.description, parameters: projected.schema as typeof parameters,
    tags, barrierAfter, interruptible, endsTurn };
});
// Keep the normal wire schema for strict providers. When opted in, only
// shorten infrequent nested arguments, and validate against the original
// SDK contract before opening a turn. Server-specific dispatch stays native.
const optionalOutlines = new Set([
  'mc_scout', 'mc_policy', 'mc_goal', 'mc_map', 'mc_blueprint', 'mc_check',
  'mc_analyze', 'mc_view_map', 'mc_script', 'mc_blueprint_submit',
]);
export const outlines = new Map(worldTools.flatMap(tool => {
  if (!optionalOutlines.has(tool.name)) return [];
  const original = MINECRAFT_TOOL_DECLS.find(item => item.name === tool.name)!;
  const description = tool.description.replace(/ Exact parameter help: mc_tool_help .*$/u, '');
  const useGuide = tool.name==='mc_goal' && revisionHint && !revisionSchema?.required?.includes('reason')
    && typeof planGuide==='string' && planGuide.length>0;
  const outline = deferToolParameters({ ...original, description: useGuide ? planGuide : description });
  // The short-plan hint is owned by the loaded SDK. Keep just that line
  // on the deferred object; exact keys and limits stay in the validator.
  if (outline && tool.name === 'mc_goal') {
    const aside = (outline.parameters as OutlineNode).properties?.aside;
    const hint = goalSchema?.properties?.aside?.description;
    if (aside?.type === 'object' && !aside.description && hint) aside.description = hint;
  }
  // The native validator and exact help keep the complete nested schema. Show
  // optimistic concurrency and reset fields from the installed SDK even in
  // deferred presentation. Omitted optional properties must remain legal.
  if (outline && tool.name === 'mc_goal' && revisionHint) {
    const slim = outline.parameters as OutlineNode;
    if (useGuide && slim.properties?.add?.type==='object') {
      slim.properties.add = { ...slim.properties.add, description:'ONE JSON object. Keep text and plan inside add. No XML.' };
    }
    const revision = (tool.parameters as OutlineNode).properties?.revise;
    const props = revision?.properties;
    if (revision && slim.properties?.revise && props?.restartAttempt && props.target && props.plan?.type === 'array') {
      const fields = new Set([...(revision.required ?? []),'reason','target','restartAttempt']);
      slim.properties.revise = {type:'object',required:revision.required,
        properties:Object.fromEntries([...fields].filter(k=>props[k]).map(k=>[k,k==='plan'
          ? {...props[k],items:{type:'object'}} : props[k]]))};
    }
  }
  if (!outline || JSON.stringify(outline.parameters).length + outline.description.length
    >= JSON.stringify(tool.parameters).length + tool.description.length) return [];
  return [[tool.name, outline] as const];
}));

// Extra tools come from the mounted server pack's declarations. They are
// advertised by the extension, and selected at runtime only for this body.
const qiandengjiNames = new Set<string>(QIANDENGJI_PACK_TOOLS.map(name => 'my' + name));
const nativeDeclarations = [...MYMC_TOOL_DECLS];
for (const tool of SERVER_TOOLS) {
  const name = tool.name.replace(/^mc_/u, 'mymc_');
  if (!nativeDeclarations.some(declaration => declaration.name === name)) nativeDeclarations.push({ ...tool, name });
}
// Budget the duplicated prose, never the closed query enum or per-query
// argument constraints. The full server pack remains available in tool help.
function readSummary(name: string, parameters: unknown): string | undefined {
  if (name === 'mc_query') {
    const ids = (parameters as { properties?: { query?: { enum?: unknown } } })?.properties?.query?.enum;
    const history = Array.isArray(ids) && ids.includes('journal.receipt')
      ? ' journal.receipt [tm_id, full lowercase run UUID] reads own history, never a new claim.' : '';
    return 'Read-only, usable in motion. {} lists IDs + args. journal [mine|ready|available|story|history] reads tasks. Count open by counts.accepted, not total. Check itemId and runId before mc_task_action.' + history;
  }
  if (name === 'mc_query_receipt') return 'Read only by original requestId. Follow next_safe_read offset. Unknown ID means unknown outcome. Never sends.';
  if (name === 'mc_railway') return 'Inspect loaded rails and reciprocal joins in absolute inclusive bounds (4096 cells, 128/axis, 256 rails). Optional start/end test a path in sample. Narrow bounds for omitted rails. No activation or movement.';
  if (name === 'mc_flight_plan') return 'Preview before casting. subdivide:true splits long routes into dependent legs, each relative to the prior endpoint. Check collisions, duration, budget and landing. Loaded geometry only. Rechecked at execution. Unknown time is limited.';
}
const richQiandengjiDescriptions = new Set([
  'mc_query', 'mc_task_action', 'mc_cast', 'mc_combat_tactic', 'mc_companions', 'mc_skills', 'mc_guide', 'mc_flight_plan', 'mc_railway',
]);
export const qiandengjiTools = nativeDeclarations.filter(tool => qiandengjiNames.has(tool.name)).map(tool => {
  const name = publicPackName(tool.name);
  const describe = (text: string) => text.replace(/\bmymc_([a-z][a-z0-9_]*)\b/gu, 'mc_$1');
  const descriptionChars = richQiandengjiDescriptions.has(name) ? 480 : 240;
  const projected = projectTool(name, readSummary(name, tool.parameters) ?? describe(tool.description), tool.parameters, { descriptionChars, parameterChars: 0 });
  const { tags, barrierAfter, interruptible, endsTurn } = tool;
  return { name, description: projected.description, parameters: projected.schema as typeof tool.parameters,
    tags, barrierAfter, interruptible, endsTurn };
});
