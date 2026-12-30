import { SERVER_TOOLS, SERVER_QUERY_DECLARATION } from './engine/world.ts';
import { TRIAL_ARENA_TRAVEL, VILLAGE_TRAVEL } from './engine/travel-points.ts';
import { HostCombatDriver, validateHostCombat, combatAttentionEvent, type HostCombatPort } from './host/combat-driver.ts';
/** 千灯纪的 World 契约；游戏协议与执行器沿用 Minecraft 引擎。 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type {
  DeferredRendered,
  ToolDef,
  ToolOutcome,
  World,
  WorldConsoleDecl,
  WorldHost,
  WorldPanelDecl,
  WorldRequestFacts,
} from 'agent-mc-world/contracts';
import { MINECRAFT_PANEL_DECLS, MINECRAFT_TOOL_DECLS, type MinecraftWorldOptions } from 'agent-mc-world/extension';
import { MinecraftWorldProxy, WorldOperationLearning, mapWorldEventNamespace, serverQueryContextNotice } from 'agent-mc-world/extension';
import { supervisorEventView } from 'agent-mc-world/context';
import { extendMinecraftOptions, readMinecraftOptions, renderMinecraftOptionIndex } from 'agent-mc-world/extension';
import * as optionsApi from 'agent-mc-world/extension';
import { renderTemplate } from 'agent-mc-world/extension';
import {
  MYMC_CLIENT_CONFIG_GROUP,
  MYMC_CONFIG_GROUP,
  MYMC_PLAYER_CONFIG_GROUP,
  MYMC_RHYTHM_CONFIG_GROUP,
  mymcEngineConfig,
  mymcLoginName,
  type MymcConfigSection,
} from './config.ts';
import { assertMymcReady } from './guard.ts';
import { SkillCatalog } from './skill-catalog.ts';
import { MessageInbox, MESSAGE_TOOL, messageChannel } from './message-inbox.ts';
import { startsTrialFight, trialMeleeReadiness } from './trial-readiness.ts';
import { TrialProgress, trialGoalLimitNote } from './trial-status.ts';
import { ProspectEvidence } from './prospect-evidence.ts';
import { ActivityBindings, activitySubjects } from './activity-binding.ts';
import { queryObservation } from './query-observation.ts';
import { GuildProgress } from './guild-progress.ts';
import { MYMC_GUIDE_TOPICS, readServerGuide, serverGuideIndex } from './server-guide.ts';
import { createMinecraftChoiceTool, explorationActions, minecraftLifeTool } from 'agent-mc-world/extension';
import { observeVisual, withToolHelp, mapToolRecovery } from 'agent-mc-world/extension';
import { combatTacticNote } from './combat-contract.ts';
import { TASK_ACTION_DECL, taskActionArgs, withTaskActionNote } from './task-actions.ts';

const ENV_PROMPT_FILE = fileURLToPath(new URL('./ENV_PROMPT.md', import.meta.url));
const CAMERA_NOTE_FILE = fileURLToPath(new URL('./ENV_PROMPT_CAMERA.md', import.meta.url));

export const MYMC_PANEL_DECLS: readonly WorldPanelDecl[] = MINECRAFT_PANEL_DECLS
  .filter((panel) => ['connection', 'mount', 'skin', 'log'].includes(panel.id));

function toMymcText(text: string): string {
  return text.replace(/\bmc_([a-z][a-z0-9_]*)\b/g, 'mymc_$1')
    .replace(/\bminecraft\.([a-z][a-z0-9_.]*)/g, 'mymc.$1')
    .replaceAll('worlds.minecraft.', 'worlds.mymc.');
}

/** Rename a continuation tool without rewriting server replies or exact JSON chunks. */
function queryReceiptText(outcome: ToolOutcome): string {
  const split = outcome.text.indexOf('\n');
  if (split >= 0 && typeof outcome.data?.requestId === 'string') {
    let receipt: Record<string, unknown>;
    try { receipt = JSON.parse(outcome.text.slice(split + 1)); }
    catch { return toMymcText(outcome.text); }
    if (receipt?.requestId === outcome.data.requestId) {
      const mapped = mapToolRecovery({ text: '', data: receipt }, toMymcText);
      return toMymcText(outcome.text.slice(0, split)) + '\n' + JSON.stringify(mapped.data);
    }
  }
  return toMymcText(outcome.text);
}

function mapSchema(value: unknown): unknown {
  if (typeof value === 'string') return toMymcText(value);
  if (Array.isArray(value)) return value.map(mapSchema);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, mapSchema(item)]));
  }
  return value;
}

function toolDescription(name: string, description: string): string {
  if (name === 'mc_query') return 'Qiandengji read-only query while moving. query:"journal" (alias tasks.overview), arguments:["mine"|"ready"|"available"|"story"|"history"] for personal tasks. Use counts.accepted, never total, for open commitments. Verify itemId and runId before mymc_task_action. query:"status" reads RPG state, "trial.status"|"dungeon.list"|"dungeon.status" reads trials and dungeons. '
    + toMymcText(description);
  if (name === 'mc_combat_tactic') return toMymcText(description)
    + ' Spell rules run while fighting. An installed program can construct fast engagement and short movement choices when combatDecision is enabled. '
    + 'Use mymc_do attack for a deliberate body task; preserve an existing useful attack instead of resubmitting it. '
    + 'Read selected checks and ruleChecks: a saved tactic can have every offensive spell blocked. '
    + 'Updating spells keeps existing rules; pass rules:[] to return to spell priority order.';
  if (name === 'mc_do') return toMymcText(description)
    + ' attack approaches and attacks the selected target; saving spell rules alone does not initiate combat. '
    + 'While automatic self-defense owns the body, default/append attack waits. '
    + 'An explicit queue:"now" attack can take control when health is sufficient; survival and environmental rescue may still defer it. '
    + 'Check the returned queue and terminal result before submitting another attack.';
  return name === 'mc_visual'
    ? 'Observe the current Minecraft scene. If the current provider supports images, return the actual screenshot '
      + 'for that provider to inspect; no separate vision service is required. Otherwise, or when structured mode '
      + 'is configured, return bounded game observations with their original sampling time, without image analysis. '
      + 'The web viewer remains available in both modes. Screenshot failure also falls back to available game readings. '
      + 'A background screenshot is only accepted initially; its actual result arrives later as a mymc.visual event. '
      + 'Readings do not establish unseen geometry, appearance or player intent. Use mymc_scout observe for local voxels '
      + 'and collision rays, and mymc_bag for item data. This tool does not move the player or change the world.'
    : toMymcText(description);
}

function toolParameters(name: string, parameters: Record<string, unknown>): Record<string, unknown> {
  const mapped = mapSchema(parameters) as Record<string, unknown>;
  if (name !== 'mc_visual') return mapped;
  return { ...mapped, properties: { ...(mapped.properties as Record<string, unknown>),
    raw: { type: 'boolean', description: 'Compatibility option. Image-capable providers receive the actual screenshot; other providers receive structured game readings.' },
    background: { type: 'boolean', description: 'Accept a background screenshot job and deliver the actual result later. Structured fallback returns immediately. Omitted follows visual.background.' },
  } };
}

export const MYMC_TOOL_DECLS: ReadonlyArray<Omit<ToolDef, 'handler'>> = [...MINECRAFT_TOOL_DECLS
  .filter((decl) => decl.name !== 'mc_escape')
  .map((decl) => decl.name === SERVER_QUERY_DECLARATION.name ? SERVER_QUERY_DECLARATION : decl)
  .map((decl) => ({
  ...decl,
  name: decl.name.replace(/^mc_/, 'mymc_'),
  description: toolDescription(decl.name, decl.description),
  parameters: toolParameters(decl.name, decl.parameters),
})), {
  name: 'mymc_skills',
  tags: ['read'],
  description: 'mymc_skills {"id":"flight"} 查单项资格。mymc_skills {} 查职业与通用技能、可学项和已准备技能。施放用 mymc_cast。 Current details and conditions use mymc_query skills.info; mymc_combat_tactic reads or composes observed skills. Old MC_SPELL records are explicitly historical. Read mymc_query skills.status to refresh eligibility; list membership, preparation, sending and actual effects are separate.',
  parameters: { type: 'object', properties: { id: { type: 'string', description: 'Optional stable spell ID, e.g. flight or frostnova.' } }, required: [] },
}, {
  name: 'mymc_guide',
  tags: ['read'],
  description: 'Read one Qiandengji manual topic. Omit topic for the index. Current server replies decide rules, costs and availability. For action parameters see mymc_help.',
  parameters: { type: 'object', additionalProperties: false, properties: {
    topic: { type: 'string', enum: ['index', ...MYMC_GUIDE_TOPICS.map(({ id }) => id)] },
  }, required: [] },
}, {
  ...MESSAGE_TOOL,
  name: 'mymc_messages',
}, TASK_ACTION_DECL];

function toMymcEvent<T extends { source: string; type: string; text: string; senderKey?: string }>(event: T): T {
  return mapWorldEventNamespace(event,'minecraft','mymc');
}

function toMinecraftEvent<T extends { source: string; type: string; text: string; senderKey?: string }>(event: T): T {
  return mapWorldEventNamespace(event,'mymc','minecraft');
}

function mapRendered(rendered: DeferredRendered | null): DeferredRendered | null {
  return rendered;
}

/** 千灯纪服务端已实测可用的快捷抵达点。添加新地点只需扩这张表。 */
const FAST_TRAVEL = [
  TRIAL_ARENA_TRAVEL,
  VILLAGE_TRAVEL,
] as const;

export function routeViaServerCommand(args: Record<string, unknown>, autoTravel = false): { args: Record<string, unknown>; note: string | null } {
  if (!Array.isArray(args.steps)) return { args, note: null };
  let correctedGlowBerries = false;
  const steps = (args.steps as unknown[]).map((raw) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw;
    const step = raw as Record<string, unknown>;
    if (typeof step.item !== 'string'
      || !['glowing_berries', 'minecraft:glowing_berries', '发光浆果'].includes(step.item)) return raw;
    correctedGlowBerries = true;
    return { ...step, item: 'glow_berries' };
  });
  const itemNote = correctedGlowBerries
    ? '已把发光浆果的物品名改为原版 ID glow_berries；glowing_berries 不是真实物品 ID。'
    : null;
  // Opening the personal store and listing pending rewards observe different
  // inventories. Preserve the caller's explicit command. Read-only page
  // discovery is available separately through storage.stash; never substitute
  // a different inventory merely because this task closes its window later.
  const out: Array<{ step: unknown; origin: number | null; needs: number[] | null; travel: number | null }> = [];
  const originalToNew = new Map<number, number>();
  let note: string | null = null;
  for (const [index, raw] of steps.entries()) {
    const original = index + 1;
    let travel: number | null = null;
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      const step = raw as Record<string, unknown>;
      if (autoTravel && step.skill === 'goto' && Array.isArray(step.at) && step.at.length === 3
        && step.at.every((n) => typeof n === 'number' && Number.isInteger(n))
        && (!step.dimension || step.dimension === 'minecraft:overworld' || step.dimension === 'overworld')) {
        const [x, y, z] = step.at as number[];
        const route = FAST_TRAVEL.find((entry) =>
          Math.hypot(x - entry.target.x, y - entry.target.y, z - entry.target.z) <= entry.radius
          || Math.hypot(x - entry.landing[0], y - entry.landing[1], z - entry.landing[2]) <= entry.radius);
        const previous = out[out.length - 1];
        const previousStep = previous?.step as Record<string, unknown> | undefined;
        if (route) {
          const action = { skill: 'server_travel', command: route.command, at: [...route.landing], within: 3 };
          if (previousStep?.skill === 'server_travel' && previousStep.command === route.command) {
            travel = out.length;
          } else if (previousStep?.skill === 'chat' && previousStep.text === route.command) {
            previous.step = action;
            travel = out.length;
          } else {
            out.push({ step: action, origin: null,
              needs: Array.isArray(step.needs) ? step.needs as number[] : null, travel: null });
            travel = out.length;
          }
          note = `去${route.name}的任务已先加服务端快捷抵达命令 ${route.command}`;
        }
      }
    }
    out.push({ step: raw, origin: original,
      needs: raw && typeof raw === 'object' && !Array.isArray(raw) && Array.isArray((raw as Record<string, unknown>).needs)
        ? (raw as { needs: number[] }).needs : null,
      travel });
    originalToNew.set(original, out.length);
  }
  if (!note && !itemNote) return { args, note: null };
  const rewritten = out.map(({ step, needs, travel }) => {
    if (!step || typeof step !== 'object' || Array.isArray(step)) return step;
    if (needs === null && travel === null) return step;
    const mapped = needs?.map((n) => originalToNew.get(n) ?? n) ?? [];
    if (travel !== null && !mapped.includes(travel)) mapped.push(travel);
    return { ...step, needs: mapped };
  });
  return { args: { ...args, steps: rewritten }, note: [itemNote, note].filter(Boolean).join('\n') };
}

function mymcHost(host: WorldHost, catalog: SkillCatalog, progress: TrialProgress,
  prospect: ProspectEvidence, guild: GuildProgress, messages: MessageInbox, activities: ActivityBindings, scope: () => WorldRequestFacts | null | undefined, username: string, sdkHosted: boolean): WorldHost {
  const pushEvent: WorldHost['pushEvent'] = async (event, options) => {
    const mapped = toMymcEvent(event);
    if (mapped.type === 'mymc.event' && mapped.meta?.serverQuery && mapped.meta.requestContext) {
      const notice = serverQueryContextNotice(mapped.meta.serverQuery as Record<string, unknown>, 'mymc_query_receipt');
      if (notice) mapped.meta = { ...mapped.meta, requestContext: supervisorEventView(mapped.text, notice, notice) };
    }
    const connection = mapped.meta?.connection as { phase?: unknown; generation?: unknown } | undefined;
    if (mapped.type === 'mymc.event' && connection?.phase === 'spawned' && Number.isSafeInteger(connection.generation)) { catalog.resetConnection(); activities.reset(); }
    if (mapped.type === 'mymc.event' && mapped.meta?.nativeRpgObservation === true)
      catalog.noteNativeProfile(mapped.meta.nativeRpgProfile);
    const channel = mapped.type === 'mymc.chat' ? messageChannel(mapped.text) : null;
    if (channel) {
      try { messages.observe(mapped, options?.deliver !== false); }
      catch (error) { host.log?.warn('消息索引保存失败，原事件继续投递', { err: String(error) }); }
    }
    // System chat uses the normal batch timer; action-bar HUD remains piggyback-only.
    const trigger = options?.deliver !== false && channel && ['system', 'login', 'plugin'].includes(channel)
      && options?.trigger === 'piggyback' ? 'debounce' as const : options?.trigger;
    let heading: string | null = null;
    const observation = mapped.type === 'mymc.chat' ? mapped.text : queryObservation(mapped, username);
    if (observation) {
      prospect.observe(observation, mapped.ts);
      progress.observe(observation, mapped.ts);
      const live=scope();
      guild.bind(live?.world?.key);
      guild.observe(observation,mapped.ts);
      const boundScope=live?.experience?.scope;
      const workBindings = activities.observe(observation, boundScope, mapped.ts);
      const trialResult = channel === 'system' && mapped.meta?.channel === 'system' ? activities.observeTrialResult(observation, boundScope, mapped.ts) : undefined;
      if (trialResult) mapped.meta = {...mapped.meta, nativeWorkStates:[trialResult]};
      if(workBindings.length) mapped.meta = {...mapped.meta, workBindings};
      heading = catalog.observe(observation, mapped.ts);
    }
    // A host may start the next request while admitting this event. Publish facts
    // first and in receipt order; an async store must not reorder a status block.
    const saved = await host.pushEvent(mapped, { ...options, ...(trigger ? { trigger } : {}) });
    if (heading) {
        await host.pushEvent({
          ts: mapped.ts, source: 'mymc', type: 'mymc.skill', senderKey: 'mymc.skills',
          text: `[千灯纪] 服务端技能目录「${heading}」有变化。用 mymc_skills 读取服务端原话，再决定是否学习或调整用法。`,
        }, { trigger: 'debounce' });
    }
    return toMinecraftEvent(saved);
  };
  const pushDeferred: WorldHost['pushDeferred'] = (event, options) => host.pushDeferred({
    ...event,
    type: event.type.replace(/^minecraft\./, 'mymc.'),
    ...(event.senderKey !== undefined
      ? { senderKey: event.senderKey.replace(/^minecraft(?=\.|$)/, 'mymc') }
      : {}),
    render: async signal => mapRendered(await event.render(signal)),
  }, options);
  const drainPendingEvents: WorldHost['drainPendingEvents'] = async filter => {
    const events = await host.drainPendingEvents((event) => filter(toMinecraftEvent(event)));
    return events.map(toMinecraftEvent);
  };
  // The installed SDK may predate planning. Preserve its optional, read-only
  // port on the SDK route only, without exposing the entire host to the engine.
  const plan = sdkHosted && 'planMinecraft' in host ? host.planMinecraft : undefined;
  return {
    pushEvent, pushDeferred, drainPendingEvents, store: host.store, blob: handle => host.blob(handle),
    ...(typeof plan === 'function' ? { planMinecraft: plan.bind(host) } : {}),
    get modelFacts() { return host.modelFacts; },
    reportUsage: (usage, options) => host.reportUsage(usage, options), log: host.log,
    // The standalone SDK owns these restricted ports. A direct World keeps
    // its original host boundary and never forwards a raw cognition object.
    get reviewMinecraftScene() { return sdkHosted ? host.reviewMinecraftScene?.bind(host) : undefined; },
    get draftMinecraftChat() { return sdkHosted ? host.draftMinecraftChat?.bind(host) : undefined; },
    get designMinecraftBlueprint() { return sdkHosted ? host.designMinecraftBlueprint?.bind(host) : undefined; },
  };
}

export class MymcWorld implements World {
  readonly id = 'mymc';
  private readonly engine: MinecraftWorldProxy;
  private readonly learning: WorldOperationLearning;
  private readonly catalog: SkillCatalog;
  private readonly messages: MessageInbox;
  private readonly trialProgress: TrialProgress;
  private readonly guildProgress: GuildProgress;
  private readonly activities: ActivityBindings;
  private readonly prospect = new ProspectEvidence();
  private readonly requireProtectSupport: boolean;
  /** Host-owned read-only model/tool telemetry forwarded through the shared core. */
  publishAgentActivity(value: unknown): void { this.engine.publishAgentActivity(value); }
  private host: WorldHost | null = null;
  private fastCombat: HostCombatDriver | null = null;
  private readonly choice = createMinecraftChoiceTool(() => this.host, () => this.requestFacts(),
    () => this.opts.cfg.hostDecisions?.choice?.decisionProvider?.trim() || undefined);
  private readonly explore = explorationActions(() => this.host, () => this.requestFacts(),
    () => this.opts.cfg.hostDecisions?.choice?.decisionProvider?.trim() || undefined);

  constructor(private readonly opts: Omit<MinecraftWorldOptions, 'cfg'> & { cfg: MymcConfigSection; botDir?: string; sdkHosted?: boolean; receiptPrefix?: 'mc' | 'mymc' }, engine?: MinecraftWorldProxy) {
    this.requireProtectSupport = engine === undefined;
    this.engine = engine ?? new MinecraftWorldProxy({ ...opts, cfg: mymcEngineConfig(opts.cfg), extension: { module: new URL('./engine/world.ts', import.meta.url).href, tools: SERVER_TOOLS } });
    this.learning = new WorldOperationLearning(opts.sdkHosted ? undefined : opts.dataDir, () => this.requestFacts());
    this.catalog = new SkillCatalog(`${opts.cfg.host}:${opts.cfg.port}`, opts.dataDir);
    const identity = `${opts.cfg.host}:${opts.cfg.port}:${mymcLoginName(opts.cfg.username, opts.cfg.preserveLoginName)}`;
    this.messages = new MessageInbox(identity, opts.dataDir);
    this.trialProgress = new TrialProgress(identity, opts.dataDir);
    this.guildProgress = new GuildProgress(identity, opts.dataDir, true);
    this.activities = new ActivityBindings(mymcLoginName(opts.cfg.username, opts.cfg.preserveLoginName));
  }

  envPromptVars(): Record<string, string> {
    const vars = this.engine.envPromptVars();
    const mymc = Object.fromEntries(Object.entries(vars)
      .map(([key, value]) => [key.replace(/^minecraft\./, 'mymc.'), toMymcText(value)]));
    mymc['mymc.version'] = this.opts.cfg.version;
    mymc['mymc.guide_index'] = serverGuideIndex();
    this.guildProgress.bind(this.engine.requestFacts?.()?.world?.key);
    mymc['mymc.guild_state'] = this.guildProgress.facts();
    mymc['mymc.trial_progress'] = this.trialProgress.clear
      ? `历史实证：${this.trialProgress.clear.at} 已通关第 ${this.trialProgress.clear.floor}/${this.trialProgress.clear.maxFloor} 层。最新一次 lastOutcome 可能被新开或中断的一局覆盖，不撤销这次通关。`
      : '尚未留存试炼全通的服务端回执。';
    mymc['mymc.camera'] = this.opts.cfg.client.enabled
      ? readFileSync(CAMERA_NOTE_FILE, 'utf8').trim()
      : '';
    return mymc;
  }

  verifiedFacts(): string | null {
    this.guildProgress.bind(this.engine.requestFacts?.()?.world?.key);
    const clear = this.trialProgress.clear;
    return [clear ? `历史回执 ${clear.at}：试炼已通关第 ${clear.floor}/${clear.maxFloor} 层。当前委托另验。` : '',
      this.guildProgress.facts()].filter(Boolean).join('\n') || null;
  }

  requestFacts(): WorldRequestFacts | null {
    const engine = this.engine as MinecraftWorldProxy & {
      requestFacts?: () => WorldRequestFacts | null;
    };
    const facts = engine.requestFacts?.();
    this.guildProgress.bind(facts?.world?.key);
    const clear = this.trialProgress.clear;
    const declared = [{ key:'trialHistory',text:clear
      ? `历史回执 ${clear.at}：试炼已通关第 ${clear.floor}/${clear.maxFloor} 层。当前委托另验。` : '' },
      { key: 'skillCatalog', text: facts?.options ? this.catalog.discoveryIndex() : this.catalog.compactIndex() },
      { key: 'guildState', text: this.guildProgress.facts() },
      { key: 'messages', text: this.messages.index() }];
    const additions=declared.filter(part=>part.text);
    if (!facts) {
      const text = this.messages.index();
      return text ? { text, parts: [{ key: 'messages', text }], snapshotTypes: [] } : null;
    }
    const options = facts.options ? extendMinecraftOptions(facts.options, this.catalog.discoveryOptions()) : undefined;
    const parts = facts.parts?.map(part => ({ ...part,
      text: toMymcText(part.key === 'options' && options ? renderMinecraftOptionIndex(options) : part.text) }));
    const baseText = parts?.length ? parts.map(p => p.text).filter(Boolean).join('\n') : toMymcText(facts.text);
    return {
      ...facts,
      // This connection's small native ability index must reach the body owner
      // even when its task selected only position and inventory. Details remain
      // on demand; the index neither chooses a spell nor grants eligibility.
      executionPartKeys:[...new Set([...(facts.executionPartKeys??[]),'skillCatalog'])],
      partKeys:[...new Set([...(facts.partKeys??facts.parts?.map(p=>p.key)??[]),...declared.map(p=>p.key)])],
      ...(facts.experience?.scope ? { workStates: this.guildProgress.workStates(facts.experience.scope), workBindings: this.activities.bindings(facts.experience.scope) } : {}),
      ...(options ? { options } : {}),
      text: [baseText, ...additions.map(part => part.text)].join('\n'),
      ...(parts?.length ? { parts: [...parts, ...additions] } : {}),
      snapshotTypes: facts.snapshotTypes.map(type => mapWorldEventNamespace({type}, 'minecraft', this.id).type),
    };
  }

  onTurnEnded() { return this.engine.onTurnEnded?.(); }

  tools(): ToolDef[] {
    // The legacy RPC namespace and the model-visible namespace can differ.
    // Keep native output intact for mc_* hosts. Reversing a blind rewrite
    // afterward would corrupt server JSON, account names and quoted chat.
    const publicReceipts = this.opts.receiptPrefix === 'mc';
    const prefix = publicReceipts ? 'mc' : 'mymc';
    const receiptText = publicReceipts ? (text: string) => text : toMymcText;
    const engineTools = [...this.engine.tools().map(tool => tool.name === 'mc_do' ? this.explore(tool) : tool),
      this.choice, minecraftLifeTool()];
    const bagTool = engineTools.find((tool) => tool.name === 'mc_bag');
    const extraTools = [{
      ...MYMC_TOOL_DECLS.find((decl) => decl.name === 'mymc_skills')!,
      handler: async (args, ctx) => {
        const live = engineTools.find(tool => tool.name === 'mc_skills');
        const result = await live?.handler(args, ctx);
          if (result && typeof result !== 'string' && (result.meta?.nativeSkillsCurrent === true
            || result.meta?.nativeSkillRouteObserved === true
            || result.meta?.nativeProfessionSkillObserved === true))
          return receiptText(result.text);
        return this.catalog.readout(typeof args.id === 'string' ? args.id : undefined);
      },
    }, this.messages.tool(), {
      ...MYMC_TOOL_DECLS.find((decl) => decl.name === 'mymc_guide')!,
      handler: async (args) => {
        const outcome = readServerGuide(args.topic);
        return { ...outcome, text: renderTemplate(outcome.text, this.envPromptVars()) };
      },
    }] satisfies ToolDef[];
    const mapped = engineTools.filter((tool) => !['mc_escape', 'mc_skills'].includes(tool.name)).map((tool): ToolDef => ({
      ...tool,
      name: tool.name.replace(/^mc_/, 'mymc_'),
      description: toolDescription(tool.name, tool.description),
      parameters: toolParameters(tool.name, tool.parameters),
      workSubjects: args => activitySubjects(tool.name,args),
      handler: async (args, ctx) => {
        const guidance: string[] = [];
        if (tool.name === 'mc_options' && args.intent !== 'inspire') {
          ctx.signal?.throwIfAborted();
          try {
            const facts = this.requestFacts();
            // Low-food discovery also updates the engine's bounded read receipt.
            // Rebuilding this response solely from the proxy snapshot would keep
            // instructing the owner to read the same table on every idle wake.
            const meal = (facts as (WorldRequestFacts & {readiness?:{meal?:{food:number;pending?:boolean;candidates:number}}}) | null)?.readiness?.meal;
            if (args.intent === 'food' && meal && meal.food <= 6 && !meal.pending && meal.candidates === 0) {
              const reply = await tool.handler(args, ctx);
              if (typeof reply === 'string' || reply.failed) return reply;
              const discovery = reply.meta?.discovery as WorldRequestFacts['options'];
              if (!discovery?.context || !Array.isArray(discovery.options)) return reply;
              let native;
              try { native = JSON.parse(reply.text); } catch { return reply; }
              if (!native || typeof native !== 'object' || native.intent !== 'food') return reply;
              const combined = extendMinecraftOptions(discovery, this.catalog.discoveryOptions());
              const extra = combined.options.slice(discovery.options.length).filter(row => row.intents.includes('food'));
              // Never treat a stale catalogue entry as a skill grant. Keep the
              // current server check visible even when core choices are unchanged.
              const status = {tool:'mc_query',args:{query:'status'}};
              const hint = '缺常规口粮时，核对本人当前状态给出的补给办法、资格与冷却。已核实就按回执行动，勿轮询。';
              const text = JSON.stringify({schema:native.schema, intent:'food', ...(native.status==='unchanged'?{}:{serverCheck:status,hint}),
                ...native, ...(extra.length ? {options:[...extra,...(native.options ?? [])]} : {})});
              return {...reply,text:receiptText(text),meta:{...reply.meta,
                discovery:{...discovery,options:[...extra,...discovery.options]}}};
            }
            const result = readMinecraftOptions(facts?.options, args);
            // Older consumer pins expose only the full discovery contract.
            const compact = (optionsApi as {compactOptionsForText?:(input:unknown)=>unknown}).compactOptionsForText;
            return { text: receiptText(JSON.stringify(compact ? compact(result) : result)), meta: { discovery: result } };
          } catch (error) { return { failed: true, text: String(error) }; }
        }
        if (tool.name === 'mc_visual') {
          return observeVisual(tool, args, ctx, this.host, () => this.requestFacts(),
            this.opts.cfg.visual.mode === 'structured', prefix, receiptText);
        }
        if (tool.name === 'mc_combat_tactic' && this.fastCombat
          && Object.keys(args).length === 1 && (args.decisions === true || Number.isSafeInteger(args.decision))) {
          return { text: JSON.stringify(this.fastCombat.inspect(args.decision as number | undefined)),
            meta: { protocol: 'agent-mc-tactics/v1', owner: 'host' } };
        }
        if (tool.name === 'mc_cast' && typeof args.spell === 'string') {
          const id = args.spell.trim().toLowerCase();
          const command = this.catalog.currentCommandFor(id);
          const castPrefix = `/mycli cast ${id}`;
          if (command !== null && command !== castPrefix && !command.startsWith(`${castPrefix} `)) {
            guidance.push(`[技能用法观察] 最近为 ${id} 记录的命令是 ${command}，与本次 cast 用法不同；可用 ${prefix}_skills {"id":"${id}"} 核对当前说明。World 未改写或拦截本次请求，实际发送与结果见执行层回执。`);
          }
          const required = this.catalog.requiredArgumentCount(args.spell, true);
          const supplied = Array.isArray(args.arguments) ? args.arguments.length : 0;
          if (required !== null && supplied < required) {
            guidance.push(`[技能用法观察] 最近的 ${args.spell} 用法需要至少 ${required} 个参数；用 ${prefix}_skills {"id":"${args.spell}"} 或 /mycli skills info ${args.spell} 核对当前说明。World 未补参数或拦截，结果见执行层回执。`);
          }
          const maximum = this.catalog.maximumArgumentCount(args.spell, true);
          if (maximum !== null && supplied > maximum) {
            guidance.push(`[技能用法观察] 最近的 ${args.spell} 用法最多接受 ${maximum} 个参数，本次给了 ${supplied} 个；用 ${prefix}_skills {"id":"${args.spell}"} 或 /mycli skills info ${args.spell} 核对当前说明。World 未删除参数或拦截，结果见执行层回执。`);
          }
        }
        if (tool.name === 'mc_goal') {
          const limit = trialGoalLimitNote(args as Record<string, unknown>, this.trialProgress.status, this.trialProgress.clear);
          if (limit) guidance.push(`[目标证据提示] ${limit}；World 不替 Agent 撤下或改写目标，登记与服务端完成分开核验。`);
        }
        if (tool.name === 'mc_do' && startsTrialFight(args as Record<string, unknown>)) {
          // An internal read skips the per-round display gate. A prior mymc_bag
          // call in this round must not hide the current loadout from the guard.
          const bagResult = bagTool
            ? await bagTool.handler({}, { ...ctx, round: undefined })
            : '[mc_bag 失败] 装备读数不可用';
          const bag = typeof bagResult === 'string' ? bagResult : bagResult.text;
          const readiness = trialMeleeReadiness(bag);
          if (readiness !== 'ready') {
            const reason = readiness === 'missing'
              ? '本次读数未发现剑或斧；仍需核对弓弩与弹药、职业法器、防具、食物及当前副本规则，不能据此单独判断没有可用武器。'
              : '无法确认当前随身武器；等物品栏同步后重试。';
            guidance.push(`[战备读数提示] ${reason} 入场资格由服务端核验。需要逐格核对时可查 ${prefix}_bag {"detail":"slots"}。`);
          }
        }
        if (tool.name === 'mc_do') {
          const reason = this.prospect.redundantProbe(args as Record<string, unknown>);
          if (reason) guidance.push(`[重复观察提示] ${reason}；World 未替 Agent 取消此次查询。`);
        }
        const planned = tool.name === 'mc_do'
          ? routeViaServerCommand(args as Record<string, unknown>, this.opts.cfg.serverTravel?.enabled === true)
          : { args, note: null };
        const result = await tool.handler(planned.args, ctx);
        const workState = tool.name === 'mc_query' && args.query === 'trial.status' && !args.requestId
          ? this.activities.trialQueryObservation(result, this.engine.requestFacts?.()?.experience?.scope) : undefined;
        const addNote = (value: string): string => {
          const combatNote = tool.name === 'mc_combat_tactic' ? combatTacticNote(value) : null;
          return [...guidance, combatNote, planned.note, value].filter(Boolean).join('\n');
        };
        return typeof result === 'string'
          ? addNote(receiptText(result))
          : { ...(publicReceipts ? result : mapToolRecovery(result as ToolOutcome, name => toMymcText(name), toMymcText)),
            text: addNote(publicReceipts ? result.text : tool.name === 'mc_query' || tool.name === 'mc_query_receipt'
              ? queryReceiptText(result as ToolOutcome) : toMymcText((result as ToolOutcome).text)),
            ...(workState ? {meta:{...result.meta, nativeWorkStates:[workState]}} : {}) };
      },
    }));
    const queueTool = mapped.find((tool) => tool.name === 'mymc_do');
    const taskAction: ToolDef = {
      ...TASK_ACTION_DECL,
      handler: async (args, ctx) => {
        if (!queueTool) return { failed: true, text: '当前身体没有任务队列，未派发任务或技能写入。' };
        try {
          return withTaskActionNote(await queueTool.handler(taskActionArgs(args), ctx), args.action);
        } catch (error) {
          return { failed: true, text: error instanceof Error ? error.message : String(error) };
        }
      },
    };
    return withToolHelp(this.learning.tools([...mapped, ...extraTools, taskAction]),
      'mymc_tool_help', { parameterDescriptions: this.opts.cfg.toolParameterDescriptions });
  }

  console(): WorldConsoleDecl {
    const base = this.engine.console();
    return {
      ...base,
      label: '联机版我的世界',
      panels: [...MYMC_PANEL_DECLS],
      promptDocs: [
        {
          key: 'worlds.mymc.envPrompt',
          title: '千灯纪 · 环境提示词',
          description: '服务器规则与工具使用。',
          path: ENV_PROMPT_FILE,
          role: 'envPrompt',
          vars: [
            { name: 'mymc.version', description: '连接的协议版本。' },
            { name: 'mymc.guide_index', description: '按需读取的服务器玩法主题。', multiline: true },
            { name: 'mymc.world', description: '当前服务器或存档的身份。' },
            { name: 'mymc.explored', description: '探索覆盖摘要。' },
            { name: 'mymc.policy', description: '与默认值不同的常驻规则。' },
            { name: 'mymc.camera', description: '观察者摄像机说明；未启用时为空。', multiline: true },
            { name: 'mymc.current_task', description: '引擎同步的当前任务；状态变动后约一秒更新。' },
            { name: 'mymc.goals', description: '引擎同步的目标摘要；状态变动后约一秒更新。' },
            { name: 'mymc.trial_progress', description: '历史服务端全通回执；与最近一次试炼状态分开记录。' },
            { name: 'mymc.guild_state', description: '带时间的服务端在办委托与近期完成证据。' },
          ],
        },
        {
          key: 'worlds.mymc.cameraNote',
          title: '千灯纪 · 摄像机说明',
          description: '观察者客户端开启时追加到环境提示词。',
          path: CAMERA_NOTE_FILE,
        },
      ],
      storage: base.storage?.map((part) => ({
        ...part,
        key: part.key.replace(/^minecraft-/, 'mymc-'),
      })),
      config: [
        MYMC_CONFIG_GROUP,
        MYMC_RHYTHM_CONFIG_GROUP,
        MYMC_CLIENT_CONFIG_GROUP,
        MYMC_PLAYER_CONFIG_GROUP,
      ],
    };
  }

  async start(host: WorldHost): Promise<void> {
    validateHostCombat(this.opts.cfg);
    if (this.opts.botDir) assertMymcReady(this.opts.cfg, this.opts.botDir);
    if (this.requireProtectSupport) {
      const availableTools = new Set(this.engine.tools().map((tool) => tool.name));
      const missingTools = ['mc_cast', 'mc_combat_tactic'].filter((name) => !availableTools.has(name));
      if (missingTools.length > 0) {
        throw new Error(`独立引擎未装配千灯纪扩展工具：${missingTools.join(', ')}`);
      }
      const protectionModule = './engine/agentfriend-protection.ts';
      try {
        await import(protectionModule);
      } catch {
        throw new Error('千灯纪扩展缺少 AgentFriend 方块保护模块；请检查扩展安装完整性');
      }
    }
    host = this.learning.start(host);
    this.host = host;
    try {
      await this.engine.start(mymcHost(host, this.catalog, this.trialProgress, this.prospect, this.guildProgress, this.messages, this.activities, () => this.engine.requestFacts?.(), mymcLoginName(this.opts.cfg.username, this.opts.cfg.preserveLoginName), this.opts.sdkHosted === true));
      if (this.opts.cfg.hostDecisions?.combat?.enabled) {
        const tool = this.learning.tools(this.engine.tools(), 'system1').find(tool => tool.name === 'mc_combat_tactic');
        if (!tool) throw new Error('Host fast combat requires the selected pack tactic port.');
        this.fastCombat = new HostCombatDriver(() => this.opts.cfg, {
          decisions: (host as typeof host & Pick<HostCombatPort, 'decisions'>).decisions,
          call: (args, signal) => tool.handler(args, { role: 'host-decision', log: host.log, signal }),
          report: (event, data) => host.log.emit('info', `host combat ${event}`, { event: 'host.combat.' + event, data }),
          attention: async evidence => { await host.pushEvent(combatAttentionEvent(evidence, 'mymc'), { trigger: 'debounce' }); },
        });
        this.fastCombat.start();
      }
    } catch (error) {
      this.fastCombat?.stop(); this.fastCombat = null; this.host = null;
      try { await this.engine.stop(); } finally { this.learning.stop(); }
      throw error;
    }
  }

  disclosureSceneHint(): 'mc-building' | null {
    return (this.engine as { disclosureSceneHint?: () => 'mc-building' | null }).disclosureSceneHint?.() ?? null;
  }

  async stop(): Promise<void> {
    this.fastCombat?.stop(); this.fastCombat = null;
    this.host = null;
    try { await this.engine.stop(); } finally { this.learning.stop(); }
  }
}
