import type { SkillCall } from 'agent-mc-world/extension';

type Point = readonly [number, number, number];
type Design = { size: readonly number[]; anchor?: readonly number[] | null };
type Viewer = { ownerUuid: string; worldKey: string; revision: number; connection: number };
type Grade = {groundBlockY:number;standingY:number};
type Plot = { plotId: string; min: Point; max: Point; validUntil: number | null;
  grade?:Grade; entrance?:{position:Point;insideBounds:boolean} };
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
  if (d.purpose !== 'residence' || (d.boundsInclusive!==undefined&&d.boundsInclusive!==true)
      || typeof d.worldKey !== 'string' || !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(d.worldKey)
      || typeof d.plotId !== 'string' || !/^[a-zA-Z0-9_.:-]{1,96}$/.test(d.plotId)
      || !point(min) || !point(max) || min.some((v,i) => v > max[i])
      || !(d.validUntil === null || Number.isSafeInteger(d.validUntil))) return null;
  return d;
}

function gradeNote(plot:Plot){
  const grade=plot.grade;
  return grade?'服务端地面块 Y='+grade.groundBlockY+'，站立层 Y='+grade.standingY+'。到场实测地基，勿把站立层当现成地面。':'';
}

const faceDelta: Record<string,Point> = {
  up:[0,1,0], down:[0,-1,0], north:[0,0,-1], south:[0,0,1], east:[1,0,0], west:[-1,0,0],
};
type Build = Extract<SkillCall,{skill:'build'|'level'}>;
const construction = (s: SkillCall): s is Build => (s.skill === 'build' || s.skill === 'level') && !s.dryRun;

// The anchor is the low corner of the design. Keep the envelope check independent
// of the suggested horizontal point, which says nothing about the terrain.
function blueprintRefusal(step: Build, plot: Plot, bp: Design | undefined): string | null {
  if (!bp || !point(bp.size) || bp.size.some(n => n < 1)) return '先用 mc_blueprint inspect 核实蓝图尺寸。';
  const anchor = step.skill === 'build' && 'at' in step ? step.at ?? bp.anchor : bp.anchor;
  const [w,h,d] = bp.size;
  const margin = step.skill === 'level' ? step.margin ?? 2 : 2;
  const depth = step.skill === 'level' ? step.fillDepth ?? 3 : 3;
  const rise = step.skill === 'level' ? (step.clearHeight ?? 3)-1 : Math.max(h-1,1);
  if (point(anchor)) {
    const [x,y,z] = anchor;
    if (contains(plot,[x-margin,y-depth,z-margin]) && contains(plot,[x+w-1+margin,y+rise,z+d-1+margin])) return null;
  }
  const x0=plot.min[0]+margin, x1=plot.max[0]-margin-(w-1);
  const z0=plot.min[2]+margin, z1=plot.max[2]-margin-(d-1);
  const space='四周留 '+margin+' 格，下留 '+depth+' 格。';
  if (x0>x1 || z0>z1 || plot.min[1]+depth>plot.max[1]-rise) return space+'地块容不下当前施工范围，先缩小设计或改选合适蓝图。';
  const x=x0+Math.floor((x1-x0)/2), z=z0+Math.floor((z1-z0)/2);
  return space+'蓝图锚点 X∈['+x0+','+x1+']，Z∈['+z0+','+z1+']。建议 X='+x+'、Z='+z+
    (plot.grade?'。'+gradeNote(plot):'，Y 到场实测再定。')+'先 dryRun 复核，勿直接确认。已有绑定换址须用新 at 和原 rebindFrom。';
}

// Relative anchors resolve at execution time. Arcs may extend beyond the
// bounding box of their controls. Neither is an admissible footprint proof.
function inside(step: Build, plot: Plot) {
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
    const {min,max,plotId,validUntil}=d as Plot;
    const plot:Plot={min,max,plotId,validUntil};
    const {groundBlockY,standingY}=d;
    if(typeof groundBlockY==='number'&&Number.isSafeInteger(groundBlockY)&&standingY===groundBlockY+1
      &&groundBlockY>=min[1]&&standingY<=max[1])plot.grade={groundBlockY,standingY};
    const entry=d.entrance as Row|undefined,p=entry?.position;
    if(point(p)&&entry?.insideBounds===contains(plot,p)&&p[1]>=min[1]&&p[1]<=max[1]
      &&[0,2].every(i=>p[i]>=min[i]-1&&p[i]<=max[i]+1))plot.entrance={position:p,insideBounds:entry.insideBounds};
    this.last={viewer:{...viewer},plot,at:now};
  }

  private current(viewer:Viewer|undefined, now:number){
    const grant=this.last;
    if (!viewer || !grant || !same(grant.viewer,viewer) || now<grant.at || now-grant.at>=maxAge
        || (grant.plot.validUntil!==null && grant.plot.validUntil<=now)) return;
    return grant.plot;
  }

  grade(viewer:Viewer|undefined,now=Date.now()){
    const plot=this.current(viewer,now);
    if(!plot?.grade)return;
    return {min:[...plot.min],max:[...plot.max],...plot.grade};
  }

  brief(viewer:Viewer|undefined,now=Date.now()){
    const plot=this.current(viewer,now);
    if (!plot) return;
    // Legal vertical bounds do not measure terrain. Give a horizontal approach,
    // never derive a foundation height from the corners of a protection volume.
    const centre = [0,2].map(i => Math.floor((plot.min[i]+plot.max[i])/2));
    const approach=plot.entrance?'入口 goto at:['+plot.entrance.position+']'+(plot.entrance.insideBounds?'':' 在地块外')+'，仅供返程，勿在入口施工。'
      :'二维 goto at:['+centre+'] 仅供返程。';
    return '[本人住宅] '+plot.plotId+' '+viewer!.worldKey+'。'+approach+(gradeNote(plot)||'到场实测地表再定地基。')+'蓝图按最小角定位。'
      +'地权边界 ['+plot.min+'] 至 ['+plot.max+']，下界不是地面，勿朝下界挖。四周留 2 格，下留 3 格。房号和范围写入目标，验收另查。';
  }

  preview(step:Build, viewer:Viewer|undefined, design:Design|undefined,now=Date.now()){
    if(!step.dryRun||!('blueprint' in step)||!step.blueprint)return;
    const plot=this.current(viewer,now);
    if(!plot)return '试算不授予施工权。'+refresh;
    const issue=blueprintRefusal(step,plot,design);
    return issue?'仅试算，当前落点未通过本人住宅施工范围检查。'+issue:undefined;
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
    for (const step of writes) {
      const issue='blueprint' in step && step.blueprint
        ? blueprintRefusal(step,plot,design(step.blueprint))
        : inside(step,plot)?null:'请重新核对全部施工格。';
      if (issue) return '千灯纪施工未受理。请在本人住宅 '+plot.plotId+' 的 ['+plot.min+'] 至 ['+plot.max+'] 内用绝对坐标施工。'+issue;
    }
    return null;
  }
}
