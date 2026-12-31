/** Private projection for the RPG ledger. No edits to wire evidence or host time. */
type View = {ownerUuid:string; worldKey:string; connection:number; revision:number};
type Packet = Record<string,unknown>;
const obj=(x:unknown):x is Packet=>!!x && typeof x==='object' && !Array.isArray(x);
const uuid=(s:unknown):s is string=>typeof s==='string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(s);
const positive=(n:unknown):n is number=>Number.isSafeInteger(n) && Number(n)>0;
type Sample={scope:string;session:string;request:string;seq:number;server:number;at:number;upper:number;stable:boolean};
const scopeKey=(v:View)=>JSON.stringify([v.ownerUuid,v.worldKey,v.connection,v.revision]);

// No clock samples from raw chat, arbitrary status frames or tool arguments.
// Only a successfully correlated, self-scoped, read-only journal can supply
// a bound. Two fresh increasing samples must agree. Only correct a clock
// ahead of ours: never make a stale page younger or lengthen its deadline.
export class JournalClock {
  private last?:Sample;
  sample(receipt:unknown, view:View|undefined, username:string|undefined, now:number) {
    if (!view || !username || !obj(receipt) || receipt.query!=='journal' || receipt.phase!=='replied'
      || receipt.username!==username || receipt.outcomeUnknown!==false || !obj(receipt.reply) || receipt.reply.ok!==true
      || !positive(receipt.sentAtMs) || typeof receipt.endedAt!=='string' || typeof receipt.requestId!=='string'
      || !receipt.requestId || !positive(now)) return;
    const end=Date.parse(receipt.endedAt), start=receipt.sentAtMs, v=receipt.reply.data;
    if (!Number.isSafeInteger(end) || end<start || end-start>1000 || now<end || now-end>1000 ||
        !obj(v) || v.type!=='journal' || v.schemaVersion!==1 || v.readOnly!==true || v.scope!=='self' ||
        !uuid(view.ownerUuid) || v.subjectUuid!==view.ownerUuid || v.storageUncertain!==false ||
        (v.worldKey!==undefined && v.worldKey!==view.worldKey) || !uuid(v.sessionId) ||
        !positive(v.observedAt) || !positive(v.sequence)) return;
    const p=this.last, scope=scopeKey(view), same=p && p.scope===scope && p.session===v.sessionId;
    if (same && (p.seq>=v.sequence || p.request===receipt.requestId || p.server>=v.observedAt)) return;
    const upper=v.observedAt-start;
    if (v.observedAt-end<=5000 || upper>30_000) { this.last=undefined; return; }
    const stable=!!same && now>=p.at && now-p.at<=600_000 && Math.abs(upper-p.upper)<=750;
    this.last={scope,session:v.sessionId,request:receipt.requestId,seq:v.sequence,server:v.observedAt,at:now,upper,stable};
  }

  project(text:string,view:View|undefined,now:number) {
    const p=this.last;
    if (!p?.stable || !view || scopeKey(view)!==p.scope || !positive(now) || now<p.at || now-p.at>600_000 || text.length>65536) return text;
    const wire=/^(MC_JOURNAL|MC_TASK_STATE|MC_GUILD_RECEIPT|MC_JOURNAL_RECEIPT) (\{[^\r\n]*\})$/u.exec(text);
    if (!wire) return text;
    let v:unknown;
    try { v=JSON.parse(wire[2]); } catch { return text; }
    if (!obj(v) || v.schemaVersion!==1 || v.scope!=='self' || v.sessionId!==p.session ||
        (v.subjectUuid??v.playerUuid)!==view.ownerUuid || (v.playerUuid!==undefined && v.playerUuid!==view.ownerUuid) ||
        (v.worldKey!==undefined && v.worldKey!==view.worldKey) || !positive(v.sequence) || !positive(v.observedAt)) return text;
    if (wire[1]==='MC_JOURNAL' ? (v.sequence!==p.seq || v.observedAt!==p.server) : (v.sequence<=p.seq || v.observedAt<p.server)) return text;
    // Keep the usual recency/monotonicity checks downstream, in local units.
    // Use the send end of the interval so a slow reply cannot gain lifetime.
    if (v.observedAt-p.upper>now+500) return text;
    const local=(row:Packet)=>{
      for (const key of ['observedAt','acceptedAt','startedAt','endedAt','expiresAt','deadlineAt'])
        if (positive(row[key])) row[key]=row[key]-p.upper;
    };
    local(v);
    if (Array.isArray(v.items)) for (const item of v.items) if (obj(item)) local(item);
    return wire[1]+' '+JSON.stringify(v);
  }
}
