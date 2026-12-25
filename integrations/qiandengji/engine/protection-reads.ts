import { landAccessStatus, PROTECTION_CHANNEL } from './agentfriend-protection.ts';

type Viewer={ownerUuid:string;worldKey:string;revision:number;connection:number;at?:readonly [number,number,number]};
const scope=(v:Viewer)=>JSON.stringify([v.ownerUuid.toLowerCase(),v.worldKey,v.connection,v.revision]);
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
function address(command:string) {
  const match=/^\/mycli\s+protect\s+(place|break|use)\s+(-?\d+)\s+(-?\d+)\s+(-?\d+)(?:\s+--(?:json|verbose))*$/iu.exec(command.trim());
  if(!match||!match.slice(2,5).map(Number).every(Number.isSafeInteger))return;
  return match[1]!.toLowerCase()+' '+match.slice(2,5).map(Number).join(' ');
}

/** A very short read cache for explicit CLI questions only. Not the path
 * protection port: never authorizes a write, movement, dig or placement. */
export class ProtectionReads {
  private scope?:string;
  private session?:string;
  private sequence=0;
  private rows=new Map<string,{at:number;status:string;replays:number}>();
  private outstanding=new Map<string,{at:number;address?:string;replays:number}>();
  clear(){this.rows.clear();this.outstanding.clear();}
  // A transmission is evidence of an attempt only. Never infer permission
  // from chat text. A new cell, query form or recovery after expiry goes out.
  private request(command:string,v:Viewer){
    if(!uuid.test(v.ownerUuid)||!v.worldKey||command.length>192||/[\p{Cc}\p{Zl}\p{Zp}]/u.test(command))return;
    const query=command.trim().toLowerCase().replace(/ +/g,' ');
    const addr=address(query);
    if(addr)return {key:query,address:addr};
    if(query==='/mycli protect info'&&v.at?.length===3&&v.at.every(Number.isSafeInteger))
      return {key:query+' '+v.at.join(),address:undefined};
  }
  submitted(command:string,v:Viewer|undefined,now=Date.now()){
    if(!v)return;
    const q=this.request(command,v);
    if(!q)return;
    this.bind(v);
    if(q.address)this.rows.delete(q.address);
    this.outstanding.delete(q.key);
    if(this.outstanding.size>=32)this.outstanding.delete(this.outstanding.keys().next().value!);
    this.outstanding.set(q.key,{at:now,address:q.address,replays:0});
  }
  private bind(v:Viewer) {
    const id=scope(v);
    if(this.scope!==id){this.clear();this.scope=id;this.session=undefined;this.sequence=0;}
  }
  observe(channel:unknown,payload:unknown,v:Viewer|undefined,now=Date.now()) {
    if(!v||channel!==PROTECTION_CHANNEL||!uuid.test(v.ownerUuid)||!(payload instanceof Uint8Array)||payload.length>32768)return;
    this.bind(v);
    let d;
    try{d=JSON.parse(Buffer.from(payload).toString('utf8'));}catch{return;}
    if(!d||d.schemaVersion!==1||d.world!==v.worldKey||typeof d.subjectUuid!=='string'||
       d.subjectUuid.toLowerCase()!==v.ownerUuid.toLowerCase()||typeof d.sessionId!=='string'||
       !uuid.test(d.sessionId)||this.session&&this.session!==d.sessionId||!Number.isSafeInteger(d.sequence)||
       d.sequence<=this.sequence||!Number.isSafeInteger(d.observedAt)||Math.abs(d.observedAt-now)>5_000)return;
    this.session=d.sessionId;this.sequence=d.sequence;
    if(d.readOnly!==true||d.kind!==undefined||d.targets!==undefined||d.retryAfterMs!=null||
        ![d.x,d.y,d.z].every(Number.isSafeInteger)||!['place','use','break'].includes(d.action)){
      this.clear();return;
    }
    const status=landAccessStatus(d),key=[d.action,d.x,d.y,d.z].join(' ');
    this.rows.delete(key);
    for(const [k,r] of this.outstanding)if(r.address===key)this.outstanding.delete(k);
    if(status==='unknown'||(d.dimension!==undefined&&d.dimension!==d.world))return;
    if(this.rows.size>=64)this.rows.delete(this.rows.keys().next().value!);
    this.rows.set(key,{status,at:now,replays:0});
  }
  replay(command:string,v:Viewer|undefined,now=Date.now()){
    if(!v)return;
    const q=this.request(command,v);
    if(!q)return;
    this.bind(v);
    const key=q.address;
    const pending=this.outstanding.get(q.key);
    if(pending&&now>=pending.at&&now-pending.at<12_000){
      return {text:'同一保护查询已发出，尚无可匹配的只读权限凭据，本次未重发。不能据此施工，核对本人承包的范围和材料，勿重复问同一格。',
        data:{status:'unconfirmed',check:'unknown',sent:false,submittedAt:pending.at},
        feedback:{outcomeKind:'ok_reused' as const,code:'protect_pending_read',redundantPoll:true as const,
          ...( ++pending.replays>=2 ? {terminalNoRetry:true as const} : {})}};
    }
    if(!key)return;
    const row=this.rows.get(key);
    if(!row||now<row.at||now-row.at>=45_000)return;
    return {text:'本服刚查过 '+key+'，'+Math.floor((now-row.at)/1000)+' 秒前 '+row.status+
      '，未重发。只读预检不授予施工权。'+(row.status==='deny'?'换可用位置，勿破坏。':'用本人当前承包详情确认范围和材料；多格可用 protect batch。'),
      data:{status:'recent_read',check:row.status,observedAt:row.at,sent:false},
      feedback:{outcomeKind:'ok_reused' as const,code:'recent_protect_read',redundantPoll:true as const,
        ...( ++row.replays>=2 ? {terminalNoRetry:true as const} : {})}};
  }
}
