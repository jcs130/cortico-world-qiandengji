import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { WorldDefinition } from 'cortico/world.ts';
import {
  MinecraftAgentClient, MINECRAFT_CHAT_TOOL,
  PROXIMITY_VOICE_TOOL, SIMPLE_VOICE_CHAT_TOOL, minecraftCommunicationEvent,
  loadMinecraftClientConfig, nullLogger,
} from 'agent-mc-world/client';
import { MINECRAFT_TOOL_DECLS } from 'agent-mc-world/extension';
import { minecraftScope, observedScope, sameGeneration, scopePrefix, type MinecraftScope } from './scope.ts';
import { currentScene, EVIDENCE, minecraftObservation, OBSERVATION, SNAPSHOT } from './observation.ts';

interface Options {
  enabled: boolean;
  clientConfig: string;
  scopeLabel: string;
}
type World = ReturnType<WorldDefinition<Options>['create']>;

const GAME_CHAT = 'mc-task-agent.chat';
const GAME_COMMUNICATION = 'mc-task-agent.communication';
const scopeDocs = fileURLToPath(new URL('./ENV_PROMPT.md', import.meta.url));
// Stock Cortico v0.2.19 gameplay surface. mc_escape depends on server-specific teleport permissions.
const gameplayNames = new Set([
  'mc_do', 'mc_scout', 'mc_policy', 'mc_goal', 'mc_map', 'mc_blueprint', 'mc_check',
  'mc_view_map', 'mc_bag', 'mc_queue', 'mc_blocked', 'mc_stop',
]);
const gameplayTools = MINECRAFT_TOOL_DECLS.filter(tool => gameplayNames.has(tool.name));
const communicationTools = [
  { tool: MINECRAFT_CHAT_TOOL, summary: { zh: '发送游戏公屏或私聊。', en: 'Send Minecraft public chat or a private message.' } },
  { tool: PROXIMITY_VOICE_TOOL, summary: { zh: '使用当前服务器配置的附近语音。', en: 'Use the nearby voice route configured for the current server.' } },
  { tool: SIMPLE_VOICE_CHAT_TOOL, summary: { zh: '查询或使用当前连接的原生 SVC。', en: 'Inspect or use native Simple Voice Chat on the current connection.' } },
] as const;

const tools = [...gameplayTools.map(tool => ({ ...tool, summary: { zh: tool.name, en: tool.description } })),
  ...communicationTools.map(({ tool, summary }) => ({ ...tool, summary }))];

function toWorldOutcome(reply: Awaited<ReturnType<MinecraftAgentClient['call']>> | string) {
  if (typeof reply === 'string') return reply;
  return {
    text: reply.text || (reply.data ? JSON.stringify(reply.data) : ''),
    ...(reply.blobs?.length ? { blobs: reply.blobs } : {}),
    ...(reply.failed ? { failed: true as const } : {}),
  };
}

const definition: WorldDefinition<Options> = {
  id: 'mc-task-agent',
  label: 'Minecraft',
  defaults: () => ({
    enabled: false, clientConfig: '', scopeLabel: '',
  }),
  preflight({ cfg }) {
    if (!cfg.clientConfig.trim()) {
      throw new Error('Minecraft World requires clientConfig.');
    }
    if (typeof cfg.scopeLabel !== 'string' || /[\x00-\x1f\x7f]/.test(cfg.scopeLabel) || cfg.scopeLabel.length > 64) {
      throw new Error('Minecraft task scopeLabel must be a single label of at most 64 characters.');
    }
  },
  describe: {
    tools,
    events: [
      { type: GAME_CHAT, description: { zh: '同一游戏连接收到的玩家消息。', en: 'Player message from the same game connection.' } },
      { type: GAME_COMMUNICATION, description: { zh: '游戏文字及语音发送回执，仅归档。', en: 'Archived evidence for game chat and voice delivery.' } },
      { type: OBSERVATION, description: { zh: '当前服务器的世界变化、环境提示或身体反射。', en: 'Native world changes, scene cues or reflexes from this game connection.' } },
      { type: SNAPSHOT, description: { zh: '随事件批次采样当前位置、环境、身体与队列。', en: 'Current place, environment, body and queue sampled at event delivery.' }, trigger: 'piggyback', tags: ['snapshot'] },
      { type: EVIDENCE, description: { zh: '带服务器范围和动作编号的原生终态。', en: 'Scoped native action terminal with the original execution ID.' } },
    ],
  },
  create(context): World {
    const { cfg } = context;
    let active: {
      lease: symbol;
      body: MinecraftAgentClient;
      scope: MinecraftScope;
      turnId?: string;
      closingTurn?: Promise<void>;
    } | undefined;
    const log = nullLogger();
    return {
      id: context.id,
      envPromptVars: () => ({ scopeLabel: active?.scope.scopeLabel || cfg.scopeLabel || 'Minecraft',
        scope: active?.scope.scope ?? 'not connected' }),
      webUi: () => ({ promptDocs: [{
        key: 'worlds.mc-task-agent.envPrompt', title: 'Minecraft World', description: 'Scope and game tool contract.',
        path: scopeDocs, role: 'envPrompt',
      }] }),
      tools: () => tools.map(({ summary: _summary, ...tool }): ReturnType<World['tools']>[number] => ({
        ...tool,
        async handler(args, ctx) {
          const instance = active;
          if (!instance) return { text: 'Minecraft World is not connected.', failed: true };
          if ('scope' in args && args.scope !== instance.scope.scope) {
            return { text: `${scopePrefix(instance.scope)} The supplied scope belongs to another server. Recheck the current scene.`, failed: true };
          }
          const { body } = instance;
          const communication = !gameplayNames.has(tool.name);
          let turnId: string | undefined;
          if (!communication && ctx.role === 'main' && ctx.round !== undefined) {
            await instance.closingTurn;
            if (instance !== active) return { text: 'Minecraft connection changed.', failed: true };
            instance.turnId ??= body.beginTurn().id;
            turnId = instance.turnId;
          }
          const generation = body.executionState();
          const reply = await body.call(tool.name, args, { requestId: ctx.callId, signal: ctx.signal, turnId });
          if (reply.control && body.pendingBarrier() === reply.control.requestId) {
            body.acknowledgeBarrier(reply.control.requestId);
          }
          if (instance !== active || !sameGeneration(generation, body.executionState())) {
            return { text: 'Minecraft connection changed. Recheck the current scene before acting again.', failed: true };
          }
          if (communication) return toWorldOutcome(reply);
          const scope = observedScope(instance.scope, body.status().facts);
          const execution = reply.execution ? ` [${reply.execution.id} · ${reply.execution.phase}]` : '';
          return toWorldOutcome({ ...reply, text: `${scopePrefix(scope)}${execution}\n${reply.text}` });
        },
      })),
      onTurnEnded() {
        const instance = active;
        const turnId = instance?.turnId;
        if (!instance || !turnId || instance.closingTurn) return;
        instance.closingTurn = instance.body.endTurn(turnId)
          .then(() => { instance.turnId = undefined; }, error => log.warn('Minecraft decision turn did not close', { error: String(error) }))
          .finally(() => { instance.closingTurn = undefined; });
      },
      async start(worldHost) {
        if (active) return;
        const options = loadMinecraftClientConfig(resolve(context.botDir, cfg.clientConfig));
        const lease = Symbol(context.id);
        const instanceScope = minecraftScope(options.cfg, cfg.scopeLabel);
        const current = () => active?.lease === lease;
        let pendingScene: { key: string; at: number; after: number } | undefined;
        let lastScene: { key: string; at: number } | undefined;
        const armScene = (key: string | undefined, eventTime?: string) => {
          const now = Date.now();
          if (!key) return;
          const observedAt = eventTime ? Date.parse(eventTime) : NaN;
          const after = Number.isFinite(observedAt) ? observedAt : now - 1500;
          if (pendingScene?.key === key && now - pendingScene.at < 300_000) {
            pendingScene.after = Math.max(pendingScene.after, after);
            return;
          }
          if (lastScene?.key === key && now - lastScene.at < 10_000) return;
          const ticket = { key, at: now, after };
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
              if (status.connection?.ready !== true || scope.world !== key) return null;
              // The native engine refreshes its own facts cache. An immediate
              // cue can arrive first; skip the older scene instead of delaying
              // the cue or calling a model-visible read tool to refresh it.
              const scene = currentScene(status.facts, Math.max(ticket.after, Date.now() - 1500));
              if (!scene) return null;
              lastScene = { key, at: Date.now() };
              Object.assign(meta, scope);
              return `${scopePrefix(scope)} [当前现场]\n${scene}`;
            },
          }, { trigger: 'piggyback' });
        };
        const body = new MinecraftAgentClient({
          ...options, log,
          resolveBlob: handle => current() ? worldHost.blob(handle) : null,
          eventObservers: [(event, facts) => {
            if (!current() || event.run !== body.journal.run) return;
            const message = minecraftCommunicationEvent(event);
            if (!message) {
              const observation = minecraftObservation(event);
              if (!observation) return;
              const scope = observedScope(instanceScope, facts());
              armScene(scope.world, event.ts);
              void worldHost.pushEvent({
                type: observation.type, ts: event.ts, source: context.id, origin: event.origin,
                senderKey: context.id, text: `${scopePrefix(scope)} ${observation.text}`,
                meta: { ...scope, nativeType: event.type, bodyRun: event.run, bodyCursor: event.cursor },
              }, { trigger: observation.trigger }).catch(error => log.warn('Minecraft observation delivery failed', { error: String(error) }));
              return;
            }
            const incoming = message.kind === 'incoming';
            const scope = observedScope(instanceScope, facts(), message.meta.deliveryWorld);
            if (incoming) armScene(scope.world, message.ts);
            void worldHost.pushEvent({
              type: incoming ? GAME_CHAT : GAME_COMMUNICATION, ts: message.ts, source: context.id, origin: message.origin,
              senderKey: message.senderKey, text: `${scopePrefix(scope)} ${message.text}`,
              meta: { ...message.meta, ...scope, communicationKind: message.kind },
            }, incoming ? { trigger: message.trigger } : { deliver: false })
              .catch(error => log.warn('Minecraft communication event delivery failed', { error: String(error) }));
          }],
        });
        active = { lease, body, scope: instanceScope };
        try {
          await body.connect();
          if (current()) armScene(observedScope(instanceScope, body.status().facts).world);
        }
        catch (error) { if (current()) active = undefined; throw error; }
      },
      async stop() {
        const previous = active;
        active = undefined;
        await previous?.body.disconnect();
      },
    };
  },
};

export default definition;
