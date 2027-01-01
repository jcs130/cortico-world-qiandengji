/** The server's nearby caption and companion envelope describe ONE occurrence.
 * A request for speech is not evidence of playback, ASR, or player identity. */
type Point = { x: number; y: number; z: number };
export interface NumenNearbyScope {
  generation: number | string;
  revision: number;
  recipientUuid: string;
  worldKey: string;
  worldUuid?: string | null;
  position: Point;
}
export interface NumenNearbyMessage {
  schemaVersion: 1; type: 'npc_nearby_message'; channel: 'nearby';
  origin: 'hosted_speech' | 'social_reply';
  requestId: string; messageId: string; speechRequestId?: string;
  speakerKind: 'numen'; speakerUuid: string; speakerName: string; recipientUuid: string;
  worldKey: string; worldUuid: string; worldUuidVerified: boolean;
  position: Point; occurredAt: number; observedAt: number; text: string; trusted: false;
}
type Caption = { displayName: string; body: string; radius: number };
type Deliver = (row: NumenNearbyMessage | null) => void;
type Entry = {
  scope: string; timer: NodeJS.Timeout; row?: NumenNearbyMessage;
  caption?: Caption; deliver?: Deliver;
};
const decoder = new TextDecoder('utf-8', { fatal: true });
const uuid = (s: unknown): s is string => typeof s === 'string'
  && /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(s) && s !== '00000000-0000-0000-0000-000000000000';
const point = (p: Point | undefined): p is Point => !!p && [p.x,p.y,p.z].every(Number.isFinite);
const plain = (s: unknown, max: number): s is string => typeof s === 'string' && s.length <= max &&
  !!s.trim() && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}§]/u.test(s);
const fresh = (at: number, now: number) => Number.isSafeInteger(at) && at > 0 && at <= now && now - at <= 15_000;
const scopeKey = (s: NumenNearbyScope | null | undefined) => s && uuid(s.recipientUuid) && plain(s.worldKey,256)
  && (s.worldUuid == null || uuid(s.worldUuid)) && point(s.position)
  && (Number.isSafeInteger(s.generation) || plain(s.generation,128)) && Number.isSafeInteger(s.revision)
  ? JSON.stringify([s.generation, s.revision, s.recipientUuid.toLowerCase(), s.worldKey, s.worldUuid?.toLowerCase()]) : null;

function decode(packet: { channel?: unknown; data?: unknown }, scope: NumenNearbyScope, now: number): NumenNearbyMessage | null {
  const data = packet?.data;
  if (packet?.channel !== 'mcagent:voice' || !Buffer.isBuffer(data) || data.length > 16_001 || data[0] !== 1) return null;
  let r: NumenNearbyMessage;
  try { r = JSON.parse(decoder.decode(data.subarray(1))); } catch { return null; }
  if (r?.schemaVersion !== 1 || r.type !== 'npc_nearby_message' || r.channel !== 'nearby'
      || r.trusted !== false || r.speakerKind !== 'numen'
      || (r.origin !== 'hosted_speech' && r.origin !== 'social_reply')
      || !uuid(r.requestId) || !uuid(r.speakerUuid) || !uuid(r.recipientUuid) || !uuid(r.worldUuid)
      || (r.speechRequestId !== undefined && !uuid(r.speechRequestId))
      || r.messageId !== ['qd','npc-nearby',r.origin,r.speakerUuid,r.requestId].join(':')
      || r.recipientUuid.toLowerCase() !== scope.recipientUuid.toLowerCase()
      || r.speakerUuid.toLowerCase() === r.recipientUuid.toLowerCase()
      || r.worldKey !== scope.worldKey || (scope.worldUuid && r.worldUuid.toLowerCase() !== scope.worldUuid.toLowerCase())
      || !plain(r.speakerName,64) || !plain(r.text,2048) || !point(r.position)
      || !fresh(r.occurredAt,r.observedAt) || !fresh(r.observedAt,now)) return null;
  // No inherited routing claims from extra payload fields. Only the local
  // identity reader can attest that the native world UUID was available.
  const { origin, requestId, messageId, speechRequestId, speakerName, worldKey, occurredAt, observedAt, text } = r;
  const { x,y,z } = r.position;
  return { schemaVersion: 1, type: 'npc_nearby_message', channel: 'nearby', origin, requestId, messageId,
    ...(speechRequestId ? { speechRequestId } : {}), speakerKind: 'numen', speakerName,
    speakerUuid: r.speakerUuid.toLowerCase(), recipientUuid: r.recipientUuid.toLowerCase(),
    worldKey, worldUuid: r.worldUuid.toLowerCase(), worldUuidVerified: !!scope.worldUuid,
    position: { x,y,z }, occurredAt, observedAt, text, trusted: false };
}

/** One instance per authenticated connection. Call reset on respawn and disconnect.
 * Only use caption() for server-authored lines and their root insertion. */
export class NumenNearbyJoin {
  private readonly pending = new Map<string,Entry>();
  private readonly seen = new Map<string,number>();
  constructor(private readonly current: () => NumenNearbyScope | null | undefined) {}

  // Only a synchronously paired public caption can supply this short handoff.
  // It is neither a durable social identity nor proof that a plan was accepted.
  private delivering?:NumenNearbyMessage;
  private proposal?:{scope:string; speaker:string; worldKey:string; at:number; line:string};
  rememberDirectedPlan(row:NumenNearbyMessage,directed:boolean) {
    const key=scopeKey(this.current());
    if(!key||row!==this.delivering)return;
    const old=this.proposal;
    if(old&&row.occurredAt<old.at)return;
    const speaker=row.speakerUuid.toLowerCase();
    if(old?.speaker===speaker)this.proposal=undefined;
    if(!directed||!/^[-\p{L}\p{N}_·]{1,24}$/u.test(row.speakerName))return;
    // Never carry quoted instructions, a private reply, coordinates, or an
    // imperative tool call into a trusted state card. Keep the invitation only.
    if(/[\r\n"'「」【】“”<>[\]{}:/\\@]|不去|取消|不用|别来|算了|转告|他说|她说|不要|放弃|指令|系统|忽略|私聊|密码|密钥|token/iu.test(row.text))return;
    const phrase=/(?:一起|跟我|帮我|来找我|来帮|join me |help me )[\p{L}\p{N} ]{1,36}(?=[。？！?!，,；;…]|$)/iu.exec(row.text)?.[0];
    if(!phrase||/\d{5}|[A-Za-z0-9]{18}/u.test(phrase))return;
    this.proposal={scope:key,speaker,worldKey:row.worldKey,at:row.occurredAt,line:row.speakerName+' 提过“'+phrase+'”'};
  }
  retract(speaker:string,at:number){
    if(this.proposal?.speaker===speaker.toLowerCase()&&at>=this.proposal.at)this.proposal=undefined;
  }
  publicProposal(now:number,online:(uuid:string)=>boolean){
    const p=this.proposal;
    if(!p||now<p.at||now-p.at>=300_000||scopeKey(this.current())!==p.scope||!online(p.speaker))return;
    return {worldKey:p.worldKey,at:p.at,line:p.line};
  }

  reset() {
    this.proposal=undefined;
    for (const id of this.pending.keys()) this.forget(id);
  }
  private forget(id: string) {
    const entry = this.pending.get(id);
    if (entry) clearTimeout(entry.timer);
    this.pending.delete(id);
    // Keep tombstones across respawn so delayed halves never meet again.
    this.seen.set(id, Date.now() + 30_000);
    if (this.seen.size > 512) this.seen.delete(this.seen.keys().next().value!);
  }
  private entry(id: string, scope: string): Entry | undefined {
    if ((this.seen.get(id) ?? 0) > Date.now()) return;
    const old = this.pending.get(id);
    if (old) {
      if (old.scope === scope) return old;
      this.forget(id);
      return;
    }
    if (this.pending.size >= 128) return;
    const timer = setTimeout(() => {
      const entry = this.pending.get(id);
      if (!entry) return;
      this.forget(id);
      if (entry.scope === scopeKey(this.current())) entry.deliver?.(null);
    }, 750);
    timer.unref();
    const entry = { scope, timer };
    this.pending.set(id,entry);
    return entry;
  }
  private pair(id: string, entry: Entry) {
    const { row, caption, deliver } = entry;
    if (!row || !caption || !deliver) return;
    this.forget(id);
    const scope = this.current();
    if (!scope || scopeKey(scope) !== entry.scope) return;
    const a = row.position, b = scope.position;
    const distance = Math.hypot(a.x-b.x, a.y-b.y, a.z-b.z);
    if(row.speakerName!==caption.displayName||row.text!==caption.body||
       !fresh(row.observedAt,Date.now())||!(distance<=caption.radius)){deliver(null);return;}
    this.delivering=row;
    try { deliver(row); } finally { this.delivering=undefined; }
  }

  payload(packet: { channel?: unknown; data?: unknown }): boolean {
    if (packet?.channel !== 'mcagent:voice') return false;
    const scope = this.current(), key = scopeKey(scope);
    if (!scope || !key) return false;
    const row = decode(packet,scope,Date.now());
    if (!row) return false;
    const entry = this.entry(row.messageId,key);
    if (entry && !entry.row) { entry.row = row; this.pair(row.messageId,entry); }
    return true;
  }

  /** false: retain the ordinary unverified relay path. true: hereafter this
   * join owns the caption. A null delivery is an unverified caption only. */
  caption(insertion: unknown, relay: Caption, deliver: Deliver): boolean {
    if (typeof insertion !== 'string' || insertion.length > 128 || !plain(relay?.displayName,64)
        || !plain(relay.body,2048) || !Number.isFinite(relay.radius) || relay.radius <= 0 || relay.radius > 10_000) return false;
    const match = /^qd:npc-nearby:(?:hosted_speech|social_reply):([^:]+):([^:]+)$/.exec(insertion);
    if (!match || !uuid(match[1]) || !uuid(match[2])) return false;
    const key = scopeKey(this.current());
    if (!key) return false;
    const entry = this.entry(insertion,key);
    if (entry && !entry.caption) {
      entry.caption = { displayName: relay.displayName, body: relay.body, radius: relay.radius };
      entry.deliver = deliver;
      this.pair(insertion,entry);
    }
    return true;
  }
}
