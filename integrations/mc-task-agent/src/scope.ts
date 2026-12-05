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
