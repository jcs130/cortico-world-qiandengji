import { zhName } from 'agent-mc-world/extension';
import type { ToolOutcome } from 'agent-mc-world/contracts';

type Viewer = { ownerUuid: string; connection: number; worldKey: string; revision: number };
type Offer = { name: string; units: string; price: string; listed: number; paid?: number };
const CATALOG_MS = 120_000, RESPONSE_MS = 5_000, REPEAT_MS = 45_000;
const listing = /^(.{1,88}) ×([1-9]\d{0,5}) \/ ([1-9]\d{0,8})金币；购买 \/mycli trade shop buy ([a-z0-9_]{1,64})$/u;
const paid = /^【购买成功】(.{1,88}) ×([1-9]\d{0,5})；已扣 ([1-9]\d{0,8}) 金币，余额 \d{1,16}(?:\.\d+)?。商品已保存至个人箱待入箱队列；取货 \/mycli arena stash page 1。箱满则继续保留，不要重复购买。$/u;


type Rejection = 'invalid_offer_or_quantity' | 'insufficient_balance';
function sameViewer(a?:Viewer,b?:Viewer) {
  return !!a && !!b && a.ownerUuid===b.ownerUuid && a.worldKey===b.worldKey && a.connection===b.connection && a.revision===b.revision;
}
type Dispatch = {serial:number; key?:string; at:number; settled?:true; rejection?:Rejection; notify?:()=>void};
const shop = /^\/mycli +trade +shop +buy\b/i;
export function isShopOrder(command:string) { return shop.test(command.trim()); }
function orderKey(command:string):string|undefined {
  const m=/^\/mycli +trade +shop +buy +([a-z0-9_]{1,64})(?: +([1-9]\d{0,5}))?$/i.exec(command.trim());
  if (!m) return;
  const id=m[1].toLowerCase(), quantity=m[2]??'1';
  return id+' '+quantity;
}
const rejectedOffer='[invalid_offer_or_quantity] 商品ID或份数不正确；未购买。';
const rejectedHelp='先 /mycli trade shop list 复制ID；/mycli trade shop buy <ID> [份数]。非堆叠装备一次1件，物资每次最多一组。';
export function shopRejection(text:string):Rejection|undefined {
  if (text===rejectedOffer || text===rejectedOffer+rejectedHelp) return 'invalid_offer_or_quantity';
  if (/^\[insufficient_balance\] 金币不足（余额 \d{1,16}(?:\.\d{1,8})?），未购买。(?:完成冒险任务或回收多余装备赚金币：\/mycli trade recycle list)?$/u.test(text))
    return 'insufficient_balance';
}
function advice(code:Rejection) {
  return code==='invalid_offer_or_quantity'
    ? '商品编号或份数不符。只查 mc_query {"query":"trade.shop.list","arguments":[]} 的 offerId，物品名不等于编号。没有对应商品就换获取途径。'
    : '金币不足。可查 trade.wallet 核实，先补给或另找来源。';
}

/** One connected viewer. A shop receipt has no offer ID or nonce. Only match
 * an unambiguous recent listing, a local buy attempt and the full paid notice.
 * Never infer an empty stash or a completed transfer from a purchase. */
export class PendingPurchases {
  private viewer?: Viewer;
  private readonly offers = new Map<string, Offer>();
  private attempt?: { id: string; at: number };

  private serial=0;
  private dispatched?:Dispatch;
  private readonly refusals=new Map<string, {code:Rejection; at:number; until:number}>();

  /** Only called after the packet was handed to the active transport.
   * A schema check or (repeated) preflight is not a purchase attempt. */
  submitted(command:string, view:Viewer|undefined, now=Date.now()) {
    if (!isShopOrder(command) || !this.scoped(view,now)) return;
    const last=this.dispatched;
    const overlap=last&&!last.settled&&now-last.at<=RESPONSE_MS;
    last?.notify?.();
    this.dispatched={serial:++this.serial,at:now,key:overlap ? undefined : orderKey(command)};
  }

  private settle(code:Rejection|undefined, now:number) {
    const d=this.dispatched;
    if (!d?.key || d.settled || now<d.at || now-d.at>RESPONSE_MS) return;
    if (code) {
      this.attempt=undefined;
      if (this.refusals.size>=16) this.refusals.delete(this.refusals.keys().next().value!);
      this.refusals.set(d.key,{at:now,code,until:now+(code==='invalid_offer_or_quantity'?300_000:REPEAT_MS)});
      d.rejection=code;
    }
    d.settled=true;
    d.notify?.();
  }

  /** Only identical item *and* units. Reading this window never renews it. */
  refusal(command:string,view:Viewer|undefined,now=Date.now()) {
    const value=orderKey(command);
    if (!value || !this.scoped(view,now)) return null;
    const last=this.refusals.get(value);
    return last&&last.at<=now&&now<last.until
      ? {code:last.code,text:'未发送。相同商品和份数上次被拒，不重发。'+advice(last.code)} : null;
  }

  actionGates(view:Viewer|undefined,now:number) {
    if (!sameViewer(this.viewer,view)) return [];
    // The compact display must not imply that the entire shop is on cooldown.
    return [...this.refusals].reverse().flatMap(([key,r])=>{
      const [id,units]=key.split(' ');
      const token='buy.'+id+(units==='1'?'':'.'+units);
      return token.length<=20&&r.at<=now&&now<r.until ? [{tool:'command:'+token,until:r.until}] : [];
    }).slice(0,1);
  }

  /** No nonce is present on these two server errors. Only surface an
   * unambiguous recent reply, never infer a successful purchase from silence.
   * A late error can still guard a later order, not rewrite an earlier log. */
  async run(command:string, view:()=>Viewer|undefined, send:()=>ToolOutcome|string|Promise<ToolOutcome|string>, signal?:AbortSignal) {
    const denied=this.refusal(command,view());
    if (denied) return {failed:true as const,text:denied.text,
      feedback:{outcomeKind:'fail_duplicate' as const,code:'shop_order_refused',terminalNoRetry:true as const},
      data:{sent:false,status:'not_dispatched',code:'shop_order_refused',reason:denied.code,terminal:true,retryable:false}};
    const serial=this.serial;
    const result=await send();
    if (typeof result==='string'||result.failed||result.data?.status!=='client_submitted') return result;
    const ticket=this.dispatched;
    if (!ticket?.key || ticket.serial!==serial+1 || ticket.key!==orderKey(command)) return result;
    const remaining=250-(Date.now()-ticket.at);
    if (!ticket.settled&&!signal?.aborted&&remaining>0&&remaining<=250) await new Promise<void>(resolve=>{
      const finish=()=>{
        clearTimeout(timer);
        signal?.removeEventListener('abort',finish);
        ticket.notify=undefined;
        resolve();
      };
      const timer=setTimeout(finish,remaining);
      ticket.notify=finish;
      signal?.addEventListener('abort',finish,{once:true});
    });
    if (!ticket.rejection||ticket!==this.dispatched||!sameViewer(this.viewer,view())) return result;
    const code=ticket.rejection;
    return {...result,text:'本次已发，收到商城拒单，未购买。'+advice(code),failed:true as const,
      feedback:{outcomeKind:'fail_precondition' as const,code,terminalNoRetry:true as const},
      data:{...result.data,code,sent:true,status:'server_rejected',effect:'rejected',retryable:false,terminal:true,
        requestNonce:false,correlation:'single_recent_shop_submission',goal_completed:false}};
  }

  clear() {
    this.dispatched?.notify?.();
    this.dispatched=undefined;
    this.refusals.clear();
    this.viewer = this.attempt = undefined;
    this.offers.clear();
  }

  private scoped(view: Viewer | undefined, now: number) {
    const last = this.viewer;
    if (!view || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(view.ownerUuid)
      || /^0{8}-(?:0{4}-){3}0{12}$/.test(view.ownerUuid) || !view.worldKey
      || !Number.isSafeInteger(view.connection) || !Number.isSafeInteger(view.revision) || !Number.isFinite(now)) {
      this.clear();
      return false;
    }
    if (!sameViewer(view,last)) {
      this.clear();
      this.viewer = { ...view };
    }
    for (const [key, r] of this.refusals) {
      if (now<r.at || now>=r.until) this.refusals.delete(key);
    }
    for (const [id, row] of this.offers) {
      if (now < row.listed || now - row.listed >= CATALOG_MS) this.offers.delete(id);
    }
    return true;
  }

  private unique(row: Offer) {
    for (const other of this.offers.values()) {
      if (other !== row && row.name === other.name && row.price === other.price && row.units === other.units) return false;
    }
    return true;
  }

  /** Only pass plain server lines already authenticated by extensionServerFeedback. */
  feedback(text: string, view: Viewer | undefined, now = Date.now()) {
    if (!this.scoped(view, now) || text.length > 320 || /[\r\n]/.test(text)) return;
    const code = shopRejection(text);
    if (code) { this.settle(code,now); return; }
    if (paid.test(text)) this.settle(undefined,now);
    const entry = listing.exec(text);
    if (entry) {
      const [, name, units, price, id] = entry;
      const previous = this.offers.get(id);
      if (!previous && this.offers.size >= 64) { this.clear(); return; }
      if (previous && previous.name === name && previous.units === units && previous.price === price) previous.listed = now;
      else {
        if (this.attempt?.id === id) this.attempt = undefined;
        this.offers.set(id, { name, units, price, listed: now });
      }
      return;
    }
    const take = /^MC_STASH_TAKE slot=[1-9]\d{0,2} id=minecraft:([a-z0-9_]+) moved=[1-9]\d?$/.exec(text);
    if (take) {
      // A withdrawal could be older stock. In doubt allow replenishment.
      const item = take[1];
      for (const [id, row] of this.offers) {
        if (id === item || row.name === zhName(item) || row.name === '物品（minecraft:' + item + '）') delete row.paid;
      }
      return;
    }
    const attempt = this.attempt;
    if (!attempt || !text.startsWith('【购买成功】')) return;
    this.attempt = undefined;
    const row = this.offers.get(attempt.id), ack = paid.exec(text);
    if (row && ack && now >= attempt.at && now - attempt.at <= RESPONSE_MS && this.unique(row)
      && ack[1] === row.name && ack[2] === row.units && ack[3] === row.price) row.paid = now;
  }

  /** Admission can run twice for one write. It does not establish payment.
   * Explicit quantities (including 1) express an independent restock. */
  admit(command: string, view: Viewer | undefined, now = Date.now()): string | null {
    if (!this.scoped(view, now)) return null;
    const text = command.trim();
    if (!isShopOrder(text)) return null;
    const denied=this.refusal(text,view,now);
    if (denied) return denied.text;
    const id = /^\/mycli +trade +shop +buy +([a-z0-9_]{1,64})$/i.exec(text)?.[1]?.toLowerCase();
    this.attempt = undefined;
    if (!id) return null;
    const row = this.offers.get(id);
    if (!row || !this.unique(row)) return null;
    if (row.paid !== undefined && now >= row.paid && now - row.paid < REPEAT_MS) {
      return 'LOCAL_COMMAND_PENDING_PURCHASE: 本次未发送。刚才购买' + row.name + ' ×' + row.units
        + ' 已扣 ' + row.price + ' 金币，服务端已记入待入箱队列。查 storage.overview，仍待领且有空位再 /mycli arena stash collect。按分类页查 storage.stash 实际槽号。确需追加请明确填写购买份数。';
    }
    this.attempt = { id, at: now };
    return null;
  }
}
