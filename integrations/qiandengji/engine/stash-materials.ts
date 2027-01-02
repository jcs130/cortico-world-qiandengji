import { findKey,readFind } from './stash-find.ts';
import type { MinecraftBot as Bot } from 'agent-mc-world/extension';

type Reservation = { item: string; reserved: number; required: number; carried: number };
type Viewer = { ownerUuid: string; worldKey: string; revision: number; connection: number };
type Stock = { item: string; count: number; source: string; checkedAt: number };
const object = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const store = /^\/(?:agentfriend:)?mycli\s+(?:inventory|背包)\s+store(?:\s|$)/i;
const put = /^\/(?:agentfriend:)?mycli\s+(?:arena|试炼)\s+(?:stash|储物)\s+(putslot|put)\s+(\S+)\s+(\+?\d+)$/i;
const stashWrite = /^\/(?:agentfriend:)?mycli\s+(?:(?:arena|试炼)\s+(?:stash|储物)(?!\s+(?:list|summary|inventory|find)\b)|(?:inventory|背包)\s+tidy\s+stash|(?:arena|trade)\s+recycle\s+sell)(?:\s|$)/i;
const read = /(?:^|\s)(?:--dry-run|--help|-h)(?:\s|$)/;
const plainId = (id: string) => id.replace(/^minecraft:/, '');

// InventoryBatch.options: --keep is a selection, not a blanket exception.
// Unlisted types stay untouched. The default store offers e.g. every eligible log.
export function storeAdmission(command: string, reservations: () => readonly Reservation[], bot?: Bot | null,
  review?:()=>readonly {item:string;slot:number;carried:number}[]): string | null {
  const line = command.trim();
  const transfer = put.exec(line);
  if (/^\/(?:agentfriend:)?mycli\s+(?:arena|试炼)\s+(?:stash|储物)\s+putslot(?:\s|$)/iu.test(line) &&
      (!transfer || !/^\+?\d+$/.test(transfer[2]) || Number(transfer[2])>35 ||
       Number(transfer[3])<1 || Number(transfer[3])>64)) {
    return '未发送。putslot 是存入，参数仅为 storage.inventory 的随身槽 0–35 与数量 1–64。若要取出，先查 storage.stash 核对物品，再用 /mycli arena stash take <全局箱槽1–540> <数量1–64>。';
  }
  if (transfer) {
    const active = reservations().filter(row => row.reserved > 0);
    let quantity = Number(transfer[3]);
    if (!active.length || quantity < 1 || quantity > 64) return null;
    let id = plainId(transfer[2].toLowerCase());
    if (transfer[1].toLowerCase() === 'putslot') {
      // Bukkit's 0–8 are the hotbar. Resolve against the active window,
      // including its container offset, at dispatch as well as submission.
      const slot = Number(transfer[2]);
      if (!Number.isInteger(slot) || slot < 0 || slot > 35) return null;
      const win = bot?.currentWindow ?? bot?.inventory;
      const index = slot < 9 ? (win?.hotbarStart ?? 36) + slot : (win?.inventoryStart ?? 9) + slot - 9;
      const stack = win?.slots?.[index];
      if (!stack?.name || !Number.isSafeInteger(stack.count) || stack.count < 1) {
        return `未发送存箱。随身槽 ${slot} 未核实，当前有目标预留材料。请先查 storage.inventory 确认槽号和实物。`;
      }
      id = stack.name;
      quantity = Math.min(quantity, stack.count);
    }
    const risk = active.find(row => plainId(row.item) === id && row.carried - quantity < row.reserved);
    return risk ? `未发送存箱。当前目标需随身保留 ${id}×${risk.reserved}，最多可存 ${risk.carried - risk.reserved} 件。请查 storage.inventory 改存余料。` : null;
  }
  if (!store.test(line) || read.test(line)) return null;
  const keep = new Map<string, number>();
  const tokens = line.split(/\s+/);
  for (let i = 3; i < tokens.length; i++) {
    if (tokens[i] !== '--keep') continue;
    const match = /^minecraft:([a-z0-9_]+)=([0-9]{1,10})$/.exec(tokens[++i] ?? '');
    if (match) keep.set(match[1], Number(match[2]));
  }
  const risk = reservations().filter(({item, reserved}) => reserved > 0
    && (!keep.size || (keep.get(plainId(item)) ?? Infinity) < reserved));
  if (!risk.length) {
    // The default sweeps unlisted items. Only a deliberate selection can
    // override a possible use. Measured reservations above always win.
    if (keep.size) return null;
    const mentions=review?.();
    if (!mentions?.length) return null;
    const named=mentions.slice(0,5).map(r=>'#'+r.slot+' '+r.item+'×'+r.carried).join('、');
    return '未发送整包存箱。未完步骤提到随身 '+named+'，数量是现有库存，用量待核。'
      +'查 storage.store.preview 后仅选余料：/mycli inventory store --keep minecraft:<物品>=<保留量> --dry-run --json，核对后去掉 --dry-run。未列种类不动。';
  }
  const needed = risk.slice(0, 6).map(r => `${plainId(r.item)}×${r.reserved}`).join('、');
  return `未发送批量存箱。当前目标需随身保留 ${needed}，本次可能存走这些材料。`
    + '先查 storage.store.preview。只存指定余料可用 /mycli inventory store --keep minecraft:<物品>=<保留量> --dry-run --json，'
    + '核对后再去掉 --dry-run。也可查 storage.inventory 后用 /mycli arena stash putslot 单存无关堆。';
}

/** Only complete, live ServerQueryLane pages attest global take slots. Batch
 * receipts report a transfer delta with no destination slots, never a balance. */
export class StashMaterials {
  private viewer?: Viewer;
  private readonly pages = new Map<number, { checkedAt: number; stock: Stock[]; ordinary: Map<number,string>; exam?:string }>();
  private readonly deposits = new Map<string, number>();
  // Only locations. Matching a base ID is not proof the item is usable.
  private readonly locations=new Map<string,{checkedAt:number;pages:readonly number[]}>();
  private invalidatedAt = -Infinity;

  clear() {
    this.viewer = undefined;
    this.pages.clear();
    this.deposits.clear();
    this.locations.clear();
    this.invalidatedAt = -Infinity;
  }

  private bind(view: Viewer | undefined) {
    const last = this.viewer;
    if (!view || !last || last.ownerUuid !== view.ownerUuid || last.connection !== view.connection
      || last.worldKey !== view.worldKey || last.revision !== view.revision) {
      this.clear();
      this.viewer = view;
    }
    return !!view;
  }

  private invalidate(now: number) {
    this.pages.clear();this.locations.clear();
    this.invalidatedAt = now;
  }

  dispatch(command: string, now = Date.now()) {
    const text = command.trim();
    if (!read.test(text) && (store.test(text) || stashWrite.test(text))) this.invalidate(now);
  }

  feedback(text: string, view: Viewer | undefined, now = Date.now()) {
    if (!view || !this.bind(view)) return;
    if (/^MC_(?:STASH_(?:TAKE|PUT|SHARE|COLLECT)|STORAGE_MAGIC) /.test(text)
      || /^MC_ARENA_ECONOMY .*"action":"sell"/.test(text)
      || (/^MC_INVENTORY_TIDY .*"action":"stash_tidy"/.test(text) && !text.includes('"dryRun":true'))) {
      this.invalidate(now);
      return;
    }
    if (!text.startsWith('MC_INVENTORY_BATCH ')) return;
    let v: unknown;
    try { v = JSON.parse(text.slice('MC_INVENTORY_BATCH '.length)); } catch { return; }
    if (!object(v) || v.schemaVersion !== 1 || (v.action !== 'store' && v.action !== 'store_selected')
      || typeof v.playerUuid !== 'string' || v.playerUuid.toLowerCase() !== view.ownerUuid.toLowerCase() || v.dryRun === true) return;
    this.invalidate(now);
    if (v.dryRun !== false || v.success !== true || v.outcomeUnknown === true || (v.reason !== 'completed' && v.reason !== 'partial')
      || typeof v.requestId !== 'string' || !v.requestId || !object(v.items)) return;
    const entries = Object.entries(v.items);
    if (entries.length > 36 || !entries.every(([id, n]) => /^minecraft:[a-z0-9_]+$/.test(id) && Number.isSafeInteger(n) && Number(n) > 0)
      || entries.reduce((sum, [,n]) => sum + Number(n), 0) !== v.moved) return;
    for (const [id] of entries) {
      this.deposits.delete(plainId(id));
      this.deposits.set(plainId(id), now);
    }
  }

  terminal(receipt: unknown, view: Viewer | undefined, username?: string, exam?:string) {
    if (!object(receipt) || !view || !username || receipt.username !== username
      || !this.bind(view) || !Array.isArray(receipt.arguments)) return;
    if(receipt.query==='storage.find'){
      const item=findKey(receipt.arguments);
      if(!item||receipt.phase!=='replied'||receipt.outcomeUnknown!==false||typeof receipt.sentAtMs!=='number'
        ||receipt.sentAtMs<=this.invalidatedAt||typeof receipt.endedAt!=='string'||!object(receipt.reply)
        ||receipt.reply.ok!==true||receipt.reply.dataTruncated)return;
      const checkedAt=Date.parse(receipt.endedAt);
      if(!Number.isFinite(checkedAt)||checkedAt<receipt.sentAtMs)return;
      const d=readFind(receipt.reply.data,view.ownerUuid,item,checkedAt);
      if(!d||(this.locations.get(item)?.checkedAt??0)>checkedAt)return;
      // Remove stale page evidence only for the requested item. Never
      // promote a page index to a quantity or a withdrawable slot.
      for(const sample of this.pages.values())if(sample.checkedAt<checkedAt)
        sample.stock=sample.stock.filter(s=>s.item!==item);
      this.locations.delete(item);
      this.locations.set(item,{checkedAt,pages:d.pages});
      if(this.locations.size>32)this.locations.delete(this.locations.keys().next().value!);
      return;
    }
    if(receipt.query!=='storage.stash')return;
    const page = Number(receipt.arguments[0]);
    if (!Number.isInteger(page) || page < 1 || page > 10) return;
    const saved=this.pages.get(page);
    if(saved&&typeof receipt.sentAtMs==='number'&&receipt.sentAtMs<saved.checkedAt)return;
    this.pages.delete(page);
    if (receipt.phase !== 'replied' || receipt.outcomeUnknown !== false || typeof receipt.sentAtMs !== 'number'
      || receipt.sentAtMs <= this.invalidatedAt || typeof receipt.endedAt !== 'string' || !object(receipt.reply)
      || receipt.reply.ok !== true || receipt.reply.dataTruncated) return;
    const checkedAt = Date.parse(receipt.endedAt);
    const d = receipt.reply.data;
    if (!Number.isFinite(checkedAt) || checkedAt < receipt.sentAtMs || !object(d) || d.page !== page
      || d.source !== 'personal_stash' || d.complete !== true || !Array.isArray(d.items) || d.occupiedOnPage !== d.items.length) return;
    const stock: Stock[] = [], ordinary=new Map<number,string>();
    const slots = new Set<number>();
    for (const row of d.items) {
      if (!object(row) || typeof row.id !== 'string' || !/^minecraft:[a-z0-9_]+$/.test(row.id)
        || typeof row.slot !== 'number' || !Number.isInteger(row.slot) || Math.ceil(row.slot / 54) !== page || slots.has(row.slot)
        || typeof row.count !== 'number' || !Number.isSafeInteger(row.count) || row.count < 1) return;
      slots.add(row.slot);
      // Keep named or enchanted items in the original readout, not in the
      // list of ordinary construction materials offered for withdrawal.
      if(row.displayName!=null||row.enchantments!=null||row.tier!=null||
        (this.locations.get(plainId(row.id))?.checkedAt??0)>checkedAt)continue;
      ordinary.set(row.slot,plainId(row.id));
      stock.push({ item: plainId(row.id), count: row.count, checkedAt,
        source: `个人箱第${page}页 · /mycli arena stash take ${row.slot} <数量1–${Math.min(row.count, 64)}>` });
    }
    this.pages.set(page, { checkedAt, stock, ordinary, exam });
    return true;
  }

  keepExam(exam: string | undefined) {
    for (const [page,sample] of this.pages) if (sample.exam && sample.exam !== exam) this.pages.delete(page);
  }

  stock(view: Viewer | undefined, now = Date.now()) {
    if (!this.bind(view)) return [];
    for (const [page, sample] of this.pages) {
      if (now < sample.checkedAt || now - sample.checkedAt >= 60_000) this.pages.delete(page);
    }
    return [...this.pages.values()].flatMap(sample => sample.stock);
  }

  // Keep the public stock contract unchanged. Only a complete page for
  // this owner can associate a rejected withdrawal with a provision.
  matchesSlot(view: Viewer, item: string, slot: number, now: number) {
    if(!this.bind(view))return false;
    const page=this.pages.get(Math.ceil(slot/54));
    return !!page && now>=page.checkedAt && now-page.checkedAt<60_000 && page.ordinary.get(slot)===item;
  }

  // An attempted write or authoritative transfer invalidates any old lead
  // even when its page has already expired. This does not refresh the cache.
  unchangedSince(at: number) { return at>this.invalidatedAt; }

  hasPage(view: Viewer | undefined, page: number, now = Date.now()) {
    this.stock(view, now);
    return this.pages.has(page);
  }

  private index(view:Viewer|undefined,item:string,now:number){
    if(!view||!this.bind(view))return;
    const record=this.locations.get(item);
    if(record&&now>=record.checkedAt&&now-record.checkedAt<60_000)return record;
  }

  // Page checks are deduped by actual terminal evidence. Unconfirmed
  // delivery of a passive lookup is never grounds for an automatic retry.
  hasCandidate(view:Viewer,item:string,now:number){
    return this.stock(view,now).some(s=>s.item===item&&s.count>0);
  }
  lookup(view:Viewer,item:string,now:number){
    const index=this.index(view,item,now);
    if(this.hasCandidate(view,item,now))return;
    if(index){
      const page=index.pages.find(p=>(this.pages.get(p)?.checkedAt??0)<index.checkedAt);
      if(page)return {query:'storage.stash',arguments:[String(page)]};
      return;
    }
    return {query:'storage.find',arguments:[item]};
  }

  retrieval(view:Viewer|undefined,item:string,now=Date.now(),shortage=1){
    if(!view)return;
    const line=this.stock(view,now).find(s=>s.item===item);
    if(line)return line.source.replace(/<数量1–\d+>/u,String(Math.min(line.count,64,Number.isSafeInteger(shortage)&&shortage>0?shortage:1)))+'，候选，核槽及物品组件，取后看随身增量。';
    const index=this.index(view,item,now);
    if(!index?.pages.length&&index)return '上次个人箱未找到 '+item+'，可查配方。';
    if(index){
      const read=this.lookup(view,item,now);
      return read?'查 storage.stash '+JSON.stringify(read.arguments)+' 核同 ID 物品和全局槽。'
        :'同 ID 页已核，未见可直接用的普通材料，勿盲取改名道具。';
    }
    const deposited=this.deposits.get(item);
    const lead=deposited!==undefined&&now>=deposited&&now-deposited<600_000?'曾入个人箱，':'';
    return lead+'查 storage.find ["'+item+'"] 定位，再查对应 storage.stash 页；老服用 storage.overview。';
  }

  hint(view: Viewer | undefined, goals: readonly Reservation[], now = Date.now()) {
    if (!view || !goals.length) return '';
    const stock = this.stock(view, now);
    const short = goals.filter(g => g.carried < g.required);
    if (!short.length) return '';
    const located=short.find(row=>{
      const item=plainId(row.item);
      return this.index(view,item,now)&&!stock.some(s=>s.item===item);
    });
    if(located)return this.retrieval(view,plainId(located.item),now)??'';
    if (this.pages.size) {
      const available = short.flatMap(g => {
        const hits = stock.filter(s => s.item === plainId(g.item));
        return hits.length ? [plainId(g.item)+'×'+hits.reduce((n,s) => n+s.count,0)+' '+hits[0].source] : [];
      });
      if (available.length) return '个人箱已查页 '+available.slice(0,2).join('、')+'，按缺口取，核对随身增量。';
      const wood = short.find(g => /_(?:log|planks)$/.test(g.item) && !stock.some(s => s.item === g.item));
      if (!wood) return '';
      const suffix = wood.item.endsWith('_log') ? '_log' : '_planks';
      const other = stock.find(s => s.item.endsWith(suffix) && s.item !== wood.item);
      return other ? `个人箱另有 ${other.item}×${other.count}，仅在允许换料时考虑，未抵扣。其他页可查 storage.stash。` : '';
    }
    for (const [item, at] of this.deposits) if (now < at || now - at >= 600_000) this.deposits.delete(item);
    const prior = short.find(row => this.deposits.has(plainId(row.item)));
    return (prior ? `曾存${prior.item}，` : '') + '个人箱未核实，采集前查 storage.overview → storage.stash，按槽 /mycli arena stash take <槽> <数量>。';
  }
}
