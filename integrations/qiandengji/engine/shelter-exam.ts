import { listBlueprintCatalog, selectBlueprintCatalog, type BlueprintCatalogPlan } from 'agent-mc-world/extension';
import { knownShelterPolicy, shelterVisualPolicy, shelterVisualReady, qiandengjiServerQueriesForPlayer, shelterCertificate, untimedShelterStatus } from './server-query.ts';
import { inspectShelter, type ShelterFit } from './shelter-plan.ts';
import { examDeadline } from './rpg-progress.ts';

export type Viewer = { ownerUuid:string; worldKey:string; revision:number; connection:number };
export type RoomChoice = {key:string; version:string; missing:string[]; source:'prep'|'import'|'goal'; slot?:number};
type Fixture='bed'|'door'|'window';
type BedRule={step:'bed'|'cover'|'clearance'|'check';point?:[number,number,number]};
export type Card = { run:string|null; until:number; started:number; expires:number; phase:'preview'|'active'|'unknown'|'ready'|'filed'; version?:string; detail:boolean; placed?:number; selected?:RoomChoice; unfit?:RoomChoice;
  visual?:'waiting'|'review'|'ready'|'inspect'; roomOpen?:boolean; checks?:Partial<Record<Fixture,boolean>>; bedRule?:BedRule; gap?:ProofGap; previousGap?:Pick<ProofGap,'missing'|'until'> };
const exam='shelter_basic';
export const roomId='guild-cozy-room';
const info='先用 mc_query {"query":"guild.exam.info","arguments":["shelter_basic"]} 读题，再选图。';
const status='先用 mc_query {"query":"guild.exam.status"} 核实本人本场，再开工。';
export function record(x:unknown):x is Record<string,unknown>{
  return !!x&&typeof x==='object'&&!Array.isArray(x);
}
const scope=(v:Viewer)=>JSON.stringify([v.ownerUuid,v.worldKey,v.revision,v.connection]);

function position(value:unknown):[number,number,number]|undefined{
  if(!record(value))return;
  const {x,y,z}=value;
  if(typeof x==='number'&&typeof y==='number'&&typeof z==='number'&&[x,y,z].every(Number.isSafeInteger)
    &&Math.abs(x)<=30_000_000&&Math.abs(z)<=30_000_000&&Math.abs(y)<=2048)return [x,y,z];
}

type Cell=[number,number,number];
type Missing='bed'|'roof'|'both';
type ProofGap={missing:Missing; until:number; inner?:Cell};
const proofNames={bed:'床',roof:'屋顶',both:'床、屋顶'};

/** The server checks the nearest solid in each column. The diagnostic is
 * occupied; it is neither the construction cell nor evidence of ownership.
 * Never infer a missing placement from a partial, conflicting or stale sheet. */
function placementGap(a:Record<string,unknown>, r:Record<string,unknown>, now:number):ProofGap|undefined {
  const {placementProofs:proof,checks,missingProofs:missing,issue,visualReview:review}=r;
  if(a.type!=='status'||a.state!=='active'||a.canSubmit===true||!a.runId||!a.version||
    r.policy!==shelterVisualPolicy||r.ready!==false||r.available!==true||
    !record(checks)||checks.bed!==true||checks.roof!==true||!record(proof)||
    typeof proof.bed!=='boolean'||typeof proof.roof!=='boolean'||(proof.bed&&proof.roof)||
    !Array.isArray(r.unchecked)||r.unchecked.length||!Array.isArray(missing)||!record(issue)||
    (r.actorUuid!==undefined&&r.actorUuid!==a.subjectUuid)||(r.runId!==undefined&&r.runId!==a.runId)||
    (r.startedAt!==undefined&&r.startedAt!==a.startedAt)||
    (r.observedAt!==undefined&&(typeof r.observedAt!=='number'||!Number.isSafeInteger(r.observedAt)||
      typeof a.startedAt!=='number'||r.observedAt<a.startedAt||r.observedAt>now+5000||r.observedAt<=now-600_000))||
    (a.houseReason!==undefined&&a.houseReason!==r.reason)||
    (review!==undefined&&(!record(review)||review.status!==r.reason||
      (review.policy!==undefined&&review.policy!==r.policy))))return;
  const expected=['bed','roof'].filter(key=>proof[key]===false).map(key=>key+'_placement');
  if(missing.length!==expected.length||!expected.every(x=>missing.includes(x)))return;
  const foot=position(r.bedFoot),head=position(r.bedHead),p=position(issue);
  if(!foot||!head||!p||foot[1]!==head[1]||Math.abs(foot[0]-head[0])+Math.abs(foot[2]-head[2])!==1)return;
  const covers=[position(r.footCover),position(r.headCover)];
  const sameColumn=(b:Cell,c:Cell)=>b[0]===c[0]&&b[2]===c[2];
  const atIssue=(c:Cell|undefined)=>c&&sameColumn(p,c)&&p[1]===c[1];
  if(![foot,head].every((b,i)=>{
    const c=covers[i];
    return c&&sameColumn(b,c)&&c[1]>=b[1]+2;
  }))return;
  const until=Math.min(now,typeof r.observedAt==='number'?r.observedAt:now)+600_000;
  if(!proof.bed){
    if(r.reason!=='bed_placement_unverified'||issue.check!=='bed'||issue.observed!=='bed'||![foot,head].some(atIssue))return;
    return {missing:proof.roof?'bed':'both',until};
  }
  if(r.reason!=='roof_placement_unverified'||issue.check!=='roof'||issue.observed!=='solid'||!covers.some(atIssue))return;
  return {missing:'roof',until,...(p[1]>foot[1]+2?{inner:[p[0],foot[1]+2,p[2]] as Cell}:{})};
}

function placementCue(gap:ProofGap) {
  const next=gap.missing!=='roof'?'先核实自宅中本人有效放置的床，勿拆归属不明的床。':
    gap.inner?'只有自宅允许施工、现场为空且安全时，才考虑在内侧 ['+gap.inner.join(',')+'] 补不坠落实心顶，床上留一格空气。':
      '该列无加层余地，先核实可用的自宅床位。';
  return '床和两列屋顶实物符合，缺本人'+proofNames[gap.missing]+'放置凭证。旧记录也可能过期，不能据此判断归属。屋顶原格已占，勿叠放或拆屋。'+next+
    '变化后在同床旁查 guild.exam.status，逐列核对，再等四视图和交卷回执。';
}

/** A validator issue is a diagnostic cell, never a general build origin.
 * Only a checked column over the two adjacent bed halves can identify a repair. */
function bedRule(result:Record<string,unknown>):BedRule{
  if(result.reason==='place_complete_bed')return {step:'bed'};
  const step=result.reason==='cover_bed'?'cover':result.reason==='bed_clearance'?'clearance':'check';
  const foot=position(result.bedFoot),head=position(result.bedHead),p=position(result.issue);
  if(!foot||!head||!p||!record(result.issue)||foot[1]!==head[1]
    ||Math.abs(foot[0]-head[0])+Math.abs(foot[2]-head[2])!==1)return {step};
  const check=result.issue.check;
  const index=[foot,head].findIndex(c=>c[0]===p[0]&&c[2]===p[2]);
  if(index>=0&&((step==='clearance'&&check==='bed_clearance'&&p[1]===foot[1]+1)
    ||(step==='cover'&&check===(index===0?'foot_roof':'head_roof')&&p[1]>=foot[1]+2)))return {step,point:p};
  return {step};
}

export function activeShelter(card:Card|undefined):card is Card & {run:string} {
  return !!card && !!card.run && card.detail && card.phase==='active' && Date.now()<card.until;
}

export function shelterReadKey(card:Card|undefined,view:Viewer|undefined){
  return view && activeShelter(card) ? JSON.stringify([scope(view),card.run,card.started,card.version]) : undefined;
}

// Session-local correlation, fed only from the verified server-notice path, never from player chat.
export class ShelterExam {
  private scope?:string;
  private card?:Card;
  clear(){this.scope=undefined;this.card=undefined;}
  current(v:Viewer|undefined,now=Date.now()){
    if(!v||this.scope!==scope(v)||!this.card||now>=this.card.until)this.clear();
    return this.card;
  }
  observe(text:string,v:Viewer|undefined,user:string,now=Date.now()){
    if(!v||!text.startsWith('MC_GUILD_EXAM '))return;
    const defs=qiandengjiServerQueriesForPlayer(v.ownerUuid);
    const match=(id:string,args:string[])=>defs.find(q=>q.id===id)?.matchReply(text,args,user)?.data;
    const live=match('guild.exam.status',[]);
    const a=live??match('guild.exam.info',[exam]);
    if(!record(a))return;
    if(a.worldKey!==undefined&&a.worldKey!==v.worldKey)return;
    const prev=this.current(v,now);
    const run=typeof a.runId==='string'&&a.runId?a.runId:null;
    const started=typeof a.startedAt==='number'&&Number.isSafeInteger(a.startedAt)?a.startedAt:0;
    const expires=typeof a.expiresAt==='number'&&Number.isSafeInteger(a.expiresAt)&&a.expiresAt<8640000000000000?a.expiresAt:0;
    if(!live&&!run&&prev?.run)return;
    if(!live&&!run&&a.untimed===true)return this.clear();
    if(prev?.run&&run&&prev.run!==run&&started<prev.started)return;
    if(live&&shelterCertificate(a,now)){
      this.scope=scope(v);
      this.card={run,started,expires,phase:'filed',detail:true,until:now+600_000};
      return;
    }
    if(prev?.phase==='filed'&&run===prev.run&&started===prev.started)return;
    if(live&&(a.examId!==exam||!a.available||!['active','ready'].includes(String(a.state))))return this.clear();
    if((live||run)&&(!run||!(started>0&&started<=now&&(expires>now||untimedShelterStatus(a)))))return this.clear();
    if(!live&&a.eligibility!==(run?'in_progress':'ready'))return this.clear();
    const d=live?a.requirements:a;
    const version=typeof a.version==='string'?a.version:undefined;
    const same=prev?.run===run&&prev.started===started&&prev.version===version;
    const detail=record(d)?d.id===exam&&d.enabled!==false&&d.primitive==='contract_record'&&
      Array.isArray(d.proofs)&&d.proofs.length===1&&d.proofs[0]==='shelter'&&a.evaluationPolicy==='direct_result_v1':
      !!(same&&prev.detail&&a.evaluationPolicy===undefined);
    const result=record(a.result)?a.result:undefined;
    if(result?.policy!==undefined&&!knownShelterPolicy(result.policy))return this.clear();
    const visual=result?.policy===shelterVisualPolicy
      ? shelterVisualReady(result,started,now+5000)?'ready'
        : result.reason==='review_pending'||record(result.visualReview)&&result.visualReview.status==='review_pending'?'waiting'
        : result.ready===true||a.canSubmit===true||a.state==='ready'?'inspect':'review'
      : same&&result?.policy===undefined?prev.visual:undefined;
    const rule=result&&knownShelterPolicy(result.policy)?bedRule(result):same?prev.bedRule:undefined;
    const proof=live&&detail&&visual==='review'&&result&&
      (result.worldKey===undefined||result.worldKey===v.worldKey)?placementGap(a,result,now):undefined;
    // A later query away from the bed may lose its location. Keep only a
    // non-actionable reminder and never extend its original TTL.
    const earlier=same&&prev.detail?prev.gap??prev.previousGap:undefined;
    const previousGap=live&&detail&&visual==='review'&&a.state==='active'&&result?.reason==='place_complete_bed'
      &&record(result.checks)&&result.checks.bed===false&&Array.isArray(result.unchecked)&&result.unchecked.includes('roof')
      &&earlier&&now<earlier.until?{missing:earlier.missing,until:earlier.until}:undefined;
    const placed=result?.newStructuralBlocks;
    const checks:Card['checks']=same?{...prev.checks}:{};
    const roomOpen=!!live&&(a.houseReason==='room_open_or_over_225_cells'||result?.reason==='room_open_or_over_225_cells'
      ||record(result?.issue)&&result.issue.check==='scan_boundary');
    if(live){
      const report=record(result?.checks)?result.checks:record(a.houseChecks)?a.houseChecks:undefined;
      const missing=result?.missingProofs??a.missingProofs;
      // Without a complete bed the validator may return all-false defaults
      // before it even identifies a room. Those are not missing door/window evidence.
      const waiting=result?.reason==='place_complete_bed'||a.houseReason==='place_complete_bed'||
        (report?.bed===false&&report.door===false&&report.window===false);
      for(const name of ['bed','door','window'] as const){
        if(report?.[name]===true)checks[name]=true;
        else if(waiting&&name!=='bed')continue;
        else if(waiting||report?.[name]===false||(Array.isArray(missing)&&missing.includes(name)))checks[name]=false;
      }
    }
    if(record(d)&&!detail)return this.clear(); // A different rubric cannot be evaluated here.
    this.scope=scope(v);
    this.card={run,started,expires,version,detail,checks,roomOpen,visual,gap:proof,previousGap,bedRule:rule,selected:same&&detail&&!rule?prev.selected:undefined,
      until:Math.min(now+600_000,expires||Infinity),
      phase:!run?'preview':(!visual||visual==='ready')&&(a.state==='ready'||a.canSubmit===true||result?.ready===true)?'ready':
        live?'active':same?prev.phase:'unknown',
      placed:typeof placed==='number'&&Number.isSafeInteger(placed)&&placed>=0?placed:undefined};
  }
}

export function examCue(c:Card,now=Date.now(),local:readonly string[]=[]){
  if(now>=c.until||c.phase==='unknown')return status;
  if(c.phase==='filed')return '小屋安居｜本场床和屋顶已验，证书已入档。保留现房，无需返回、重建或重复交卷。下一段查 guild.exam.promotion。';
  const live=c.phase==='active'||c.phase==='ready';
  const head='小屋安居｜'+(live?'本场'+(c.expires?examDeadline(c.expires):'不限时')+'，勿重复报名。':'仅预选，先报名再施工。');
  if(c.visual==='waiting')return head+'等待服务端四视图复核，保留现房，不重建。结果更新后再查 guild.exam.status。';
  if(c.visual==='inspect')return head+'视觉回执不完整，保留现房，核实本场 guild.exam.status。';
  if(c.phase==='ready')return head+'核对交卷回执，待交卷不等于通过。';
  if(!c.detail)return head+info;
  if(c.phase==='active'&&c.gap&&now<c.gap.until)return head+placementCue(c.gap);
  if(c.phase==='active'&&c.previousGap&&now<c.previousGap.until)return head+'本次未定位床，上次床旁还缺本人'+proofNames[c.previousGap.missing]+
    '放置凭证。先回原床查 guild.exam.status，勿据此另造或拆屋。';
  if(c.bedRule){
    const {point,step}=c.bedRule;
    const cell=point?'['+point.join(',')+']':'';
    const action=step==='clearance'?'床已定位，检查床上方净空'+cell+'，只移开确认可拆的本人障碍，勿拆床或屋顶。':
      step==='cover'?'床已定位，在床头和床脚各留一格空气，再核对屋顶'+cell+'，仅补缺处。':
      step==='bed'?'附近未定位到完整床，先靠近自己屋内的床复验。确无床再亲手放床，屋顶尚未验。':
      '核对本人完整床、床头床脚上方各一格空气及两列屋顶。';
    return head+(c.visual?'本场还需核对四视图。':'本场只验床与屋顶。')+action+'保留现房，不重建。验收坐标不是蓝图锚点。站到床边查 guild.exam.status。';
  }
  if(c.roomOpen)return head+'服务端从床出发扫描未闭合或过大。扫描边界不是施工坐标，勿拿它当蓝图锚点。先核床位、门洞和墙体缺口，保留现房。';
  const stage=c.placed?'已计'+c.placed+'格，先查缺补漏。':live?'本人新建，旧房不算。':'';
  const materials='以现图 prep 为准。缺木种或装饰时，用 replace_material 换手边同类，换后重验并重算。';
  if(c.selected){
    const gap=c.selected.missing;
    return head+stage+'图 '+c.selected.key+(gap.length?' 待核或缺 '+gap.join('、')+'，先改或换图。':' 结构预检符合，优先复用。'+materials+'地块与施工另验。');
  }
  if(local.length)return head+stage+'本世界结构预检合格图 '+local.slice(0,2).map(k=>JSON.stringify(k)).join('、')
    +'。先 inspect 复核，选一张用 mc_blueprint prep:{key} 备料。仅本场目标可用 mc_goal.revise 显式填 blueprint 精确键、slot、expectedRevision、text、plan、reason。';
  if(c.placed)return head+stage+'按现场缺项修补，勿重复整建。';
  if(c.unfit)return head+stage+'图 '+c.unfit.key+' 待核或缺 '+c.unfit.missing.join('、')+'，先改或换图。';
  return head+stage+'核住宅地块，mc_blueprint inspect 复核并优先复用合格图，无合适图再查 catalog。'+materials;
}
function expand(p:BlueprintCatalogPlan){
  return p.layers.map(l=>l.map(r=>r.map(i=>p.palette[i])));
}
// Explicit opt-in derivative. Leave the upstream catalog, imported originals and other servers untouched.
export function roomPlan():BlueprintCatalogPlan|undefined{
  const base=selectBlueprintCatalog('cozy-cabin');
  if(!base||!('sourceSha256' in base.summary.provenance)||base.summary.provenance.sourceSha256!=='8d5dff498991d01317ba6e2f37678f2c100f89ab60276a41d453702a9ad5c64d')return;
  const p=structuredClone(base.plan);
  const put=(x:number,y:number,z:number,block:string)=>{
    if(p.palette[p.layers[y][z][x]]!=='minecraft:structure_void')return false;
    const state='minecraft:'+block;
    const slot=p.palette.indexOf(state);
    p.layers[y][z][x]=slot<0?p.palette.push(state)-1:slot;
    return true;
  };
  if(!put(4,0,0,'spruce_planks')||
     !put(4,1,1,'spruce_door[facing=south,half=lower,hinge=left,open=false,powered=false]')||
     !put(4,2,1,'spruce_door[facing=south,half=upper,hinge=left,open=false,powered=false]')||
     !put(2,1,2,'white_bed[facing=south,occupied=false,part=foot]')||
     !put(2,1,3,'white_bed[facing=south,occupied=false,part=head]'))return;
  if(inspectShelter(expand(p)).missing.length)return;
  return {...p,key:roomId,name:'带床外门小屋（改编自 BlockPrint cozy-cabin · CC0）'};
}
export function review(fit:ShelterFit){
  if(fit.missing.length)return '图纸未满足或无法确认：'+fit.missing.join('、')+'。先改图或换图，勿照图直接报验。';
  return '净场预检符合六项结构条件。室内'+fit.cells+'格，床脚相对坐标['+fit.bed+']。本场本人须新放床、外门、外窗及至少'+
    Math.max(12,Math.ceil(fit.structural/2))+'/'+fit.structural+'格结构。现场与本人施工记录仍由服务端验收。';
}
const catalogFits=new Map<string,ShelterFit>();
function grade(id:string){
  const hit=catalogFits.get(id);
  if(hit)return hit;
  const p=id===roomId?roomPlan():selectBlueprintCatalog(id)?.plan;
  if(!p)return;
  const result=inspectShelter(expand(p));
  catalogFits.set(id,result);
  return result;
}
export function choices(query?:string){
  const options=listBlueprintCatalog({query}).map(r=>r.id);
  if(grade(roomId))options.unshift(roomId);
  const suitable=options.filter(id=>grade(id)?.missing.length===0);
  const best=suitable[0];
  const reasons=options.filter(id=>!suitable.includes(id)).slice(0,query?3:1)
    .map(id=>id+' 缺或待核 '+grade(id)?.missing.join('、')).join('；');
  return '对题预选｜同室完整床、≥3×3实底、两格封墙、全屋顶、外窗和可通行外门。'+
    (best?'可选 '+suitable.join('、')+'。'+review(grade(best)!)+' 需要新图才用 mc_blueprint import_template，指定 id 和未占用的 key。':'暂无可确认的整图。')+
    (reasons?'\n'+reasons:'');
}
