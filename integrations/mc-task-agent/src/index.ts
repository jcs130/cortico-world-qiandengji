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
  ...MINECRAFT_TASK_AGENT_TOOL,
  description: MINECRAFT_TASK_AGENT_TOOL.description + ' Pass scope from the original receipt to assert the same server/account binding.',
  parameters: {
    ...MINECRAFT_TASK_AGENT_TOOL.parameters,
    properties: {
      ...MINECRAFT_TASK_AGENT_TOOL.parameters.properties,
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
      summary: { zh: '提交整项游戏任务或查看同一任务的结果。', en: 'Submit a complete Minecraft goal or check its result.' },
    }, ...communicationTools.map(({ tool, summary }) => ({ ...tool, summary }))],
    events: [
      { type: TASK_RESULT, description: { zh: '原任务的执行终态。', en: 'Terminal result of the original task.' } },
      { type: GAME_CHAT, description: { zh: '同一游戏连接收到的玩家消息。', en: 'Player message from the same game connection.' } },
      { type: GAME_COMMUNICATION, description: { zh: '游戏文字及语音发送回执，仅归档。', en: 'Archived evidence for game chat and voice delivery.' } },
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
          const { scope, ...taskArgs } = args;
          if (scope !== undefined && scope !== instance.scope.scope) {
            return { text: `${scopePrefix(instance.scope)} Task scope mismatch. Current scope is ${instance.scope.scope}.`, failed: true };
          }
          const id = typeof taskArgs.id === 'string' ? taskArgs.id : ctx.callId;
          const capture = id && taskArgs.action === 'start' && !instance.requests.has(id);
          const currentScope = observedScope(instance.scope, instance.body.status().facts);
          if (capture && id) instance.requests.set(id, { execution: instance.body.executionState(), scope: currentScope });
          let admitted = false;
          try {
            const reply = await instance.task.handler(taskArgs, { role: ctx.role, log, signal: ctx.signal, callId: ctx.callId });
            if (typeof reply === 'string' || reply.failed || !reply.data) return toWorldOutcome(reply);
            admitted = true;
            const taskScope = (id ? instance.requests.get(id)?.scope : undefined) ?? currentScope;
            return toWorldOutcome({ ...reply, text: JSON.stringify({ ...reply.data, ...taskScope }) });
          } finally {
            if (capture && id && !admitted) instance.requests.delete(id);
          }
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
        const body = new MinecraftAgentClient({
          ...options, log,
          resolveBlob: handle => current() ? worldHost.blob(handle) : null,
          eventObservers: [(event, facts) => {
            const message = minecraftCommunicationEvent(event);
            if (!current() || !message) return;
            const incoming = message.kind === 'incoming';
            const scope = observedScope(instanceScope, facts(), message.meta.deliveryWorld);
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
        try { await body.connect(); }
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
