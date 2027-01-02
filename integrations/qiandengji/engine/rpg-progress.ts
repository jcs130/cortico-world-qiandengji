import type {ReadPointer} from './contract-read-index.ts';
import { ContractReceipts, type Receipt, type SupplyDelivery } from './contract-receipt.ts';
import {approachPortal,checkPortalBlock,returnPortal,surveyReference} from './survey-reference.ts';
import {createHash} from 'node:crypto';
import { QIANDENGJI_SERVER_QUERIES, journalCounts, shelterCertificate, untimedShelterStatus } from './server-query.ts';
import { landAccessStatus } from './agentfriend-protection.ts';
import type { TrialSearchState } from './trial-search.ts';
import { TrialWallet } from './trial-wallet.ts';
import { GuildContracts, draftPointsTo, losesContractTarget, lostContractReference, saleQuotaIssue, hasSaleTarget, trialSaleConflict, guildContractGoal, guildDraft, unboundContractTitle, type ContractGoal } from './guild-contracts.ts';

type TrialChecklistStep={do:string;judgment?:string|null;state?:string;blocker?:unknown;evidence?:unknown};
type Goal={kind?:string|null;text:string;target?:string|null;at?:number;revisionStartedAt?:number;restartAttempt?:boolean;
  evidenceScope?:string;plan?:{steps:readonly TrialChecklistStep[]}};
type GoalFocus={goal:{slot:number;next:string};goals:readonly (Goal & {slot:number;status?:string;blockerReason?:string|null;evidenceScope?:string})[]};
type ContractSlot=ContractGoal & {plan?:{steps:readonly {do?:string;state?:string;verify?:unknown;judgment?:string|null;blocker?:unknown;dependsOn?:unknown}[]};slot:number;revision?:number;status?:string;blockerReason?:string|null;recheckHold?:boolean};
const blockedSlot=(g:ContractSlot)=>g.status==='blocked'&&!g.recheckHold&&!g.restartAttempt&&!checkPortalBlock(g)&&
  /^contract:[a-f0-9]{64}$/u.test(g.evidenceScope??'')&&guildContractGoal(g);
// After a cross-world death the sole revised slot may coexist with other
// blocked work. A current self journal is required even for a read-only hint.
function portalReview(goals:readonly ContractSlot[]){
  if (!goals.every(g=>g.status==='blocked')) return;
  const revised=goals.filter(g=>g.recheckHold);
  const g=revised[0];
  if (revised.length!==1 || !g || g.recheckHold!==true || g.restartAttempt ||
      !/^contract:[a-f0-9]{64}$/u.test(g.evidenceScope??'') ||
      !/^contract:[a-z0-9_]+[@:][\w.-]+$/u.test(g.target??'') ||
      !checkPortalBlock({...g,recheckHold:false})) return;
  return g;
}
export type GoalCheckpoint={do:string;judgment:string|null;claim:string};
const rewardReceiptSummary='已验收，奖励已记账待入箱，未核实箱格或取出。';
// The receipt request is a question, never directly admissible as evidence.
// Its answer must be derived from the bound order at the instant of registration.
export const creditPrompt='仅核本人原单记账回执';
function creditOnlyStep(action:string|undefined,criterion:string|null|undefined){
  return criterion?.trim()==='领奖回执'&&/^(?:第?阶段\s*\d+\s*通过后)?领取奖励$/u.test(action?.trim()??'');
}
function pendingCredit(goal:ContractSlot){
  const steps=goal.plan?.steps;
  if(goal.status!=='active'||!steps||steps.some(s=>s.blocker||s.dependsOn))return;
  const index=steps.findIndex(s=>s.state==='pending');
  const step=steps[index];
  if(!step||step.verify||!creditOnlyStep(step.do,step.judgment)||steps.slice(0,index).some(s=>s.state!=='verified'&&s.state!=='judged'))return;
  if(!goal.evidenceScope)return;
  const key=createHash('sha256').update(JSON.stringify([goal.evidenceScope,goal.slot,goal.revision,index])).digest('hex').slice(0,12);
  return {slot:goal.slot,step:index+1,judgment:creditPrompt+' '+key};
}
// Only discard an entire, explicitly negative clause in the actor's account.
// Do not strip substrings from claims, the registered step, or its criteria.
function isRewardDisclaimer(clause:string):boolean {
  if(/^(?:具体|实际)?(?:箱格|槽位|提取|取出|领取|入包|入箱)(?:仍|尚)?未(?:核实|核|确认)$/u.test(clause.trim()))return true;
  const negative=clause.trim().match(/^(?:奖励)?(?:尚未|并未|还未|未|没有|无法|不能)(?:核实|确认|证明)?(.+)$/u);
  return !!negative&&negative[1]!.split(/或|和|、/u).every(part=>
    /^(?:本人|实际|具体)?(?:箱格|槽位|提取|取出|领取|领到|拿到|入包|入箱)$/u.test(part.trim()));
}
// A receipt records a credit to the personal delivery queue. The registered
// action may say "claim"; it is not itself a claim of physical possession.
function requiresPhysicalReward(text:string,checkpoint?:GoalCheckpoint):boolean {
  const physical=/(?:入包|入背包|入库|到账背包|已入箱|已进箱|已落箱|已到手|已取|已领|领到|领出|领取|领了|取出|取走|提取|拿到|拿走|实收|背包新增|槽位|箱格|已发放|已到账)/u;
  const reward=/(?:领奖|领赏|奖励|奖品|报酬|绿宝石|酬劳)/u;
  const claim=checkpoint?.claim??text;
  const criterion=checkpoint?.judgment??'';
  if (!reward.test([text,criterion,claim].join(' '))) return false;
  const credited=/(?:已记账|仅记账|记入.{0,8}(?:待入箱|队列)|待入箱队列)/u.test(claim);
  const asserted=checkpoint&&credited
    ? claim.split(/[，,；;。！？!?\r\n]/u).filter(s=>!isRewardDisclaimer(s)).join('，')
    : claim;
  // Receiving the claim receipt is distinct from withdrawing its contents.
  // Only the plain workflow label can refer to a queue credit here.
  const filing=credited&&creditOnlyStep(checkpoint?.do,criterion);
  if (physical.test(asserted)||/(?:领奖|领赏|到账)/u.test(asserted)||
      physical.test(criterion.replace(/领奖回执到账/gu,''))||
      (checkpoint&&!filing&&physical.test(checkpoint.do))) return true;
  if (!/(?:领奖|领赏|到账)/u.test(text+' '+criterion))return false;
  return !checkpoint||!credited;
}
type Trial=ReturnType<TrialSearchState['facts']>;
type Row=Record<string,unknown>;
type Kind='main'|'contract'|'commission'|'dungeon'|'exam'|'village'|'trial';
type Progress={kind:Kind;id:string;runId:string|null;floor?:number;phase:string;expiresAt:number|null;liveExam?:boolean;
  journalState?:string;startedAt?:number;certificateOnly?:boolean;needsCooperation?:boolean;companionWitness?:boolean;
  progress?:number;target?:number;stage?:number;stages?:number;currentStage?:string;requiresVerification?:true;
  issuer?:boolean;participant?:boolean;unavailable?:boolean;acceptedAt?:number;canSubmit?:boolean;remainingMobs?:number;missingProofs?:string[];
  observedAt:number;blockedBy:string|null;next:string|null;reward:string;verified:boolean};
const obj=(v:unknown):v is Row=>!!v && typeof v==='object' && !Array.isArray(v);
const id=(v:unknown)=>typeof v==='string'&&/^[\w:.-]{1,100}$/u.test(v)?v:null;
const time=(n:unknown)=>Number.isSafeInteger(n)&&Number(n)>0&&Number(n)<8640000000000000?Number(n):null;
const cmd=(s:unknown)=>typeof s==='string'&&/^\/mycli [\w .:-]{1,112}$/u.test(s)?s:null;
const count=(n:unknown)=>Number.isSafeInteger(n)&&Number(n)>=0?Number(n):undefined;
const kindOf=(v:unknown):Kind|undefined=>v==='assessment'?'exam':v==='contract'||v==='commission'||v==='dungeon'?v:
  v==='story'||v==='mainline'||v==='main'?'main':undefined;
const inactive=new Set(['expired','interrupted','failed','lost','aborted','unavailable','cancelled','not_started','history']);
// Stable across fact refreshes. The deadline belongs to the receipt, not the card TTL.
const examClock=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',month:'2-digit',day:'2-digit',
  hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
export const examDeadline=(expiresAt:number)=>'截止 '+examClock.format(expiresAt)+'（北京时间）';
/** Keep only typed server values. Never project freeform titles, author names or arbitrary player instructions. */
function counters(r:Row,kind:Kind):Partial<Progress>{
  const result:Partial<Progress>={};
  for(const field of ['progress','target','stage','remainingMobs'] as const){
    const value=count(r[field]);
    if(value!==undefined)result[field]=value;
  }
  if(Array.isArray(r.stages)){
    const current=r.stages.filter(stage=>obj(stage)&&stage.current===true);
    if(current.length===1&&id(current[0].id))result.currentStage=current[0].id;
    result.stages=r.stages.length;
  }else if(count(r.stages)!==undefined)result.stages=Number(r.stages);
  if(kind==='commission'&&r.nextAction==='本人发布的托管委托，等待接单者实际交付')result.issuer=true;
  if(time(r.acceptedAt))result.acceptedAt=Number(r.acceptedAt);
  if(r.participant===true)result.participant=true;
  if(typeof r.canSubmit==='boolean')result.canSubmit=r.canSubmit;
  if(kind==='contract'&&r.requiresVerification===true)result.requiresVerification=true;
  if(Array.isArray(r.missingProofs))result.missingProofs=r.missingProofs.filter(x=>!!id(x)).slice(0,8);
  return result;
}
function reward(r:Row){
  return r.rewardClaimed===true?'claimed':r.rewardClaimed===false?'unclaimed':id(r.rewardStatus)??'unknown';
}
// A social intention is a local judgment. A number in “约好从第 1 层开始”
// does not itself assert admission, a floor clear or a successful contract.
// Do not exempt a compound step, a higher-level result, or a bare “OK”.
function planningConversationOnly(checkpoint:GoalCheckpoint){
  if(!/(?:邀约|商量|询问|约定|约好|征询|意向|确认.{0,8}(?:同行|结伴|意愿))/u.test(checkpoint.do))return false;
  const words=[checkpoint.do,checkpoint.judgment,checkpoint.claim].filter(Boolean).join(' ');
  if(/交付|交卷|验收|委托|凭证|证书|奖励|过关|通关|打通|完成|领取|领奖|通过|结算|达成|已过|清场|清怪|击杀|击败|成功|获胜|入场|进场|参赛|同场|同队|已组队|加入队伍|已入|已到|到达|进入|开场|开打|开局|(?:已到|已经在|正在|开始了).{0,6}(?:层|试炼)|\b(?:floor|floorCleared|runId|party_clear|joined|participant|canStart|verified|passed|completed|cleared|win|rescue|reward)\b/iu.test(words))return false;
  // Admit only the proposed starting point in a conversation, not “到第 N 层”.
  const withoutPlan=words.replace(/(?:从|由)\s*第?\s*[0-9一二三四五六七八九十]+\s*层\s*(?:起步|开始|起|打|练)/gu,'');
  if(/[0-9一二三四五六七八九十]\s*层/u.test(withoutPlan))return false;
  return /(?:答应|同意|约好|约定|已回复|回复说|表示愿意|婉拒|拒绝|不愿意|没有答复|尚未回复)/u.test(checkpoint.claim);
}
// A readiness assertion is narrower than preparing equipment, asking whether
// entry is available, or just mentioning a later start in the goal title.
function assertsTrialReady(text:string|null){
  return text?.split(/[，,。；;\n]/u).some(clause=>{
    if(/是否|能否|可否|是不是|[?？]|吗|如果|假如|若|还是\s*false|不要求|无需|询问/iu.test(clause))return false;
    return /\bcanStart\b["']?\s*(?:[:：=]+|为)\s*true\b/iu.test(clause)||
      /(?<![不未无非])可(?:以)?(?:开场|入场|进入(?:试炼塔?)?)(?=$|[\s、！!]|且|并)/u.test(clause.trim());
  })??false;
}
export function attemptScope(world:string,kind:Kind,key:string,run:string){
  return kind+':'+createHash('sha256').update(JSON.stringify([world,kind,key,run])).digest('hex');
}
// Keep full identifiers for matching. Do not render a numeric UUID head as a location.
function displayAttempt(run:string,limit?:number) {
  return /^\d{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/iu.test(run)
    ? '编号…'+run.slice(-6)+'（非坐标）' : '@'+run.slice(0,limit);
}
const guildExamTarget=(goal:Goal)=>/^guild\.exam\.[a-z][a-z0-9_-]{0,63}$/u.test(goal.target?.trim()??'');
const cooperationGoal=(goal:Goal)=>/守约协作(?:证书|考试|实操)/u.test(goal.text);
const cooperationHint='本场考证，晋级另核。服务端还缺协作凭证，开考后任选一项：真实救起倒地队友，或与另一名参赛玩家同层存活通关。伙伴可同行，不计入玩家数。开场前核对队伍，勿反复单刷。普通副本结算不能抵扣，完成后查 guild.exam.status，待 ready 再交卷。';
function teamworkHint(row:Progress){
  if(row.companionWitness===undefined)return cooperationHint;
  return '本场考证，晋级另核。'+(row.companionWitness?'已见伙伴参战，须共同留到清场。':'伙伴仅随行不算。')
    +'可与队友同层通关，或本人伙伴实际参战并留到试炼清层或遗迹同室清敌，也可真实救起队友。'
    +'未获凭证换队友，无人先做别的。查 guild.exam.status，ready 才交卷。';
}
function companionRoute(r:Row){
  return r.reason==='awaiting_team_clear'&&r.certificateState==='awaiting_team_clear'&&
    r.certificateIssuedThisRun===false&&typeof r.companionCombatWitnessed==='boolean';
}
function awaitingCooperation(r:Row){
  const d=r.requirements;
  return r.examId==='cooperation_basic'&&r.purpose==='certificate'&&r.evaluationPolicy==='two_track_v1'
    &&r.state==='active'&&r.canSubmit===false&&(r.reason==='awaiting_contract'||companionRoute(r))
    &&obj(d)&&d.id===r.examId&&d.enabled===true&&d.allProofs===false
    &&Array.isArray(d.proofs)&&d.proofs.length===2&&d.proofs.includes('rescue')&&d.proofs.includes('party_clear')
    &&Array.isArray(r.practiceProofs)&&r.practiceProofs.length===0
    &&Array.isArray(r.missingPracticeProofs)&&r.missingPracticeProofs.includes('rescue')&&r.missingPracticeProofs.includes('party_clear');
}
// Local preparation has no server run. Opt in only for a narrowly scoped,
// unbound checklist. An entry, team or result claim still needs server proof.
function localTrialChecklist(goal:Goal){
  if(goal.kind||goal.target||goal.restartAttempt||goal.evidenceScope)return;
  if(!/^试炼塔(?:开场前|入场前|开战前|出发前|战前)(?:整备|准备|检查|补给)(?:[：:，, ](?:检查|确认|核对|准备|装备|护甲|武器|补给|技能|背包|食物|口粮|药水|箭矢|耐久|整理|和|与|及|[、，, ])+)?[。.]?$/u.test(goal.text.trim()))return;
  const steps=goal.plan?.steps;
  if(!steps?.length)return;
  for(const step of steps){
    if(!/装备|护甲|武器|补给|技能|背包|食物|口粮|药水|箭矢|耐久/u.test(step.do))return;
    const note=obj(step.evidence)?step.evidence.note:undefined;
    const claim=[step.do,step.judgment,note].join(' ');
    if(assertsTrialReady(claim)||/试炼|开场|开战|入场|进塔|参赛|层|通过|通关|清场|过关|击杀|击败|奖励|领奖|领取|同场|救起|队友|组队|协作|凭证|考试|委托|交付|验收|trial|canStart|participant|runId|floor|reward|cleared/iu.test(claim))return;
  }
  return steps;
}
// A plan can have a local title and no bound run. A typed read / arrival
// step still cannot attest a later room result, even when a previous run won.
// Check only the registered step, never commands or labels in the reply.
function dungeonCheckpointIssue(step:GoalCheckpoint){
  const proof=step.judgment?.trim();
  const read=proof==='server_read'&&/\bdungeon(?:\.|\s+)info\b/u.test(step.do);
  const arrival=(proof==='reach'||proof==='reach_receipt')&&/\bdungeon(?:\.|\s+)travel\b/u.test(step.do);
  if(!read&&!arrival)return;
  // Leave combined objectives to the regular attempt and delivery checks.
  if(/清场|清怪|清完|通关|击败|打通|击杀|领取|领奖|结算/u.test(step.do))return;
  const result=step.claim.split(/[，,。！；;\n]/u).some(part=>{
    if(/未|没有|没能|没清|不代表|不等于|不算|并非|不是|尚无|待确认|待核|能否|是否|若|如果|假如|模拟|举例|上次|上场|历史|前一场|[?？]/u.test(part))return false;
    return /(?:已经?|刚刚?|全部)(?:完成)?(?:清场|通关|清完|击败|清理完|结算|领奖|领取奖励)|(?:通关|清场|结算|清理)完(?:成|毕)|(?:全场通关|全室清空|(?:剩余|余)怪\s*(?:为|[=:：])?\s*0(?!\d))/u.test(part);
  });
  if(!result)return;
  return (read?'本步只登记地下城资料读数':'本步只登记传送或到达入口')+
    '。请去掉清场、通关或领奖断言，按原步骤重填；战果在对应战斗步骤核对本场回执，查询或到场本身不能证明。';
}
// A dungeon run and a guild delivery have independent identities. Inspect
// the registered step as well as the free-form claim, including older plans
// whose title never mentioned a contract. An inquiry alone isn't a delivery.
function claimsDungeonDelivery(text:string|undefined|null){
  return (text??'').split(/[，。；;\n]/u).some(part=>{
    if(/(?:查|核实|确认|检查).{0,6}(?:有无|是否|能否|有没有|可否)|未(?:接|交)|无需|不必|没有接/u.test(part))return false;
    return /(?:交付|提交|完成|交了|交完)(?:了|本次|该|这个|本场|当前|遗迹|的|\s)*(?:副本|地下城|地牢)(?:的|\s)*委托|(?:副本|地下城|地牢)(?:的|\s)*委托(?:已|已被|已成功|\s)*(?:交付|提交|完成)/u.test(part);
  });
}
// Natural practice titles often omit the tower suffix. Require a tower-specific
// intent, not a substring of a vanilla trial chamber, key, spawner or errand.
function towerPractice(text:string){
  const title=text.replace(/(?:非|不(?:是|含|包括|包含)|排除)\s*试炼|试炼(?:密室|钥匙|刷怪笼|之地)/gu,'');
  return /(?:单人|单刷|独自|普通(?:难度)?|末日(?:难度)?|冲层|清层|通关|挑战)\s*试炼|试炼\s*(?:单人练习|单刷|冲层|清层|第\s*[一二三四五六七八九十\d]+\s*层)/u.test(title);
}
// The title/target can use the tower as a wayfinding landmark. Only this
// narrow, unbound route case is local. Notes may describe the entrance and
// a lack of participation, but cannot waive a real tower objective or claim.
function towerLandmarkOnly(goal:Goal,title:string,claims:readonly string[]){
  if(goal.kind||goal.evidenceScope||goal.restartAttempt)return false;
  const route=[goal.target,title].join(' ');
  // A storage location is not participation. Erase only the literal object
  // name, not another tower reference, a typed target or a progress claim.
  const storage=/试炼塔(?:的)?(?:个人|共享|公共)?(?:储物|物资|补给|材料)?箱子?/gu;
  const located=title.replace(storage,'储物箱');
  if(located===title&&!/返程|回程|回家|返回|回到|回营|落脚|路线|通路|路标/u.test(route))return false;
  const rest=[goal.target,located].join(' ').replace(/试炼塔(?:入口|门口)?方向|(?:从|由|自|经)试炼塔(?:入口|门口)/gu,'');
  if(/试炼塔|trial_tower/iu.test(rest))return false;
  const parts=[rest,...claims];
  for(const step of goal.plan?.steps??[]){
    const note=obj(step.evidence)?step.evidence.note:undefined;
    parts.push(step.do,step.judgment??'',typeof note==='string'?note:'');
  }
  return parts.every(p=>{
    const s=p.replace(/未(?:继续|实际)?(?:参赛|开场|入场)/gu,'');
    return !assertsTrialReady(s)&&!trialRewardClaim(s)&&!towerPractice(s)
      &&!/进塔|入塔|登塔|爬塔|打塔|开塔|上塔|冲塔|开场|开战|入场|参赛|挑战|组队|同场|协作|救起|层|清场|通关|过关|击杀|击败|领奖|奖励|凭证|trial|arena|canStart|participant|runId|floor|reward/iu.test(s)
      &&!/(?:参加|参与|完成|通过|打完|进入|开始|赢得|拿下).{0,4}试炼|试炼(?:塔)?.{0,4}(?:已过|成功|胜利|通过|完成)/u.test(s);
  });
}
function goalKind(goal:Goal,claims:readonly string[]=[]):Kind|undefined{
  const value=[goal.kind,goal.target,goal.text].join(' ');
  // A trial can be a condition of a contract. A floor receipt is never
  // evidence that the contract was accepted, delivered or rewarded.
  if(guildContractGoal(goal))return 'contract';
  // "副本探险（非试炼塔）" excludes the tower. Only remove explicit
  // exclusions in prose, never a typed target or a failed tower objective.
  const included=goal.text.replace(/(?:非|不(?:是|含|包括|包含)|排除)\s*(?:试炼塔|trial_tower\b)/gu,'');
  if(/trial_tower|试炼塔/.test([goal.kind,goal.target,included].join(' '))
    &&!towerLandmarkOnly(goal,included,claims))return 'trial';
  // A hyphenated design key is not an assessment. A postmortem without an
  // acceptance claim has its own local completion criteria.
  if(guildExamTarget(goal)||/公会(?:晋升|晋级)?(?:实操)?考试|公会实操|晋级考|(?<![\w.-])(?:exam|assessment)(?![\w.-])/iu.test(value)){
    if(/失败复盘|记录失败原因/u.test(goal.text)&&!/通过|验收|领奖|完成|晋升成功|及格|合格/u.test(goal.text)
      && !/^(?:exam|assessment)$/u.test(goal.kind??''))return;
    return 'exam';
  }
  if(/村民委托|村庄委托|\bvq_/.test(value))return 'village';
  if(/玩家委托|托管委托|\bcommission\b|\bpc_[a-z0-9]+\b/.test(value))return 'commission';
  if(/(?:打通|通关|完成|打完).{0,12}副本|副本.{0,24}(?:打通|通关|领奖|领取奖励)|\bdungeon\b/.test(value))return 'dungeon';
  if(goal.kind==='trial'||goal.evidenceScope?.startsWith('trial:'))return 'trial';
  if(/主线任务|主线第|\bmainline\b|\bstory:|\bact\d+_/.test(value))return 'main';
  if(towerPractice(included))return 'trial';
}

// Native task labels are not interchangeable even when two chains both
// involve placing blocks. Do not infer identity from a slot number, a generic
// shortage, or an explanatory aside about another task.
type BoundSlot=ContractGoal & {plan?:{steps:readonly {do:string;judgment?:string|null}[]}};
function primaryShelterCheck(text:string){
  const lead=text.trim().replace(/^(?:\d{4}[-/]\d\d[-/]\d\d\s*)?(?:\d\d:\d\d(?::\d\d)?\s*)?/u,'');
  return /^(?:小屋安居(?:实操)?考试|公会(?:小屋安居|安居小屋)考试|(?:guild[.:])?exam[.:]shelter_basic\b)/iu.test(lead)||
    /^(?:小屋安居|小屋考试).{0,40}(?:考试仍缺|awaiting_structure|本人放置)/u.test(lead);
}
export function foreignGuildEvidence(g:BoundSlot,text:unknown){
  if(typeof text!=='string'||!g.evidenceScope||!/^contract:[a-f0-9]{64}$/u.test(g.evidenceScope)||!guildContractGoal(g))return;
  const ids=(s:string)=>new Set(s.match(/\b(?:tm|db)_[a-z0-9_]+\b/gu));
  const keys=ids([g.target,g.text].join(' '));
  if(keys.size!==1)return;
  const [own]=keys,mentioned=ids(text);
  if(mentioned.has(own)||/作为(?:本单|原单|委托)前置|(?:本单|原单|本委托)(?:要求|依赖|需要)/u.test(text))return;
  const definition=[g.text,g.target,...(g.plan?.steps??[]).flatMap(s=>[s.do,s.judgment])].join(' ');
  if(primaryShelterCheck(text)&&!/小屋安居|小屋考试|安居小屋|shelter_basic|awaiting_structure|公会考试/u.test(definition))
    return {key:own,subject:'shelter' as const,hint:'小屋安居考试与此委托分开。查 mc_query guild.exam.status，续考试原槽；没有原槽时单独登记，勿覆盖委托。'};
  if(mentioned.size===1&&/^(?:本人|公会|当前|原单|委托|任务|\s)*(?:contract[:：])?(?:tm|db)_/iu.test(text)&&
      !ids(definition).has([...mentioned][0]))
    return {key:own,subject:'order' as const,hint:'这是另一张委托。查本人任务日志与 mc_goal，按完整编号找原槽。'};
}

// A string in a judgment can require a stronger check, never supply proof.
// Re-read earlier judgments at closure so a restored self-assessment cannot
// stand in for receiving a reward. Distinguish inquiries and negatives.
function trialRewardClaim(text:string){
  return text.split(/[，,。；;\n]/u).some(part=>{
    const words=part.replace(/(?:未|尚未|没有|无需|能否|是否)(?:领取|领到|获得|新增|发放)(?:本层|本次)?(?:奖励|金币)|(?:奖励|金币)(?:未到账|未发放|未领取|是否到账)/gu,'');
    return /领奖|领赏|(?:领取|已领|领到|收到|获得|拿到|发放|已发|存入|入账).{0,10}(?:奖励|金币)|(?:奖励|金币).{0,10}(?:已领|领取成功|领到|到账|发放|已发|发进|入账|入箱|存进|存入|到手)|\b(?:rewardClaimed|credited|coinsConfirmed)\s*[:=]\s*true\b/iu.test(words);
  });
}
const rewardIssue='未确认奖励领取。通关与入账分开核对。daily_limit 表示该层没有新增奖励。金币只按本人同场同层结算记「第N层金币到账M枚」，不证明物品入箱，勿重打或重领。';
function requestedTrialDifficulty(title:string){
  // Respect an explicit change of plan. A prior difficulty isn't the new one.
  const current=title.split(/改为|改成|切换到/u).pop()!;
  if(/普通(?:难度)?试炼/u.test(current))return 'normal';
  if(/末日(?:难度)?试炼/u.test(current))return 'apocalypse';
}

// The plan and the receipt can spell the same floor differently. Convert
// only explicit floor ordinals, never quantities or unrelated goal text.
function trialOrdinals(value:string){
  const digits='零一二三四五六七八九';
  return value.replace(/第\s*(十[一二三四五六七八九]?|[一二三四五六七八九])\s*层/gu,(_match,n:string)=>
    '第'+(n.startsWith('十')?10+digits.indexOf(n.slice(1)):digits.indexOf(n))+'层');
}
const staleDungeonTarget=(goal:Goal)=>/^dungeon:/u.test(goal.target?.trim()??'');
const trialRevision='mc_goal revise 带 slot、expectedRevision、text、target:"trial_tower"、完整 plan、reason';
const floorPlan='plan 每层单列 {do,judgment}，到达与清场分开，清场须有同场该层 floorCleared=true。'
  +'milestone.step 用步骤 ID（不带 #）或序号，查询回执写入 judgment，省略 evidenceId。';
function trialRepair(world:string,goal:Goal,binding:string|undefined,row?:Progress){
  if(binding&&!binding.startsWith('trial:'))return '原槽绑定其他任务，不能改作试炼。先查 mc_goal 与 mc_query trial.status，保留原任务，核实本场是否已登记。';
  const changed=binding&&row?.runId&&binding!==attemptScope(world,'trial','trial_tower',row.runId);
  const wrong=staleDungeonTarget(goal);
  if(!changed&&!wrong)return;
  const reason=(changed?'场次已变更。':'')+(wrong?'试炼目标仍指向普通副本。':'');
  const check='先查 mc_query trial.status 核对本人场次。';
  if(!row||!['active','floor_clear'].includes(row.phase))
    return reason+check+'未确认本人参赛中，先补给或组队，勿沿用旧场成绩。';
  return reason+check+'确认本人参赛中后用 '+trialRevision
    +(changed?' 和 restartAttempt:true，旧场进度不继承':'')+'。'+floorPlan;
}

// A standing story stage in the journal is not a direction to abandon
// the board's current step. Keep scoped evidence and its command intact.
function nextCue(r:Progress,rows:Progress[],focus?:GoalFocus){
  const next=' 下一步 '+(r.next??'journal');
  if(!focus?.goal.next||r.kind!=='main'||r.phase!=='active'||!r.currentStage||!r.next
    ||r.runId||r.participant||r.acceptedAt||r.verified||r.expiresAt||r.blockedBy||r.canSubmit
    ||r.reward!=='unknown'||(r.journalState&&r.journalState!=='in_progress'))return next;
  const current=focus.goals.find(g=>g.slot===focus.goal.slot);
  if(!current||current.status==='blocked'||current.status==='paused')return next;
  const dungeon=r.next.match(/^\/mycli dungeon (?:info|status) ([\w.-]+)$/u)?.[1];
  const keys=new Set([r.id,'story:'+r.id,'main:'+r.id,r.currentStage,...(dungeon?[dungeon]:[])]);
  const matches=(text:string)=>text.split(/[^a-zA-Z0-9_.:-]+/u).some(token=>keys.has(token));
  if(goalKind(current)==='main'||matches([current.target,current.text,focus.goal.next].join(' '))
    ||rows.some(v=>v.runId&&!inactive.has(v.phase)&&!v.verified&&
      (v.kind==='trial'||(v.kind==='dungeon'&&(!dungeon||v.id===dungeon)))))return next;
  const blocked=focus.goals.find(g=>g.status==='blocked'&&matches([g.target,g.text,g.blockerReason].join(' ')));
  return ' 可选线索 '+r.next+(blocked?'；#'+blocked.slot+' 受阻，查 mc_query journal ["story"] 复核':'');
}

/** Receives only trusted server notices, scoped to one live connection and actual world.
 * Do not infer a claim, promotion, construction right or acceptance from a goal string. */
export class RpgProgress {
  private records=new Map<string,Progress>();
  private contracts=new GuildContracts();
  // Cleared floors are historical evidence. Never project a past room as
  // currently occupied, or infer earlier clears from the current floor.
  private wallet=new TrialWallet();
  private trialProof?:{scope:string;revision:number;reached:number;at:number;cleared:Map<number,number>;
    coins:Map<number,{amount:number;at:number}>;settled?:boolean;win?:Progress};
  // An arena teleport clears room state. A matching personal settlement is
  // still usable by its *already bound* goal, never for a new attempt.
  private settleTrial(text:string,username:string,now:number){
    const proof=this.trialProof;
    if(!proof||proof.settled||now<proof.at||now-proof.at>=600000)return;
    let v:unknown;
    try{v=JSON.parse(text.slice('MC_TRIAL_RESULT '.length));}catch{return;}
    if(!obj(v)||v.schemaVersion!==1||v.activityType!=='trial_tower'||v.recipient!==username||
      v.worldKey!==undefined&&v.worldKey!==this.world||typeof v.run!=='string'||
      attemptScope(this.world,'trial','trial_tower',v.run)!==proof.scope||
      !Number.isSafeInteger(v.revision)||Number(v.revision)<=proof.revision||
      !Number.isSafeInteger(v.floor)||Number(v.floor)<proof.reached||Number(v.floor)>256)return;
    if(!(v.status==='completed'&&['won','lost','aborted'].includes(String(v.outcome))
      ||v.status==='cancelled'&&v.outcome==='failed'))return;
    proof.settled=true;
    if(v.status==='completed'&&v.outcome==='won'&&v.reason==='cleared'){
      proof.win={kind:'trial',id:'trial_tower',runId:v.run,floor:Number(v.floor),phase:'won',
        expiresAt:null,observedAt:now,blockedBy:null,next:null,reward:'unknown',verified:true};
    }
  }
  noteTrialFloor(sample:Trial){
    if(!this.world||!this.subject||!('run' in sample)||!sample.fresh||!sample.active||!sample.participant||
      !sample.run||sample.revision===null||sample.floor<1||sample.floor>256||
      sample.worldKey&&sample.worldKey!==this.world||
      !['MC_TRIAL_STATE','MC_DUNGEON status'].includes(sample.source))return;
    const scope=attemptScope(this.world,'trial','trial_tower',sample.run);
    const old=this.trialProof;
    if(old&&(old.at>sample.observedAtMs||old.scope===scope&&(old.settled||old.revision>sample.revision)))return;
    const cleared=old?.scope===scope?old.cleared:new Map<number,number>();
    const coins=old?.scope===scope?old.coins:new Map<number,{amount:number;at:number}>();
    if(sample.floorCleared&&sample.remainingMobs===0){
      cleared.set(sample.floor,sample.observedAtMs);
      const payment=this.wallet.confirm(sample.run,sample.floor,sample.revision,sample.observedAtMs);
      if(payment)coins.set(sample.floor,payment);
    }else if(sample.remainingMobs!==null&&sample.remainingMobs>0){
      cleared.delete(sample.floor);
      coins.delete(sample.floor);
    }
    this.trialProof={scope,revision:sample.revision,reached:sample.floor,at:sample.observedAtMs,cleared,coins};
  }
  // Only a coin-only checkpoint can use this evidence. In particular, do not
  // consume a wallet line as approval for an item, team, kill, or full run.
  private paidCheckpoint(goal:Goal,binding:string|undefined,step:GoalCheckpoint,now:number){
    const proof=this.trialProof;
    if(!proof||proof.scope!==binding||goal.at===undefined)return false;
    const claim=/^第\s*([1-9]\d{0,2})\s*层\s*(?:本人)?(?:金币(?:到账|入账)\s*([1-9]\d{0,8})\s*枚|(?:收到|获得)了?\s*([1-9]\d{0,8})\s*枚?金币)[。.]?$/u.exec(trialOrdinals(step.claim.trim()));
    if(!claim)return false;
    const floor=Number(claim[1]),amount=Number(claim[2]??claim[3]),receipt=proof.coins.get(floor);
    const since=Math.max(goal.at,goal.revisionStartedAt??0);
    if(!receipt||receipt.at<since||receipt.at>now||now-receipt.at>=600000||receipt.amount!==amount)return false;
    return [step.do,step.judgment].every(v=>!v||/^(?:核对|确认|查验)?(?:本人)?(?:第\s*\d+\s*层)?金币(?:到账|入账|回执|结算)(?:\s*\d+\s*枚)?[。.]?$/u.test(v)
      &&Number(v.match(/第\s*(\d+)/u)?.[1]??floor)===floor&&Number(v.match(/(\d+)\s*枚/u)?.[1]??amount)===amount);
  }
  // Point to a pending checkpoint only when the same admission path would
  // accept the scoped floor receipt. Never advance a goal or credit loot here.
  trialCheckpointReminder(goals:readonly (Goal&{slot:number;evidenceScope?:string;status?:string;
    plan?:{steps:readonly {state:string;do:string;judgment:string|null}[]}})[],trial:Trial,now=Date.now()){
    const proof=this.trialProof;
    if(!proof?.cleared.size)return;
    for(const goal of goals){
      if(goal.evidenceScope!==proof.scope||goalKind(goal)!=='trial'||goal.status&&goal.status!=='active')continue;
      const steps=goal.plan?.steps;
      if(!steps)continue;
      const i=steps.findIndex(s=>s.state==='pending');
      if(i<0)continue;
      const step=steps[i];
      if(!step.judgment)continue;
      const check=trialOrdinals(step.do+' '+step.judgment);
      if(!/清场|清完|清怪|通关|清第|过关|打通|floorCleared/iu.test(check)||
         /组队|协作|同行|同场|队友|佣兵|公会|委托|证书|领取|奖励|金币|补刀|击杀|亲手|独自|战利品|无伤|限定|限时/u.test(goal.text+check))continue;
      const floor=Number(check.match(/(?:第|清)\s*(\d+)\s*层|\bfloor\s*[:=]+\s*(\d+)/iu)?.slice(1).find(Boolean));
      const at=proof.cleared.get(floor);
      if(at===undefined||now<at||now-at>=600000||goal.at===undefined||goal.at>at)continue;
      const claim='第'+floor+'层本人在场，清场已核实';
      if(this.rejection(goal,'milestone',trial,step.do+' '+claim,proof.scope,now,
        {do:step.do,judgment:step.judgment,claim}))continue;
      return '目标 #'+goal.slot+' 步骤 '+(i+1)+' 有同场回执。'+claim+'。可按此登记 milestone；不证明谁补刀、领奖或组队。';
    }
  }
  private subject?:string;
  private survey?:{scope:string;seen:number;at?:readonly [number,number];portal?:string};
  // Match the actual account, world and server run, never a possibly stale
  // title, ID in prose, or coordinates mentioned in a handoff.
  activeContractGoal(goals:readonly {slot:number;status?:string;evidenceScope?:string;recheckHold?:boolean;blockerReason?:string|null}[],
      owner:string,world:string,now=Date.now(),readPortalBlock=false){
    const live=this.contracts.current(now);
    if(!owner||owner!==this.subject||!world||this.world!==world||!live||live.noRefresh||live.run===live.local)return;
    const scope=attemptScope(world,'contract',live.id,live.run);
    const matching=goals.filter(g=>g.evidenceScope===scope&&!g.recheckHold&&
      (!g.status||g.status==='active'||(readPortalBlock&&checkPortalBlock(g))));
    if(matching.length===1)return {scope,slot:matching[0]!.slot};
  }
  // A blocked slot can justify a read at entry, never periodic refresh, routing or admission.
  blockedEntryRead(goals:readonly ContractSlot[],owner:string,world:string,now=Date.now()){
    if(!owner||!world||this.subject&&this.subject!==owner||this.world&&this.world!==world)return false;
    const page=this.journalPage;
    if(this.contracts.current(now)||page?.mineAll&&now<=page.at+120_000)return false;
    return goals.some(blockedSlot) || world==='minecraft:overworld' && !!portalReview(goals);
  }
  blockedSurveyGoal(goals:readonly ContractSlot[],owner:string,world:string,now=Date.now()){
    const live=this.contracts.current(now),page=this.journalPage;
    if(!owner||owner!==this.subject||!world||world!==this.world||!live||live.noRefresh||live.run===live.local||
       !page?.mineAll||page.at>live.seen||now<page.at||now>page.at+120_000)return;
    const row=page.rows.get('contract:'+live.id);
    if(!row||row.observedAt!==page.at||row.runId!==live.run||row.blockedBy||row.verified||row.canSubmit||
       inactive.has(row.phase)||row.next!=='/mycli guild status')return;
    const scope=attemptScope(world,'contract',live.id,live.run);
    const matches=goals.filter(g=>g.evidenceScope===scope),slot=matches[0];
    const target='contract:'+live.id;
    const held=world==='minecraft:overworld' && slot && slot===portalReview(goals) &&
      (slot.target===target+'@'+live.run || slot.target===target+':'+live.run);
    if(matches.length!==1||!slot||(!held&&!blockedSlot(slot))||
       slot.target&&slot.target!==target&&slot.target!==target+':'+live.run&&slot.target!==target+'@'+live.run)return;
    const s=this.survey;
    const at=s?.scope===scope&&now>=s.seen&&now-s.seen<=120_000?s.at:undefined;
    if (held) return {scope,slot:slot.slot,revision:slot.revision??1,created:slot.at,at:undefined,
      inspection:true,portal:s?.scope===scope&&now>=s.seen&&now-s.seen<=120_000?s.portal:undefined};
    return {scope,slot:slot.slot,revision:slot.revision??1,created:slot.at,at};
  }
  routeReference(goals:Parameters<RpgProgress['activeContractGoal']>[0],owner:string,world:string,now=Date.now()){
    const survey=this.survey;
    if(!survey||now<survey.seen||now-survey.seen>120_000)return;
    const goal=this.activeContractGoal(goals,owner,world,now);
    if(survey.at&&goal?.scope===survey.scope)return {...goal,world,at:survey.at};
  }
  private noteSurvey(text:string,now:number){
    const live=this.contracts.current(now);
    if(!live||live.noRefresh||live.run===live.local||text.startsWith('阶段已交付')){this.survey=undefined;return;}
    if(!text.startsWith('{"type":"MC_MARKET_STATUS"')||text.length>8192)return;
    let row:Row;
    try { row=JSON.parse(text); } catch { return; }
    if(row.task!==live.id||row.schemaVersion!==1||row.command!=='/mycli guild status')return;
    const ref=surveyReference(row);
    const scope=attemptScope(this.world,'contract',live.id,live.run);
    const portal=this.world==='minecraft:overworld'&&returnPortal(row);
    this.survey=ref?.world===this.world?{scope,at:ref.at,seen:now}:portal?{scope,portal,seen:now}:undefined;
  }
  // v1 has no shared snapshot revision. A page is a view, never a replacement
  // for the domain ledger and never a fragment to append to an earlier page.
  private journalPage?:{at:number;rows:Map<string,Progress>;counts?:ReturnType<typeof journalCounts>;validUntil:number;shelterRun?:string;offers?:string[];mineAll:boolean;confirmedMine:boolean;emptyMine?:boolean};
  /** A journal summary can prompt a read, never stand in for a status receipt. */
  journalShelter(now=Date.now()){
    const page=this.journalPage;
    const row=page?.rows.get('exam:shelter_basic');
    if(page?.shelterRun&&row?.runId===page.shelterRun&&now<page.validUntil&&!row.verified&&!inactive.has(row.phase))return row.runId;
  }
  journalCooperation(now=Date.now()){
    const page=this.journalPage, row=page?.rows.get('exam:cooperation_basic');
    return !!row?.runId&&!!page&&now<page.validUntil&&row.phase==='active'&&!row.verified;
  }
  /** Only an authenticated status can bind a requirement. Older receipts are
   * leads for a recheck, never a current proof or a durable veto. */
  cooperation(now=Date.now()){
    const row=this.records.get('exam:cooperation_basic');
    if(!row?.liveExam||!row.needsCooperation||!row.runId||!row.expiresAt||
       row.expiresAt<=now||row.observedAt>now)return;
    return {attempt:row.runId,expiresAt:row.expiresAt,stale:now-row.observedAt>120000,
      ...(row.companionWitness===undefined?{}:{companionWitness:row.companionWitness})};
  }
  private receipts=new ContractReceipts();
  /** Only a self-scoped, active journal row identifies the attempt. A
   * localized roster line or the title of an old goal must never do so. */
  merchantOrder(owner:string,world:string,now=Date.now()){
    if(!owner||owner!==this.subject||!world||world!==this.world)return;
    const live=this.contracts.current(now),page=this.journalPage;
    if(live?.id!=='trader_supply'||live.noRefresh||!live.run||live.run===live.local||
       !page?.mineAll||now<page.at||now>=page.validUntil||page.at>live.seen)return;
    const row=page.rows.get('contract:'+live.id);
    if(!row||row.observedAt!==page.at||row.runId!==live.run||row.blockedBy||row.unavailable||row.verified||row.canSubmit||
       row.phase!=='active'||row.journalState!=='in_progress'||row.target!==2||
       row.progress!==0&&row.progress!==1||!row.acceptedAt||row.acceptedAt>page.at||
       row.expiresAt!==null&&row.expiresAt<=now)return;
    return {scope:attemptScope(world,'contract',live.id,live.run),run:live.run,
      progress:row.progress,at:row.observedAt,acceptedAt:row.acceptedAt};
  }
  ordinaryDelivery(owner:string,world:string,now=Date.now()){
    if(owner&&world&&this.subject===owner&&this.world===world)return this.contracts.donationNeed(now);
  }
  deliveryDemand(owner:string,world:string,now:number){
    const due=this.ordinaryDelivery(owner,world,now),active=this.contracts.current(now);
    if(due&&active)return {...due,taskKey:'contract:'+active.id+':'+active.run};
  }
  guildSupply(owner:string,world:string,now=Date.now()){
    if(owner&&this.subject===owner&&world&&this.world===world)return this.contracts.donationNeed(now)??this.receipts.supplyNeed(now);
  }
  // Exclusivity is a short-lived fact about the owner's current assignment.
  // Suppress competing work, never infer a termination, reward, or new binding.
  private confirmedGuild(owner:string,world:string,now:number) {
    if(!owner||!world||owner!==this.subject||this.world!==world)return;
    const row=this.contracts.current(now);
    if(row&&!row.noRefresh&&row.run!==row.local)return row;
  }
  // Only guide placement. A geometry match never updates journal progress.
  needsStandingLight(goals:readonly (ContractGoal&{status?:string;recheckHold?:boolean})[],owner:string,world:string,now:number):boolean{
    const live=this.confirmedGuild(owner,world,now),page=this.journalPage;
    if(live?.id!=='tm_lantern_evening'||!page?.confirmedMine||page.at>now||now-page.at>=120000||
       now>=page.validUntil||page.at>live.seen)return false;
    const target='contract:'+live.id,row=page.rows.get(target);
    if(!row||row.observedAt!==page.at||row.runId!==live.run||row.blockedBy||row.unavailable||row.verified||row.canSubmit||
       row.phase!=='active'||row.journalState!=='in_progress'||row.stage!==2||
       row.target===undefined||row.progress===undefined||row.progress>=row.target||
       row.expiresAt!==null&&row.expiresAt<=now)return false;
    const matches=goals.filter(g=>(g.status==='active'||g.status==='blocked')&&g.target===target);
    const goal=matches[0];
    return matches.length===1&&!!goal?.evidenceScope&&!goal.recheckHold&&this.belongs(live,goal.evidenceScope);
  }
  elevationAim(goals:readonly (ContractGoal&{status?:string})[],owner:string,world:string,now=Date.now()){
    if(world!=='minecraft:overworld'&&world!=='minecraft:aincrad')return;
    const row=this.confirmedGuild(owner,world,now);
    if(row?.id!=='tm_hill_walk')return;
    if(goals.some(g=>g.status!=='paused'&&g.target==='contract:'+row.id&&
      g.evidenceScope&&this.belongs(row,g.evidenceScope)))return {minimumY:120};
  }
  // A legacy acceptance may only have a local key after reconnect. The
  // authenticated journal can still describe terrain for the live journey.
  // This never rebinds a slot or authorizes credit, movement or a refresh.
  terrainAim(goals:readonly (ContractGoal&{status?:string;recheckHold?:boolean})[],owner:string,world:string,now=Date.now()){
    const bound=this.elevationAim(goals,owner,world,now);
    if(bound)return bound;
    if(world!=='minecraft:overworld'&&world!=='minecraft:aincrad')return;
    const live=this.confirmedGuild(owner,world,now),page=this.journalPage;
    if(live?.id!=='tm_hill_walk'||!page?.confirmedMine||page.at!==live.seen||page.at>now||now>=page.validUntil)return;
    const target='contract:'+live.id,row=page.rows.get(target);
    if(!row||row.runId!==live.run||row.observedAt!==page.at||row.blockedBy||row.verified||row.canSubmit||
       row.journalState!=='in_progress'||row.next!=='/mycli guild status')return;
    const active=goals.filter(g=>g.status==='active'&&g.target===target);
    if(active.length!==1||active[0]!.recheckHold||!/^contract:[a-f0-9]{64}$/.test(active[0]!.evidenceScope??''))return;
    return {minimumY:120};
  }
  // An old personal page can justify exactly one read, never navigation or credit.
  terrainCheckAt(owner:string,world:string,now:number){
    const p=this.journalPage;
    if(!owner||owner!==this.subject||world!==this.world||!p?.confirmedMine||now<p.at||now-p.at>600_000)return;
    const row=p.rows.get('contract:tm_hill_walk');
    if(!row?.runId||row.verified||row.canSubmit||row.blockedBy||row.observedAt!==p.at||
       row.journalState!=='in_progress'||row.expiresAt!==null&&now>=row.expiresAt)return;
    const current=this.contracts.current(now);
    if(current&&(current.noRefresh||current.run!==row.runId||current.id!==row.id))return;
    return p.at;
  }
  otherAssignment(goal:ContractGoal,owner:string,world:string,now=Date.now()){
    if(!goal.evidenceScope||!/^contract:[a-f0-9]{64}$/.test(goal.evidenceScope)||
       !goal.target?.startsWith('contract:'))return;
    const row=this.confirmedGuild(owner,world,now);
    if(!row||this.belongs(row,goal.evidenceScope))return;
    return '公会当前只在办 '+row.id+'，此槽是另一场，保留原记录，不补做、不交单。';
  }
  guildClaimHold(owner:string,world:string,now=Date.now(),requested?:string,run?:string,stage?:number){
    if(!owner||this.subject!==owner||!world||this.world!==world)return;
    const row=this.confirmedGuild(owner,world,now),page=this.journalPage;
    const slot=row&&page?.rows.get('contract:'+row.id);
    if(requested){
      if(stage&&run&&row?.id===requested&&row.run===run&&slot?.runId===run&&slot.stage&&slot.stage!==stage&&
        page?.mineAll&&page.at<=now&&now<page.validUntil&&row.seen===page.at)
        return '未发交付。本人当前委托是第 '+slot.stage+' 阶段，先核对本阶段条件。';
      if(row&&(row.id!==requested||run&&row.run!==run))return '未发交付。本人在办 '+row.id+'，请求指向其他委托。保留原记录，不重交或重备旧材料。';
    }
    // A fresh personal progress row may veto a premature hand-in. It
    // cannot grant credit. Later real checks evict this journal row.
    if(row&&page?.mineAll&&page.at<=now&&now<page.validUntil&&now-page.at<30_000&&
        row.seen===page.at&&slot?.observedAt===page.at&&slot.runId===row.run&&
        slot.phase==='active'&&slot.journalState==='in_progress'&&!slot.canSubmit&&
        slot.requiresVerification===true&&slot.next==='/mycli guild verify'&&
        slot.progress!==undefined&&slot.target!==undefined&&slot.progress<slot.target){
      return '未发交付。本人本阶段 '+slot.progress+'/'+slot.target+
        '，需先验收。发送操作或扳动开关不代表已通过，当前没有交付在等回执。查本阶段缺口，条件有变化后再验。';
    }
    // A donation is a live stock check. A new pickup can make the very next
    // claim valid; a cached action failure must not veto it.
    if(!this.contracts.donationNeed(now))return this.contracts.actionHold(now);
  }
  private sequence=new Map<string,number>();
  private visits=new Map<string,{run:string;seen:number}>();
  private world='';
  private site?:{checkedAt:number;at:number[];allowed:boolean;reason:string|null};
  private supply?:{at:number;category:string;materials:string[]};
  reset(){this.survey=undefined;this.trialProof=undefined;this.wallet=new TrialWallet();this.contracts=new GuildContracts();this.receipts=new ContractReceipts();this.subject=undefined;this.records.clear();this.journalPage=undefined;this.sequence.clear();this.visits.clear();this.site=undefined;this.supply=undefined;this.world='';}
  bind(world:string){
    if(world!==this.world){this.reset();this.world=world;}
  }
  private store(row:Progress){
    const key=row.kind+':'+row.id;
    if((this.records.get(key)?.observedAt??0)>row.observedAt)return;
    if(row.kind==='exam'){
      for(const v of this.records.values())if(v.kind==='exam'&&v.observedAt>row.observedAt)return;
      for(const [k,v]of this.records)if(v.kind==='exam')this.records.delete(k);
      for(const [k,v]of this.journalPage?.rows??[])if(v.kind==='exam')this.journalPage?.rows.delete(k);
    }
    this.journalPage?.rows.delete(key);
    // A transition can change more than one count. Only the server can
    // recompute them across every page and linked quest system.
    if(this.journalPage&&row.observedAt>=this.journalPage.at&&row.kind!=='village'&&row.kind!=='dungeon'){
      this.journalPage.counts=undefined;
      this.journalPage.offers=undefined;
    }
    this.records.delete(key);
    if(this.records.size>=24)this.records.delete(this.records.keys().next().value!);
    this.records.set(key,row);
  }
  observe(text:string,username:string,uuid:string|undefined,now=Date.now(),onSupply?:(delivery:SupplyDelivery)=>void,onActive?:(taskKey:string)=>void,onReceipt?:(r:Receipt)=>void){
    if(!this.world||!uuid||!username||text.length>65536)return;
    if(this.subject&&this.subject!==uuid){const world=this.world;this.reset();this.bind(world);}
    this.subject=uuid;
    if(text.startsWith('MC_DUNGEON_LOOT ')){this.wallet.observe(text,username,now);return;}
    const supply=this.receipts.supplyDelivery(text,uuid,this.world,now);
    if(supply)onSupply?.(supply);
    const receipt=/^MC_(GUILD|JOURNAL)_RECEIPT (\{[^\r\n]*\})$/u.exec(text);
    if(receipt){
      let row:unknown;
      try {row=JSON.parse(receipt[2]);} catch {return;}
      if(!obj(row)||row.type!=='MC_'+receipt[1]+'_RECEIPT')return;
      const active=this.receipts.startsRead(row,uuid,this.world,now);
      this.receipts.supplyReceipt(row,uuid,this.world,now);
      if(active){this.receipts.noteSession(row);onActive?.(active);}
      const proof=this.receipts.observe(row,uuid,this.world,now);
      if(proof)onReceipt?.(proof);
      if(proof?.state==='completed'){
        // Close only the exact admission entry. An old accepted row cannot
        // later supersede this proof or reactivate this slot as live work.
        const retired=this.contracts.settleReceipt(proof.id,proof.run,proof.session,proof.at,now);
        const key='contract:'+proof.id;
        if(this.records.get(key)?.runId===proof.run)this.records.delete(key);
        if(this.journalPage?.rows.get(key)?.runId===proof.run)this.journalPage.rows.delete(key);
        if(retired&&this.journalPage)this.journalPage.counts=undefined;
      }
      return;
    }
    if(text.startsWith('MC_TRIAL_RESULT '))this.settleTrial(text,username,now);
    if(text.startsWith('MC_DUNGEON_START ')&&text.split(/\s+/u).includes('recipient='+username)){
      this.trialProof=undefined;
      this.wallet=new TrialWallet();
    }
    if(!text.startsWith('MC_')||text.startsWith('MC_GUILD_DELIVERY ')){
      this.receipts.supplyNotice(text,now);
      const delivered=this.contracts.notice(text,now,uuid,this.world);
      this.noteSurvey(text,now);
      if(delivered)this.recordDelivery(delivered,now);
      return;
    }
    const wire=/^MC_(GUILD_STATUS|GUILD_EXAM|JOURNAL|TASK_STATE|SITE_DUNGEON_STATE|VILLAGE_GUILD|GUILD_CHEST_EVENT|LAND_ACCESS) (\{[^\r\n]*\})$/u.exec(text);
    if(!wire)return;
    let v:unknown;
    try{v=JSON.parse(wire[2]);}catch{return;}
    if(!obj(v))return;
    if(wire[1]==='LAND_ACCESS'){
      if(v.action==='place'&&v.world===this.world&&[v.x,v.y,v.z].every(Number.isSafeInteger)){
        const status=landAccessStatus(v);
        this.site=status==='unknown'?undefined:{checkedAt:now,at:[Number(v.x),Number(v.y),Number(v.z)],
          allowed:status==='allow_likely',reason:id(v.reason)};
      }
      return;
    }
    if(v.schemaVersion!==1||v.worldKey!==undefined&&v.worldKey!==this.world)return;
    if(wire[1]==='GUILD_STATUS'){
      this.contracts.deliveryStatus(v,uuid,now);
      return;
    }
    if(wire[1]==='SITE_DUNGEON_STATE'){
      if(v.subjectUuid!==undefined&&v.subjectUuid!==uuid)return;
      const key=id(v.id);
      if(!key||!QIANDENGJI_SERVER_QUERIES.find(q=>q.id==='dungeon.status')!.matchReply(text,[key],username)?.ok)return;
      this.observeDungeon(v,key,now);
      return;
    }
    if(wire[1]==='GUILD_CHEST_EVENT'){
      if(v.type!=='guild_chest_access'||v.actorUuid!==uuid||v.action!=='deposit'||!Array.isArray(v.deposited))return;
      const materials=v.deposited.slice(0,4).flatMap(x=>obj(x)&&id(x.material)&&time(x.quantity)?[String(x.material)+'×'+x.quantity]:[]);
      if(materials.length)this.supply={at:now,category:id(v.category)??'?',materials};
      return;
    }
    if(wire[1]==='VILLAGE_GUILD'){
      if(v.source!=='villager_quests'||v.action!=='info'||v.status!=='observed'||!obj(v.card))return;
      const card=v.card;
      if(!obj(card.location)||card.location.world!==this.world||!id(card.id)||!id(card.status))return;
      if(v.subjectUuid!==undefined&&v.subjectUuid!==uuid)return;
      // Individual cards are a sighting, not evidence of who accepted or claimed a reward.
      this.store({kind:'village',id:String(card.id),runId:null,phase:'observed_'+card.status,
        expiresAt:time(card.deadlineAt),observedAt:now,blockedBy:'ownership_unverified',next:cmd(card.nextCommand),
        reward:'unknown',verified:false});
      return;
    }
    if(v.subjectUuid!==uuid||v.scope!=='self')return;
    const ingest=(r:Row,kind:Kind,key:string,at=now,page?:Map<string,Progress>)=>{
      if(r.worldKey!==undefined&&r.worldKey!==this.world||r.subjectUuid!==undefined&&r.subjectUuid!==uuid)return;
      const phase=id(r.phase)??id(r.state)??(page?id(r.journalState):null);
      if(!phase)return;
      const runId=id(r.runId);
      const expiresAt=time(r.expiresAt)??time(r.deadlineAt);
      const reason=id(r.reason);
      const filed=wire[1]==='GUILD_EXAM'&&shelterCertificate(r,now);
      const blockedBy=id(r.blockedBy)??(!filed&&reason&&!['ok','observed','completed','passed'].includes(reason)?reason:null);
      const fields=counters(r,kind);
      // A submission flag alone is never evidence of acceptance.
      const verified=!(page&&kind==='contract')&&!!(id(r.phase)??id(r.state))&&!!runId&&(!expiresAt||expiresAt>now)&&!blockedBy&&!fields.issuer&&r.durableConfirmed!==false&&
        (filed||!r.state||r.state===phase)&&!(fields.progress!==undefined&&fields.target!==undefined&&fields.progress<fields.target)&&
        (kind==='exam'?filed||phase==='passed'&&r.reason!=='timeout'&&!fields.missingProofs?.length&&r.available!==false:
          phase==='completed'&&r.durableConfirmed===true);
      // Only the player's status receipt can override a deadline copied into a goal.
      const started=time(r.startedAt);
      const liveExam=wire[1]==='GUILD_EXAM'&&r.available===true&&!!runId&&(expiresAt?expiresAt>now:untimedShelterStatus(r))&&
        (r.state==='active'||r.state==='ready')&&!!started&&started<=now&&!inactive.has(phase);
      const row={kind,id:key,runId,phase,observedAt:at,expiresAt,...fields,...(liveExam?{liveExam:true}:{}),
        ...(filed&&r.purpose==='certificate'?{certificateOnly:true}:{}),
        ...(liveExam&&awaitingCooperation(r)?{needsCooperation:true,...(companionRoute(r)?{companionWitness:r.companionCombatWitnessed===true}:{})}:{}),
        ...(wire[1]==='GUILD_EXAM'&&started&&started<=now?{startedAt:started}:{}),
        ...(page&&r.available===false?{unavailable:true}:{}),
        ...(page&&id(r.journalState)?{journalState:String(r.journalState)}:{}),
        blockedBy,next:cmd(r.nextCommand),reward:reward(r),verified};
      if(!page){this.store(row);return;}
      const slot=kind+':'+key;
      // A summary need not repeat attendance, reward or delivery evidence.
      // Never let a delayed page downgrade a fresh receipt or extend its TTL.
      for(const [k,v] of this.records){
        if((k===slot||kind==='exam'&&v.kind==='exam')&&now-v.observedAt<=120000)return;
      }
      const prev=this.journalPage?.rows.get(slot);
      const sameRun=prev?.runId&&prev.runId===row.runId;
      const closed=prev&&(prev.verified||inactive.has(prev.phase)||prev.expiresAt!==null&&prev.expiresAt<=now);
      if(prev&&sameRun&&closed&&!row.verified&&!inactive.has(row.phase))page.set(slot,prev);
      else page.set(slot,row);
    };
    if(wire[1]==='TASK_STATE'){
      const kind=kindOf(v.sourceSystem),key=id(v.sourceId),session=id(v.sessionId),at=time(v.observedAt);
      if(!kind||!key||!session||!at||at>now+5000||now-at>120000||v.kind!=='task_transition'||v.durableConfirmed!==true||
        !Number.isSafeInteger(v.sequence)||Number(v.sequence)<=(this.sequence.get(session)??-1))return;
      if(!this.sequence.has(session)&&this.sequence.size>=8)this.sequence.delete(this.sequence.keys().next().value!);
      this.sequence.set(session,Number(v.sequence));
      this.receipts.noteSession(v);
      if(kind==='contract'){
        const delivered=this.contracts.transition(v,at,now);
        if(delivered){this.recordDelivery(delivered,now);return;}
      }
      ingest(v,kind,key,at);return;
    }
    if(wire[1]==='GUILD_EXAM'){
      if(v.type!=='status'||!id(v.examId)||!QIANDENGJI_SERVER_QUERIES.find(q=>q.id==='guild.exam.status')!.matchReply(text,[],username))return;
      ingest(v,'exam',String(v.examId));return;
    }
    if(wire[1]==='JOURNAL'){
      const args=v.filter==='all'? [String(v.page)] : [String(v.filter),String(v.page)];
      if(!QIANDENGJI_SERVER_QUERIES.find(q=>q.id==='journal')!.matchReply(text,args,username))return;
      const at=v.observedAt===undefined?now:time(v.observedAt);
      if(!at||at>now+5000||now-at>120000||at<(this.journalPage?.at??0))return;
      this.receipts.noteSession(v);
      this.contracts.journal(v,this.world,at);
      const page=new Map<string,Progress>();
      for(const item of v.items as Row[]){
        const kind=kindOf(item.sourceSystem), key=id(item.sourceId);
        if(kind&&key&&item.itemId===item.sourceSystem+':'+key)ingest(item,kind,key,at,page);
      }
      const counts=journalCounts(v);
      let validUntil=at+120000;
      for(const row of page.values()){
        if(row.expiresAt!==null&&row.expiresAt>at)validUntil=Math.min(validUntil,row.expiresAt);
      }
      // Legacy servers could return both an accepted contract and an
      // instruction to accept it again on the corresponding story row.
      for(const row of page.values()){
        const accept=row.kind==='main'&&row.next?.match(/^\/mycli guild accept ([\w.:-]+)$/);
        if(!accept)continue;
        const key='contract:'+accept[1];
        const native=this.records.get(key);
        const contract=native&&now-native.observedAt<=120000?native:page.get(key);
        if(contract&&['active','accepted','in_progress','paused','ready_to_claim','ready_to_turn_in','blocked'].includes(contract.journalState??contract.phase)){
          row.next='/mycli guild status';
        }
      }
      const newer=[...this.records.values()].some(r=>r.observedAt>at&&r.kind!=='village'&&r.kind!=='dungeon');
      // Count before Map deduplication: two attempts for the same subject are ambiguous.
      const active=(v.items as Row[]).filter(r=>r.sourceSystem==='assessment'&&r.state==='active'
        &&(r.journalState===undefined||r.journalState==='in_progress'));
      const one=active.length===1?active[0]:undefined;
      const shelterRun=one?.sourceId==='shelter_basic'&&one.group==='guild'&&v.filter==='all'&&v.page===1
        &&(one.worldKey===undefined||one.worldKey===this.world)&&one.available!==false
        &&['active','awaiting_structure','in_progress'].includes(String(one.phase??one.state))
        &&(time(one.expiresAt)??time(one.deadlineAt)??Infinity)>now?id(one.runId)??undefined:undefined;
      const offers=(v.items as Row[]).flatMap(r=>r.sourceSystem==='offer'&&r.group==='guild'&&
        r.journalState==='available'&&r.phase==='available'&&id(r.sourceId)&&
        (r.worldKey===undefined||r.worldKey===this.world)?[String(r.sourceId)]:[]);
      const mineAll=!newer&&(v.filter==='mine'||v.filter==='all');
      const emptyMine=mineAll&&v.filter==='mine'&&v.pages===1&&v.page===1&&v.storageUncertain===false&&
        counts?.accepted===0&&counts.sourcesPending===0&&Array.isArray(v.items)&&!v.items.length;
      const confirmedMine=mineAll&&v.filter==='mine'&&v.readOnly===true&&v.scope==='self'&&v.subjectUuid===uuid&&
        v.page===1&&v.pages===1&&v.storageUncertain===false&&counts?.sourcesPending===0;
      this.journalPage={at,rows:page,counts:newer?undefined:counts,validUntil,shelterRun,offers:newer?undefined:offers,mineAll,confirmedMine,emptyMine};
      if(!newer)return {journal:v,at};
    }
  }
  // No restored proof. Only a fresh personal journal may lead to one exact
  // lookup. A rebind, suspension, conflicting goal or prior reply cancels it.
  receiptRead(goals:readonly ContractSlot[],pointers:readonly ReadPointer[],owner:string,world:string,now:number){
    if(!owner||this.subject!==owner||!world||this.world!==world||!this.journalPage||
        now<this.journalPage.at||now>=this.journalPage.validUntil)return;
    for(const g of goals){
      if(g.status&&g.status!=='active'&&g.status!=='blocked'||g.recheckHold||!guildContractGoal(g))continue;
      for(const p of pointers){
        if(!this.receipts.canReadSaved(g,p.id,p.run,p.ended,(key,run)=>attemptScope(world,'contract',key,run)))continue;
        const command=QIANDENGJI_SERVER_QUERIES.find(q=>q.id==='journal.receipt')?.command([p.id,p.run]);
        if(command)return {slot:g.slot,revision:g.revision,command};
      }
    }
  }
  private settlement(goal:ContractGoal,scope:string|undefined,now:number){
    return this.receipts.find(goal,scope,now,(key,run)=>attemptScope(this.world,'contract',key,run));
  }
  private recheckReceipt(goal:ContractGoal,scope:string|undefined,now:number){
    const r=this.receipts.reference(goal,scope,now,(id,run)=>attemptScope(this.world,'contract',id,run));
    // Only market orders support journal.receipt. A daily commit cannot be
    // re-read there and does not authorize re-submission or reward claims.
    if(r&&now-r.at>120_000&&r.id.startsWith('db_'))return '该日单本人交单回执已过复核时限；日单不支持历史原单查询。查 mc_query guild.board 核对当日状态，保留原记录，勿重交。';
    if(r&&now-r.at>120_000)return '原单结算旁证过期，arguments 只填两项，不重复命令。仅复核 mc_query '+JSON.stringify({
      query:'journal.receipt',arguments:[r.id,r.run]})+'，不要重交或用新单替代。';
  }
  canReconcileReceipt(goal:ContractGoal,now:number){
    return !!this.settlement(goal,goal.evidenceScope,now);
  }
  // Narrow, read-only conversion. Keep the core's order, body and evidence
  // checks intact. Neither the model nor a lookup pointer supplies the answer.
  creditNote(goal:ContractSlot,step:unknown,question:string,now:number){
    const request=pendingCredit(goal);
    if(!request||request.step!==step||request.judgment!==question||!goal.evidenceScope)return;
    const proof=this.settlement(goal,goal.evidenceScope,now);
    if(!proof)return;
    return proof.id+displayAttempt(proof.run,8)+' 本人原单已验收。'+rewardReceiptSummary;
  }
  settlementHint(goals:readonly ContractSlot[],now:number){
    let stale:string|undefined;
    for(const goal of goals){
      if(goal.status==='paused')continue;
      const proof=this.settlement(goal,goal.evidenceScope,now);
      const ref='[原单核对] #'+goal.slot+' v'+(goal.revision??1)+' ';
      if(!proof){
        const recheck=this.recheckReceipt(goal,goal.evidenceScope,now);
        if(recheck&&!stale)stale=ref+recheck;
        const page=this.journalPage;
        if(!stale&&goal.status==='blocked'&&page?.emptyMine&&now>=page.at&&now<page.validUntil&&
            !this.contracts.current(now)&&goal.at!==undefined&&goal.at<=page.at){
          const request=this.receipts.recoveryRead(goal,(id,run)=>attemptScope(this.world,'contract',id,run));
          if(request)stale=ref+'在办为空不证明交单。只查 mc_query '+JSON.stringify(request)+'，勿重复交付。';
        }
        continue;
      }
      const steps=goal.plan?.steps;
      const index=steps?.findIndex(s=>s.state==='pending')??-1;
      const step=steps?.[index];
      const credit=pendingCredit(goal);
      const next=credit?'仅登记记账回执，直接用 mc_goal '+JSON.stringify({milestone:credit}):
        step?.judgment&&!step.blocker&&!steps?.some(s=>s.dependsOn)
        ? '按本人实证逐项登记 mc_goal milestone(slot='+goal.slot+',step='+(index+1)+',judgment)，本项：'+step.judgment.slice(0,58)
        : '核对原槽各项证据';
      return ref+proof.id+displayAttempt(proof.run,8)+
        (proof.source==='commit'?' 本人已交单。':' 本人原场次历史已完成。')+
        rewardReceiptSummary+(goal.status==='blocked'?'原槽已受阻，仅恢复验收 mc_goal '+JSON.stringify({resume:goal.slot})+'，勿返工或重交。':
          next+'；路线等独立条件另查实证，齐后 done。勿返工、重交或另接。');
    }
    return stale;
  }
  /** Only defer immediate re-enrollment while this exact completed goal is
   * waiting for its local progress checks. */
  enrollmentHold(goals:readonly ContractSlot[],now:number){
    for(const goal of goals){
      if((goal.status??'active')!=='active'||!this.settlement(goal,goal.evidenceScope,now))continue;
      return this.settlementHint([goal],now);
    }
  }
  private recordDelivery(row:{id:string;run:string;local?:string},now:number){
    this.store({kind:'contract',id:row.id,runId:row.run===row.local?null:row.run,phase:'completed',
      observedAt:now,expiresAt:null,verified:true,reward:'deposited',next:null,blockedBy:null});
  }
  contractIdentity(goal:ContractGoal,now=Date.now()){
    if(guildDraft(goal)||!guildContractGoal(goal))return;
    const live=this.contracts.match(goal,now);
    if(live&&(!goal.evidenceScope||this.belongs(live,goal.evidenceScope)))
      return attemptScope(this.world,'contract',live.id,live.run);
    return goal.evidenceScope?.startsWith('contract:')?goal.evidenceScope:undefined;
  }
  // A goal slot denotes work on one source, not a claim on a specific reward.
  // Group an obsolete slot with its live replacement to suggest a revision,
  // while keeping the independent evidence hash for settlement.
  contractPlanKey(goal:ContractGoal,now=Date.now()){
    if(guildDraft(goal)){
      const current=this.contracts.current(now);
      return current&&draftPointsTo(goal,current)?attemptScope(this.world,'contract',current.id,current.run):undefined;
    }
    if(!guildContractGoal(goal))return;
    const row=this.contracts.match({...goal,at:undefined},now);
    return row ? attemptScope(this.world,'contract',row.id,row.run) : this.contractIdentity(goal,now);
  }
  private belongs(row:{id:string;run:string;local?:string},binding:string){
    return [row.run,row.local].some(run=>run&&attemptScope(this.world,'contract',row.id,run)===binding);
  }
  /** A revision keeps the slot's creation time. Only the verified new
   * binding and an explicit target can relax that time check, never a title. */
  private boundContractGoal(goal:ContractGoal,binding?:string){
    return binding?.startsWith('contract:')&&goal.target?.startsWith('contract:')
      ? {...goal,at:undefined} : goal;
  }
  contractDropRejection(goal:ContractGoal,now=Date.now()){
    const bound=goal.evidenceScope?.startsWith('contract:');
    if(!bound&&!guildContractGoal(goal))return null;
    const row=this.contracts.current(now);
    if(row&&(bound&&this.belongs(row,goal.evidenceScope!)||this.contracts.match({...goal,at:undefined},now)))
      return '本人委托 contract:'+row.id+' 仍在办。临时未会合或路线受阻不算取消，保留原槽 pause 或 block，另开独立目标。';
    if(!bound||this.contracts.canExclude(goal,now))return null;
    return '旧委托是否结束还未核实。查 mc_query {"query":"journal","arguments":["mine"]}，有撤单或不再在办的证据再核对旧槽；暂时做不了用 pause。';
  }
  /** Require a unique active slot bound to the observed world and attempt. */
  pendingPartyPlan(goals:readonly (ContractGoal&{slot:number;status?:string;recheckHold?:boolean})[],now=Date.now()){
    const row=this.contracts.partyPlan(now);
    if(!row)return;
    const proof=attemptScope(this.world,'contract',row.id,row.run);
    const bound=goals.filter(g=>g.target==='contract:'+row.id&&g.evidenceScope===proof);
    // Newly added slots omit status. A recovered slot on hold is not active.
    if(bound.length!==1||bound[0].recheckHold||(bound[0].status!==undefined&&bound[0].status!=='active'))return;
    return {attempt:proof,since:row.seen,expiresAt:row.expiresAt,slots:[bound[0].slot],
      label:'结伴委托上次要求两位队员',recheckOnly:row.recheckOnly};
  }
  contractReminder(goals:readonly (ContractGoal&{slot:number;revision?:number;status?:string;blockerReason?:string|null;recheckHold?:boolean})[],now=Date.now(),
      portalLookup?:()=>{at:readonly number[]}|undefined){
    const row=this.contracts.current(now);
    if(!row)return;
    const slot=goals.find(g=>g.evidenceScope&&this.belongs(row,g.evidenceScope))
      ??goals.find(g=>!guildDraft(g)&&guildContractGoal(g)&&this.contracts.match({...g,at:undefined},now));
    const target='contract:'+row.id;
    if(!slot){
      const drafts=goals.filter(g=>draftPointsTo(g,row)||lostContractReference(g,row));
      if(drafts.length>1)return '本人在办 '+target+'，有多条同名草稿。核对后只修订一个原槽，勿重复 add，草稿不计进度。';
      if(drafts.length===1&&drafts[0].evidenceScope)return this.referenceAdvice(target,drafts[0],false);
      if(drafts.length===1)return '本人在办 '+target+'，核对草稿 #'+drafts[0].slot+' v'+(drafts[0].revision??1)+
        '。同一单用 revise 保留原槽，target:"'+target+'"、restartAttempt:true。勿重复 add，草稿不计进度。';
    }
    if(!slot)return '本人在办 '+target+'，本世界目标板缺这项。用 mc_goal add 保留 target 和待办，可暂放，不重复接单。';
    if(slot.evidenceScope&&this.belongs(row,slot.evidenceScope)){
      if(lostContractReference(slot,row))return this.referenceAdvice(target,slot,true);
      const survey=this.survey;
      const blocked=this.blockedSurveyGoal(goals,this.subject??'',this.world,now);
      if(blocked?.inspection && blocked.portal){
        const lead=portalLookup?.();
        return '原委托 #'+blocked.slot+' v'+blocked.revision+' 仍在办，改过的计划仍待核实。先核对生命、可安全食用的口粮和入口，缺口粮先补给。'+
          (lead?'主世界曾成功穿门的位置线索 ['+lead.at.join(',')+']，现状待验。':'')+
          '核实前不恢复、不新建同单。主世界中转不算委托进度。';
      }
      if(blocked?.at)return '目标 #'+blocked.slot+' 委托参考点 '+this.world+' ['+blocked.at.join(',')+
        ']（只读，入口和安全路线未验）。仍有阻碍，先核实挡路或补给问题已解除再续原槽，当前目标不变。';
      if(survey?.portal&&survey.scope===slot.evidenceScope&&now>=survey.seen&&now-survey.seen<=120_000&&
          this.activeContractGoal(goals,this.subject??'',this.world,now,true)?.slot===slot.slot){
        const lead=portalLookup?.();
        return (lead?approachPortal(lead.at,slot.slot,checkPortalBlock(slot)):'')+survey.portal;
      }
      return;
    }
    return '本人在办 '+target+'，原槽 #'+slot.slot+' v'+(slot.revision??1)+' 绑定待核。核实后用 revise 保留原槽，target:"'+target+'"、restartAttempt:true；不继承旧成绩。';
  }
  private referenceAdvice(target:string,slot:ContractSlot,sameAttempt:boolean){
    return '本人在办 '+target+'。核对原槽 #'+slot.slot+' v'+(slot.revision??1)+'，标题不能作凭证。确认同一事项再 revise 保留原槽，target:"'+target+'"'+
      (sameAttempt?'，保留本场，不重开。':'、restartAttempt:true，不继承旧成绩。')+'勿重复 add，阻碍另核。';
  }
  contractDraftNote(goal:ContractGoal,now=Date.now(),others:readonly ContractSlot[]=[]){
    if(guildDraft(goal)){
      const row=this.contracts.current(now);
      if(row&&draftPointsTo(goal,row)){
        // The attested run owns the slot even after a materials detour changed its text.
        const bound=others.filter(o=>o.evidenceScope&&this.belongs(row,o.evidenceScope));
        if(bound.length>1)return '同一在办委托已绑定多个槽位。核对本人日志与目标板，勿重绑或按草稿验收。';
        const owner=bound[0];
        if(owner)return '同一委托已绑定 #'+owner.slot+' v'+(owner.revision??1)+'。只核对原槽，勿重绑或按草稿验收。';
        return '先核对目标板，已有绑定则只续原槽。仅未绑定的原草稿用 revise、target:"contract:'+row.id+'"、restartAttempt:true；草稿不计进度。';
      }
      return '委托草稿未匹配本人在办记录。查 mc_query journal ["mine"] 核实完整 target 与场次，标题或短编号不能验收。';
    }
    const title=unboundContractTitle(goal);
    if(!title)return null;
    const row=this.contracts.current(now);
    if(row?.names.includes(title))return '同名本人委托在办，先核对已有槽位。确属该委托须传 target:"contract:'+row.id+'"。标题不作场次凭证。';
    if(this.contracts.delivery(goal,now))return '同名委托已有交付回执。仅核对已绑定原槽，草稿不能结案。';
    return null;
  }
  /** A stale binding is a reason to ask the server, never a substitute for its reply. */
  contractRefreshKey(goal:ContractGoal & {status?:string;recheckHold?:boolean},ownerUuid:string,world:string,now:number){
    if(!ownerUuid||ownerUuid!==this.subject||!world||world!==this.world||
       !guildContractGoal(goal)||goal.restartAttempt||goal.recheckHold||
       goal.status!==undefined&&goal.status!=='active'||!goal.evidenceScope?.startsWith('contract:'))return;
    const row=this.contracts.expiredWitness(this.boundContractGoal(goal,goal.evidenceScope),now);
    if(!row||goal.evidenceScope!==attemptScope(world,'contract',row.id,row.run)||!this.contractAdmission(goal,now))return;
    return 'journal:'+row.seen+':'+createHash('sha256').update(JSON.stringify([ownerUuid,goal.evidenceScope])).digest('hex');
  }
  contractAdmission(goal:ContractGoal,now=Date.now(),others:readonly ContractSlot[]=[]){
    if(guildDraft(goal)||!guildContractGoal(goal))return this.contractDraftNote(goal,now,others);
    if(!goal.evidenceScope&&others.length){
      const active=this.contracts.match({...goal,at:undefined},now);
      if(active){
        const prior=others.filter(g=>lostContractReference(g,active));
        if(prior.length>1)return '已有多条同名原槽，核对本人日志和目标板，勿重复 add。';
        if(prior.length===1)return this.referenceAdvice('contract:'+active.id,prior[0],this.belongs(active,prior[0].evidenceScope!));
      }
    }
    if(goal.restartAttempt){
      const active=this.contracts.match({...goal,at:undefined},now);
      if(active&&goal.target==='contract:'+active.id){
        if(goal.evidenceScope&&this.belongs(active,goal.evidenceScope))
          return '原槽已绑定本人本场委托。仅更新计划用 revise，不传 restartAttempt，保留已核实步骤；仅位置变化无需改目标。';
        return null;
      }
      return '须用本人当前委托的完整 target（contract:加日志 sourceId）重新绑定原槽位。先查 journal ["mine"]，不能沿用旧场次或旧成绩。';
    }
    if(this.settlement(goal,goal.evidenceScope,now))
      return '本单施工和交单已结束。仅核对原槽里程碑，勿重做或改绑新单。';
    const pending=this.recheckReceipt(goal,goal.evidenceScope,now);
    if(pending)return pending;
    const candidate=this.boundContractGoal(goal,goal.evidenceScope);
    const live=this.contracts.match(candidate,now);
    if(live&&(!goal.evidenceScope||this.belongs(live,goal.evidenceScope))){
      const page=this.journalPage,slot=page?.rows.get('contract:'+live.id);
      if(page?.mineAll&&page.at<=now&&now<page.validUntil&&page.at===live.seen&&slot?.runId===live.run&&slot.stage){
        for(const [ref] of goal.text.matchAll(/\bcontract:[\w.-]+:[\w.-]+:stage_[1-9]\d{0,4}\b/gu)){
          if(!ref.endsWith(':stage_'+slot.stage))
            return '本人当前委托是第 '+slot.stage+' 阶段。核对原单后在原槽 revise，保留 target；交付步骤用当前阶段，勿重领。';
        }
      }
      return null;
    }
    const closed=this.contracts.delivery(candidate,now);
    if(closed&&goal.evidenceScope&&this.belongs(closed,goal.evidenceScope))return null;
    const current=this.contracts.current(now);
    if(current&&goal.evidenceScope?.startsWith('contract:')&&this.contracts.match({...goal,at:undefined},now))
      return '原槽位的场次已失效。本人在办 contract:'+current.id+'。核实是同一事项后用 revise 保留原槽位、实读版本和待办，明确传 target:"contract:'+current.id+'"、restartAttempt:true，清空旧成绩；不要 add 或重复接单。';
    return (current?'当前在办 contract:'+current.id+'。':'未核实本人在办委托。')+
      '可接不等于已接。查 mc_query journal ["mine"]，按本人当前委托的完整 ID 和场次登记，勿重复接单。';
  }
  /** The published dungeon query identifies a recipient, not a subject UUID.
   * Its lastOutcome often refers to a prior visit. A win needs live participation
   * in the same run and a complete, recent end receipt including attendance. */
  private observeDungeon(v:Row,key:string,now:number){
    const phase=id(v.phase),prev=this.records.get('dungeon:'+key);
    if(!phase)return;
    if(v.active===true&&v.participant===false){
      // Another party's encounter is not our current room, even at the same entrance.
      if(prev&&!prev.verified)this.records.delete('dungeon:'+key);
      this.journalPage?.rows.delete('dungeon:'+key);
      this.visits.delete(key);
      return;
    }
    if(v.active===true&&v.participant===true&&id(v.run)&&v.participantRun===v.run){
      if(prev?.verified&&prev.runId===v.run)return;
      if(!this.visits.has(key)&&this.visits.size>=24)this.visits.delete(this.visits.keys().next().value!);
      this.visits.set(key,{run:String(v.run),seen:now});
      const seconds=count(v.remainingSeconds);
      this.store({kind:'dungeon',id:key,runId:String(v.run),phase,observedAt:now,...counters(v,'dungeon'),
        expiresAt:seconds!==undefined&&seconds<=86400&&v.paused!==true?now+seconds*1000:null,
        blockedBy:id(v.pauseReason)??(v.paused===true?'paused':null),next:cmd(v.nextCommand)??cmd(v.statusCommand),
        reward:'unknown',verified:false});
      return;
    }
    if(v.active!==false||v.participant!==false||v.outcomeKnown!==true||phase!=='ended'||
        !obj(v.lastOutcome)||v.lastOutcome.id!==key||!id(v.lastOutcome.run))return;
    const last=v.lastOutcome,ended=time(last.endedAt),required=count(last.requiredRooms);
    if(!ended||v.endedAt!==ended||ended>now+5000||v.endReason!==last.reason)return;
    const visit=this.visits.get(key);
    if(prev&&prev.runId!==last.run&&prev.phase!=='history'&&now-prev.observedAt<=120000)return;
    const fresh=!!visit&&visit.run===last.run&&now-ended<=120000&&ended>=visit.seen-5000;
    const verified=fresh&&last.reason==='completed'&&last.lifecycle==='ended'&&last.active===false&&
      !!required&&last.clearedRooms===required&&last.attendance===required&&
      [last.missingRooms,last.unverifiedRooms].every(a=>Array.isArray(a)&&a.length===0);
    this.store({kind:'dungeon',id:key,runId:String(last.run),phase:fresh?id(last.reason)??'ended':'history',
      observedAt:now,expiresAt:null,progress:count(last.clearedRooms),target:required,verified,
      blockedBy:!fresh?'historical':verified?null:'completion_unverified',reward:reward(last),
      next:fresh&&Array.isArray(last.nextCommands)?cmd(last.nextCommands[0]):null});
  }
  facts(trial:Trial,now=Date.now()){
    const rows:Progress[]=[];
    if('run' in trial&&trial.fresh&&trial.run&&trial.revision!==null&&(!trial.worldKey||trial.worldKey===this.world)
      &&(trial.active&&trial.participant||trial.terminal)){
      rows.push({kind:'trial',id:'trial_tower',runId:trial.run,floor:trial.floor,phase:trial.terminal?.outcome??
        (trial.floorCleared?'floor_clear':'active'),expiresAt:null,observedAt:trial.observedAtMs,
        blockedBy:trial.terminal?.reason??null,next:'trial.status',reward:'unknown',
        verified:trial.terminal?.outcome==='won'&&trial.terminal.reason==='cleared'});
    }
    const observed=[...(this.journalPage?.rows.values()??[]),...this.records.values()];
    for(const row of observed.reverse()){
      if(now-row.observedAt>120000||now<row.observedAt-5000)continue;
      rows.push(row.expiresAt!==null&&now>=row.expiresAt&&!row.verified?
        {...row,...(row.liveExam?{liveExam:false}:{}),phase:'expired',blockedBy:'timeout',verified:false,next:row.kind==='exam'?'guild.exam.status':'journal'}:{...row});
    }
    const live=this.contracts.current(now);
    if(live&&live.names.length&&!rows.some(r=>r.kind==='contract'&&r.id===live.id&&r.runId===live.run)){
      const index=rows.findIndex(r=>r.kind==='contract'&&r.id===live.id&&!r.runId&&!r.verified);
      if(index>=0)rows.splice(index,1);
      rows.push({kind:'contract',id:live.id,runId:live.run===live.local?null:live.run,phase:'active',
        observedAt:live.seen,expiresAt:live.deadline??null,verified:false,reward:'unknown',next:'/mycli guild status',blockedBy:null});
    }
    return rows;
  }
  routeIdentifiers(trial:Trial,now=Date.now()){
    return this.facts(trial,now).flatMap(r=>r.runId&&!r.verified&&!inactive.has(r.phase)
      &&!['complete','submitted','completed','passed'].includes(r.phase)?[r.runId]:[]);
  }
  taskCounts(now=Date.now()){
    const page=this.journalPage;
    return page?.counts&&page.at<=now+5000&&now<page.validUntil?{...page.counts}:undefined;
  }
  brief(rows:Progress[],now=Date.now(),focus?:GoalFocus,goals:GoalFocus['goals']=focus?.goals??[]){
    const c=this.taskCounts(now);
    const offers=this.journalPage?.offers?.filter(id=>id!==this.contracts.current(now)?.id);
    const totals=c?'[本人任务] '+(c.sourcesPending?'暂见':'')+'已接 '+c.accepted+'（进行中 '+c.in_progress+
      '、暂停 '+c.paused+'、待交付 '+c.ready_to_turn_in+'、待领奖 '+c.ready_to_claim+'、受阻 '+c.blocked+
      '） 可接 '+c.available+'，已结束 '+c.closed+(c.sourcesPending?'。另有 '+c.sourcesPending+' 项来源待同步，数量未齐':'')+
      (offers?.length?'。本页可接，未接单 '+offers.join('、'):''):'';
    const current=focus?.goals.find(g=>g.slot===focus.goal.slot);
    const repair=current&&current.status!=='paused'&&goalKind(current)==='trial'
      ?trialRepair(this.world,current,current.evidenceScope,rows.find(r=>r.kind==='trial')):undefined;
    const route=goals.find(g=>g.status==='blocked'&&/(?:无|没有|缺少)(?:该目标的?)?有效场次/u.test(g.blockerReason??'')
      &&/试炼塔/u.test([g.target,g.text].join(' '))&&!g.evidenceScope&&!goalKind(g));
    const summary=[totals,current&&repair?'[试炼目标 #'+current.slot+'] '+repair:'',
      route?'[返程 #'+route.slot+'] 试炼塔只作路标。若只缺场次，核对原回执后用 mc_goal {"resume":'+route.slot+'} 并修订误加条件，不必重走或开塔。':''
    ].filter(Boolean).join('\n');
    if(!rows.length)return summary;
    const priority=(r:Progress)=>r.issuer||inactive.has(r.phase)?3:r.canSubmit||r.journalState==='ready_to_claim'||r.journalState==='ready_to_turn_in'||
      r.kind==='contract'&&(r.verified||this.contracts.current(now)?.id===r.id)?0:r.kind==='main'?1:2;
    const nextStep=(r:Progress)=>{
      const s=this.survey;
      const contractScope=r.kind==='contract'&&r.runId&&attemptScope(this.world,'contract',r.id,r.runId);
      if(contractScope&&goals.some(g=>blockedSlot(g)&&g.evidenceScope===contractScope))
        return ' 原槽受阻，参考点不能证明已能通行';
      if(s&&r.kind==='contract'&&r.runId&&s.scope===attemptScope(this.world,'contract',r.id,r.runId)&&
         this.contracts.current(now)?.run===r.runId&&!r.blockedBy&&!r.verified&&!r.canSubmit&&
         !inactive.has(r.phase)&&r.next==='/mycli guild status'&&now>=s.seen&&now-s.seen<=120_000)
        return s.at?' 参考点 ['+s.at.join(',')+']；先辨入口，进入新区段后再核计数':' 先找到实门并换界，再复核';
      return nextCue(r,rows,focus);
    };
    const details=[...rows].sort((a,b)=>priority(a)-priority(b)).slice(0,4).map(r=>r.kind+':'+r.id+(r.runId?displayAttempt(r.runId):'@场次待查')+
      (r.floor?' 第'+r.floor+'层':'')+' '+r.phase+(r.verified?' 已验':'')+
      (r.issuer?' 本人发布，等接单者交付':'')+(r.progress===undefined?'':' 进度'+r.progress+'/'+(r.target??'?'))+
      (r.currentStage?' 当前'+r.currentStage:r.stage===undefined?'':' 第'+r.stage+'/'+(r.stages??'?')+'段')+
      (r.remainingMobs===undefined?'':' 余怪'+r.remainingMobs)+(r.verified?'':r.canSubmit===false?' 不可提交':r.canSubmit?' 可提交':'')+
      (r.blockedBy?' 阻碍 '+r.blockedBy:'')+
      (r.kind==='exam'&&inactive.has(r.phase)?' 原考试已失效，撤下旧场次续建计划；先查 guild.exam.status，蓝图名不能当考题 ID。':'')+
      (r.expiresAt?' 截止 '+new Date(r.expiresAt).toISOString():'')+' 奖励 '+r.reward+nextStep(r)).join('\n');
    return (summary?summary+'\n':'')+'[本服当前实证，未验不算完成] '+details;
  }
  coBuild(building:boolean,now=Date.now()){
    if(!building)return;
    const site=this.site&&now-this.site.checkedAt<60000?this.site:undefined;
    const supply=this.supply&&now-this.supply.at<120000?this.supply:undefined;
    return {site,supply,text:'[共建] mc_co_build plan 绑定项目。'+(site?site.at.join(',')+(site.allowed?' 单格可能允许':' 禁放 '+site.reason)+'。':'')+
      '建房先查 mc_query housing.status，含地基和外围都要在本人地块，不能占公会道路。邀约后分工供料、施工、验收。'+
      (supply?'本人公箱已存 '+supply.materials.join('、')+'，不等于工地签收。':'供料按同箱存取回执核对。')+
      '按锚点核对实测缺格，考试另验。获同意后用告示牌署名实际贡献者。'};
  }

  /** Only fresh, scoped server facts can supersede dates written by the model.
   * Never transfer a prior result (or an old slot binding) to the new run. */
  revisionConflict(original:Goal & {evidenceScope?:string},next:Goal){
    const kind=goalKind(next);
    return losesContractTarget(original,next)||!!(kind&&original.evidenceScope&&!original.evidenceScope.startsWith(kind+':'));
  }
  examContinuity(rows:Progress[],goals:readonly (Goal & {slot:number;evidenceScope?:string;status?:string})[]){
    const exams=rows.filter(r=>r.kind==='exam'&&r.runId&&!inactive.has(r.phase)&&!['submitted','complete'].includes(r.phase)&&!r.verified);
    const existing=goals.filter(g=>goalKind(g)==='exam');
    if(exams.length!==1){
      const stale=existing.find(g=>this.revisionConflict(g,g));
      return stale?'#'+stale.slot+' 考试沿用了其他任务凭据，勿沿用旧阻塞或成绩。先核实 guild.exam.status。':'';
    }
    const row=exams[0], run=row.runId!;
    const binding=attemptScope(this.world,'exam',row.id,run);
    const conflicts=existing.filter(g=>g.evidenceScope&&g.evidenceScope!==binding);
    const current=existing.find(g=>g.evidenceScope===binding);
    const deadline=row.liveExam?(row.expiresAt?examDeadline(row.expiresAt):'不限时'):'';
    return '[考试现场] '+(deadline?'服务端本场'+deadline+'。目标若写“已过期”，以本场回执为准。':'')+row.id+' '+displayAttempt(run,12)+' '+row.phase+'，勿重复报名。'
      +(row.needsCooperation?teamworkHint(row):'')
      +(conflicts.length?'#'+conflicts.map(g=>g.slot).join('/#')+' 绑定其他场次，勿继承旧阻塞或成绩。':'')
      +(current?'本场已登记 #'+current.slot+'，勿重建。'+(current.status==='blocked'?'核实障碍已解除才用 resume。':'')
      :conflicts.length?'核对 guild.exam.status，未登记才单列本场。':'');
  }
  private match(goal:Goal,trial:Trial,now:number){
    const kind=goalKind(goal);
    const rows=this.facts(trial,now).filter(r=>r.kind===kind);
    const target=goal.target?.trim();
    if(kind==='exam'){
      const runs=Array.from(goal.text.matchAll(/\brunId\s*(?:[:=：]\s*)?([a-z0-9_.-]+)/giu),m=>m[1]);
      if(runs.some(run=>!rows.some(r=>r.runId===run||run.length>=8&&r.runId?.startsWith(run))))return;
    }
    const tokens=goal.text.split(/[^a-z0-9_.:-]+/i);
    const explicit=rows.filter(r=>[r.id,r.kind+':'+r.id,...(r.kind==='main'?['story:'+r.id]:r.kind==='exam'?['assessment:'+r.id,'guild.exam.'+r.id]:[])]
      .some(k=>target?k===target:tokens.includes(k)));
    if(explicit.length===1)return explicit[0];
    if(kind==='trial')return rows[0];
    if(kind==='exam'&&!/\b[a-z]+_[a-z]+\b/i.test(goal.text.replace(/\bawaiting_structure\b/gu,''))&&!target&&rows.length===1)return rows[0];
    return undefined;
  }
  scope(goal:Goal,trial:Trial,now=Date.now()){
    if(localTrialChecklist(goal)||guildDraft(goal)||saleQuotaIssue(goal))return;
    if(goal.restartAttempt&&guildContractGoal(goal)){
      const active=this.contracts.match({...goal,at:undefined},now);
      return active&&goal.target==='contract:'+active.id?attemptScope(this.world,'contract',active.id,active.run):undefined;
    }
    if(goal.restartAttempt&&goalKind(goal)!=='trial')return;
    if(guildContractGoal(goal))return this.contractIdentity(goal,now);
    const row=this.match(goal,trial,now);
    if(!row?.runId||inactive.has(row.phase))return;
    // A result can verify the original goal, never enroll a revised one.
    if(row.kind==='trial'&&(hasSaleTarget(goal.target)||staleDungeonTarget(goal)||!['active','floor_clear'].includes(row.phase)
      ||goal.restartAttempt&&(goal.target!=='trial_tower'||trial.source!=='MC_TRIAL_STATE')))return;
    if(row.kind==='trial'){
      const difficulty=requestedTrialDifficulty(goal.text);
      if(difficulty&&(!('run' in trial)||trial.runDifficulty!==difficulty))return;
    }
    // The host also calls this hook when merely reading an old board.
    if(guildExamTarget(goal)&&(!row.liveExam||!row.startedAt||goal.at!==undefined&&goal.at<row.startedAt))return;
    return attemptScope(this.world,row.kind,row.id,row.runId);
  }
  rejection(goal:Goal,action:'done'|'milestone',trial:Trial,milestone?:string,binding?:string,now=Date.now(),checkpoint?:GoalCheckpoint){
    const conflict=trialSaleConflict(goal,binding);
    if(conflict)return conflict;
    if(action==='milestone'&&checkpoint){
      const issue=dungeonCheckpointIssue(checkpoint);
      if(issue)return issue;
    }
    const draft=this.contractDraftNote(goal,now);
    if(draft)return draft;
    const kind=goalKind(goal,[binding??'',milestone??'',checkpoint?.do??'',checkpoint?.judgment??'',checkpoint?.claim??'']);
    if(action==='milestone'&&kind==='trial'&&!binding&&goalKind(goal)!=='trial')
      return '路线目标只能登记实际行程，不能凭途中见闻登记参赛、清层或奖励。试炼进度请按本人的场次核对。';
    // A lost label must not demote a server-verified job to an unguarded local goal.
    if(binding?.startsWith('contract:')&&kind!=='contract')
      return '原槽带公会场次，当前目标缺少对应委托。先查本人日志，经核对用 revise 恢复原 target，再验收。';
    const delivery=action==='milestone'
      ? [milestone,checkpoint?.do,checkpoint?.judgment,checkpoint?.claim].some(claimsDungeonDelivery)
      : claimsDungeonDelivery(goal.text)||!!goal.plan?.steps.some(s=>s.state!=='skipped'&&
          (claimsDungeonDelivery(s.do)||claimsDungeonDelivery(s.judgment)));
    if(delivery&&(kind!=='contract'||!binding?.startsWith('contract:'))){
      return '副本通关和奖励入箱不能证明另有委托交付。先查 mc_query journal ["mine"] 核对本人委托编号及场次。没有独立委托时 revise 原计划去掉误加的交单步骤，保留实际通关；不要重领、重打或再登记。';
    }
    // A plain-language certificate checklist can exist without a board binding.
    // Only the current unmet server proof contradicts this specific checkpoint.
    const pendingTeam=this.facts(trial,now).find(r=>r.liveExam&&r.needsCooperation&&r.runId
      &&(!binding||binding===attemptScope(this.world,'exam',r.id,r.runId)));
    if((cooperationGoal(goal)||goal.target==='guild.exam.cooperation_basic')
      &&(action==='done'?goal.target==='guild.exam.cooperation_basic'||/(?:考下|考取|通过|取得|完成|拿到|补全|交卷|晋升|达成)/u.test(goal.text)
        :/(?:共同|组队|同场).{0,12}(?:通关|通过).{0,8}(?:试炼|一层)|救起倒地队友|协作凭证|交卷拿证|\b(?:party_clear|rescue)\b/u.test(checkpoint?.do??milestone??''))
      &&pendingTeam)return teamworkHint(pendingTeam);
    if(!kind)return null;
    // Before the early exit for non-terminal milestones. Neither an intermission
    // nor a previous daily payout means that this particular attempt paid again.
    if(kind==='trial'&&action==='done'){
      if(trialRewardClaim(goal.text))return rewardIssue;
      for(const step of goal.plan?.steps??[]){
        if(step.state==='skipped')continue;
        const note=obj(step.evidence)&&typeof step.evidence.note==='string'?step.evidence.note:'';
        if([step.do,step.judgment,note].some(t=>t&&trialRewardClaim(t))&&
          !this.paidCheckpoint(goal,binding,{do:step.do,judgment:step.judgment??null,claim:note},now))return rewardIssue;
      }
    }
    const rewardStep=kind==='trial'&&action==='milestone'&&
      [milestone,checkpoint?.do,checkpoint?.judgment,checkpoint?.claim].some(t=>t&&trialRewardClaim(t));
    if(rewardStep&&(!checkpoint||!this.paidCheckpoint(goal,binding,checkpoint,now)))return rewardIssue;
    if(kind==='trial'&&action==='done'&&!binding){
      const steps=localTrialChecklist(goal);
      // Core still applies goalPlanDoneIssue and rechecks mechanical probes.
      if(steps)return steps.every(s=>(s.state==='judged'||s.state==='verified')&&!s.blocker)
        ? null : '整备清单尚有未核对或受阻的步骤。先核对背包、装备和技能，无需为此开启试炼。';
    }
    if(checkpoint?.claim?.trim().startsWith(creditPrompt))return '该请求需要当前本人原单记账回执和对应待核步骤，未写入。';
    const text=action==='done'?goal.text:milestone??'';
    if(kind==='trial'&&action==='milestone'&&
      (checkpoint?[checkpoint.judgment,checkpoint.do,checkpoint.claim].some(assertsTrialReady):assertsTrialReady(text))){
      // Before the first start the server does not allocate a run. Never use
      // lastOutcome.run as the current attempt, even when the prior run won.
      if(!('run' in trial)||trial.source!=='MC_TRIAL_STATE'||!trial.fresh||trial.worldKey!==this.world||
        !this.world||trial.active||trial.participant||trial.canStart!==true){
        return '本次尚无可开场凭据。请查 mc_query trial.status，以当前世界本人 canStart:true 为准。整备完成可单独记录。';
      }
      if(binding&&(!trial.run||trial.revision===null||attemptScope(this.world,'trial','trial_tower',trial.run)!==binding)){
        return '开场资格不属于原绑定场次。请查 mc_query trial.status，先补给或组队，确认本人已参加新场后再用 '+trialRevision+' 和 restartAttempt:true。';
      }
      const conditions=checkpoint?.judgment?.split(/(?:并且|且|同时|以及|&&)/u);
      if(conditions&&conditions.length>1&&!conditions.every(assertsTrialReady)){
        return 'canStart:true 只证明可开场。请将其他验收条件拆为独立步骤，分别核对。';
      }
    }
    if(kind==='trial'&&action==='milestone'&&checkpoint&&
       /开新一轮冲层|开新一轮试炼|已确认入场|已进入试炼塔|已参赛|participant\s*[:=]+\s*true|\bactive\b.{0,16}floor\s*>\s*0/iu.test(
        [checkpoint.do,checkpoint.judgment,checkpoint.claim].join(' '))){
      const active=this.scope(goal,trial,now);
      if(!active||binding&&binding!==active)
        return '尚未核实本人参加本场试炼。开场前查询不足以确认入场，等服务器开场后查 mc_query trial.status。已发出的开场命令勿重发。';
    }
    if(!delivery&&(kind==='trial'||kind==='contract')&&action==='milestone'&&checkpoint&&planningConversationOnly(checkpoint))return null;
    const claim=kind==='trial'?trialOrdinals(checkpoint?[text,checkpoint.judgment].join(' '):text):text;
    const floorClaim=kind==='trial'&&/清场|过关|清怪|清空|通关|清完|清第|打通|已过第|击败|击杀|亲手|领奖|奖励|\bfloorCleared\s*[:=]+\s*true\b/iu.test(claim);
    const requested=kind==='trial'?Array.from(claim.matchAll(/(?:第|到|至|清)\s*(\d+)\s*层|\bfloor\s*[:=]+\s*(\d+)/giu),m=>Number(m[1]??m[2])):[];
    // Check reward assertions before the ordinary non-terminal milestone path.
    if(kind==='contract'&&this.settlement(goal,binding,now)){
      if(requiresPhysicalReward(text,checkpoint))
        return rewardReceiptSummary+'只登记本步已证实的事实，实物去向另核。';
      return null;
    }
    if(!delivery&&action==='milestone'&&!floorClaim&&!requested.length&&!/验收|通关|通过考试|交付委托|完成委托|完成副本|第\s*\d+\s*层|领奖|领取奖励/.test(text)
      &&!(kind==='contract'&&/交付|委托完成|guild claim|life claim|整单完成/u.test(text)))return null;
    if(kind==='contract'){
      const recheck=this.recheckReceipt(goal,binding,now);
      if(recheck)return recheck;
      const closed=this.contracts.delivery(this.boundContractGoal(goal,binding),now);
      if(closed&&binding&&this.belongs(closed,binding)){
        if(requiresPhysicalReward(text,checkpoint))return '公会奖励已记账，尚未确认实际箱格或本人取出。';
        return null;
      }
    }
    let row=this.match(goal,trial,now);
    // A plan originally bound by its exact title may have no target token.
    // Only the unique verified server attempt can fill that gap. A guessed
    // title, conflicting explicit reference or older run never grants credit.
    if(!row&&kind==='contract'&&!goal.target?.trim()&&binding&&
       !/\bcontract:|\brunId\b|[\w.-]+@[\w.-]+/iu.test(goal.text)){
      const same=this.facts(trial,now).filter(r=>r.kind==='contract'&&r.verified&&r.runId&&
        binding===attemptScope(this.world,'contract',r.id,r.runId));
      if(same.length===1)row=same[0];
    }
    const proof=this.trialProof, win=proof?.win;
    if(kind==='trial'&&proof&&win&&binding===proof.scope&&goal.at!==undefined&&goal.at<=win.observedAt&&
       now>=win.observedAt&&now-win.observedAt<600000&&(!row||row.runId===win.runId&&['active','floor_clear'].includes(row.phase))){
      // Keep facts(), scope() and current action eligibility strictly live.
      if(/组队|协作|同场|同行|队友|奖励|证书|交付|个人击杀/u.test(claim))return '整场通关不能证明协作、领取或其他额外条件。';
      row=win;
    }
    const query=kind==='trial'?'trial.status':kind==='exam'?'guild.exam.status':
      kind==='dungeon'&&row?'dungeon.status '+row.id:'journal';
    const reject=(why:string)=>why+'。先查 mc_query '+query+'，按原任务和场次核对，不能把完成一步、历史成绩或已提交当验收。';
    if(kind==='trial'){
      const repair=trialRepair(this.world,goal,binding,row);
      if(repair)return repair;
      const difficulty=requestedTrialDifficulty(goal.text);
      if(difficulty&&(!('run' in trial)||!trial.fresh||!trial.run||trial.run!==row?.runId||trial.runDifficulty!==difficulty))
        return '本场实际难度与目标不符或尚未确认。查 mc_query trial.status 的 globalDifficulty，selectedDifficulty 只影响下次开场。按实际场次修订目标，勿重复开场。';
      if(rewardStep)return null;
      if(/击败|击杀|打败|亲手|补刀|单杀/u.test(claim))return reject('本层回执不证明个人击杀归属。仅清场可按真实条件修订原步骤');
      const floor=requested[0],at=proof?.cleared.get(floor);
      if(floorClaim&&(requested.some(n=>n!==floor)||/[一二三四五六七八九十]\s*[-~～至到]\s*[一二三四五六七八九十]+\s*层/u.test(claim)||/\d+\s*[-~～至到]\s*\d+\s*层/u.test(claim)))
        return '单层回执无法验收跨层清场。用 '+trialRevision+'。'+floorPlan;
      if(binding&&proof&&binding===proof.scope&&at!==undefined&&now>=at&&now-at<600000&&
        (goal.at===undefined||goal.at<=at)&&requested.every(n=>n===floor)&&
        (!row?.runId||binding===attemptScope(this.world,'trial','trial_tower',row.runId))&&
        /清场|过关|清怪|清空|通关|清完|清第|通过|打通|\bfloorCleared\s*[:=]+\s*true\b/iu.test(claim)){
        if(/领奖|奖励|领取|拿到|获得|开箱|掉落|全塔|整塔|全程|全层|最后一层|所有层|全部层|证书|组队|协作|整场|公会|委托/u.test(claim))
          return reject('本层清场不证明额外条件');
        const threshold=Number(checkpoint?.judgment?.match(/\bfloor\s*>=\s*(\d+)/iu)?.[1]??0);
        if(threshold>proof.reached)return reject('本层已清场，尚无下一层本人到场回执');
        return null;
      }
      if(floorClaim&&floor&&row?.phase==='active')
        return '本场到达第'+row.floor+'层，尚无第'+floor+'层清场凭据。查 mc_query trial.status，须见本人同层 floorCleared=true，勿提前登记。';
    }
    if(!row?.runId||row.phase==='expired')return reject(kind==='exam'?'未匹配当前考试场次，蓝图名不是考题 ID，旧场次不可续用':'没有该目标的有效场次');
    if(kind==='exam'&&row.certificateOnly&&/(?:成功晋[级升]|晋[级升](?:到|至|成功|下[一个]+段|[黄金铂银钻铜白]|[A-Z0-9])|升至.{0,6}段位)/u.test(text))
      return reject('本场只确认拿证，晋级需另查 guild.exam.promotion 与当前段位');
    if(kind==='trial'&&row.verified&&!binding)return reject('试炼终局缺少原场次绑定');
    if(kind==='contract'&&(row.reward==='deposited'||row.verified&&goal.at!==undefined&&!binding))
      return reject('交付回执缺少原实例绑定');
    if(guildExamTarget(goal)&&!binding&&row.startedAt&&goal.at!==undefined&&goal.at<row.startedAt)return reject('目标登记早于本场开考');
    // A final result may validate the original binding but must not create a new one.
    if(binding&&!['failed','lost','aborted','interrupted'].includes(row.phase)){
      const scope=(guildExamTarget(goal)||kind==='contract'||kind==='trial')&&row.verified?attemptScope(this.world,row.kind,row.id,row.runId):this.scope(goal,trial,now);
      if(scope!==binding)return reject('场次已变更');
    }
    if(/领奖|领取奖励/.test(text)&&row.reward!=='claimed')return reject('未确认奖励领取');
    if(kind==='trial'){
      const floor=Math.max(0,...requested);
      if(floor){
        if(!row.floor||row.floor<floor)return reject('没有到达目标层的证据');
        if(!floorClaim&&!/通关|清空|打通|清掉|清完|通过|战胜|清场|过关|清怪|清第/.test(text)&&['active','floor_clear'].includes(row.phase))return null;
        if(row.phase==='floor_clear'&&row.floor===floor&&!/击败|击杀|打败/.test(text))return null;
      }
    }
    return row.verified?null:reject('本场未确认验收成功，状态 '+row.phase);
  }
}
