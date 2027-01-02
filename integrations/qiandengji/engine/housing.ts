import type { ProtectionReads } from './protection-reads.ts';
import { describeCircuit, outputPlacementIssue, readCircuit, readEngineeringDetail, type CircuitReading } from './engineering-progress.ts';
import type { SkillCall } from 'agent-mc-world/extension';

type Point = readonly [number, number, number];
type Design = { size: readonly number[]; anchor?: readonly number[] | null };
type Viewer = { ownerUuid: string; worldKey: string; revision: number; connection: number; at?: Point; feet?: Point };
type Grade = {groundBlockY:number;standingY:number};
type Plot = { plotId: string; min: Point; max: Point; validUntil: number | null;
  scopedPlacement?:boolean; sowV1?:true; grade?:Grade; entrance?:{position:Point;insideBounds:boolean} };
type Row = Record<string, unknown>;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const point = (p: unknown): p is Point => Array.isArray(p) && p.length === 3 && p.every(Number.isSafeInteger);
const same = (a: Viewer, b: Viewer) => a.ownerUuid === b.ownerUuid && a.worldKey === b.worldKey
  && a.revision === b.revision && a.connection === b.connection;
const contains = (plot: Plot, p: Point) => p.every((v,i) => v >= plot.min[i] && v <= plot.max[i]);
const refresh = '用 mc_query {"query":"housing.status"} 查本人住宅分配。未分配就先做别的事，勿在公会、道路或旧工地续建。';
const maxAge = 10 * 60_000;

export function housingLessonIssue(args:Record<string,unknown>){
  const s=args.summary;
  if((args.action==='remember'||args.action==='revise')&&typeof s==='string'&&
    /住宅|地块授权|施工授权|housing\.status/iu.test(s)&&/(?:原样|直接|重复|再次)?重试(?:就行|即可|一定|就好)|反复提交就/u.test(s)
    &&!/(?:不要|无需|不能|不可|并非|切勿|勿|不应)(?:直接|原样)?重试/u.test(s))
    return '施工成功依赖可用的本世界地块授权，不能归因于重复提交。摘要请写清授权过期后先查 housing.status、逐格核界，再决定是否施工。';
  return null;
}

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

// Only the private, server-stamped market payload can describe the current
// contractor's active reservation. Neither the board nor chat grants access.
export const MARKET_CHANNEL = 'mcagent:market';
type Project = {
  viewer: Viewer; at: number; observed: number; task: string; stage: number; run: string;
  deck?:{start:Point;end:Point};
  plot: Plot; materials: Set<string>; components:Map<string,number>; checklist:string; outputs:Map<string,string>;
};
const name = (v: unknown): v is string => typeof v === 'string' && /^[\w.-]{1,96}$/.test(v);
function corner(value:unknown):Point|undefined {
  if(typeof value!=='string'||!/^-?\d+,-?\d+,-?\d+$/.test(value))return;
  const p=value.split(',').map(Number);
  if(point(p)) return p;
}
// Both spellings dispatch the same read-only detail query on this server.
// Keep mutations, flags, listings and other ids outside the single-flight key.
function detailId(command:string){
  return /^\/mycli\s+guild\s+(?:engineering|market)\s+([\w.-]{1,96})$/iu.exec(command.trim())?.[1];
}
const projectRefresh='工程先查 /mycli guild market <任务ID> 核对本人本阶段承包区。缺凭证不等于被拒，住宅查询不核工程。';
function siteGrant(d:Row,viewer:Viewer,now:number):Project|undefined {
  const plan=d.construction as Row|undefined;
  if(d.scope!=='project'||!name(d.id)||!uuid.test(viewer.ownerUuid)||typeof d.subjectUuid!=='string'
    ||d.subjectUuid.toLowerCase()!==viewer.ownerUuid.toLowerCase()||plan?.role!=='contractor'
    ||plan.acceptState!=='in_progress'||!name(plan.runId)||!Array.isArray(d.steps)
    ||!Number.isSafeInteger(d.currentStep)||Number(d.currentStep)<1||d.stepCount!==d.steps.length)return;
  const stage=Number(d.currentStep),row=d.steps[stage-1],area=row?.area;
  if(row?.index!==stage||row.siteState!=='reserved_self'||!name(row.site)||area?.worldKey!==viewer.worldKey
    ||!Array.isArray(area.materials)||!area.components||typeof area.components!=='object'||Array.isArray(area.components))return;
  const min=corner(area.min),max=corner(area.max);
  if(!min||!max||min.some((c,i)=>c>max[i]!))return;
  const materials=new Set<string>();
  for(const material of [...area.materials,...Object.keys(area.components)]){
    if(!name(material))return;
    materials.add(material.toLowerCase());
  }
  if(!materials.size)return;
  const parts=Object.entries(area.components).filter(([,n])=>Number.isSafeInteger(n)&&Number(n)>0)
    .slice(0,8).map(([k,n])=>k.toLowerCase()+'×'+n);
  const components=new Map<string,number>();
  for(const [k,n] of Object.entries(area.components)){
    if(!Number.isSafeInteger(n)||Number(n)<1||Number(n)>1024||components.has(k.toLowerCase()))return;
    components.set(k.toLowerCase(),Number(n));
  }
  const outputs:string[]=[],outputCells=new Map<string,string>();
  if(Array.isArray(area.outputs))for(const o of area.outputs.slice(0,8)){
    const at=corner(o?.at);
    if(at&&name(o.material)&&contains({min,max,plotId:row.site,validUntil:null},at)){
      outputs.push(o.material.toLowerCase()+'@'+at);
      outputCells.set(at.join(','),o.material.toLowerCase());
    }
  }
  const checklist=[parts.join('、'),outputs.length?'亲手操作按钮/拉杆验证通断 '+outputs.join('、'):''].filter(Boolean).join('。').slice(0,240);
  const start=corner(area.start),end=corner(area.end);
  const plot={plotId:row.site,min,max,validUntil:null};
  const deck=start&&end&&start[1]===area.deckY&&end[1]===area.deckY&&start.join()!==end.join()
    &&contains(plot,start)&&contains(plot,end)?{start,end}:undefined;
  return {viewer:{...viewer},at:now,observed:Number(d.observedAt),task:d.id,stage,run:plan.runId,checklist,deck,
    plot,materials,components,outputs:outputCells};
}

export type CircuitProbe = (area:{min:Point;max:Point;outputs:readonly Point[]})=>{
  wireSites:Point[]; fragileDust:Point[];
  controls:{at:Point;ref:Point;face:'east'|'west'|'south'|'north';back:boolean}[];
  fixedControls?:{ref:Point;at:Point;support:Point;supportName:string|null;face:'east'|'west'|'south'|'north'|'up'}[];
  unstableControls?:{ref:Point;at:Point}[];
  strokes?:Point[];
  actuators?:{at:Point;name:string;facing:string;stroke:Point}[];
  switches:{at:Point;ref:Point}[];
}|undefined;
const distance2=(a:Point,b:Point)=>a.reduce((s,n,i)=>s+(n-b[i]!)**2,0);

// Only infer the deck-facing direction for a side-mounted piston on a
// straight span. It is a diagnostic, never a required server block state.
function deckFacing(deck:NonNullable<Project['deck']>,ref:Point){
  const {start:a,end:b}=deck;
  if(ref[1]!==a[1])return;
  for(const i of [0,2] as const){
    const j=i===0?2:0;
    if(a[i]!==b[i]||Math.abs(a[i]-ref[i])<2||
      ref[j]<=Math.min(a[j],b[j])||ref[j]>=Math.max(a[j],b[j]))continue;
    return i===0 ? (a[i]>ref[i]?'east':'west') : (a[i]>ref[i]?'south':'north');
  }
}

function checkDeckActuators(p:Project,sample:CircuitReading|undefined,survey:NonNullable<ReturnType<CircuitProbe>>){
  if(!p.deck||!p.materials.has('lever')||!sample?.failures.size)return;
  const reversed:string[]=[], unseen:string[]=[];
  for(const [key,failure] of sample.failures){
    const ref=corner(key),item=p.outputs.get(key);
    if(failure!=='missing_on'||!ref||(item!=='piston'&&item!=='sticky_piston'))continue;
    const toward=deckFacing(p.deck,ref);
    if(!toward)continue;
    const part=survey.actuators?.find(x=>x.at.join()===key&&x.name===item);
    if(!part){unseen.push('['+key+']');continue;}
    if(part.facing===toward||!Object.hasOwn(faceDelta,part.facing))continue;
    reversed.push('['+key+'] 实见 facing='+part.facing+'，伸向 ['+part.stroke+']。按桥轴推测应朝桥 '+item+'[facing='+toward+']');
  }
  if(reversed.length)return '先关拉杆。'+reversed.slice(0,2).join('。')+
    '。核对图纸和拆放权限后再调整，伸出格留空，别推掉供电支架。再查背面固定支撑及上方红石线是否连续。';
  if(unseen.length)return '靠近核对 '+unseen.slice(0,2).join('、')+' 的实际朝向，活塞头应朝桥面，伸出格避开供电支撑。';
}

class EngineeringAccess {
  // Engineering directions can point to a different Bukkit world. A line
  // correlated to a read may rule out a walk. It can never grant a site.
  private askedSite?:{task:string;viewer:Viewer;at:number};
  private foreignSite?:{task:string;viewer:Viewer;at:number;world:string;min:Point;max:Point};
  noteSiteLine(text:string,viewer:Viewer|undefined,now=Date.now()){
    const asked=this.askedSite;
    if(!asked||!viewer||!same(asked.viewer,viewer)||now<asked.at||now-asked.at>5_000||text.length>512)return;
    const line=/^场地 [\w.-]{1,96} (world|minecraft:[\w.-]{1,96})[：:](-?\d{1,8},-?\d{1,4},-?\d{1,8}) 至 (-?\d{1,8},-?\d{1,4},-?\d{1,8})；材料 [A-Z0-9_]+(?:,[A-Z0-9_]+)*$/u.exec(text);
    if(!line)return;
    const min=corner(line[2]),max=corner(line[3]);
    if(!min||!max||min.some((c,i)=>c>max[i]!||max[i]!-c>512))return;
    this.askedSite=undefined;
    const world=line[1]==='world'?'minecraft:overworld':line[1]!;
    this.foreignSite=world===viewer.worldKey||world==='minecraft:overworld'&&viewer.worldKey==='world'
      ?undefined:{task:asked.task,viewer:asked.viewer,at:now,world,min,max};
  }
  private foreign(viewer:Viewer|undefined,now:number){
    const site=this.foreignSite;
    return site&&viewer&&same(site.viewer,viewer)&&now>=site.at&&now-site.at<120_000?site:undefined;
  }
  private locationNote(site:{task:string;viewer:Viewer;world:string}){
    return '工程 '+site.task+' 工地在 '+site.world+'，当前在 '+site.viewer.worldKey+'，坐标不通用。不能步行跨世界。先核实跨世界入口，抵达后查本人承包状态，或继续本地约定。';
  }
  routeIssue(step:SkillCall,viewer:Viewer|undefined,now=Date.now()){
    if(step.skill!=='goto'||step.dimension||step.dryRun||!viewer?.at)return;
    const site=this.foreign(viewer,now);
    const at:unknown=step.at;
    if(!site||!point(at)||Math.hypot(at[0]-viewer.at[0],at[2]-viewer.at[2])<64)return;
    if(at.every((c,i)=>(i===1&&step.groundY)||(c>=site.min[i]!&&c<=site.max[i]!)))
      return '未出发。'+this.locationNote(site)+'若确实要去本地同坐标，显式指定当前 dimension。';
  }

  private site?:Project;
  private refreshable?:Project;
  private lastSwitchRead?:number;
  private switchReadBudget=0;
  private switchRevision=0;
  private stamp?:{session:string;seq:number;connection:number};
  // Historical scope is only a key for a read. It can never authorize a write.
  private recent?: Project;
  // A complete self journal can justify a single detail read on entry. It can
  // never supply a plot, signal proof, or permission. Do not replay its nextCommand.
  private entry?:{viewer:Viewer;id:string;run:string;stage:number;at:number;cancelled:boolean};
  onSelfJournal(page:Row,viewer:Viewer|undefined,now=Date.now()){
    if(!viewer||!uuid.test(viewer.ownerUuid)||page.schemaVersion!==1||page.type!=='journal'
       ||page.scope!=='self'||page.filter!=='mine'||page.readOnly!==true||page.subjectUuid!==viewer.ownerUuid
       ||page.page!==1||page.pages!==1||page.storageUncertain!==false||!Array.isArray(page.items)
       ||!Number.isSafeInteger(page.observedAt)||Math.abs(now-Number(page.observedAt))>30_000
       ||(page.counts as Row)?.sourcesPending!==0||(page.counts as Row)?.accepted!==page.items.length)return;
    const rows=page.items.filter(x=>x?.sourceSystem==='contract');
    const row:Row|undefined=rows.length===1?rows[0]:undefined;
    const prior=this.entry;
    const matches=prior&&same(viewer,prior.viewer)&&row?.sourceId===prior.id&&row.runId===prior.run&&row.stage===prior.stage;
    // A complete owner journal can retire a negative latch, never issue a grant.
    const held=this.recent;
    if(held&&same(viewer,held.viewer)&&(!rows.length||row&&row.subjectUuid===viewer.ownerUuid&&
      name(row.sourceId)&&name(row.runId)&&Number.isSafeInteger(row.stage)&&
      (row.sourceId!==held.task||row.runId!==held.run||row.stage!==held.stage)))this.clearProject();
    if(prior&&!matches)prior.cancelled=true;
    if(!row||row.group!=='guild'||row.state!=='active'||row.sourceState!=='active'||row.phase!=='active'
       ||row.journalState!=='in_progress'||row.readOnly!==true||row.requiresVerification!==true
       ||row.nextCommand!=='/mycli guild verify'||row.blockedBy||row.canSubmit||row.verified
       ||!name(row.sourceId)||!/^tm_[a-z0-9_]+$/.test(row.sourceId)||!name(row.runId)
       ||row.itemId!=='contract:'+row.sourceId||!Number.isSafeInteger(row.stage)||Number(row.stage)<1
       ||row.subjectUuid!==undefined&&row.subjectUuid!==viewer.ownerUuid
       ||row.worldKey!==undefined&&row.worldKey!==viewer.worldKey){
      if(prior)prior.cancelled=true;
      return;
    }
    if(matches||prior&&same(viewer,prior.viewer)&&now-prior.at<15_000)return;
    const ticket={viewer:{...viewer},id:row.sourceId,run:row.runId,stage:Number(row.stage),at:now,cancelled:false};
    this.entry=ticket;
    const known=this.context(viewer,now);
    if(known&&known.task===ticket.id&&known.run===ticket.run&&known.stage===ticket.stage)return;
    return {command:'/mycli guild market '+ticket.id,valid:(v:Viewer|undefined,t:number)=>
      !!v&&same(viewer,v)&&this.entry===ticket&&!ticket.cancelled&&t>=now&&t-now<=5000&&!this.current(v,t)};
  }
  private entryHint(project:Project){
    if(this.check)return '';
    const t=this.entry;
    if(!t||t.cancelled||!same(t.viewer,project.viewer)||t.id!==project.task||t.run!==project.run||t.stage!==project.stage||!project.outputs.size)return '';
    return ' 本人本阶段有通断目标。住宅地权不决定工地权限；旧笔记的缺格不是必填点。可先到场复测现有开关，等复位，按缺少通断的输出换用场内有支撑的位置。';
  }

  private transitions=new Map<string,number>();
  // Diagnostics belong to one layout, not to the lifetime of a plot grant.
  // Client observations may disprove a reason to retry, never grant credit.
  private attempted=new Set<string>();
  private buttons=new Set<string>();
  private powered=new Map<string,number>();
  private cycled=new Set<string>();
  /** One unresolved self-check per connection. Kept only to join an
   * in-flight DETAIL. Neither a summary nor this cache is a site grant. */
  private awaiting?:{viewer:Viewer;at:number;packet:Row};
  private lastDetailRead?:{viewer:Viewer;at:number};
  private joinRead(d:Row,viewer:Viewer,now:number){
    const v=d.evidence as Row|undefined;
    if(d.subjectUuid!==viewer.ownerUuid||!uuid.test(viewer.ownerUuid)||d.summaryOnly===true||d.ready!==false
      ||(d.reason!=='missing_components'&&d.reason!=='signal_not_observed')
      ||!name(d.task)||!/^tm_[a-z0-9_]+$/.test(d.task)||!name(d.runId)
      ||!Number.isSafeInteger(d.step)||Number(d.step)<1||!name(v?.site)
      ||!Array.isArray(v?.signalOutputs)||!v.signalOutputs.length||v.signalOutputs.length>8
      ||v.signalOutputs.length!==v.signalOutputsRequired||!Number.isSafeInteger(v.signalOutputsVerified)
      ||Number(v.signalOutputsVerified)<0||Number(v.signalOutputsVerified)>v.signalOutputs.length)return;
    const last=this.lastDetailRead;
    if(last&&same(viewer,last.viewer)&&now-last.at<15_000)return;
    const ticket=this.awaiting={viewer:{...viewer},at:now,packet:d};
    this.lastDetailRead={viewer:ticket.viewer,at:now};
    return {command:'/mycli guild market '+d.task,valid:(current:Viewer|undefined,at:number)=>
      this.awaiting===ticket&&!!current&&same(current,ticket.viewer)&&at>=now&&at-now<=5000&&!this.current(current,at)};
  }
  private submittedAt?:number;
  private sentBy?:Viewer;
  private clearCircuit(){
    this.switchRevision++;
    this.layoutChanged=false;this.survey=undefined;this.check=undefined;this.submittedAt=undefined;this.sentBy=undefined;
    this.transitions.clear();this.attempted.clear();this.buttons.clear();this.powered.clear();this.cycled.clear();
  }
  needsOutput(name:string,x:number,y:number,z:number){
    return this.recent?.outputs.get(x+','+y+','+z)===name;
  }
  // A visible edge is a diagnostic, never an acceptance receipt. Repeated
  // samples of a static block or a chunk reload cannot establish a transition.
  visibleEdge(viewer:Viewer|undefined,now:number,cell:Point,material:string,before:unknown,after:unknown){
    const p=this.evidenceContext(viewer,now), key=cell.join(',');
    if(!p||p.outputs.get(key)!==material||typeof before!=='boolean'||typeof after!=='boolean'||before===after)return;
    if((this.transitions.get(key)??-Infinity)>now)return;
    this.transitions.set(key,now);
    if(after)this.powered.set(key,now);
    else{
      const start=this.powered.get(key);
      this.powered.delete(key);
      if(start!==undefined&&now-start<=30_000&&!this.cycled.has(key)){
        this.cycled.add(key);
        const reading=this.check?.sample;
        if(this.check&&!reading?.missing.length&&(!reading?.failures.size||reading.failures.has(key)))this.check.changed=true;
      }
    }
  }
  private edgeHint(p:Project,now:number){
    const missing:string[]=[];
    for(const key of p.outputs.keys()){
      const at=this.transitions.get(key);
      if(!at||at>now||now-at>30_000)missing.push(key);
    }
    const changed=p.outputs.size-missing.length;
    if(changed)return '近30秒目视切换 '+changed+'/'+p.outputs.size+'，'+(missing.length
      ? '未见切换 '+missing.join('、')+'，先换角度查朝向、伸展空间与供电，遮挡也会漏看。'
      : '仍需服务端验收。');
    return '';
  }
  // Supply alternatives only inside the active contract. A missing line of sight
  // is unknown, never a report of an air cell or a building grant.
  circuitHint(viewer:Viewer|undefined,probe:(cell:Point)=>'button'|'floor'|{pistonFacing:string}|undefined,now=Date.now(),passive=false){
    const p=this.context(viewer,now);
    if(!p||!viewer?.at||!p.outputs.size||!p.materials.has('stone_button'))return;
    const existing=new Set<string>(), candidates:{from:string;to:string}[]=[], fronts:string[]=[];
    const filter=this.diagnosis(now)?.sample;
    if(this.survey!==undefined&&(!filter||!filter.failures.size))return;
    const excluded=new Set<string>();
    for(const [key,name] of p.outputs){
      const at=corner(key);
      if(filter?.failures.size&&!filter.failures.has(key))continue;
      if(!at||!['piston','sticky_piston','redstone_lamp'].includes(name)
        ||at.some((v,i)=>Math.abs(v-viewer.at![i]!)>12))continue;
      const [x,y,z]=at;
      const state=name.endsWith('piston')?probe(at):undefined;
      const face=typeof state==='object'&&Object.hasOwn(faceDelta,state.pistonFacing)?state.pistonFacing:undefined;
      const delta=face?faceDelta[face]:undefined;
      if(passive&&!delta)continue;
      let hasSwitch=false,free:string|undefined;
      for(const [dx,dy,dz] of [[1,0,0],[-1,0,0],[0,0,1],[0,0,-1],[0,1,0],[0,-1,0]] as const){
        const q:Point=[x+dx,y+dy,z+dz], id=q.join(',');
        if(!contains(p.plot,q))continue;
        // A front-face control is not a direct power source. Don't nominate
        // that same cell via another output, even one visited earlier.
        const front=delta&&dx===delta[0]&&dy===delta[1]&&dz===delta[2];
        if(passive&&!front)continue;
        const kind=probe(q);
        if(front){
          excluded.add(id);
          if(p.outputs.has(id))fronts.push(key+' 朝 '+face+'，伸出面是另一指定输出 '+id);
          if(kind==='button'&&!this.cycled.has(key))fronts.push(key+' 朝 '+face+'，伸出面有按钮 '+id);
          continue;
        }
        if(p.outputs.has(id))continue;
        if(kind==='button'&&!this.attempted.has(id)){existing.add(id);hasSwitch=true;}
        // The visible support is the floor BELOW this air cell. Never
        // interpret the free cell as a face on a moving piston.
        const rear=delta&&dx===-delta[0]&&dy===-delta[1]&&dz===-delta[2];
        if(!dy&&kind==='floor'&&(!free||rear))free=id;
      }
      const seen=this.transitions.get(key);
      if(!hasSwitch&&free&&!this.cycled.has(key)&&(!seen||now-seen>30_000))candidates.push({from:key,to:free});
    }
    for(const id of excluded)existing.delete(id);
    const freeCells=candidates.filter(row=>!excluded.has(row.to));
    const diagnosis=fronts.length?'活塞 '+fronts.slice(0,2).join('；')+'。伸出面不能直接给该活塞供电，'+(filter?.failures.size?'先核对未通过的输出。':'尚不确定是哪路未通过。'):'';
    if(passive)return diagnosis||undefined;
    if(!existing.size&&!freeCells.length&&!diagnosis)return;
    return '[调试] '+diagnosis+(diagnosis?'先查侧面或背面供电与伸展空间。仅在有权且确认自建时调整；改动后所有输出须重新通断。':'')
      +(existing.size?'先 use 已见按钮 '+[...existing].slice(0,3).join('、')+'，等复位。':'')
      +(freeCells.length?'未通电的输出可分路就近触发。输出→邻接按钮候选格（装在下方固定支撑顶面，勿挂活塞侧壁）'+freeCells.slice(0,4).map(({from,to})=>from+'→'+to).join('；')+'。仅在授权后补缺，勿向悬空格铺粉或挖场地下方。改动后逐个重测。':'');
  }
  // Only the commissioned outputs within this fresh personal grant are
  // protected. An unknown/occluded device is not evidence of a conflict.
  placementConflict(steps:readonly SkillCall[],viewer:Viewer|undefined,now:number,read:CircuitProbe,
      facing:(at:Point)=>string|undefined) {
    const p=this.current(viewer,now);
    if(!p?.outputs.size||!viewer?.at||viewer.at.some((v,i)=>v<p.plot.min[i]!-12||v>p.plot.max[i]!+12))return;
    const outputs=[...p.outputs.keys()].flatMap(k=>{const a=corner(k);return a?[a]:[];});
    const survey=read({min:p.plot.min,max:p.plot.max,outputs});
    for(const step of steps) {
      if(!construction(step)||step.skill!=='build'||!('material' in step)||!explicitPlacement(step,p))continue;
      const material=step.material.replace(/^minecraft:/,'');
      for(const cell of cellsOf(step)){
        if(p.outputs.has(cell.join()))continue;
        if(survey?.strokes?.some(q=>q.join()===cell.join()))return '活塞伸展位 ['+cell+'] 要留空。';
      }
      if('on' in step&&material==='stone_button')for(const {at,face} of step.on){
        if(!point(at)||!p.outputs.get(at.join())?.endsWith('piston'))continue;
        const dir=facing(at),delta=dir&&Object.hasOwn(faceDelta,dir)?faceDelta[dir]:undefined;
        if(delta&&faceDelta[face]?.some((v,i)=>v!==-delta[i]!))
          return '活塞 ['+at+'] 伸出会使正面、侧面或顶上的按钮失去支撑。请用背面或相邻固定实心方块的顶面。';
      }
    }
  }
  // Building underneath a floor-level circuit would leave the reserved volume.
  // Validate the wire destination, not the clicked support. The contract's
  // output cells must remain devices even if one is temporarily missing.
  outsideSupport(steps:readonly SkillCall[],viewer:Viewer|undefined,now:number,empty:(at:Point)=>boolean){
    const p=this.current(viewer,now);
    if(!p?.outputs.size)return;
    for(const s of steps){
      if(s.skill!=='build'||!('material' in s)||s.dryRun||!explicitPlacement(s,p)
        ||!['redstone','redstone_wire'].includes(s.material.replace(/^minecraft:/,'')))continue;
      const cells='on' in s?s.on.map(({at,face})=>{
        if(!point(at))return;
        const [dx,dy,dz]=faceDelta[face];
        return [at[0]+dx,at[1]+dy,at[2]+dz] as const;
      }):s.anchors;
      for(const at of cells){
        if(!point(at))continue;
        const output=p.outputs.get(at.join(','));
        if(output&&['piston','sticky_piston','redstone_lamp'].includes(output))
          return '未派工。['+at+'] 是本单指定输出 '+output+' 的位置，不能在同格铺线。保留输出，检查相邻有支撑的空格或侧向开关。';
        if(at[1]!==p.plot.min[1])continue;
        const below:Point=[at[0],at[1]-1,at[2]];
        if(empty(at)&&empty(below))return '未派工。['+at+'] 下方空气，支撑格 ['+below+'] 在承包区外。不要在这个空格补线、点空气或重复查权限。先试现有按钮；仍未通电时在输出旁找场内有支撑的按钮位，改动后各路重测。';
      }
    }
  }
  // Facts come from the same owner-bound detail as the admission gate. The
  // brief is a read-only projection: replay never refreshes a permit or check.
  private lastReplay?: {project:Project; count:number};
  private routeRead?: {task:string; viewer:Viewer; at:number};
  private editedDetail?: Project;
  private lastMiss?: {project:Project; command:string; at:number};
  // Tab completion is advisory, not a way to submit a protection or progress
  // check. Keep the original unconfirmed result tied to this exact prompt.
  completionFallback(command:string,viewer:Viewer|undefined,now:number,miss=false){
    const p=this.context(viewer,now);
    if(!p||this.pending(now)||command.length>256||/[\p{Cc}\p{Zl}\p{Zp}]/u.test(command))return;
    const prefix=command.trimEnd();
    const market=prefix==='/mycli guild market'||prefix==='/mycli guild market '+p.task;
    const protect=/^\/mycli protect place(?: (-?\d+) (-?\d+) (-?\d+))?$/u.exec(prefix);
    if(!market&&!protect)return;
    if(protect?.[1]&&!contains(p.plot,[Number(protect[1]),Number(protect[2]),Number(protect[3])]))return;
    const last=this.lastMiss;
    if(miss)this.lastMiss={project:p,command,at:now};
    else if(last?.project!==p||last.command!==command||now<last.at||now-last.at>=45_000)return;
    const active=this.current(viewer,now);
    const next=(active?'本人当前承包 '+p.task+'，工地 ['+p.plot.min+']至['+p.plot.max+']。'
      :'需要施工时用 action:"run" 单独查 /mycli guild market '+p.task+'，等本人承包详情。')+
      (market?'不要用 suggest 刷新许可。':'protect place <x> <y> <z> 只预检，不会施工或授权。');
    return {failed:true as const,text:(miss?'命令补全未返回。':'相同补全刚未返回，本次未重发。')+
      '没有执行命令。'+next,data:{status:'unconfirmed',code:'completion_unconfirmed',executed:false,reused:!miss},
      feedback:{outcomeKind:'fail_precondition' as const,code:'completion_unconfirmed',
        ...(!miss?{redundantPoll:true as const,terminalNoRetry:true as const}:{})}};
  }
  recentInspection(command:string,viewer:Viewer|undefined,now=Date.now()){
    const id=detailId(command);
    if(!id)return;
    const site=this.foreign(viewer,now);
    if(site&&now-site.at<45_000&&id===site.task)
      return {text:'刚已查过，未重发。'+this.locationNote(site),
        data:{status:'recent_read',task:site.task,observedAt:site.at,sent:false},
        feedback:{outcomeKind:'ok_reused' as const,code:'foreign_engineering_site',redundantPoll:true as const,terminalNoRetry:true as const}};
    // A sent route request is not a receipt. Never use a Project object's
    // identity here: a same-attempt detail packet replaces it on each read.
    // Only a current, matching connection can receive an owner plot hint.
    const route=this.routeRead;
    if(route&&viewer&&same(viewer,route.viewer)&&now>=route.at&&now-route.at<12_000&&
       id===route.task){
      const p=this.context(viewer,now),task=route.task;
      const feedback={outcomeKind:'ok_reused' as const,code:'recent_engineering_route',
        redundantPoll:true as const,terminalNoRetry:true as const};
      if(!p||p.task!==task||this.pending(now)||now-p.at>=90_000)return {
        text:'此工程的详情查询已发，未重发。engineering 和 market 同源，勿换别名重试。看原系统回执，不代表已有新凭证或验收结果。',
        data:{status:'already_requested',task,requestedAt:route.at,sent:false},feedback};
      if(p.at>=route.at&&this.current(viewer,now)===p)return {
        text:'同一工程详情，未重发，不延长授权。'+this.brief(viewer,now),
        data:{status:'recent_read',task,stage:p.stage,observedAt:p.observed,sent:false},feedback};
      return {text:'刚已请求该工程，未重发。本人承包工地 '+p.plot.plotId+' ['+p.plot.min+']至['+p.plot.max+
        ']。仅作定位，不代表已核到最新授权。先看原回执，勿换别名重试。',
        data:{status:'recent_read',task,stage:p.stage,observedAt:p.observed,sent:false},feedback};
    }
    const p=this.current(viewer,now);
    if(!p||p===this.editedDetail||this.pending(now)||now-p.at>=12_000||now-p.observed>=12_000
      ||command.trim()!=='/mycli guild market '+p.task)return;
    if(this.lastReplay?.project!==p)this.lastReplay={project:p,count:0};
    return {text:'刚查过本人承包详情，未重发，不延长授权。'+this.brief(viewer,now),
      data:{status:'recent_read',task:p.task,stage:p.stage,observedAt:p.observed,sent:false},
      feedback:{outcomeKind:'ok_reused' as const,code:'recent_contract_detail',redundantPoll:true as const,
        ...( ++this.lastReplay.count>=2 ? {terminalNoRetry:true as const} : {})}};
  }
  // Only corroborated server readings describe deficits. Sight supplies
  // candidates, never component credit, passage or a new building permit.
  // A potential test control is a tool to keep, not a missing component
  // asserted by the server. Never debit inventory or fabricate a requirement.
  repairKit(viewer:Viewer|undefined,now=Date.now()){
    const p=this.context(viewer,now),x=this.diagnosis(now);
    if(!p||!p.materials.has('stone_button')||!x?.sample||now<x.at||now-x.at>=600_000)return [];
    for(const [ref,fault] of x.sample.failures)
      if(fault==='missing_on'&&!this.cycled.has(ref)&&!this.powered.has(ref))return ['stone_button'];
    return [];
  }
  // Never reconstruct a bill from goal prose. The fresh grant and the most
  // recent compatible site reading must refer to the same attempt.
  repairSupply(viewer:Viewer|undefined,now:number){
    const p=this.current(viewer,now),at=viewer?.at,check=this.diagnosis(now);
    if(!p||!at||!check||('changed' in check&&check.changed)||this.pending(now)||
      at.some((v,i)=>v<p.plot.min[i]!-12||v>p.plot.max[i]!+12))return;
    const [item]=this.repairKit(viewer,now);
    if(item)return {task:p.task,run:p.run,stage:p.stage,item,measuredAt:check.at};
  }
  // A new observed failure can justify showing an option, not resuming a
  // paused plan, extending a permission or marking a verification complete.
  deckFault(viewer:Viewer|undefined,now:number){
    const p=this.current(viewer,now), at=viewer?.at;
    const sample=this.survey&&this.diagnosis(now)?.sample;
    if(!p?.deck||!at||!sample||this.pending(now)||
      at.some((v,i)=>v<p.plot.min[i]!-12||v>p.plot.max[i]!+12))return;
    if(sample.connected===false||p.materials.has('lever')&&[...sample.failures].some(([id,why])=>
        why==='missing_on'&&p.outputs.get(id)?.endsWith('piston')))return {task:p.task,run:p.run};
  }
  repairHint(viewer:Viewer|undefined,now:number,read:CircuitProbe,stock?:(item:string)=>number|undefined,
    supply?:(item:string)=>string|undefined,onExistingControl?:()=>void){
    const p=this.current(viewer,now),at=viewer?.at,x=this.diagnosis(now);
    if(!p||!at||!p.outputs.size||this.pending(now)||at.some((v,i)=>v<p.plot.min[i]!-12||v>p.plot.max[i]!+12))return;
    if(this.survey!==undefined&&(!x||x.count===x.total&&!x.sample?.missing.length))return;
    const last=x?.sample&&now>=x.at&&now-x.at<600_000?x.sample:undefined;
    // A current, owner-scoped mismatch takes precedence over trying switches.
    // Never use a previous inspection to infer placement after a layout edit.
    const misplaced=this.survey&&outputPlacementIssue(last,p.outputs);
    if(misplaced)return '[工地实查] '+misplaced;
    const outputs=[...p.outputs.keys()].flatMap(k=>{const a=corner(k);return a?[a]:[];});
    const survey=read({min:p.plot.min,max:p.plot.max,outputs});
    if(!survey)return;
    const layout=this.survey&&checkDeckActuators(p,last,survey);
    if(layout)return '[工地实查] '+layout+'最后一次施工后本人开、关各停约两秒，关好后查新读数。';
    const insidePlot=(cell:Point)=>contains(p.plot,cell);
    const tips:string[]=[];
    const missing=last?.missing.find(m=>m.item==='redstone')?.need??0;
    const wires=p.materials.has('redstone_wire')||p.materials.has('redstone');
    const fragile=wires?survey.fragileDust.filter(insidePlot):[];
    // An already-counted line over an extending piston is fragile. Existing
    // surplus on the same check can cover that loss. Do not suggest laying
    // spare wires indefinitely after all component counts are satisfied.
    const testedLayout=!!this.survey&&last?.partsComplete;
    const count=missing+(testedLayout||!last&&this.layoutChanged?0:Math.max(0,fragile.length-(last?.wireSurplus??0)));
    if(last?.partsComplete&&last.failures.size&&!count)
      tips.push('部件总数够，核对指定输出和通断，勿重复铺线或按已通过的按钮');
    if(wires&&count){
      const available=stock?.('redstone');
      if(missing)tips.push('上次工地缺线×'+missing+(available===undefined?'':'，背包红石粉×'+available)+'；点已有线不算补线');
      if(available===0&&supply){const source=supply('redstone');if(source)tips.push(source);}
      if(fragile.length)tips.push('活塞顶线 '+fragile.slice(0,2).map(c=>'['+c+']').join('、')+' 伸出易掉，另备'+(count-missing)+'处固定支撑');
      const anchors=survey.wireSites.filter(c=>insidePlot(c)&&!p.outputs.has(c.join(','))&&c.join()!==at.join())
        .sort((a,b)=>distance2(a,at)-distance2(b,at)).slice(0,Math.min(3,count));
      if(anchors.length&&available!==0)tips.push('可见稳固空位，可单独 build material:"redstone" anchors:'+JSON.stringify(anchors)+'，勿混入输出格');
    }
    const stableCell=(c:Point)=>insidePlot(c)&&!p.outputs.has(c.join())&&!survey.strokes?.some(t=>t.join()===c.join());
    if(last?.failures.size&&p.materials.has('stone_button')){
      const needsOn=(key:string)=>last.failures.get(key)==='missing_on'&&!this.cycled.has(key)
        &&!this.powered.has(key);
      const free=survey.switches.find(s=>needsOn(s.ref.join())&&stableCell(s.at)&&!this.attempted.has(s.at.join()));
      const side=survey.controls.find(c=>needsOn(c.ref.join())&&stableCell(c.at)&&!this.attempted.has(c.at.join())&&
        (!p.outputs.get(c.ref.join())?.endsWith('piston')||c.back));
      const support=['oak_planks','stone_bricks','cobblestone','stone','redstone_lamp']
        .find(name=>p.materials.has(name)&&(stock?.(name)??0)>0);
      const relay=survey.fixedControls?.find(c=>needsOn(c.ref.join())&&stableCell(c.support)&&stableCell(c.at)
        &&(c.supportName!==null||support)&&!this.attempted.has(c.at.join()));
      const unstable=survey.unstableControls?.find(s=>needsOn(s.ref.join()));
      if(unstable)tips.push('活塞侧的按钮 ['+unstable.at+'] 可能掉落，核实支撑，勿反复原位装回');
      if(free){
        onExistingControl?.();
        tips.push('['+free.ref+']缺通电，相邻按钮 ['+free.at+'] 可试，连接待证');
      }
      if(relay&&!free){
        const available=stock?.('stone_button');
        const mount=relay.supportName!==null?'固定 '+relay.supportName+' ['+relay.support+'] 顶面':
          '先在 ['+relay.support+'] 单独 build material:"'+support+'" on:'+JSON.stringify([{at:relay.ref,face:relay.face}])+'，核实放好后再用其顶面';
        tips.unshift('['+relay.ref+']缺通电，可试相邻固定支撑，勿把按钮贴在活塞侧面。'+mount+'。'+
          (available===0?'先备石按钮×1。'+(supply?.('stone_button')??'查个人箱或用石头合成'):
            '单独 build material:"stone_button" on:'+JSON.stringify([{at:relay.support,face:'up'}])+'，再 use at:['+relay.at+']'));
      }else if(side&&!free){
        const available=stock?.('stone_button');
        const source=available===0?supply?.('stone_button'):undefined;
        tips.unshift('['+side.ref+']缺通电，侧位 ['+side.at+']。'+(available===0?'先备石按钮×1。'+(source??'可查个人箱或按配方用石头合成'):
          (available===undefined?'':'背包按钮×'+available+'，')+
          '可单独 build material:"stone_button" on:'+JSON.stringify([{at:side.ref,face:side.face}])+'，装好后 use at:['+side.at+']'));
      }
      if(!side&&!relay&&!free&&this.repairKit(viewer,now).length){
        const cell=[...last.failures].find(([ref,reason])=>reason==='missing_on'&&needsOn(ref));
        if(cell)tips.unshift('['+cell[0]+']缺通电，换位置看该输出背面和旁边的固定支撑，正面留出伸展格');
      }
    }
    // Any layout edit resets the server proof. Never treat a prior 3/4
    // or a local edge as credit for the modified circuit.
    if(!x&&this.layoutChanged&&survey.switches.length){
      const untested=[...new Set(survey.switches.filter(s=>stableCell(s.at)&&!this.attempted.has(s.at.join()))
        .map(s=>'['+s.at+']'))];
      if(untested.length)tips.push('布局已改。可见未试开关 '+untested.slice(0,6).join('、')+'，逐个 use，不要再改布局');
    }
    if(tips.length)return '[工地实查] '+tips.join('。')+'。最后一次改动后各路都要重新触发并等复位，以验收为准。';
  }
  expireGrant(){this.site=undefined;}
  private refresh?: {project:Project; at:number};
  private layoutChanged=false;
  // undefined = legacy server / no detail; null = newer evidence unavailable.
  private survey?:ReturnType<typeof readEngineeringDetail>|null;
  private diagnosis(now:number){
    if(this.survey===undefined)return this.check;
    if(this.survey&&now>=this.survey.at&&now-this.survey.at<30_000)return this.survey;
  }
  private fieldNote(now:number){
    if(this.survey===undefined)return;
    const r=this.diagnosis(now);
    if(!r)return '现场通断待核，旧验收不能代替当前读数。到场后查本人本阶段详情。';
    const deck=this.recent?.deck;
    const path=!deck?'':r.sample?.connected===false
      ?'桥面未连通。先核对桥头 ['+deck.start+']、['+deck.end+'] 和中间断点，在授权内补通后重测。'
      :r.sample?.connected!==true?'桥面连通待核。':'';
    return '现场通断 '+r.count+'/'+r.total+'（只读，未验收）。'+path+
      (r.count===r.total&&!r.sample?.missing.length&&!path?'现有线路已测齐，勿改线，复位后到场验一次。':
       describeCircuit(r.sample,this.recent)+'布局改动后全部输出须重测。');
  }
  private check?: {sample?:CircuitReading;at:number; count:number; total:number; changed?:boolean; peak:number; stalled:boolean};
  reset(){this.askedSite=undefined;this.foreignSite=undefined;this.invalidate();this.lastDetailRead=undefined;this.stamp=undefined;this.entry=undefined;}
  // Keep negative results across telemetry refreshes. This key cannot issue
  // building rights: current() and all write paths still require a fresh grant.
  materialNeeds(viewer:Viewer|undefined,now=Date.now()){
    const x=this.diagnosis(now);
    if(!this.context(viewer,now)||!x?.sample||now<x.at||now-x.at>600_000)return [];
    return x.sample.missing.map(line=>({...line}));
  }
  private evidenceContext(viewer:Viewer|undefined,now:number){
    const p=this.recent;
    return p&&viewer&&same(p.viewer,viewer)&&now>=p.at?p:undefined;
  }
  private context(viewer:Viewer|undefined,now:number){
    const p=this.recent;
    return p&&viewer&&same(p.viewer,viewer)&&now>=p.at&&now-p.at<600_000?p:undefined;
  }
  // Public housing and the contractor's site are independent permissions.
  // This context is only attached to a housing query, never to every snapshot.
  homeContext(viewer:Viewer|undefined,now:number) {
    const p=this.context(viewer,now);
    if(!p)return;
    const phase=this.current(viewer,now)===p?'本人承包第'+p.stage+'阶段，仅指定材料和落格。'
      :'凭证待刷新，先查 /mycli guild market '+p.task+'。';
    return '住宅范围不判断工地权限。工程 '+p.task+' 独立核验，'+phase;
  }
  homeConflict(args:Record<string,unknown>,viewer:Viewer|undefined,now:number):string|null{
    if(args.action!=='remember'&&args.action!=='revise')return null;
    const p=this.current(viewer,now);
    if(!p)return null;
    const text=[args.summary,args.content].filter(s=>typeof s==='string').join('\n');
    // A signed project receipt can contradict an inference drawn from a home
    // boundary, never a record of an actual denied operation. Require the
    // exact plot, not a name fragment or a guessed task association.
    if(!/housing\.status|本人住宅|住宅地块/iu.test(text)||
       !/工地[^\n。；]{0,108}不在(?:本人|住宅|地块|施工|的|有效|该)*授权范围/u.test(text)||
       /不能推断|不能据此|不代表|先前|此前|曾经|曾被|当时|待核|误判|已纠正|服务器|服务端|实际拒绝|回执/u.test(text))return null;
    const region=text.replace(/[ \t]/gu,'').replace(/[（(]/gu,'[').replace(/[）)]/gu,']').replace(/，/gu,',');
    if(!['~','～','至','到','—'].some(separator=>region.includes('['+p.plot.min+']'+separator+'['+p.plot.max+']')))return null;
    return '本人承包 '+p.task+' 第'+p.stage+'阶段已有独立工地凭证。housing.status 只查住宅。请记录实际受阻步骤，分清落格、材料和服务端拒绝。';
  }
  private stale(steps:readonly SkillCall[],viewer:Viewer|undefined,now:number) {
    const p=this.context(viewer,now);
    if(p&&!this.current(viewer,now)&&steps.length>0&&steps.every(s=>construction(s)&&explicitPlacement(s,p)))return p;
  }
  refreshFor(steps:readonly SkillCall[],viewer:Viewer|undefined,now:number){
    const p=this.stale(steps,viewer,now);
    if(!p||this.refresh&&now-this.refresh.at<15_000)return;
    const ticket=this.refresh={project:p,at:now};
    return {command:'/mycli guild market '+p.task,
      valid:(v:Viewer|undefined,t:number)=>this.refresh===ticket&&t>=now&&t-now<=5000&&this.stale(steps,v,t)===p};
  }
  // A range or batch-shape mistake at a contract site must not send the
  // player back to the unrelated residential permit. It also grants nothing.
  placementIssue(steps:readonly SkillCall[],viewer:Viewer|undefined,now:number){
    const p=this.context(viewer,now);
    if(!p)return;
    const writes=steps.filter(construction);
    const cells=writes.flatMap(cellsOf);
    if(!cells.some(at=>at.every((n,i)=>n>=p.plot.min[i]-1&&n<=p.plot.max[i]+1)))return;
    const where='千灯纪施工未受理。承包工地 ['+p.plot.min+'] 至 ['+p.plot.max+']。';
    const invalid=cells.find(at=>!contains(p.plot,at));
    if(invalid)return where+'落格 ['+invalid+'] 越界。按面偏移核算最终落格，改选场内有支撑的格。住宅查询不能扩大工地。';
    if(writes.length!==steps.length)
      return where+'施工单只放明确逐格 build。移动、操作开关或验收请分单，勿把整组混投。';
    const index=writes.findIndex(s=>!explicitPlacement(s,p));
    if(index<0)return;
    const first=writes[index]!;
    const prefix=where+'第 '+(index+1)+' 步';
    if(first.skill==='build'&&'material' in first&&!first.temporary&&
       ('on' in first||!first.shape)&&inside(first,p.plot)){
      const id=first.material.replace(/^minecraft:/,'');
      if(/^[a-z0-9_]{1,64}$/u.test(id)){
        const plural=id+'s';
        const alternative=p.materials.has(plural)?'清单中有 material:"'+plural+'"，请核对。'
          :'允许的材料含 '+[...p.materials].slice(0,10).join('、')+'。';
        const authority=this.current(viewer,now)===p?'已核对本阶段工地，住宅边界不适用。'
          :'旧清单仅供核对，施工前重查 /mycli guild market '+p.task+'。';
        return prefix+' material '+id+' 不在该阶段清单，整批未执行。'+alternative+authority;
      }
    }
    return prefix+'只接受指定材料、绝对落格、非临时的逐格 build。不可整片、搭垫或代拆。清单 '+[...p.materials].slice(0,12).join('、')+'。';
  }
  expiredHint(steps:readonly SkillCall[],viewer:Viewer|undefined,now:number){
    const p=this.stale(steps,viewer,now);
    if(p)return '千灯纪施工未受理。承包工地 '+p.plot.plotId+' 需核新授权，见 /mycli guild market '+p.task+'。收到本人本阶段凭证前不施工，不要重复下单。';
  }
  changed(steps:readonly {skill?:string;outcome:string;observedEffect?:{
    at:Point|null;before:{target:{name:string}|null};changed:{target:boolean|null}
  }}[],viewer:Viewer|undefined,now:number){
    const p=this.evidenceContext(viewer,now);
    if(!p)return;
    let newlyTested=false;
    for(const s of steps){
      const x=s.observedEffect;
      if(!x?.at||!contains(p.plot,x.at))continue;
      if((s.skill==='build'||s.skill==='dig')&&s.outcome==='ok'&&x.changed.target){
        this.clearCircuit();
        this.layoutChanged=true;
        this.editedDetail=p;
        this.routeRead=undefined;
        newlyTested=false;
        continue;
      }
      if(s.skill==='use'&&s.outcome==='ok'&&x.changed.target!==false&&/^(?:lever|[a-z_]+_button)$/.test(x.before.target?.name??'')){
        const id=x.at.join(',');
        if(!this.attempted.has(id)&&this.attempted.size<64)newlyTested=true;
        if(this.check&&!this.check.sample?.missing.length&&!this.attempted.has(id))this.check.changed=true;
        if(this.attempted.size<64)this.attempted.add(id);
        if(x.before.target?.name.endsWith('_button')&&this.attempted.has(id))this.buttons.add(id);
      }
    }
    if(!newlyTested||!viewer||this.current(viewer,now)!==p||this.refreshable!==p||
       !p.outputs.size||!/^tm_[a-z0-9_]{1,60}$/u.test(p.task)||this.pending(now)||this.awaiting||
       this.switchReadBudget>=Math.min(8,p.outputs.size+1))return;
    const revision=++this.switchRevision;
    // Debounce bursts at the last distinct control. No per-tick reads,
    // no recovery loop, no verification/claim and no delayed construction.
    return {command:'/mycli guild market '+p.task,valid:(who:Viewer|undefined,t:number)=>{
      if(this.switchRevision!==revision||this.current(who,t)!==p||this.refreshable!==p||
         t<now+1100||t-now>7000||this.pending(t)||this.awaiting||
         this.lastSwitchRead!==undefined&&t-this.lastSwitchRead<5000)return false;
      this.lastSwitchRead=t;
      this.switchReadBudget++;
      this.switchRevision++;
      return true;
    }};
  }
  private advice(now:number){
    const x=this.check;
    if(this.survey!==undefined)return this.fieldNote(now);
    if(x)return '上次实测通断 '+x.count+'/'+x.total+'。'+describeCircuit(x.sample)+(x.count<x.peak?'比此前 '+x.peak+' 路少，需重新调试。':'')
      +(x.changed?'已有新操作或通断证据，等复位后到场验一次。':'本轮验收已结束，无待回执。')
      +'先装齐，最后一次改动会重置全部通断。逐路触发并等复位，再到场验一次。'
      +(this.attempted.size?'已试开关 '+[...this.attempted].slice(-3).join('、')+'，不要照按。':'');
  }
  // A read-only scheduling hold, scoped to this connection, plot and attempt.
  // Re-reading the job or trying a known button never extends the window.
  stalledCircuit(viewer:Viewer|undefined,now:number){
    const x=this.check,p=this.evidenceContext(viewer,now);
    if(!p||!x?.stalled||x.changed||now<x.at||this.pending(now)||this.survey!==undefined&&!this.diagnosis(now))return;
    return {task:p.task,run:p.run,reason:'通断连续停在 '+x.count+'/'+x.total+'，保留委托。先做其他目标或独立补给，有新通断、未试开关或修复后再验。'};
  }
  parkedBrief(viewer:Viewer|undefined,parked:(task:string,run:string)=>boolean,now=Date.now()){
    const p=this.context(viewer,now);
    if(!p||!parked(p.task,p.run))return;
    const x=this.check;
    return '[暂缓工程] '+p.task+' 第'+p.stage+'阶段'+(x?'，上次通断 '+x.count+'/'+x.total:'')+
      '。保留原单，先推进其他目标或独立补给。';
  }
  recovery(viewer:Viewer|undefined,now=Date.now()){
    const p=this.context(viewer,now), x=this.check;
    if(p&&this.survey!==undefined&&!this.pending(now))return this.fieldNote(now);
    if(!p||!x||x.changed||now<x.at||now-x.at>=600_000||this.pending(now))return;
    if(x.sample?.missing.length||x.sample?.failures.size)
      return '上次 '+x.count+'/'+x.total+'，没有待回执。'+describeCircuit(x.sample)+'先核对器件与信号，改动后全部重新触发复位。不要重报同一验收。';
    const todo=[...p.outputs].filter(([key])=>!this.cycled.has(key));
    const inspect=todo.length>0&&todo.length<p.outputs.size
      ?'尚未目视完整通断 '+todo.map(([key,name])=>name+'@'+key).join('、')+'（可能漏看）。':'';
    return '上轮验收已结束 '+x.count+'/'+x.total+'，没有待回执。'+inspect+
      '换侧面查供电和伸展空间，未获施工授权不改线。暂不可解就保留委托，先做另一件能收尾的事，不原地等。';
  }
  localInspection(viewer:Viewer|undefined,now:number){
    const project=this.context(viewer,now),at=viewer?.at;
    if(!project||!project.outputs.size||!at||this.pending(now)||
      at.some((n,i)=>n<project.plot.min[i]!-12||n>project.plot.max[i]!+12))return;
    if(!this.current(viewer,now))
      return '施工授权待刷新：/mycli guild market '+project.task+'。guild status 和 protect place 不能代替工地详情。';
    return this.recovery(viewer,now);
  }
  private pending(now:number){
    return this.submittedAt!==undefined&&now>=this.submittedAt&&now-this.submittedAt<12_000;
  }
  switchIssue(steps:readonly SkillCall[],viewer:Viewer|undefined,now=Date.now()){
    const x=this.check;
    if(!x?.stalled||x.changed||now<x.at||!this.evidenceContext(viewer,now))return;
    let repeated=false;
    for(const s of steps){
      if(s.skill==='use'&&!s.item&&point(s.at)){
        if(!this.buttons.has(s.at.join(',')))return;
        repeated=true;
      }else if(!['goto','look','control','observe','wait','check'].includes(s.skill))return;
    }
    if(repeated)return '同一按钮已试过，验收读数未增加。本组未执行。'+(this.recovery(viewer,now)??'先等当前验收返回。');
  }
  verificationIssue(command:string,viewer:Viewer|undefined,now=Date.now()){
    // Current-stage commands share proof across presentation flags. In
    // particular, a claim must not consume the scope of an unfinished check.
    const match=/^\/mycli\s+guild\s+(verify|claim)(?:\s+([\w][\w.-]{0,95}))?(?:\s+--(?:verbose|json))*$/iu.exec(command.trim());
    if(!match)return;
    const op=match[1]!.toLowerCase(),task=match[2];
    // An explicit task can share only its own bounded receipt. In particular,
    // a stale project of the same name must not hold a new contract forever.
    if(task&&this.context(viewer,now)?.task!==task)return;
    if(viewer && this.sentBy && same(viewer,this.sentBy) && this.pending(now))
      return op==='claim'?'验收已发起，尚未收到结果。本次未交付，先等原验收结果。':'已发起本场验收，等待原结果，不重复发包。';
    const p=this.evidenceContext(viewer,now);
    if(!p)return;
    const x=this.check;
    if(op==='claim'){
      if(this.survey!==undefined&&!this.pending(now))
        return '尚未取得正式验收，未交付。'+this.fieldNote(now);
      if(this.pending(now))return '验收已发起，尚未收到结果。本次未交付，先等原验收结果。';
      if(x&&now>=x.at)
        return '上次验收未通过，未交付。'+this.advice(now)+(x.changed?'已有新操作，到场复验通过后再交付。':'核对未通过的输出；先做别的也可保留进度。');
      return;
    }
    if(this.pending(now))
      return '已发起本场验收，等待原结果，不重复发包。';
    // EngineeringSites checks floating-point feet inside this inclusive box.
    // The integer block position is only a conservative fallback for old clients.
    const pos=viewer?.feet??viewer?.at;
    if(p.outputs.size&&pos?.length===3&&pos.every(Number.isFinite)&&(this.current(viewer,now)===p||x&&now>=x.at)
       &&pos.some((v,i)=>v<p.plot.min[i]-12||v>p.plot.max[i]+(i===1?14:13)))
      return '距离当前工程过远，未发验收。工地 ['+p.plot.min+']至['+p.plot.max+']。继续施工时先实际到场核对；正在做别的事就先做完，不要远程重交。';
    if(p.deck&&this.survey&&this.diagnosis(now)?.sample?.connected===false)
      return '未发验收。'+this.fieldNote(now);
    if(x&&!x.changed&&now>=x.at)
      return '本次未重复验收。'+this.advice(now)+'查未通过的输出，取得新通断证据再验；暂不可行就保留委托，另做能收尾的事。';
  }
  submitted(command:string,now=Date.now(),viewer?:Viewer){
    if(/^\/mycli\s+guild\b/iu.test(command)){
      const task=detailId(command);
      this.askedSite=task&&viewer&&uuid.test(viewer.ownerUuid)?{task,at:now,viewer:{...viewer}}:undefined;
      if(task)this.routeRead=this.askedSite;
      if((task&&task!==this.foreignSite?.task)||/^\/mycli\s+guild\s+(?:abandon|claim|accept|cancel|submit|verify)\b/iu.test(command))this.foreignSite=undefined;
    }
    if(/^\/mycli\s+guild\s+(?:market|engineering|verify|claim|accept|cancel|submit|abandon)\b/iu.test(command))this.switchRevision++;
    if(/^\/mycli\s+guild\s+verify\b/iu.test(command)){
      this.routeRead=undefined;this.awaiting=undefined;this.site=undefined;this.submittedAt=now;this.sentBy=viewer;
    }
    else if(/^\/mycli\s+guild\s+(?:abandon|claim|accept|cancel|submit)\b/iu.test(command)){
      if(this.entry)this.entry.cancelled=true;
      this.routeRead=undefined;
      this.awaiting=undefined;this.sentBy=undefined;this.submittedAt=undefined;
      this.refresh=undefined;
      this.expireGrant();
    }
  }
  observe(channel:unknown,bytes:unknown,viewer:Viewer|undefined,now=Date.now()){
    if(channel!==MARKET_CHANNEL)return;
    if(!viewer||!(bytes instanceof Uint8Array)||bytes.length>32768){this.awaiting=undefined;this.site=undefined;return;}
    let d:Row;
    try{d=JSON.parse(Buffer.from(bytes).toString('utf8'));}catch{this.awaiting=undefined;this.site=undefined;return;}
    if(!d||d.schemaVersion!==1||typeof d.sessionId!=='string'||!uuid.test(d.sessionId)
      ||!Number.isSafeInteger(d.sequence)||Number(d.sequence)<=0||!Number.isSafeInteger(d.observedAt)){
      this.awaiting=undefined;this.site=undefined;return;
    }
    const previous=this.stamp;
    if(previous?.connection===viewer.connection){
      if(previous.session!==d.sessionId){this.awaiting=undefined;this.site=undefined;return;}
      if(previous.seq>=Number(d.sequence))return;
    }
    this.stamp={session:d.sessionId,seq:Number(d.sequence),connection:viewer.connection};
    const response=d.type==='MC_MARKET_CHECK' && !!this.sentBy && same(viewer,this.sentBy) &&
      (d.subjectUuid===undefined||d.subjectUuid===viewer.ownerUuid) && Math.abs(now-Number(d.observedAt))<=30_000;
    const correlated=response && this.pending(now);
    if(response)this.sentBy=undefined;
    const pending=this.awaiting;
    if(d.type!=='MC_MARKET_BOARD'&&d.type!=='MC_MARKET_SURVEY'&&d.type!=='MC_MARKET_ASSESSMENT')this.awaiting=undefined;
    if(d.type==='MC_MARKET_DETAIL'){
      const next=Math.abs(now-Number(d.observedAt))<=30_000?siteGrant(d,viewer,now):undefined;
      if(next){
        this.askedSite=undefined;
        this.foreignSite=undefined;
      }
      const prior=this.evidenceContext(viewer,now);
      // Browsing other offers revokes permission but cannot undo a failed check.
      if(!next && prior && d.id!==prior.task){this.expireGrant();return;}
      if(!prior||!next||prior.task!==next.task||prior.run!==next.run||prior.stage!==next.stage||prior.plot.plotId!==next.plot.plotId||
        prior.plot.min.join()!==next.plot.min.join()||prior.plot.max.join()!==next.plot.max.join()||
        prior.components.size!==next.components.size||[...prior.components].some(([k,v])=>next.components.get(k)!==v)||
        prior.outputs.size!==next.outputs.size||[...prior.outputs].some(([k,v])=>next.outputs.get(k)!==v)){
        const ticket=this.entry;
        const expected=next&&ticket&&!ticket.cancelled&&same(ticket.viewer,viewer)&&ticket.id===next.task
          &&ticket.run===next.run&&ticket.stage===next.stage;
        if(!expected&&ticket)ticket.cancelled=true;
        // The first or a non-owning reply can arrive before the next model
        // call. Keep its request time, but never transfer it across attempts.
        const request=this.routeRead;
        this.clearProject();
        if(!prior&&request&&request.task===d.id&&same(viewer,request.viewer))
          this.routeRead=request;
      }
      this.refreshable=undefined;
      this.editedDetail=undefined;
      this.recent=this.site=next;
      if(next&&pending&&same(viewer,pending.viewer)&&now>=pending.at&&now-pending.at<=15_000
          &&Math.abs(now-Number(pending.packet.observedAt))<=30_000&&next.task===pending.packet.task
          &&next.run===pending.packet.runId&&next.stage===pending.packet.step){
        const e=pending.packet.evidence as Row;
        // Use the original sample time. Re-reading ownership must never
        // reset the age of a diagnosis or the server's completion state.
        if(e.site===next.plot.plotId)this.recordCheck(pending.packet,next,pending.at,false);
      }
      if(next&&next.outputs.size&&'engineeringEvidence' in d){
        const sample=readEngineeringDetail(d,next,now);
        this.survey=sample??null;
        if(sample)this.refreshable=next;
        if(sample&&this.check&&(this.check.sample?.signature!==sample.sample.signature||
            this.check.count!==sample.count||this.check.total!==sample.total))this.check.changed=true;
      }else if(this.survey!==undefined)this.survey=null;
    }else if(d.type==='MC_MARKET_CHECK'){
      this.site=undefined;
      const p=this.evidenceContext(viewer,now), v=d.evidence as Row|undefined;
      if(correlated&&(!p||p.run!==d.runId||p.stage!==d.step||p.task!==d.task)){
        if(!p||d.runId!==undefined&&d.subjectUuid===viewer.ownerUuid){
          this.invalidate();
          return this.joinRead(d,viewer,now);
        }
      }
      const count=v?.signalOutputsVerified,total=v?.signalOutputsRequired;
      // A range failure is not a new circuit reading. Always revoke construction
      // access above, and keep the last negative result only with a full match.
      if(p&&this.check&&d.ready===false&&d.reason==='not_at_site'&&p.task===d.task&&p.stage===d.step
        // Some replies omit one or both identifiers. A matching pending send
        // in this connection can only preserve an existing negative reading.
        &&(d.runId===p.run||(correlated&&d.runId===undefined))
        &&(d.subjectUuid===viewer.ownerUuid||(correlated&&d.subjectUuid===undefined))
        &&Math.abs(now-Number(d.observedAt))<=30_000
        &&(v?.site===undefined||v.site===p.plot.plotId)){
        this.submittedAt=undefined;
        return;
      }
      if(!p||p.task!==d.task||p.stage!==d.step||p.plot.plotId!==v?.site
        ||(d.runId!==undefined&&d.runId!==p.run)||(d.subjectUuid!==undefined&&d.subjectUuid!==viewer.ownerUuid)
        ||Math.abs(now-Number(d.observedAt))>30_000||d.ready!==false||!(d.reason==='signal_not_observed'||d.reason==='missing_components')
        ||typeof count!=='number'||typeof total!=='number'||!Number.isSafeInteger(count)||!Number.isSafeInteger(total)
        ||count<0||total<count||count===total&&d.reason!=='missing_components'||total>256){this.invalidate();return;}
      this.recordCheck(d,p,now,true);
      if(correlated&&this.check?.at===now&&this.check.sample&&!this.check.stalled)
        return this.joinRead(d,viewer,now);
    }else if(d.type!=='MC_MARKET_BOARD' && d.type!=='MC_MARKET_SURVEY' && d.type!=='MC_MARKET_ASSESSMENT'){
      // A stage transition, claim or ambiguous change requires a new inspection.
      const p=this.site;
      if(!p||d.type!=='MC_MARKET_ACTION'||d.task!==p.task||d.stage!==p.stage
        ||d.stepToken!==p.run+':'+(p.stage-1)||!Number.isSafeInteger(d.progress)||!Number.isSafeInteger(d.target)
        ||Number(d.progress)<0||Number(d.progress)>=Number(d.target))this.site=undefined;
    }
  }
  private recordCheck(d:Row,p:Project,now:number,allowLegacy:boolean){
      const v=d.evidence as Row,count=Number(v.signalOutputsVerified),total=Number(v.signalOutputsRequired);
      const identified=d.runId===p.run&&d.subjectUuid===p.viewer.ownerUuid;
      const detailed=identified && v ? readCircuit(v,p,d.reason,count,total) : undefined;
      // Legacy servers are aggregate-only. Only an owner+run bound check may
      // drive reservations, output-specific repair or a component deficit.
      if((d.reason==='missing_components'||(identified&&v?.signalOutputs!==undefined))&&!detailed){
        this.submittedAt=undefined; return;
      }
      this.submittedAt=undefined;
      const previous=this.check;
      if(this.check&&(count<this.check.count||total!==this.check.total)){
        this.clearCircuit();
      }
      if(!allowLegacy&&!detailed)return;
      this.layoutChanged=false;this.survey=undefined;
      this.check={at:now,count,total,sample:detailed,peak:Math.max(previous?.total===total?previous.peak:0,count),
        stalled:this.check?.count===count&&this.check.total===total&&this.check.sample?.signature===detailed?.signature};
  }
  invalidate(){if(this.entry)this.entry.cancelled=true;this.awaiting=undefined;this.clearProject();}
  private clearProject(){this.refreshable=undefined;this.lastSwitchRead=undefined;this.switchReadBudget=0;this.routeRead=undefined;this.editedDetail=undefined;this.clearCircuit();this.site=undefined;this.recent=undefined;this.refresh=undefined;}
  current(viewer:Viewer|undefined,now:number){
    const p=this.site;
    if(p&&viewer&&same(p.viewer,viewer)&&now>=p.at&&now-p.at<90_000&&now-p.observed<90_000)return p;
  }
  // A private negative receipt can still identify a duplicate draft after
  // verify invalidates the build grant. Do not return Project or renew site.
  planningSite(viewer:Viewer|undefined,now:number) {
    const p=this.context(viewer,now), check=this.check;
    if(!p||!check?.sample||now<check.at||now-check.at>=90_000)return;
    return {task:p.task,run:p.run,plot:{min:p.plot.min,max:p.plot.max},outputs:p.outputs};
  }
  brief(viewer:Viewer|undefined,now=Date.now()){
    const p=this.current(viewer,now);
    const project=this.context(viewer,now);
    const advice=project&&(this.pending(now)?'验收已发送，等待原结果。':(this.advice(now)??"")+this.edgeHint(project,now)+this.entryHint(project)||undefined);
    const remote=this.foreign(viewer,now);
    if(!p&&remote)return '[工程定位] '+this.locationNote(remote);
    if(!p&&project)return '[工程验收] '+project.task+' 工地 ['+project.plot.min+']至['+project.plot.max+']。'+(advice??'仅定位。')+'施工前重查 /mycli guild market '+project.task+'。';
    // Keep fresh evidence ahead of the static bill of materials when the
    // consumer has a smaller scene budget than this server's checklist.
    if(p)return '[本人承包] '+p.task+' 第'+p.stage+'阶段 '+p.plot.plotId+' ['+p.plot.min+']至['+p.plot.max+']，当前有工地凭证（与住宅分开），只按指定材料逐格安装。'+
      (advice??'施工后到场 /mycli guild verify。')+(p.checklist?'总要求（非缺口）'+p.checklist+'。':'')+'过期重查 /mycli guild market '+p.task+'。';
  }
}

function cellsOf(s:Build):Point[]{
  if('on' in s)return s.on.flatMap(({at,face})=>{
    const shift=faceDelta[face];
    if(!point(at)||!shift)return [];
    return [[at[0]+shift[0],at[1]+shift[1],at[2]+shift[2]] as Point];
  });
  return 'anchors' in s ? s.anchors?.filter(point) as Point[] ?? [] : [];
}
function explicitPlacement(s:Build,p:Project) {
  if(s.skill!=='build'||!('material' in s)||s.temporary||!inside(s,p.plot))return false;
  // A shaped build, digging, a project chest and whole blueprints are not
  // authorized from the positions of their anchors alone.
  if(!('on' in s)&&s.shape)return false;
  const item=s.material.replace(/^minecraft:/,'');
  return p.materials.has(item)||(item==='redstone'&&p.materials.has('redstone_wire'));
}

/** A live, owner-bound permission, never a durable right inferred from old blueprints. */
export class Housing {
  private last?: { viewer: Viewer; plot: Plot; at: number };
  readonly engineering = new EngineeringAccess();
  clear() { this.last=undefined; this.engineering.reset(); }

  observe(text:string, viewer:Viewer|undefined, now=Date.now()) {
    if (!text.startsWith('MC_HOUSING ')) return;
    this.last=undefined;
    const d=housingReply(text,viewer?.ownerUuid);
    if (!viewer || !d || d.status!=='assigned' || d.worldKey!==viewer.worldKey) return;
    const {min,max,plotId,validUntil}=d as Plot;
    const plot:Plot={min,max,plotId,validUntil};
    if(d.sowVersion===1)plot.sowV1=true;
    if(d.boundsInclusive===true&&d.placementAcrossWorlds===true&&
       d.placementScope==='assigned_plot_or_active_project_or_editable_dungeon')plot.scopedPlacement=true;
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

  // Narrow geometric suggestions, never infer placement authority from a hint.
  lightPlot(viewer:Viewer|undefined,now:number){
    const plot=this.current(viewer,now);
    if(!plot?.scopedPlacement||this.engineering.current(viewer,now))return;
    const entrance=plot.entrance?.position;
    return {
      inside:(p:Point)=>contains(plot,p),
      allows:(p:Point)=>contains(plot,p)&&(!entrance||p[0]!==entrance[0]||p[2]!==entrance[2]),
    };
  }

  // A combined harvest breaks the mature plant first. Verify the second
  // effect on that exact cell before accepting either effect. This is not
  // a grant: maturity, seed availability and the final server edit still bind.
  harvestIssue(steps:readonly SkillCall[],viewer:Viewer|undefined,
    checks:(p:Point)=>ReturnType<ProtectionReads['harvestChecks']>,now=Date.now()):string|null {
    const plot=this.current(viewer,now), project=this.engineering.current(viewer,now);
    for(const [index,s] of steps.entries()){
      if(s.skill!=='harvest'||!s.replant)continue;
      if(!point(s.at))return '整批未提交，未收割。原位补种须在行动前核对作物格，请用绝对坐标。';
      const at=s.at;
      const why='整批未提交，未收割。第 '+(index+1)+' 步原位补种 ['+at+']';
      if(!viewer)return why+' 缺少本次连接的身份或世界，等入服稳定再核对。';
      const pair=checks(at);
      const inside=(plot&&contains(plot,at))||(project&&contains(project.plot,at));
      const xyz=at.join(' ');
      // Public farms have a separate crop-specific rule on capable servers.
      // A pre-cut sow response never attests to a completed personal harvest.
      const farm=!inside&&(plot?.sowV1||pair.sowV1);
      const relevant=farm?[pair.break]:[pair.break,pair.place];
      if(relevant.includes('deny')||pair.sowDenied)return why+' 的采收或放置已被拒绝。保留植株，换获准田块或交易。';
      if(relevant.includes('pending'))return why+' 的权限查询尚未返回。等原回执，勿重发。';
      if(relevant.includes('unknown'))return why+' 的权限仍未知。保留植株，靠近并核对同格权限后再决定。';
      if(inside)continue;
      if(farm){
        const crop=s.block.replace(/^minecraft:/u,'');
        if(!/^(wheat|potatoes|carrots|beetroots)$/u.test(crop))return why+' 的作物无法核对，保留植株。';
        const query='/mycli protect sow '+crop+' '+xyz+' --json';
        if(pair.sowing?.phase==='replant')return why+' 已进入补种核对阶段，不重复收割。按本人原格、原种子与空格复查播种。';
        if(pair.break!=='allow_likely'||pair.sowing?.crop!==crop)
          return why+' 需分步核对。先查 /mycli protect break '+xyz+' --json 和 '+query+'，两项均允许才能采收。';
        return why+' 已有同格采收和原种复种预检。先留 '+pair.sowing.seed+'，单步 harvest 收割，确认本人采收后再查 '+query+'，仅 replant 允许时在原耕地向上播种。';
      }
      if(plot?.scopedPlacement)return why+' 在本次本人住宅和已核对工地外。允许采收不保证能补种。换到可耕作的自有田块或交易。';
      if(pair.break==='allow_likely'&&pair.place==='allow_likely')continue;
      return why+' 缺少同格采收和播种依据。'+(!plot?'自有田先查 mc_query {"query":"housing.status"}。':'')
        +'其他田地在近处分别预检 /mycli protect break '+xyz+' 和 /mycli protect place '+xyz+'。拒绝或未知就保留植株。';
    }
    return null;
  }

  /** The server checks the tilled block, but the destination above a seed bed.
   * Only preflight an explicit, visible use. A held hoe, a composter click,
   * looking at hidden terrain or an old plot in another world is not evidence. */
  cultivationIssue(steps:readonly SkillCall[], viewer:Viewer|undefined, visible:(p:Point)=>string|undefined,
    now=Date.now(),replantSeed?:(p:Point)=>string|undefined):string|null {
    const known=this.last;
    if(!viewer||!known||!same(known.viewer,viewer)||now<known.at)return null;
    const plot=known.plot;
    const project=this.engineering.current(viewer,now);
    for(const [index,s] of steps.entries()){
      if(s.skill!=='use'||!point(s.at)||!s.item||s.target||s.entityId!==undefined||s.text!==undefined
        ||s.sleep||s.open!==undefined||s.sit!==undefined)continue;
      const item=s.item.replace(/^minecraft:/u,'');
      const hoe=/^(wooden|stone|iron|golden|diamond|netherite)_hoe$/u.test(item);
      const seed=/^(?:wheat_seeds|beetroot_seeds|melon_seeds|pumpkin_seeds|torchflower_seeds|carrot|potato|pitcher_pod|nether_wart)$/u.test(item);
      if(!hoe&&(!seed||s.face&&s.face!=='up'))continue;
      const at:Point=hoe?s.at:[s.at[0],s.at[1]+1,s.at[2]];
      if(contains(plot,at)||project&&contains(project.plot,at))continue;
      const soil=visible(s.at);
      if(hoe?!soil||!/^(grass_block|dirt|dirt_path|rooted_dirt|coarse_dirt)$/u.test(soil)
        :soil!==(item==='nether_wart'?'soul_sand':'farmland'))continue;
      // Only the matching dedicated post-harvest read can lift the broad
      // residential warning. The server still enforces the actual seed action.
      if(seed&&soil==='farmland'&&replantSeed?.(at)===item)continue;
      const what='第 '+(index+1)+' 步'+(hoe?'锄地的土格':'播种后的作物格')+' ['+at+']';
      if(!this.current(viewer,now))return '整批未提交。'+what+' 在上次住宅范围外，旧记录已过期，不能据此判定权限。'+refresh;
      return '整批未提交。'+what+' 越出本人住宅 ['+plot.min+'] 至 ['+plot.max+']（含边界）。'
        +'这是选址问题，不代表宅地内不能耕作。核对界内空土格及其上方，保留道路和已有作物，改坐标再提交。';
    }
    return null;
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
    // The plot is not a global mining permit or mining ban. Inspect only
    // deliberate demolition overlapping the known residential plot or its
    // road edge. No coordinates are clipped and no step is silently skipped.
    const known=this.last;
    if(known&&viewer&&same(known.viewer,viewer)){
      const p=known.plot;
      for(const s of steps){
        if(s.skill!=='excavate'||s.dryRun||!(s.built==='remove'||s.storage==='remove'))continue;
        const points:readonly unknown[]=s.anchors;
        if(!points?.length||!points.every(point)){
          const at=viewer.at;
          if(at&&at.every((v,i)=>v>=p.min[i]-2&&v<=p.max[i]+2))
            return '住宅附近清场请使用绝对整数坐标，避免移动后相对坐标越界。';
          continue;
        }
        const intersects=p.min.every((low,i)=>{
          const pad=i===1?0:2;
          return Math.max(...points.map(a=>a[i]))>=low-pad&&Math.min(...points.map(a=>a[i]))<=p.max[i]+pad;
        });
        if(!intersects)continue;
        if(!this.current(viewer,now))return '清场未提交。旧地块记录已失效，刷新前不拆。'+refresh;
        if(s.shape==='arc'||!points.every(a=>contains(p,a)))
          return '清场未提交。住宅清理必须完全在 ['+p.min+'] 至 ['+p.max+'] 内。保留公共道路和地界外的方块，按实际障碍缩小范围，勿原样重试。';
      }
    }
    const writes=steps.filter(construction);
    if (!writes.length) return null;
    const first=writes[0];
    const site=this.engineering.current(viewer,now);
    const expired=projectChest===undefined&&this.engineering.expiredHint(steps,viewer,now);
    if(expired)return expired;
    if(site && projectChest===undefined && writes.length===steps.length && writes.every(s=>explicitPlacement(s,site))) return null;
    if ((!site||!inside(first,site.plot)) && writes.length===1 && first.skill==='build' && 'material' in first
        && (/^(?:minecraft:)?(?:torch|soul_torch|ladder|crafting_table|scaffolding)$/.test(first.material)
          || first.temporary && /^(?:minecraft:)?(?:dirt|coarse_dirt|netherrack)$/.test(first.material))
        && ('on' in first ? first.on.length===1 : !first.shape && first.anchors.length===1)) return null;
    if(projectChest===undefined){
      const problem=this.engineering.placementIssue(steps,viewer,now);
      if(problem)return problem;
    }
    const why=site?'当前承包区 ['+site.plot.min+']至['+site.plot.max+']，只按阶段清单逐格安装，落格、材料和所有步骤需同时符合。':projectRefresh;
    const plot=this.current(viewer,now);
    if (!plot) {
      if(known&&viewer&&same(known.viewer,viewer)&&now>=known.at)
        return '千灯纪施工未受理。旧住宅授权已过期，不代表失去地块。'+why+'仅建住宅时'+refresh+' 重试不会刷新凭据。';
      const split=writes.length!==steps.length?'工程逐格 build，移动另下单。':'';
      return '千灯纪施工未受理。未核到本次落格的有效凭证。'+why+split+'仅建住宅时'+refresh;
    }
    if (projectChest!==undefined && (!point(projectChest) || !contains(plot,projectChest)))
      return '工地箱必须在本人授权的同一地块内，请更换 chest 坐标。';
    for (const step of writes) {
      const issue='blueprint' in step && step.blueprint
        ? blueprintRefusal(step,plot,design(step.blueprint))
        : inside(step,plot)?null:'请重新核对全部施工格。';
      if (issue) return '千灯纪施工未受理。建住宅请在本人住宅 '+plot.plotId+' 的 ['+plot.min+'] 至 ['+plot.max+'] 内用绝对坐标施工。'+issue+why;
    }
    return null;
  }
}
