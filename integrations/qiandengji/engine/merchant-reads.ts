import type { ServerQueryDefinition } from 'agent-mc-world/extension';
import { tradeView } from './event-projection.ts';

const merchant=/^[sv]-[0-9a-f]{8}$/;
// Only an item name, never a count, option, merchant ID or another command.
const item=/^(?:minecraft:)?[\p{L}][\p{L}\p{N}_]{0,37}$/u;
// This grammar has no purchase action. A free-text search is still valid;
// intercept only the well-defined attempt to pass a merchant as a flag.
export function merchantQuoteIssue(command:string):string|undefined {
  const match=/^\/mycli\s+trade\s+(?:sell|buy)\s+(\S+)(?:\s+[1-9]\d*)?\s+--merchant\s+(\S+)$/iu.exec(command.trim());
  if(!match || !item.test(match[1]) || !merchant.test(match[2]))return;
  return '未发送。trade buy/sell 仅查报价，数量和 --merchant 会被当成物品名。用 /mycli trade info '+match[2]+
    ' 核价，到场确认商人并右键交易。按实际成交与委托进度分别核验。'+(match[2].startsWith('s-')?'商店不计入村民收购，查 /mycli village villagers。':'');
}

function catalog(args:readonly string[]){
  if(!args.every(a=>typeof a==='string' && a.length<=48))return;
  const [op,subject]=args;
  if(op==='list' && args.length===1)return 'all';
  if(op==='info' && args.length===2 && subject && merchant.test(subject))return 'merchant';
  if(op==='find' || op==='buy' || op==='sell'){
    if(args.length===1 && op!=='find')return op;
    if(args.length===2 && subject && item.test(subject))return op==='find'?'all':op;
  }
}

// Only on the pack's authenticated server-message lane. There is no echoed
// nonce. Bind mode, subject and page, and never treat a quote as a purchase.
type Reply=Readonly<{text:string;textTruncated:boolean;data?:unknown;ok?:boolean;dataTruncated?:boolean}>;
export const merchantOffers: ServerQueryDefinition & {
  presentReply:(reply:Reply)=>{text:string;data:unknown}|undefined;
}={
  id:'trade.offers',
  description:'已加载商人的首屏报价（只读）。["list"]、["info","商人ID"]、["find","物品"]、["buy"或"sell",可选物品]。不是成交，交易前到场核实。',
  argumentsSchema:{type:'array',minItems:1,maxItems:2,items:{type:'string',maxLength:48}},
  command:args=>catalog(args)?'/mycli trade '+args.join(' '):null,
  matchReply(text,args,username){
    const mode=catalog(args);
    if(!username || !mode || !text.startsWith('MC_TRADE {') || /[\r\n]/.test(text))return null;
    try {
      const data=JSON.parse(text.slice('MC_TRADE '.length));
      if(data.mode!==mode || data.query!==(args[1]??'') || data.page!==1 || !tradeView(data))return null;
      return {ok:true,data};
    } catch { return null; }
  },
  presentReply(reply){
    if(reply.ok!==true || reply.textTruncated || reply.dataTruncated || !reply.text?.startsWith('MC_TRADE {'))return;
    try {
      if(JSON.stringify(JSON.parse(reply.text.slice('MC_TRADE '.length)))!==JSON.stringify(reply.data))return;
    } catch { return; }
    const r=reply.data as Record<string,unknown>|undefined;
    const view=r && tradeView(r);
    // The raw offers remain in the SDK receipt and archive. Do not spend
    // context twice on the same four rows or confuse UUIDs with entity IDs.
    if(view && r)return {text:view.text,data:{type:r.type,mode:r.mode,page:r.page,total:r.total,observedAt:r.observedAt}};
  },
};

type Viewer={ownerUuid:string;worldKey:string;revision:number;connection:number};
const scope=(v:Viewer)=>JSON.stringify([v.ownerUuid.toLowerCase(),v.worldKey,v.connection,v.revision]);
const shops='/mycli world shops';

// Individual location messages have no end marker. Never manufacture a
// complete result. Suppress only the brief echo of a real outbound listing.
export class ShopLocations {
  private sent?:{scope:string;at:number};
  clear(){this.sent=undefined}
  submitted(command:string,view?:Viewer,now=Date.now()){
    if(command===shops)this.sent=view?{scope:scope(view),at:now}:undefined;
  }
  replay(command:string,view?:Viewer,now=Date.now()){
    if(command!==shops || !this.sent)return;
    if(!view || scope(view)!==this.sent.scope || now<this.sent.at || now-this.sent.at>=5000){
      this.clear();
      return;
    }
    return {text:'商店地点刚查询过，未重发。请看原服务器逐行消息，暂不能确认列表是否完整。',
      data:{status:'unconfirmed',sent:false,submittedAt:this.sent.at},
      feedback:{outcomeKind:'ok_reused' as const,code:'recent_shop_locations',redundantPoll:true as const,terminalNoRetry:true as const}};
  }
}
