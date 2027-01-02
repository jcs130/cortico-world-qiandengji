import { personalActivity, personalStart, splitGameSpeech } from './personal-activity.ts';
import { observationCaller, receiptFrameForDecision, presentDecisionRead, runningQueueSubscription, ObservationDisclosure, rotatedRead, travelPoll, movingSummaryPoll, repeatReadKey, pendingEventKey } from './travel-poll.ts';
import { createHash } from 'node:crypto';
import { blockedWorkProjection } from './blocked-work.ts';
import { blockedIdleDecision, type RecentBlock } from './idle-readiness.ts';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { WorldContext, WorldDefinition } from 'cortico/world.ts';
import type { EventStoreReader } from 'cortico/core/types.ts';
import { desktopGuide, desktopReceiptQuery, desktopResultTool, listReceipts } from './desktop.ts';
import { ToolHelpWindow, readToolHelp, acceptedIdleWork, currentIdleWork, describeIdleWork, idleTaskEffect, IdleReadinessWakePolicy,
  resolvedPublicServerAddress, MinecraftTaskWorker, createMinecraftTaskAgentTool, MINECRAFT_TASK_AGENT_TOOL, type MinecraftAgentClient, minecraftCommunicationEvent, type Logger } from 'agent-mc-world/client';
import { bindHostBody, bodyDeliveryKey, bodyGuide, bodyIntention, bodySceneParts, hostBodyEvent, legacyTicketError, workerPolicy, type HostBody, type MinecraftBodyBinding } from './host-body.ts';
import { requestBodyState, hasStableToolState, noteRestriction, voiceRestriction, disclosureSample, replyFeedback, plannerAttribution, admissionTrace, archivedMapOutcome, executionOutcome, interruptedDialogue, dialogueOutcome, companionModeOutcome, companionRecallRefusal, workerBoundary, workerOutcome, workerReadFeedback, connectionRefusal } from './trace.ts';
import { TrackingBarCadence, SkillTitleCadence, trialArchiveField } from '#qiandengji';
import { DisplayedScene, projectMinecraftBatch, projectedSystemPacket, type ProjectableEvent } from './event-view.ts';
import { PlayerHistoryView } from './player-history-view.ts';
import { CompanionSpeechView } from './companion-speech-view.ts';
import type { HostCombatDriver } from 'agent-mc-world/decisions';
import { switchReceipt, contextScopeKey, currentHandoff, unreadyHandoff, waitingForConnection, handoffGoals, handoffProposal, ForegroundAdmission, terminalChatNoop, minecraftScope, observedScope as nativeScope, sameGeneration, scopePrefix, withScopePrefix, type MinecraftScope } from './scope.ts';
import { ANALYSIS, CHAT_INTENT, CHAT_REPLY, currentSceneParts, sceneFooting, EVIDENCE, formatSceneUpdate, isPassiveHudTimer, passiveAmbient, MEMORY, minecraftObservation, nativeWorldTransition, OBSERVATION, type SceneAnchor, scopedPlayerPresence, SNAPSHOT, SYSTEM, takeNearbyGreeting } from './observation.ts';
import { windowActionError, outlines, communicationNames, independentNames, qiandengjiTools, serverControlTool, worldChoice, worldTools } from './tools.ts';
import { createRecovery } from './recovery.ts';
import { practiceOptions, practiceTool } from './practice.ts';
import { createMinecraftWorkerDecider, createSystem1CombatDriver, minecraftHostServices, minecraftSystem1, system1Settings, validateSystem1CombatMode } from './services.ts';
import { createPackClient, listConfiguredServers, loadConnectionFile, packCall, packHostEvent, presentPackOutcome, type ServerPack } from './server-pack.ts';
import { buildServerArrivalNotice, PLUGIN_SERVER_DISCOVERY_GUIDE, recordServerVisit, type ServerVisitLedger } from './server-onboarding.ts';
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
type SceneHint = 'mc-building' | null;
type SceneHintSource = { disclosureSceneHint?(): SceneHint };

const GAME_CHAT = 'mc-task-agent.chat';
const GAME_COMMUNICATION = 'mc-task-agent.communication';
const GAME_ACTIVITY = 'mc-task-agent.activity';
const ACTIVITY_POLL_MS = 5_000;
// Optional extension of the pinned SDK. A moving or unsafe boat, another
// mount and older SDKs all keep the normal busy behavior.
function parkedBoat(activity: { mode: string; observedAt: number; parkedBoatId?: number;
  parkedBoatPosition?: { x: number; y: number; z: number } }, world: string) {
  const { parkedBoatId: id, parkedBoatPosition: point } = activity;
  if (activity.mode !== 'busy' || id == null || !Number.isSafeInteger(id) || id < 0 || !point
    || ![point.x, point.y, point.z].every(Number.isFinite)) return undefined;
  return { id, world, x: point.x, y: point.y, z: point.z, at: activity.observedAt };
}

const release: string = JSON.parse(readFileSync(new URL('../package.json', import.meta.url),'utf8')).version;
const scopeDocs = fileURLToPath(new URL('./ENV_PROMPT.md', import.meta.url));
const bodyDocs = fileURLToPath(new URL('./BODY_ENV_PROMPT.md', import.meta.url));
const activityTitles = {
  idle: '等待新事件', delivering: '接收新事件', model: '正在决定下一步',
  tools: '正在使用工具', backoff: '等待模型重试', handoff: '整理上下文',
};
type GameReply = Awaited<ReturnType<MinecraftAgentClient['call']>>;

function configured(cfg: Options): boolean {
  return Boolean(cfg.clientConfig?.trim() || cfg.username?.trim());
}

const AGENT_SWITCH_COOLDOWN_MS = 120_000;

interface LastConnectedServer {
  serverId?: string;
  scope: string;
  scopeLabel: string;
  publicServerAddress: string | null;
  serverPack: ServerPack;
  at: string;
}

interface SelectedServerChoice {
  clientConfigPath: string;
  serverId: string;
  switchedAt: string;
  reason?: string;
  switchedBy: 'agent' | 'operator';
}

function readStateJson<T>(filePath: string): T | null {
  try {
    return JSON.parse(readFileSync(filePath, 'utf8')) as T;
  } catch {
    return null;
  }
}

function writeStateJson(dir: string, filename: string, value: unknown): void {
  try {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, filename), JSON.stringify(value, null, 2) + '\n', 'utf8');
  } catch { /* best-effort state persistence */ }
}

function selectedConnection({ botDir, dataDir, cfg }: WorldContext<Options>, hostBody?: HostBody, serverOverride?: string) {
  if (hostBody && (cfg.clientConfig.trim() || cfg.serverPreset !== 'custom' || serverOverride)) {
    throw Error('A host body requires a fixed custom profile without clientConfig, server switching or server packs.');
  }
  if (hostBody && validateSystem1CombatMode(cfg) !== 'off') {
    throw Error('The host body controls its own combat. Set system1CombatMode to off.');
  }
  if (cfg.clientConfig.trim()) {
    const configPath = resolve(botDir, cfg.clientConfig);
    let effectiveServer = serverOverride;
    if (effectiveServer === undefined) {
      const saved = readStateJson<SelectedServerChoice>(join(dataDir, 'selected-server.json'));
      if (saved && saved.clientConfigPath === configPath && saved.serverId) {
        const available = listConfiguredServers(configPath);
        if (available.some(s => s.id === saved.serverId)) {
          effectiveServer = saved.serverId;
        }
      }
    }
    const options = loadConnectionFile(configPath, effectiveServer);
    const resolvedLabel = options.activeServerLabel || options.activeServerId || cfg.scopeLabel;
    return {
      options,
      scope: minecraftScope(options.cfg, resolvedLabel),
      serverPack: options.serverPack,
      publicServerAddress: resolvedPublicServerAddress(options.cfg).address,
      activeServerId: options.activeServerId,
      configPath,
    };
  }
  const selected = resolvePublicConnection({
    ...cfg,
    loginConfigFile: cfg.loginConfigFile && resolve(botDir, cfg.loginConfigFile),
    viewerAssetsDir: cfg.viewerAssetsDir && resolve(botDir, cfg.viewerAssetsDir),
  });
  const scope = minecraftScope(hostBody ? { ...selected.cfg, activeServer: hostBody.identity } : selected.cfg,
    cfg.scopeLabel.trim() || selected.scopeLabel);
  // Keep every account/server combination in its own SDK state and journal directory.
  const options = { cfg: selected.cfg, dataDir: join(dataDir, 'connections', scope.scope.slice(3)) };
  return {
    options,
    scope,
    serverPack: selected.preset === 'qiandengji' ? 'qiandengji' as const : 'none' as const,
    publicServerAddress: resolvedPublicServerAddress(selected.cfg).address,
    activeServerId: selected.preset,
    configPath: undefined as string | undefined,
  };
}

function settingsKey(cfg: Options): string {
  return JSON.stringify([cfg.deferToolParameters, cfg.clientConfig, cfg.scopeLabel, cfg.presentationActivity, cfg.desktopInteraction, cfg.serverPreset,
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

const definition = (hostBody?: HostBody) => ({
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
    selectedConnection(context, hostBody);
  },
  describe: {
    tools: (hostBody
      ? [...hostBody.declarations, worldChoice, { ...MINECRAFT_TASK_AGENT_TOOL, name: 'mc_worker' }, desktopResultTool, practiceTool]
      : [...worldTools, worldChoice, serverControlTool, ...qiandengjiTools, desktopResultTool, practiceTool]
    ).map(({ name, description, parameters, tags }) => ({ name, description, parameters, tags })),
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
  create(context): World & {
    requestState(): string|null;
    traceIdentity(): {worldReleaseVersion:string;serverScope:string|null};
    projectEventBatch(events: readonly ProjectableEvent[]): ReadonlyMap<number,string|null>;
    disclosureSceneHint(): SceneHint; envPromptRevision(): string; handoffState(): ReturnType<typeof currentHandoff | typeof unreadyHandoff> } {
    const { cfg } = context;
    const sceneParts = hostBody ? bodySceneParts : currentSceneParts;
    const displayedScene = new DisplayedScene();
    const playerHistory = new PlayerHistoryView();
    const companionSpeech = new CompanionSpeechView();
    interface ActiveBody {
      reanchorScene(): void;
      notifyBodyPlan?(facts: ReturnType<MinecraftAgentClient['status']>['facts']): void;
      lease: symbol;
      body: MinecraftAgentClient;
      scope: MinecraftScope;
      nativeTransition?: { key: string | null; at: number };
      publicServerAddress: string | null;
      activeServerId?: string;
      configPath?: string;
      log: Logger;
      settings: string;
      serverPack: ServerPack;
      system1: boolean;
      practice: boolean;
      recovery?:ReturnType<typeof createRecovery>;
      combatDriver?: HostCombatDriver | null;
      worker?: MinecraftTaskWorker;
      workerBinding?: ReturnType<World['tools']>[number];
      foreground: ForegroundAdmission;
      workerOrigin?: { attempt?: string; lastRequest?: string; id: string; run: string; goal: string; scope: MinecraftScope; boundary?: string; resumable?: boolean };
      workerHost?: Parameters<World['start']>[0];
      desktopStore?: EventStoreReader;
      activityTimer?: NodeJS.Timeout;
      noteBodyActivity?: (terminalAtMs?: number, acceptedId?: string) => void;
      holdIdleWake?: () => void;
      continuingChoice?: (facts: unknown) => string|undefined;
      turnId?: string;
      closingTurn?: Promise<void>;
      stableTools: boolean;
      publicQuietUntil?: number;
      admission?: {id:string; at:number; generation:unknown; step:number; waiting:string};
      noteRefusal?: (at:number) => void;
      chatEpoch?: number;
      observations: ObservationDisclosure;
    }
    let active: ActiveBody | undefined;
    function observedScope(...args: Parameters<typeof nativeScope>): MinecraftScope {
      const scope = nativeScope(...args);
      // Native world transitions arrive before the next decision snapshot.
      // Never attach a cached scene, goal or notification to the wrong level.
      // The transition itself and typed chat carry their own delivery identity.
      const [base, facts, delivery] = args;
      const boundary = !hostBody && active?.scope === base ? active.nativeTransition : undefined;
      if (boundary && delivery == null) {
        const sampled = facts?.decisionStability?.sampledAtMs ?? facts?.decision?.sampledAtMs;
        const identityAt = Date.parse(facts?.world?.observedAt ?? '');
        if (!scope.world || sampled == null || !Number.isFinite(sampled) || sampled < boundary.at) return base;
        // A later authenticated world packet can also settle an unknown
        // destination, including a new login after a short reconnect.
        if (scope.world !== boundary.key && !(identityAt > boundary.at && identityAt <= sampled)) return base;
      }
      // A trusted adapter can identify its level without a Java login packet.
      // Never derive an identity from message text or sender metadata.
      const key = args[1]?.world?.key;
      return hostBody && key ? { ...scope, world: key } : scope;
    }
    function sameWorkerWorld(origin: ActiveBody['workerOrigin'], current: MinecraftScope, status: ReturnType<MinecraftAgentClient['status']>) {
      if (!origin || !current.world || origin.scope.scope !== current.scope || origin.scope.world !== current.world) return false;
      return !hostBody || Boolean(origin.boundary && origin.boundary === bodyDeliveryKey(status));
    }
    function currentWorker(scope: MinecraftScope, status: ReturnType<MinecraftAgentClient['status']>) {
      const summary = active?.worker?.activeSummary();
      if (!hostBody || !summary) return summary;
      const origin = active?.workerOrigin;
      return origin?.id === summary.id && sameWorkerWorld(origin, scope, status) ? summary : undefined;
    }
    let lastAckRead = -Infinity;
    let helpWindow = new ToolHelpWindow();
    function presentHelp(run: string, args: Record<string, unknown>, text: string) {
      const shown = helpWindow.present(run, args, {text});
      return { text: shown.text, repeatReadKey: createHash('sha256').update(run).update(text).digest('hex') };
    }
    let savedHost: Parameters<World['start']>[0] | undefined;
    let switching: Promise<void> | null = null;
    let lastAgentSwitchAtMs = 0;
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
    async function disconnectActive() {
      const previous = active;
      active = undefined;
      if (!previous) return;
      previous.recovery?.reset();
      clearInterval(previous.activityTimer);
      previous.combatDriver?.stop();
      await previous.worker?.close().catch(() => {});
      await previous.body.disconnect().catch(() => {});
    }
    async function connectServer(
      worldHost: Parameters<World['start']>[0],
      serverOverride?: string,
      switchMeta?: { switchedBy: 'agent' | 'operator'; reason?: string },
    ) {
      if (active) return;
      const { options, scope: instanceScope, serverPack, publicServerAddress, activeServerId, configPath } = selectedConnection(context, hostBody, serverOverride);
      const log = worldHost.log;
      const lease = Symbol(context.id);
      displayedScene.reset();
      companionSpeech.reset(); playerHistory.reset();
      const current = () => active?.lease === lease;
      let pendingScene: { key: string; at: number; after: number; transition: boolean } | undefined;
      let lastScene: SceneAnchor | undefined;
      let lastCommentarySnapAt = 0;
      const commentarySceneText = (scope: MinecraftScope, rawParts: Record<string, string> | null | undefined): string | null => {
        if (!rawParts) return null;
        const lines = ['place', 'clock', 'life', 'goals', 'construction']
          .map(k => rawParts[k]?.trim())
          .filter((v): v is string => Boolean(v));
        return lines.length ? `${scopePrefix(scope)} [当前现场]\n${lines.join('\n')}` : null;
      };
      let transitionResample: { key: string; after: number } | undefined;
      const armScene = (key: string | undefined, eventTime?: string, transition = false, travelChanged = false) => {
        const now = Date.now();
        if (!key) return;
        const observedAt = eventTime ? Date.parse(eventTime) : NaN;
        const after = Number.isFinite(observedAt) ? observedAt : now - 1500;
        if (pendingScene?.key === key && now - pendingScene.at < 300_000) {
          pendingScene.after = Math.max(pendingScene.after, after);
          pendingScene.transition ||= transition;
          return;
        }
        if (!travelChanged && lastScene?.key === key && now - lastScene.at < 10_000) return;
        const ticket = { key, at: now, after, transition };
        pendingScene = ticket;
        const meta: Record<string, unknown> = { ...instanceScope, world: key, contextScope: contextScopeKey({ ...instanceScope, world: key }) };
        worldHost.pushDeferred({
          type: SNAPSHOT, tags: ['snapshot'], senderKey: context.id, origin: 'external', meta,
          render: () => {
            if (pendingScene !== ticket) return null;
            pendingScene = undefined;
            if (!current()) return null;
            const status = body.status();
            const scope = observedScope(instanceScope, status.facts);
            const renderNow = Date.now();
            // Expired or withdrawn plans still need a removal patch when
            // physical telemetry is stale. Never replay the old body sample.
            const removing = hostBody && lastScene?.key === key && lastScene.parts.commitments;
            const rawParts = status.connection?.ready === true && scope.world === key
              ? sceneParts(status.facts, Math.max(ticket.after, renderNow - 1500)) ?? (removing ? {} : null) : null;
            if (!rawParts || (ticket.transition && !Object.keys(rawParts).length)) {
              if (ticket.transition) transitionResample = { key, after: ticket.after };
              return null;
            }
            const parts = { ...rawParts };
            if (serverPack==='qiandengji' && parts.currentTrial?.length===350) {
              const trials=status.facts?.parts?.filter(p=>p.key==='currentTrial');
              if (trials?.length===1) parts.currentTrial=trialArchiveField(parts.currentTrial,trials[0]!.text);
            }
            const workerSummary = currentWorker(scope, status);
            if (workerSummary) {
              parts.worker = personalActivity(workerSummary.goal, workerSummary.stepCount, workerSummary.lastStep);
              if (parts.place) parts.place = parts.place.replace('我站着没动', '我暂时没挪位置');
              Object.assign(meta, { workerTaskId: workerSummary.id, workerStepCount: workerSummary.stepCount, workerLastStep: workerSummary.lastStep });
            }
            const update = formatSceneUpdate(key, parts, lastScene, renderNow, {
              forceFull: ticket.transition,
              onSegments: sceneSpans => Object.assign(meta, { sceneSpans,serverPack,bodyRun:body.journal.run }),
            });
            if (!update) return null;
            lastScene = update.next;
            const commentaryText = commentarySceneText(scope, rawParts);
            const footing = sceneFooting(status.facts, key, ticket.after, renderNow);
            if (footing) Object.assign(meta, { footing, bodyRun: body.journal.run });
            Object.assign(meta, scope, { contextScope: contextScopeKey(scope), ...(commentaryText ? { commentary: { text: commentaryText } } : {}) });
            if (commentaryText) lastCommentarySnapAt = renderNow;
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
      const trackingBars = new TrackingBarCadence();
      const skillTitles = new SkillTitleCadence();
      const nearbyGreetingsOffered = new Map<string, number>();
      const recentLessons = new Map<string, number>();
      let offeredChallenge: string | undefined;
      const idleWake = new IdleReadinessWakePolicy({ initialIdleMs: 10_000, retryAfterCueMs: 20_000,
        recheckAfterRetryMs: 25_000, maxRechecks: 3 });
      // Older public SDKs only schedule cues. A newer SDK additionally
      // owns progress comparison across wake windows and harmless reads.
      const continuity = idleWake as IdleReadinessWakePolicy & {
        followThrough?(facts: unknown, now:number): {slot:number;revision:number;observations:number;note:string}|undefined;
        preparationOpportunity?(facts: unknown, now:number): string | undefined;
        clearFollowThrough?():void;
      };
      let rechecked = false;
      // Only a newly completed step on the same board can make a recheck
      // useful again. Reads, text edits and switching slots are not progress.
      const checkedSteps = new Map<number,number>();
      let pendingReview: readonly {slot:number;revision:number}[] | undefined;
      // The pinned baseline predates the bounded refusal recheck. Do not
      // invent a second timer or disturb its movement and human-input resets.
      const refusalPolicy: { noteRefusal?(at:number):void; clearRefusals?():void } =
        idleWake as IdleReadinessWakePolicy & { noteRefusal?(at:number):void; clearRefusals?():void };
      let refusedAt = 0;
      let idleSinceMs: number | null = null;
      let anchor: ReturnType<typeof parkedBoat>;
      let cursorKey: string | undefined;
      const resetIdleClock = () => {
        idleWake.reset();
        checkedSteps.clear();
        pendingReview = undefined;
        rechecked = false;
        refusedAt = 0;
        idleSinceMs = null;
        anchor = undefined;
        cursorKey = undefined;
      };
      let idleHeld = false;
      let nativeIdleScope: string | undefined;
      let recentBlock: RecentBlock | undefined;
      const currentBlock = (now: number) => recentBlock && recentBlock.at <= now
        && now - recentBlock.at <= 10 * 60_000 ? recentBlock : undefined;
      const observations = new ObservationDisclosure();
      const obstacles = blockedWorkProjection();
      const noteBodyActivity = (terminalAtMs?: number, acceptedId?: string) => {
        observations.reset();
        // Queue admission can be followed by an immediate no-op (e.g. an
        // already satisfied horizontal goto). The live queue suppresses wakes
        // while busy. Let a verified effect clear the outstanding failure.
        if (acceptedId && currentBlock(Date.now())) return;
        resetIdleClock();
        idleSinceMs = terminalAtMs ?? null;
        if (acceptedId) idleHeld = false;
        recentBlock = undefined;
      };
      const holdIdleWake = () => {
        continuity.clearFollowThrough?.();
        resetIdleClock();
        idleHeld = true;
        recentBlock = undefined;
      };
      const services = minecraftHostServices(worldHost, context.secret, join(context.dataDir,'mc-task-agent'));
      let practice: ReturnType<typeof practiceOptions>;
      try {
        practice = practiceOptions(context.botDir, options.dataDir, services.cognition, async event => {
          if (!current()) return;
          await worldHost.pushEvent({ type: ANALYSIS, source: context.id, ts: new Date().toISOString(), origin: 'internal',
            text: withScopePrefix(instanceScope, `Harness² ${event.id} ${event.status}，候选通过=${event.eligible ?? '未知'}。未采用。用 mc_practice result 查验。`),
            meta: { ...instanceScope, analysis: { jobId:event.id,kind:'practice',status:event.status,eligible:event.eligible,adopted:false } },
          }, { trigger: 'debounce' });
        });
      } catch {
        log.warn('Invalid optional Harness² configuration. Practice is disabled.');
      }
      let recovery:ReturnType<typeof createRecovery>;
      if (practice && services.cognition) {
        try {
          recovery=createRecovery({practice,cognition:services.cognition,botDir:context.botDir,dataDir:options.dataDir,
            agent:context.botName||context.id,log:message=>log.info(message)});
        } catch { log.warn('Optional recovery policy unavailable; normal play continues.'); }
      }
      const body = createPackClient({
        ...options, log, agentName: context.botName, timezone: context.timezone,
        autoAcknowledgeBarriers: true, modelFacts: worldHost.modelFacts,
        ...services, ...(practice ? { practice } : {}),
        ...(decisions ? { decisions, decisionHistoricalContext: false } : {}),
        resolveBlob: handle => current() ? worldHost.blob(handle) : null,
        eventObservers: [(event, facts) => {
          if (!current() || event.run !== body.journal.run) return;
          const normalized = hostBody ? hostBodyEvent(event) : packHostEvent(event, serverPack);
          // Never sample the current scene or reset a live guard for archived body tasks.
          if (!hostBody && normalized.type==='minecraft.task' && event.contextDelivery==='archive-only') {
            const taskOutcome=archivedMapOutcome(event,serverPack==='qiandengji'?'mymc':'minecraft');
            if (!taskOutcome) return;
            if (active?.admission?.id===taskOutcome.taskId) active.admission=undefined;
            void worldHost.pushEvent({type:OBSERVATION,ts:event.ts,source:context.id,origin:event.origin,
              senderKey:context.id,text:'已归档原任务终态。',meta:{scope:instanceScope.scope,priorMap:true,
                taskOutcome,serverPack,nativeType:event.type,bodyRun:event.run,bodyCursor:event.cursor}},
              {trigger:'piggyback',deliver:false}).catch(error=>log.warn('Prior map task indexing failed',{error:String(error)}));
            return;
          }
          // Generic archive events intentionally bypass minecraftObservation.
          // A verified server receipt still belongs in the causal index. Pass
          // only the outcome to the host journal, never the raw text or a wake.
          if (serverPack==='qiandengji' && !hostBody && event.type==='mymc.event' && event.source==='mymc'
              && event.origin==='external' && event.senderKey==='minecraft' && !event.execution
              && event.contextDelivery==='archive-only' && event.trigger==='piggyback' && !isPassiveHudTimer(normalized)) {
            const {receiptSource,companionObservation} = event.meta??{};
            const boundary=receiptSource==='scope-ended' ? interruptedDialogue(companionObservation,event.run) : undefined;
            if (!boundary && receiptSource!=='server-push' && receiptSource!=='explicit-read') return;
            const taskOutcome=boundary?.taskOutcome ?? companionModeOutcome(companionObservation,event.run)
              ?? (receiptSource==='explicit-read' ? dialogueOutcome(companionObservation,event.run)
                : companionRecallRefusal(companionObservation,event.run));
            if (!taskOutcome) return;
            // facts() already describes the next level. Never relabel the old request.
            const scope=boundary ? {...instanceScope,world:boundary.from} : observedScope(instanceScope,facts());
            void worldHost.pushEvent({type:OBSERVATION,ts:event.ts,source:context.id,origin:event.origin,
              senderKey:context.id,text:'已记录伙伴操作回执。',meta:{...scope,contextScope:contextScopeKey(scope),
                ...(boundary ? {priorMap:true,deliveryUnknown:true} : {}),
                taskOutcome,serverPack,receiptSource,nativeType:event.type,bodyRun:event.run,bodyCursor:event.cursor}},
              {trigger:'piggyback',deliver:false}).catch(error=>log.warn('Receipt indexing failed',{error:String(error)}));
            return;
          }
          // A body dimension event invalidates prior context. Its payload is
          // never authoritative for the next level, which comes from facts().
          const bodyTransition = hostBody && event.type === 'minecraft.dimension';
          const transition = nativeWorldTransition(normalized);
          if ((normalized.type === 'minecraft.task' || normalized.type === 'minecraft.method')
              && normalized.execution?.terminal) {
            observations.reset();
            if (active && active.admission?.id === normalized.execution.id) active.admission = undefined;
          }
          if (transition || bodyTransition) {
            obstacles.reset();
            if (active?.workerOrigin) active.workerOrigin = undefined;
            recovery?.reset();
            recentLessons.clear();
            if (active) { active.publicQuietUntil = 0; active.chatEpoch = (active.chatEpoch ?? 0) + 1; }
            const at = Date.parse(event.ts);
            if (active && Number.isFinite(at) && (!active.nativeTransition || at >= active.nativeTransition.at)) {
              active.nativeTransition = { key: transition?.to ?? null, at };
            }
            transitionResample = undefined;
            pendingScene = undefined;
            lastScene = undefined;
            continuity.clearFollowThrough?.();
            noteBodyActivity();
          } else if (transitionResample) rearmTransitionScene(body.status());
          if (normalized.type === 'minecraft.task' && !idleHeld && !normalized.meta?.priorMap && event.contextDelivery !== 'archive-only') {
            const receipt = normalized.execution;
            if (idleTaskEffect(normalized)) {
              const steps = receipt?.evidence?.steps;
              if (Array.isArray(steps) && steps.some(step => (step?.outcome === 'ok' || step?.outcome === 'partial') &&
                step.observedEffect?.schema === 'agent-mc-observed-effect/v1' &&
                (step.observedEffect.changed?.target === true || step.observedEffect.changed?.inventory === true)))
                continuity.clearFollowThrough?.();
              noteBodyActivity(Date.now());
            }
            if (receipt?.kind === 'task' && receipt.terminal && (receipt.phase === 'blocked' || receipt.phase === 'partial')
              && !normalized.meta?.workerOwnedExecution && !active?.worker?.ownsExecution(receipt.kind, receipt.id)) {
              const at = Date.parse(event.ts);
              // Without a measured effect a partial does not supersede the
              // SDK's last blocked task. Keep the same receipt/time pair.
              if (Number.isFinite(at) && at <= Date.now() && (!recentBlock || at > recentBlock.at)
                && (receipt.phase === 'blocked' || !currentBlock(at))) {
                recentBlock = { id: receipt.id, at, lateCues: currentBlock(at)?.lateCues ?? 0 };
              }
            }
          }
          const message = minecraftCommunicationEvent(normalized);
          if (!message) {
            const terminalTask = normalized.type === 'minecraft.task' && normalized.execution?.terminal;
            const taskFacts = terminalTask ? facts() : null;
            const hint = terminalTask && !idleHeld && !active?.worker?.activeSummary()
              ? obstacles.describe(normalized, taskFacts, Date.now()) : undefined;
            const observation = minecraftObservation(normalized, recentLessons, hint);
            if (!observation) return;
            const currentFacts = terminalTask ? taskFacts : facts();
            const scope = observedScope(instanceScope, currentFacts,
              transition ? { key: transition.to, source: 'vanilla-respawn' } : undefined);
            const nowMs = Date.now();
            const presence = scopedPlayerPresence(normalized, { scope, nowMs, transition: active?.nativeTransition,
              sampledAtMs: currentFacts?.decisionStability?.sampledAtMs ?? currentFacts?.decision?.sampledAtMs });
            if (presence === 'drop') return;
            const greeting = presence && takeNearbyGreeting(presence, scope, nowMs, nearbyGreetingsOffered);
            const workerOwned = normalized.meta?.workerOwnedExecution === true
              || Boolean(normalized.execution && active?.worker?.ownsExecution(normalized.execution.kind, normalized.execution.id));
            const suppressWorkerSubstep = workerOwned && (normalized.type === 'minecraft.task' || normalized.type === 'minecraft.method');
            const workerRunning = Boolean(active?.worker?.activeSummary());
            const isCriticalSurvival = observation.trigger === 'interrupt'
              || /掉血|濒死|阵亡|死亡|岩浆|溺水|窒息|苦力怕要炸|\[反射\]/u.test(observation.text);
            if (isCriticalSurvival) observations.reset();
            let applied;
            if(recovery && !suppressWorkerSubstep && observation.deliver!==false && normalized.type==='minecraft.task'
                && normalized.execution?.terminal && !normalized.meta?.priorMap) {
              try { applied = recovery.observe(scope,normalized.execution); }
              catch { log.warn('Recovery probe skipped. Primary task receipt retained.'); }
            }
            const taskOutcome = executionOutcome(normalized.execution,observation.meta) ??
              (serverPack === 'qiandengji' ? dialogueOutcome(normalized.meta?.companionObservation,event.run) : undefined);
            const effectiveTrigger = workerRunning && normalized.type === 'minecraft.event'
              && !transition && !bodyTransition && !isCriticalSurvival && observation.trigger !== 'piggyback'
              ? 'piggyback' : observation.trigger;
            if (transition || bodyTransition) { trackingBars.reset(); skillTitles.reset(); }
            const displayOnly = serverPack === 'qiandengji' && !hostBody && !isCriticalSurvival && !transition && !bodyTransition
              && !presence && !taskOutcome && !applied && observation.type===OBSERVATION && observation.deliver!==false
              && event.source==='mymc' && event.type==='mymc.event' && event.senderKey==='minecraft'
              && event.trigger==='debounce' && !!event.run && !event.execution;
            const area=displayOnly ? JSON.stringify([contextScopeKey(scope), event.run]) : '';
            const quietTracking = displayOnly && trackingBars.archiveOnly(area,event.meta?.bossBar,event.text,Date.parse(event.ts));
            const passiveTitle = displayOnly && effectiveTrigger==='debounce' && event.origin==='external' &&
              !Object.keys(event.meta??{}).length && skillTitles.piggyback(area,event.text,Date.parse(event.ts));
            if (!suppressWorkerSubstep && !quietTracking && observation.deliver !== false) armScene(scope.world, event.ts, Boolean(transition));
            void worldHost.pushEvent({
              type: observation.type, ts: event.ts, source: context.id, origin: observation.origin ?? event.origin,
              senderKey: presence?.account ?? observation.senderKey ?? context.id,
              text: withScopePrefix(scope, `${observation.text}${applied ? "\n[恢复方法] "+applied.text : ""}${greeting ? '这是可见的近场相遇，安全时可以主动简短打招呼。' : ''}`),
              meta: { ...scope, ...observation.meta, ...(applied ? { recoveryProbe:applied } : {}), contextScope: contextScopeKey(scope), ...(transition ? { worldTransition: transition } : {}),
                ...(observation.type === OBSERVATION && passiveAmbient(normalized) ? { passiveAmbient: true } : {}),
                ...(presence ? { playerPresence: { ...presence, ...(greeting ? { greetingOpportunity: true } : {}) } } : {}),
                ...(workerOwned ? { workerOwnedExecution: true } : {}),
                ...(taskOutcome ? { taskOutcome } : {}),
                serverPack,
                ...(normalized.type === 'minecraft.event' && normalized.meta?.bossBar ? {bossBar:normalized.meta.bossBar} : {}),
                ...(normalized.type === 'minecraft.event' && normalized.meta?.serverQuery ? {queryNotice:true} : {}),
                ...(observation.type===SYSTEM && !normalized.meta?.companionSpeech && normalized.meta?.channel==='system'
                  && normalized.meta.senderKind!=='companion' && normalized.meta.senderKind!=='npc'
                  && (event.senderKey==='minecraft' || event.senderKey==='server-extension') ? {systemState:true,
                    ...(serverPack==='qiandengji' && normalized.text.length>1000 && !applied && !greeting
                      ? projectedSystemPacket(normalized.text) : {})} : {}),
                nativeType: event.type, bodyRun: event.run, bodyCursor: event.cursor },
            }, suppressWorkerSubstep || quietTracking ? { trigger: 'piggyback', deliver: false } : { trigger: passiveTitle ? 'piggyback' : effectiveTrigger, deliver: observation.deliver }).catch(error => log.warn('Minecraft observation delivery failed', { error: String(error) }));
            if (terminalTask && !suppressWorkerSubstep && !quietTracking && observation.deliver !== false
              && nowMs - lastCommentarySnapAt >= 20_000) {
              queueMicrotask(() => {
                if (!current()) return;
                const postNow = Date.now();
                if (postNow - lastCommentarySnapAt < 20_000) return;
                const latestStatus = body.status();
                if (latestStatus.connection?.ready !== true) return;
                const latestScope = observedScope(instanceScope, latestStatus.facts);
                const freshParts = sceneParts(latestStatus.facts, postNow - 10_000);
                const text = commentarySceneText(latestScope, freshParts);
                if (!text) return;
                lastCommentarySnapAt = postNow;
                void worldHost.pushEvent({
                  type: SNAPSHOT,
                  ts: new Date(postNow).toISOString(),
                  source: context.id,
                  origin: 'external',
                  senderKey: context.id,
                  tags: ['snapshot'],
                  text,
                  meta: { ...latestScope, contextScope: contextScopeKey(latestScope), serverPack, bodyRun: body.journal.run, commentary: { text } },
                }, { trigger: 'piggyback', deliver: false }).catch(() => {});
              });
            }
            return;
          }
          const incoming = message.kind === 'incoming';
          const scope = observedScope(instanceScope, facts(), message.meta.deliveryWorld);
          if (incoming) {
            observations.reset();
            refusedAt = 0;
            refusalPolicy.clearRefusals?.();
            // A fresh input can be a private reply. Weather, status and speech
            // playback must not re-arm an unsolicited public draft.
            if (active) { active.publicQuietUntil = 0; active.chatEpoch = (active.chatEpoch ?? 0) + 1; }
            armScene(scope.world, message.ts);
          }
          void worldHost.pushEvent({
            type: incoming ? GAME_CHAT : GAME_COMMUNICATION, ts: message.ts, source: context.id, origin: message.origin,
            senderKey: message.senderKey, text: withScopePrefix(scope, message.text),
            meta: { ...message.meta, ...scope, contextScope: contextScopeKey(scope), nativeType: event.type, bodyRun: event.run, bodyCursor: event.cursor,
              communicationKind: message.kind },
          }, incoming ? { trigger: message.trigger } : { deliver: false })
            .catch(error => log.warn('Minecraft communication event delivery failed', { error: String(error) }));
        }],
      }, serverPack, hostBody);
      const combatDriver = createSystem1CombatDriver(cfg, body, decisions, options.cfg.combatOptions, log);
      const workerDecider = createMinecraftWorkerDecider(worldHost, context.secret);
      const foreground = new ForegroundAdmission();
      const worker = workerDecider ? new MinecraftTaskWorker(body, {
        ...workerPolicy(body, async (input, signal) => {
          await foreground.wait(signal);
          const decision = await workerDecider(input, signal);
          // A foreground request can also arrive while the model is deciding.
          await foreground.wait(signal);
          return decision;
        }),
        cooperative: true,
        windowed: true,
        watchdogLimit: 3,
        maxTurns: 14,
        timeoutMs: 240_000,
        // The SDK worker intersects this allow-list with live tools on each turn.
        tools: hostBody ? hostBody.declarations.map(tool => tool.name) : [
          'do', 'observe', 'bag', 'window', 'queue', 'check', 'blueprint',
          'script', 'options', 'help', 'tool_help',
          'map', 'memory', 'policy', 'review_view',
          ...(serverPack === 'qiandengji'
            ? ['query', 'query_receipt', 'guide', 'skills', 'task_action', 'cast', 'companions', 'combat_tactic', 'flight_plan', 'railway']
            : ['escape']),
        ].map(suffix => `${body.toolPrefix}_${suffix}`),
        onEvent: event => {
          if (!current()) return;
          if (event.type === 'minecraft.task_agent.accepted') {
            const meta = event.meta as { goal?: string; resumed?: boolean };
            const goalText = typeof meta.goal === 'string' && meta.goal.trim() ? meta.goal.trim().slice(0, 120) : '手头的事';
            const status = body.status();
            const scope = observedScope(instanceScope, status.facts);
            instance.workerOrigin = { attempt:'worker:'+event.id, id: event.taskId, run: event.bodyRun, goal: goalText, scope, boundary: hostBody ? bodyDeliveryKey(status) : undefined };
            armScene(scope.world, event.ts, false, true);
            void worldHost.pushEvent({
              type: OBSERVATION,
              ts: event.ts,
              source: context.id,
              origin: 'external',
              senderKey: context.id,
              text: withScopePrefix(scope, `[正在做任务] 我${meta.resumed ? '接着做' : '开始尝试'}「${goalText}」。这只是计划，结果还没确认。`),
              meta: { ...scope, contextScope: contextScopeKey(scope), workerTaskId: event.taskId,
                bodyRun:event.bodyRun, serverPack, workerAttempt:instance.workerOrigin.attempt,
                workerPhase: meta.resumed ? 'resumed' : 'accepted' },
            }, { trigger: 'piggyback' }).catch(() => {});
            return;
          }
          if (event.type !== 'minecraft.task_agent.progress') return;
          const meta = event.meta as { stage?: string; step?: { requestId?: string; tool?: string; failed?: boolean; execution?: { phase?: string } }; stepCount?: number; steered?: string };
          // An accepted resume replaces workerOrigin. A stored step from a previous
          // window is not evidence of a fresh request on this attempt.
          const currentAttempt = instance.workerOrigin;
          if (currentAttempt?.id === event.taskId && currentAttempt.run === event.bodyRun
              && typeof meta.step?.requestId === 'string' && meta.step.requestId) currentAttempt.lastRequest = meta.step.requestId;
          const isMilestone = (meta.stage === 'terminal' || (meta.stage === 'returned' && !meta.step?.execution))
            && typeof meta.stepCount === 'number' && meta.stepCount > 0 && meta.stepCount % 4 === 0;
          if (!isMilestone && !meta.steered) return;
          const status = body.status();
          const scope = observedScope(instanceScope, status.facts);
          if (instance.workerOrigin?.id !== event.taskId || !sameWorkerWorld(instance.workerOrigin, scope, status)) return;
          armScene(scope.world, event.ts, false, false);
          const msg = meta.steered
            ? `[正在做任务] 我调整了做法：${meta.steered.slice(0, 140)}`
            : `[正在做任务] 我${meta.step?.failed ? '刚才那步没做成，还在试' : '还在继续'}。`;
          void worldHost.pushEvent({
            type: OBSERVATION,
            ts: event.ts,
            source: context.id,
            origin: 'external',
            senderKey: context.id,
            text: withScopePrefix(scope, msg),
            meta: { ...scope, contextScope: contextScopeKey(scope), workerTaskId: event.taskId,
              ...(instance.workerOrigin.run===event.bodyRun ? {bodyRun:event.bodyRun, serverPack, workerAttempt:instance.workerOrigin.attempt} : {}),
              workerProgressStep: meta.stepCount, workerLastTool: meta.step?.tool, workerLastPhase: meta.step?.execution?.phase, workerLastFailed: meta.step?.failed },
          }, meta.steered ? { trigger: 'piggyback' } : { trigger: 'piggyback', deliver: false }).catch(() => {});
        },
      }) : undefined;
      const instance: ActiveBody = { lease, body, scope: instanceScope, publicServerAddress, activeServerId, configPath, log, settings: settingsKey(cfg), serverPack, system1: Boolean(decisions),
        // A hot prefix must survive transient playback, chat and read windows.
        // The current body owns the advisory state and all dispatch checks.
        stableTools: hasStableToolState && context.secret('CORTICO_MINECRAFT_STABLE_TOOLS')?.trim()==='1',
        combatDriver, worker, foreground, workerHost: worldHost, observations, noteBodyActivity, holdIdleWake, practice: Boolean(practice), recovery,
        continuingChoice(facts) {
          if (hostBody || idleHeld || worker?.activeTask() || instance !== active) return;
          return (idleWake as {continuingChoice?(facts:unknown,now:number):string|undefined})
            .continuingChoice?.(facts,Date.now());
        },
        noteRefusal(at) {
          refusedAt = at;
          refusalPolicy.noteRefusal?.(at);
        },
        notifyBodyPlan: hostBody ? facts => {
          const key = facts?.world?.key;
          if (key && bodyIntention(facts) !== (lastScene?.key === key ? lastScene.parts.commitments : undefined))
            armScene(key, undefined, false, true);
        } : undefined,
        reanchorScene() {
          displayedScene.reset();
          companionSpeech.reset(); playerHistory.reset();
          const key = lastScene?.key ?? observedScope(instanceScope, body.status().facts).world;
          lastScene = undefined;
          if (pendingScene) {
            pendingScene.transition = true;
          } else if (key && !transitionResample) {
            armScene(key, undefined, true, true);
          }
        },
        ...(cfg.desktopInteraction ? { desktopStore: worldHost.store } : {}) };
      active = instance;
      const pollActivity = () => {
        if (!current()) return;
        const status = body.status();
        rearmTransitionScene(status);
        const now = Date.now();
        const ready = status.connection?.ready === true;
        if (ready && !pendingScene) instance.notifyBodyPlan?.(status.facts);
        if (!ready) {
          if (status.connection?.ready === false) instance.nativeTransition = undefined;
          observations.reset();
          pendingScene = undefined;
          lastScene = undefined;
          transitionResample = undefined;
        } else if (!pendingScene && !transitionResample) {
          const scope = observedScope(instanceScope, status.facts);
          const key = scope.world;
          const previous = key && lastScene?.key === key ? lastScene.parts.travelOptions : undefined;
          const previousWorker = key && lastScene?.key === key ? lastScene.parts.worker : undefined;
          const hasWorker = Boolean(currentWorker(scope, status));
          if (key && ((previousWorker !== undefined) !== hasWorker)) {
            armScene(key, undefined, false, true);
          } else if (key && (previous || status.facts?.parts?.some(part => part.key === 'travelOptions'))) {
            const parts = sceneParts(status.facts ?? null, now - 1500);
            if (parts && parts.travelOptions !== previous) armScene(key, undefined, false, true);
          }
        }
        const native = status.facts?.performanceActivity;
        const sampleAge = native ? now - native.observedAt : Infinity;
        if (!ready || !native || !Number.isFinite(sampleAge) || sampleAge < 0 || sampleAge > 2 * ACTIVITY_POLL_MS) {
          resetIdleClock();
          if (!ready) {
            continuity.clearFollowThrough?.();
            obstacles.reset();
            nativeIdleScope = undefined;
            recentBlock = undefined;
          }
          return;
        }
        const ts = new Date(native.observedAt).toISOString();
        const scope = observedScope(instanceScope, status.facts);
        const dimension = scope.world ? status.facts?.world?.dimensionType : undefined;
        const workerActive = Boolean(worker?.activeTask());
        if (cfg.presentationActivity) {
          const scopeId = createHash('sha256').update(JSON.stringify([body.journal.run, instanceScope.scope, native.scopeId])).digest('hex');
          const effectiveMode = workerActive && native.mode === 'idle' ? 'busy' : native.mode;
          void worldHost.pushEvent({ type: GAME_ACTIVITY, ts, source: context.id, origin: 'internal',
            text: '', meta: { ...scope, contextScope: contextScopeKey(scope), ...(dimension ? { dimension } : {}),
              performanceActivity: { ...native, mode: effectiveMode, scopeId, source: context.id } },
          }, { deliver: false }).catch(error => log.warn('Minecraft performance sample delivery failed', { error: String(error) }));
        }
        if (!scope.world) {
          resetIdleClock();
          return;
        }
        if (idleHeld) return;
        if (nativeIdleScope && nativeIdleScope !== native.scopeId) noteBodyActivity();
        nativeIdleScope = native.scopeId;
        const busy = native.mode === 'travel';
        const boat = parkedBoat(native, scope.world);
        // A settled player cursor suppresses animations, but still needs a planner.
        // Do not inherit elapsed time across a window, worker, danger, or changed stack.
        const cursor = !workerActive && !boat && native.mode === 'busy' ? native.inventoryRecovery : undefined;
        const nextCursor = cursor ? JSON.stringify([cursor.item, cursor.count, cursor.free]) : undefined;
        if (nextCursor !== cursorKey) {
          resetIdleClock();
          cursorKey = nextCursor;
        }
        if (anchor && (!boat || anchor.id !== boat.id || anchor.world !== boat.world
          || boat.at < anchor.at || boat.at - anchor.at > 2 * ACTIVITY_POLL_MS
          || Math.hypot(boat.x - anchor.x, boat.y - anchor.y, boat.z - anchor.z) > 0.2)) resetIdleClock();
        if (boat) {
          if (!anchor) {
            resetIdleClock();
            anchor = boat;
          }
          anchor.at = boat.at;
        }
        if (workerActive || (native.mode === 'busy' && !boat && !cursor)) {
          // Attached bodies must prove a new idle interval after native work.
          // A transient busy sample during a local read must not consume or
          // restart the bounded follow-up for a still-unfinished goal.
          if (hostBody) resetIdleClock();
          else if (workerActive) idleSinceMs = null;
          return;
        }
        if (busy) { idleSinceMs = null; rechecked = false; }
        else idleSinceMs ??= native.observedAt;
        const work = currentIdleWork(status.facts, now);
        const meal = work && 'meal' in work && !!work.meal;
        const block = currentBlock(native.observedAt);
        const decision = !hostBody && block && work ? blockedIdleDecision(status.facts, block) : undefined;
        const late = rechecked && decision?.late === true;
        // Older SDKs omit parkedOpportunity. A pause by itself never buys
        // another wake. Leave authorization, stops and worker ownership here.
        const policy = idleWake as IdleReadinessWakePolicy & {
          parkedOpportunity?(facts: typeof status.facts, now: number, explore: boolean): { advice: string; due: boolean } | undefined;
        };
        // A past terminal receipt is diagnostic, not ownership of an idle body.
        // The SDK checks current blockers and agreements. Keep the old receipt
        // for context but don't spend this board's one later cue prematurely.
        const alternative = !rechecked && !hostBody && work && !boat && !cursor && !busy
          ? policy.parkedOpportunity?.(status.facts, now, !!decisions) : undefined;
        const help = !busy && !hostBody && !cursor && !meal && !boat
          ? status.facts?.parts?.find(p=>p.key==='commitments')?.text.match(/【互助】[^。\n]*(?:。(?!\s*有效约定：)[^。\n]*){0,4}。?/u)?.[0]
          : undefined;
        const activeStep = !hostBody && !busy && !meal && !boat && !cursor && !block ? work?.goal : undefined;
        // Optional scoped advice from the selected pack, never an instruction
        // from chat. Reuse the SDK wake budget; don't run a second scheduler.
        // Public SDKs predating the optional readiness and solo-work fields
        // may still load this adapter. Missing fields supply no positive evidence.
        const readiness=(status.facts as (typeof status.facts & {readiness?:{
          pausedGoalsOnly?:boolean;engaging?:boolean;escaping?:boolean;submerged?:boolean;
          collaboration?:unknown;commandBusy?:boolean;windowId?:number|null;
        }}))?.readiness, queue=status.facts?.liveQueue;
        const ownerBusy=work && (('collaborationWait' in work && work.collaborationWait)
          || work.furnace || ('parked' in work && work.parked) || ('bodyReady' in work && work.bodyReady)
          || ('intention' in work && work.intention));
        const recovery = !hostBody && !busy && !meal && !boat && !cursor && !block && !help &&
          !activeStep && !ownerBusy && !readiness?.pausedGoalsOnly &&
          !readiness?.engaging && !readiness?.escaping && !readiness?.submerged &&
          !readiness?.collaboration && !readiness?.commandBusy && readiness?.windowId==null &&
          !queue?.running && !queue?.hold && !queue?.waiting?.length
          ? status.facts?.parts?.find(p=>p.key==='projectRecovery')?.text?.slice(0,210) : undefined;
        // A bound goal may disappear from the actionable view while its
        // proof expires. Never convert that into a pause or permission to act.
        const review = !hostBody && !busy && !meal && !boat && !cursor && work &&
          'admissionReview' in work ? work.admissionReview as readonly {slot:number;revision:number}[]|undefined : undefined;
        if (review) pendingReview = review;
        const verified = !!activeStep && pendingReview?.some(row => activeStep.slot === row.slot &&
          activeStep.revision === row.revision) === true;
        if (busy || (activeStep && !verified)) pendingReview = undefined;
        const priorStep = activeStep && checkedSteps.get(activeStep.slot);
        const advanced = !!activeStep && priorStep !== undefined && activeStep.completed > priorStep
          && activeStep.completed < activeStep.total;
        const recheck = rechecked ? late || advanced || verified : !!(recovery || review || alternative?.due || help || meal || work?.goal || work?.blockedBuild || (block && !alternative) || (hostBody && bodyIntention(status.facts)));
        // Share the SDK's bounded wake budget. A concrete prerequisite can change
        // an idle decision even if the board has not advanced. Never wake a held body.
        const preparation = !hostBody && !boat && !cursor && !busy && !meal && !help
          && !advanced && !late && !alternative?.due && !decision && work
          ? continuity.preparationOpportunity?.(status.facts, now) : undefined;
        const sample = { nowMs: native.observedAt, ready: true, busy, recheck, preparation: !!preparation };
        const normalCue = idleWake.sample(sample);
        // The SDK owns elapsed time, eligibility and the independent alternative.
        // Older SDKs retain their original bounded sequence. Never dispatch here.
        const fallback = !normalCue && !hostBody && !busy && !workerActive && !cursor && !boat &&
          !meal && work && !idleHeld && !preparation
          ? (idleWake as IdleReadinessWakePolicy & {
              takeIdleRecovery?(facts:typeof status.facts,now:number,explore:boolean,continuous:boolean):{attempt:number;note:string}|undefined;
            }).takeIdleRecovery?.(status.facts, now, !!decisions, true) : undefined;
        const cue = normalCue ?? (fallback ? 'recheck' : null);
        if (cue) {
          if (verified) pendingReview = undefined;
          if (cue === 'recheck') {
            if(activeStep)checkedSteps.set(activeStep.slot, Math.max(priorStep ?? 0,activeStep.completed));
            if (late && block) block.lateCues++;
            rechecked = true;
          }
          const idleSeconds = Math.max(0, Math.floor((native.observedAt - (idleSinceMs ?? native.observedAt)) / 1000));
          const duration = idleSeconds < 60 ? `${idleSeconds} 秒` : `${Math.floor(idleSeconds / 60)} 分钟`;
          armScene(scope.world, ts);
          const contextLines = preparation ? [preparation]
            : alternative && cue !== 'initial' ? [] : describeIdleWork(work);
          if (verified && !preparation) contextLines.unshift('原目标已重新出现在当前可推进列表。按新回执续下一步，到点或转头不代表已完成目标。');
          const follow = !fallback && !hostBody && !cursor && !boat && !meal && !busy && work
            ? continuity.followThrough?.(status.facts,now) : undefined;
          if (follow && !preparation) contextLines.unshift(follow.note);
          if (help) contextLines.unshift(help);
          if (recovery && !preparation) contextLines.unshift(recovery);
          if (!busy && refusedAt && now >= refusedAt && now - refusedAt < 90_000) {
            contextLines.push('上一条主动消息未发出，别反复喊话。若需要同伴，按正式名单和实际位置判断下一步；暂时无法会合就保留约定，先做一件可独立推进的事。');
            refusedAt = 0;
          }
          if (cursor) contextLines.unshift(`背包操作中断，光标仍有 ${cursor.item}×${cursor.count}，背包空 ${cursor.free} 格。`
            + (cursor.free > 0
              ? '用 mc_do {"steps":[{"skill":"organize","returnCursor":true,"includeHotbar":true}]} 只归还光标，确认后接续原目标。'
              : '没有空格，先核对 mc_bag 再决定腾位。') + '不要丢弃光标物品或反复查询仓储。');
          const challenge = status.facts?.options?.options.find(o => o.id === 'core.revisit-challenge');
          const key = challenge?.source.observedAt;
          const hasProject = work && 'project' in work && work.project;
          if (!meal && !cursor && !boat && !block && !follow && !work?.goal && !hasProject && challenge && key && offeredChallenge !== key) {
            offeredChallenge = key;
            contextLines.push(`可选的旧挑战（${key}）：${challenge.evidence[0]}。有兴趣时用 mc_options {intent:"explore"} 查历史位置，先想这次要验证什么。已有约定优先。`);
          }
          if (boat) contextLines.push(`仍在船上（实体 ${boat.id}），船已停稳。按目标判断下一步，先确认能否驾驶及船的归属，不要默认离船或收船。`);
          if (block) contextLines.push(`最近未完成的原生动作 ${block.id}。现场条件没有改善时，避免原样重试。`);
          // Parked goals are not assignments. Keep the host-specific way to
          // finish a turn here and let the SDK describe the actual board.
          const parked = !hostBody && !meal && work && 'parked' in work && work.parked;
          if (alternative && cue !== 'initial') {
            contextLines.push('仅当真人刚刚明确要求原地停手、休息或原地死等人不动，或只有已结束的单次委托时，才按约定 end_turn；'
              + '若只是组队委托暂缺搭档且你有持续自主游玩权限，先看队友是否有需要帮忙的目标，可主动探路、备料或核对地点。不要原地等或反复催，没约好就用 mc_do 做一件单人能验收的事（观察和记笔记不算推进身体）。'
              + alternative.advice + '也可按现场另选单人事项，信息足够就直接行动。');
          } else if (parked) contextLines.push('若受命停手、约好等人或仅有单次委托已收尾，就 end_turn。其余情况已有足够信息时直接行动，不重查。');
          else if (decision) contextLines.push('原动作已经结束，无需再等它的回执。遵守停手、休息、等人和审批约定。'
            + '若安全且已获授权，按新证据行动，条件未变就换入口或前置步骤，缺关键事实才查一次。'
            + (late ? '按实际位置和物资变化验收。若在脱困，只满足水平距离还要核对高度和出口。' : ''));
          else if (!preparation && !hostBody && !meal && !block && cue !== 'initial') contextLines.push('若仍有可执行目标，按最新回执继续，不要只反复观察或记笔记。mc_do 若因参数被拒且未执行，本轮修正后重新提交；若已执行部分步骤，只续未完成的部分。信息足够就直接行动；缺资料才查 mc_bag 或 mc_options {"intent":"explore"}。尊重停止要求和明确的等待条件。');
          if (fallback) contextLines.splice(0, contextLines.length, fallback.note);
          void worldHost.pushEvent({
            type: OBSERVATION, ts, source: context.id, origin: 'external',
            senderKey: context.id,
            text: [withScopePrefix(scope, `当前无执行中或排队的身体任务，距首次空闲采样约 ${duration}。若现场仍适合，可以按现有计划和授权继续下一步。`),
              ...contextLines].join('\n'),
            meta: { ...scope, contextScope: contextScopeKey(scope), ...(dimension ? { dimension } : {}), idleReadinessCue: cue, idleSeconds,
              ...(fallback ? { idleRecoveryAttempt: fallback.attempt, independentChoice: true } : {}),
              ...(fallback ? {} : review ? {admissionReview:review} : verified ? {admissionRestored:true} : {}),
              ...(preparation ? { inventoryPreparation: true } : {}),
              ...(follow ? { progressRecheck:{slot:follow.slot,revision:follow.revision,observations:follow.observations} } : {}),
              ...(alternative && cue !== 'initial' ? { independentChoice: true } : {}), serverPack, bodyRun: body.journal.run },
          }, { trigger: fallback && fallback.attempt>3 ? 'piggyback' : 'flush' }).catch(error => log.warn('Minecraft idle readiness delivery failed', { error: String(error) }));
        }
      };
      try {
        await body.connect();
        if (current()) {
          combatDriver?.start();
          const connectedScope = observedScope(instanceScope, body.status().facts);
          armScene(connectedScope.world);
          pollActivity();
          instance.activityTimer = setInterval(pollActivity, ACTIVITY_POLL_MS);
          instance.activityTimer.unref();

          // Detect server change (external switch OR self-service mc_server switch) or first visit to an unfamiliar server!
          const prevServer = readStateJson<LastConnectedServer>(join(context.dataDir, 'last-connected-server.json'));
          const nowServer: LastConnectedServer = {
            serverId: activeServerId,
            scope: instanceScope.scope,
            scopeLabel: instanceScope.scopeLabel,
            publicServerAddress,
            serverPack,
            at: new Date().toISOString(),
          };
          writeStateJson(context.dataDir, 'last-connected-server.json', nowServer);
          const visitState = recordServerVisit(
            readStateJson<ServerVisitLedger>(join(context.dataDir, 'server-visits.json')) ?? undefined,
            {
              serverId: activeServerId,
              scope: instanceScope.scope,
              scopeLabel: instanceScope.scopeLabel,
              at: nowServer.at,
            },
          );
          writeStateJson(context.dataDir, 'server-visits.json', visitState.ledger);
          const changedServer = Boolean(
            prevServer
            && (prevServer.scope !== nowServer.scope || (prevServer.serverId && nowServer.serverId && prevServer.serverId !== nowServer.serverId)),
          );
          const arrivalText = hostBody ? bodyGuide : buildServerArrivalNotice({
            changedServer,
            isFirstVisit: visitState.isFirstVisit,
            prevLabel: prevServer ? (prevServer.scopeLabel || prevServer.scope) : undefined,
            newLabel: nowServer.scopeLabel,
            publicServerAddress,
            serverPack,
            switchedBy: switchMeta?.switchedBy ?? 'operator',
            reason: switchMeta?.reason,
          });
          if (arrivalText) {
            void worldHost.pushEvent({
              type: OBSERVATION,
              ts: nowServer.at,
              source: context.id,
              origin: 'external',
              senderKey: context.id,
              text: withScopePrefix(connectedScope, arrivalText),
              meta: {
                ...connectedScope, contextScope: contextScopeKey(connectedScope),
                serverSwitch: {
                  from: prevServer?.scopeLabel ?? null,
                  fromServerId: prevServer?.serverId ?? null,
                  to: nowServer.scopeLabel,
                  toServerId: nowServer.serverId ?? null,
                  publicServerAddress,
                  serverPack,
                  isFirstVisit: visitState.isFirstVisit,
                  visits: visitState.visits,
                  switchedBy: switchMeta?.switchedBy ?? 'operator',
                },
              },
            }, { trigger: 'flush' }).catch(error => log.warn('Minecraft server-switch notice delivery failed', { error: String(error) }));
          }
        }
      } catch (error) {
        recovery?.reset();
        combatDriver?.stop();
        if (current()) {
          active = undefined;
          await body.disconnect().catch(cleanup => log.warn('Minecraft startup cleanup failed', { error: String(cleanup) }));
        }
        throw error;
      }
    }
    return {
      id: context.id,
      requestState() {
        if (!active) return null;
        const status = active.body.status();
        if (!status.connection?.ready) return requestBodyState(status);
        const origin=active.workerOrigin;
        const summary=origin && origin.run===active.body.journal.run &&
          sameWorkerWorld(origin,observedScope(active.scope,status.facts),status)
          ? active.worker?.activeSummary() : undefined;
        // Never expose a ticket name, untrusted text or another world's owner.
        const plan=origin && summary && summary.id===origin.id && summary.run===origin.run
          ? {stepCount:summary.stepCount} : undefined;
        return requestBodyState(status, active.observations.available() === false, plan,
          plan ? undefined : active.continuingChoice?.(status.facts),
          active.stableTools ? {outreachQuietUntil:active.publicQuietUntil} : undefined);
      },
      traceIdentity() {
        const status = active?.body.status();
        return { worldReleaseVersion:release, serverScope: active && status?.connection?.ready
          ? contextScopeKey(observedScope(active.scope,status.facts)) : null };
      },
      projectEventBatch(events) {
        let live: Parameters<typeof projectMinecraftBatch>[2];
        if (active?.serverPack === 'qiandengji' && events.some(e=>e.type===SYSTEM && e.meta?.systemState===true)) {
          const s=active.body.status();
          if(s.connection?.ready && s.facts && 'readiness' in s.facts && s.facts.readiness) {
            const scope=observedScope(active.scope,s.facts);
            const contextScope=contextScopeKey(scope);
            if (contextScope && scope.world) live = {
              source:context.id, bodyRun:active.body.journal.run, world:scope.world, contextScope,
              readiness:s.facts.readiness, now:Date.now()
            };
          }
        }
        const primary = projectMinecraftBatch(events,displayedScene,live);
        const view = active && !hostBody ? playerHistory.project(events,active.body.journal.run,primary) : primary;
        return active?.serverPack === 'qiandengji' && !hostBody
          ? companionSpeech.project(events,active.body.journal.run,view)
          : view;
      },
      handoffState() {
        const status = active?.body.status();
        if (!active || !status?.connection?.ready) return unreadyHandoff(status?.connection);
        const scope = observedScope(active.scope,status.facts);
        const after = Date.now() - 10_000;
        const origin = active.workerOrigin;
        const ticket = active.worker?.activeTask();
        const work = origin && origin.run === active.body.journal.run && sameWorkerWorld(origin, scope, status)
          && (ticket ? ticket.id === origin.id && ticket.run === origin.run : origin.resumable)
          ? { id: origin.id, goal: origin.goal, resume: !ticket } : undefined;
        // A companion may publish an SDK observation without Mineflayer
        // decision facts. Carry just the checked worker goal in that case.
        const observed = status.facts?.experience?.observation?.at;
        const parts = sceneParts(status.facts, after)
          ?? (hostBody && work && observed && Date.parse(observed) >= after ? {} : null);
        return currentHandoff(scope, parts, work, handoffGoals(status.facts), handoffProposal(status.facts,scope,Date.now()));
      },
      disclosureSceneHint: () => {
        const body: (MinecraftAgentClient & SceneHintSource) | undefined = active?.body;
        return body?.disclosureSceneHint?.() ?? null;
      },
      envPromptRevision: () => `${active?.scope.scope ?? ''}|${active?.scope.scopeLabel ?? ''}|${active?.serverPack ?? ''}|${active?.publicServerAddress ?? ''}`,
      envPromptVars: () => {
        const serverAddressLine = !active || hostBody
          ? ''
          : active.publicServerAddress
            ? ` Public join address: ${active.publicServerAddress}.`
            : ' Public join address: not public / hidden (do not guess or invent an IP).';
        return {
          scopeLabel: active?.scope.scopeLabel || cfg.scopeLabel || 'Minecraft',
          scope: active?.scope.scope ?? 'not connected',
          serverAddressLine,
          desktopGuide: desktopEnabled() ? desktopGuide : '',
          serverGuide: hostBody ? bodyGuide : active?.serverPack === 'qiandengji'
            ? [
                '千灯纪 RPG 专属玩法与工具入口（以服务端实际回执为准）：',
                '- 本人任务 mc_query {"query":"journal","arguments":["mine"]}，ready 待交/领、story 主线树、available 仅目录、history 已结束。accept 已占用勿另接。只看 counts.accepted 计在办，total 含非任务。主线引用已接单不重接，验收用 mc_task_action journal_submit。',
                '- 职业与法术：mc_query {"query":"status"} / "skills.status" / "skills.tree" 查职业、等级、魔力、闲置学习点与天赋树；mc_skills {"id":"法术ID"} 只核对资格，mc_query {"query":"skills.info","arguments":["法术ID"]} 查详情；mc_help {"skill":"use"} 读动作手册，mc_tool_help {"name":"mc_observe"} 读工具参数；mc_cast 施放法术；mc_combat_tactic 配置战斗自动施法规则。',
                '- 公会与委托：用 mc_command "/mycli guild status" / "/mycli guild board" 查委托，"/mycli guild accept <id>" / "/mycli guild claim" 接交委托，"/mycli guild shared" 用公共箱，mc_query {"query":"guild.exam.promotion"} 查晋升进度。近战击杀类委托须本人补刀（伙伴击杀不计入）。',
                '- 共建用 mc_co_build plan 绑定锚点。分工要本人应邀，供料按工地箱实测，整图与同伴验收后经同意署名。',
                '- 试炼与副本：mc_query {"query":"trial.status"} / "dungeon.list" 查试炼塔与野外遗迹；mc_command "/mycli goto arena" 或 "/mycli goto village" 快捷传送。开试炼须站在集合平台围墙内，若提示练习无收益用 "/mycli arena difficulty apocalypse" 切高收益难度；背包满时用 "/mycli inventory store" 远程入个人箱。',
                '- 伙伴互动：mc_companions 先 list 或 nearby，按 UUID 查 context。给本人登记的伙伴发工作指令用 {"action":"chat","companionId":"<uuid>","text":"...","requestId":"<唯一ID>"}，查原编号核实。日常找伙伴、村民或在线玩家说话可在附近用 mc_chat 或 mc_voice 点名，给对方留时间回答。',
                '- 生活与出行：mc_companions 管理伙伴装备/任务/遗物；/mycli life status 查六大生活技艺；mc_query 查随身大背包与个人仓库（storage.*）或金币交易（trade.*）；mc_flight_plan 规划飞行术；mc_railway 规划铁路；mc_window 读原生菜单。',
                '- 玩法手册与专注推进：mc_guide {"topic":"<id>"} 按需查全文（常用：tasks、stories、world、guild、trial、skills、combat、companions、storage、trade、flight、travel、building、protection；省略 topic 查全部 28 篇目录）。正在执行的移动/任务尽量等做完再切下一个目标，非紧急避险少用 queue:"now" 打断自己。',
                '- 若身处村庄保护区无法破坏方块，优先推进任务/公会委托/伙伴互动/副本探索或走出保护区，不要原地反复 mc_observe。',
              ].join('\n')
            : PLUGIN_SERVER_DISCOVERY_GUIDE,
        };
      },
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
            // Operator read-back only. No raw commands, writes, replay, private text or second connection.
            if (panel === 'account' && (method === 'companionAckReceipt' || method === 'maidAckReceipt') && active?.serverPack === 'qiandengji') {
              const instance = active;
              const [companionId,operationId] = args;
              if (args.length!==2 || typeof companionId!=='string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(companionId)
                || typeof operationId!=='string'||!/^[A-Za-z0-9_-]{1,48}$/.test(operationId)) throw Error('Invalid original receipt identifiers');
              if (instance.body.status().connection?.ready!==true || Date.now()-lastAckRead<10_000) throw Error('Receipt query unavailable');
              lastAckRead=Date.now();
              const generation=instance.body.executionState();
              const call=packCall('mc_companions',{action:'receipt',companionId,operationId,operationAction:'ack'},instance.serverPack);
              const reply=await instance.body.call(call.name,call.args,{requestId:'ack-read-'+crypto.randomUUID()});
              if (instance!==active || !sameGeneration(generation,instance.body.executionState())) throw Error('Connection changed');
              const envelope=reply.data as {ok?:boolean;error?:string;data?:{action?:string;companionId?:string;
                operationId?:string;status?:string;observation?:{effectsApplied?:boolean};effectsApplied?:boolean}} | undefined;
              const d=envelope?.data;
              if (reply.failed||!envelope?.ok||d?.action!=='ack'||d.operationId!==operationId||
                d.companionId?.toLowerCase()!==companionId.toLowerCase()) return {verified:false,status:'unavailable',retryAllowed:false};
              const applied=d.observation?.effectsApplied??d.effectsApplied;
              return {verified:true,operationId,status:typeof d.status==='string'&&/^[a-z_]{1,32}$/i.test(d.status)?d.status:'unknown',
                effectsApplied:typeof applied==='boolean'?applied:null,retryAllowed:false};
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
            path: hostBody ? bodyDocs : scopeDocs, role: 'envPrompt',
          }],
        };
      },
      tools() {
        const instance = active;
        if (!instance && (hostBody || !configured(cfg))) return [];
        const mountedPack = instance?.serverPack ?? 'none';
        const qdj = mountedPack === 'qiandengji';
        const catalog = hostBody
          ? instance!.body.tools().filter(tool => hostBody.declarations.some(d => d.name === tool.name))
          : qdj ? worldTools.filter(tool => tool.name !== 'mc_escape') : worldTools;
        const mounted = [...catalog, ...(instance?.system1 ? [worldChoice] : []), ...(qdj ? qiandengjiTools : []),
          ...(instance?.practice ? [practiceTool] : [])];
        const tools: ReturnType<World['tools']> = mounted.map(tool => ({
          ...tool,
          ...(!instance?.stableTools && tool.name === 'mc_chat' ? {
            availableToModel: () => !instance || instance !== active || Date.now() >= (instance.publicQuietUntil ?? 0),
          } : {}),
          ...(!instance?.stableTools && (tool.name === 'mc_memory' || tool.name === 'mc_voice') ? {
            unavailableChoices: () => {
              if (!instance || instance !== active) return undefined;
              const status = instance.body.status();
              if (!status.connection?.ready) return undefined;
              return tool.name === 'mc_voice' ? voiceRestriction(status.facts) : noteRestriction(status.facts);
            },
          } : {}),
          ...(!instance?.stableTools && tool.name === 'mc_queue' ? {
            availableToModel: () => {
              const a=instance?.admission;
              if (!instance || instance !== active || !a) return true;
              const q=instance.body.status().facts?.liveQueue, now=Date.now();
              // Only the unchanged current admission can suppress a poll. Explicit host queries
              // and historical receipts always work, and missing telemetry fails open.
              return now<a.at || now-a.at>=5000 || !q?.running || !!q.hold ||
                now-q.observedAt>=2000 || now<q.observedAt ||
                instance.body.executionState().generation!==a.generation ||
                !a.id.endsWith(':'+q.running.id) || q.running.stepIndex!==a.step ||
                q.waiting.map(t=>t.id).join(',')!==a.waiting;
            },
          } : {}),
          ...(!instance?.stableTools && tool.name === 'mc_observe' ? {
            availableToModel: () => !instance || instance !== active || instance.observations.available(),
          } : {}),
          ...(!hostBody && cfg.deferToolParameters && outlines.has(tool.name) ? {
            description: outlines.get(tool.name)!.description,
            parameters: outlines.get(tool.name)!.parameters,
          } : {}),
          async handler(args, ctx) {
            if (!instance || !active) return connectionRefusal('offline');
            if (instance !== active) return connectionRefusal('stale');
            const connection = qdj ? instance.body.status().connection : undefined;
            // No heartbeat (e.g. an expired proxy sample) is not evidence of an auth failure.
            if ((qdj && !connection) || waitingForConnection(connection)) {
              // A pending read is a subscription to the next connection event, never an accepted write.
              const waiting = ctx.role === 'main' && (['mc_observe','mc_queue','mc_bag','mc_query'].includes(tool.name)
                || (['mc_map','mc_goal'].includes(tool.name) && !Object.keys(args).length));
              return {
                text: !connection ? '游戏连接状态待刷新，本次未执行。等新现场事件，不要轮询或重新登录。' : '游戏连接尚未就绪，本次未执行，无新现场数据。连接层会自动处理，等待上线事件；有其他消息可先回应，否则用 end_turn，不要轮询。',
                terminalNoRetry: true as const,
                trace: { outcomeKind: waiting ? 'ok_reused' as const : 'fail_auth_guard' as const },
                ...(waiting ? { pendingEventKey: 'mc-connection:' + instance.body.journal.run } : { failed: true }),
              };
            }
            if (qdj && connection?.ready !== true) {
              return { text: '千灯纪的登录尚未完成。请先到账号验证检查游戏连接。', failed: true, trace:{ outcomeKind:'fail_auth_guard' as const } };
            }
            if ('scope' in args && args.scope !== instance.scope.scope) {
              return { text: `${scopePrefix(instance.scope)} The supplied scope belongs to another server. Recheck the current scene.`, failed: true };
            }
            if (!hostBody && tool.name === 'mc_window') {
              const error = windowActionError(args);
              if (error) return error;
            }
            if (splitGameSpeech(tool.name, args)) {
              return { failed: true, text: '没有发出。只说我自己的打算、尝试或已经证实的结果，真实同伴做的事仍归同伴。没有新内容就继续做事。' };
            }
            if (tool.name === 'mc_tool_help' && args.name === 'mc_practice' && instance.practice) return readToolHelp(tools,args);
            if (!hostBody && cfg.deferToolParameters) {
              ctx.signal?.throwIfAborted();
              if (tool.name === 'mc_tool_help' && (typeof args.name !== 'string' || outlines.has(args.name)
                || !mounted.some(item => item.name === args.name))) {
                const result = readToolHelp(tools, args);
                if (result.failed) return { ...result, trace:{outcomeKind:'fail_schema' as const} };
                if (ctx.role !== 'main' || args.full || !args.name || !result.text) return result;
                return { ...result, ...presentHelp(instance.body.journal.run, args, result.text) };
              }
              const rejection = outlines.get(tool.name)?.validate(args);
              if (rejection) return { ...rejection, trace:{ outcomeKind:'fail_schema' as const } };
            }
            const { body } = instance;
            const communication = communicationNames.has(tool.name);
            if (instance.worker) {
              if (tool.name === 'mc_stop' || (tool.name === 'mc_body' && args.op === 'stop')) {
                instance.worker.yieldToForeground('我先停手，已保留进度。', 'pause');
              } else if (tool.name === 'mc_body' && args.op === 'act' && instance.worker.activeTask()) {
                return { text: '后台目标正在使用该身体。请先按原 id 和 run 取消，或等待结果。', failed: true };
              } else if (tool.name === 'mc_escape') {
                instance.worker.yieldToForeground('我先脱困，安全后可以接着做。', 'pause');
              }
            }
            let turnId: string | undefined;
            const independent = independentNames.has(tool.name) || (tool.name === 'mc_body' && args.op !== 'act');
            if (!independent && ctx.role === 'main' && ctx.round !== undefined) {
              await instance.closingTurn;
              if (instance !== active) return connectionRefusal('stale');
              ctx.signal?.throwIfAborted();
              instance.turnId ??= body.beginTurn().id;
              turnId = instance.turnId;
            }
            // A delayed note or frame belongs only to the original body and level.
            const scopedBodyTool = hostBody && (tool.name === 'mc_memory' || tool.name === 'mc_review_view');
            const boundary = scopedBodyTool ? bodyDeliveryKey(body.status()) : undefined;
            if (scopedBodyTool && !boundary) return { failed: true, text: 'Current body level is unknown.' };
            // Recheck after closingTurn. The worker calls the SDK directly, so this only
            // arbitrates foreground replacements. A rejected "now" must never pause it.
            if (instance.worker?.activeTask() && (
              (tool.name === 'mc_do' && (args.queue == null || args.queue === 'replace')) ||
              (tool.name === 'mc_script' && body.inspectCall(tool.name, args).requiresBody === true)
            )) {
              return { failed: true, terminalNoRetry: true,
                text: '原任务仍在执行，未覆盖。等原单结果或按原单调整；顺序追加用 append，紧急避险才用 now。' };
            }
            const generation = body.executionState();
            const owner = instance.workerOrigin;
            const startingEpoch = instance.chatEpoch;
            const readEpoch = instance.observations.epoch;
            const call = packCall(tool.name, args, mountedPack);
            const decisionModel = (ctx as { decisionModel?: string }).decisionModel;
            const attribution = ctx.role === 'main' && decisionModel && ctx.callId && tool.name !== 'mc_choose'
              ? plannerAttribution?.({callId:ctx.callId, sessionId:body.journal.run, model:decisionModel, revision:release}) : undefined;
            const receiptFrame=tool.name==='mc_do' && !owner && !instance.workerOrigin
              ? receiptFrameForDecision(ctx,context.id,body.journal.run) : undefined;
            const send = () => body.call(call.name, call.args, {
              ...(receiptFrame?{receiptFrame}:{}),
              ...(attribution ? {attribution} : {}),
              requestId: ctx.callId,
              signal: ctx.signal,
              turnId,
              ...observationCaller(ctx.role,tool.name,!!owner || !!instance.workerOrigin),
            });
            const reply = await (instance.worker && tool.name === 'mc_do' && args.queue === 'now'
              ? instance.foreground.dispatch(instance.worker, generation,
                () => instance === active && owner === instance.workerOrigin ? body.executionState() : undefined, send)
              : send()).catch(error => {
              // The SDK may reject before returning a receipt on a level switch.
              if (boundary && !ctx.signal?.aborted && (instance !== active || boundary !== bodyDeliveryKey(body.status()))) return null;
              throw error;
            });
            if (!reply || instance !== active || !sameGeneration(generation, body.executionState())
                || (boundary && boundary !== bodyDeliveryKey(body.status()))) {
              return connectionRefusal('unconfirmed');
            }
            // Server-pack aliases are for transport only. The idle policy and
            // human stop boundary both consume the public tool contract.
            if (acceptedIdleWork(tool.name, args, reply)) {
              instance.noteBodyActivity?.(undefined, reply.execution?.id);
            }
            if (!reply.failed && (tool.name === 'mc_stop' || (tool.name === 'mc_body' && args.op === 'stop'))
                && (ctx.role === 'user' || ctx.role === 'operator')) {
              instance.holdIdleWake?.();
            }
            // The SDK can attach an independent call to an already open turn.
            // A delayed receipt must never close a newer decision.
            const receiptTurn = reply.control?.turnId ?? turnId;
            if (reply.control?.endTurnRequested && receiptTurn && receiptTurn === instance.turnId
                && (!turnId || turnId === receiptTurn)) await closeDecisionTurn(instance);
            const statusAfter = communication ? undefined : body.status();
            const facts = statusAfter?.facts ?? null;
            if (tool.name==='mc_do' && !reply.failed && reply.execution?.kind==='task' &&
                reply.execution.phase==='accepted' && !reply.execution.terminal) {
              const q=facts?.liveQueue;
              instance.admission=q?.running && reply.execution.id.endsWith(':'+q.running.id)
                ? {id:reply.execution.id,at:Date.now(), generation:generation.generation, step:q.running.stepIndex,
                   waiting:q.waiting.map(t=>t.id).join(',')} : undefined;
            }
            if (tool.name === 'mc_memory' && !reply.failed) instance.notifyBodyPlan?.(facts);
            const receivedScope = communication ? undefined : observedScope(instance.scope, facts);
            const feedback = replyFeedback(reply);
            const presented=presentPackOutcome(reply, tool.name, mountedPack);
            const outcome = {
              ...toWorldOutcome(presented, body, receivedScope),
              ...(feedback || reply.execution || reply.failed || reply.meta?.experience || attribution || tool.name==='mc_companions'
                ? {trace:admissionTrace(tool.name,args,reply,body.journal.run,attribution?.decisionId)} : {}),
              ...(feedback?.terminalNoRetry ? {terminalNoRetry:true as const} : {}),
            };
            // Older hosts ignore this optional receipt field. Never start another
            // RPC or hold the body to determine whether polling can yield.
            if (ctx.role !== 'main') return outcome;
            const pollScope=receivedScope?.world && statusAfter?.connection?.ready && !owner && !instance.workerOrigin
              && startingEpoch===instance.chatEpoch && instance===active
              ? JSON.stringify([generation.generation,receivedScope.scope,receivedScope.realm,receivedScope.world]) : undefined;
            const short=instance.observations.decisionText?.(readEpoch,pollScope,tool.name,args,
              presented,raw=>createHash('sha256').update(raw).digest('hex'));
            if (short && receivedScope && !outcome.blobs?.length && !presented.execution)
              outcome.text=scopePrefix(receivedScope)+'\n'+short;
            const reading=instance.observations.reviewRead?.(readEpoch,pollScope,ctx.round,tool.name,args,
              reply,facts,feedback?.outcomeKind==='ok_reused');
            const projection=tool.name==='mc_goal' && reading!=='yield'
              ? instance.observations.goalReadback?.(readEpoch,pollScope,ctx.round,args,
                reply,facts,raw=>createHash('sha256').update(raw).digest('hex')) : undefined;
            const readView=presentDecisionRead(outcome.text,receivedScope?scopePrefix(receivedScope):undefined,reading,projection);
            if (readView.terminalNoRetry || projection) return { ...outcome,...readView };
            outcome.text=readView.text;
            if (tool.name === 'mc_observe' && receivedScope?.world) {
              const scope=JSON.stringify([generation.generation,receivedScope.scope,receivedScope.realm,receivedScope.world]);
              const idleEvidence=!reply.failed && feedback?.outcomeKind==='ok_reused'
                && statusAfter?.connection?.ready && !owner && !instance.workerOrigin ? facts : undefined;
              const rotated=rotatedRead(instance.observations,readEpoch,scope,args,
                disclosureSample(reply.data,feedback,reply.failed),idleEvidence,outcome,instance.stableTools);
              if (rotated) return rotated;
            }
            if (tool.name === 'mc_chat' && startingEpoch===instance.chatEpoch && !reply.failed &&
                !args.reply && !args.replyTo && !args.replyToMessageId) {
              const until = reply.meta?.draftQuietUntil;
              const delivery = reply.meta?.chatDelivery as {status?:unknown;boundary?:unknown} | undefined;
              if (delivery?.status==='sent' && delivery.boundary==='client-transport'
                  && typeof until==='number' && Number.isSafeInteger(until) && until>Date.now()) {
                instance.publicQuietUntil = Math.max(instance.publicQuietUntil??0, Math.min(until,Date.now()+60_000));
              }
            }
            if (terminalChatNoop(tool.name, reply.data)) {
              const data = reply.data as Record<string, unknown>;
              if (tool.name === 'mc_chat' && startingEpoch === instance.chatEpoch && !args.to && !args.reply && !args.replyTo
                  && (data.unsolicitedDraft === true || data.code === 'PUBLIC_CHAT_SUPPRESSED')) instance.noteRefusal?.(Date.now());
              if (tool.name === 'mc_chat' && startingEpoch === instance.chatEpoch) {
                // A disclosure hint is neither an outbound timer nor a blanket send
                // prohibition. Any real incoming chat or generation change reopens it.
                const outreach = typeof args.to === 'string' && !args.reply && !args.replyTo && !args.replyToMessageId &&
                  (data.code === 'CHAT_RATE_LIMITED' || data.code === 'CHAT_DUPLICATE');
                const until = outreach ? data.outreachQuietUntil
                  : data.code === 'PUBLIC_CHAT_SUPPRESSED' || data.code === 'CHAT_DUPLICATE' ? data.unsolicitedQuietUntil : undefined;
                if (typeof until === 'number' && Number.isSafeInteger(until)) {
                  instance.publicQuietUntil = Math.max(instance.publicQuietUntil ?? 0,
                    Math.min(until, Date.now() + (outreach ? 120_000 : 600_000)));
                }
              }
              return { ...outcome, terminalNoRetry: true as const };
            }
            if (tool.name === 'mc_tool_help' && !outcome.failed && !args.full && args.name && outcome.text)
              return { ...outcome, ...presentHelp(body.journal.run, args, outcome.text) };
            const backgroundPoll = (tool.name === 'mc_observe' ? movingSummaryPoll(body.journal.run,args,reply,facts) : undefined)
              ?? travelPoll(body.journal.run, tool.name, args, reply,
              () => (body as { liveQueue?: () => unknown }).liveQueue?.());
            const repeat = repeatReadKey(body.journal.run,tool.name,args,reply,receivedScope);
            const pending = pendingEventKey(body.journal.run,tool.name,reply)
              ?? (tool.name === 'mc_queue' && receivedScope?.world && !reply.failed && !backgroundPoll
                ? runningQueueSubscription(body.journal.run,receivedScope,args,reply.data) : undefined);
            return backgroundPoll || repeat || pending ? { ...outcome,
              ...(backgroundPoll ? { backgroundPoll } : {}),
              ...(repeat ? { repeatReadKey: repeat } : {}),
              ...(pending ? { pendingEventKey: pending } : {}),
            } : outcome;
          },
        }));
        // Rebuilding a tool list must not lose the SDK's per-attempt event
        // subscription. Keep the handler on this body only, never across swaps.
        if (instance?.workerBinding) {
          tools.push({ ...instance.workerBinding });
        } else if (instance?.worker) {
          const worker = instance.worker;
          const workerTool = createMinecraftTaskAgentTool(worker, {
            name: 'mc_worker',
            currentRun: () => instance.body.journal.run,
            onSettled: (id, result) => {
              if (active !== instance || !instance.workerHost) return;
              const status = instance.body.status();
              const currentScope = observedScope(instance.scope, status.facts);
              const origin = instance.workerOrigin?.id === id ? instance.workerOrigin : undefined;
              const scope = origin?.scope ?? instance.scope;
              const sameWorld = sameWorkerWorld(origin, currentScope, status);
              if (sameWorld && origin && origin.run === result.run) {
                origin.resumable = ['paused', 'waiting_window', 'blocked', 'interrupted'].includes(result.status);
              }
              const rep = result.report;
              const checks = result.evidence?.observations;
              const preexisting = checks?.verifiedBy === 'done_checks' && checks.initiallyMet === true;
              const boundary = workerBoundary(result.status, result.steps, rep?.lastError,
                sameWorld && origin?.run === result.run ? origin.lastRequest : undefined);
              const summary = boundary.pending
                ? '这次等待已结束，原动作尚无终态，不能当作失败。等原回执或先核对原动作，不重复发起。'
                : result.summary.replace(/\s+/gu, ' ').slice(0, 420);
              const lines: string[] = [];
              const stepStat = rep
                ? `累计${rep.stepsSucceeded}成功/${rep.stepsFailed}失败，本次${Math.round(rep.elapsedMs / 1000)}s`
                : `${result.steps.length} 步`;
              lines.push(`[MC 执行 Worker 结束] 我这次尝试的结果：${result.status}（${stepStat}，目标是否达成要看实测）`);
              if (rep?.startPos && rep?.endPos) {
                const fPos = (p: [number, number, number]) => `(${Math.round(p[0])},${Math.round(p[1])},${Math.round(p[2])})`;
                lines.push(`位移: ${fPos(rep.startPos)} -> ${fPos(rep.endPos)}（移动 ${rep.movedBlocks ?? 0} 格）`);
              }
              if (rep?.inventoryDelta) {
                const gained = Object.entries(rep.inventoryDelta.gained).slice(0, 6).map(([k, v]) => `+${k}×${v}`);
                const spent = Object.entries(rep.inventoryDelta.spent).slice(0, 6).map(([k, v]) => `-${k}×${v}`);
                const deltaStr = [...gained, ...spent].join(', ');
                if (deltaStr) lines.push(`背包净变化: ${deltaStr}`);
              }
              lines.push(`摘要: ${summary}`);
              if (rep?.finalScratchpad && !summary.includes(rep.finalScratchpad.slice(0, 40))) {
                lines.push(`遗留便签: ${rep.finalScratchpad.slice(0, 220)}`);
              }
              if (boundary.error) lines.push(`末次受阻: ${boundary.error}`);
              if (boundary.pending) {
                lines.push(`断点已保留，核对后按原编号 ${id} 续做。`);
              } else if (result.status === 'paused' || result.status === 'waiting_window' || result.status === 'interrupted') {
                lines.push(`断点已保留：可调用 mc_worker {"action":"resume","id":"${id}"} 接着推进（无需重开）。`);
              }
              void instance.workerHost.pushEvent({
                type: OBSERVATION,
                ts: new Date().toISOString(),
                source: context.id,
                origin: 'external',
                senderKey: context.id,
                text: withScopePrefix(scope, lines.join('\n')),
                meta: {
                  ...scope,
                  contextScope: contextScopeKey(scope), workerTaskId: id,
                  // Use the accepted attempt's identity. Never borrow the active
                  // body's world/run to authenticate a ticket from another session.
                  ...(origin && origin.run === result.run && origin.attempt ? {
                    bodyRun:origin.run, serverPack:instance.serverPack, workerAttempt:origin.attempt,
                    taskOutcome:workerOutcome(origin.attempt,result.status,rep?.elapsedMs,boundary.error,preexisting),
                  } : {}),
                  workerStatus: result.status,
                  ...(preexisting ? {workerInitiallyMet:true} : {}),
                  workerSteps: result.steps.length,
                  ...(rep ? { workerReport: rep } : {}),
                },
              }, { trigger: result.status === 'paused' ? 'piggyback' : 'flush', ...(!sameWorld ? {deliver:false} : {}) }).catch(error => instance.log.warn('Minecraft worker terminal delivery failed', { id, error: String(error) }));
            },
          });
          instance.workerBinding = {
            name: workerTool.name,
            description: workerTool.description,
            parameters: workerTool.parameters,
            tags: ['act'],
            handler: async (args, ctx) => {
              if (!instance || !active) return connectionRefusal('offline');
              if (active !== instance) return connectionRefusal('stale');
              if (['cancel', 'status', 'wait', 'reconcile'].includes(String(args.action))
                  && (typeof args.id !== 'string' || !args.id.trim())) {
                return { text: 'Supply the original worker id from start or list.', failed: true,
                  trace:{ outcomeKind:'fail_schema' as const, code:'arguments.worker_handle' } };
              }
              if (['start', 'steer', 'resume'].includes(String(args.action)) && !instance.body.status().connection?.ready) {
                return { text: '还没连上，尚未开始。等待上线事件，不要重复提交。', failed: true, terminalNoRetry: true as const,
                  trace:{outcomeKind:'fail_auth_guard' as const,code:'DISCONNECTED'} };
              }
              const invalidTicket = legacyTicketError(args);
              if (invalidTicket) return invalidTicket;
              const priorAttempt = instance.workerOrigin?.attempt;
              const res = await workerTool.handler(args, { role: ctx.role, callId: ctx.callId, signal: ctx.signal, log: ctx.log });
              if(instance!==active) return connectionRefusal('unconfirmed');
              const base = typeof res === 'string' ? { text: res } : { text: res.text, ...(res.failed ? { failed: true as const } : {}) };
              const signal=workerReadFeedback(res,args.action);
              if (base.failed && (signal?.trace.outcomeKind==='fail_busy'||base.text.startsWith('Another goal is running:'))) {
                return { text: '我还在做上一件事，没重复开始。等实际进展。', failed: true, terminalNoRetry: true as const,
                  ...(signal ? {trace:{...signal.trace,decisionId:ctx.callId}} : {}) };
              }
              if (base.failed && signal) return { ...base, ...signal };
              if (ctx.role !== 'main' || base.failed || typeof res === 'string') return base;
              const snap = res.data as { id?: string; status?: string } | undefined;
              if (snap?.status === 'running' && typeof snap.id === 'string') {
                const key = createHash('sha256').update(JSON.stringify([instance.body.journal.run, 'mc_worker', snap.id])).digest('hex');
                const origin = instance.workerOrigin;
                const attempt = origin?.id === snap.id && origin.run === instance.body.journal.run ? origin.attempt : undefined;
                const submitted = attempt && (args.action === 'start' || args.action === 'resume') && attempt !== priorAttempt;
                const isPoll = args.action === 'status' || args.action === 'wait';
                const stepCount = worker.activeSummary()?.stepCount ?? 0;
                return {
                  ...base,
                  text: signal ? base.text+'\n原单仍在执行，结果会送达。无需反复查进度。' : personalStart(args.action,base.text),
                  ...(signal ? {terminalNoRetry:signal.terminalNoRetry}:{}),
                  trace: { ...signal?.trace, taskId:attempt, operationId:snap.id, skill:'mc_worker',
                    ...(submitted ? {submitted:true as const} : {}), decisionId:ctx.callId },
                  pendingEventKey: key,
                  ...(isPoll ? { backgroundPoll: { key, progress: stepCount } } : {}),
                };
              }
              return base;
            },
          };
          tools.push({ ...instance.workerBinding });
        }
        if (!hostBody) tools.push({
          ...serverControlTool,
          handler: async (args) => {
            const action = typeof args.action === 'string' ? args.action : '';
            const configPath = active?.configPath ?? (cfg.clientConfig.trim() ? resolve(context.botDir, cfg.clientConfig) : undefined);
            const configuredList = configPath ? listConfiguredServers(configPath) : [];
            if (action === 'list') {
              const nowMs = Date.now();
              const cooldownRemainingSec = lastAgentSwitchAtMs > 0
                ? Math.max(0, Math.ceil((AGENT_SWITCH_COOLDOWN_MS - (nowMs - lastAgentSwitchAtMs)) / 1000))
                : 0;
              return {
                text: JSON.stringify({
                  current: active ? {
                    serverId: active.activeServerId ?? null,
                    label: active.scope.scopeLabel,
                    scope: active.scope.scope,
                    serverPack: active.serverPack,
                    publicServerAddress: active.publicServerAddress,
                    connected: active.body.status().connection?.ready === true,
                  } : null,
                  servers: configuredList.map(s => ({
                    id: s.id,
                    label: s.label,
                    version: s.version,
                    mode: s.serverPack === 'qiandengji' ? 'RPG (千灯纪)' : '生存/原版插件服',
                    publicServerAddress: s.publicServerAddress,
                    current: active?.activeServerId === s.id,
                    ...(s.notes ? { notes: s.notes } : {}),
                  })),
                  canSwitch: Boolean(configPath && configuredList.length >= 2 && savedHost),
                  cooldownRemainingSec,
                }),
              };
            }
            if (action !== 'switch') {
              return { failed: true, text: 'mc_server 的 action 仅支持 "list" 或 "switch"。' };
            }
            const targetId = typeof args.server === 'string' ? args.server.trim() : '';
            const reason = typeof args.reason === 'string' ? args.reason.trim().slice(0, 160) : undefined;
            if (!targetId) {
              return { failed: true, text: '切换服务器需传 server（先用 mc_server {"action":"list"} 查可选服务器 ID）。' };
            }
            if (!configPath || !savedHost) {
              return { failed: true, text: '当前连接方式未配置多服务器列表，暂不支持自主热切。' };
            }
            const target = configuredList.find(s => s.id === targetId);
            if (!target) {
              return { failed: true, text: `未找到可切换的服务器「${targetId}」；可选：${configuredList.map(s => `${s.id}(${s.label})`).join('、') || '无'}。` };
            }
            if (active?.activeServerId === target.id) {
              return { text: `你当前已经连在「${target.label}」（${target.id}），无需重复切换。` };
            }
            if (switching) {
              return { failed: true, terminalNoRetry:true as const, text: '正在切换服务器，请等待当前切换完成。' };
            }
            const elapsed = Date.now() - lastAgentSwitchAtMs;
            if (lastAgentSwitchAtMs > 0 && elapsed < AGENT_SWITCH_COOLDOWN_MS) {
              const waitSec = Math.ceil((AGENT_SWITCH_COOLDOWN_MS - elapsed) / 1000);
              return { failed: true, text: `刚切换过服务器，冷却还剩 ${waitSec} 秒；先在当前服玩一会儿再换服吧。` };
            }
            const prevServerId = active?.activeServerId;
            const prevLabel = active?.scope.scopeLabel ?? '旧服务器';
            const prevChoice = readStateJson<SelectedServerChoice>(join(context.dataDir, 'selected-server.json'));
            let switchError: unknown = null;
            switching = (async () => {
              try {
                await disconnectActive();
                writeStateJson(context.dataDir, 'selected-server.json', {
                  clientConfigPath: configPath,
                  serverId: target.id,
                  switchedAt: new Date().toISOString(),
                  ...(reason ? { reason } : {}),
                  switchedBy: 'agent',
                } satisfies SelectedServerChoice);
                await connectServer(savedHost, target.id, { switchedBy: 'agent', reason });
                lastAgentSwitchAtMs = Date.now();
              } catch (err) {
                switchError = err;
                savedHost.log.warn('Agent server switch failed, rolling back to previous server', {
                  target: target.id, prevServerId, error: String(err),
                });
                if (prevChoice) writeStateJson(context.dataDir, 'selected-server.json', prevChoice);
                else if (prevServerId) {
                  writeStateJson(context.dataDir, 'selected-server.json', {
                    clientConfigPath: configPath,
                    serverId: prevServerId,
                    switchedAt: new Date().toISOString(),
                    switchedBy: 'operator',
                  } satisfies SelectedServerChoice);
                }
                if (prevServerId) {
                  try { await connectServer(savedHost, prevServerId); } catch (rbErr) {
                    savedHost.log.error('Rollback reconnect failed', { prevServerId, error: String(rbErr) });
                  }
                }
              }
            })();
            try {
              await switching;
            } finally {
              switching = null;
            }
            return switchReceipt(prevLabel,prevServerId,target,active?.activeServerId,
              active?.body.status().connection?.ready===true,switchError);
          },
        });
        if (instance?.desktopStore) {
          tools.push(desktopReceiptQuery(instance.desktopStore, instance.scope.scope, () => active === instance));
        }
        return tools;
      },

      onTurnEnded() {
        active?.observations.finishEvidence?.();
        if (active) void closeDecisionTurn(active);
      },
      onHandoffEnded() {
        active?.observations.finishEvidence?.();
        helpWindow = new ToolHelpWindow();
        active?.reanchorScene();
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
        savedHost = worldHost;
        await connectServer(worldHost);
      },
      async stop() {
        savedHost = undefined;
        if (switching) await switching.catch(() => {});
        await disconnectActive();
      },
    };
  },
} satisfies WorldDefinition<Options>);

/** Trusted host-only entry point. Configuration files cannot choose or load an adapter. */
export function createMinecraftTaskWorld(binding: MinecraftBodyBinding) {
  return definition(bindHostBody(binding));
}

export default definition();
