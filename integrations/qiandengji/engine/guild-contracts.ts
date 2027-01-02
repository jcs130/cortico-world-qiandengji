/** One personal guild contract per live connection. A public offer, stage or
 * box deposit alone never starts or settles an attempt. Titles are private
 * matching keys only, never instructions or content for a prompt. */
import {ordinaryDonation,deliveryRequirement} from './donation.ts';
type Wire = Record<string, unknown>;
export type ContractGoal = {kind?:string|null;text:string;target?:string|null;at?:number;evidenceScope?:string;restartAttempt?:boolean};
type Contract = {
  id:string; run:string; seen:number; started?:number; deadline?:number;
  names:string[]; local?:string; session?:string;
  /** A newer negative or terminal signal can suppress a probe without granting settlement. */
  noRefresh?:boolean;
  /** For planning only. Never grants entry, building rights or completion. */
  partyObserved?:number;
};
const liveStates = new Set(['active','accepted','in_progress','paused','ready_to_claim','ready_to_turn_in','blocked']);
// A missing profession list must not hide positive evidence from the
// independent contract source. This exception is for supplies only. It
// never makes a partial journal authoritative for absence, rewards or scope.
function contractSupplyAvailable(page:Wire,counts:Wire|undefined):boolean{
  if(counts?.sourcesPending===0)return true;
  const rows=page.items as Wire[];
  if(counts?.sourcesPending!==1||page.page!==1||page.pages!==1||
     page.total!==rows.length||counts.accepted!==rows.length-1)return false;
  const unavailable=rows.filter(item=>item.journalState==='source_unavailable');
  if(unavailable.length!==1)return false;
  const row=unavailable[0]!;
  return row.readOnly===true&&row.group==='guild'&&row.sourceSystem==='native_task'&&
    row.sourceId==='unavailable'&&row.itemId==='native_task:unavailable'&&row.available!==true;
}
const validKey = (key:unknown):key is string => typeof key==='string' && /^[\w:.-]{1,100}$/u.test(key);
const recent = (time:number|undefined,now:number,ttl=120000) => time!==undefined && now>=time && now-time<=ttl;
export const guildContractReleased=(text:string)=>text==='当前没有在办的委托。'||
  /^已放弃(?:(?:公会)?委托|「[^」\r\n]+」(?:，本次进度清零；可重新接单。|。)$)/u.test(text);
// Both the status query and live contract tracking see this legacy system
// line. It has no run id, recipient or settlement, even when progress == target.
export function guildTaskProgress(text:string){
  const match=/^正在进行：([^\[\]\p{C}\p{Zl}\p{Zp}]{1,128}) \[(\d{1,9})\/([1-9]\d{0,8})\](；可交付领取)?$/u.exec(text);
  if(!match||!match[1].trim())return;
  const progress=Number(match[2]),target=Number(match[3]);
  if(progress<=target&&(!match[4]||progress===target))return {title:match[1],progress,target};
}

export function guildLifeProgress(text:string){
  const match=/^公会生活委托：[\p{L}\p{N}·]{1,40}「([^「」\p{C}\p{Zl}\p{Zp}]{1,128})」 (\d{1,9})\/([1-9]\d{0,8})$/u.exec(text);
  if(!match || !match[1].trim())return;
  const progress=Number(match[2]),target=Number(match[3]);
  if(progress<=target)return {title:match[1],progress,target};
}

const normZh=(s:string)=>s.includes('罂粟')?s.replace(/罂粟盆栽/gu,'虞美人盆栽').replace(/罂粟花?/gu,'虞美人'):s;
function names(title:unknown) {
  if(typeof title!=='string'||title.length>150)return [];
  const parts=normZh(title).split(/\s+·\s+(?:\d+\/\d+\s+)?/u);
  return parts.filter(x=>x.length>=2&&x.length<=64&&!/[\r\n]/u.test(x));
}
/** Editing the wording of a plan must not turn a server key into a label. */
const canonicalTarget=/^contract:[\w.-]{1,100}(?:[:@][\w.-]{1,100})?$/u;
const contractBinding=/^contract:[a-f0-9]{64}$/u;
export function losesContractTarget(original:ContractGoal,next:ContractGoal){
  return contractBinding.test(original.evidenceScope??'')&&canonicalTarget.test(original.target??'')
    &&next.target!==undefined&&!canonicalTarget.test(next.target??'');
}

/** Only the guild's personal contract submissions share the same admission.
 * Never fold exam, commission or party commands into this lane. */
export function submissionRef(line:string):{id?:string;run?:string;stage?:number}|undefined{
  const command=line.trim().replace(/^\/agentfriend:mycli\s+/iu,'/mycli ');
  const journal=/^\/mycli\s+journal\s+submit\s+contract:([\w.-]{1,100})(?::([\w.-]{1,100})(?::stage_([1-9]\d{0,4}))?)?(?:\s+--(?:verbose|json))*$/iu.exec(command);
  if(journal)return {id:journal[1],...(journal[2]?{run:journal[2]}:{}),...(journal[3]?{stage:Number(journal[3])}:{})};
  const guild=/^\/mycli\s+guild\s+(?:claim|submit)(?:\s+(?:contract:)?([a-z0-9_][\w.-]{0,99})(?::([\w.-]{1,100}))?)?(?:\s+--(?:verbose|json))*$/iu.exec(command);
  if(guild)return {...(guild[1]?{id:guild[1]}:{}),...(guild[2]?{run:guild[2]}:{})};
}

// Review an invented public quota, never a player's personal sale count.
// A board entry is not an accepted order. Do not infer that 2 trades mean
// 2 professions, attach a new attempt, or rewrite legacy proof in place.
const saleQuotaTitle = /^(?:公会)?村庄收购单第(?:[三四五六七八九十百]+|[3-9]|[1-9]\d+)笔$/u;
function saleName(text:string){
  // The title may be carried in a revised target with a narrowly descriptive
  // outcome. Keep opaque IDs and unrelated suffixes outside this check.
  const name=text.replace(/(?:的)?(?:实际)?成交(?:结果|成果|记录)?(?:与随身补给)?$/u,'');
  return saleQuotaTitle.test(name)?name.replace(/^公会/u,''):undefined;
}
// Old mixed slots can contain a dated log after the title. "Independently
// checked supplies" in that log is not a different quota. Limit this reading
// to two matching titles and a stale trial binding. Never infer a new owner.
function legacyQuotaTitle(g:ContractPlan,text:string){
  const target=g.target && saleName(g.target.normalize('NFKC').trim());
  if (!target || !/^trial:[a-f0-9]{64}$/u.test(g.evidenceScope??'')) return;
  const at=text.search(/[。;]\s*\d{4}-\d\d-\d\d\s+\d\d:\d\d(?:\s|$)/u);
  if(at<0) return;
  const primary=text.slice(0,at).replace(/^原目标\s*:\s*/u,'');
  if(/独立|另行|额外|单独/u.test(primary))return;
  // Explicit personal trade intent anywhere still takes precedence.
  if(/(?:个人|独立|另行|额外|单独)[^，。;、\n]{0,14}(?:买卖|买入|售出|收购单|卖出|交易|成交|第.{1,3}笔)/u.test(text))return;
  const title=quotaTitle(primary);
  return title===target?title:undefined;
}
function quotaTitle(text:string){
  const first=text.replace(/^(?:核对并补足|核对并补齐|核对|完成|交付|继续|补足|补齐|推进|收尾)/u,'').split(/[的，,:。；;\s]/u,1)[0]!;
  return saleName(first);
}
// An explicit target can survive several title edits. Use it to exclude
// incompatible evidence, never to infer ownership, acceptance or a sale.
export function hasSaleTarget(target?:string|null){
  if(!target)return false;
  const label=target.normalize('NFKC').trim();
  return /^contract:trader_supply(?::[\w.-]{1,100})?$/u.test(label)
    || /^(?:公会)?村庄收购单(?:第[一二12]笔(?:实际成交)?)?$/u.test(label)
    || !!saleName(label);
}
export function trialSaleConflict(g:ContractGoal,binding=g.evidenceScope){
  if(hasSaleTarget(g.target)&&[g.evidenceScope,binding].some(x=>/^trial:[a-f0-9]{64}$/u.test(x??'')))
    return '收购目标沿用了试炼场次，不能用进塔或清层验收交易。用 mc_goal 的 pause 暂存旧槽，按本人委托和实际成交另核。公会收购看两种不同职业，个人交易另计。';
}
export function saleQuotaIssue(g: ContractPlan) {
  if (!g.text || g.blueprint || g.siteId || g.projectId || g.structureId ||
    (g.kind && !/^(?:quest|task|goal|contract)$/u.test(g.kind)) ||
    // A revision may copy the human title into target. That is not an
    // independent server identity and cannot authorize a different quota.
    (g.target && !/^contract:trader_supply(?::[\w.-]{1,100})?$/u.test(g.target) &&
      !saleName(g.target.normalize('NFKC').trim()) && !/^(?:公会)?村庄收购单$/u.test(g.target.trim())) ||
    /私人|私单|自用|玩家|朋友|代办|非公会|\b(?:commission|vq_|pc_|tm_)/iu.test(g.text)) return;
  const text = g.text.normalize('NFKC').trim();
  // Only standalone coordinate annotations are not mentions. Any remaining
  // @, including a second addressee or malformed annotation, stays personal.
  if(text.replace(/(?<!\S)@\(-?\d{1,8},\s*-?\d{1,8},\s*-?\d{1,8}\)(?=$|[\s,;。])/gu,'').includes('@'))return;
  const legacy=legacyQuotaTitle(g,text);
  if (!legacy && (/独立|另行|额外|单独/u.test(text) || !quotaTitle(text))) return;
  const note = g.evidenceScope?.startsWith('trial:') ? '旧槽带试炼场次，不能拿来验收卖货，也不要为此再进塔。' : '';
  return note+'村庄收购单按卖给两种不同职业计，不按交易笔数。查本人在办委托与职业进度；未接单不按委托交付，个人交易另算。'
    +(legacy?'旧槽可用 mc_goal 的 pause 暂存。别把补给等独立事项写进旧验收。':'');
}

export function guildContractGoal(g:ContractGoal){
  const s=[g.kind,g.target,g.text].join(' ');
  if(/村民委托|村庄委托|玩家委托|托管委托|\bcommission\b|\b(?:pc|vq)_/u.test(s))return false;
  // A titled guild offer with explicit guild context is still an offer.
  // Do not infer a guild slot for a player's errand or a generic reward read.
  if(/(?:领取|接下|承接)\s*[「《“][^」》”\r\n]{1,64}[」》”]\s*(?:的)?委托/u.test(g.text)&&
      /公会|试炼塔|晋升.{0,16}履历/u.test(g.text))return true;
  return /\b(?:guild_)?contract\b|公会(?:生活)?委托|试炼塔?委托「/u.test(s)||
    /(?:完成|交付|交掉|接取).{0,32}委托|委托.{0,16}(?:交付|领奖|验收)/u.test(g.text);
}
// A quoted shorthand is a planning reference, never an owner/attempt ID.
// Only the same board and a bound contract can corroborate a stale reference.
export type ContractPlan = ContractGoal & {
  projectId?:string|null; blueprint?:string|null; siteId?:string|null; structureId?:string|null;
};
type Slot = ContractPlan & {slot:number;revision?:number};
// A journal title and a bare source id are references to a plan, never proof
// of an attempt. Keep private errands, build sites and other quest types out.
export function guildDraft(g:ContractPlan){
  if(g.evidenceScope||g.blueprint||g.siteId||g.projectId||g.structureId||
      g.kind&&!/^(?:quest|task|goal)$/u.test(g.kind)||
      /(?:玩家|村民|村庄|托管|私人|个人|非公会)委托|私单|@|\b(?:commission|pc_\w+|vq_\w+)\b/iu.test(g.text))return;
  const raw=/^tm_[a-z0-9_]{1,96}$/u.test(g.target??'')?g.target!:undefined;
  if(g.target&&!raw)return;
  const text=normZh(g.text.trim());
  // A repeated title around a chain index can identify a draft. Never
  // interpret that index as progress or make a partial title match.
  const stage=/^([\p{Script=Han}]{2,24})委托[ \t]+([1-9]\d{0,2})\/([1-9]\d{0,2})[ \t]+\1(?=$|[，。；：,:;])/u.exec(text);
  const title=stage&&Number(stage[2])<=Number(stage[3])?stage[1]:
    /^([\p{Script=Han}]{2,24})委托(?:推进|进度|收尾)[：:]/u.exec(text)?.[1];
  if(!title&&!(raw&&/委托|\/mycli\s+guild\s+claim\b/u.test(g.text)))return;
  const keys=new Set(g.text.match(/\btm_[a-z0-9_]+\b/gu)??[]);
  if(raw)keys.add(raw);
  return {title,keys};
}
export function draftPointsTo(g:ContractPlan,row:Pick<Contract,'id'|'names'>){
  const ref=guildDraft(g);
  return !!ref&&(!ref.title||row.names.includes(ref.title))&&
    (ref.keys.size===0||ref.keys.size===1&&ref.keys.has(row.id));
}
function quotedContract(g:ContractGoal) {
  const m=/^(?:(?:完成|交付|接取|领取|执行|承接)\s*)?(?:(?:公会(?:生活)?|试炼塔?)?委托)\s*(?:「([^」\r\n]{2,64})」|《([^》\r\n]{2,64})》|“([^”\r\n]{2,64})”)/u.exec(normZh(g.text.trim()));
  return m && (m[1]??m[2]??m[3]).trim();
}
export function unboundContractTitle(g:ContractPlan){
  if(g.target||g.evidenceScope||g.blueprint||g.siteId||g.projectId||g.structureId||
      g.kind&&!/^(?:quest|task|goal)$/u.test(g.kind)||guildContractGoal(g)||
      /玩家|村民|村庄|托管|私人|私单|\b(?:commission|contract)\b|\b(?:pc|vq)_|@/iu.test(g.text))return;
  // Also observed as "title: ...". The exact prefix must still match a
  // separately authenticated row or a unique, already-bound board slot.
  return quotedContract(g)||/^([^:：，,。；;\r\n「」《》“”]{4,64})[：:]\s*\S/u.exec(g.text.trim())?.[1].trim();
}
// Old revisions sometimes wrote the display title into target. This clue can
// only warn about duplicate plans on this board. Never use it for admission,
// identity, movement, or progress. Require the title twice and a prior binding.
export function lostContractReference(goal:ContractPlan,row:Pick<Contract,'id'|'names'>){
  const title=row.names[0];
  if(!title||title.length<4||!contractBinding.test(goal.evidenceScope??'')||
     normZh(goal.target?.trim()??'')!==title||/\btm_[a-z0-9_]+\b/iu.test(goal.text))return false;
  const label=unboundContractTitle({...goal,target:null,evidenceScope:undefined});
  return !!label&&normZh(label)===title;
}
// A platform wait can be a free-form restatement of a specific co-op
// assignment. Require one bound slot and one matching floor. This is a
// planning conflict only. It cannot grant eligibility, credit or consent.
function singleFloor(text:string){
  const floors=new Set(Array.from(text.matchAll(/第\s*(\d{1,3})\s*层/gu), m=>Number(m[1])));
  if(floors.size===1&&![...floors].includes(0))return [...floors][0];
}
export function matchingTrialWait(g:ContractPlan,others:readonly Slot[]){
  if(g.target||g.evidenceScope||g.blueprint||g.siteId||g.projectId||g.structureId||
      g.kind&&!/^(?:quest|task|goal)$/u.test(g.kind)||guildContractGoal(g))return;
  const text=g.text;
  if(!text.includes('结伴练习')||!/试炼(?:塔|场)?(?:集合)?平台/u.test(text)||
    !/(?:等|集合|到场|会合)/u.test(text)||!/组队/u.test(text)||!/(?:通关|过关)/u.test(text)||
    /(?:个人|私人|约定|另约|下一场|下次|单刷|独自|单人|非委托|不[打再要需]|玩家委托|村民|村庄|托管|\b(?:commission|contract)\b|@)/iu.test(text))return;
  const floor=singleFloor(text);
  if(!floor)return;
  const bound=others.filter(other=>other.target==='contract:tm_companion_trial'&&
    /^contract:[a-f0-9]{64}$/u.test(other.evidenceScope??'')&&other.text.includes('结伴练习')&&singleFloor(other.text)===floor);
  if(bound.length===1)return bound[0];
}
// The same contract may be named by its type or by the complete journal
// key. A scope is required even when the title happens to be unique.
export function boundVillageSale(g:ContractGoal) {
  if(!/^contract:[0-9a-f]{64}$/u.test(g.evidenceScope??''))return false;
  if(g.target)return /^contract:trader_supply(?::[\w.-]{1,100})?$/u.test(g.target);
  return /\bcontract:trader_supply(?![\w.-])/u.test(g.text)&&
    !/\b(?:vq_|pc_|tm_)\w+|\bcontract:(?!trader_supply\b)/u.test(g.text);
}

function villageSaleDuplicate(g:ContractPlan,others:readonly Slot[]){
  if(g.evidenceScope||g.blueprint||g.siteId||g.structureId||g.projectId||
     (g.kind&&!/^(?:goal|task|quest)$/u.test(g.kind)))return;
  // A merchant display name is common on an improvised draft. An unrelated
  // quest id, party obligation or separate material goal always wins.
  const text=g.text.trim();
  if(g.target&&!/^[\p{Script=Han}·]{1,24}$/u.test(g.target))return;
  if(/(?:玩家|村民|村庄|托管|私人|个人|非公会)委托|私人|私单|自用|玩家|朋友|代办|独立|另行|额外|单独|非公会|@|\b(?:commission|vq_|pc_|tm_|contract:)/iu.test(text+' '+(g.target??'')))return;
  if(!/^(?:完成|交付|继续|补足|推进|收尾)?(?:公会)?(?:村庄)?收购单第(?:[一二12])笔(?=[：:，。；,;\s]|$)/u.test(text))return;
  if(!/村庄收购单|不同职业|另一(?:个|种|位)?职业/u.test(text))return;
  const bound=others.filter(boundVillageSale);
  return bound.length===1?bound[0]:undefined;
}

// A project receipt identifies the current site. A terse title or a proposed
// reward cannot do so. Only veto duplicates; never bind an unverified draft.
type EngineeringStep={do?:string;judgment?:string|null;verify?:readonly unknown[]|null};
type EngineeringPlan=ContractPlan & {plan?: {steps:readonly EngineeringStep[]}|null};
type EngineeringSite={
  scope:string;min:readonly number[];max:readonly number[];
  worldKey:string;outputs:ReadonlyMap<string,string>;diagnosticOnly:boolean;
};
function cell(v:unknown):v is number[]{
  return Array.isArray(v)&&v.length===3&&v.every(Number.isSafeInteger);
}
function within(at:readonly number[],bounds:Pick<EngineeringSite,'min'|'max'>,margin=0){
  return at.every((v,i)=>v>=bounds.min[i]!-margin&&v<=bounds.max[i]!+margin);
}
// Read normalized probes, never raw tool arguments or free-form progress.
// An approach box can include one adjacent step. No margin for a work cell.
function circuitProbes(steps:readonly EngineeringStep[],site:EngineeringSite){
  let approach=false,work=false;
  for(const step of steps){
    if(step.verify==null)continue;
    if(!Array.isArray(step.verify))return;
    for(const probe of step.verify){
      if(probe?.source==='position'){
        const b=probe.region;
        if(!b||b.dimension!==site.worldKey||!cell(b.min)||!cell(b.max)||
            !within(b.min,site,1)||!within(b.max,site,1))return;
        let coversOutput=false;
        for(const key of site.outputs.keys()){
          const at=key.split(',').map(Number);
          if(cell(at)&&within(at,b)){coversOutput=true;break;}
        }
        if(!coversOutput)return;
        approach=true;
      }else if(probe?.source==='block'){
        if(!cell(probe.at)||!within(probe.at,site))return;
        work=true;
      }else if(probe?.source!=='inventory'&&probe?.source!=='equipment'&&probe?.source!=='status'){
        return;
      }
    }
  }
  return {paired:approach&&work};
}
export function matchingEngineeringSlot(g:EngineeringPlan,others:readonly Slot[],site:EngineeringSite){
  if(!g.plan?.steps?.length||g.evidenceScope||g.blueprint||g.siteId||g.projectId||g.structureId||
     (g.kind&&!/^(?:task|quest|goal|contract)$/u.test(g.kind)))return;
  // A paired human label such as "活塞/开关" is not an opaque project key.
  const label=/^[\p{Script=Han}·\d]{1,24}(?:[/／][\p{Script=Han}·\d]{1,16})?$/u;
  if(g.target&&(!label.test(g.target)||!/\p{Script=Han}/u.test(g.target)))return;
  const steps=g.plan.steps.map(s=>[s.do,s.judgment].join(' '));
  const draft=[g.text,g.target,...steps].join('\n').normalize('NFKC');
  if(/玩家|村民委托|村庄委托|托管|私人|朋友|私单|非公会|代办|单独|自用|@|\b(?:commission|vq_|pc_|tm_|contract:)/iu.test(draft))return;
  if(!/通断|机关|活塞|红石|拉杆|电路/u.test(draft)||
     /另建|另行|额外|邻接|另一套|独立|不(?:必|用|再)?(?:验收|领取|领奖)|无需(?:验收|领取|领奖)/u.test(draft))return;
  const probes=circuitProbes(g.plan.steps,site);
  if(!probes)return;
  const explicit=steps.some(s=>/\bguild\s+verify\b/iu.test(s))&&
    steps.some(s=>/\bguild\s+claim\b|领取奖励|交付(?:委托|第.{1,4}阶段)/iu.test(s));
  const structured=probes.paired&&/冻结布局|工地|承包|公会/u.test(draft)&&
    /验收/u.test(draft)&&/领取(?:本?阶段)?奖励|领奖|\bguild\s+claim\b/iu.test(draft);
  if(!structured&&(!explicit||site.diagnosticOnly))return;
  let anchored=structured;
  for(const match of draft.matchAll(/[(\[]\s*(-?\d{1,8})\s*,\s*(-?\d{1,8})\s*,\s*(-?\d{1,8})\s*[)\]]/gu)){
    if(!match.slice(1).every((v,i)=>Number(v)>=site.min[i]!&&Number(v)<=site.max[i]!))return;
    anchored=true;
  }
  if(!anchored||!/^contract:[a-f0-9]{64}$/u.test(site.scope))return;
  const owners=others.filter(o=>o.evidenceScope===site.scope);
  return owners.length===1?owners[0]:undefined;
}

export function matchingContractSlot(g:ContractPlan,others:readonly Slot[]){
  const sale=villageSaleDuplicate(g,others);
  if(sale)return sale;
  // An informal title may only veto a duplicate, never establish ownership,
  // activity, or success. Use a single attested owner on this board. Ordinary
  // material collection, a different order id and players' requests stay separate.
  if(!g.evidenceScope && !g.blueprint && !g.projectId && !g.siteId && !g.structureId &&
      !/玩家委托|村民委托|村庄委托|托管委托|私人委托|私单|(?:^|\s)@|\b(?:pc|vq)_/u.test([g.text,g.target].join(' '))){
    const text=normZh(g.text.trim());
    const short=/^(?:继续|完成|调试|核对|收尾|修复)?(?:公会)?([\p{Script=Han}]{3,16})委托(?:调试|收尾|施工|验收|交付|复验|修复|排障|备料|进度|[：，。\s]|$)/u.exec(text)?.[1];
    const finish=/^(?:继续|完成)?([\p{Script=Han}]{3,12})调试收尾(?=[：，。\s]|$)/u.exec(text)?.[1];
    const site=/^(?:继续|核对|调试|完成)?(?:公会门外)?([\p{Script=Han}]{3,16}示范)(?:区|单相)(?=施工|现有构件|验收|调试|收尾)/u.exec(text)?.[1];
    const ids=(row:ContractGoal)=>new Set([row.target,row.text].join(' ').match(/\btm_[a-z0-9_]+\b/gu)??[]);
    const refs=ids(g);
    const direct=refs.size===1 && /委托|交付|验收|contract:/.test(text+' '+g.target);
    if(((short||site||finish) && refs.size===0 && (!g.target||/^minecraft:[a-z0-9_./-]+$/u.test(g.target))) || direct){
      const owners=others.filter(o=>{
        if(!/^contract:[a-f0-9]{64}$/u.test(o.evidenceScope??''))return false;
        const keys=ids(o);
        if(keys.size!==1)return false;
        if(direct)return [...refs].every(id=>keys.has(id));
        const phrase=short || site || finish;
        return !!phrase && normZh(o.text.split(/[。；\n]/u)[0]!).includes(phrase);
      });
      if(owners.length===1)return owners[0];
    }
  }
  const title=unboundContractTitle(g);
  if(!title)return matchingTrialWait(g,others);
  const matches=others.filter(other=>other.evidenceScope?.startsWith('contract:')&&
    other.target?.startsWith('contract:')&&quotedContract(other)===title);
  return matches.length===1?matches[0]:undefined;
}
export function duplicateContractAdvice(goals:readonly (Slot & {
  progress?:unknown; signAnchor?:unknown; status?:string;
  plan?:{steps:readonly {state:string;blocker?:unknown;evidence?:unknown}[]};
})[]){
  const drafts=goals.filter(g=>(g.revision??1)===1&&(!g.status||g.status==='active')&&!g.progress&&!g.signAnchor&&
    g.plan?.steps.length&&g.plan.steps.every(s=>s.state==='pending'&&!s.blocker&&!s.evidence));
  for(const draft of drafts){
    const owner=matchingContractSlot(draft,goals);
    if(!owner)continue;
    const ids=drafts.filter(g=>matchingContractSlot(g,goals)===owner).map(g=>'#'+g.slot+' v1');
    return '委托原槽 #'+owner.slot+' v'+(owner.revision??1)+'。同名未绑定草稿 '+ids.join('、')+
      '。核实重复后仅对草稿用 drop:{slot,expectedRevision,reason}，保留原槽，不算交付。';
  }
}
// The journal's full taskKey pins an exact attempt. Never silently shorten
// it to the contract id, including when a title also matches the active job.
// Text can veto conflicting evidence, never establish a binding.
export function compatibleContractKeys(goal:Pick<ContractGoal,'target'|'text'>,id:string,run:string){
  const key='contract:'+id+':'+run;
  if(goal.target&&/^contract:[\w.-]+:/u.test(goal.target.trim())&&goal.target!==key)return false;
  for(const [ref] of goal.text.matchAll(/\bcontract:[\w.-]+:[\w.:-]+/gu)){
    if(ref===key)continue;
    // A submit command in the description can include its stage. Only
    // the exact parent attempt matches. target remains the unqualified key.
    const qualified=submissionRef('/mycli journal submit '+ref);
    if(!qualified?.stage||qualified.id!==id||qualified.run!==run)return false;
  }
  return true;
}
function matches(g:ContractGoal,row:Contract){
  if(!compatibleContractKeys(g,row.id,row.run))return false;
  const value=normZh([g.target,g.text].join(' '));
  const refs=Array.from(value.matchAll(/\bcontract:([\w.-]+)(?:@([\w.-]+))?|\b([\w.-]+)@([\w.-]+)/gu));
  if(refs.some(([,id,instance,key,suffix])=>{
    const run=instance??suffix;
    return (id??key)!==row.id||run&&run!==row.run&&!(run.length>=8&&row.run.startsWith(run));
  }))return false;
  if(g.at!==undefined&&row.started!==undefined&&g.at<row.started)return false;
  const title=quotedContract(g);
  if(title&&row.names.length&&!names(title).some(n=>row.names.includes(n)))return false;
  return value.split(/[^\w.-]+/u).includes(row.id)||row.names.some(n=>value.includes(n));
}
export class GuildContracts {
  private active?:Contract;
  private settled?:Contract;
  private accepted?:{at:number;names:string[]};
  private ready?:{at:number;amount:number;success?:number};
  private incomplete?:{at:number;task:string;done:number;total:number;mountain:boolean};
  private donation?:{task:string;run:string;at:number;item:string;need:number;personal?:boolean};
  private noteRequirement(row:Wire,at:number){
    const live=this.active;
    if(!live||live.run===live.local||at<live.seen||this.donation&&at<this.donation.at||
      row.taskKey!=='contract:'+live.id+':'+live.run||row.runId!==live.run)return;
    this.donation=undefined;
    if(row.blockedBy||row.storageUncertain===true||row.available===false||row.durableConfirmed===false||
       row.expiresAt!=null&&(!Number.isSafeInteger(row.expiresAt)||Number(row.expiresAt)<=at))return;
    const due=deliveryRequirement(row);
    if(due)this.donation={task:live.id,run:live.run,at,personal:true,...due};
  }
  // Status may refine an existing personal run, never create one or close it.
  deliveryStatus(v:Wire,owner:string,at:number){
    if(!this.active||!owner||v.type!=='MC_GUILD_STATUS'||v.scope!=='self'||v.actorId!==owner||
      v.subjectUuid!==undefined&&v.subjectUuid!==owner||v.queryOnly!==true||v.kind!=='adventure'||
      v.activeId!==this.active.id||this.active.noRefresh||at<this.latest||
      (v.status!=='active'&&v.status!=='ready_to_turn_in')||
      v.sessionId!==undefined&&this.active.session!==undefined&&v.sessionId!==this.active.session||
      v.observedAt!==undefined&&(!Number.isSafeInteger(v.observedAt)||Number(v.observedAt)<this.active.seen||
          Number(v.observedAt)>at+5000||at-Number(v.observedAt)>30_000))return;
    if(v.deliveryRequirement!==undefined)this.noteRequirement(v,Number(v.observedAt??at));
  }
  donationNeed(now:number){
    const row=this.current(now),d=this.donation;
    if(d&&row&&(!row.noRefresh||d.personal&&d.at===row.seen)&&row.run!==row.local&&row.id===d.task&&d.run===row.run&&recent(d.at,now))
      return {item:d.item,need:d.need};
  }
  private life?:number;
  private latest=0;
  private clearedAt?:number;

  private clearActive(confirmedAt?:number){
    this.incomplete=undefined;
    this.clearedAt=confirmedAt;
    this.donation=undefined;
    this.active=undefined;this.ready=undefined;this.life=undefined;this.accepted=undefined;
  }
  current(now:number){
    const row=this.active;
    if(row&&recent(row.seen,now)&&(!row.deadline||row.deadline>now))return row;
  }
  // A v1 status can arrive before the journal on a newly entered map. A
  // negative only suppresses redundant submissions. Never create a contract,
  // infer a run ID or refresh a reward/expiry from this short-lived signal.
  actionHold(now:number){
    const row=this.incomplete;
    if(!row||!recent(row.at,now,15_000)||this.active&&this.active.id!==row.task)return;
    const next=row.mountain
      ?'先在主世界或艾恩葛朗特的开阔自然山脊（Y≥120）落地走动，其他世界的高度不计。'
      :'先执行验收要求的动作。';
    return '未发交付：服务端动作进度 '+row.done+'/'+row.total+'。'+next+'进度未变不要重复交付。';
  }
  private noteAction(v:Wire,now:number){
    if(v.type!=='MC_MARKET_STATUS'&&v.type!=='MC_MARKET_CHECK')return;
    if(!validKey(v.task)||this.active&&v.task!==this.active.id||
       v.runId!==undefined&&(!this.active||v.runId!==this.active.run)||
       v.sessionId!==undefined&&v.sessionId!==this.active?.session||
       this.incomplete&&now<this.incomplete.at)return;
    const {progress,target}=v;
    if(typeof progress!=='number'||typeof target!=='number'||!Number.isSafeInteger(progress)||
       !Number.isSafeInteger(target)||progress<0||target<=0||progress>target)return;
    const old=this.incomplete;
    this.incomplete=undefined;
    if(this.active&&this.active.id===v.task){
      const due=ordinaryDonation(v);
      if(due)this.donation={task:v.task,run:this.active.run,at:now,...due};
      else if(v.type==='MC_MARKET_STATUS'&&v.phase!=='ready_to_submit')this.donation=undefined;
    }
    if(progress===target||v.command!=='/mycli guild status'||v.nextCommand!==v.command)return;
    const mountain=v.type==='MC_MARKET_STATUS'&&v.phase==='explore_mountain'&&
      v.remaining===target-progress&&v.ready!==true;
    const missing=v.type==='MC_MARKET_CHECK'&&v.phase==='perform_action'&&
      v.reason==='action_progress_incomplete'&&v.ready===false;
    if(mountain||missing)this.incomplete={at:now,task:v.task,done:progress,total:target,
      mountain:mountain||!!(old?.mountain&&old.task===v.task&&recent(old.at,now,15_000))};
  }
  match(goal:ContractGoal,now:number){
    const row=this.current(now);
    if(row&&matches(goal,row))return row;
  }
  /** An expired observation can justify one read, never admission or credit. */
  expiredWitness(goal:ContractGoal,now:number){
    const row=this.active;
    if(!row||row.noRefresh||!Number.isSafeInteger(now)||!Number.isSafeInteger(row.seen)
        ||now-row.seen<=120_000||now-row.seen>=30*60_000||row.seen!==this.latest
        ||row.deadline!==undefined&&now>=row.deadline||!matches(goal,row))return;
    return {id:row.id,run:row.run,seen:row.seen};
  }
  delivery(goal:ContractGoal,now:number){
    if(this.settled&&recent(this.settled.seen,now)&&matches(goal,this.settled))return this.settled;
  }
  // A local cancellation is not a server-side release. A complete, fresh
  // mine page (or explicit closure) can also disprove an obsolete binding.
  canExclude(goal:ContractGoal,now:number){
    const row=this.current(now);
    if(row)return !matches({...goal,at:undefined},row);
    return !this.active&&recent(this.clearedAt,now);
  }
  private complete(row:Contract,now:number){
    this.settled={...row,seen:now};
    this.latest=now;
    this.clearActive(now);
    return this.settled;
  }
  // The older two-stage journal uses an explicit party condition and arena
  // command but has no typed partyRequirement. Never match free-form titles.
  private legacyParty(item:Wire){
    return item.sourceId==='tm_companion_trial' && item.itemId==='contract:'+item.sourceId &&
      item.taskKey===item.itemId+':'+item.runId && item.partyRequirement===undefined &&
      item.companionEligible===undefined && item.sourceState==='active' && item.state==='active' &&
      item.phase==='active' && item.journalState==='in_progress' && item.readOnly===true && item.available!==false &&
      item.stage===1 && item.stages===2 && item.remaining===1 && item.progress===0 && item.target===1 &&
      (item.nextCommand==='/mycli arena start'||item.nextCommand==='/mycli arena status') &&
      Array.isArray(item.missingConditions) && item.missingConditions.length===1 &&
      typeof item.missingConditions[0]==='string' &&
      /^(?:还需\s*1[；;]\s*)?至少[两二2]位队员一起通关第\s*[1-6]\s*层。?(?:（[^（）\n]{1,96}）)*$/u.test(item.missingConditions[0]);
  }
  partyPlan(now:number){
    const row=this.active, seen=row?.partyObserved;
    if(!row||seen===undefined||now<seen)return;
    const expiresAt=Math.min(seen+30*60_000,row.deadline??Infinity);
    if(now<expiresAt)return {id:row.id,run:row.run,seen,expiresAt,recheckOnly:now-seen>=120_000};
  }
  private start(item:Wire,at:number,mine=false){
    if(!validKey(item.sourceId)||!validKey(item.runId)||at<this.latest)return;
    // If this newer row cannot itself bind (e.g. deadline already passed),
    // do not keep polling on the strength of the former observation.
    if(this.active)this.active.noRefresh=true;
    const deadline=item.expiresAt??item.deadlineAt;
    if(deadline!==undefined&&deadline!==null&&(!Number.isSafeInteger(deadline)||Number(deadline)<=at))return;
    if(item.acceptedAt!==undefined&&(!Number.isSafeInteger(item.acceptedAt)||Number(item.acceptedAt)>at+5000))return;
    if(item.taskKey!==undefined&&item.taskKey!=='contract:'+item.sourceId+':'+item.runId)return;
    if(this.settled?.id===item.sourceId&&this.settled.run===item.runId)return;
    const prev=this.active;
    const same=prev?.id===item.sourceId&&(prev.run===item.runId||prev.run===prev.local&&recent(prev.seen,at));
    if(!same)this.clearActive();
    this.latest=at;
    this.active={id:item.sourceId,run:item.runId,seen:at,
      noRefresh:!!item.blockedBy||[item.state,item.sourceState,item.phase,item.journalState]
        .some(state=>state!=null&&!['active','in_progress','accepted'].includes(String(state))),
      ...(mine&&this.legacyParty(item)?{partyObserved:at}:{}),
      started:Number(item.acceptedAt)||(same?prev.started:undefined),
      deadline:Number(deadline)||(same?prev.deadline:undefined),
      names:[...new Set([...(same?prev.names:[]),...names(item.title)])].slice(0,12),
      local:same?prev.local:undefined,session:validKey(item.sessionId)?item.sessionId:same?prev.session:undefined};
  }
  // This receives only validated self journal pages. Other filters and
  // incomplete pages cannot revoke a live contract just because it is absent.
  journal(v:Wire,world:string,at:number){
    if(at<this.latest||!['mine','all','guild','ready'].includes(String(v.filter)))return;
    const rows=(v.items as Wire[]).filter(r=>r.sourceSystem==='contract'&&r.group==='guild'
      &&(r.worldKey===undefined||r.worldKey===world)&&liveStates.has(String(r.journalState??r.phase??r.state))
      &&[r.phase,r.state,r.sourceState].every(x=>x===undefined||liveStates.has(String(x))));
    const counts=v.counts as Wire|undefined;
    const fullMine=v.filter==='mine'&&v.pages===1&&counts?.sourcesPending===0&&
      (v.items as Wire[]).length===counts.accepted;
    const authoritativeEmpty=fullMine&&v.scope==='self'&&v.readOnly===true&&!(v.items as Wire[]).some(r=>r.sourceSystem==='contract');
    if(rows.length>1||counts?.accepted===0&&counts.sourcesPending===0||!rows.length&&fullMine){
      this.latest=at;this.clearActive(authoritativeEmpty?at:undefined);return;
    }
    const row=rows[0];
    if(!row||row.subjectUuid!==undefined&&row.subjectUuid!==v.subjectUuid)return;
    if(row.runId!==undefined){
      const mine=v.filter==='mine'&&v.scope==='self'&&v.readOnly===true&&typeof v.subjectUuid==='string';
      this.start(row,at,fullMine&&mine);
      if(mine&&this.active&&this.active.id===row.sourceId&&this.active.run===row.runId&&this.active.seen===at){
        if(this.donation?.personal&&this.donation.at<=at)this.donation=undefined;
        if(v.storageUncertain===false&&contractSupplyAvailable(v,counts)&&row.itemId==='contract:'+row.sourceId&&
           row.readOnly===true&&[row.state,row.phase,row.sourceState,row.journalState].every(x=>x===undefined||
             ['active','accepted','in_progress','ready_to_turn_in'].includes(String(x)))&&
           (row.journalState==='in_progress'||row.journalState==='ready_to_turn_in')&&row.deliveryRequirement!==undefined)
          this.noteRequirement(row,at);
      }
      return;
    }
    // The daily guild board may attest the owner's contract without a runId.
    // Only use that shape to bind planning to a short-lived local observation.
    // It is neither a server run nor evidence of delivery or building rights.
    if(v.filter!=='mine'||v.scope!=='self'||v.readOnly!==true||!validKey(row.sourceId)||
      row.itemId!=='contract:'+row.sourceId||row.taskKey!==row.itemId||row.readOnly!==true||
      row.state!=='active'||row.sourceState!=='active'||row.phase!=='active'||row.journalState!=='in_progress'||
      row.submitCommand!=='/mycli guild claim'||row.detailsCommand!=='/mycli guild status'||
      row.expiresAt!=null||row.deadlineAt!=null||row.acceptedAt!=null||row.available===false||
      !Number.isSafeInteger(row.target)||!Number.isSafeInteger(row.progress)||Number(row.progress)<0||
      Number(row.target)<=Number(row.progress)||row.remaining!==Number(row.target)-Number(row.progress))return;
    const prev=this.active;
    if(prev?.id===row.sourceId){
      // Liveness is deliberately short; the planning key lives until a real
      // boundary (release, reaccept, empty journal, owner/world change).
      // Only a new validated mine row renews liveness. Never manufacture a
      // server settlement or prolong a confirmed run from a legacy record.
      // Do not extend a server run's lifetime from a page missing its id.
      if(prev.run===prev.local)this.latest=prev.seen=at;
      return;
    }
    this.clearActive();
    const local='journal-'+at;
    this.active={id:row.sourceId,run:local,local,names:names(row.title),seen:at};
    this.latest=at;
  }
  // A v1 life transition may omit runId. Require the exact self transition
  // immediately after the settlement and a fresh, previously observed run.
  transition(v:Wire,at:number,now:number){
    if(v.state==='active'){
      if(validKey(v.runId))this.start(v,at);
      else if(at>=this.latest){this.clearActive();this.latest=at;}
      return;
    }
    const row=this.current(now);
    if(at>=this.latest&&this.active&&v.sourceId===this.active.id&&
        (v.runId===undefined||this.active.run===v.runId)){
      delete this.active.partyObserved;
      // A late terminal may arrive after the admission TTL and so cannot
      // settle this slot. It must still cancel any deferred refresh.
      this.active.noRefresh=true;
    }
    if(!row||row.id!==v.sourceId||at<row.seen||v.runId!==undefined&&row.run!==v.runId)return;
    if(v.state==='complete'&&!v.runId&&row.run!==row.local&&recent(this.life,now,3000)&&
      Math.abs(at-now)<=5000&&(!row.session||v.sessionId===row.session)&&v.readOnly===false&&
      !v.blockedBy&&(!v.reason||v.reason==='completed')&&(!v.phase||v.phase==='complete')&&
      v.progress===undefined&&v.target===undefined&&v.rewardClaimed!==false)return this.complete(row,now);
    if(['complete','completed','failed','cancelled','expired','aborted'].includes(String(v.state))){
      this.latest=at;this.clearActive(at);
    }
  }
  // The server has a dedicated terminal now. Only retire the exact
  // in-flight contract. Reading a prior run must not affect its successor.
  settleReceipt(id:string,run:string,session:string,at:number,now:number){
    const row=this.active;
    if(row?.id!==id||row.run!==run||row.session&&row.session!==session||at<row.seen)return;
    this.latest=Math.max(this.latest,now);
    this.clearActive(now);
    return true;
  }
  notice(text:string,now:number,uuid:string,world:string){
    if(now<this.latest||text.length>4096)return;
    if(guildContractReleased(text)){
      this.latest=now;this.clearActive(now);return;
    }
    const accepted=/^已接公会委托：([^。；\n]+)[。；]/u.exec(text);
    if(accepted){
      this.latest=now;this.clearActive();this.accepted={at:now,names:names(accepted[1])};return;
    }
    const entry=this.accepted;
    const detail=/^\[委托\] ([^（）\n]+)（([a-z][a-z0-9_]{1,63})），共\d+阶段/u.exec(text);
    if(entry&&detail&&entry.names[0]===normZh(detail[1])&&recent(entry.at,now,3000)){
      // A local receipt identity, never displayed or sent as a server runId.
      const local='accept-'+entry.at;
      this.active={id:detail[2],run:local,local,started:entry.at,seen:now,names:entry.names};
      this.latest=now;this.accepted=undefined;return;
    }
    if(/^(?:阶段已交付，继续：|公会生活委托完成！|委托交付成功！)/u.test(text))this.donation=undefined;
    if(this.incomplete&&now>=this.incomplete.at){
      const progress=text.startsWith('正在进行：')?guildTaskProgress(text):undefined;
      if(/^(?:阶段已交付，继续：|公会生活委托完成！|委托交付成功！)/u.test(text)||
        progress&&progress.progress===progress.target)this.incomplete=undefined;
    }
    const row=this.active;
    if(!row&&!text.startsWith('{'))return;
    const stage=/^(?:正在进行：|阶段已交付，继续：)([^。；\n\[]+)/u.exec(text);
    const observed=stage?.[1]??guildLifeProgress(text)?.title;
    if(observed&&row){
      const title=names(observed.trim());
      if(!title[0]||row.names[0]!==title[0]){this.clearActive();return;}
      row.names=[...new Set([...row.names,...title])].slice(0,12);
      // A name alone cannot revive a timed-out attempt. A market status
      // also names the task key on the same authenticated connection.
      if(stage&&text.startsWith('阶段已交付，继续：')&&row.partyObserved!==undefined){
        delete row.partyObserved;
        this.latest=now;
      }
      if(this.current(now))this.latest=row.seen=now;
      this.ready=undefined;return;
    }
    if(this.current(now)&&/^公会生活委托完成！公会声望 \+\d+；绿宝石与小礼物已进入个人试炼箱。/u.test(text)){
      this.life=now;return;
    }
    if(this.current(now)&&/^委托交付成功！声望 \+\d+，绿宝石 ×\d+及额外奖励已存入个人试炼箱。$/u.test(text)){
      if(this.ready&&recent(this.ready.at,now,3000))this.ready.success=now;
      return;
    }
    const delivery=text.startsWith('MC_GUILD_DELIVERY ');
    if(!delivery&&!text.startsWith('{'))return;
    let v:Wire;
    try{v=JSON.parse(delivery?text.slice('MC_GUILD_DELIVERY '.length):text);}catch{return;}
    if(!v||v.schemaVersion!==1||v.subjectUuid!==undefined&&v.subjectUuid!==uuid||
       v.worldKey!==undefined&&v.worldKey!==world||v.scope!==undefined&&v.scope!=='self')return;
    if(v.playerUuid!==undefined&&v.playerUuid!==uuid)return;
    if(!delivery)this.noteAction(v,now);
    if(!row)return;
    if(!delivery&&v.type==='MC_MARKET_STATUS'&&v.task===row.id&&v.command==='/mycli guild status'&&
      Number.isSafeInteger(v.progress)&&Number.isSafeInteger(v.target)&&Number(v.target)>0&&
      (v.runId===undefined||v.runId===row.run)){
      this.latest=row.seen=now;
      if(v.progress===v.target)delete row.partyObserved;
    }
    if(!this.current(now))return;
    if(!delivery&&v.type==='MC_MARKET_CHECK'){
      this.ready=v.task===row.id&&v.ready===true&&v.phase==='ready_to_submit'&&v.reason==='ready'&&
        (v.runId===undefined||v.runId===row.run)&&
        v.command==='/mycli guild claim'&&Number.isSafeInteger(v.target)&&Number(v.target)>0&&v.progress===v.target
        ?{at:now,amount:Number(v.target)}:undefined;
      // Readiness supersedes the old prerequisite; it is not settlement.
      if(this.ready&&row.partyObserved!==undefined){
        delete row.partyObserved;
        this.latest=now;
      }
      return;
    }
    if(!delivery||!this.ready)return;
    const check=this.ready;this.ready=undefined;
    if(recent(check.at,now,3000)&&recent(check.success,now,3000)&&v.status==='success'&&v.amount===check.amount&&
      (v.task===undefined||v.task===row.id)&&(v.sourceId===undefined||v.sourceId===row.id)&&
      (v.runId===undefined||v.runId===row.run)&&validKey(v.item)&&Array.isArray(v.boxes)&&v.boxes.length&&
      v.boxes.every(b=>b&&[b.x,b.y,b.z].every(Number.isSafeInteger)))
      return this.complete(row,now);
  }
}
