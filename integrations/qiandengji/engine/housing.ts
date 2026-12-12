import type { SkillCall } from 'agent-mc-world/extension';

type Point = readonly [number, number, number];
type Design = { size: readonly number[]; anchor?: readonly number[] | null };
type Viewer = { ownerUuid: string; worldKey: string; revision: number; connection: number };
type Plot = { plotId: string; min: Point; max: Point; validUntil: number | null };
type Row = Record<string, unknown>;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const point = (p: unknown): p is Point => Array.isArray(p) && p.length === 3 && p.every(Number.isSafeInteger);
const same = (a: Viewer, b: Viewer) => a.ownerUuid === b.ownerUuid && a.worldKey === b.worldKey
  && a.revision === b.revision && a.connection === b.connection;
const contains = (plot: Plot, p: Point) => p.every((v,i) => v >= plot.min[i] && v <= plot.max[i]);
const refresh = '用 mc_query {"query":"housing.status"} 查本人住宅分配。未分配就先做别的事，勿在公会、道路或旧工地续建。';
const maxAge = 10 * 60_000;

/** The caller must already have excluded player chat and player-supplied quotes. */
export function housingReply(text: string, ownerUuid?: string): Row | null {
  if (!ownerUuid || !uuid.test(ownerUuid) || text.length > 8192 || !/^MC_HOUSING \{[^\r\n]*\}$/u.test(text)) return null;
  let d: Row;
  try { d = JSON.parse(text.slice('MC_HOUSING '.length)); } catch { return null; }
  if (d.schemaVersion !== 1 || typeof d.ownerUuid !== 'string' || d.ownerUuid.toLowerCase() !== ownerUuid.toLowerCase()
      || typeof d.status !== 'string' || !/^[a-z_]{1,48}$/.test(d.status)) return null;
  if (d.status !== 'assigned') return d;
  const { min, max } = d;
  if (d.purpose !== 'residence' || typeof d.worldKey !== 'string' || !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(d.worldKey)
      || typeof d.plotId !== 'string' || !/^[a-zA-Z0-9_.:-]{1,96}$/.test(d.plotId)
      || !point(min) || !point(max) || min.some((v,i) => v > max[i])
      || !(d.validUntil === null || Number.isSafeInteger(d.validUntil))) return null;
  return d;
}

const faceDelta: Record<string,Point> = {
  up:[0,1,0], down:[0,-1,0], north:[0,0,-1], south:[0,0,1], east:[1,0,0], west:[-1,0,0],
};
type Build = Extract<SkillCall,{skill:'build'|'level'}>;
const construction = (s: SkillCall): s is Build => (s.skill === 'build' || s.skill === 'level') && !s.dryRun;

// Relative anchors resolve at execution time. Arcs may extend beyond the
// bounding box of their controls. Neither is an admissible footprint proof.
function inside(step: Build, plot: Plot, design: (key:string) => Design | undefined) {
  if ('blueprint' in step && step.blueprint) {
    const bp = design(step.blueprint);
    const anchor = step.skill === 'build' ? step.at ?? bp?.anchor : bp?.anchor;
    if (!bp || !point(anchor) || !point(bp.size) || bp.size.some(n => n < 1)) return false;
    const [x,y,z] = anchor;
    const [w,h,d] = bp.size;
    // Includes the engine's foundation fill and automatic perimeter grading.
    const margin = step.skill === 'level' ? step.margin ?? 2 : 2;
    const depth = step.skill === 'level' ? step.fillDepth ?? 3 : 3;
    const top = step.skill === 'level' ? y - 1 + (step.clearHeight ?? 3) : y + Math.max(h-1,1);
    return contains(plot,[x-margin,y-depth,z-margin]) && contains(plot,[x+w-1+margin,top,z+d-1+margin]);
  }
  if ('on' in step) return step.on.length > 0 && step.on.every(({at,face}) => {
    const delta = faceDelta[face];
    return point(at) && delta && contains(plot,[at[0]+delta[0],at[1]+delta[1],at[2]+delta[2]]);
  });
  if (!('anchors' in step) || !step.anchors?.length || (step.skill === 'build' && step.shape === 'arc')) return false;
  return step.anchors.every(a => {
    if (!point(a)) return false;
    if (step.skill === 'build') return contains(plot,a);
    return contains(plot,[a[0],a[1]-(step.fillDepth??3)+1,a[2]]) && contains(plot,[a[0],a[1]+(step.clearHeight??3),a[2]]);
  });
}

/** A live, owner-bound permission, never a durable right inferred from old blueprints. */
export class Housing {
  private last?: { viewer: Viewer; plot: Plot; at: number };
  clear() { this.last=undefined; }

  observe(text:string, viewer:Viewer|undefined, now=Date.now()) {
    if (!text.startsWith('MC_HOUSING ')) return;
    this.clear();
    const d=housingReply(text,viewer?.ownerUuid);
    if (!viewer || !d || d.status!=='assigned' || d.worldKey!==viewer.worldKey) return;
    this.last={viewer:{...viewer},plot:d as Plot,at:now};
  }

  private current(viewer:Viewer|undefined, now:number){
    const grant=this.last;
    if (!viewer || !grant || !same(grant.viewer,viewer) || now<grant.at || now-grant.at>=maxAge
        || (grant.plot.validUntil!==null && grant.plot.validUntil<=now)) return;
    return grant.plot;
  }

  brief(viewer:Viewer|undefined,now=Date.now()){
    const plot=this.current(viewer,now);
    if (!plot) return;
    // Legal vertical bounds do not measure terrain. Give a horizontal approach,
    // never derive a foundation height from the corners of a protection volume.
    const centre = [0,2].map(i => Math.floor((plot.min[i]+plot.max[i])/2));
    return '[本人住宅] '+plot.plotId+' '+viewer!.worldKey+'。返程用二维 goto at:['+centre+']，到场实测脚下地表再定地基。'
      +'地权边界 ['+plot.min+'] 至 ['+plot.max+']，下界不是地面，勿朝下界挖。四周留 2 格，下留 3 格。房号和范围写入目标，验收另查。';
  }

  admit(steps:readonly SkillCall[], viewer:Viewer|undefined, design:(key:string)=>Design|undefined,
    now=Date.now(), projectChest?:unknown):string|null {
    const writes=steps.filter(construction);
    if (!writes.length) return null;
    const first=writes[0];
    if (writes.length===1 && first.skill==='build' && 'material' in first
        && (/^(?:minecraft:)?(?:torch|soul_torch|ladder|crafting_table|scaffolding)$/.test(first.material)
          || first.temporary && /^(?:minecraft:)?(?:dirt|coarse_dirt|netherrack)$/.test(first.material))
        && ('on' in first ? first.on.length===1 : !first.shape && first.anchors.length===1)) return null;
    const plot=this.current(viewer,now);
    if (!plot) {
      return '千灯纪施工未受理。缺少本世界有效地块授权，单格放置预检不能授权整栋房屋。'+refresh;
    }
    if (projectChest!==undefined && (!point(projectChest) || !contains(plot,projectChest)))
      return '工地箱必须在本人授权的同一地块内，请更换 chest 坐标。';
    if (writes.some(step=>!inside(step,plot,design))) {
      return '千灯纪施工未受理。请在本人住宅 '+plot.plotId+' 的 ['+plot.min+'] 至 ['+plot.max+'] 内用绝对坐标施工。'
        +'蓝图需另留四周 2 格和地基下方 3 格，换址用新 at 和原 rebindFrom，不能原地重试。';
    }
    return null;
  }
}
