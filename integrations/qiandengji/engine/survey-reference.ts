/** Narrow projection of a server-issued *reference*, never a claim of
 * discovered blocks, successful routing, progress, or an executable command. */
const worlds = new Map([['主世界','minecraft:overworld'],['下界','minecraft:the_nether'],['末地','minecraft:the_end']]);
const fields = new Set(['type','schemaVersion','phase','summary','nextAction','command','nextCommand','task','progress','target','remaining']);
export function checkPortalBlock(g:{status?:string;blockerReason?:string|null;recheckHold?:boolean}) {
  return g.status==='blocked'&&!g.recheckHold&&/下界门|传送门|下界入口|nether_portal/iu.test(g.blockerReason??'');
}
/** A remembered crossing is evidence to look again, not a named warp. */
export function approachPortal(at:readonly number[],slot:number,blocked:boolean) {
  const point='['+at.join(',')+']';
  return '目标 #'+slot+' 此前穿门时换界的位置线索 '+point+'（主世界，现状待验）。离门远先用 /mycli waypoint list 核对邻近本人地点，/mycli goto personal:路标名 中转，或步行至附近。家中看不见不能判定门消失。'+
    (blocked?'在现场确认门存在可 mc_goal {"resume":'+slot+'} 续原槽。':'');
}
export function returnPortal(row:Record<string,unknown>) {
  if(row.phase!=='return_to_required_dimension'||row.nextAction!=='先经已知门户或本人地点回下界；中转坐标不是探索目标。'||
     !valid(row))return;
  return '下界入口路标只作中转。到门附近用 mc_do steps:[{"skill":"find","target":"nether_portal","distance":16}]，把看见的 blockAt 原样给 transit.at 进门。无命中先换观察面，换界后核对委托方向。';
}

function valid(row:Record<string,unknown>) {
  if (row.type!=='MC_MARKET_STATUS'||row.schemaVersion!==1||
      row.command!=='/mycli guild status'||row.nextCommand!==row.command||Object.keys(row).some(k=>!fields.has(k))||
      typeof row.task!=='string'||!/^[a-z][a-z0-9_]{1,63}$/.test(row.task)||
      ![row.progress,row.target,row.remaining].every(n=>Number.isSafeInteger(n)&&Number(n)>=0)||
      Number(row.remaining)<=0||Number(row.progress)+Number(row.remaining)!==row.target||
      typeof row.nextAction!=='string'||row.nextAction.length>480||/[\p{Cc}\p{Cf}]/u.test(row.nextAction))return false;
  return true;
}

export function surveyReference(row:Record<string,unknown>) {
  if(!valid(row)||row.phase!=='find_target'||typeof row.nextAction!=='string')return;
  const m=/^前往(主世界|下界|末地) X=(-?\d{1,8})、Z=(-?\d{1,8}) 的[^。；\n]{1,80}；这是建筑参考位置，入口与安全路线未验证。/u.exec(row.nextAction);
  if(!m||Math.abs(Number(m[2]))>30_000_000||Math.abs(Number(m[3]))>30_000_000)return;
  return {world:worlds.get(m[1]!)!,at:[Number(m[2]),Number(m[3])] as const};
}
