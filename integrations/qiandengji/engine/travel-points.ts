/** Verified arrival and nearby route landmarks for the optional server profile. */
export const TRIAL_ARENA_TRAVEL = {
  name: '试炼场入口', target: { x: -594, y: 91, z: -313 }, radius: 4,
  landing: [-590, 91, -314], command: '/mycli goto arena',
} as const;

export const VILLAGE_TRAVEL = {
  name: '出生村庄', target: { x: -544, y: 66, z: -440 }, radius: 5,
  landing: [-544, 67, -440], command: '/mycli goto village',
} as const;

type Point = readonly [number, number, number];
const verified = new Map<string, Point>([
  ['arena', TRIAL_ARENA_TRAVEL.landing],
  ['village', VILLAGE_TRAVEL.landing],
  ['guild', [-489, 67, -498]],
]);

/** Per connection. Only trusted server arrival coordinates can override public landmarks.
 * Personal waypoints can move; never store them across connections or treat them as static. */
export class TravelLandings {
  private readonly recent = new Map<string, { dimension: string; point: Point; time: number }>();
  reset() { this.recent.clear(); }

  observe(text: string, now = Date.now()) {
    const m = /^MC_TRAVEL id=([^\s=]{1,80}) mana=\d+ dimension=([a-z0-9_.:/-]+) x=(-?\d{1,8}) y=(-?\d{1,5}) z=(-?\d{1,8})$/u.exec(text);
    if (!m) return;
    const [, id, dimension, x, y, z] = m;
    this.recent.delete(id);
    if (this.recent.size >= 32) this.recent.delete(this.recent.keys().next().value!);
    this.recent.set(id, { dimension: dimension.replace(/^minecraft:/, ''), point: [+x, +y, +z], time: now });
  }

  mismatch(step: { command: string; at: readonly (string | number)[]; within: number; dimension?: string },
           current: string, now = Date.now()): {block: boolean; hint: string} | null {
    const cmd = step.command.trim();
    const id = cmd === '/mycli guild hall' ? 'guild' : /^\/mycli goto ([^\s=]{1,80})$/u.exec(cmd)?.[1];
    if (!id || step.at.length !== 3 || !step.at.every(Number.isFinite)) return null;
    const dimension = (step.dimension || current).replace(/^minecraft:/, '');
    const seen = this.recent.get(id);
    const fresh = seen && now >= seen.time && now - seen.time < 300_000 ? seen : undefined;
    const point = fresh ? (fresh.dimension === dimension ? fresh.point : undefined)
      : dimension === 'overworld' ? verified.get(id) : undefined;
    if (!point || Math.hypot(...point.map((v, i) => v - Number(step.at[i]))) <= step.within + 1) return null;
    const hint = 'server_travel.at 核验的是传送落点。' + cmd + ' 在 ' + dimension + ' 的'
      + (fresh ? '最近回执' : '已核验落点') + '为 [' + point.join(',') + ']。用该点验收到达，再独立 goto 目的地。';
    return verified.has(id) ? {block:true, hint} : {block:false, hint:hint + '个人路标可能已移动，先核对 /mycli waypoint list。'};
  }
}
