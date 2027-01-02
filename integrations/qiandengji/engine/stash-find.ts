import type {ServerQueryDefinition} from 'agent-mc-world/extension';

const idPattern='^(?:minecraft:)?[a-z][a-z0-9_]{1,63}$';
const id=new RegExp(idPattern);
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const integer=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
export function findKey(args:readonly unknown[]){
  const arg=args[0];
  if(args.length!==1||typeof arg!=='string'||!id.test(arg))return;
  return arg.replace(/^minecraft:/,'');
}

/** Only the single-material read may be normalized. Keep help, page,
 * window, extraction and all unrecognized arguments on the original route. */
export function stashFindRead(command:string){
  const match=/^\/mycli arena stash find ([a-z0-9_:]+)(?: --json)?$/u.exec(command);
  if(!match||match[0]!==command||match[1]==='help')return;
  const key=findKey([match[1]]);
  return key?{query:'storage.find',arguments:[key]}:undefined;
}

/** Base IDs also match named gear. This lookup is a page index; its counts
 * and global slots never enter available inventory. */
export function readFind(value:unknown,owner:string,item:string,now:number){
  if(!record(value)||value.schemaVersion!==1||value.kind!=='stash_find'||value.scope!=='personal_stash'
    ||value.readOnly!==true||value.itemId!=='minecraft:'+item||value.matchMode!=='base_material'
    ||!uuid.test(owner)||typeof value.playerUuid!=='string'||value.playerUuid.toLowerCase()!==owner.toLowerCase()
    ||typeof value.sessionId!=='string'||!uuid.test(value.sessionId)||!integer(value.sequence,1,Number.MAX_SAFE_INTEGER)
    ||!integer(value.observedAt,1,Number.MAX_SAFE_INTEGER)||Math.abs(now-value.observedAt)>30_000
    ||!Array.isArray(value.pages)||value.pages.length>10||!value.pages.every(p=>integer(p,1,10))
    ||new Set(value.pages).size!==value.pages.length||value.limit!==16||!Array.isArray(value.slots)
    ||!integer(value.matchedSlots,0,540)||!integer(value.totalCount,0,540*99)
    ||value.slots.length!==Math.min(value.matchedSlots,16)||value.truncated!==(value.matchedSlots>16))return;
  const pages:number[]=value.pages;
  const slots:{slot:number;page:number;count:number}[]=[];
  const ids=new Set<number>();
  let sum=0;
  for(const row of value.slots){
    if(!record(row)||!integer(row.slot,1,540)||!integer(row.page,1,10)||!integer(row.count,1,99)
      ||Math.ceil(row.slot/54)!==row.page||!pages.includes(row.page)||ids.has(row.slot))return;
    ids.add(row.slot);sum+=row.count;
    slots.push({slot:row.slot,page:row.page,count:row.count});
  }
  const tail=value.matchedSlots-slots.length;
  if(pages.length-new Set(slots.map(s=>s.page)).size>tail||value.matchedSlots>pages.length*54||
      value.totalCount<sum+tail||value.totalCount>sum+99*tail)return;
  const {schemaVersion,kind,scope,playerUuid,sessionId,sequence,observedAt,readOnly,itemId,
    matchMode,totalCount,matchedSlots,limit,truncated}=value;
  return {schemaVersion,kind,scope,playerUuid,sessionId,sequence,observedAt,readOnly,itemId,
    matchMode,totalCount,matchedSlots,pages,slots,limit,truncated};
}

export function stashFind(owner?:string):ServerQueryDefinition&{
  presentReply(reply:Readonly<{ok?:boolean;data?:unknown;dataTruncated?:boolean}>):{text:string}|undefined
}{
  return {id:'storage.find',
    description:'跨十页只查本人个人箱里一个物品 ID，含改名物。不是随身库存。按命中页查 storage.stash 再取，老服无回执查 storage.overview。',
    argumentsSchema:{type:'array',minItems:1,maxItems:1,items:{type:'string',pattern:idPattern,maxLength:74}},
    command(args){
      const item=findKey(args);
      return item?'/mycli arena stash find minecraft:'+item+' --json':null;
    },
    matchReply(text,args,username){
      const item=findKey(args),prefix='MC_STASH_FIND ';
      if(!item||!owner||!username||!text.startsWith(prefix)||text.length>8192||/[\r\n]/u.test(text))return null;
      try{
        const data=readFind(JSON.parse(text.slice(prefix.length)),owner,item,Date.now());
        return data?{ok:true,data}:null;
      }catch{return null;}
    },
    presentReply(reply){
      if(!owner||!reply.ok||reply.dataTruncated||!record(reply.data))return;
      const item=findKey([reply.data.itemId]);
      const data=item&&readFind(reply.data,owner,item,Date.now());
      if(!data)return;
      const pages=data.pages.join('、');
      return {text:data.matchedSlots
        ?'个人箱同 ID '+item+' 共'+data.totalCount+'件（含改名物品），页 '+pages+'。查 storage.stash ["'+data.slots[0]!.page+'"] 核具体物品与全局槽，再取所需。'
        :'本人个人箱此次查无 '+item+'。不含随身、待入箱奖励或地面箱。'};
    },
  };
}

export const findHelp='/mycli arena stash find --help --json';
export type SupplyRead={query:string;arguments:string[]};
type Run={
  key:string;at:number;last:'help'|'find'|'page';abort:AbortController;
  page?:string;closed?:'confirmed'|'not-sent'|'unknown';
};
type LookupPorts={
  plan:()=>SupplyRead|undefined;
  help:(signal:AbortSignal)=>void;
  send:(read:SupplyRead,signal:AbortSignal)=>void;
};

/** One read-only index lookup, then at most one confirmed page per shortage.
 * No poller, no inventory operation. A failed read remains unknown. */
export class RepairLookup{
  private supported?:boolean;
  private run?:Run;
  clear(){
    this.run?.abort.abort();
    this.run=undefined;
    this.supported=undefined;
  }
  begin(key:string,now:number,ports:LookupPorts){
    const old=this.run;
    // There is no timer retry. A new demand may open another read after a
    // proven local refusal or an already settled page. Ambiguous sends stay
    // deduplicated even after the short UI hold expires.
    if(old&&(now-old.at<30_000||old.key===key&&old.closed!=='not-sent'&&old.closed!=='confirmed'))return;
    const plan=ports.plan();
    if(!plan)return;
    old?.abort.abort();
    const run:Run=this.run={key,at:now,last:'help',abort:new AbortController()};
    if(plan.query==='storage.stash'||this.supported){
      this.send(run,plan,ports);
    }else if(this.supported===undefined&&plan.query==='storage.find'){
      this.supported=false;
      ports.help(run.abort.signal);
    }else run.closed='unknown';
  }
  advance(text:string,now:number,ports:LookupPorts){
    const run=this.run;
    if(!run||!this.inFlight(run.key,now))return;
    if(run.last==='help'){
      if(!text.startsWith('MC_CLI_HELP ')||text.length>16384)return;
      let info:unknown;
      try{info=JSON.parse(text.slice('MC_CLI_HELP '.length));}catch{return;}
      if(!record(info)||info.path!=='/mycli arena stash find'||info.actionReadOnly!==true||
        info.jsonSupported!==true||info.resultPrefix!=='MC_STASH_FIND')return;
      this.supported=true;
    }else if(run.last!=='find'||text!=='storage.find')return;
    const next=ports.plan();
    if(!next||run.last==='find'&&next.query!=='storage.stash')return;
    this.send(run,next,ports);
  }
  private send(run:Run,read:SupplyRead,ports:LookupPorts){
    if(read.query==='storage.find'&&this.supported===true&&findKey(read.arguments))run.last='find';
    else if(read.query==='storage.stash'&&read.arguments.length===1&&/^(?:[1-9]|10)$/.test(read.arguments[0]!)){
      run.last='page';
      run.page=read.arguments[0];
    }
    else return;
    ports.send(read,run.abort.signal);
  }
  pendingKey(){return this.run?.key;}
  inFlight(key:string,now:number){
    const r=this.run;
    return !!r&&r.key===key&&!r.abort.signal.aborted&&!r.closed&&now>=r.at&&now-r.at<=15_000;
  }
  // Only the issuing phase can settle a refusal: a slow completion of
  // storage.find must never close the page that it has already handed off.
  failed(signal:AbortSignal,phase:Run['last'],unsent:boolean){
    const r=this.run;
    if(!r||r.closed||r.abort.signal!==signal||r.last!==phase)return;
    r.closed=unsent?'not-sent':'unknown';
    if(phase==='help'&&unsent)this.supported=undefined;
  }
  confirmedPage(key:string,page:string,sentAt:number,now:number){
    const r=this.run;
    if(!r||r.last!=='page'||r.page!==page||!this.inFlight(key,now)||
      !Number.isFinite(sentAt)||sentAt<r.at||sentAt>now)return false;
    r.closed='confirmed';
    return true;
  }
}
