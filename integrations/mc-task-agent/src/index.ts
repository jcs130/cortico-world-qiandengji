import { resolve } from 'node:path';
import type { WorldDefinition } from 'cortico/world.ts';
import {
  MinecraftAgentClient, MinecraftTaskWorker, MINECRAFT_TASK_AGENT_TOOL,
  createMinecraftTaskAgentTool, createResponsesTaskDecider, loadMinecraftClientConfig, nullLogger,
  type MinecraftTaskResponsesOptions,
} from 'agent-mc-world/client';

interface Options {
  enabled: boolean;
  clientConfig: string;
  model: string;
  modelUrl: string;
  modelSecret: string;
  reasoningEffort: NonNullable<MinecraftTaskResponsesOptions['reasoningEffort']>;
}
type World = ReturnType<WorldDefinition<Options>['create']>;
type Host = Parameters<World['start']>[0];

const TASK_RESULT = 'mc-task-agent.result';
const GAME_CHAT = 'mc-task-agent.chat';
const definition: WorldDefinition<Options> = {
  id: 'mc-task-agent',
  label: 'Minecraft 任务',
  defaults: () => ({
    enabled: false, clientConfig: '', model: '', modelUrl: '', modelSecret: '', reasoningEffort: 'none',
  }),
  preflight({ cfg }) {
    if (!cfg.clientConfig.trim() || !cfg.model.trim() || !cfg.modelUrl.trim()) {
      throw new Error('Minecraft task World requires clientConfig, model and modelUrl.');
    }
  },
  describe: {
    tools: [{
      ...MINECRAFT_TASK_AGENT_TOOL,
      summary: { zh: '提交整项游戏任务或查看同一任务的结果。', en: 'Submit a complete Minecraft goal or check its result.' },
    }],
    events: [
      { type: TASK_RESULT, description: { zh: '原任务的执行终态。', en: 'Terminal result of the original task.' } },
      { type: GAME_CHAT, description: { zh: '同一游戏连接收到的玩家消息。', en: 'Player message from the same game connection.' } },
    ],
  },
  create(context): World {
    const { cfg } = context;
    let host: Host | undefined;
    let active: { body: MinecraftAgentClient; worker: MinecraftTaskWorker; task: ReturnType<typeof createMinecraftTaskAgentTool> } | undefined;
    const log = nullLogger();
    return {
      id: context.id,
      envPromptVars: () => null,
      tools: () => [{
        ...MINECRAFT_TASK_AGENT_TOOL,
        async handler(args, ctx) {
          if (!active) return { text: 'Minecraft World is not connected.', failed: true };
          const reply = await active.task.handler(args, { role: ctx.role, log, signal: ctx.signal, callId: ctx.callId });
          if (typeof reply === 'string') return reply;
          return { text: reply.text, ...(reply.failed ? { failed: true } : {}) };
        },
      }],
      async start(worldHost) {
        if (active) return;
        const options = loadMinecraftClientConfig(resolve(context.botDir, cfg.clientConfig));
        const body = new MinecraftAgentClient({
          ...options, log,
          eventObservers: [event => {
            const meta = event.meta;
            if (!host || event.origin !== 'external' || !event.senderKey || event.type !== 'minecraft.chat'
              || event.contextDelivery === 'archive-only' || meta?.channel === 'system'
              || meta?.outgoing === true || meta?.direction === 'outgoing') return;
            void host.pushEvent({
              type: GAME_CHAT, ts: event.ts, source: context.id, origin: 'external',
              senderKey: event.senderKey, text: event.text,
              meta: {
                channel: meta?.channel, uname: meta?.uname, senderUuid: meta?.senderUuid,
                speakerOrigin: meta?.speakerOrigin, identityEvidence: meta?.identityEvidence,
              },
            }).catch(error => log.warn('Minecraft chat event delivery failed', { error: String(error) }));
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
            await host?.pushEvent({
              type: TASK_RESULT, ts: new Date().toISOString(), source: context.id, origin: 'internal', senderKey: context.id,
              text: JSON.stringify({ id, run: result.run, status: result.status, summary: result.summary,
                executions: result.steps.flatMap(step => step.execution ? [step.execution] : []) }),
            }, { trigger: 'flush' });
          },
        });
        host = worldHost;
        try { await body.connect(); active = { body, worker, task }; }
        catch (error) { host = undefined; throw error; }
      },
      async stop() {
        host = undefined;
        const previous = active;
        active = undefined;
        try { await previous?.worker.close(); }
        finally { await previous?.body.disconnect(); }
      },
    };
  },
};

export default definition;
