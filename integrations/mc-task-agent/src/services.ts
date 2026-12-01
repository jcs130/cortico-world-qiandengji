import type { WorldDefinition } from 'cortico/world.ts';
import { createMinecraftChatModel, createMinecraftSceneModel, type MinecraftClientOptions } from 'agent-mc-world/client';

type WorldHost = Parameters<ReturnType<WorldDefinition['create']>['start']>[0];

/** Preserve deployment-selected specialist routes without bringing provider settings into the World prefix. */
export function minecraftHostServices(host: WorldHost, secret: (name: string) => string):
  Pick<MinecraftClientOptions, 'reviewScene' | 'cognition' | 'draftChat'> {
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
      draftChat = createMinecraftChatModel({
        ...gateway(get('CORTICO_COMMUNICATION_URL'), get('CORTICO_COMMUNICATION_KEY_ENV')), model: chat,
        reasoningEffort: get('CORTICO_MINECRAFT_COMMUNICATION_REASONING'),
        onUsage: usage => host.reportUsage(usage, { model: chat, label: 'Minecraft 游戏交流' }),
      });
    } catch (error) {
      reportConfiguration('game chat', error);
    }
  }
  const cognition: MinecraftClientOptions['cognition'] = host.cognition && (async ({ brief, tools, hint }, signal) => {
    signal.throwIfAborted();
    const port = host.cognition;
    if (!port) return { error: '当前人格未启用后台构思。' };
    const result = await port.request({ brief, tools: [...tools], hint });
    signal.throwIfAborted();
    return result;
  });
  return { reviewScene, cognition, draftChat };
}
