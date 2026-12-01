import {
  assertMinecraftReady, MinecraftAgentClient, MINECRAFT_CLIENT_DEFAULTS,
  type MinecraftClientOptions,
} from 'agent-mc-world/client';
import {
  loadPrivateClientConfig, mapToolRecovery, mapWorldEventNamespace,
  MINECRAFT_CLIENT_CONFIG_GROUP, MINECRAFT_CONFIG_GROUP,
  MINECRAFT_PLAYER_CONFIG_GROUP, MINECRAFT_RHYTHM_CONFIG_GROUP,
  serverQueryContextNotice,
} from 'agent-mc-world/extension';
import type { EventEnvelope, ToolOutcome } from 'agent-mc-world/contracts';
import { MymcWorld, MYMC_DEFAULTS } from '#qiandengji';

export type ServerPack = 'none' | 'qiandengji';

function readPack(value: unknown): ServerPack {
  if (value === undefined || value === 'none') return 'none';
  if (value === 'qiandengji') return value;
  throw new Error('serverPack must be none or qiandengji.');
}

export function loadConnectionFile(path: string) {
  const defaults = { ...MINECRAFT_CLIENT_DEFAULTS, serverPack: 'none' as ServerPack };
  const options = loadPrivateClientConfig<typeof defaults>(path, {
    defaults,
    schemaPrefix: 'worlds.minecraft.',
    validate: assertMinecraftReady,
    groups: [MINECRAFT_CONFIG_GROUP, MINECRAFT_RHYTHM_CONFIG_GROUP, MINECRAFT_CLIENT_CONFIG_GROUP, MINECRAFT_PLAYER_CONFIG_GROUP],
  });
  const cfg = options.cfg;
  // A named profile opts in separately. An omitted pack never inherits the
  // enclosing file's choice, even if the resolved hosts happen to be equal.
  const selected = cfg.activeServer ? cfg.servers?.[cfg.activeServer] : undefined;
  const explicitPack = selected && 'serverPack' in selected ? selected.serverPack : undefined;
  const serverPack = readPack(cfg.activeServer ? explicitPack : cfg.serverPack);
  return { ...options, cfg: cfg.activeServer ? { ...cfg, server: cfg.activeServer, servers: undefined } : cfg, serverPack };
}

export function createPackClient(options: MinecraftClientOptions, serverPack: ServerPack): MinecraftAgentClient {
  if (serverPack === 'none') return new MinecraftAgentClient(options);
  const cfg = {
    ...structuredClone(MYMC_DEFAULTS), ...options.cfg, serverPack,
    combatOptions: { ...MYMC_DEFAULTS.combatOptions, ...options.cfg.combatOptions },
    visual: { ...MYMC_DEFAULTS.visual, ...options.cfg.visual },
    preserveLoginName: true,
  };
  const body = new MymcWorld({ cfg, timezone: options.timezone ?? 'UTC', botName: options.agentName ?? cfg.username,
    dataDir: options.dataDir, sdkHosted: true });
  return new MinecraftAgentClient({ ...options, cfg }, body, { profile: 'qiandengji', toolPrefix: 'mymc' });
}

export function publicPackName(name: string): string {
  return name.replace(/^mymc_/u, 'mc_');
}

function publicGuideText(text: string): string {
  return text.replace(/\bmymc_([a-z][a-z0-9_]*)\b/gu, 'mc_$1');
}

export function packCall(name: string, args: Record<string, unknown>, serverPack: ServerPack) {
  if (serverPack === 'none') return { name, args };
  return {
    name: name.replace(/^mc_/u, 'mymc_'),
    args: name === 'mc_tool_help' && typeof args.name === 'string'
      ? { ...args, name: args.name.replace(/^mc_/u, 'mymc_') }
      : args,
  };
}

export function presentPackOutcome(outcome: ToolOutcome, name: string, serverPack: ServerPack): ToolOutcome {
  if (serverPack === 'none') return outcome;
  const mapped = mapToolRecovery(outcome, publicPackName, publicGuideText);
  if (name === 'mc_guide' || name === 'mc_help' || name === 'mc_tool_help') {
    return { ...mapped, text: publicGuideText(outcome.text) };
  }
  if (name === 'mc_query' || name === 'mc_query_receipt') {
    const line = outcome.text.indexOf('\n');
    if (line === -1) return mapped;
    const header = publicGuideText(outcome.text.slice(0, line));
    try {
      const data: unknown = JSON.parse(outcome.text.slice(line + 1));
      if (data && typeof data === 'object' && !Array.isArray(data) && 'requestId' in data
        && data.requestId === outcome.data?.requestId) {
        const receipt = mapToolRecovery({ text: '', data }, publicPackName).data;
        return { ...mapped, text: header + '\n' + JSON.stringify(receipt) };
      }
    } catch { /* A prose or paged reply keeps its original server data. */ }
    return { ...mapped, text: header + outcome.text.slice(line) };
  }
  return mapped;
}

export function packHostEvent(native: EventEnvelope, serverPack: ServerPack): EventEnvelope {
  if (serverPack === 'none') return native;
  const event = mapWorldEventNamespace(native, 'mymc', 'minecraft');
  if (native.type === 'mymc.skill') return { ...event, type: 'minecraft.event', text: publicGuideText(event.text) };
  const query = native.type === 'mymc.event' && native.meta?.serverQuery;
  if (!query || typeof query !== 'object' || Array.isArray(query)) return event;
  const notice = serverQueryContextNotice(query as Record<string, unknown>);
  return notice ? { ...event, text: notice } : event;
}
