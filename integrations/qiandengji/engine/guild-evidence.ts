/** Short-lived guild board evidence. No player dialogue or persisted cross-session state. */
export class GuildEvidence {
  private rows = new Map<string,{ status: string; seen: number }>();
  clear() { this.rows.clear(); }
  observe(text: string, now = Date.now()) {
    if (text.length > 2048) return;
    const m = /^([a-z][a-z0-9_]{2,63})\s+[^\n·]{1,80}·[^\n]*?\[(completed_once|exam_contract_incompatible|available|active|locked|unavailable)\](?:\s|$)/u.exec(text.trim());
    if (!m) return;
    this.rows.delete(m[1]);
    if (this.rows.size >= 128) this.rows.delete(this.rows.keys().next().value!);
    this.rows.set(m[1], {status:m[2], seen:now});
  }
  conflict(args: Record<string,unknown>, now = Date.now()): string | null {
    for (const field of [args.content,args.summary]) {
      if (typeof field !== 'string') continue;
      for (const clause of field.split(/[。；;！？\n]/u)) {
        const hits = [...new Set(clause.match(/[a-z][a-z0-9_]{2,63}/gu)?.filter(k=>this.rows.has(k)))];
        if (hits.length !== 1 || !/(?:\bcompleted_once\b|已(?:经)?完成)/u.test(clause)
            || /并非|不是|不代表|未确认|没有|不等于|误(?:记|报|判)|曾经|此前|历史|上次|待核|[?？]/u.test(clause)) continue;
        const id = hits[0], entry = this.rows.get(id)!;
        if (entry.status !== 'exam_contract_incompatible' || now < entry.seen || now-entry.seen > 120000) continue;
        return id + ' 最近的看板状态为 exam_contract_incompatible，不能据此记为已完成。按完整委托 ID 核对公会看板；可记录接取受阻。';
      }
    }
    return null;
  }
}
