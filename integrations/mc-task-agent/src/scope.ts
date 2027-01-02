import { createHash } from 'node:crypto';
import type { MinecraftAgentClient, MinecraftTaskWorker } from 'agent-mc-world/client';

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

type Generation = Pick<Execution, 'run' | 'generation'>;

/** Hold the next worker decision only while an immediate foreground action is
 * being admitted. Invalid requests leave the original ticket untouched. */
export class ForegroundAdmission {
  private readonly pending = new Set<Promise<void>>();

  async wait(signal: AbortSignal) {
    while (this.pending.size) {
      signal.throwIfAborted();
      let wake!: () => void;
      const aborted = new Promise<void>(resolve => { wake = resolve; });
      signal.addEventListener('abort', wake, { once: true });
      try { await Promise.race([Promise.all(this.pending), aborted]); }
      finally { signal.removeEventListener('abort', wake); }
    }
    signal.throwIfAborted();
  }

  async dispatch(worker: Pick<MinecraftTaskWorker, 'activeTask' | 'yieldToForeground'>,
    before: Generation, current: () => Generation | undefined, send: () => ReturnType<MinecraftAgentClient['call']>) {
    const original = worker.activeTask();
    if (!original || original.run !== before.run) return send();
    let release!: () => void;
    const claim = new Promise<void>(resolve => { release = resolve; });
    this.pending.add(claim);
    try {
      const reply = await send();
      const receipt = reply.execution;
      const after = current();
      if (!reply.failed && receipt?.kind === 'task' && !receipt.terminal
          && (receipt.phase === 'accepted' || receipt.phase === 'running') && after && sameGeneration(before, after)) {
        const live = worker.activeTask();
        if (live?.id === original.id && live.run === original.run)
          worker.yieldToForeground('我临时改了顺序，之后可以接着做。', 'pause');
      }
      return reply;
    } finally {
      this.pending.delete(claim);
      release();
    }
  }
}

/** Opaque token from server, account and the actual level. Never infer a level from its dimension type. */
export function contextScopeKey(scope: MinecraftScope): string | null {
  return scope.world ? createHash('sha256').update(JSON.stringify([scope.scope, scope.world])).digest('hex') : null;
}
// Optional SDK fact. Older SDKs and non-Java observations omit it.
interface GoalContinuity {worldKey:string;focus:string;index:string;holds:readonly string[]}
export function handoffGoals(facts:Facts): GoalContinuity | undefined {
  if (!facts || !('goalContinuity' in facts)) return;
  const card=facts.goalContinuity;
  if (!card || typeof card!=='object'
    || !('worldKey' in card) || typeof card.worldKey!=='string'
    || !('focus' in card) || typeof card.focus!=='string'
    || !('index' in card) || typeof card.index!=='string'
    || !('holds' in card) || !Array.isArray(card.holds) || !card.holds.every(s=>typeof s==='string')) return;
  return {worldKey:card.worldKey, focus:card.focus, index:card.index, holds:card.holds};
}
// A server pack can supply a short, already paired public suggestion. It
// never becomes a goal, player binding, accepted invitation or private quote.
export function handoffProposal(facts:Facts,scope:MinecraftScope,now:number){
  if(!facts||!('publicPeerProposal' in facts)||!scope.world)return;
  const p=facts.publicPeerProposal;
  if(!p||typeof p!=='object'||!('worldKey' in p)||p.worldKey!==scope.world||
    !('at' in p)||typeof p.at!=='number'||!Number.isSafeInteger(p.at)||now<p.at||now-p.at>=300_000||
    !('line' in p)||typeof p.line!=='string'||!/^[-\p{L}\p{N}_·]{1,24} 提过“[\p{L}\p{N} ]{2,48}”$/u.test(p.line))return;
  if ('reply' in p) {
    if (typeof p.reply!=='string'||!/^我(?:先|继续|负责)[\p{Script=Han}]{2,8}$/u.test(p.reply)||
        !/ 提过“我(?:先|继续|负责)[\p{Script=Han}]{2,8}”$/u.test(p.line))return;
    return '附近分工对话（履约未确认，先核对近况）'+p.line+'，我发过“'+p.reply+'”';
  }
  return '附近旧提议（未确认，先核对最新约定）'+p.line;
}

type ConnectionSample = { phase: string; ready: boolean } | null;
export function waitingForConnection(sample?: ConnectionSample) {
  return sample?.ready === false && (sample.phase === 'connecting' || sample.phase === 'retrying');
}

/** Only a transport-confirmed wait can pace idle ticks. Expired facts alone do not imply a disconnect. */
export function unreadyHandoff(sample?: ConnectionSample) {
  const empty = currentHandoff(undefined, null);
  return waitingForConnection(sample) ? { ...empty, connectionPending: true as const } : empty;
}

export function currentHandoff(scope: MinecraftScope | undefined, parts: Record<string,string> | null,
  work?: { id: string; goal: string; resume?: boolean }, continuity?: GoalContinuity, proposal?: string) {
  const key = scope && parts && contextScopeKey(scope);
  if (!key || !scope || !parts || (continuity && continuity.worldKey!==scope.world)) return { scope: null, receipts: [], blockers: ['尚无当前世界的有效读数'], pending: [] };
  const select = (...values:(string | undefined)[]) => values.filter((v): v is string => !!v).map(v => v.slice(0,280));
  // Never truncate a ticket ID into a different (potentially valid) one.
  const ticket = work && (/^[A-Za-z0-9_.:-]{1,48}$/.test(work.id) ? 'id=' + work.id : 'mc_worker list核对原id');
  const pending = work && (ticket + (work.resume
    ? ' 同世界核对原单后mc_worker resume仅传id：' : ' 执行中，勿重开，尚未验收：') + work.goal).slice(0,84);
  const prefix = scopePrefix(scope);
  const heading = prefix.length <= 70 ? prefix : '[Minecraft · ' + scope.world?.slice(0,54) + ']';
  // The scene string may start with a detour or a long movement trace. The
  // SDK owns goal selection. An older SDK has only the plain text projection.
  const current = continuity;
  const limit = 420 - (pending?.length ?? 0);
  const head = heading + ' ' + (current?.focus || parts.goals || '当前无已核实的登记目标');
  const indexed = current?.index ? head + ' · ' + current.index : head;
  return {
    scope: key, goal: (indexed.length<=limit ? indexed : head).slice(0,limit),
    receipts: select(parts.goalMaterials, parts.construction, parts.rpgProgress, parts.coBuild, parts.queue),
    blockers: select(...(current?.holds ?? []), parts.lastObstacle),
    pending: select(pending, proposal, parts.commitments),
  };
}

export function terminalChatNoop(tool: string, data: unknown): boolean {
  if (!/^(?:my)?mc_(?:chat|do|voice)$/.test(tool) || !data || typeof data !== 'object') return false;
  const d = data as Record<string,unknown>;
  return d.sent === false && d.terminal === true && d.retryable === false && d.status === 'noop'
    && typeof d.code === 'string' && ['PUBLIC_CHAT_SUPPRESSED','CHAT_DUPLICATE','CHAT_RATE_LIMITED'].includes(d.code);
}

/** The current tool set belongs to the source connection until the next
 * turn. A return attempt is not confirmation that rollback connected. */
export function switchReceipt(previous:string,previousId:string|undefined,
  target:{id:string;label:string;publicServerAddress?:string|null},activeId:string|undefined,ready:boolean,error:unknown) {
  const terminalNoRetry=true as const;
  if(error!=null || activeId!==target.id) {
    const returned=!!previousId && previousId===activeId && ready;
    return {failed:true as const,terminalNoRetry,text:'切换到「'+target.label+'」未成功。'+(returned
      ?'已重新连上「'+previous+'」。':'尚未确认恢复旧连接。')+'本轮结束，等新连接与现场，不重发旧操作。'};
  }
  const addr=target.publicServerAddress?'，公开地址：'+target.publicServerAddress:'';
  return {terminalNoRetry,text:'从「'+previous+'」切换至「'+target.label+'」（'+target.id+addr+'），'
    +(ready?'新连接已就绪。':'等待登录确认。')+'旧服任务单独保留。本轮结束，等新服现场和工具加载后接续本服目标。'};
}
