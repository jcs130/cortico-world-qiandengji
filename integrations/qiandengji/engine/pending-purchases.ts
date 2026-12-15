import { zhName } from 'agent-mc-world/extension';

type Viewer = { ownerUuid: string; connection: number; worldKey: string; revision: number };
type Offer = { name: string; units: string; price: string; listed: number; paid?: number };
const CATALOG_MS = 120_000, RESPONSE_MS = 5_000, REPEAT_MS = 45_000;
const listing = /^(.{1,88}) ×([1-9]\d{0,5}) \/ ([1-9]\d{0,8})金币；购买 \/mycli trade shop buy ([a-z0-9_]{1,64})$/u;
const paid = /^【购买成功】(.{1,88}) ×([1-9]\d{0,5})；已扣 ([1-9]\d{0,8}) 金币，余额 \d{1,16}(?:\.\d+)?。商品已保存至个人箱待入箱队列；取货 \/mycli arena stash page 1。箱满则继续保留，不要重复购买。$/u;

/** One connected viewer. A shop receipt has no offer ID or nonce. Only match
 * an unambiguous recent listing, a local buy attempt and the full paid notice.
 * Never infer an empty stash or a completed transfer from a purchase. */
export class PendingPurchases {
  private viewer?: Viewer;
  private readonly offers = new Map<string, Offer>();
  private attempt?: { id: string; at: number };

  clear() {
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
    if (!last || view.ownerUuid !== last.ownerUuid || view.worldKey !== last.worldKey
      || view.revision !== last.revision || view.connection !== last.connection) {
      this.clear();
      this.viewer = { ...view };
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
    if (!/^\/mycli +trade +shop +buy\b/i.test(text)) return null;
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
