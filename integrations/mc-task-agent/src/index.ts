import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { WorldDefinition } from 'cortico/world.ts';
import {
  MinecraftAgentClient, MinecraftTaskWorker, MINECRAFT_TASK_AGENT_TOOL, MINECRAFT_CHAT_TOOL,
  PROXIMITY_VOICE_TOOL, SIMPLE_VOICE_CHAT_TOOL, minecraftCommunicationEvent,
  createMinecraftTaskAgentTool, createResponsesTaskDecider, loadMinecraftClientConfig, nullLogger,
  type MinecraftTaskResponsesOptions,
} from 'agent-mc-world/client';
import { minecraftScope, observedScope, sameGeneration, scopePrefix, type MinecraftScope } from './scope.ts';
import { currentScene, EVIDENCE, minecraftObservation, OBSERVATION, SNAPSHOT } from './observation.ts';

interface Options {
  enabled: boolean;
  clientConfig: string;
  model: string;
  modelUrl: string;
  modelSecret: string;
  scopeLabel: string;
  reasoningEffort: NonNullable<MinecraftTaskResponsesOptions['reasoningEffort']>;
}
type World = ReturnType<WorldDefinition<Options>['create']>;
type RequestScope = { execution: Pick<ReturnType<MinecraftAgentClient['executionState']>, 'run' | 'generation'>; scope: MinecraftScope };

const TASK_RESULT = 'mc-task-agent.result';
const GAME_CHAT = 'mc-task-agent.chat';
const GAME_COMMUNICATION = 'mc-task-agent.communication';
const scopeDocs = fileURLToPath(new URL('./ENV_PROMPT.md', import.meta.url));
const taskTool = {
  name: MINECRAFT_TASK_AGENT_TOOL.name,
  tags: MINECRAFT_TASK_AGENT_TOOL.tags,
  description: 'Start one new goal on the current Minecraft server. Supply only goal; the receipt gives id, run and scope. The original result arrives as an event.',
  parameters: {
    type: 'object', additionalProperties: false, required: ['goal'],
    properties: {
      goal: MINECRAFT_TASK_AGENT_TOOL.parameters.properties.goal,
    },
  },
};
const controlTool = {
  name: 'mc_task_control',
  tags: MINECRAFT_TASK_AGENT_TOOL.tags,
  description: 'Check or cancel an existing Minecraft task. Copy id, run and scope exactly from its receipt. A new goal goes to mc_task_agent with goal only.',
  parameters: {
    type: 'object', additionalProperties: false, required: ['action', 'id', 'run', 'scope'],
    properties: {
      action: { type: 'string', enum: ['status', 'cancel'] },
      id: MINECRAFT_TASK_AGENT_TOOL.parameters.properties.id,
      run: MINECRAFT_TASK_AGENT_TOOL.parameters.properties.run,
      scope: { type: 'string', pattern: '^mc:[0-9a-f]{24}$' },
    },
  },
};
const communicationTools = [
  { tool: MINECRAFT_CHAT_TOOL, summary: { zh: '发送游戏公屏或私聊。', en: 'Send Minecraft public chat or a private message.' } },
  { tool: PROXIMITY_VOICE_TOOL, summary: { zh: '使用当前服务器配置的附近语音。', en: 'Use the nearby voice route configured for the current server.' } },
  { tool: SIMPLE_VOICE_CHAT_TOOL, summary: { zh: '查询或使用当前连接的原生 SVC。', en: 'Inspect or use native Simple Voice Chat on the current connection.' } },
] as const;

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
  label: 'Minecraft 任务',
  defaults: () => ({
    enabled: false, clientConfig: '', model: '', modelUrl: '', modelSecret: '', scopeLabel: '', reasoningEffort: 'none',
  }),
  preflight({ cfg }) {
    if (!cfg.clientConfig.trim() || !cfg.model.trim() || !cfg.modelUrl.trim()) {
      throw new Error('Minecraft task World requires clientConfig, model and modelUrl.');
    }
    if (typeof cfg.scopeLabel !== 'string' || /[\x00-\x1f\x7f]/.test(cfg.scopeLabel) || cfg.scopeLabel.length > 64) {
      throw new Error('Minecraft task scopeLabel must be a single label of at most 64 characters.');
    }
  },
  describe: {
    tools: [{
      ...taskTool,
      summary: { zh: '提交一个新的游戏目标。', en: 'Submit one new Minecraft goal.' },
    }, {
      ...controlTool,
      summary: { zh: '按原回执查询或取消游戏任务。', en: 'Check or cancel a Minecraft task with its original receipt.' },
    }, ...communicationTools.map(({ tool, summary }) => ({ ...tool, summary }))],
    events: [
      { type: TASK_RESULT, description: { zh: '原任务的执行终态。', en: 'Terminal result of the original task.' } },
      { type: GAME_CHAT, description: { zh: '同一游戏连接收到的玩家消息。', en: 'Player message from the same game connection.' } },
      { type: GAME_COMMUNICATION, description: { zh: '游戏文字及语音发送回执，仅归档。', en: 'Archived evidence for game chat and voice delivery.' } },
      { type: OBSERVATION, description: { zh: '当前服务器的世界变化、环境提示或身体反射。', en: 'Native world changes, scene cues or reflexes from this game connection.' } },
      { type: SNAPSHOT, description: { zh: '随事件批次采样当前位置、环境、身体与队列。', en: 'Current place, environment, body and queue sampled at event delivery.' }, trigger: 'piggyback', tags: ['snapshot'] },
      { type: EVIDENCE, description: { zh: '原生子动作终态，随批次送达。', en: 'Native action terminals delivered with the next batch.' }, trigger: 'piggyback' },
    ],
  },
  create(context): World {
    const { cfg } = context;
    let active: {
      lease: symbol;
      body: MinecraftAgentClient;
      worker: MinecraftTaskWorker;
      task: ReturnType<typeof createMinecraftTaskAgentTool>;
      scope: MinecraftScope;
      requests: Map<string, RequestScope>;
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
      tools: () => [{
        ...taskTool,
        async handler(args, ctx) {
          const instance = active;
          if (!instance) return { text: 'Minecraft World is not connected.', failed: true };
          const { goal } = args;
          if (Object.keys(args).some(key => key !== 'goal') || typeof goal !== 'string' || !goal.trim() || goal.length > 4_000) {
            return { text: 'To start a new task use mc_task_agent {"goal":"your game goal"} only. To check or cancel, use mc_task_control and copy id, run and scope from the original receipt.', failed: true };
          }
          const id = ctx.callId ?? randomUUID();
          const original = instance.requests.get(id);
          const scope = original?.scope ?? observedScope(instance.scope, instance.body.status().facts);
          if (!original) instance.requests.set(id, { execution: instance.body.executionState(), scope });
          let admitted = false;
          try {
            const reply = await instance.task.handler({ action: 'start', id, goal }, { role: ctx.role, log, signal: ctx.signal, callId: ctx.callId });
            if (typeof reply === 'string' || reply.failed || !reply.data) return toWorldOutcome(reply);
            admitted = true;
            return toWorldOutcome({ ...reply, text: JSON.stringify({ ...reply.data, ...scope }) });
          } finally {
            if (!original && !admitted) instance.requests.delete(id);
          }
        },
      }, {
        ...controlTool,
        async handler(args, ctx) {
          const instance = active;
          if (!instance) return { text: 'Minecraft World is not connected.', failed: true };
          const { action, id, run, scope } = args;
          if ((action !== 'status' && action !== 'cancel') || typeof id !== 'string' || typeof run !== 'string' || typeof scope !== 'string') {
            return { text: 'Use status or cancel and copy id, run and scope from the same original task receipt.', failed: true };
          }
          if (scope !== instance.scope.scope || run !== instance.body.journal.run) {
            return { text: `${scopePrefix(instance.scope)} That receipt belongs to a different server or connection run. No task was started or retried.`, failed: true };
          }
          const original = instance.requests.get(id);
          if (!original) return { text: 'Unknown task ID in this run. Copy the ID from an actual receipt or wait for its result event.', failed: true };
          const reply = await instance.task.handler({ action, id, run }, { role: ctx.role, log, signal: ctx.signal, callId: ctx.callId });
          if (typeof reply === 'string' || reply.failed || !reply.data) return toWorldOutcome(reply);
          return toWorldOutcome({ ...reply, text: JSON.stringify({ ...reply.data, ...original.scope }) });
        },
      }, ...communicationTools.map(({ tool }): ReturnType<World['tools']>[number] => ({
        ...tool,
        async handler(args, ctx) {
          if (!active) return { text: 'Minecraft World is not connected.', failed: true };
          return toWorldOutcome(await active.body.call(tool.name, args, { requestId: ctx.callId, signal: ctx.signal }));
        },
      }))],
      async start(worldHost) {
        if (active) return;
        const options = loadMinecraftClientConfig(resolve(context.botDir, cfg.clientConfig));
        const lease = Symbol(context.id);
        const instanceScope = minecraftScope(options.cfg, cfg.scopeLabel);
        const current = () => active?.lease === lease;
        const requests = new Map<string, RequestScope>();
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
        const worker = new MinecraftTaskWorker(body, {
          decide: createResponsesTaskDecider({
            model: cfg.model, url: cfg.modelUrl, apiKey: cfg.modelSecret ? context.secret(cfg.modelSecret) : undefined,
            reasoningEffort: cfg.reasoningEffort,
          }),
        });
        const task = createMinecraftTaskAgentTool(worker, {
          currentRun: () => body.journal.run,
          async onSettled(id, result) {
            if (!current()) return;
            const request = requests.get(id);
            if (!request || result.run !== request.execution.run) return;
            const stale = !sameGeneration(request.execution, body.executionState());
            const scope = stale ? request.scope : observedScope(instanceScope, body.status().facts);
            const startedWorld = request.scope.world;
            if (!stale) armScene(scope.world);
            await worldHost.pushEvent({
              type: TASK_RESULT, ts: new Date().toISOString(), source: context.id, origin: 'internal', senderKey: context.id,
              text: JSON.stringify({ id, run: result.run, status: result.status, ...scope, startedWorld,
                summary: `${scopePrefix(scope)} ${result.summary}`,
                executions: result.steps.flatMap(step => step.execution ? [step.execution] : []) }),
              meta: { ...scope, startedWorld, scopeStale: stale },
            }, stale ? { deliver: false } : { trigger: 'flush' });
          },
        });
        active = { lease, body, worker, task, scope: instanceScope, requests };
        try {
          await body.connect();
          if (current()) armScene(observedScope(instanceScope, body.status().facts).world);
        }
        catch (error) { if (current()) active = undefined; throw error; }
      },
      async stop() {
        const previous = active;
        active = undefined;
        try { await previous?.worker.close(); }
        finally { await previous?.body.disconnect(); }
      },
    };
  },
};

export default definition;
