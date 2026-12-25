// Private, owner-scoped terminal receipts and historical readbacks are
// different evidence. Neither creates a new goal binding, infers contents
// of the backpack, consumes an order or grants permission to send a claim.
type Packet = Record<string, unknown>;
const contractPattern=/^tm_[a-z0-9_]{1,60}$/u;
const uuidPattern=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u;
const uuid=(x:unknown):x is string=>typeof x==='string' && uuidPattern.test(x);
const validTime=(x:unknown):x is number=>Number.isSafeInteger(x)&&Number(x)>0;
export function receiptRequest(args:readonly string[]) {
  return args.length===2 && typeof args[0]==='string' && contractPattern.test(args[0]) && uuid(args[1]);
}

export function contractReceipt(v:Packet) {
  const {contractId:id,runId:run,sessionId:session,observedAt:at,sequence:seq}=v;
  if(v.schemaVersion!==1 || v.scope!=='self' || typeof id!=='string'||!contractPattern.test(id)||
    !uuid(run)||v.taskKey!=='contract:'+id+':'+run||!uuid(session)||!validTime(at)||!validTime(seq))return;
  if(v.type==='MC_GUILD_RECEIPT' && v.kind==='guild_contract' && uuid(v.playerUuid) &&
    (v.subjectUuid===undefined || v.subjectUuid===v.playerUuid) && v.readOnly===false &&
    v.historical===undefined && v.committed===true && v.state==='completed' && v.goalCompleted===true &&
    v.storageUncertain!==true){
    return {id,run,session,at,seq,owner:v.playerUuid,source:'commit' as const,state:'completed' as const,ended:at};
  }
  if(v.type!=='MC_JOURNAL_RECEIPT'||!uuid(v.subjectUuid)||v.readOnly!==true||v.historical!==true||
     typeof v.storageUncertain!=='boolean'||'committed' in v||'goalCompleted' in v||'playerUuid' in v)return;
  const state=v.state;
  if(state==='unknown'?v.endedAt!==undefined:
    !(['completed','cancelled'].includes(String(state))&&typeof state==='string'&&
      v.storageUncertain===false&&validTime(v.endedAt)&&v.endedAt<=at))return;
  return {id,run,session,at,seq,owner:v.subjectUuid,source:'history' as const,
    state:state as 'completed'|'cancelled'|'unknown',ended:typeof v.endedAt==='number'?v.endedAt:undefined};
}
type Receipt=NonNullable<ReturnType<typeof contractReceipt>>;
type Goal={text:string;target?:string|null;evidenceScope?:string;at?:number;restartAttempt?:boolean};
export class ContractReceipts {
  private latest?:{session:string;seq:number};
  private proofs=new Map<string,Receipt>();

  // Same authenticated login and monotone stream as an earlier validated
  // personal journal/transition. Never bind to chat, arbitrary JSON or global events.
  noteSession(v:Packet){
    const session=v.sessionId,seq=v.sequence;
    if(!uuid(session)||!validTime(seq)||this.latest&&(session!==this.latest.session||seq<=this.latest.seq))return;
    this.latest={session,seq};
  }
  observe(v:Packet,owner:string,world:string,now:number){
    const r=contractReceipt(v);
    if(!r||r.owner!==owner||!world||v.worldKey!==undefined&&v.worldKey!==world||
      !Number.isFinite(now)||r.at>now+5000||now-r.at>30_000||
      this.latest&&(this.latest.session!==r.session||r.seq<=this.latest.seq))return;
    this.latest={session:r.session,seq:r.seq};
    // A cancellation, a conflict or an uncertain read clears historical
    // evidence. No expiry extension on duplicate or out-of-order frames.
    const key=r.id+':'+r.run,prior=this.proofs.get(key);
    if(prior&&prior.at>r.at)return;
    this.proofs.delete(key);
    if(r.state==='completed'){
      if(this.proofs.size>=8)this.proofs.delete(this.proofs.keys().next().value!);
      this.proofs.set(key,r);
    }
    return r;
  }
  find(goal:Goal,scope:string|undefined,now:number,binding:(id:string,run:string)=>string){
    const r=this.reference(goal,scope,now,binding);
    return r && now-r.at<=120_000?r:undefined;
  }
  /** Same-session pointer for a fresh read, never evidence for closing a goal. */
  reference(goal:Goal,scope:string|undefined,now:number,binding:(id:string,run:string)=>string){
    if(!scope||!goal.target||goal.restartAttempt||goal.evidenceScope&&goal.evidenceScope!==scope)return;
    for(const r of this.proofs.values()){
      if(goal.target!==r.id&&goal.target!=='contract:'+r.id)continue;
      if(now<r.at-5000||now-r.at>600_000||!r.ended||goal.at!==undefined&&goal.at>r.ended+5000||
         scope!==binding(r.id,r.run))continue;
      // A conflicting explicit reference cannot be repaired by title match.
      if([...goal.text.matchAll(/\btm_[a-z0-9_]+\b/gu)].some(([id])=>id!==r.id)||
         [...goal.text.matchAll(/(?:\brunId\s*[:=：]?\s*|@)([\da-f-]{8,36})\b/giu)].some(([,run])=>!r.run.startsWith(run.toLowerCase())))continue;
      return r;
    }
  }
}
