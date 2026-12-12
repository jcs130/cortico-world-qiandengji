export interface OccupiedSiteEntry {
  siteId: string;
  label: string;
  task?: string;
  observedAt: number;
  lastCheckedAt: number;
}

const REVISIT_INTERVAL_MS = 10 * 60_000;
const EXPIRE_MS = 90 * 60_000;
const MAX_TRACKED = 6;
const KNOWN_SITES_TTL_MS = 30 * 60_000;

/**
 * Tracks Qiandengji dungeon/quest sites that were explicitly blocked by `site_busy` / `occupied`
 * so the agent remembers to re-check whether the instance has cleared instead of abandoning the
 * main quest line permanently after stepping away.
 */
export class OccupiedSiteTracker {
  private readonly sites = new Map<string, OccupiedSiteEntry>();
  /** Site names observed from dungeon list/info so `MC_MARKET_CHECK` summaries can map back to IDs. */
  private readonly nameToId = new Map<string, { id: string; label: string; at: number }>();
  private lastFocusedSite: { id: string; label: string; at: number } | null = null;

  reset(): void {
    this.sites.clear();
    this.nameToId.clear();
    this.lastFocusedSite = null;
  }

  noteStatusChecked(siteId: string, now = Date.now()): void {
    const id = siteId.trim().toLowerCase();
    const existing = this.sites.get(id);
    if (existing) existing.lastCheckedAt = now;
    if (id) {
      const label = existing?.label ?? this.findLabelById(id) ?? id;
      this.lastFocusedSite = { id, label, at: now };
    }
  }

  observe(text: string, now = Date.now()): void {
    if (!text || text.length > 8192) return;
    const trimmed = text.trim();

    // 1. Track travel destination to a dungeon entrance: `MC_TRAVEL id=dungeon:illager_camp ...`
    const travel = /\bMC_TRAVEL\b[^\r\n]*\bid=dungeon:([a-z0-9_-]{2,48})\b/i.exec(trimmed);
    if (travel) {
      const id = travel[1]!.toLowerCase();
      this.lastFocusedSite = { id, label: this.findLabelById(id) ?? id, at: now };
    }

    // 2. Track catalog rows from `/mycli dungeon list`:
    //    `[地下城] 黑旗林营·火堆下的密令 (illager_camp) · 其他队伍进行中 ...`
    //    `[地下城] 黑旗林营·火堆下的密令 (illager_camp) · 空闲可开 ...`
    const listRow = /^\[地下城\]\s+([^\r\n(]{2,64}?)\s+\(([a-z0-9_-]{2,48})\)\s*·\s*(空闲可开|其他队伍进行中)/u.exec(trimmed);
    if (listRow) {
      const label = listRow[1]!.trim();
      const id = listRow[2]!.toLowerCase();
      const state = listRow[3]!;
      this.rememberSiteName(id, label, now);
      if (state === '空闲可开') {
        this.sites.delete(id);
      } else if (this.sites.has(id)) {
        const cur = this.sites.get(id)!;
        cur.label = label;
        cur.lastCheckedAt = now;
      }
      return;
    }

    // 3. Track detail header from `/mycli dungeon info <id>`:
    //    `[地下城] 黑旗林营·火堆下的密令 · 其他队伍进行中`
    const infoHeader = /^\[地下城\]\s+([^\r\n·]{2,64}?)\s*·\s*(空闲可开|其他队伍进行中)/u.exec(trimmed);
    if (infoHeader) {
      const label = infoHeader[1]!.trim();
      const state = infoHeader[2]!;
      const resolved = this.resolveSiteId(label, now);
      if (resolved) {
        this.rememberSiteName(resolved, label, now);
        this.lastFocusedSite = { id: resolved, label, at: now };
        if (state === '空闲可开') {
          this.sites.delete(resolved);
        } else if (this.sites.has(resolved)) {
          this.sites.get(resolved)!.lastCheckedAt = now;
        }
      }
      return;
    }

    // 4. Explicit busy rejection when trying to start: `[地下城] 该地点已有挑战队伍。（site_busy）。`
    if (/site_busy|该地点已有挑战队伍/u.test(trimmed)) {
      const focused = this.lastFocusedSite && now - this.lastFocusedSite.at <= KNOWN_SITES_TTL_MS
        ? this.lastFocusedSite
        : null;
      if (focused) this.recordOccupied(focused.id, focused.label, undefined, now);
      return;
    }

    // 5. Structured quest check JSON: `{"type":"MC_MARKET_CHECK",...,"phase":"occupied",...}`
    if (trimmed.includes('"MC_MARKET_CHECK"') || trimmed.startsWith('{')) {
      const jsonStart = trimmed.indexOf('{');
      if (jsonStart >= 0) {
        try {
          const parsed = JSON.parse(trimmed.slice(jsonStart)) as Record<string, unknown>;
          if (parsed?.type === 'MC_MARKET_CHECK') {
            const phase = typeof parsed.phase === 'string' ? parsed.phase : '';
            const task = typeof parsed.task === 'string' && parsed.task.length <= 80 ? parsed.task : undefined;
            const summary = typeof parsed.summary === 'string' ? parsed.summary : '';
            if (phase === 'occupied') {
              const label = summary.split(/[：:]/)[0]?.trim() || this.lastFocusedSite?.label || '占用副本';
              const siteId = this.resolveSiteId(label, now) ?? this.lastFocusedSite?.id;
              if (siteId) this.recordOccupied(siteId, label, task, now);
            } else if (task) {
              for (const [id, entry] of this.sites) {
                if (entry.task === task) this.sites.delete(id);
              }
            }
          }
        } catch { /* ignore non-JSON lines */ }
      }
      return;
    }

    // 6. Clear if dungeon run started or completed cleanly for the currently focused site.
    if (/\[地下城\].*(?:全部房间已清理并完成结算|已开启挑战|挑战开始)/u.test(trimmed) && this.lastFocusedSite) {
      this.sites.delete(this.lastFocusedSite.id);
    }
  }

  due(now = Date.now()): OccupiedSiteEntry[] {
    const out: OccupiedSiteEntry[] = [];
    for (const [id, entry] of this.sites) {
      if (now - entry.observedAt > EXPIRE_MS) {
        this.sites.delete(id);
        continue;
      }
      if (now - entry.observedAt >= REVISIT_INTERVAL_MS && now - entry.lastCheckedAt >= REVISIT_INTERVAL_MS) {
        out.push({ ...entry });
      }
    }
    return out;
  }

  private rememberSiteName(id: string, label: string, now: number): void {
    const full = label.trim();
    if (!full) return;
    this.nameToId.set(full, { id, label: full, at: now });
    const short = full.split('·')[0]?.trim();
    if (short && short.length >= 2) this.nameToId.set(short, { id, label: full, at: now });
  }

  private findLabelById(id: string): string | null {
    for (const row of this.nameToId.values()) {
      if (row.id === id) return row.label;
    }
    return null;
  }

  private resolveSiteId(label: string, now: number): string | null {
    const clean = label.trim();
    const direct = this.nameToId.get(clean) ?? this.nameToId.get(clean.split('·')[0]?.trim() ?? '');
    if (direct && now - direct.at <= KNOWN_SITES_TTL_MS) return direct.id;
    for (const [name, row] of this.nameToId) {
      if (now - row.at <= KNOWN_SITES_TTL_MS && (clean.includes(name) || name.includes(clean))) return row.id;
    }
    if (this.lastFocusedSite && now - this.lastFocusedSite.at <= KNOWN_SITES_TTL_MS) return this.lastFocusedSite.id;
    return null;
  }

  private recordOccupied(siteId: string, label: string, task: string | undefined, now: number): void {
    const id = siteId.toLowerCase();
    const existing = this.sites.get(id);
    if (existing) {
      existing.label = label || existing.label;
      if (task) existing.task = task;
      existing.lastCheckedAt = now;
      return;
    }
    if (this.sites.size >= MAX_TRACKED) {
      const oldest = this.sites.keys().next().value;
      if (oldest !== undefined) this.sites.delete(oldest);
    }
    this.sites.set(id, {
      siteId: id,
      label: label || id,
      ...(task ? { task } : {}),
      observedAt: now,
      lastCheckedAt: now,
    });
  }
}
