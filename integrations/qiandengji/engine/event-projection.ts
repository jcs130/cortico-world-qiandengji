import { createHash } from 'node:crypto';
import { sampledStashSlot } from './storage-trade-query.ts';
import { initialCommandSample } from './native-rpg.ts';

/** A display projection only. Never infer quest completion, permissions or
 * the receiving player from prose. This module is not mounted on other servers. */
// Both notification and direct read update a SINGLE native-rpg.profile.
// Source and sample time stay visible, even when the same timestamp is used.
const profile = /^\[原生 RPG 最近观测\] (mcagent:state\.profession|MC_RPG status) (\S+?)；/u;
export function professionView(value:string):string {
  const primary=profile.exec(value);
  const moment=primary?.[2];
  return value.split('\n').flatMap(line => {
    if (line==='[…')return [];
    if (line.startsWith('已查专用入口（不是 /mycli cast）：')) return line.replace('已查专用入口（不是 /mycli cast）：','专用入口 ').replace(/（20\d\d-\d\d-\d\dT[^）]*…$/u,'…');
    if (/^职业技能最近观测 [^ ]+：学习候选 \[\]。这是服务器清单/u.test(line))return '上次可学候选[]';
    if (line.startsWith('[原生 RPG 最近观测] ')) return line.split('。RPG等级与原版经验等级分别记录')[0]!
      .replace(profile,'[RPG $1 $2] ').replace('RPG战斗等级 ','等级').replace('当前准备技能 ','准备 ').replace('服务端余额 ','余额');
    if (line.startsWith('职业技能最近观测 ')) {
      const list=line.split('。这是服务器清单')[0]!;
      return list.replace(/^职业技能最近观测 (\S+?)：学习候选 /u,'可学候选@$1 ');
    }
    if (line.startsWith('[职业技能现读] ')) {
      const body=line.split('。mc_skills 读完整列表')[0]!.replace('；完整清单的原观察时间读 mc_skills','');
      return moment && primary && body.startsWith('[职业技能现读] '+primary[1]+' '+moment+'；职业可用：')
        ? '技能 '+body.slice(body.indexOf('；职业可用：')+6) : body;
    }
    if (line.startsWith('[职业成长] ')) return line.split('学习点与天赋点独立')[0]!.replace('[职业成长] ','');
    return line;
  }).join('\n');
}

/** Only parse the fixed native profile. A new class, source or date
 * starts with a full reading. Unknown fields must survive intact. */
export function changedProfession(line:string, prior:string):string {
  const parse = (value:string) => {
    const m=/^\[RPG (mcagent:state\.profession|MC_RPG status) (\d{4}-\d\d-\d\d)T([\d:.]+Z)\] (职业 [^；\n]+)；(等级\d+，经验 \d+)；(学习点 \d+)；(准备 [\w-]+)；(魔力 [\d.]+\/[\d.]+)；(余额[\d.]+)$/u.exec(value);
    if(!m)return;
    const at=Date.parse(m[2]+'T'+m[3]);
    if(!Number.isFinite(at))return;
    return {base:[m[1],m[2],m[4]].join('/'),clock:m[3],at,values:m.slice(5)};
  };
  const a=parse(prior),b=parse(line);
  if(!a||!b||a.base!==b.base||b.at<a.at||b.at-a.at>=180_000)return line;
  const changes=b.values.filter((v,i)=>v!==a.values[i]);
  return '[职业增量 '+b.clock+'] '+(changes.length ? changes.join('；') : '同前');
}

export function nativeStateView(text:string): {key:string;text:string;at?:number;unboundText?:string} | null {
  const state = profile.exec(text);
  if (!state || !Number.isFinite(Date.parse(state[2]!))) return null;
  // A startup sensor sample can predate the world's identity. It cannot
  // seed the next world's baseline. Leave unknown or mixed payloads intact.
  const lines=text.split('\n');
  const bootstrap=state[1]==='mcagent:state.profession' && lines.length===3 &&
    lines[0]!.startsWith(state[0]+'职业 ') &&
    lines[1]!.startsWith('[职业技能现读] '+state[1]+' '+state[2]+'；职业可用：') &&
    lines[2]!.startsWith('[职业成长] 天赋点与天赋树尚未读取。') &&
    lines.every(line=>line.length<=800 && !line.includes('\r'));
  const status=state[1]==='MC_RPG status' ? initialCommandSample(lines,state[0],state[2]!) : undefined;
  return {key:'nativeRpg:profile', text:professionView(text), at:Date.parse(state[2]!),
    ...(bootstrap || status!==undefined
      ? {unboundText:'[职业采样 '+state[1]+' '+state[2]+'] 当时世界未确认，已归档，不作当前依据。'+(status??'')} : {})};
}

// A list entry describes a destination, not arrival, access permission or
// remaining capacity. Keep both the actual world and its dimension if supplied.
function destinationIndex(text:string) {
  if (!text.startsWith('[MC 系统] MC_') || text.length >= 400) return;
  const row = /^(.+?) (?:world=([a-z0-9_:./-]{1,60}) )?dimension=([a-z0-9_:./-]{1,60}) x=(-?\d{1,8}) y=(-?\d{1,5}) z=(-?\d{1,8})(?: scope=public slots=(\d{1,3}))?$/u
    .exec(text.slice('[MC 系统] MC_'.length));
  if (!row) return;
  const [,head,world,dimension,x,y,z,slots] = row;
  const at = ' ' + dimension + (world ? '/' + world : '') + ' @(' + [x,y,z].join(',') + ')';
  if (slots) {
    const box = /^GUILD_SHARED id=([a-z0-9_-]{1,60}) name=([^\s=]{1,60})$/u.exec(head!);
    if (box) return '[公会公共箱] ' + box[1] + ' ' + box[2] + ' 容量' + slots + at;
    const overflow = /^GUILD_SHARED_OVERFLOW category=([a-z0-9_-]{1,60}) group=(\d{1,3})$/u.exec(head!);
    if (overflow) return '[公会公共溢出箱] ' + overflow[1] + ' 组' + overflow[2] + ' 容量' + slots + at;
  } else {
    const waypoint = /^WAYPOINT id=([a-z0-9_:-]{1,60})$/u.exec(head!);
    if (waypoint) return '[路标] ' + waypoint[1] + at;
    const travel = /^TRAVEL id=([^\s=]{1,80}) mana=(\d{1,5})$/u.exec(head!);
    if (travel) return '[路线] ' + travel[1] + ' 魔力' + travel[2] + at;
  }
}

// Only display verified field shapes. The raw packet is still required for
// settlement, progress and rescue checks. Never coalesce different arena runs,
// revisions, recipients, life transitions or changing mob counts.
function dungeonStatus(text:string) {
  const fields=text.slice('[MC 系统] MC_DUNGEON status '.length).split(' ');
  const slots='participant selfState globalActive globalState startAvailability canStart activityType activityLabel globalDifficulty challengeTier selectedDifficulty difficultyMode recommendedDifficulty adventurerRank globalFloor maxFloor selfFloor remainingMobs trackedMobs missingMobs outsideMobs downed anomaly searchAdvice lastOutcome lastFloor lastReason lastRunParticipant recipient';
  const data=new Map<string,string>();
  for(const token of fields){
    const m=/^([A-Za-z]+)=([a-zA-Z0-9_:.+\-\p{Script=Han}]{1,96})$/u.exec(token);
    if(!m||data.has(m[1]!))return null;
    data.set(m[1]!,m[2]!);
  }
  const v=(k:string)=>data.get(k);
  const active=v('participant')==='true';
  const keys=(slots+(active?' run revision':'')).split(' ');
  if(keys.length!==data.size || !keys.every(k=>data.has(k)) ||
    v('activityType')!=='trial_tower'||v('activityLabel')!=='试炼塔'||
    !['canStart','lastRunParticipant'].every(k=>['true','false'].includes(v(k)!)) ||
    v('anomaly')!=='none'||v('downed')!=='false'||v('missingMobs')!=='0'||v('outsideMobs')!=='0'||
    !['maxFloor','selfFloor','globalFloor','adventurerRank','remainingMobs','trackedMobs','challengeTier','lastFloor'].every(k=>/^\d{1,5}$/u.test(v(k)!)))return null;
  const history='上次 '+v('lastOutcome')+' 层'+v('lastFloor')+' 原因'+v('lastReason')+' 本人参与='+v('lastRunParticipant');
  let status:string;
  if(active){
    if(v('selfState')!=='participating'||v('globalActive')!=='true'||v('startAvailability')!=='in_progress'||
      v('canStart')!=='false'||v('selfFloor')!==v('globalFloor')||!Number(v('selfFloor'))||
      !['preparing','fighting','cleared'].includes(v('globalState')!)||!/^\d+$/u.test(v('revision')!)||
      !uuidString(v('run')))return null;
    status='本人参战 run='+v('run')+' revision='+v('revision')+' 全服'+v('globalState')+' 不可开场'
      +' 同层'+v('selfFloor')+'/'+v('maxFloor')+' 余怪'+v('remainingMobs')+' 追踪'+v('trackedMobs')
      +' 建议'+v('searchAdvice');
  }else{
    if(v('participant')!=='false'||v('selfState')!=='not_participating'||v('globalActive')!=='false'||
      v('globalState')!=='idle'||v('globalDifficulty')!=='none'||v('searchAdvice')!=='stop_no_active_run'||
      !['selfFloor','globalFloor','remainingMobs','trackedMobs'].every(k=>v(k)==='0'))return null;
    status='本人未参战，全服空闲 '+v('startAvailability')+' canStart='+v('canStart')+' 最高层'+v('maxFloor');
  }
  return {...(active?{}:{key:'trial:'+createHash('sha256').update(text).digest('hex')}),
    text:'[试炼塔] '+v('recipient')+' '+status+' 未倒地，失踪/越界计数均0。难度'+v('globalDifficulty')
      +' 阶'+v('challengeTier')+' 所选'+v('selectedDifficulty')+'('+v('difficultyMode')+') 推荐'+v('recommendedDifficulty')
      +' 冒险等级'+v('adventurerRank')+'。'+history};
}

function rescueStatus(text:string){
  const r=JSON.parse(text.slice('[MC 系统] MC_TRIAL_RESCUE_STATE '.length));
  const base='schema downed radius seconds instruction active team rescueActive participants rescueEnabled lifeState keepInventory downedTeammates downedCompanions rescueNeeded';
  if (!r||r.schema!==1 || r.downed!==false || r.rescueNeeded!==false || !Array.isArray(r.downedTeammates)
    || ('downedCompanions' in r && (!Array.isArray(r.downedCompanions) || r.downedCompanions.length > 0))
    || r.downedTeammates.length || r.keepInventory!==true || r.lifeState!=='alive' || !countValue(r.participants)
    || r.radius!==4 || r.seconds!==10 || typeof r.instruction!=='string' || !r.instruction || r.instruction.length>320 ||
    /[\p{Cc}\p{Cf}]/u.test(r.instruction))return null;
  const key='rescue:'+createHash('sha256').update(text).digest('hex');
  if (r.active===false && r.team==='' && r.rescueActive===false && r.rescueEnabled===false && r.participants===0 && only(r,base)) {
    return {key,text:'[救援] 本人未参战，存档点与救援未生效。'+r.instruction};
  }
  if (r.active!==true || !plainId(r.team) || r.participants<1 || !only(r,base+
      ' companionRevivesRemaining companionRescueWindowSeconds companionPresent companionVulnerable companionDefeated companionHealth companionCombatWitnessed')
    || typeof r.rescueActive!=='boolean' || r.rescueEnabled!==r.rescueActive || typeof r.companionPresent!=='boolean'
    || r.companionDefeated!==false || typeof r.companionCombatWitnessed!=='boolean'
    || !countValue(r.companionRevivesRemaining) || !countValue(r.companionRescueWindowSeconds))return null;
  if (r.companionPresent ? (r.companionVulnerable!==false || !Number.isFinite(r.companionHealth) || r.companionHealth<=0)
    : ('companionHealth' in r || 'companionVulnerable' in r || r.rescueActive))return null;
  return {text:'[救援] '+r.team+' 参战'+r.participants+'人 本人存活保包，无人倒地，无需救援，'
    +(r.rescueActive?'救援开启':'救援未启')+' 4格10秒。伙伴'+(r.companionPresent?'在场 生命'+r.companionHealth+' 不可受伤':'未在场')
    +' 未战败 参战见证='+r.companionCombatWitnessed+' 复起余'+r.companionRevivesRemaining+'次 窗口'+r.companionRescueWindowSeconds+'秒。'+r.instruction};
}

// The common platform help also advertises solo entry. Keep that distinct
// from the actual party condition. Do not infer credit from arena access.
function commissionHint(task:string, action:string):string {
  if (task!=='tm_companion_trial' || !action.startsWith('至少两名队友共同通关试炼场第 ')) return action;
  const m=/^至少两名队友共同通关试炼场第 ([1-9]\d*) 层；本单若要求带新人，还需符合队友等级条件。 试炼塔集合平台在主世界 ([-\w:]+)（(-?\d+,-?\d+,-?\d+)），先 \/mycli arena status；\/mycli goto arena 直达平台（(\d+)魔力）。推荐穿齐四件护甲，随身带一件近战武器和另一件可用远程武器（弓弩＋弹药、可投掷三叉戟或本职业攻击法器）。已接受组队的队友到围墙内集合，或一人单独开场。使用菜单开始或 \/mycli arena start；有缺装时先点名，再点菜单确认或用回执中的 confirm 命令入场。桥上不计入队伍。一般从第1层开场。首战练习清层后回入口，全队符合新手续练条件时，普通挑战从第2层继续。正式挑战清层自动下楼，全部通关自动返回入口平台，奖励在个人箱。已解锁第7层驿站可用 arena rest（(\d+)魔力）。$/u.exec(action);
  if (!m) return action;
  const [,floor,world,at,cost,rest]=m;
  return '本单至少两人同过第'+floor+'层，单人开场不满足；要求带新人时核队友等级。'
    +'先 /mycli arena status。组队后到主世界 '+world+'('+at+') 墙内，桥上不算。/mycli goto arena 耗'+cost+'魔力。'
    +'建议齐四甲、近战和可用远程（弓弩含弹药/投掷三叉戟/职业攻击法器）。菜单或 /mycli arena start，缺装先点名再确认，confirm 用回执。'
    +'常规从1层，首练清层返入口，全队符合新手续练时普通从2层续。正式清层自动下楼，通关返入口，奖励在个人箱。7层驿站解锁后 arena rest 耗'+rest+'魔力。';
}

// A guild board can deliver dozens of individually locked offers. Keep
// identifiers, exact lock reasons and advertised rewards. A listing is
// neither a completion nor a payout. Active and available offers keep all
// conditions; additional fields and new server formats bypass this rule.
const lockedOffer = /^\[MC 系统\] (tm_[a-z0-9_]{1,75}) ([^[\]\r\n]{1,45}?) · [^[\]\r\n]{1,512} \[(another_contract_active|completed_once|project_completed|skill_required:[a-z0-9_]{1,64}|profession_required:[a-z0-9_]{1,64}|done_today)\] · 声望\+(\d{1,4}) \/ 绿宝石×(\d{1,4})$/u;
// Only a complete, unambiguous entry receipt. Membership, warnings,
// confirmation tokens, status changes and non-successes must stay raw.
function enteredAssembly(payload:string): string|null {
  if (payload.length>4096) return null;
  try {
    const a=JSON.parse(payload);
    const all='schemaVersion phase groupRule runStarted onboardingPractice targetFloor world bounds members eligibleCount fullyReadyCount admissibleOnConfirmationCount enteredCount';
    if (!a || a.schemaVersion!==1 || a.phase!=='result' || a.groupRule!=='party_on_platform' ||
        !only(a,all) || a.runStarted!==true || a.onboardingPractice!==false ||
        !countValue(a.targetFloor) || a.targetFloor<1 || !plainId(a.world) ||
        !Array.isArray(a.members) || !a.members.length || a.members.length>4 ||
        ![a.eligibleCount,a.fullyReadyCount,a.admissibleOnConfirmationCount,a.enteredCount].every(n=>n===a.members.length)) return null;
    const {min,maxBlock:max}=a.bounds;
    if (!only(a.bounds,'min maxBlock') || ![min,max].every(p=> Array.isArray(p) && p.length===3 && p.every(Number.isSafeInteger)) ||
        !min.every((x:number,i:number)=>x<=max[i])) return null;
    const ids=new Set<string>(), roster:string[]=[];
    for (const p of a.members) {
      if (!p || !only(p,'name uuid status reason canEnterOnConfirmation detail nextCommand missingEquipment') ||
          !plainId(p.name) || !uuidString(p.uuid) || ids.has(p.uuid.toLowerCase()) ||
          p.status!=='entered' || p.canEnterOnConfirmation!==true || p.reason!=='' || p.detail!=='' ||
          p.nextCommand!=='/mycli arena status' || !Array.isArray(p.missingEquipment) || p.missingEquipment.length) return null;
      ids.add(p.uuid.toLowerCase());
      roster.push(p.name+'@'+p.uuid);
    }
    return '[试炼集合] 非首练，已开场，目标'+a.targetFloor+'层，非通关。平台内组队 '+a.world+' ['+min+']–['+max+']。'
      +roster.length+'人均就绪入场 '+roster.join(' ')+'。/mycli arena status';
  } catch { return null; }
}

// Only a complete preview row from a verified system producer. Never
// coalesce live progress, acceptance, completion or payout receipts.
function guildOccupied(readiness:unknown,now:number) {
  const r=readiness as {at?:number;gates?:unknown};
  return typeof r?.at==='number' && now>=r.at && now-r.at<1500 &&
    Array.isArray(r.gates) && r.gates.some(g=>g?.tool==='command:accept' && g.occupied===true &&
      Number.isSafeInteger(g.until) && g.until>now);
}
function offerListing(text:string,occupied:boolean) {
  if (text.length>540 || !text.startsWith('[MC 系统] ')) return;
  const row=/^\[MC 系统\] ([a-z][a-z0-9_]{1,75}) ([^\[\]·\r\n]{1,50}) · ([^\[\]·\r\n]{1,320}) · ((?:公会)?声望\+\d{1,4}(?: \/ 绿宝石×\d{1,4})?) \[([^\[\]\r\n]{1,36})\]$/u.exec(text);
  if (!row) return;
  const [,id,,,reward,status]=row;
  const pair=reward!.includes(' / ') && !reward!.startsWith('公会');
  const daily=/^db_\d{8}_[a-z][a-z0-9_]*$/u.test(id!);
  const name=daily && pair && (status==='可接'||status==='今日已完成') ? '每日' :
    id!.startsWith('db_') || id!.startsWith('tm_') ? undefined :
    !pair && /^公会声望\+\d+$/u.test(reward!) && status==='another_contract_active' ? '生活' :
    pair && /^(?:感知|规划|语言)\|可接$/u.test(status!) ? '常驻' : undefined;
  if(!name) return;
  if (occupied) {
    // The validated view at delivery is newer than the listing, and lives
    // only in the display. Preserve the row id and distinguish daily history.
    const header='['+name+'委托目录] 投递时本人已有在办，不接新单，保留原单。明细按 ID 查 mc_messages。';
    const short=id+' '+row[2]+(status==='今日已完成'?' [今日已完成]':name==='常驻'?' '+status!.split('|')[0]:'');
    return {text:header+' '+short,series:{group:'occupied:'+name,header,row:short,
      repeated:'['+name+'委托目录] 本人仍在办，勿另接，列表未变',
      listing:{id:id!,digest:createHash('sha256').update(text).digest('hex')}}};
  }
  return {text,series:{group:'preview:'+name,header:'['+name+'委托列表] 只供预览，接取须核实本人空位，领奖另核',
    row:text.slice('[MC 系统] '.length),repeated:'['+name+'委托列表] 条件与奖励预览未变',
    listing:{id:id!,digest:createHash('sha256').update(text).digest('hex')}}};
}

// Only project exact system advisories with a capture time and a live,
// same-connection delivery. An ETA is neither a disconnect nor a restart.
// The host scopes the key to one delivery batch, body, realm and dimension.
function maintenanceView(text:string,now:number,sample:string) {
  if(!text.startsWith('[MC 系统] [维护')) return;
  const at=Date.parse(sample);
  if (!Number.isFinite(at) || !Number.isFinite(now) || at>now) return;
  const key='server:maintenance';
  if(text==='[MC 系统] [维护取消] 本次重启已取消；请等待新的维护通知。'){
    if(now-at>=600_000) return;
    return {key,at,text:'[MC 系统] [维护取消] 本次重启已取消，旧倒计时失效。安全后按现场续原目标，后续以新公告为准。'};
  }
  const m=/^\[MC 系统\] \[维护预告\] ([1-9]\d?)(分钟|秒)后更新重启至 (\d{1,4}(?:\.\d{1,4}){2,3})。请回到安全处，结束当前操作，暂勿开启新副本。$/u.exec(text);
  if(!m) return;
  const elapsed=now-at>=Number(m[1])*(m[2]==='秒'?1000:60_000);
  const status=elapsed?'预告时间已过，重启未确认，查最新公告。':'';
  return {key,at,text:'[MC 系统] [维护预告] 公告时预计'+m[1]+m[2]+'后更新重启至 '+m[3]+'。'+status+
    '回安全处收尾，暂勿开启新副本。临时通知，勿抄入长期记忆。'};
}

export function systemStateView(text:string, delivery?:{readiness:unknown;now:number}, sampledAt?:string): {key?:string;at?:number;text:string;recap?:string;
    series?:{group:string;header:string;row:string;repeated?:string;
      listing?:{id:string;digest:string};
      index?:{label:string;lookup:string;id:string;bucket:string}}} | null {
  if (delivery && sampledAt) {
    const notice=maintenanceView(text,delivery.now,sampledAt);
    if (notice) return notice;
  }
  if (sampledAt && text.startsWith('[MC 系统] MC_STASH ')) return sampledStashSlot(text,sampledAt)??null;
  const occupied=!!delivery && guildOccupied(delivery.readiness,delivery.now);
  if(occupied) {
    if(text==='[MC 系统] /mycli guild engineering <ID> 看步骤与坐标；guild accept <ID> 接单；guild verify 验收；guild claim 交付。')
      return {text:'[公会] 投递时已有在办，勿另接。/mycli guild engineering <ID> 看步骤与坐标，guild verify 验收，guild claim 交付。'};
    if(text==='[MC 系统] 每日轮换开放约 6 张；当日完成 3 个不同维度，声望 +20%。用 /mycli guild accept <ID> 接单；完成后 /mycli guild claim 交付。')
      return {text:'[公会] 投递时已有在办，勿另接。日换约6张，当日完成3个不同维度声望+20%。完成后 /mycli guild claim 交付。'};
  }
  const offer=offerListing(text,occupied);
  if(offer) return offer;
  const lock = text.startsWith('[MC 系统] tm_') && lockedOffer.exec(text);
  if (lock) {
    const [,id,title,requirement,rep,emeralds] = lock;
    return { key:'guildOffer:'+createHash('sha256').update(text).digest('hex'),
      series:{group:'locked:'+requirement,repeated:'[委托索引] 锁定条目与上次一致',
        header:'[委托索引 '+requirement+'] 以下均锁定，末两数为奖励预览 声望/绿宝石',
        index:{id:id!,bucket:requirement!,label:'[委托索引] 锁定',lookup:'奖励仅预览。历史明细 mc_messages {query:"tm_",limit:20}，过期重查。'},
        row:id+' '+title+' '+rep+'/'+emeralds},
      text:'[委托索引] ' + id + ' ' + title + ' [' + requirement + '] 奖励预览 声望+' + rep + ' 绿宝石×' + emeralds };
  }
  if (text.startsWith('[MC 系统] 【背包快满】')) {
    // No slot or accepted deposit in this variant, only an inventory count
    // and instructions to preview. Pending deliveries and new formats pass through.
    const m=/^\[MC 系统\] 【背包快满】随身背包只剩 (\d+) 格。个人箱 (\d+)\/(\d+) 格，余 (\d+) 格。箱内 (\d+) 件（武器及法器 (\d+)、防具 (\d+)、消耗品 (\d+)、其他 (\d+)）。 用 \/mycli inventory store --dry-run 查看可存物资。多个快捷栏放着同类普通材料时，\/mycli help inventory store 可查按材料指定随身保留数量的用法。 清杂物 \/mycli inventory clean，捐余物 \/mycli inventory donate；均可加 --dry-run。$/u.exec(text);
    if (!m) return null;
    const totals=m.slice(1).map(Number);
    if (!totals.every(Number.isSafeInteger) || totals[1]! + totals[3]! !== totals[2] ||
        totals.slice(5).reduce((a,b)=>a+b,0)!==totals[4]) return null;
    const [,free,used,total,rest,count,weapons,armor,consumables,other]=m;
    const current='[快满] 包余'+free+'格 箱'+used+'/'+total+'格余'+rest+' 共'+count+'件';
    return {key:'stash:hint:'+createHash('sha256').update(text).digest('hex'),
      text:current+' 武/法'+weapons+' 防具'+armor+' 消耗'+consumables+' 其他'+other
        +'。可预览 /mycli inventory store --dry-run，指定保留量查 /mycli help inventory store；清杂 /mycli inventory clean 捐余 /mycli inventory donate 均可--dry-run。',
      recap:current+'。明细及预览建议同前。'};
  }
  if (text.startsWith('[MC 插件] 【背包快满】')) {
    // Preserve both full command forms. Never turn server suggestions into
    // claims of a deposit or permission for a destructive action.
    const m=/^\[MC 插件\] 【背包快满】随身背包只剩 (\d+) 格。个人箱 (\d+)\/(\d+) 格，余 (\d+) 格。箱内 (\d+) 件（武器及法器 (\d+)、防具 (\d+)、消耗品 (\d+)、其他 (\d+)）。 建议 \/mycli inventory store，整批成功远程存入只耗2魔力。若只存一类，可先存「([^「」\n]{1,48})」×(\d+)，用 \/mycli arena stash putslot (\d+) \11。 清杂物 \/mycli inventory clean，捐余物 \/mycli inventory donate；均可加 --dry-run。$/u.exec(text);
    if(!m)return null;
    const [,free,used,total,rest,count,weapons,armor,consumables,other,item,n,slot]=m;
    return {key:'stash:hint:'+createHash('sha256').update(text).digest('hex'),
      text:'[快满] 包余'+free+'格 箱'+used+'/'+total+'格余'+rest+' 共'+count+'件 武/法'+weapons+' 防具'+armor+' 消耗'+consumables+' 其他'+other
        +'。建议 /mycli inventory store（整批成功2魔力）或「'+item+'」×'+n+' /mycli arena stash putslot '+slot+' '+n
        +'。清杂 /mycli inventory clean 捐余 /mycli inventory donate 均可--dry-run。'};
  }
  // A world-wide entrance broadcast does not imply that the recipient
  // joined. Keep both positions, the actual world and the participation bit.
  const entrance=/^\[MC 系统\] MC_DUNGEON entrance dimension=([a-z0-9_.-]+:[a-z0-9_./-]+) x=(-?\d{1,8}) y=(-?\d{1,8}) z=(-?\d{1,8}) chestX=(-?\d{1,8}) chestY=(-?\d{1,8}) chestZ=(-?\d{1,8}) scope=public participant=(true|false)$/u.exec(text);
  if (entrance) return {text:'[试炼入口·全服] '+entrance[1]+' ('+entrance.slice(2,5)+') 箱('+entrance.slice(5,8)+') 本人'+(entrance[8]==='true'?'参赛':'未参赛')};
  if (text==='[MC 系统] 【查看个人箱汇总】 /mycli arena stash summary ⟨点击「【查看个人箱汇总】 /mycli arena stash s」→执行 /mycli arena stash summary⟩')
    return {text:'[查看个人箱汇总·可点] /mycli arena stash summary'};
  if (text.startsWith('[MC 系统] 本人试炼：未参赛；全服试炼：')) {
    const idle='[MC 系统] 本人试炼：未参赛；全服试炼：目前空闲，达标玩家可主动开场，无需等服务器公告。只有参赛者获得本轮奖励。本人下一步：';
    const onPlatform='已到集合平台。发起人与同平台的已组队队友可免费入场，装备不足会先点名，可再确认。桥上不计入队伍。本队从第1层开场。清层恢复并自动下楼，全部通关自动返回入口平台。。建议命令：/mycli arena start。';
    if (text===idle+onPlatform) return {text:'[试炼] 本人未参赛，仅参赛有奖。全服空闲，已到平台。达标可主动 /mycli arena start，从1层开场。本人及同平台队友免费，桥上不算。缺装点名后可确认。清层恢复自动下楼，通关返入口。'};
    const wait=/^\[MC 系统\] 本人试炼：未参赛；全服试炼：目前冷却中，结束后可主动开场。只有参赛者获得本轮奖励。本人下一步：试炼开场冷却还剩(\d+)秒，先做其他冒险。建议命令：\/mycli dungeon list。$/u.exec(text);
    if (wait)
      return {text:'[试炼] 本人未参赛，仅参赛有奖。全服冷却余'+wait[1]+'秒后可主动开场。建议先 /mycli dungeon list'};
  }
  const entryPrefix='[MC 系统] MC_TRIAL_ASSEMBLY ';
  if (text.startsWith(entryPrefix)) {
    const status=enteredAssembly(text.slice(entryPrefix.length));
    return status ? {text:status}:null;
  }
  const index = destinationIndex(text);
  if (index) return {key:'guildIndex:'+text, text:index};
  if(/^\[MC (?:系统|插件)\] \{"type":"MC_MARKET_STATUS"/u.test(text)) {
    try {
      const r=JSON.parse(text.slice('[MC 系统] '.length));
      if(r.schemaVersion===1 && r.type==='MC_MARKET_STATUS' && plainId(r.task) && plainId(r.phase) &&
          Object.keys(r).every(k=>['type','schemaVersion','phase','task','progress','target','remaining','command','nextCommand','summary','nextAction'].includes(k)) &&
          [r.progress,r.target,r.remaining].every(n=>Number.isSafeInteger(n)&&n>=0) && r.remaining>0 && r.target===r.progress+r.remaining &&
          r.summary===`本阶段已记录 ${r.progress}/${r.target}，还差 ${r.remaining}` &&
          (r.command==='/mycli guild status' || r.command==='/mycli arena status') && r.nextCommand===r.command
          && typeof r.nextAction==='string' && r.nextAction.length<=480 && !/[\p{Cc}\p{Cf}]/u.test(r.nextAction)) {
        const line=`[委托读数] ${r.task} ${r.phase} ${r.progress}/${r.target}，余${r.remaining}。服务端建议 ${commissionHint(r.task,r.nextAction)} ${r.command}`;
        // No session id. Merge only exact duplicates with identical instructions.
        return {key:'market:'+createHash('sha256').update(text).digest('hex'),text:line,
          recap:`[委托读数] ${r.task} ${r.phase} ${r.progress}/${r.target}，余${r.remaining}。建议同前 ${r.command}`};
      }
    } catch { return null; }
  }
  if (text.startsWith('[队伍] 在线 ')) {
    return {key:'party',text:text.split('若约好组队试炼且尚未通知')[0]!};
  }
  if (text.startsWith('[MC 系统] MC_TRIAL_RESCUE_STATE ')) {
    try { return rescueStatus(text); } catch { return null; }
  }
  if (text.startsWith('[MC 系统] MC_DUNGEON status ')) return dungeonStatus(text);
  return null;
}

const trialTitle='[当前试炼；历史成绩不能当作本次通关]\n';

/** Only a validated self reading can replace the preview. Keep the literal
 * source, run and revision. No inference from chat, a stage name, the party
 * roster, or a previous victory. The decision object and journal are untouched. */
function trialSummary(text:string):string|null {
  if(!text.startsWith(trialTitle) || text.length>4096) return null;
  try {
    const r=JSON.parse(text.slice(trialTitle.length));
    if(!r || !only(r,'source run revision participant active canStart worldKey party floor remainingMobs floorCleared observedAtMs guidance terminal fresh status requiresStatusRead query meaning')
      || r.source!=='MC_TRIAL_STATE' || r.query!=='trial.status' || typeof r.fresh!=='boolean'
      || r.status!==(r.fresh?'observed':'stale') || r.terminal!==undefined
      || r.requiresStatusRead!==!r.fresh || typeof r.active!=='boolean' || typeof r.participant!=='boolean'
      || !(r.run===null||plainId(r.run)) || !(r.revision===null||countValue(r.revision))
      || !(r.worldKey===undefined||plainId(r.worldKey)) || !countValue(r.floor)
      || !(r.remainingMobs===null||countValue(r.remainingMobs)) || !countValue(r.observedAtMs)
      || !(r.canStart===undefined||typeof r.canStart==='boolean')
      || (r.fresh?typeof r.floorCleared!=='boolean':r.floorCleared!==null||r.canStart!==undefined||r.guidance!==null||r.party!==undefined))return null;
    if(r.floorCleared && !(r.active && r.participant && r.run && r.revision!==null && r.floor && r.remainingMobs===0))return null;
    const stamp='@'+r.observedAtMs+' '+(r.worldKey??'世界未定')+' 场次'+(r.run??'未知')+' 版'+(r.revision??'未知');
    if(!r.fresh)return '[试炼旧采样] '+stamp+'，已过期。参赛、层数、通关及开场条件须重查 trial.status。';
    const rows=['[试炼采样] '+stamp,(r.active?'进行中':'未在进行')+' '+(r.participant?'本人参赛':'本人未参赛，所在区域另核'),
      r.floor+'层 余怪'+(r.remainingMobs??'未知')+' '+(r.floorCleared?'本层已清，未验整局':'本层未验通过'),
      '可开场'+(r.canStart===undefined?'未知':r.canStart?'是':'否')];
    if(r.party!==undefined) {
      const p=r.party;
      if(!r.participant || !r.active || !p || !only(p,'presentCount presentPlayers presentCompanions')
        || ![p.presentPlayers,p.presentCompanions,p.presentCount].every(countValue)
        || p.presentCount!==p.presentPlayers+p.presentCompanions)return null;
      rows.push('本层玩家'+p.presentPlayers+' 伙伴'+p.presentCompanions+'，人数非协作验收');
    }
    const g=r.guidance;
    if(g!==null && g!==undefined) {
      if(!only(g,'source automaticExecution reason nextAction nextCommand verifyCommand entryTravel') ||
         g.source!=='server'||g.automaticExecution!==false || (g.reason!==undefined&&!plainId(g.reason)))return null;
      if(g.reason)rows.push(g.reason);
      if(g.nextCommand && /^\/mycli [a-z_. -]{1,56}$/u.test(g.nextCommand))rows.push('建议未执行 '+g.nextCommand);
    }
    rows.push('历史非凭证，完整条件查 trial.status');
    const summary=rows.join(' ');
    return summary.length<=350 ? summary : null;
  } catch { return null; }
}

/** The host preview slices at 350, often between canStart and fresh. Restore
 * the full field only when it belongs to this very preview and can be rendered
 * without exceeding that budget. Unknown shapes retain the old contract. */
export function trialArchiveField(preview:string,raw:string):string {
  return preview.length===350 && raw.length>350 && raw.slice(0,349)+'…'===preview && trialSummary(raw) ? raw : preview;
}

export function packSceneView(key:string, text:string) {
  if (key==='currentTrial' && text.length>350) return trialSummary(text)??text;
  if (key === 'nativeRpg') return professionView(text);
  // Only the precise no-current-run sentinel. Active floors, payouts and
  // any new server fields must survive verbatim.
  if (key === 'currentTrial' && text === '[当前试炼；历史成绩不能当作本次通关]\n{"source":"server","fresh":false,"status":"unverified","floorCleared":null,"query":"trial.status"}')
    return '[试炼] 无现读，未验层数。历史不算本次，查trial.status。';
  if (key === 'communication' && text.startsWith('[聊天频道服务端观测] ')) return text
    .replace('[聊天频道服务端观测] ','[频道] ').replace('普通文字：同一实际世界附近 ','同世界近距')
    .replace('!内容为单次全服喊话（本人已获权限）','!单次全服已授权').replace('私聊：本人已获权限，服务端命令 ','私聊已授权 ')
    .replace('@名字不扩大范围；传输成功不证明收到、听见或已读。','@不扩圈；发出≠送达。');
  if (key === 'rpgProgress') return text
    .replace(/已接 (\d+)（进行中 (\d+)、暂停 0、待交付 0、待领奖 0、受阻 0）/gu,'已接$1/进行$2')
    .replace('[本服当前实证，未验不算完成] ','[实证] ');
  if (key === 'guildState' && text==='[公会历史采样已过期] 当前委托与奖励未知，需要时查 mc_query journal。') return '[公会过期，委托奖励待查]';
  if (key === 'guildState') return text
    .replace('最新服务端状态原文（阶段以此为准）：','[现阶段] ')
    .replace('最近明确阶段观察：','[最近明确阶段] ')
    .replace('；后续仅计数的回执不代表阶段变化。','；仅计数≠换阶段。')
    .replace('历史接单及验收要求原文（不代表当前阶段；阶段变化后以最新状态为准）：','[历史接单·非现阶段] ')
    .replace(/(（从第1层开始，清层自动下楼；非遗迹dungeon）)\1/gu,'$1');
  if (key === 'messages' && /^\[千灯纪历史消息索引\]/u.test(text))
    return text.split('mc_messages list/search')[0]!;
  if (key === 'companions') return text
    .replace(/本次未观察到，不证明未传送、掉队或死亡。无需为等伙伴而冻结自身任务；跟随由实际配置和服务端处理。/gu,'未见，状态未知。')
    .replace(/\[伙伴当前观察；旧服务端采样不覆盖此项\]/gu,'[伙伴现况]')
    .replace(/不证明未传送、掉队或死亡。无需为等伙伴而冻结自身任务；跟随由实际配置和服务端处理。/gu,'状态未知。')
    .replace(/\[随行角色的最近服务端记录；身份与归属已确认，后续变化须查询\]/gu,'[伙伴旧采样]')
    .replace(/ 历史死亡 [^；\n]+；最近确认存活 [^；\n]+；遗物另查。/gu,'（旧死亡后已确认存活）')
    .replace(/ 恢复见证 \d{4}-\d\d-\d\dT[^（\n]+（不是实际复活时间；持久保存=true…$/u,'（旧恢复已记录）')
    .replace(/当时存活，生命/gu,'曾存活HP').replace(/当时工作=/gu,'工作').replace(/当时坐下=false，可移动=true/gu,'当时未坐可移动')
    .replace(/([\dTZ:.-]{20,35}Z)([^\n]*?) 交谈契约（\1）：同世界附近点名“([^”\n]{1,48})，跟我走吧”，范围=(\d+)格；这是公开聊天。主人工作仍用 mc_companions chat → receipt，发送不…$/gmu,
      '$1$2 同次采样协议：同世界$4格内点名$3属公开，主人工作用 mc_companions chat 核回执…')
    .replace(/（历史采样，当前身体\/位置待重读）/gu,'（历史）')
    .replace(/，历史采样位置（非当前位置）=/gu,'，旧址=')
    .replace(/ 恢复见证 (\d{4}-\d\d-\d\dT[^（\n]+)（不是实际复活时间；持久保存=true）。/gu,' 见证@$1，复活时间未知。')
    .replace(/（旧死亡后已确认存活） (?:恢复见证 [\dT:Z.-]+…$|见证@[\dT:Z.-]+，复活时间未知。)/gu,'（历史存活见证，复活时间未知）')
    .replace(/(?:，采样位置|，旧址)=([^ \n]+) \[(-?[\d.]+),(-?[\d.]+),(-?[\d.]+)\]/gu,(_,dim:string,x:string,y:string,z:string)=>
      [x,y,z].every(n=>Number.isFinite(Number(n)))?'，旧址≈'+dim+' ['+[x,y,z].map(n=>Number(n).toFixed(1)).join(',')+']':_);
  return text;
}

// The low-level chat copy can already be longer than the host's text budget.
// Extract a view before that bound, after verifying provider and channel. These
// fields are for reading only. Authority, chat and quest logic use the originals.
type Display = { key?:string; text:string; at?:number };
const plainId=(v:unknown):v is string=>typeof v==='string' && /^[a-zA-Z0-9_:.+-]{1,100}$/u.test(v);
const shortName=(v:unknown):v is string=>typeof v==='string' && v.length>0 && v.length<=48 && !/[\p{Cc}\p{Cf}]/u.test(v);
const listNumbers=(...values:unknown[])=>values.every(v=>typeof v==='number' && Number.isFinite(v));

// Project individual receipts without merging slots, transaction IDs or page
// boundaries. The original packet remains in both event ledgers.
const uuidString=(v:unknown)=>typeof v==='string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu.test(v);
const countValue=(v:unknown):v is number=>Number.isSafeInteger(v) && Number(v)>=0;
const only=(r:object,allowed:string)=>Object.keys(r).every(k=>allowed.split(' ').includes(k));

// Pure visual cast captions, with no outcome, target, cost, or danger.
// A repeat stays in the event stream and the next turn's context, but
// does not by itself ask the model for another decision.
const castTitles = new Set([
  '[Minecraft] 屏幕大字:柔和的光，抚平伤痛',
  '[Minecraft] 屏幕副标题:✦ 圣愈术 ✦',
  '[Minecraft] 屏幕大字:回响打击',
  '[Minecraft] 屏幕副标题:✦ 技能发动 ✦',
]);
export class SkillTitleCadence {
  private scope?:string;
  private sent=new Map<string,number>();
  reset(){ this.scope=undefined; this.sent.clear(); }
  piggyback(scope:string, text:string, now:number):boolean {
    if (scope!==this.scope) { this.reset(); this.scope=scope; }
    if (!scope || !Number.isFinite(now) || !castTitles.has(text)) return false;
    const at=this.sent.get(text);
    if (at!==undefined && now>=at && now-at<60_000) return true;
    this.sent.set(text,now);
    return false;
  }
}

type TrackReading = {
  id: string; player: string; x: number; y: number; z: number; distance: number; at: number;
};

/** A tracker title changes on every camera turn. This is a status reading,
 * not a quest stage transition. Keep raw receipts for replay and the HUD.
 * This object belongs to one bridge connection, never a global cache. */
export class TrackingBarCadence {
  private last?: TrackReading;
  private sent?: TrackReading;
  private partition?: string;

  reset() { this.partition=undefined; this.last=undefined; this.sent=undefined; }

  archiveOnly(partition:string, bar:unknown, text:string, at:number):boolean {
    if (!bar || typeof bar!=='object' || !partition || !Number.isFinite(at)) return false;
    const b=bar as Record<string,unknown>;
    if (b.kind!=='status' || typeof b.id!=='string' || !uuidString(b.id)) return false;
    const m=/^\[Minecraft\] 追踪 ([A-Za-z0-9_]{1,16}) [↑↗→↘↓↙←↖●] (\d{1,8}) 格 · (?:同一高度|[高低] \d{1,4} 格) · (-?\d{1,8}), (-?\d{1,4}), (-?\d{1,8}) 状态条进度为 100%。$/u.exec(text);
    if (!m || (b.reason!=='stage' && b.reason!=='appeared') || !only(b,'id kind reason')) {
      if(this.last?.id===b.id) this.reset();
      return false;
    }
    const point:TrackReading={id:b.id,player:m[1]!,distance:Number(m[2]),x:Number(m[3]),y:Number(m[4]),z:Number(m[5]),at};
    const last=this.last, sent=this.sent;
    this.last=point;
    const quiet=this.partition===partition && b.reason==='stage' && last && sent
      && last.id===point.id && last.player===point.player
      && at>=last.at && at-last.at<15_000 && at-sent.at<30_000
      // A sudden distance jump or a new destination is useful immediately.
      && Math.abs(last.distance-point.distance)<18
      && Math.hypot(point.x-sent.x,point.y-sent.y,point.z-sent.z)<8
      // Deliver proximity and separation with hysteresis to avoid edge chatter.
      && !(point.distance<=6 && sent.distance>6)
      && !(point.distance>=12 && sent.distance<=6)
      && !(point.distance<=24 && sent.distance>24)
      && !(point.distance>=36 && sent.distance<=24);
    this.partition=partition;
    if (quiet) return true;
    this.sent=point;
    return false;
  }
}

function tradeItem(value:unknown):string|null {
  if(!value || typeof value!=='object') return null;
  const item=value as Record<string,unknown>;
  if(!only(item,'id count name details enchantments') || !plainId(item.id) || !shortName(item.name)
    || !countValue(item.count) || !item.count || item.details!=='' || !item.enchantments
    || typeof item.enchantments!=='object' || Array.isArray(item.enchantments) || Object.keys(item.enchantments).length) return null;
  return JSON.stringify(item.name)+'('+item.id+')×'+item.count;
}

// A four-row listing easily exceeds the host's generic 1k text preview.
// Only normalize a complete read-only page. Never turn a quote into a receipt
// or an account UUID into a session entity id.
export function tradeView(r:Record<string,unknown>):Display|null {
  const mode=r.mode;
  const label=mode==='buy'?'买入':mode==='sell'?'卖出':mode==='merchant'?'商人':mode==='all'?'目录':null;
  if(!only(r,'schema type mode query page pages total merchantCount observedAt scope truncated unavailableMerchants shopkeepers nextStep offers')
    || r.schema!==1 || r.type!=='offers' || !label || (r.query!=='' && !shortName(r.query))
    || (mode==='merchant' && !/^[sv]-[0-9a-f]{8}$/.test(r.query))
    || r.scope!=='loaded_merchants_only' || r.truncated!==false || r.shopkeepers!=='ready'
    || r.unavailableMerchants!==0 || !countValue(r.observedAt) || !r.observedAt
    || !countValue(r.page) || !r.page || !countValue(r.pages) || r.pages<r.page
    || !countValue(r.total) || !countValue(r.merchantCount) || !Array.isArray(r.offers)
    || r.offers.length>r.total || r.offers.length>4) return null;
  if (!r.offers.length) {
    if(r.page!==1 || r.pages!==1 || r.total!==0 || r.merchantCount!==0
      || r.nextStep!=='换物品名或等商人所在区块加载后重查；这不代表全世界无人出售。注意 trade buy/sell 仅查报价不扣款，实际购买需到商人旁右键交易。') return null;
    return {text:'['+label+'报价·非成交] '+JSON.stringify(r.query)+' 仅已加载商人中 0 条。换物品或到场加载后再查，不能推断全服无货。@'+r.observedAt};
  }
  if(!r.merchantCount
    || r.nextStep!=='trade info <商人ID> 查看，trade locate <商人ID> 定位，步行到场右键交易。') return null;
  const lines:string[]=[];
  for(const o of r.offers) {
    if(!o || typeof o!=='object' || !only(o,'merchantId uuid entityUuid name profession source recipe direction costs result outOfStock remainingUses observedAt priceScope location')
      || !uuidString(o.uuid) || !uuidString(o.entityUuid) || !shortName(o.name) || !shortName(o.profession)
      || !countValue(o.recipe) || o.observedAt!==r.observedAt || typeof o.outOfStock!=='boolean'
      || (o.direction!=='player_buys' && o.direction!=='player_sells')
      || (mode==='buy' && o.direction!=='player_buys') || (mode==='sell' && o.direction!=='player_sells')
      || (mode==='merchant' && o.merchantId!==r.query)
      || !Array.isArray(o.costs) || o.costs.length<1 || o.costs.length>2) return null;
    const shop=o.source==='shopkeepers';
    if(o.merchantId!==(shop?'s-':'v-')+o.uuid.slice(0,8) || !(shop
      ? o.priceScope==='viewer_quote' && !('remainingUses' in o)
      : o.source==='vanilla' && o.priceScope==='current_recipe_reference' && o.entityUuid===o.uuid && countValue(o.remainingUses))) return null;
    const pos=o.location, item=tradeItem(o.result), costs=o.costs.map(tradeItem);
    if(!item || costs.includes(null) || !pos || !only(pos,'world x y z') || !plainId(pos.world)
      || ![pos.x,pos.y,pos.z].every(Number.isSafeInteger)) return null;
    lines.push(o.merchantId+' '+JSON.stringify(o.name)+'/'+JSON.stringify(o.profession)+' '+pos.world+' ['+[pos.x,pos.y,pos.z]+'] #'+o.recipe+
      (o.direction==='player_sells'?' 玩家卖':' 玩家买')+(shop?' 个人报价':' 配方参考余'+o.remainingUses)+' '+costs.join('+')+'→'+item+(o.outOfStock?' 缺货':' 未报缺货'));
  }
  const text='['+label+'报价·非成交] '+JSON.stringify(r.query)+' 页'+r.page+'/'+r.pages+' 共'+r.total+'项/'+r.merchantCount+
    '商人 仅已加载，未报不可用，商店就绪 @'+r.observedAt+'\n'+lines.join('\n')+
    '\n商人ID仅供 trade info/locate。到场右键，use 先近查 target 类型及整数 entityId，勿用商人ID或UUID。#配方序号不能当槽号或直接作交易 index。';
  if(text.length>900)return null;
  if(r.offers.some(o=>o.source==='shopkeepers')){
    // No entity targeting inferred from a server quote. Keep every offer and
    // the original ID guard even if the optional note would exceed the budget.
    const scope='s- 商店不计入村民收购，查 /mycli village villagers 找不同职业。';
    const projection='可能显示为 player。仅核实同名同位置商人投影后，才用现场整数 entityId 和 target:"player" 空手查窗，勿点普通玩家。';
    for(const note of [scope+projection,scope,'s- 商店不计入村民收购。']){
      if(text.length+1+note.length<=900)return {text:text+'\n'+note};
    }
  }
  return {text};
}

const economyCommon='schemaVersion requestId action queryOnly success reason item quantity balance pending currency balanceAvailable balanceCommand walletAlias';
const validRecycleSlot=(source:unknown,slot:unknown)=>countValue(slot)
  && (source==='bag'?slot<=35:source==='chest' && slot>=1 && slot<=540);

// Never unpack the opaque item or turn display text into a command. The original
// packet (including the item blob) stays in the body journal under its cursor.
function economyItem(input:unknown) {
  const item=input as Record<string,unknown>;
  if (!item || typeof item!=='object' || !only(item,'id quantity name enchantments damage maxDurability remainingDurability componentHash serializedItemBase64')
    || !plainId(item.id) || !shortName(item.name) || !countValue(item.quantity) || !item.quantity
    || !countValue(item.damage) || !countValue(item.maxDurability) || !countValue(item.remainingDurability)
    || item.remainingDurability+item.damage!==item.maxDurability || !Array.isArray(item.enchantments)
    || typeof item.componentHash!=='string' || !/^[0-9a-f]{64}$/i.test(item.componentHash)
    || typeof item.serializedItemBase64!=='string' || !/^[a-zA-Z\d+/]+=*$/u.test(item.serializedItemBase64)) return null;
  const enchants=JSON.stringify(item.enchantments);
  if (enchants.length>300) return null;
  return {quantity:item.quantity, component:item.componentHash,
    label:item.id+' '+JSON.stringify(item.name)+'×'+item.quantity+
      ' 耐久'+item.remainingDurability+'/'+item.maxDurability+' 附魔'+enchants};
}

function economyView(r:Record<string,unknown>):Display|null {
  if (r.schemaVersion!==1 || !uuidString(r.requestId) || r.currency!=='金币' || r.balanceAvailable!==true || !countValue(r.balance)
    || r.balanceCommand!=='/mycli trade wallet' || r.walletAlias!=='/mycli arena wallet') return null;
  const common=economyCommon;
  const account=' 余额'+r.balance+'金币，非待对账 #'+r.requestId;
  if (r.action==='recycle_list_end' && r.queryOnly===true && r.success===true && r.reason==='ok' && r.pending===false
    && only(r,common+' page pages total') && r.item===null && r.total===r.quantity
    && countValue(r.total) && countValue(r.page) && r.page>0 && countValue(r.pages) && r.pages>=r.page)
    return {text:'[回收清单页尾·只读] 页'+r.page+'/'+r.pages+' 总条目'+r.total+account};
  const item=economyItem(r.item);
  // Unknown fields, unsettled money, errors or conflicting amounts retain
  // their full semantics. These views describe a single receipt, never merge.
  if (!item || r.success!==true) return null;
  const component=' 组件'+item.component;
  if (r.action==='recycle_list' && r.queryOnly===true && r.reason==='ok' && r.pending===false
    && only(r,common+' source slot unitPrice') && r.quantity===0 && countValue(r.unitPrice) && validRecycleSlot(r.source,r.slot))
    return {text:'[回收清单·只读非成交] '+r.source+'槽'+r.slot+' '+item.label+
      ' 参考单价'+r.unitPrice+account+component};
  if (r.queryOnly!==false || r.quantity!==item.quantity) return null;
  if (r.action==='quote' && r.pending===false && r.reason==='ok' && uuidString(r.quoteId)
    && only(r,common+' quoteId source slot price expiresAt validForSeconds confirmCommand refreshCommand maxOutstandingQuotes')
    && validRecycleSlot(r.source,r.slot) && countValue(r.price)
    && countValue(r.expiresAt) && r.expiresAt>0 && countValue(r.validForSeconds) && r.validForSeconds>0
    && countValue(r.maxOutstandingQuotes) && r.maxOutstandingQuotes>0
    && r.confirmCommand==='/mycli trade recycle sell '+r.quoteId
    && r.refreshCommand==='/mycli trade recycle quote '+r.source+' '+r.slot+' '+r.quantity)
    return {text:'[回收报价·未成交] '+r.source+'槽'+r.slot+' '+item.label+' 报价'+r.price+'金币，期限'+r.validForSeconds+
      '秒，expiresAt='+r.expiresAt+'，上限'+r.maxOutstandingQuotes+'份。确认命令（仅一次）'+r.confirmCommand+
      '。同槽重询会使旧报价失效。到期或物品改变再用 '+r.refreshCommand+account+component};
  if (r.action==='sell' && r.pending===false && r.reason==='ok' && uuidString(r.quoteId)
    && only(r,common+' quoteId requestedQuantity requestedCredit earned')
    && r.requestedQuantity===r.quantity && countValue(r.earned) && r.requestedCredit===r.earned)
    return {text:'[回收成交] '+item.label+' 入账'+r.earned+'金币，已用报价 '+r.quoteId+account+component};
  if (r.action==='buy' && r.reason==='queued_for_personal_chest' && r.pending===true
    && only(r,common+' quoteId offerId daily transactionId requestedSpend pendingCount spent paymentPending deliveryStatus destination transferredToInventory nextAction nextSafeRead')
    && typeof r.transactionId==='string' && r.transactionId.startsWith('shop:') && uuidString(r.transactionId.slice(5))
    && r.quoteId===r.transactionId && plainId(r.offerId) && typeof r.daily==='boolean' && countValue(r.spent)
    && r.requestedSpend===r.spent && r.paymentPending===false && countValue(r.pendingCount) && r.pendingCount>0
    && r.deliveryStatus==='queued' && r.destination==='pending_rewards' && r.transferredToInventory===false
    && r.nextSafeRead==='arena stash summary' && r.nextAction==='arena stash collect')
    return {text:'[购买已扣款·待入个人箱] '+item.label+' 扣'+r.spent+'金币，余额'+r.balance+'金币。待入箱'+r.pendingCount+
      '，未进背包，勿重复买。先查 arena stash summary，领取命令 arena stash collect。商品'+r.offerId+' daily='+r.daily+
      ' 交易及报价 '+r.transactionId+' #'+r.requestId+component};
  return null;
}

function storageMoveView(r:Record<string,unknown>):Display|null {
  if(!only(r,'action success reason dryRun moved plannedItems freedSlots plannedFreedSlots leftForCapacity leftForUnavailableChest manaSpent quotedMana items schemaVersion playerUuid requestId')
    || r.schemaVersion!==1 || !uuidString(r.playerUuid) || r.action!=='store' || r.success!==true
    || ![r.moved,r.plannedItems,r.freedSlots,r.plannedFreedSlots,r.manaSpent,r.quotedMana].every(countValue)
    || r.leftForCapacity!==0 || r.leftForUnavailableChest!==0 || !r.items || typeof r.items!=='object'||Array.isArray(r.items))return null;
  const items=Object.entries(r.items);
  if(items.length>12 || !items.every(([id,n])=>plainId(id)&&countValue(n)&&n>0)
    || items.reduce((sum,[,n])=>sum+n,0)!==r.plannedItems)return null;
  const preview=r.dryRun===true && r.reason==='preview' && r.moved===0 && r.freedSlots===0 && r.manaSpent===0;
  const complete=r.dryRun===false && r.reason==='completed' && uuidString(r.requestId) && r.moved===r.plannedItems && r.moved!==0
    && r.freedSlots===r.plannedFreedSlots && r.manaSpent===r.quotedMana;
  const empty=r.dryRun===false && r.reason==='nothing_to_move' && !items.length &&
    [r.moved,r.freedSlots,r.plannedFreedSlots,r.manaSpent,r.quotedMana].every(n=>n===0);
  if(!complete && (!(preview || empty) || 'requestId' in r))return null;
  const who=' @'+r.playerUuid+(complete?' #'+r.requestId:'');
  if(empty)return {text:'[存箱] 无可转移物品，未移动，未消耗魔力。物资变化前无需重发。'+who};
  if(preview && r.plannedItems===0)return {text:'[存箱预览·未执行] 可存 0 件，腾 0 格。物资变化前无需提交。'+who};
  return {text:(preview?'[存箱预览·未执行] 预计':'[存箱回执] 已存')+r.plannedItems+'件 释放'+r.plannedFreedSlots+
    '格 魔力消耗'+r.quotedMana+' '+items.map(([id,n])=>id+'×'+n).join(' ')+who};
}

export function packetView(text:string):Display | null {
  if(text.length>64_000)return null;
  // Both transports carry the same tagged RPG packet. Other plugin lines
  // remain opaque; the checks below validate the complete payload.
  text=text.replace(/^\[MC 插件\] MC_RPG \{/u,'[MC 系统] MC_RPG {');
  const m=/^\[MC 系统\] (MC_COMMUNICATION|MC_RPG|MC_WAYPOINT_LIST|MC_WAYPOINT_RESULT|MC_PROTECTION|MC_INVENTORY_TIDY|MC_ARENA_ECONOMY|MC_INVENTORY_BATCH|MC_TRADE) (\{[^\r\n]+\})$/u
    .exec(text.replace(/ ⟨点击「[^」\n]+」→打开链接 [^\n⟩]+⟩$/u,''));
  if(!m)return null;
  try {
    const packet=JSON.parse(m[2]!);
    if(!packet || packet.error || packet.errors || packet.warning || packet.denied)return null;
    if(m[1]==='MC_TRADE')return tradeView(packet);
    if(m[1]==='MC_ARENA_ECONOMY')return economyView(packet);
    if(m[1]==='MC_INVENTORY_BATCH')return storageMoveView(packet);
    if(m[1]==='MC_INVENTORY_TIDY'){
      const r=packet;
      // Do not conflate an unchanged automatic pass with a successful move,
      // destructive cleanup, manual attempt, preview, or error.
      const uuid=(v:unknown)=>typeof v==='string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu.test(v);
      if (r.schemaVersion!==1 || !uuid(r.playerUuid) || !uuid(r.requestId) || r.action!=='tidy'
        || r.success!==true || r.reason!=='unchanged' || r.serverOperator!==false || r.dryRun!==false
        || r.automatic!==true || r.discardCommon!==false || r.changed!==false
        || !Number.isSafeInteger(r.beforeOccupied) || r.beforeOccupied<0 || r.beforeOccupied>36
        || r.beforeOccupied!==r.afterOccupied || r.freedSlots!==0 || r.mergedItems!==0
        || !Array.isArray(r.discarded) || r.discarded.length || r.nextCommand!=='/mycli trade recycle list --json'
        || Object.keys(r).some(k=>!['schemaVersion','playerUuid','action','success','reason','serverOperator',
          'requestId','dryRun','automatic','discardCommon','changed','beforeOccupied','afterOccupied',
          'freedSlots','mergedItems','discarded','nextCommand'].includes(k))) return null;
      return {text:'[自动整理] 仍占'+r.beforeOccupied+'/36格，未合并、未销毁。回收候选 '+r.nextCommand};
    }
    if(m[1]==='MC_PROTECTION'){
      const r=packet;
      if (r.schemaVersion!==1 || r.kind!=='building' || !['place','break'].includes(r.action) ||
          r.status!=='deny' || r.allowed!==false || !plainId(r.reason) || !plainId(r.world) || r.retrySameAction!==false ||
          ![r.x,r.y,r.z].every(Number.isSafeInteger) || r.detailAvailable!==true ||
          r.detailCommand!=='/mycli protect '+r.action+' '+r.x+' '+r.y+' '+r.z+' --verbose --json' ||
          r.nextAction!=='停止操作；取得主人授权或更换目标后重新查询。' ||
          Object.keys(r).some(k=>!['schemaVersion','kind','action','status','allowed','reason','world','x','y','z',
            'retrySameAction','nextAction','detailCommand','detailAvailable','suppressedNotices','noticeWindowMs'].includes(k)))return null;
      const sparse=Object.hasOwn(r,'suppressedNotices') || Object.hasOwn(r,'noticeWindowMs');
      if(sparse && ![r.suppressedNotices,r.noticeWindowMs].every(n=>Number.isSafeInteger(n) && n>=0))return null;
      return {text:'[MC_PROTECTION] '+r.world+' '+r.reason+' 拒绝，勿原样重试。'+r.nextAction+' 详情 '+r.detailCommand+
        (sparse?'（'+r.noticeWindowMs+'ms 内另抑制'+r.suppressedNotices+'条）':'')};
    }
    if(m[1]==='MC_COMMUNICATION'){
      const c=packet.communication, nodes=c?.permissionNodes;
      if(packet.schemaVersion!==1 || packet.kind!=='communication'||packet.readOnly!==true||packet.scope!=='self'||
         !Number.isSafeInteger(packet.observedAt)||!plainId(packet.playerUuid)||!plainId(packet.sessionId)||c?.schema!=='agent-mc/chat-policy/v1'||
         c.defaultChannel!=='nearby'||c.nearby?.scope!=='same-world-range'||!listNumbers(c.nearby.radius)||
         c.shout?.scope!=='server'||c.shout.prefix!=='!'||c.private?.scope!=='single-recipient'||c.private.command!=='/msg <player> <text>'||
         c.mentionsExpandScope!==false||c.deliveryAcknowledged!==false||!plainId(c.worldKey)||
         typeof nodes?.['essentials.chat.shout']!=='boolean'||typeof nodes['essentials.msg']!=='boolean')return null;
      const allowed=(v:boolean)=>v?'有权限':'无权限';
      // Only coalesce identical self snapshots. Do not put UUID/session in displayed text.
      const line='[频道] '+c.worldKey+' 附近'+c.nearby.radius+'格，@不扩圈；全服!'+allowed(nodes['essentials.chat.shout'])+
        '，/msg'+allowed(nodes['essentials.msg'])+'；无送达证明。';
      return {key:'channel:'+createHash('sha256').update(JSON.stringify([packet.playerUuid,packet.sessionId,c.worldUuid,line])).digest('hex'),at:packet.observedAt,text:line};
    }
    if(m[1]==='MC_RPG'){
      if(packet.nodes && packet.allocated && Number.isSafeInteger(packet.talentPoints) && packet.talentPoints>=0 &&
          typeof packet.summary==='string' && packet.summary.endsWith('查看条件：/mycli skills info <ID>') &&
          Object.keys(packet).every(k=>['nodes','allocated','summary','talentPoints'].includes(k))) {
        const allocated=Object.entries(packet.allocated);
        const entries=Object.entries(packet.nodes) as [string,Record<string,unknown>][];
        if(allocated.length!==1 || !entries.length || entries.length>48 || !plainId(allocated[0]![0]))return null;
        const learned=allocated[0]![1];
        if(!Array.isArray(learned)||!learned.every(k=>plainId(k)&&Object.hasOwn(packet.nodes,k))||new Set(learned).size!==learned.length||
            !entries.every(([k,n])=>plainId(k)&&n&&n.id===k&&shortName(n.displayName)&&Number.isSafeInteger(n.cost)&&Number(n.cost)>0&&
              Object.keys(n).every(field=>['id','displayName','description','row','column','prerequisites','cost','statBonuses'].includes(field))))return null;
        const catalog=entries.map(([k,n])=>k+' '+n.displayName+'('+n.cost+'点)').join('、');
        if(packet.summary!=='天赋点 '+packet.talentPoints+'；'+catalog+'。查看条件：/mycli skills info <ID>')return null;
        const rest=entries.filter(([k])=>!learned.includes(k)).map(([k,n])=>k+' '+n.displayName+'('+n.cost+')');
        const line='[天赋 '+allocated[0]![0]+'] '+packet.talentPoints+'点 已配 '+(learned.join(',')||'无')+
          '。未配 '+(rest.join(',')||'无')+'，条件查 /mycli skills info <ID>';
        return line.length<=850 ? {text:line, key:'talent:'+createHash('sha256').update(line).digest('hex')} : null;
      }
      const r=packet, pos=r.location?.position, rescue=r.rescue;
      if(r.readOnly!==true||r.queryOnly!==true||r.pending!==false||r.preview!==false||
         r.backend!=='vortex'||r.authority!=='VortexRPG'||!plainId(r.class)||!plainId(r.location?.world?.key)||
         !listNumbers(r.level,r.xp,r.health,r.maxHealth,r.food,r.mana,r.maxMana,pos?.x,pos?.y,pos?.z)||
         rescue?.active!==false||rescue.rescueActive!==false||rescue.downed!==false||rescue.lifeState!=='alive'||
         !Array.isArray(r.activeEffects)||r.activeEffects.length>4||!plainId(r.campaign?.status))return null;
      const text='[MC_RPG 查询] '+r.class+' 等级'+r.level+' 经验'+r.xp+' HP'+r.health+'/'+r.maxHealth+' 饥饿'+r.food+
        ' 魔力'+r.mana+'/'+r.maxMana+' '+r.location.world.key+' @'+[pos.x,pos.y,pos.z].join(',')+
        ' 主线记录 '+r.campaign.status+'，非新进度凭证。'+
        (r.economy?.available===true && Number.isFinite(r.economy.balance)?'余额'+r.economy.balance:'余额待查')+
        (r.activeEffects.length?' 效果'+JSON.stringify(r.activeEffects):'')+'。全文 mc_query status。';
      return text.length<=480 ? {text} : null;
    }
    if(packet.schemaVersion!==1)return null;
    function point(p:Record<string,unknown>):string|null {
      if(!shortName(p?.name)||!plainId(p.dimension)||!shortName(p.worldName)||!listNumbers(p.x,p.y,p.z)||
         typeof p.available!=='boolean'||typeof p.landingChecked!=='boolean')return null;
      if(p.landingChecked&&!plainId(p.landingStatus))return null;
      if(!plainId(p.id))return null;
      return JSON.stringify(p.name)+' '+p.dimension+'/'+p.worldName+' ['+[p.x,p.y,p.z].join(',')+']'+
        (p.available?'':'不可用')+' 落脚'+(p.landingChecked?p.landingStatus:'未核');
    }
    if(m[1]==='MC_WAYPOINT_RESULT'){
      const r=packet;
      if (r.action==='teleport' && r.status==='denied' && r.reason==='unsafe_landing' && r.success===false &&
        r.errorCode==='UNSAFE_LANDING' && r.retryable===false && r.spentMana===0 && listNumbers(r.manaCost) &&
        r.errorMessage==='落点不安全或角色没有站稳。' && r.retryPolicy==='先按nextCommands解决条件；不自动重放动作' &&
        Array.isArray(r.nextCommands) && r.nextCommands.length===1 && r.nextCommands[0]==='/mycli waypoint list' &&
        typeof r.nextAction==='string' && r.nextAction.length>0 && r.nextAction.length<=200 && !/[\r\n]/u.test(r.nextAction) &&
        Object.keys(r).every(k=>['schemaVersion','action','success','reason','manaCost','spentMana','status',
          'point','errorMessage','nextAction','nextCommands','errorCode','retryable','retryPolicy'].includes(k))) {
        const dest=point(r.point);
        if (dest) return {text:'[传送 denied/unsafe_landing] 目标'+dest+' 耗魔0/'+r.manaCost+'。未传送，'+r.errorMessage+
          '禁止自动重试。'+r.nextAction+' '+r.nextCommands[0]+'。玩家路标名不证明入口。'};
      }
      if(r.action!=='teleport'||!(r.status==='success'&&r.reason==='ok'&&r.success===true||
         r.status==='pending'&&r.reason==='loading'&&r.success===false)||!listNumbers(r.manaCost,r.spentMana))return null;
      const dest=point(r.point);
      // Never collapse a pending transition with a result or infer a new body position.
      return dest ? {text:'[传送 '+r.status+'/'+r.reason+'] 目标'+dest+' 耗魔'+r.spentMana+'/'+r.manaCost+'，位置看现场。'}:null;
    }
    if(packet.scope!=='own'||!Array.isArray(packet.points)||packet.points.length>12||
       !listNumbers(packet.page,packet.pages,packet.total))return null;
    const points=packet.points.map(point);
    if(points.some((v:unknown)=>!v)||new Set(packet.points.map((p:{name:string})=>p.name)).size!==points.length)return null;
    const list='[个人路标 '+packet.page+'/'+packet.pages+' 共'+packet.total+'] '+points.join('；')+'。详情查 waypoint list。';
    return list.length<900 ? {text:list}:null;
  }catch{return null;}
}
