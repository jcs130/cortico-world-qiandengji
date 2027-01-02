import {compatibleContractKeys, guildContractGoal, guildContractReleased, guildTaskProgress} from './guild-contracts.ts';

// Private, owner-scoped terminal receipts and historical readbacks are
// different evidence. Neither creates a new goal binding, infers contents
// of the backpack, consumes an order or grants permission to send a claim.
type Packet = Record<string, unknown>;
const contractPattern=/^tm_[a-z0-9_]{1,60}$/u;
// The board commits the same owner/run envelope as market orders.
// The historical API accepts tm_ only. Never widen receiptRequest.
function dailyCommit(id:string){
  const date=/^db_(\d{4})(\d\d)(\d\d)_[a-z0-9_]{2,40}$/u.exec(id);
  if(!date)return false;
  const [,y,m,d]=date;
  const day=new Date(Date.UTC(+y,+m-1,+d));
  return day.getUTCFullYear()===+y&&day.getUTCMonth()===+m-1&&day.getUTCDate()===+d;
}
const uuidPattern=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u;
const uuid=(x:unknown):x is string=>typeof x==='string' && uuidPattern.test(x);
const validTime=(x:unknown):x is number=>Number.isSafeInteger(x)&&Number(x)>0;
export function receiptRequest(args:readonly string[]) {
  return args.length===2 && typeof args[0]==='string' && contractPattern.test(args[0]) && uuid(args[1]);
}

export function contractReceipt(v:Packet) {
  const {contractId:id,runId:run,sessionId:session,observedAt:at,sequence:seq}=v;
  if(v.schemaVersion!==1 || v.scope!=='self' || typeof id!=='string'||!(contractPattern.test(id)||v.type==='MC_GUILD_RECEIPT'&&dailyCommit(id))||
    !uuid(run)||v.taskKey!=='contract:'+id+':'+run||!uuid(session)||!validTime(at)||!validTime(seq))return;
  if(v.type==='MC_GUILD_RECEIPT' && v.kind==='guild_contract' && uuid(v.playerUuid) &&
    (v.subjectUuid===undefined || v.subjectUuid===v.playerUuid) && v.readOnly===false &&
    v.historical===undefined && v.committed===true && v.state==='completed' && v.goalCompleted===true &&
    (v.storageUncertain===undefined||v.storageUncertain===false)){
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
export type Receipt=NonNullable<ReturnType<typeof contractReceipt>>;
export type SupplyDelivery = { id:string; run:string; world:string; owner:string; at:number; amount:number };
type Goal={text:string;target?:string|null;evidenceScope?:string;at?:number;revisionStartedAt?:number;restartAttempt?:boolean};
function compatibleReceipt(goal:Goal,id:string,run:string){
  if (!compatibleContractKeys(goal,id,run)) return false;
  // Never repair an explicit mismatch by matching a title or a prefix.
  return ![...goal.text.matchAll(/\b(?:tm|db)_[a-z0-9_]+\b/gu)].some(([key])=>key!==id) &&
    ![...goal.text.matchAll(/(?:\brunId\s*[:=：]?\s*|@)([\da-f-]{8,36})\b/giu)].some(([,ref])=>!run.startsWith(ref.toLowerCase()));
}
// A prose target is not an identity. It may qualify a previously bound slot
// only when both fields name exactly one intact market key. Never enroll a
// draft, accept a quoted shortcut, or infer an attempt from a name.
function matchesReceipt(goal:Goal,scope:string,id:string,run:string,ended:number,binding:(id:string,run:string)=>string){
  if(!goal.target||goal.restartAttempt||scope!==binding(id,run)||!compatibleReceipt(goal,id,run))return false;
  const key='contract:'+id;
  if(goal.target===id||goal.target===key||goal.target===key+':'+run||goal.target===key+'@'+run)return true;
  if(!contractPattern.test(id)||scope!==goal.evidenceScope||!guildContractGoal(goal)||
      !validTime(goal.at)||goal.at>ended||goal.revisionStartedAt!==undefined&&
      (!validTime(goal.revisionStartedAt)||goal.revisionStartedAt>ended))return false;
  return [goal.target,goal.text].every(text=>{
    const refs=text.match(/(?:tm|db)_[a-z0-9_]+/giu);
    if(refs?.length!==1||refs[0]!==id||/[@/\\]|(?:\brun(?:Id)?\b|场次|contract\s*[:：])|[\da-f]{8}-[\da-f-]{27}/iu.test(text))return false;
    const [before,after]=text.split(id);
    return /(?:^|[\s，。；、：,;(（])$/u.test(before)&&/^(?:$|[\s，。；、：,;)）])/u.test(after);
  });
}

export class ContractReceipts {
  private readonly checked=new Set<string>();
  private latest?:{session:string;seq:number};
  private proofs=new Map<string,Receipt>();

  // The public board only supplies a floor. A personal commit and its
  // immediately following delivery detail form a separate, one-use pair.
  private delivery?:Omit<SupplyDelivery,'amount'> & {received:number};
  private pendingSupply?:number;
  private counter?:{title:string;target:number;at:number};
  private supply?:{title:string;need:number;at:number};

  supplyNeed(now:number){
    const s=this.supply;
    if(s&&now>=s.at&&now-s.at<=120_000)return {item:'bread',need:s.need};
  }
  private clearSupply(){this.pendingSupply=undefined;this.supply=undefined;this.counter=undefined;}

  // Only the observed daily bread contract has this wire/text pair. Do
  // not guess item ids, quantities or spend permissions from other titles.
  supplyReceipt(v:Packet,owner:string,world:string,now:number){
    this.delivery=undefined;
    const {contractId:id,runId:run,sessionId:session,sequence:seq,observedAt:at}=v;
    if(v.type!=='MC_GUILD_RECEIPT'||v.schemaVersion!==1||v.kind!=='guild_contract'||
       v.scope!=='self'||!uuid(owner)||v.playerUuid!==owner||v.subjectUuid!==undefined&&v.subjectUuid!==owner||
       !world||v.worldKey!==undefined&&v.worldKey!==world||!uuid(run)||!uuid(session)||!validTime(seq)||
       !validTime(at)||at>now+5000||now-at>30_000||v.readOnly!==false||v.historical!==undefined||
       v.committed!==true||v.storageUncertain!==undefined&&v.storageUncertain!==false||
       !validTime(now)||typeof id!=='string'||!/^db_\d{8}_supply_bread$/u.test(id)||
       v.taskKey!=='contract:'+id+':'+run||this.latest&&(this.latest.session!==session||seq<=this.latest.seq))return;
    const active=v.state==='active'&&v.goalCompleted===false;
    if(!active&&!(v.state==='completed'&&v.goalCompleted===true))return;
    this.latest={session,seq};this.clearSupply();
    if(active)this.pendingSupply=now;
    else this.delivery={id,run,world,owner,at,received:now};
  }

  // There is no owner/run field in the normal detail packet. It can
  // narrow a personal commit but never identify a goal on its own.
  supplyDelivery(text:string,owner:string,world:string,now:number):SupplyDelivery|undefined{
    const pending=this.delivery;
    if(!pending||!text.startsWith('MC_'))return;
    this.delivery=undefined;
    if(owner!==pending.owner||world!==pending.world||!validTime(now)||now<pending.received||
       now-pending.received>2000||!text.startsWith('MC_GUILD_DELIVERY ')||text.length>8192)return;
    let data:Packet;
    try{data=JSON.parse(text.slice('MC_GUILD_DELIVERY '.length));}catch{return;}
    if(!data||data.schemaVersion!==1||data.status!=='success'||data.category!=='supplies'||
       data.item!=='minecraft:bread'||!validTime(data.amount)||data.amount>9999||
       Object.keys(data).some(k=>!['schemaVersion','status','category','item','amount','boxes'].includes(k)))return;
    const {id,run,at}=pending;
    return {id,run,owner,world,at,amount:data.amount};
  }

  // Only authenticated system feedback from this login reaches this method.
  // On reconnect require BOTH current personal status and its matching board
  // row. Counts on that board are public box stock, never carried inventory.
  supplyNotice(text:string,now:number){
    if(text.length>512||/[\r\n]/u.test(text))return;
    if(text.startsWith('已接公会委托：')){
      const accepted=/^已接公会委托：([^。；]{1,100})。公会补给箱还有 \d{1,9} 个面包；交付 ([1-9]\d{0,3}) 个。；完成后用 \/mycli guild claim 领取声望与箱中物资。$/u.exec(text);
      const at=this.pendingSupply;
      this.clearSupply();
      if(accepted&&at!==undefined&&now>=at&&now-at<=3000)
        this.supply={title:accepted[1],need:Number(accepted[2]),at:now};
      return;
    }
    if(guildContractReleased(text)||/^(?:公会生活委托：|阶段已交付|委托交付成功！)/u.test(text)){
      this.clearSupply();return;
    }
    const status=guildTaskProgress(text);
    if(status){
      if(this.supplyNeed(now)&&status.title===this.supply?.title&&status.target===this.supply.need)
        this.supply.at=now;
      else this.clearSupply();
      this.counter={title:status.title,target:status.target,at:now};
      return;
    }
    const c=this.counter;
    if(!c||now<c.at||now-c.at>3000||!text.startsWith('db_'))return;
    const row=/^db_\d{8}_supply_bread ([^·。；]{1,100}) · 公会补给箱还有 \d{1,9} 个面包；交付 ([1-9]\d{0,3}) 个。 · 声望\+\d{1,6} \/ 绿宝石×\d{1,6} \[本人在办\]$/u.exec(text);
    if(row&&row[1]===c.title&&Number(row[2])===c.target){
      this.supply={title:c.title,need:c.target,at:now};
      this.counter=undefined;
    }
  }

  // Same authenticated login and monotone stream as an earlier validated
  // personal journal/transition. Never bind to chat, arbitrary JSON or global events.
  noteSession(v:Packet){
    const session=v.sessionId,seq=v.sequence;
    if(!uuid(session)||!validTime(seq)||this.latest&&(session!==this.latest.session||seq<=this.latest.seq))return;
    this.delivery=undefined;
    this.latest={session,seq};
  }
  // A fresh acceptance can request one personal inventory/requirements
  // read. It is neither historical evidence nor a terminal receipt.
  startsRead(v:Packet,owner:string,world:string,now:number){
    const {contractId:id,runId:run,sessionId:session,sequence:seq,observedAt:at}=v;
    if(v.type!=='MC_GUILD_RECEIPT'||v.kind!=='guild_contract'||v.schemaVersion!==1||v.scope!=='self'||
      !world||v.worldKey!==undefined&&v.worldKey!==world||!uuid(owner)||v.playerUuid!==owner||
      v.subjectUuid!==undefined&&v.subjectUuid!==owner||v.state!=='active'||v.goalCompleted!==false||
      v.readOnly!==false||v.committed!==true||v.historical!==undefined||
      v.storageUncertain!==undefined&&v.storageUncertain!==false||
      typeof id!=='string'||!dailyCommit(id)&&!contractPattern.test(id)||!uuid(run)||
      v.taskKey!=='contract:'+id+':'+run||!uuid(session)||!validTime(seq)||!validTime(at)||
      at>now+5000||now-at>15_000||this.latest&&(session!==this.latest.session||seq<=this.latest.seq)||
      this.checked.has(id+':'+run))return;
    this.clearSupply();
    return v.taskKey as string;
  }
  observe(v:Packet,owner:string,world:string,now:number){
    const r=contractReceipt(v);
    if(!r||r.owner!==owner||!world||!validTime(now)||v.worldKey!==undefined&&v.worldKey!==world||
      !Number.isFinite(now)||r.at>now+5000||now-r.at>30_000||
      this.latest&&(this.latest.session!==r.session||r.seq<=this.latest.seq))return;
    this.latest={session:r.session,seq:r.seq};
    // A cancellation, a conflict or an uncertain read clears historical
    // evidence. No expiry extension on duplicate or out-of-order frames.
    const key=r.id+':'+r.run,prior=this.proofs.get(key);
    if(prior&&prior.at>r.at)return;
    // Consume the normal ordered receipt before arming the one-shot pair.
    // No daily-order sequence update here: observe() already advanced it.
    if(r.id==='tm_fishing_picnic'&&r.source==='commit'&&r.state==='completed'&&
        (v.storageUncertain===undefined||v.storageUncertain===false)&&validTime(now)){
      this.delivery={id:r.id,run:r.run,world,owner,at:r.at,received:now};
    }
    this.checked.delete(key);
    if(this.checked.size>=16)this.checked.delete(this.checked.values().next().value!);
    this.checked.add(key);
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
  /** A persisted exact key may ask for a read after reconnect. A missing
   * journal row cannot close, rebind or resubmit an order. */
  recoveryRead(goal:Goal,binding:(id:string,run:string)=>string){
    if(!goal.evidenceScope||goal.restartAttempt||!goal.target||!validTime(goal.at))return;
    let m:RegExpMatchArray|null=/^contract:(tm_[a-z0-9_]{1,60})[:@]([a-f0-9-]{36})$/u.exec(goal.target);
    // A compact board target can retain the original full task key in its
    // title. This recovers a read pointer only. The persisted world/attempt
    // binding below must independently verify it, even on a cold reconnect.
    if(!m&&/^contract:tm_[a-z0-9_]{1,60}$/u.test(goal.target)){
      const ids=[...goal.text.matchAll(/\bcontract:(tm_[a-z0-9_]{1,60})[:@]([a-f0-9-]{36})(?![\w.-])/gu)];
      if(!ids.length||ids.some(x=>'contract:'+x[1]!==goal.target||x[2]!==ids[0]![2]))return;
      m=ids[0]!;
    }
    if(!m||!receiptRequest([m[1],m[2]])||this.checked.has(m[1]+':'+m[2])||
        binding(m[1],m[2])!==goal.evidenceScope||!compatibleReceipt(goal,m[1],m[2]))return;
    return {query:'journal.receipt',arguments:[m[1],m[2]]};
  }
  /** This pointer can only select a read, never populate proofs. */
  canReadSaved(goal:Goal,id:string,run:string,ended:number,binding:(id:string,run:string)=>string){
    return !!goal.evidenceScope&&validTime(goal.at)&&goal.at<=ended&&
      (goal.revisionStartedAt===undefined||validTime(goal.revisionStartedAt)&&goal.revisionStartedAt<=ended)&&
      !this.checked.has(id+':'+run)&&matchesReceipt(goal,goal.evidenceScope,id,run,ended,binding);
  }
  /** Same-session pointer for a fresh read, never evidence for closing a goal. */
  reference(goal:Goal,scope:string|undefined,now:number,binding:(id:string,run:string)=>string){
    if(!scope||!validTime(now)||!goal.target||goal.restartAttempt||goal.evidenceScope&&goal.evidenceScope!==scope)return;
    for(const r of this.proofs.values()){
      if(now<r.at-5000||now-r.at>600_000||!r.ended||goal.at!==undefined&&(!validTime(goal.at)||goal.at>r.ended+5000)||
         (dailyCommit(r.id)&&(goal.at===undefined||goal.at>r.ended||goal.revisionStartedAt!==undefined&&
           (!validTime(goal.revisionStartedAt)||goal.revisionStartedAt>r.ended)))||
         !matchesReceipt(goal,scope,r.id,r.run,r.ended,binding))continue;
      return r;
    }
  }
}
