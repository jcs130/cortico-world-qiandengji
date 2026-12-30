import type {ToolOutcome} from 'agent-mc-world/contracts';

type Viewer={ownerUuid:string;worldKey:string;revision:number;connection:number};
type Quote={id:string;item:string;price:number;expires:number};
type Ticket={at:number;count:number;quote?:Quote};
type Order={slot:string;count:number};
type Hold=ToolOutcome & {feedback:{outcomeKind:'fail_duplicate'|'ok_reused';code:string;terminalNoRetry:true}};
const uuid=/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/iu;
const ask=/^\/mycli +(?:trade|arena|试炼) +recycle +quote +(bag|chest) +(0|[1-9]\d{0,2}) +([1-9]\d{0,5})(?: +--json)?$/iu;
const sell=/^\/mycli +(?:trade|arena|试炼) +recycle +sell +([\da-f-]{36})(?: +--json)?$/iu;
const pendingMs=5000, reuseMs=12000;
function order(command:string):Order|undefined{
  const m=ask.exec(command.trim());
  if(!m)return;
  const source=m[1]!.toLowerCase(), slot=Number(m[2]);
  if(source==='bag'?slot>35:slot<1||slot>540)return;
  return {slot:source+' '+slot,count:Number(m[3])};
}
function sale(command:string){
  const id=sell.exec(command.trim())?.[1];
  return id&&uuid.test(id)?id.toLowerCase():undefined;
}

/** A new quote invalidates the previous ID for that slot. Track only the
 * current body, from actual sends. Never issue, substitute or confirm a sale. */
export class RecycleQuotes {
  private scope?:string;
  private readonly tickets=new Map<string,Ticket>();
  private readonly used=new Map<string,number>();
  clear(){this.scope=undefined;this.tickets.clear();this.used.clear();}
  private bind(view:Viewer|undefined,now:number){
    const key=view?.ownerUuid && view.worldKey && Number.isSafeInteger(view.revision) && Number.isSafeInteger(view.connection)
      ? JSON.stringify([view.ownerUuid,view.connection,view.worldKey,view.revision]) : undefined;
    if(this.scope!==key){this.clear();this.scope=key;}
    for(const [id,t] of this.used)if(t>now||now-t>=300_000)this.used.delete(id);
    return !!key;
  }
  private retire(id:string,now:number){
    if(!this.used.has(id)&&this.used.size>=64)this.used.delete(this.used.keys().next().value!);
    this.used.set(id,now);
  }

  submitted(command:string,view:Viewer|undefined,now=Date.now()){
    const req=order(command),id=sale(command);
    if((!req&&!id)||!this.bind(view,now))return;
    if(id){
      this.retire(id,now);
      for(const [slot,t] of this.tickets)if(t.quote?.id===id)this.tickets.delete(slot);
    }else if(req){
      const old=this.tickets.get(req.slot)?.quote;
      if(old)this.retire(old.id,now);
      if(!this.tickets.has(req.slot)&&this.tickets.size>=32)this.tickets.delete(this.tickets.keys().next().value!);
      this.tickets.set(req.slot,{at:now,count:req.count});
    }
  }

  /** Only the trusted server-feedback hook supplies a raw packet. Ordinary
   * text quotes lack a slot. Do not infer a binding from prose or the GUI. */
  feedback(text:string,view:Viewer|undefined,now=Date.now()){
    const tag='MC_ARENA_ECONOMY ';
    if(!text.startsWith(tag)||text.length>64_000||!this.bind(view,now))return;
    let r;
    try{r=JSON.parse(text.slice(tag.length));}catch{return;}
    if(!r||r.schemaVersion!==1||r.action!=='quote'||r.success!==true||r.queryOnly!==false||r.pending!==false||
       r.reason!=='ok'||r.currency!=='金币'||r.error||r.errors||r.denied||r.warning||
       typeof r.quoteId!=='string'||!uuid.test(r.quoteId)||typeof r.requestId!=='string'||!uuid.test(r.requestId)||
       (r.source!=='bag'&&r.source!=='chest')||!Number.isSafeInteger(r.slot)||!Number.isSafeInteger(r.price)||r.price<0||
       !Number.isSafeInteger(r.validForSeconds)||r.validForSeconds<1||!Number.isSafeInteger(r.expiresAt)||r.expiresAt<=now||
       typeof r.item?.id!=='string'||!/^minecraft:[a-z0-9_]{1,80}$/u.test(r.item.id)||
       r.item.quantity!==r.quantity||r.confirmCommand!=='/mycli trade recycle sell '+r.quoteId||
       r.refreshCommand!=='/mycli trade recycle quote '+r.source+' '+r.slot+' '+r.quantity)return;
    const ticket=this.tickets.get(r.source+' '+r.slot), id=r.quoteId.toLowerCase();
    // Never bind a previous request's late answer. When clocks cannot be
    // reconciled the bounded in-flight hold still applies, without an ID.
    const issued=r.expiresAt-1000*r.validForSeconds;
    if(!ticket||issued<ticket.at-1500||issued>now+1500||ticket.quote||ticket.count!==r.quantity||now<ticket.at||now-ticket.at>=pendingMs||this.used.has(id))return;
    ticket.quote={id,item:r.item.id,price:r.price,expires:Math.min(r.expiresAt,now+r.validForSeconds*1000)};
  }

  hold(command:string,view:Viewer|undefined,now=Date.now()):Hold|undefined {
    const req=order(command),id=sale(command);
    if((!req&&!id)||!this.bind(view,now))return;
    if(id&&this.used.has(id))return {
      text:'这份报价已经提交出售或被同槽新报价替换。本次未发送，勿重卖。核对原回执和库存，不能据此认定成交。',
      failed:true,feedback:{outcomeKind:'fail_duplicate',code:'quote_already_submitted',terminalNoRetry:true},
      data:{status:'not_dispatched',sent:false,terminal:true,retryable:false,code:'quote_already_submitted'},
    };
    if(!req)return;
    const t=this.tickets.get(req.slot);
    if(!t||t.at>now||t.count!==req.count)return;
    const q=t.quote;
    if(now-t.at>=(q?reuseMs:pendingMs)||(q&&now>=q.expires))return;
    return {
      text:q?'原报价·未成交，未重询。'+req.slot+' '+q.item+' ×'+t.count+' 共'+q.price+'金币。仅在核对物品不变、确实要卖时确认一次 /mycli trade recycle sell '+q.id
        :'同槽同数量刚已询价，本次未重发。等原回复，勿重询或用旧编号出售。可先做别的事。',
      feedback:{outcomeKind:'ok_reused',code:q?'quote_reused':'quote_pending',terminalNoRetry:true},
      data:{status:'reused',sent:false,terminal:true,retryable:false,effect:'unverified',
        ...(q?{quoteId:q.id,expiresAt:q.expires}:{}),code:q?'quote_reused':'quote_pending'},
    };
  }
}
