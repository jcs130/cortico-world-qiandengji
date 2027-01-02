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
  return '未发送。trade buy/sell 仅查报价，末尾数字是页码，不支持 --merchant 指定成交。用 /mycli trade info '+match[2]+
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

type Viewer={ownerUuid:string;worldKey:string;revision:number;connection:number;at?:readonly number[]};
const scope=(v:Viewer)=>JSON.stringify([v.ownerUuid.toLowerCase(),v.worldKey,v.connection,v.revision]);
const shops='/mycli world shops';

/** A numeric suffix selects a PRICE PAGE. Never strip it or turn the
 * request into a transaction. Leave multi-word queries and flags alone. */
export function quotePageHint(command:string){
  const m=/^\/mycli trade (buy|sell) (\S+) ([1-9]\d{0,5})$/u.exec(command);
  if(!m||m[0]!==command||!item.test(m[2]))return;
  return '末尾 '+m[3]+' 是报价页码，未买卖。页码越界时查首屏 mc_query '+
    JSON.stringify({query:'trade.offers',arguments:[m[1],m[2]]})+'。要成交须到场核价并右键交易。';
}

function pageDenied(text:string){
  if(!text.startsWith('MC_TRADE {')||text.length>512||/[\n\r]/u.test(text))return false;
  try{
    const data=JSON.parse(text.slice('MC_TRADE '.length));
    return data.schema===1 && data.type==='result' && data.status==='denied' && data.reason==='page_out_of_range' &&
      typeof data.nextStep==='string' && Object.keys(data).length===5;
  }catch{return false}
}
const localKey=(view:Viewer|undefined)=>view?.ownerUuid&&view.worldKey&&view.at?.length===3&&view.at.every(Number.isFinite)
  ? JSON.stringify([scope(view),...view.at.map(Math.floor)]) : undefined;
const feedbackMs=1800;

// Individual location messages have no end marker. Never manufacture a
// complete result. Suppress only the brief echo of a real outbound listing.
export class ShopLocations {
  private sent?:{scope:string;at:number};
  // An out-of-range response has no request ID. A brief suppression is
  // safe only for an isolated, actually sent read at the same position.
  private page?:{key:string;cmd:string;at:number;denied:boolean};
  private priorTradeAt?:number;
  clear(){this.sent=undefined;this.page=undefined;this.priorTradeAt=undefined}
  tradeFeedback(text:string,view?:Viewer,now=Date.now()){
    if(!this.page||!text.startsWith('MC_TRADE '))return;
    const p=this.page;
    if(!p.denied && localKey(view)===p.key && now>=p.at && now-p.at<feedbackMs && pageDenied(text))p.denied=true;
    else this.page=undefined;
  }
  submitted(command:string,view?:Viewer,now=Date.now()){
    if(command===shops)this.sent=view?{scope:scope(view),at:now}:undefined;
    if(!/^\/mycli\s+trade(?:\s|$)/iu.test(command))return;
    const isolated=this.priorTradeAt===undefined||now-this.priorTradeAt>=feedbackMs;
    this.priorTradeAt=now;
    const key=localKey(view);
    this.page=isolated && key && quotePageHint(command)?{key,cmd:command,at:now,denied:false}:undefined;
  }
  replay(command:string,view?:Viewer,now=Date.now()){
    const p=this.page;
    if(p && (now<p.at || now-p.at>=30_000 || localKey(view)!==p.key))this.page=undefined;
    else if(p?.denied && p.cmd===command)return {
      text:'同处刚查过该页，收到页码越界提示，未重发。'+quotePageHint(command),
      failed:true as const,data:{status:'not_dispatched',code:'recent_quote_page_denial',sent:false,terminal:true,retryable:false},
      feedback:{outcomeKind:'fail_precondition' as const,code:'recent_quote_page_denial',redundantPoll:true as const,terminalNoRetry:true as const}};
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
