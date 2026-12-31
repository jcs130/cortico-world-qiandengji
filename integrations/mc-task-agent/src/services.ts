import { createHash } from 'node:crypto';
import * as sdk from 'agent-mc-world/client';
import { gameDraft } from './personal-activity.ts';
import type { WorldDefinition } from 'cortico/world.ts';
import { createMinecraftChatModel, createMinecraftSceneModel, createResponsesTaskDecider, type Logger, type MinecraftAgentClient, type MinecraftClientOptions, type MinecraftTaskOptions, type OperationAttribution, type OperationDecision } from 'agent-mc-world/client';
import { createDecisionPort, HostCombatDriver, type CombatDecisionConfig, type UnifiedDecisionSettings } from 'agent-mc-world/decisions';
import type { SetupOptions } from './setup-panel.ts';

type WorldHost = Parameters<ReturnType<WorldDefinition['create']>['start']>[0];

export function system1Settings(cfg: SetupOptions): UnifiedDecisionSettings | undefined {
  const endpoint = cfg.system1Endpoint.trim();
  if (!endpoint) return undefined;
  const url = new URL(endpoint);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.hash || url.search)
    throw new Error('System 1 requires an explicit HTTP(S) endpoint without embedded credentials, query or fragment.');
  const protocol = cfg.system1Protocol;
  if (protocol !== 'native' && protocol !== 'openai-chat' && protocol !== 'openai-responses')
    throw new Error('Unknown System 1 protocol.');
  const suffix = protocol === 'openai-chat' ? '/chat/completions' : '/responses';
  const model = cfg.system1Model.trim();
  if (protocol !== 'native' && (!model || !url.pathname.replace(/\/$/u, '').endsWith(suffix)))
    throw new Error(`Supply a model and the complete System 1 ${suffix} endpoint.`);
  const apiKeyEnv = cfg.system1ApiKeyEnv.trim();
  if (apiKeyEnv && !/^[A-Za-z_][A-Za-z0-9_]*$/u.test(apiKeyEnv)) throw new Error('Invalid System 1 credential reference.');
  const timeoutMs = cfg.system1TimeoutMs;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 5000) throw new Error('System 1 timeout must be 100–5000 milliseconds.');
  return { endpoint: url.href, protocol, model: model || undefined, apiKeyEnv: apiKeyEnv || undefined, timeoutMs };
}

export function minecraftSystem1(cfg: SetupOptions, host: WorldHost, secret: (name: string) => string): MinecraftClientOptions['decisions'] {
  const settings = system1Settings(cfg);
  if (!settings) return undefined;
  return createDecisionPort(() => settings, {
    secret,
    observe: outcome => {
      if (outcome.state !== 'completed') return;
      const usage = outcome.usage;
      const model = outcome.model ?? settings.model ?? 'system1';
      if (usage && usage.input_tokens !== null && usage.output_tokens !== null) {
        const cached = usage.cached_input_tokens ?? 0;
        host.reportUsage({
          promptTokens: usage.input_tokens,
          completionTokens: usage.output_tokens,
          cacheHitTokens: cached,
          cacheMissTokens: Math.max(0, usage.input_tokens - cached),
        }, { model, label: 'Minecraft System 1' });
      } else {
        host.log.emit('info', 'System 1 usage has unknown counters', {
          event: 'mc-task-agent.system1.usage', data: { requestId: outcome.id, model, ...usage },
        });
      }
    },
  });
}

export function validateSystem1CombatMode(cfg: Pick<SetupOptions, 'system1CombatMode'>): 'off' | 'shadow' | 'act' {
  const mode = cfg.system1CombatMode ?? 'off';
  if (mode !== 'off' && mode !== 'shadow' && mode !== 'act') {
    throw new Error('System 1 combat mode must be off, shadow, or act.');
  }
  return mode;
}

/** Optional host-side System 1 tactical loop; requires an explicit decision port and remains read-only in shadow mode. */
export function createSystem1CombatDriver(
  cfg: Pick<SetupOptions, 'system1CombatMode' | 'system1TimeoutMs'> & Partial<Pick<SetupOptions, 'system1Model'>>,
  body: Pick<MinecraftAgentClient, 'hostTactics'> & Partial<Pick<MinecraftAgentClient, 'learning' | 'journal' | 'status' | 'executionState'>>,
  decisions: MinecraftClientOptions['decisions'],
  combatOptions: Partial<CombatDecisionConfig> | undefined,
  log: Logger,
): HostCombatDriver | null {
  const mode = validateSystem1CombatMode(cfg);
  if (!decisions || mode === 'off') return null;
  const timeoutMs = Math.max(400, Math.min(cfg.system1TimeoutMs ?? 1500, 1500));
  const maxAgeMs = Math.max(800, Math.min(timeoutMs, 1200));
  return new HostCombatDriver(
    () => ({
      combatOptions,
      hostDecisions: {
        combat: {
          enabled: true,
          mode,
          connection: 'host',
          timeoutMs,
          minIntervalMs: 750,
          maxAgeMs,
          minConfidence: 0.55,
          minMargin: 0.1,
        },
      },
    }),
    {
      call: (args: Record<string,unknown>, signal: AbortSignal, attribution?: OperationAttribution) => body.hostTactics(args as { battlefield: true } | { choice: Record<string, unknown> }, { signal, ...(attribution ? {attribution} : {}) }),
      ...(cfg.system1Model?.trim() && body.learning && body.journal ? {
        recorder: {
          model: cfg.system1Model.trim(), revision: 'combat-compact-v3',
          scope() {
            const status = body.status?.(), key = status?.facts?.world?.key;
            const generation = body.executionState?.().generation;
            if (!body.journal?.run || !status?.connection?.ready || !key || generation == null) return null;
            return createHash('sha256').update(JSON.stringify([body.journal.run, generation, key])).digest('hex');
          },
          record(decision: OperationDecision) { body.learning?.recordDecision(decision); },
        },
      } : {}),
      report: (event, data) => log.info('Minecraft System 1 combat decision', { event: `mc-task-agent.system1.combat.${event}`, data }),
      decisions,
    },
  );
}

type FastChatDraft = NonNullable<MinecraftClientOptions['draftChat']>;
type FastChatDraftContext = NonNullable<Parameters<FastChatDraft>[0]['context']>;

interface HostFastChatContact {
  name?: string;
  aliases?: string[];
  confirmedAt: string;
}

interface HostFastChatContext {
  persona?: { version: string; summary: string } | null;
  contacts?: Readonly<Record<string, HostFastChatContact>>;
}

interface HostFastChatPort {
  fastChatContext?(request: FastChatDraftContext): HostFastChatContext | null | Promise<HostFastChatContext | null>;
}

async function readFastChatContext(
  host: HostFastChatPort, context: FastChatDraftContext, signal: AbortSignal,
): Promise<HostFastChatContext | null> {
  signal.throwIfAborted();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      host.fastChatContext!(context),
      new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), 250); }),
    ]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    signal.throwIfAborted();
  }
}

function contactHints(context: FastChatDraftContext, payload: string, resolved: HostFastChatContext): string {
  if (!resolved.contacts) return payload;
  try {
    const parsed = JSON.parse(payload);
    if (parsed.channel !== context.channel || !Array.isArray(parsed.messages)) return payload;
    const eligible = new Map(context.messages.map(row => [row.messageId, row]));
    if (eligible.size !== context.messages.length ||
      new Set(parsed.messages.map((row: { messageId?: string }) => row.messageId)).size !== parsed.messages.length) return payload;
    let changed = false;
    const messages = parsed.messages.map((row: Record<string, unknown>) => {
      const id = typeof row.messageId === 'string' ? row.messageId : '';
      const meta = eligible.get(id);
      const contact = id && Object.hasOwn(resolved.contacts!, id) && resolved.contacts![id];
      if (!meta || !contact || meta.verified !== true || !meta.speakerUuid || meta.speaker !== row.speaker
        || meta.replyEligibility !== 'eligible' || !['self', 'none'].includes(meta.address)
        || (row.replyEligibility !== undefined && row.replyEligibility !== meta.replyEligibility)
        || (row.address !== undefined && row.address !== meta.address)) return row;
      changed = true;
      return {
        ...row,
        contact: {
          ...(contact.name ? { name: contact.name } : {}),
          ...(contact.aliases?.length ? { aliases: contact.aliases.slice(0, 4) } : {}),
          confirmedAt: contact.confirmedAt,
        },
      };
    });
    if (!changed) return payload;
    const candidate = JSON.stringify({ ...parsed, messages });
    return candidate.length <= 6000 ? candidate : payload;
  } catch {
    return payload;
  }
}

/** Recheck the exact hints used by the model before releasing a draft. */
export function wrapMinecraftDraftChat(
  baseDraft: MinecraftClientOptions['draftChat'],
  host: HostFastChatPort,
): MinecraftClientOptions['draftChat'] {
  if (!baseDraft) return undefined;
  return async (input, signal) => {
    const draftOnce = async (request: typeof input) => gameDraft(await baseDraft(request, signal));
    const ctx = input.context;
    if (!ctx || typeof host.fastChatContext !== 'function') return draftOnce(input);
    const resolved = await readFastChatContext(host, ctx, signal);
    if (!resolved) return draftOnce(input);

    let instruction = input.instruction;
    const summary = resolved.persona?.summary?.trim();
    if (summary) {
      const version = resolved.persona?.version?.trim() || 'v1';
      const prefix = `\n[人设摘要 ${version}] `;
      const budget = Math.min(240, 4000 - instruction.length - prefix.length);
      if (budget >= 24) {
        instruction += prefix + (summary.length <= budget ? summary : `${summary.slice(0, budget - 1)}…`);
      }
    }
    const payload = contactHints(ctx, input.payload, resolved);
    const draft = await draftOnce({ ...input, instruction, payload });
    if (payload !== input.payload) {
      const current = await readFastChatContext(host, ctx, signal);
      if (!current || contactHints(ctx, input.payload, current) !== payload) return '{"kind":"handoff"}';
    }
    return draft;
  };
}

/** Preserve deployment-selected specialist routes without bringing provider settings into the World prefix. */
// The public release can still be paired with an SDK predating this port.
// Capability detection happens once at attachment, never in the action loop.
type PlanningPort = MinecraftClientOptions['planning' & keyof MinecraftClientOptions];
type PlanningFactory = (options:{
  url:string; apiKey?:string; model:string; reasoningEffort?:string;
  budgetDir?:string;
  alternate?: {model:string; reasoningEffort?:string};
  onUsage(usage:Parameters<WorldHost['reportUsage']>[0], info:{model:string;trigger:string}):void;
  onResult(info:{model:string;trigger:string;status:string;elapsedMs:number;http?:number}):void;
})=>PlanningPort;

export function minecraftHostServices(host: WorldHost, secret: (name: string) => string, budgetDir?:string):
  Pick<MinecraftClientOptions, 'reviewScene' | 'cognition' | 'draftChat'> & {planning?:PlanningPort} {
  const get = (name: string) => secret(name)?.trim();
  const gateway = (base: string | undefined, keyEnv: string | undefined) => {
    if (!base) throw new Error('Supply the configured Responses gateway URL.');
    const url = new URL(base);
    if (!/^\/v1\/?$/.test(url.pathname)) throw new Error('Use a Responses gateway /v1 base URL.');
    url.pathname = '/v1/responses';
    if (keyEnv && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(keyEnv)) throw new Error('Invalid gateway credential reference.');
    const apiKey = keyEnv && get(keyEnv);
    if (keyEnv && !apiKey) throw new Error('Missing gateway credential.');
    return { url: url.href, apiKey };
  };
  const reportConfiguration = (feature: string, error: unknown) => host.log.warn(`Minecraft ${feature} configuration unavailable`, {
    reason: error instanceof TypeError ? 'invalid-url' : error instanceof Error ? error.message : 'invalid-configuration',
  });
  let planning: PlanningPort | undefined;
  const primary=get('CORTICO_MINECRAFT_PLANNING_MODEL');
  if (primary) {
    try {
      const factory=(sdk as {createMinecraftPlanner?:PlanningFactory}).createMinecraftPlanner;
      if (!factory) throw new Error('This SDK has no planning port.');
      const alternate=get('CORTICO_MINECRAFT_PLANNING_ALTERNATE');
      planning=factory({
        ...gateway(get('CORTICO_MINECRAFT_PLANNING_URL'),get('CORTICO_MINECRAFT_PLANNING_KEY_ENV')),
        // One host budget survives reconnects and server switches. The SDK stores no game data here.
        ...(budgetDir ? {budgetDir} : {}),
        model:primary,reasoningEffort:get('CORTICO_MINECRAFT_PLANNING_REASONING'),
        ...(alternate?{alternate:{model:alternate,reasoningEffort:get('CORTICO_MINECRAFT_PLANNING_ALTERNATE_REASONING')}}:{}),
        onUsage:(usage,{model,trigger})=>{
          host.reportUsage(usage,{model,label:trigger==='repeated-block'?'Minecraft 受阻复核':'Minecraft 复杂规划'});
          // An older host keeps the first label for the whole World. This
          // event only identifies that existing charge, it never bills again.
          host.log.info('Minecraft planning usage',{event:'mc-task-agent.planning.usage',data:{
            model,trigger,promptTokens:usage.promptTokens,completionTokens:usage.completionTokens,
            cacheHitTokens:usage.cacheHitTokens,cacheMissTokens:usage.cacheMissTokens,
          }});
        },
        onResult:info=>host.log.info('Minecraft planning result',{event:'mc-task-agent.planning.result',data:info}),
      });
      host.log.info('Minecraft planning enabled',{event:'mc-task-agent.planning.enabled',data:{primary,alternate}});
    } catch (error) {
      reportConfiguration('planning',error);
    }
  }
  const base = get('CORTICO_MINECRAFT_ANALYSIS_URL');
  const view = get('CORTICO_MINECRAFT_ANALYSIS_MODEL');
  const battle = get('CORTICO_MINECRAFT_BATTLE_ANALYSIS_MODEL') || view;
  let reviewScene: MinecraftClientOptions['reviewScene'];
  if (base || view || battle) {
    try {
      if (!view || !battle) throw new Error('Supply the scene analysis model.');
      const reasoningEffort = get('CORTICO_MINECRAFT_ANALYSIS_REASONING');
      reviewScene = createMinecraftSceneModel({
        ...gateway(base, get('CORTICO_MINECRAFT_ANALYSIS_KEY_ENV')),
        view: { model: view, reasoningEffort },
        battle: { model: battle, reasoningEffort: get('CORTICO_MINECRAFT_BATTLE_ANALYSIS_REASONING') || reasoningEffort },
        onUsage: (usage, { model, kind }) => host.reportUsage(usage, {
          model, label: kind === 'view' ? 'Minecraft 实景分析' : 'Minecraft 战况分析',
        }),
      });
    } catch (error) {
      reportConfiguration('scene analysis', error);
    }
  }
  const chat = get('CORTICO_MINECRAFT_COMMUNICATION_MODEL');
  let draftChat: MinecraftClientOptions['draftChat'];
  if (chat) {
    try {
      const baseDraft = createMinecraftChatModel({
        ...gateway(get('CORTICO_COMMUNICATION_URL'), get('CORTICO_COMMUNICATION_KEY_ENV')), model: chat,
        reasoningEffort: get('CORTICO_MINECRAFT_COMMUNICATION_REASONING'),
        onUsage: usage => host.reportUsage(usage, { model: chat, label: 'Minecraft 游戏交流' }),
      });
      draftChat = wrapMinecraftDraftChat(baseDraft, host as unknown as HostFastChatPort);
    } catch (error) {
      reportConfiguration('game chat', error);
    }
  }
  const cognition: MinecraftClientOptions['cognition'] = host.cognition && (async ({ brief, tools, hint }, signal) => {
    signal.throwIfAborted();
    const port = host.cognition;
    if (!port) return { error: '当前人格未启用后台构思。' };
    let onAbort: (() => void) | undefined;
    const aborted = new Promise<never>((_, reject) => {
      onAbort = () => reject(signal.reason ?? new Error('Cognition request aborted'));
      signal.addEventListener('abort', onAbort, { once: true });
    });
    try {
      const req = { brief, tools: [...tools], hint, signal } as Parameters<typeof port.request>[0];
      const result = await Promise.race([port.request(req), aborted]);
      signal.throwIfAborted();
      return result;
    } finally {
      if (onAbort) signal.removeEventListener('abort', onAbort);
    }
  });
  return { reviewScene, cognition, draftChat, ...(planning?{planning}:{}) };
}

export function createMinecraftWorkerDecider(
  host: WorldHost,
  secret: (name: string) => string,
  env: NodeJS.ProcessEnv = process.env,
): MinecraftTaskOptions['decide'] | undefined {
  const get = (name: string) => env[name]?.trim() || secret(name)?.trim() || undefined;
  const model = get('CORTICO_MINECRAFT_WORKER_MODEL');
  const base = get('CORTICO_MINECRAFT_WORKER_URL');
  if (!model || !base) return undefined;
  try {
    const url = new URL(base);
    if (!/^\/v1\/?$/.test(url.pathname)) throw new Error('Use a Responses gateway /v1 base URL.');
    url.pathname = '/v1/responses';
    const keyEnv = get('CORTICO_MINECRAFT_WORKER_KEY_ENV');
    if (keyEnv && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(keyEnv)) throw new Error('Invalid worker credential reference.');
    const apiKey = keyEnv ? (get(keyEnv) || secret(keyEnv) || undefined) : undefined;
    if (keyEnv && !apiKey) throw new Error('Missing worker gateway credential.');
    const effortRaw = get('CORTICO_MINECRAFT_WORKER_REASONING');
    const reasoningEffort = (effortRaw === 'none' || effortRaw === 'minimal' || effortRaw === 'low'
      || effortRaw === 'medium' || effortRaw === 'high' || effortRaw === 'xhigh') ? effortRaw : 'none';
    return createResponsesTaskDecider({
      url: url.href,
      model,
      apiKey,
      reasoningEffort,
      maxOutputTokens: 3200,
      onUsage: (usage, meta) => {
        if (typeof usage.inputTokens === 'number' && typeof usage.outputTokens === 'number') {
          const cached = typeof usage.cachedTokens === 'number' && Number.isFinite(usage.cachedTokens)
            ? Math.max(0, Math.min(usage.inputTokens, usage.cachedTokens))
            : 0;
          host.reportUsage({
            promptTokens: usage.inputTokens,
            completionTokens: usage.outputTokens,
            cacheHitTokens: cached,
            cacheMissTokens: Math.max(0, usage.inputTokens - cached),
          }, { model: meta.model, label: 'Minecraft 执行 Worker' });
        }
      },
    });
  } catch (error) {
    host.log.warn('Minecraft worker configuration unavailable', {
      reason: error instanceof Error ? error.message : 'invalid-configuration',
    });
    return undefined;
  }
}
