import { createHash } from 'node:crypto';
import type { MinecraftAgentClient } from 'agent-mc-world/client';

type Facts = ReturnType<MinecraftAgentClient['status']>['facts'];
type Execution = ReturnType<MinecraftAgentClient['executionState']>;

export interface MinecraftScope {
  scope: string;
  scopeLabel: string;
  realm?: string;
  /** Observed receiving level, never the inferred position of a public-chat sender. */
  world?: string;
}

export function minecraftScope(config: { activeServer?: string; host: string; port: number; auth?: string; username: string }, label: string): MinecraftScope {
  const scope = 'mc:' + createHash('sha256')
    .update(JSON.stringify([config.activeServer ?? null, config.host.toLowerCase(), config.port, config.auth ?? 'offline', config.username]))
    .digest('hex').slice(0, 24);
  return { scope, scopeLabel: label.trim() || config.activeServer || `Minecraft ${scope.slice(3, 9)}` };
}

export function observedScope(scope: MinecraftScope, facts: Facts, deliveryWorld?: unknown): MinecraftScope {
  const serviceRealm = facts?.experience?.serviceScope?.realm;
  const realm = serviceRealm ? 'realm:' + createHash('sha256').update(serviceRealm).digest('hex').slice(0, 24) : undefined;
  const observedWorld = deliveryWorld ?? facts?.world;
  const world = observedWorld && typeof observedWorld === 'object' && 'key' in observedWorld && 'source' in observedWorld
    && (observedWorld.source === 'vanilla-login' || observedWorld.source === 'vanilla-respawn') && typeof observedWorld.key === 'string'
    ? observedWorld.key : undefined;
  return { ...scope, ...(realm ? { realm } : {}), ...(world ? { world } : {}) };
}

export function scopePrefix({ scopeLabel, world }: MinecraftScope): string {
  return `[Minecraft · ${scopeLabel}${world ? ` · ${world}` : ''}]`;
}

/** Prefix event text with the scoped [Minecraft · ...] header without duplicating a leading [Minecraft] tag. */
export function withScopePrefix(scope: MinecraftScope, text: string): string {
  const trimmed = text.replace(/^\[Minecraft\](?:\s+|$)/, '');
  return trimmed ? `${scopePrefix(scope)} ${trimmed}` : scopePrefix(scope);
}

export function sameGeneration(before: Pick<Execution, 'run' | 'generation'>, after: Pick<Execution, 'run' | 'generation'>): boolean {
  return before.run === after.run && before.generation === after.generation;
}

/** Opaque token from server, account and the actual level. Never infer a level from its dimension type. */
export function contextScopeKey(scope: MinecraftScope): string | null {
  return scope.world ? createHash('sha256').update(JSON.stringify([scope.scope, scope.world])).digest('hex') : null;
}
export function currentHandoff(scope: MinecraftScope | undefined, parts: Record<string,string> | null, work?: string) {
  const key = scope && parts && contextScopeKey(scope);
  if (!key || !scope || !parts) return { scope: null, receipts: [], blockers: ['尚无当前世界的有效读数'], pending: [] };
  const select = (...values:(string | undefined)[]) => values.filter((v): v is string => !!v).map(v => v.slice(0,280));
  return {
    scope: key, goal: scopePrefix(scope) + ' ' + (parts.goals || '当前无已核实的登记目标'),
    receipts: select(parts.construction, parts.rpgProgress, parts.coBuild, parts.queue),
    blockers: select(parts.lastObstacle),
    pending: select(parts.commitments, work ? '执行中，尚未验收：' + work.slice(0,110) : undefined),
  };
}

export function terminalChatNoop(tool: string, data: unknown): boolean {
  if (!/^(?:my)?mc_(?:chat|do|voice)$/.test(tool) || !data || typeof data !== 'object') return false;
  const d = data as Record<string,unknown>;
  return d.sent === false && d.terminal === true && d.retryable === false && d.status === 'noop'
    && typeof d.code === 'string' && ['PUBLIC_CHAT_SUPPRESSED','CHAT_DUPLICATE','CHAT_RATE_LIMITED'].includes(d.code);
}
