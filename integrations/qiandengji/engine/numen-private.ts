/** A private companion reply has two representations. Only the authenticated
 * recipient's structured payload can establish a return address. The caption
 * is presentation only, including when it arrives first or out of order.
 */
const decoder=new TextDecoder('utf-8',{fatal:true});
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu.test(v)&&!/^0[-0]*$/.test(v);
const account=(v:unknown):v is string=>typeof v==='string'&&/^[a-z0-9_]{1,16}$/iu.test(v);
const plain=(v:unknown,n:number):v is string=>typeof v==='string'&&v.trim().length>0&&v.length<=n&&!/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}§]/u.test(v);
const prefix='qd:npc-private-reply:';
const routeAge=120_000;
type Roster=Record<string,{uuid?:string}>;
type Audience={uuid?:string;account?:string;players?:Roster};
type Route={account:string;uuid:string;at:number;owner:string};
export function isPrivateCaption(insertion?:string){
  return typeof insertion==='string'&&insertion.startsWith(prefix)&&uuid(insertion.slice(prefix.length));
}
function consistent(players:Roster|undefined,name:string,id:string){
  return !Object.entries(players??{}).some(([user,p])=>
    user.toLowerCase()===name.toLowerCase()?p?.uuid?.toLowerCase()!==id:p?.uuid?.toLowerCase()===id);
}
export class NumenPrivateReplies {
  private readonly routes=new Map<string,Route>();
  clear(){this.routes.clear();}
  pending(now=Date.now()){
    return [...this.routes.values()].some(row=>now>=row.at&&now-row.at<=routeAge);
  }
  receive(packet:{channel?:unknown;data?:unknown},self:Audience,now=Date.now()){
    const data=packet.data;
    if(packet.channel!=='mcagent:voice'||!Buffer.isBuffer(data)||data.length>16_001||data[0]!==1)return;
    let r:Record<string,unknown>;
    try{r=JSON.parse(decoder.decode(data.subarray(1)));}catch{return;}
    // QiandengVoice 0.1.31 sent UUID-only v1 envelopes. An explicit kind
    // or account must never fall through to this legacy identity path.
    if(!r||typeof r!=='object'||Array.isArray(r))return;
    const legacy=!('speakerKind' in r || 'speakerName' in r || 'speakerAccount' in r || 'recipientAccount' in r);
    if(r.schemaVersion!==1||r.type!=='npc_private_reply'||r.channel!=='private'||
      !uuid(self.uuid)||!account(self.account)||!uuid(r.recipientUuid)||r.recipientUuid.toLowerCase()!==self.uuid.toLowerCase()||
      (r.recipientAccount!==undefined&&r.recipientAccount!==self.account)||
      !uuid(r.speakerUuid)||r.speakerUuid.toLowerCase()===self.uuid.toLowerCase()||
      !uuid(r.requestId)||r.messageId!==prefix+r.requestId||this.routes.has(r.messageId)||
      typeof r.sentAt!=='number'||!Number.isSafeInteger(r.sentAt)||r.sentAt<=0||r.sentAt>now+2000||now-r.sentAt>30_000||
      (!legacy&&(r.speakerKind!=='numen'||!plain(r.speakerName,64)))||!plain(r.text,512))return;
    const id=r.speakerUuid.toLowerCase();
    const name=r.speakerAccount===undefined
      ?Object.entries(self.players??{}).find(([,p])=>p?.uuid?.toLowerCase()===id)?.[0]:r.speakerAccount;
    if(!account(name)||name.toLowerCase()===self.account.toLowerCase()||!consistent(self.players,name,id))return;
    if(legacy){
      const matches=Object.entries(self.players??{}).filter(([key,p])=>key.toLowerCase()===name.toLowerCase()||p?.uuid?.toLowerCase()===id);
      if(matches.length!==1||matches[0]?.[1]?.uuid?.toLowerCase()!==id)return;
    }
    const display=legacy?name:r.speakerName;
    if(!plain(display,64))return;
    const route={account:name,uuid:id,at:now,owner:self.uuid.toLowerCase()};
    for(const [k,v] of this.routes)if(now-v.at>routeAge)this.routes.delete(k);
    if(this.routes.size>=128)return;
    this.routes.set(r.messageId,route);
    return {...route,display,text:r.text,messageId:r.messageId,sentAt:r.sentAt,legacy};
  }
  // Only resolve an explicit reply in this private namespace. Do not reuse
  // the last Java whisper or accept a display name as a verified account.
  reply(args:Record<string,unknown>,self:Audience,now=Date.now()){
    const key=args.replyToMessageId;
    if(typeof key!=='string'||!key.startsWith(prefix))return;
    const row=this.routes.get(key);
    if(!row||row.owner!==self.uuid?.toLowerCase()||now<row.at||now-row.at>routeAge||
      !consistent(self.players,row.account,row.uuid)||
      !Object.entries(self.players??{}).some(([name,p])=>name.toLowerCase()===row.account.toLowerCase()&&p?.uuid?.toLowerCase()===row.uuid)||
      (args.to===undefined?args.reply!==true:args.to!==row.account)||args.proactive===true)
      return {error:'私聊地址无效、已过期或收件人不符，未发送。不要改发公屏或语音。'};
    const {replyToMessageId:_key,reply:_reply,...rest}=args;
    return {args:{...rest,to:row.account}};
  }
}
