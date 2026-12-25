import { readFileSync } from 'node:fs';
import { hasExecutionFeedbackContext } from 'agent-mc-world/context';
import { dirname, resolve } from 'node:path';
import {
  assertMinecraftReady, MinecraftAgentClient, MINECRAFT_CLIENT_DEFAULTS,
  resolvedPublicServerAddress, type MinecraftClientOptions,
} from 'agent-mc-world/client';
import {
  loadPrivateClientConfig, mapToolRecovery, mapWorldEventNamespace,
  MINECRAFT_CLIENT_CONFIG_GROUP, MINECRAFT_CONFIG_GROUP,
  MINECRAFT_PLAYER_CONFIG_GROUP, MINECRAFT_RHYTHM_CONFIG_GROUP,
  serverQueryContextNotice,
} from 'agent-mc-world/extension';
import type { EventEnvelope, ToolOutcome } from 'agent-mc-world/contracts';
import { MymcWorld, MYMC_DEFAULTS, partyStatusBrief } from '#qiandengji';
import type { HostBody } from './host-body.ts';

export type ServerPack = 'none' | 'qiandengji';

export interface ConfiguredServerSummary {
  id: string;
  label: string;
  host: string;
  port: number;
  version: string;
  serverPack: ServerPack;
  publicServerAddress: string | null;
  notes?: string;
  dataDir?: string;
}

function readPack(value: unknown): ServerPack {
  if (value === undefined || value === 'none') return 'none';
  if (value === 'qiandengji') return value;
  throw new Error('serverPack must be none or qiandengji.');
}

interface RawClientConfigFile {
  dataDir?: string;
  world?: {
    server?: string;
    servers?: Record<string, Record<string, unknown>>;
    serverPack?: unknown;
  };
}

function readRawClientConfig(path: string): RawClientConfigFile {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as RawClientConfigFile;
  } catch {
    return {};
  }
}

export function listConfiguredServers(path: string): ConfiguredServerSummary[] {
  const fullPath = resolve(path);
  const raw = readRawClientConfig(fullPath);
  const servers = raw.world?.servers;
  if (!servers || typeof servers !== 'object' || Array.isArray(servers)) return [];
  const baseDir = dirname(fullPath);
  const out: ConfiguredServerSummary[] = [];
  for (const [id, entry] of Object.entries(servers)) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    if (entry.selectable === false) continue;
    const host = typeof entry.host === 'string' ? entry.host.trim() : '';
    if (!host) continue;
    const port = typeof entry.port === 'number' && Number.isInteger(entry.port) ? entry.port : 25565;
    const version = typeof entry.version === 'string' && entry.version.trim() ? entry.version.trim() : 'auto';
    const label = typeof entry.label === 'string' && entry.label.trim() ? entry.label.trim() : id;
    const serverPack = readPack(entry.serverPack);
    const publicServerAddress = resolvedPublicServerAddress({
      host,
      port,
      viewerServerAddress: typeof entry.viewerServerAddress === 'string' ? entry.viewerServerAddress : '',
    }).address;
    out.push({
      id,
      label,
      host,
      port,
      version,
      serverPack,
      publicServerAddress,
      ...(typeof entry.notes === 'string' && entry.notes.trim() ? { notes: entry.notes.trim() } : {}),
      ...(typeof entry.dataDir === 'string' && entry.dataDir.trim() ? { dataDir: resolve(baseDir, entry.dataDir.trim()) } : {}),
    });
  }
  return out;
}

export function loadConnectionFile(path: string, serverOverride?: string) {
  const fullPath = resolve(path);
  const raw = readRawClientConfig(fullPath);
  const defaults = { ...MINECRAFT_CLIENT_DEFAULTS, serverPack: 'none' as ServerPack };
  const prevEnv = process.env.AGENT_MC_SERVER;
  if (serverOverride !== undefined) process.env.AGENT_MC_SERVER = serverOverride;
  let options: ReturnType<typeof loadPrivateClientConfig<typeof defaults>>;
  try {
    options = loadPrivateClientConfig<typeof defaults>(fullPath, {
      defaults,
      schemaPrefix: 'worlds.minecraft.',
      validate: assertMinecraftReady,
      groups: [MINECRAFT_CONFIG_GROUP, MINECRAFT_RHYTHM_CONFIG_GROUP, MINECRAFT_CLIENT_CONFIG_GROUP, MINECRAFT_PLAYER_CONFIG_GROUP],
    });
  } finally {
    if (serverOverride !== undefined) {
      if (prevEnv === undefined) delete process.env.AGENT_MC_SERVER;
      else process.env.AGENT_MC_SERVER = prevEnv;
    }
  }
  const cfg = options.cfg;
  // A named profile opts in separately. An omitted pack never inherits the
  // enclosing file's choice, even if the resolved hosts happen to be equal.
  const activeServerId = cfg.activeServer;
  const selected = activeServerId ? cfg.servers?.[activeServerId] : undefined;
  const rawSelected = activeServerId ? raw.world?.servers?.[activeServerId] : undefined;
  const explicitPack = selected && 'serverPack' in selected ? selected.serverPack : undefined;
  const serverPack = readPack(activeServerId ? explicitPack : cfg.serverPack);

  // Only a multi-profile install that actually mounts this pack has a
  // foreign command namespace. Keep the target server's own allow-list and
  // all existing safety settings; this also applies to direct script sends.
  const paired = activeServerId && serverPack === 'none' && Object.values(raw.world?.servers ?? {})
    .some(profile => profile?.serverPack === 'qiandengji');
  const commands = cfg.serverSafety?.commands;
  const namesPack = (cmd: string) => cmd.trim().toLowerCase().replace(/^\//u,'') === 'mycli';
  const scoped = paired && !commands?.allow?.some(namesPack) && !commands?.block?.some(namesPack)
    ? { ...cfg, serverSafety: { ...cfg.serverSafety,
      commands: { ...commands, block: [...(commands?.block ?? []), 'mycli'] } } }
    : cfg;

  // Per-server isolated dataDir: explicit profile dataDir wins; otherwise isolate secondary profiles cleanly.
  let dataDir = options.dataDir;
  if (typeof rawSelected?.dataDir === 'string' && rawSelected.dataDir.trim()) {
    dataDir = resolve(dirname(fullPath), rawSelected.dataDir.trim());
  } else if (activeServerId && raw.world?.servers && Object.keys(raw.world.servers).length > 1 && activeServerId !== raw.world.server) {
    dataDir = `${options.dataDir}-${activeServerId}`;
  }
  const activeServerLabel = typeof rawSelected?.label === 'string' && rawSelected.label.trim() ? rawSelected.label.trim() : undefined;
  return {
    ...options,
    dataDir,
    cfg: activeServerId ? { ...scoped, server: activeServerId, servers: undefined } : cfg,
    serverPack,
    activeServerId,
    activeServerLabel,
  };
}

export function createPackClient(options: MinecraftClientOptions, serverPack: ServerPack, hostBody?: HostBody): MinecraftAgentClient {
  if (hostBody) {
    if (serverPack !== 'none') throw Error('A host body cannot share the Qiandengji driver.');
    return new MinecraftAgentClient(options, hostBody.open());
  }
  if (serverPack === 'none') return new MinecraftAgentClient(options);
  const cfg = {
    ...structuredClone(MYMC_DEFAULTS), ...options.cfg, serverPack,
    combatOptions: { ...MYMC_DEFAULTS.combatOptions, ...options.cfg.combatOptions },
    visual: { ...MYMC_DEFAULTS.visual, ...options.cfg.visual },
    preserveLoginName: true,
  };
  const body = new MymcWorld({ cfg, timezone: options.timezone ?? 'UTC', botName: options.agentName ?? cfg.username,
    dataDir: options.dataDir, sdkHosted: true, receiptPrefix: 'mc' });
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
  // Reopen older operation receipts without publishing duplicate tools.
  if (name === 'mc_maids') name = 'mc_companions';
  if (name === 'mc_companions' && Object.hasOwn(args, 'maidId') && !Object.hasOwn(args, 'companionId')) {
    const { maidId, ...rest } = args;
    args = { ...rest, companionId: maidId };
  }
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
  if (name === 'mc_guide' || name === 'mc_help' || name === 'mc_tool_help' || name === 'mc_companions') {
    return { ...mapped, text: publicGuideText(outcome.text) };
  }
  if (name === 'mc_query' || name === 'mc_query_receipt') {
    const line = outcome.text.indexOf('\n');
    if (line === -1) return mapped;
    const header = publicGuideText(outcome.text.slice(0, line));
    // A journal arrives both as escaped chat text and as parsed data.
    // Prefer a single complete server page, including counters and tree,
    // when it fits. Explicit receipt reads retain their own offset contract.
    const result = mapped.data;
    if (name === 'mc_query' && result?.phase === 'replied' && result.outcomeUnknown === false
      && (result.query === 'journal' || result.query === 'tasks.overview')) {
      const reply = result.reply as {ok?:boolean;dataTruncated?:boolean;data?:{type?:string;scope?:string}}|undefined;
      if (reply?.ok && !reply.dataTruncated && reply.data?.type === 'journal' && reply.data.scope === 'self') {
        const text = header + '\n' + JSON.stringify({...result,reply:{ok:true,data:reply.data}});
        if (text.length <= 7000) return {...mapped,text};
      }
    }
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
  // Project before the generic system-text budget. Keep the original event in the SDK journal.
  if (native.type === 'mymc.chat' && native.source === 'mymc' && native.meta?.channel === 'system'
      && (native.senderKey === 'server-extension' || native.senderKey === 'minecraft')) {
    const proof = native.meta.executionFeedback as Record<string,unknown> | undefined;
    if (proof?.kind === 'server-message' && native.text.includes('MC_PARTY_STATE ')
      && hasExecutionFeedbackContext(native.text, proof)) {
      const text = partyStatusBrief(native.text);
      if (text) return { ...event, text };
    }
  }
  // These private replies end a pending decision. Forward the SDK's debounce
  // without promoting every row of a price list, roster or stash snapshot.
  if (native.type === 'mymc.chat' && native.source === 'mymc' && native.senderKey === 'minecraft'
    && native.meta?.channel === 'system' && native.trigger === 'debounce'
    && /^\[MC 系统\] (?:【(?:回收报价|回收成功|购买成功)】|\[队伍 (?:completed|player_offline|invalid_argument)\] |MC_STASH_(?:COLLECT |TAKE slot=))/u.test(native.text)) {
    const proof = native.meta.executionFeedback as Record<string, unknown> | undefined;
    if (proof?.protocol === 'execution-feedback-context/v1' && proof.kind === 'server-message'
      && typeof proof.originalSha256 === 'string' && /^[a-f0-9]{64}$/u.test(proof.originalSha256)) {
      return { ...event, meta: { ...event.meta, decisionReceipt: true } };
    }
  }
  if (native.type === 'mymc.skill') return { ...event, type: 'minecraft.event', text: publicGuideText(event.text) };
  const query = native.type === 'mymc.event' && native.meta?.serverQuery;
  if (!query || typeof query !== 'object' || Array.isArray(query)) return event;
  const notice = serverQueryContextNotice(query as Record<string, unknown>);
  return notice ? { ...event, text: notice } : event;
}
