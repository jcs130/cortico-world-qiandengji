import { trialRescueFields } from './trial-body-state.ts';

const uuid = (s: unknown) => typeof s === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s)
  && s !== '00000000-0000-0000-0000-000000000000' ? s.toLowerCase() : undefined;
const object = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const playerName = (s: unknown) => typeof s === 'string' && /^[a-z0-9_]{1,16}$/i.test(s) ? s : undefined;
type Observer = { self: string; username: string; world: string;
  entities?: Record<number, { uuid?: string; id?: number; isValid?: boolean }>;
  players?: Record<string, { uuid?: string; username?: string; entity?: { uuid?: string } | null }> };
type Room = { run: string; floor: number; cleared: boolean };

// The server may send the UUID-only down event and a name-only revival with
// no full roster in between. Never grant a pose to a name or a display alias.
function boundAccount(observer: Observer, id: string) {
  const matches = Object.entries(observer.players ?? {}).filter(([, p]) => uuid(p?.uuid) === id);
  if (matches.length !== 1) return;
  const [name, player] = matches[0];
  if (player.username && player.username !== name || player.entity?.uuid && uuid(player.entity.uuid) !== id) return;
  return playerName(name);
}

// The defeat bit is party-wide. Only a server row binds an individual body.
// Projection IDs are transient and must never substitute for a UUID.
type CompanionBindings = Map<string, number | undefined>;
function companionBodies(rows: unknown, observer: Observer, self: string): CompanionBindings | undefined {
  if (!Array.isArray(rows) || rows.length > 64) return;
  const ids: CompanionBindings = new Map();
  for (const row of rows) {
    if (!object(row)) return;
    const body = uuid(row.uuid);
    if (!body || body === self || ids.has(body)) return;
    const projection = uuid(row.projectedEntityUuid);
    // If the visible projection IS the real body, its numeric binding must
    // still match. Never add the same UUID again as an unbound fallback.
    if (projection !== body) ids.set(body, undefined);
    if (!projection || projection === self || ids.has(projection)) continue;
    const entityId = row.projectedEntityId;
    if (entityId === undefined) {
      ids.set(projection, undefined);
      continue;
    }
    if (typeof entityId !== 'number' || !Number.isSafeInteger(entityId) || entityId <= 0) continue;
    const seen = observer.entities?.[entityId];
    if (!seen || seen.isValid === false || uuid(seen.uuid) !== projection
      || seen.id !== undefined && seen.id !== entityId) continue;
    ids.set(projection, entityId);
  }
  return ids;
}

/** Presentation only. A teammate's rescue state never inhibits the local body.
 * No time-based resurrection, HP inference, or companion/owner substitution. */
export class TrialPeerPoses {
  private peers = new Map<string, string | undefined>();
  private companions: CompanionBindings = new Map();
  private team?: string;
  private floor?: number;
  private readonly retired = new Set<string>();

  constructor(private readonly publish: (downed: readonly string[], entityIds?: ReadonlyMap<string, number>) => void) {}

  private publishCurrent() {
    const ids = [...this.peers.keys(), ...this.companions.keys()];
    const bindings = new Map<string, number>();
    for (const [id, entityId] of this.companions) if (entityId !== undefined) bindings.set(id, entityId);
    if (bindings.size) this.publish(ids, bindings);
    else this.publish(ids);
  }

  private replace(next: Map<string, string | undefined>, companions: CompanionBindings = new Map()) {
    const changed = this.peers.size !== next.size || [...next.keys()].some(id => !this.peers.has(id))
      || this.companions.size !== companions.size
      || [...companions].some(([id, entityId]) => !this.companions.has(id) || this.companions.get(id) !== entityId);
    this.peers = next;
    this.companions = companions;
    if (changed) this.publishCurrent();
  }

  reset() {
    this.retired.clear();
    this.team = undefined;
    this.floor = undefined;
    this.replace(new Map());
  }

  private leaveTeam() {
    if (this.team) {
      this.retired.add(this.team);
      if (this.retired.size > 16) this.retired.delete(this.retired.values().next().value!);
    }
    this.team = undefined;
    this.floor = undefined;
    this.replace(new Map());
  }

  /** The caller uses TrialSearchState's validated, recipient-scoped lifecycle.
   * A new floor clears the pose but does not retire the entire tower run. */
  roomChanged(previous: Room | undefined, current: Room | undefined) {
    if (!current) {
      if (previous && this.team === 'tower:' + previous.run) this.leaveTeam();
      return;
    }
    const team = 'tower:' + current.run;
    if (this.retired.has(team)) return;
    if (this.team && team !== this.team) this.leaveTeam();
    if (current.cleared || this.floor !== undefined && current.floor !== this.floor) this.replace(new Map());
    this.team = team;
    this.floor = current.floor;
  }

  /** Consume only complete snapshots. A partial or malformed list must not
   * spuriously stand up previously confirmed teammates. */
  snapshot(value: unknown, observer: Observer) {
    const self = uuid(observer.self);
    if (!self || !object(value) || value.schema !== 1 || typeof value.active !== 'boolean'
      || !Array.isArray(value.downedTeammates) || value.downedTeammates.length > 64) return;
    const team = value.team;
    if (!value.active) {
      if (!value.downedTeammates.length && (team === '' || team === this.team)) this.leaveTeam();
      return;
    }
    if (typeof team !== 'string' || !/^[a-z0-9_.:-]{1,128}$/i.test(team)
      || this.retired.has(team) || (this.team && this.team !== team)) return;
    const next = new Map<string, string | undefined>();
    for (const row of value.downedTeammates) {
      if (!object(row)) return;
      const id = uuid(row.uuid);
      if (!id || next.has(id)) return;
      // The list can include the observer. Their own controls and pose
      // are exclusively governed by the dedicated body lifecycle.
      if (id === self) continue;
      if (row.dimension !== undefined && row.dimension !== observer.world) return;
      next.set(id, playerName(row.name) ?? this.peers.get(id) ?? boundAccount(observer, id));
    }
    this.team = team;
    // Older receipts can omit the optional field. Only explicit empty lists
    // or the room boundary clear a known companion defeat.
    this.replace(next, companionBodies(value.downedCompanions, observer, self) ?? this.companions);
  }

  /** Only called after server provenance and player-quote checks. */
  feedback(text: string, observer: Observer) {
    const self = uuid(observer.self);
    if (!self) return;
    const intermission = /^(?:【试炼塔·第(\d+)层】\s*)?MC_DUNGEON_INTERMISSION floor=(\d+) nextFloor=(\d+)(?: |$)/u.exec(text);
    if (intermission && this.floor === Number(intermission[2]) && Number(intermission[3]) === this.floor + 1
      && (!intermission[1] || Number(intermission[1]) === this.floor)) {
      this.replace(new Map());
      return;
    }
    if (text.startsWith('MC_TRIAL_RETURN ') && text.length <= 16_384) {
      let result: unknown;
      try { result = JSON.parse(text.slice('MC_TRIAL_RETURN '.length)); } catch { return; }
      if (object(result) && result.schemaVersion === 1 && result.activityType === 'trial_tower'
        && result.recipient === observer.username && result.returnStatus === 'arrived' && result.returnPending === false
        && typeof result.run === 'string' && 'tower:' + result.run === this.team
        && Number.isSafeInteger(result.floor) && Number(result.floor) >= (this.floor ?? 1)) this.leaveTeam();
      return;
    }
    const prefix = 'MC_TRIAL_RESCUE_STATE ';
    if (text.startsWith(prefix) && text.length <= 65_536) {
      let payload: unknown;
      try { payload = JSON.parse(text.slice(prefix.length)); } catch { return; }
      this.snapshot(payload, observer);
      return;
    }
    const fields = trialRescueFields(text);
    if (fields) {
      const id = uuid(fields.player);
      if (!id || id === self || fields.dimension && fields.dimension !== observer.world
        || fields.team && fields.team !== this.team || fields.run && 'tower:' + fields.run !== this.team) return;
      if (fields.status === 'downed' && fields.dimension === observer.world && !this.peers.has(id) && this.peers.size < 64)
        this.replace(new Map(this.peers).set(id, boundAccount(observer, id)), this.companions);
      if (fields.status === 'revived' || fields.status === 'recovered') this.revive(id);
      return;
    }
    // Older servers announce revival by name only. Resolve only an exact,
    // unique match to an existing downed UUID; reject account reassignment.
    const name = /^([a-zA-Z0-9_]{1,16}) 已复活（(?:队友救援完成|清场复活)），可继续并肩战斗。$/u.exec(text)?.[1];
    if (name) {
      const matches = [...this.peers].filter(([id, observed]) => name === (observed ?? boundAccount(observer, id)));
      if (matches.length !== 1 || name === observer.username) return;
      const id = matches[0][0];
      if (observer.players?.[name] && boundAccount(observer, id) !== name) return;
      this.revive(id);
    }
  }

  private revive(id: string) {
    if (this.peers.delete(id)) this.publishCurrent();
  }
}
