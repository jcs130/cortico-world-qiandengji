import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { WorldContext, WorldDefinition } from 'cortico/world.ts';
import type { EventStoreReader } from 'cortico/core/types.ts';
import { desktopGuide, desktopReceiptQuery, desktopResultTool, listReceipts } from './desktop.ts';
import { IdleReadinessWakePolicy, type MinecraftAgentClient, minecraftCommunicationEvent, type Logger } from 'agent-mc-world/client';
import type { HostCombatDriver } from 'agent-mc-world/decisions';
import { minecraftScope, observedScope, sameGeneration, scopePrefix, withScopePrefix, type MinecraftScope } from './scope.ts';
import { ANALYSIS, CHAT_INTENT, CHAT_REPLY, currentSceneParts, EVIDENCE, formatSceneUpdate, MEMORY, minecraftObservation, nativeWorldTransition, OBSERVATION, type SceneAnchor, SNAPSHOT, SYSTEM } from './observation.ts';
import { communicationNames, independentNames, qiandengjiTools, worldChoice, worldTools } from './tools.ts';
import { createSystem1CombatDriver, minecraftHostServices, minecraftSystem1, system1Settings, validateSystem1CombatMode } from './services.ts';
import { createPackClient, loadConnectionFile, packCall, packHostEvent, presentPackOutcome, type ServerPack } from './server-pack.ts';
import { PUBLIC_SERVER_PRESETS, resolvePublicConnection } from './public-profile.ts';
import { readSetupAuth, setupAuthPanel, setupServerGuidePanel, setupConfigGroup, setupConfigOptions, setupDefaults, setupLabel, setupLamps,
  type SetupOptions } from './setup-panel.ts';

interface Options extends SetupOptions {
  enabled: boolean;
  clientConfig: string;
  scopeLabel: string;
  presentationActivity: boolean;
}
type World = ReturnType<WorldDefinition<Options>['create']>;

const GAME_CHAT = 'mc-task-agent.chat';
const GAME_COMMUNICATION = 'mc-task-agent.communication';
const GAME_ACTIVITY = 'mc-task-agent.activity';
const ACTIVITY_POLL_MS = 5_000;
const scopeDocs = fileURLToPath(new URL('./ENV_PROMPT.md', import.meta.url));
const activityTitles = {
  idle: '等待新事件', delivering: '接收新事件', model: '正在决定下一步',
  tools: '正在使用工具', backoff: '等待模型重试', handoff: '整理上下文',
};
type GameReply = Awaited<ReturnType<MinecraftAgentClient['call']>>;

function configured(cfg: Options): boolean {
  return Boolean(cfg.clientConfig?.trim() || cfg.username?.trim());
}

function selectedConnection({ botDir, dataDir, cfg }: WorldContext<Options>) {
  if (cfg.clientConfig.trim()) {
    const options = loadConnectionFile(resolve(botDir, cfg.clientConfig));
    return { options, scope: minecraftScope(options.cfg, cfg.scopeLabel), serverPack: options.serverPack };
  }
  const selected = resolvePublicConnection({
    ...cfg,
    loginConfigFile: cfg.loginConfigFile && resolve(botDir, cfg.loginConfigFile),
    viewerAssetsDir: cfg.viewerAssetsDir && resolve(botDir, cfg.viewerAssetsDir),
  });
  const scope = minecraftScope(selected.cfg, cfg.scopeLabel.trim() || selected.scopeLabel);
  // Keep every account/server combination in its own SDK state and journal directory.
  const options = { cfg: selected.cfg, dataDir: join(dataDir, 'connections', scope.scope.slice(3)) };
  return { options, scope, serverPack: selected.preset === 'qiandengji' ? 'qiandengji' as const : 'none' as const };
}

function settingsKey(cfg: Options): string {
  return JSON.stringify([cfg.clientConfig, cfg.scopeLabel, cfg.presentationActivity, cfg.desktopInteraction, cfg.serverPreset,
    cfg.serverAddress, cfg.username, cfg.auth, cfg.version, cfg.loginConfigFile, cfg.viewerPort, cfg.viewerAssetsDir,
    cfg.memoryMode, cfg.memoryProvider, cfg.memoryEndpoint, cfg.memoryModel, cfg.memoryScopeId, cfg.memoryApiKeyEnv, cfg.memoryReadPreference,
    cfg.system1Protocol, cfg.system1Endpoint, cfg.system1Model, cfg.system1ApiKeyEnv, cfg.system1TimeoutMs, cfg.system1CombatMode,
    cfg.retrievalEmbeddingsEndpoint, cfg.retrievalEmbeddingsModel, cfg.retrievalEmbeddingsApiKeyEnv]);
}

function toWorldOutcome(reply: GameReply, body: MinecraftAgentClient, scope?: MinecraftScope) {
  const blobs = reply.blobs?.flatMap(input => {
    if (!('handle' in input)) return [input];
    const stored = body.journal.blob(input.handle);
    return [stored ? { ...stored, fallbackText: input.fallbackText } : input];
  });
  const payload = reply.text || (reply.data ? JSON.stringify(reply.data) : '');
  const execution = reply.execution ? ` [${reply.execution.id} · ${reply.execution.phase}]` : '';
  return {
    text: scope ? `${scopePrefix(scope)}${execution}\n${payload}` : payload,
    ...(blobs?.length ? { blobs } : {}),
    ...(reply.failed ? { failed: true as const } : {}),
  };
}

const definition: WorldDefinition<Options> = {
  id: 'mc-task-agent',
  label: '联机版我的世界',
  defaults: () => ({
    ...setupDefaults, enabled: false, clientConfig: '', scopeLabel: '', presentationActivity: false,
  }),
  configOptions: setupConfigOptions,
  preflight(context) {
    const { cfg } = context;
    if (typeof cfg.clientConfig !== 'string') throw new Error('clientConfig must be a file path or empty.');
    if (typeof cfg.scopeLabel !== 'string' || /[\x00-\x1f\x7f]/.test(cfg.scopeLabel) || cfg.scopeLabel.length > 64) {
      throw new Error('Minecraft task scopeLabel must be a single label of at most 64 characters.');
    }
    if (typeof cfg.presentationActivity !== 'boolean') throw new Error('presentationActivity must be boolean.');
    if (typeof cfg.desktopInteraction !== 'boolean') throw new Error('desktopInteraction must be boolean.');
    if (!configured(cfg)) throw new Error('请先在设置的「联机版我的世界」选择服务器并填写游戏账号。');
    system1Settings(cfg);
    validateSystem1CombatMode(cfg);
    selectedConnection(context);
  },
  describe: {
    tools: [...worldTools, worldChoice, ...qiandengjiTools, desktopResultTool].map(({ name, description, parameters, tags }) => ({ name, description, parameters, tags })),
    events: [
      { type: GAME_CHAT, description: { zh: '同一游戏连接收到的玩家消息。', en: 'Player message from the same game connection.' } },
      { type: CHAT_INTENT, description: { zh: '对当前角色提出、需要进入主循环的游戏行动请求。', en: 'Directed player request for an action in this game connection.' } },
      { type: CHAT_REPLY, description: { zh: '快速交流已处理的简短回执。', en: 'A short receipt for conversation handled asynchronously.' }, trigger: 'piggyback' },
      { type: GAME_COMMUNICATION, description: { zh: '游戏文字及语音发送回执，仅归档。', en: 'Archived evidence for game chat and voice delivery.' } },
      { type: GAME_ACTIVITY, description: { zh: '供舞台读取的当前活动，仅归档。', en: 'Archived scoped activity sample for optional stage presentation.' } },
      { type: OBSERVATION, description: { zh: '当前服务器的世界变化、环境提示或身体反射。', en: 'Native world changes, scene cues or reflexes from this game connection.' } },
      { type: SYSTEM, description: { zh: '当前服务器的系统提示和命令反馈。', en: 'Current server notices and command feedback.' }, trigger: 'piggyback' },
      { type: ANALYSIS, description: { zh: '当前作用域内后台分析的终态。', en: 'Background analysis terminal in the current scope.' }, trigger: 'debounce' },
      { type: SNAPSHOT, description: { zh: '随事件批次采样当前位置、环境、身体与队列。', en: 'Current place, environment, body and queue sampled at event delivery.' }, trigger: 'piggyback', tags: ['snapshot'] },
      { type: MEMORY, description: { zh: '命中本地游戏关系笔记时附带的历史摘要。', en: 'Historical relationship summary piggybacked when local game memory matches.' }, trigger: 'piggyback' },
      { type: EVIDENCE, description: { zh: '带服务器范围和动作编号的原生终态。', en: 'Scoped native action terminal with the original execution ID.' } },
    ],
  },
  create(context): World {
    const { cfg } = context;
    interface ActiveBody {
      reanchorScene(): void;
      lease: symbol;
      body: MinecraftAgentClient;
      scope: MinecraftScope;
      log: Logger;
      settings: string;
      serverPack: ServerPack;
      system1: boolean;
      combatDriver?: HostCombatDriver | null;
      desktopStore?: EventStoreReader;
      activityTimer?: NodeJS.Timeout;
      noteBodyActivity?: (terminalAtMs?: number) => void;
      turnId?: string;
      closingTurn?: Promise<void>;
    }
    let active: ActiveBody | undefined;
    const desktopEnabled = () => active ? Boolean(active.desktopStore) : cfg.desktopInteraction;
    function closeDecisionTurn(instance: ActiveBody) {
      if (instance.closingTurn || !instance.turnId) return instance.closingTurn;
      const turnId = instance.turnId;
      instance.closingTurn = instance.body.endTurn(turnId)
        .then(() => { instance.turnId = undefined; })
        .catch(error => instance.log.warn('Minecraft decision turn did not close', { error: String(error) }))
        .finally(() => { instance.closingTurn = undefined; });
      return instance.closingTurn;
    }
    return {
      id: context.id,
      envPromptVars: () => ({ scopeLabel: active?.scope.scopeLabel || cfg.scopeLabel || 'Minecraft',
        scope: active?.scope.scope ?? 'not connected', desktopGuide: desktopEnabled() ? desktopGuide : '',
        serverGuide: active?.serverPack === 'qiandengji'
          ? 'Qiandengji RPG: open mc_guide for a topic, mc_query for current server facts, mc_skills for observed skills, and mc_window for native menus. Use each native receipt for its actual result.'
          : '' }),
      webUi(language) {
        const status = active?.body.status();
        const preset = !cfg.clientConfig && PUBLIC_SERVER_PRESETS.find(item => item.id === cfg.serverPreset);
        const onboarding = preset && preset.onboardingUrl;
        return {
          label: setupLabel(language),
          config: [setupConfigGroup(language)],
          lamps: setupLamps({ configured: Boolean(active) || configured(cfg), ready: status?.connection?.ready,
            phase: status?.connection?.phase, serverLabel: active?.scope.scopeLabel,
            needsRestart: Boolean(active && active.settings !== settingsKey(cfg)) }, language),
          links: [
            ...(onboarding ? [{ label: language?.startsWith('zh') ? '千灯纪接入指南' : 'Qiandengji setup guide', href: onboarding }] : []),
            ...(status?.links ?? []),
          ],
          panels: [
            setupServerGuidePanel(language), setupAuthPanel(language),
            ...(desktopEnabled() ? [{ id: 'activity', title: !language || language.startsWith('zh') ? 'Minecraft 回执' : 'Minecraft receipts' }] : []),
          ],
          async invoke(panel, method, args) {
            if (panel === 'activity' && method === 'list' && args.length === 0 && desktopEnabled()) {
              const instance = active;
              return { receipts: instance?.desktopStore ? listReceipts(instance.desktopStore, instance.scope.scope) : [] };
            }
            if (panel !== 'account' || method !== 'status' || args.length !== 0) {
              throw new Error('Unknown Minecraft account panel method.');
            }
            const instance = active;
            const result = await readSetupAuth(instance ? () => instance.body.operatorState() : undefined);
            return instance === active ? result : readSetupAuth(undefined);
          },
          promptDocs: [{
            key: 'worlds.mc-task-agent.envPrompt', title: 'Minecraft World', description: 'Scope and game tool contract.',
            path: scopeDocs, role: 'envPrompt',
          }],
        };
      },
      tools() {
        const instance = active;
        if (!instance && !configured(cfg)) return [];
        const mountedPack = instance?.serverPack ?? 'none';
        const qdj = mountedPack === 'qiandengji';
        const playReady = qdj && instance?.body.status().connection?.ready === true;
        const catalog = qdj ? worldTools.filter(tool => tool.name !== 'mc_escape') : worldTools;
        const tools = [...catalog, ...(instance?.system1 ? [worldChoice] : []), ...(playReady ? qiandengjiTools : [])].map((tool): ReturnType<World['tools']>[number] => ({
          ...tool,
          async handler(args, ctx) {
            if (!instance || !active) return { text: 'Minecraft World is not connected.', failed: true };
            if (instance !== active) return { text: 'Minecraft connection changed. Recheck the current scene.', failed: true };
            if (qdj && instance.body.status().connection?.ready !== true) {
              return { text: '千灯纪的登录尚未完成。请先到账号验证检查游戏连接。', failed: true };
            }
            if ('scope' in args && args.scope !== instance.scope.scope) {
              return { text: `${scopePrefix(instance.scope)} The supplied scope belongs to another server. Recheck the current scene.`, failed: true };
            }
            const { body } = instance;
            const communication = communicationNames.has(tool.name);
            let turnId: string | undefined;
            if (!independentNames.has(tool.name) && ctx.role === 'main' && ctx.round !== undefined) {
              await instance.closingTurn;
              if (instance !== active) return { text: 'Minecraft connection changed.', failed: true };
              ctx.signal?.throwIfAborted();
              instance.turnId ??= body.beginTurn().id;
              turnId = instance.turnId;
            }
            const generation = body.executionState();
            const call = packCall(tool.name, args, mountedPack);
            const reply = await body.call(call.name, call.args, { requestId: ctx.callId, signal: ctx.signal, turnId });
            if (instance !== active || !sameGeneration(generation, body.executionState())) {
              return { text: 'Minecraft connection changed. Recheck the current scene before acting again.', failed: true };
            }
            if (!reply.failed && (tool.name === 'mc_do' || tool.name === 'mc_stop' || tool.name === 'mc_script')) {
              instance.noteBodyActivity?.();
            }
            // API 6 can end a turn only at tool-definition level. Release a
            // dynamic SDK boundary after its failed receipt so official Cortico
            // can read the evidence and correct the next tool call.
            if (turnId && reply.control?.endTurnRequested) await closeDecisionTurn(instance);
            return toWorldOutcome(presentPackOutcome(reply, tool.name, mountedPack), body,
              communication ? undefined : observedScope(instance.scope, body.status().facts));
          },
        }));
        if (instance?.desktopStore) {
          tools.push(desktopReceiptQuery(instance.desktopStore, instance.scope.scope, () => active === instance));
        }
        return tools;
      },

      onTurnEnded() {
        if (active) void closeDecisionTurn(active);
      },
      onRunPhase(phase) {
        if (phase.state === 'handoff') active?.reanchorScene();
        const body = active?.body;
        if (!body) return;
        body.publishAgentActivity({ id: `${body.journal.run}:host-phase`, run: body.journal.run,
          at: phase.enteredAt, source: 'system2', kind: 'phase', title: activityTitles[phase.state],
          status: phase.state === 'idle' ? 'completed' : 'running', round: phase.round,
          result: { state: phase.state, running: phase.running.filter(name => name.startsWith('mc_')), retryAt: phase.retryAt },
        });
      },
      async start(worldHost) {
        if (active) return;
        const { options, scope: instanceScope, serverPack } = selectedConnection(context);
        const log = worldHost.log;
        const lease = Symbol(context.id);
        const current = () => active?.lease === lease;
        let pendingScene: { key: string; at: number; after: number; transition: boolean } | undefined;
        let lastScene: SceneAnchor | undefined;
        let transitionResample: { key: string; after: number } | undefined;
        const armScene = (key: string | undefined, eventTime?: string, transition = false) => {
          const now = Date.now();
          if (!key) return;
          const observedAt = eventTime ? Date.parse(eventTime) : NaN;
          const after = Number.isFinite(observedAt) ? observedAt : now - 1500;
          if (pendingScene?.key === key && now - pendingScene.at < 300_000) {
            pendingScene.after = Math.max(pendingScene.after, after);
            pendingScene.transition ||= transition;
            return;
          }
          if (lastScene?.key === key && now - lastScene.at < 10_000) return;
          const ticket = { key, at: now, after, transition };
          pendingScene = ticket;
          const meta: Record<string, unknown> = { ...instanceScope, world: key };
          worldHost.pushDeferred({
            type: SNAPSHOT, tags: ['snapshot'], senderKey: context.id, origin: 'external', meta,
            render: () => {
              if (pendingScene !== ticket) return null;
              pendingScene = undefined;
              if (!current()) return null;
              const status = body.status();
              const scope = observedScope(instanceScope, status.facts);
              // The native engine refreshes its own facts cache. An immediate
              // cue can arrive first. Retry a world transition once on an
              // attested fact sample, without refreshing through a tool call.
              const renderNow = Date.now();
              const parts = status.connection?.ready === true && scope.world === key
                ? currentSceneParts(status.facts, Math.max(ticket.after, renderNow - 1500)) : null;
              if (!parts || (ticket.transition && !Object.keys(parts).length)) {
                if (ticket.transition) transitionResample = { key, after: ticket.after };
                return null;
              }
              const update = formatSceneUpdate(key, parts, lastScene, renderNow, { forceFull: ticket.transition });
              if (!update) return null;
              lastScene = update.next;
              Object.assign(meta, scope);
              return `${scopePrefix(scope)} ${update.header}\n${update.text}`;
            },
          }, { trigger: 'piggyback' });
        };
        const rearmTransitionScene = (status: ReturnType<MinecraftAgentClient['status']>) => {
          if (!transitionResample || status.connection?.ready !== true) return;
          const sample = status.facts;
          const sampledAt = sample?.decisionStability?.sampledAtMs ?? sample?.decision?.sampledAtMs;
          if (typeof sampledAt !== 'number' || !Number.isFinite(sampledAt)
            || sampledAt < Math.max(transitionResample.after, Date.now() - 1500)
            || observedScope(instanceScope, sample).world !== transitionResample.key) return;
          const { key, after } = transitionResample;
          transitionResample = undefined;
          armScene(key, new Date(after).toISOString());
        };
        const decisions = minecraftSystem1(cfg, worldHost, context.secret);
        const idleWake = new IdleReadinessWakePolicy({ initialIdleMs: 60_000, retryAfterCueMs: 120_000 });
        let idleSinceMs: number | null = null;
        const noteBodyActivity = (terminalAtMs?: number) => {
          idleWake.reset();
          idleSinceMs = terminalAtMs ?? null;
        };
        const body = createPackClient({
          ...options, log, agentName: context.botName, timezone: context.timezone,
          autoAcknowledgeBarriers: true, modelFacts: worldHost.modelFacts,
          ...minecraftHostServices(worldHost, context.secret),
          ...(decisions ? { decisions, decisionHistoricalContext: false } : {}),
          resolveBlob: handle => current() ? worldHost.blob(handle) : null,
          eventObservers: [(event, facts) => {
            if (!current() || event.run !== body.journal.run) return;
            const normalized = packHostEvent(event, serverPack);
            const transition = nativeWorldTransition(normalized);
            if (transition) {
              transitionResample = undefined;
              pendingScene = undefined;
              lastScene = undefined;
              noteBodyActivity();
            } else if (transitionResample) rearmTransitionScene(body.status());
            if (normalized.type === 'minecraft.task') {
              noteBodyActivity(normalized.execution?.terminal ? Date.now() : undefined);
            }
            const message = minecraftCommunicationEvent(normalized);
            if (!message) {
              const observation = minecraftObservation(normalized);
              if (!observation) return;
              const scope = observedScope(instanceScope, facts(),
                transition ? { key: transition.to, source: 'vanilla-respawn' } : undefined);
              if (observation.deliver !== false) armScene(scope.world, event.ts, Boolean(transition));
              void worldHost.pushEvent({
                type: observation.type, ts: event.ts, source: context.id, origin: observation.origin ?? event.origin,
                senderKey: observation.senderKey ?? context.id, text: withScopePrefix(scope, observation.text),
                meta: { ...scope, ...observation.meta, ...(transition ? { worldTransition: transition } : {}),
                  nativeType: event.type, bodyRun: event.run, bodyCursor: event.cursor },
              }, { trigger: observation.trigger, deliver: observation.deliver }).catch(error => log.warn('Minecraft observation delivery failed', { error: String(error) }));
              return;
            }
            const incoming = message.kind === 'incoming';
            const scope = observedScope(instanceScope, facts(), message.meta.deliveryWorld);
            if (incoming) armScene(scope.world, message.ts);
            void worldHost.pushEvent({
              type: incoming ? GAME_CHAT : GAME_COMMUNICATION, ts: message.ts, source: context.id, origin: message.origin,
              senderKey: message.senderKey, text: withScopePrefix(scope, message.text),
              meta: { ...message.meta, ...scope, nativeType: event.type, bodyRun: event.run, bodyCursor: event.cursor,
                communicationKind: message.kind },
            }, incoming ? { trigger: message.trigger } : { deliver: false })
              .catch(error => log.warn('Minecraft communication event delivery failed', { error: String(error) }));
          }],
        }, serverPack);
        const combatDriver = createSystem1CombatDriver(cfg, body, decisions, options.cfg.combatOptions, log);
        const instance: ActiveBody = { lease, body, scope: instanceScope, log, settings: settingsKey(cfg), serverPack, system1: Boolean(decisions),
          reanchorScene() {
            // Cortico keeps only the last snapshot of a type in the handoff note.
            // Let the next delivery carry a fresh baseline without waking the model.
            const key = lastScene?.key;
            lastScene = undefined;
            if (!pendingScene && !transitionResample) armScene(key);
          },
          combatDriver, noteBodyActivity,
          ...(cfg.desktopInteraction ? { desktopStore: worldHost.store } : {}) };
        active = instance;
        const pollActivity = () => {
          if (!current()) return;
          const status = body.status();
          rearmTransitionScene(status);
          const now = Date.now();
          if (status.connection?.ready !== true) {
            pendingScene = undefined;
            lastScene = undefined;
            transitionResample = undefined;
            noteBodyActivity();
            return;
          }
          const native = status.facts?.performanceActivity;
          const sampleAge = native ? now - native.observedAt : Infinity;
          if (!native || !Number.isFinite(sampleAge) || sampleAge < 0 || sampleAge > 2 * ACTIVITY_POLL_MS) {
            noteBodyActivity();
            return;
          }
          const ts = new Date(native.observedAt).toISOString();
          const scope = observedScope(instanceScope, status.facts);
          const dimension = scope.world ? status.facts?.world?.dimensionType : undefined;
          if (cfg.presentationActivity) {
            const scopeId = createHash('sha256').update(JSON.stringify([body.journal.run, instanceScope.scope, native.scopeId])).digest('hex');
            void worldHost.pushEvent({ type: GAME_ACTIVITY, ts, source: context.id, origin: 'internal',
              text: '', meta: { ...scope, ...(dimension ? { dimension } : {}),
                performanceActivity: { ...native, scopeId, source: context.id } },
            }, { deliver: false }).catch(error => log.warn('Minecraft performance sample delivery failed', { error: String(error) }));
          }
          if (!scope.world) {
            noteBodyActivity();
            return;
          }
          const busy = native.mode !== 'idle';
          if (busy) idleSinceMs = null;
          else idleSinceMs ??= native.observedAt;
          const cue = idleWake.sample({ nowMs: native.observedAt, ready: true, busy });
          if (cue) {
            const idleSeconds = Math.max(0, Math.floor((native.observedAt - (idleSinceMs ?? native.observedAt)) / 1000));
            const duration = idleSeconds < 60 ? `${idleSeconds} 秒` : `${Math.floor(idleSeconds / 60)} 分钟`;
            armScene(scope.world, ts);
            // Idle samples establish body availability, not an unchanged position or goal.
            const retryRecovery = cue === 'retry'
              ? '\n若仍有可执行目标，按最新回执继续，不要只反复观察或记笔记。mc_do 若因参数被拒且未执行，本轮修正后重新提交；若已执行部分步骤，只续未完成的部分。信息足够就直接行动（如绕路到下一处可达点）；缺资料才查 mc_bag 或 mc_options {"intent":"explore"}。尊重停止要求和明确的等待条件。'
              : '';
            void worldHost.pushEvent({
              type: OBSERVATION, ts, source: context.id, origin: 'external',
              senderKey: context.id,
              text: withScopePrefix(scope, `当前无执行中或排队的身体任务，连续采样空闲约 ${duration}。若现场仍适合，可以按现有计划和授权继续下一步。${retryRecovery}`),
              meta: { ...scope, ...(dimension ? { dimension } : {}), idleReadinessCue: cue, idleSeconds },
            }, { trigger: 'flush' }).catch(error => log.warn('Minecraft idle readiness delivery failed', { error: String(error) }));
          }
        };
        try {
          await body.connect();
          if (current()) {
            combatDriver?.start();
            armScene(observedScope(instanceScope, body.status().facts).world);
            pollActivity();
            instance.activityTimer = setInterval(pollActivity, ACTIVITY_POLL_MS);
            instance.activityTimer.unref();
          }
        }
        catch (error) {
          combatDriver?.stop();
          if (current()) {
            active = undefined;
            await body.disconnect().catch(cleanup => log.warn('Minecraft startup cleanup failed', { error: String(cleanup) }));
          }
          throw error;
        }
      },
      async stop() {
        const previous = active;
        active = undefined;
        clearInterval(previous?.activityTimer);
        previous?.combatDriver?.stop();
        await previous?.body.disconnect();
      },
    };
  },
};

export default definition;
