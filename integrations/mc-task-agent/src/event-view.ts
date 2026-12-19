import { nativeStateView, packSceneView, systemStateView, packetView, changedProfession } from '#qiandengji';
import { SNAPSHOT, SYSTEM, OBSERVATION, EVIDENCE } from './observation.ts';

export interface ProjectableEvent {
  cursor:number; ts?:string; source:string; type:string; text:string; meta?:Record<string,unknown>;
}
type Part = { key?:string; text:string; recap?:string; series?:{group:string;header:string;row:string;repeated?:string;
    listing?:{id:string;digest:string};index?:{label:string;lookup:string;id:string;bucket:string}}; at?:number; omit?:boolean; scene?:boolean; expired?:boolean };
type View = { e:ProjectableEvent; scope:string; prefix:string; parts:Part[]; header?:string };
type Span = [key:string,length:number];
const movable = new Set(['place','clock','body','life','queue','worker','goals','goalMaterials','currentTrial','travelOptions',
  'socialRoster','lastObstacle','trialHistory','companions','construction','nativeRpg','rpgProgress','coBuild','guildState','communication','messages','explorationPulse','visualSight','ownBase']);
function record(v:unknown):Record<string,unknown> { return v && typeof v==='object' ? v as Record<string,unknown> : {}; }

// Spans come from the same formatter that writes the ledger text, not from
// matching arbitrary player strings. A partial update replaces only named fields.
function scene(text:string, spans:unknown, pack:boolean) {
  if (!Array.isArray(spans) || !/^\[当前现场(?:·变化)?\]\n/u.test(text)) return;
  let start = text.indexOf('\n') + 1;
  const parts:Part[] = [];
  for (const span of spans) {
    if (!Array.isArray(span) || span.length !== 2) return;
    const [key,n] = span as Span;
    if (typeof key !== 'string' || !Number.isSafeInteger(n) || n <= 0 || start+n>text.length) return;
    const value = text.slice(start,start+n);
    start += n + 1;
    if (start <= text.length && text[start-1] !== '\n') return;
    const rpg = pack && key === 'nativeRpg' ? nativeStateView(value) : null;
    if (rpg) { parts.push({...rpg,scene:true}); continue; }
    const projected = compactPart(key,pack ? packSceneView(key,value) : value,text.startsWith('[当前现场·变化]'));
    parts.push({key:movable.has(key) ? 'state:'+key : undefined,text:projected,scene:true,expired:key==='expired'});
  }
  if (start !== text.length+1) return;
  return {header:text.slice(0,text.indexOf('\n')),parts};
}

function readNotice(text:string):string | undefined {
  try {
    const data = JSON.parse(text);
    if (data.source !== 'server-query-notice' || data.phase !== 'replied' || data.goal_completed!==false ||
        typeof data.query !== 'string' || typeof data.requestId !== 'string' || data.requestNonce !== false ||
        data.next_safe_read?.tool !== 'mc_query_receipt') return;
    return '[查询索引，非验收] '+data.query+' '+JSON.stringify(data.arguments ?? [])+' mc_query_receipt '+JSON.stringify({requestId:data.requestId});
  } catch { return; }
}

// Collapse the three copies of one typed obstacle only for the exact
// generated shapes. Preserve target Y, an independent stand site, any new
// diagnostic and any distinct recovery text. Never execute or edit an action.
function horizontalRepair(s:Record<string,unknown>,obstacle:unknown) {
  const route=record(obstacle), code=s.reason;
  if(s.skill!=='goto'||s.outcome!=='fail'||typeof s.detail!=='string'||(code!=='noStand'&&code!=='noSupport')
    ||route.code!==code||Object.keys(route).length!==2||route.reason!==
    (code==='noStand'?'目标格被占':'目标脚下缺少支撑')+'，若只需水平接近改用二维 [x,z]，精确落脚先核对高度')return;
  const match=/^(目标那一格站不进人，不代表整条路线不通|目标附近有能容身的空位 \((-?\d+), (-?\d+), (-?\d+)\)，但脚下缺少支撑；没有核实到该高度可站立的落点)（仅水平接近可用二维 at:\[(-?\d+),(-?\d+)\]，精确落脚先核对实际脚部高度）;探路到 \((-?\d+), (-?\d+), (-?\d+)\):\n(.+)$/u.exec(s.detail);
  if(!match||match[5]!==match[7]||match[6]!==match[9]||!!match[2] !== (code==='noSupport'))return;
  const notice='以下仅为路径试算，未执行；步数是规划路点数，不是实际已走步数。是否移动以身体位置与原生终态为准。';
  if(match[10]!==notice && (!match[10]!.endsWith('…') || match[10]!.length<4 || !notice.startsWith(match[10]!.slice(0,-1))))return;
  const site=match.slice(2,5).join(','), target=match.slice(7,10).join(','), pair='['+match[5]+','+match[6]+']';
  return { detail:'('+target+') '+(code==='noStand'?'格被占，非全程不通':(site===target?'':'附近('+site+')')+'缺支撑')
    +'。仅赶路用 {"steps":[{"skill":"goto","at":'+pair+'}]}；指定高度保留目标，先核脚部Y。',
    duplicate:'\n[恢复方法] 仅水平探路可改用 goto at:'+pair+'；指定高度任务保留原目标。'};
}

function taskView(text:string, x:Record<string,unknown>):string|undefined {
  if (x.kind!=='task'||x.terminal!==true||typeof x.id!=='string'||!['completed','blocked','cancelled','partial','superseded','rejected'].includes(String(x.phase))) return;
  const newline=text.indexOf('\n');
  let suffix=newline<0?'':text.slice(newline);
  let obj:Record<string,unknown>;
  try { obj=record(JSON.parse(newline<0?text:text.slice(0,newline))); } catch { return; }
  if (obj.id!==x.id || obj.kind!==x.kind || obj.phase!==x.phase || !Array.isArray(obj.steps)) return;
  const lines:string[]=[];
  const repair=x.phase==='blocked'&&obj.steps.length===1 ? horizontalRepair(record(obj.steps[0]),obj.routeObstacle) : undefined;
  if(repair && suffix===repair.duplicate)suffix='';
  for (const entry of obj.steps) {
    const s=record(entry);
    if(typeof s.skill!=='string'||typeof s.outcome!=='string'||
        Object.keys(s).some(k=>!['skill','outcome','reason','detail'].includes(k)))return;
    const code=typeof s.reason==='string'&&s.reason!==s.outcome?' '+s.reason:'';
    if(s.reason!==undefined&&typeof s.reason!=='string'||s.detail!==undefined&&typeof s.detail!=='string')return;
    lines.push(s.skill+' '+s.outcome+code+(s.detail?' '+(repair?.detail ?? compactStep(String(s.detail))):''));
  }
  const extras=Object.entries(obj).filter(([k])=>!['id','kind','phase','steps'].includes(k));
  for(const [k,v] of extras) {
    if(k==='routeObstacle' && repair)continue;
    const lesson=record(v);
    if (k==='repeatFailure' && Number.isSafeInteger(lesson.attempts) && typeof lesson.sameTarget==='boolean' &&
        ['changed','unchanged','unknown'].includes(String(lesson.observation)) &&
        Object.keys(lesson).every(key=>['attempts','sameTarget','observation'].includes(key))) {
      lines.push('连续受阻'+lesson.attempts+'次 '+(lesson.sameTarget?'同目标':'目标不同')+' 观测'+lesson.observation);
    } else if(k==='recoveryLesson'&&lesson.historical===true&&typeof lesson.summary==='string'&&typeof lesson.id==='string'&&
       Object.keys(lesson).every(key=>['id','summary','historical','lessonRef','usage'].includes(key))) {
      lines.push('[历史经验 '+lesson.id+'] '+compactStep(lesson.summary));
    } else if(k==='obstacle' && typeof v==='string')lines.push(compactStep(v));
    else lines.push(k+'='+JSON.stringify(v));
  }
  const phase=x.phase==='completed'?'动作完成':x.phase;
  // mc_queue accepts the positive numeric task number. Keep the epoch in
  // meta.execution, task_outcomes and the ledger; do not shorten other ids.
  const number=/^([a-f0-9]{8})-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}:([1-9]\d{0,8})$/u.exec(x.id);
  const label=number?'#'+number[2]+' @'+number[1]:x.id;
  return '['+phase+' '+label+'] '+lines.join('；')+suffix;
}

// Compact only generated fields. A truncated label must never become a claim
// of intent, a target id, a verified ally or an authoritative quest result.
const mobName=/「Lv\.(\d+) \| (?:[A-Za-z _]+) \| ❤ ([\d./]+)」（(?:协议类型：)?([\u4e00-\u9fff]{1,12})）/gu;
function localEntities(value:string):string {
  return value
    .replace(/「(Lv\.\d+ \| [A-Za-z _]+ \| ❤ [\d./]+)」（(?:协议类型：)?([\u4e00-\u9fff]{1,12})）（敌对种类，攻击意图未确认，entityId=(\d+)，名字「\1」，UUID=(?:[a-fA-F0-9-]{36}）|[a-fA-F0-9-]*…$)/gu,
      (_,name:string,entity:string,id:string)=>'「'+name+'」（'+entity+'）(敌意待核#'+id+')'+(_.endsWith('…')?'…':''))
    .replace(/^周边视线（64 格；近处 8 格内未直视实体另列，来自当前实体同步，不是声音）。\n/u,'')
    .replace(/^看得见的：/u,'视野 ')
    .replace(/外观显示名，不能据此私聊或认定队友，entityId=(\d+)/gu,'外观非身份#$1')
    .replace(/「([^」\n]+)」（协议类型：([^）\n]+)）（敌对种类，攻击意图未确认，entityId=(\d+)，名字「\1」，UUID=[a-fA-F0-9-]{36}）/gu,
      '「$1」（协议类型：$2）(敌意待核#$3)')

    .replace(mobName,'$3 Lv$1 HP$2')
    .replace(/(\d+(?:\.\d+)?) 格附近的([^，。]+?)（entityId=(\d+)）/gu,'$1格附近$2#$3')
    .replace(/（entityId=(\d+)）/gu,'#$1')
    .replace(/（entityId=(\d+)，生命 ([\d./]+)）/gu,'#$1 HP$2')
    .replace(/「([^」\n]+)」（协议类型：([^）\n]+)）（敌对种类，攻击意图未确认，entityId=(\d+)，名字「\1」，UUID=[a-fA-F0-9-]*…$/gu,'「$1」（协议类型：$2）(敌意待核#$3)…')
    .replace(/（敌对种类，攻击意图未确认，entityId=/gu,'（敌意待核#')
    .replace(/([东西南北])边(上方|下方)? (\d+(?:\.\d+)?) 格(?:附近)?有/gu,'$1$2$3格 ')
    .replace(/外观非身份#/gu,'外观未核#')
    .replace(/掉落物：/gu,'掉落 ')
}

function travelHint(value:string) {
  if(!value.startsWith('[水路候选]'))return value;
  return value.replace('当前未乘坐；已见船：本次近处未报告（非全域搜索，归属/空座待核）。','未乘，近处未报船。')
    .replace('长段通航水面先在岸上确认可用船，无船先在岸上造 1 条再下水；小水沟不用船。','远航先在岸上备船。')
    .replace('原料≠可合成；附近/存放处的材料与工作台未查询。','合成及储物待查。')
    .replace('当前位置触水。','触水。').replace('岸边前方有长距离水路。','岸前长水路。')
    .replace('随身船 ','包内船').replace('已同步随身候选木料：未见标准木料；随身工作台 ','无标准木料，工作台')
    .replace('当前泡在水中不能放工作台造船；先回已确认干燥岸点 ','水中不能放台造船，已知干岸')
    .replace('站稳再造船，小水沟/窄流直接游过即可。','站稳造船，窄流可游。')
    .replace('当前未乘坐；已见船：','未乘。见').replace('（非全域搜索，归属/空座待核）。','（附近，归属及空座待核）。')
    .replace(/整船 #(\d+) 不能用 pickup 收。核对使用权、空座并靠近后可 \{"skill":"ride","target":"boat","entityId":\1\}，续航加 to。收自己的空船先靠岸站稳、留包位，眼到船体≤3格且脚到船心≤4.5格，单独 \{"skill":"ride","target":"boat","entityId":\1,"recover":true\}，核对入包。最多尝试一次沿岸近身，仍受阻就记下泊位继续行程。/gu,
      '核权+空位后近身ride boat entityId:$1，收自有空船勿pickup，站稳留包位，眼≤3脚≤4.5，单独ride recover:true核入包，近身一次受阻即停。')
    .replace('goto 只步行/游泳。mc_options {"intent":"water"} 查入口；mc_script 的 boat_trip 可分段驾驶与回收。','goto不驾船，详查mc_options water。');
}
function compactPart(key:string,value:string,delta:boolean):string {
  if(key==='goals')return value.replace(/ · #(\d+) v(\d+)阻塞:([^·\n…]+)…，条件变化核实后 resume/gu,(s:string,n:string,_:string,reason:string)=>
      value.includes('\n暂缓 #'+n+' '+reason) ? '' : s)
    .replace(/^登记意图，进度待核对，变化时用 mc_goal 订正。/u,'[意图待核] ')
    .replace('已改计划，旧阻塞待核实:','旧阻碍待核:')
    .replace('，条件变化核实后 resume','，核实后resume')
    .replace('未核实本人在办委托。可接不等于已接。查 mc_query journal ["mine"]，按本人当前委托的完整 ID 和场次登记，勿重复接单。','本人在办待核。查 mc_query journal ["mine"] 核ID和场次，勿重接。');
  if(key==='socialRoster' && value.startsWith('[社交名录（跨世界服务器共享，请勿混淆账号与昵称）]')) {
    // Long, often incomplete diary quotes should not present historical party
    // membership as live presence. Keep observed accounts, aliases and status.
    return value.replace(/^.*\n在线玩家：/u,'[名录·账号≠昵称] 在线 ')
      .replace(/，备注:[^\n]*?(?=；[A-Za-z0-9_.-]+\((?:在线|离线)|\n|$)/gu,'…')
      .replace(/\(在线\)：/gu,'：').replace(/熟悉(\d+)\/100，好感(-?\d+)/gu,'熟$1/好感$2');
  }
  if(key==='ownBase')return value.split('清理改造自家区域时：')[0]!
    .replace(/^\[(?:本人)?自建基地\/结构\] 当前位于\/靠近你自己的建筑区域：周边自建账本 /u,'[附近自建账本] ');
  if(key==='life')return localEntities(value);
  if(key==='travelOptions')return travelHint(value);
  if(key==='place')return value.replace(/^生物群系：/u,'').replace('，脚下是',' 脚下').replace('，站在格 ',' @')
    .replace('，主世界，世界 minecraft:overworld。',' 主世界 ')
    .replace(/@\((-?\d+), (-?\d+), (-?\d+)\) 主世界 /gu,'@($1,$2,$3) 主世界 ')
    .replace('我站着没动，面朝','静止朝').replace('我正原地作业，面朝','原地作业朝')
    .replace(/我正朝([东南西北]{1,2})走着，面朝\1。/gu,'向$1走。');
  if(key==='body')return value
    .replace(/^(?:快撑不住了|伤得不轻|受了一点伤)（生命 ([\d./]+)），(?:饿了|快饿坏了)（饥饿 ([\d./]+)）。$/u,'HP$1 饥饿$2')
    .replace(/（生命 ([\d./]+)）/u,' HP$1').replace(/（饥饿 ([\d./]+)）/u,' 饥饿$1')
    .replace(/^(?:还算精神|受了点伤|快撑不住了|伤得不轻) (HP[\d./]+)，(?:饿了|快饿坏了|有点饿) (饥饿[\d./]+)。$/u,'$1 $2');
  if(key==='queue')return value.replace('手上没有在做的事','空闲').replace('后面没有排着的了','无排队')
    .replace(/,我在 \((-?\d+), (-?\d+), (-?\d+)\)/gu,' @($1,$2,$3)')
    .replace('正在做任务#','进行#').replace('后面排着 ','排队 ').replace('整单已跑','整单')
    .replace(/去水平坐标 /gu,'水平').replace(/去坐标 /gu,'到')
    .replace(/「([^」;]+)」\(第 1\/1 步:\1,已跑 (\d+)s\)/gu,'「$1」$2s')
    .replace('(第 1/1 步,已跑 ','(').replace('(第 1/1 步,整单 ','(').replace(/(\d+s),整单 \1\)/gu,'$1)');
  if(key==='lastObstacle')return compactStep(value.replace(/^最近一次任务#/u,'上次#')
    .replace(/;探路到 \([\d, .-]+\):\n以下仅为路径试算，未执行；步数是规划路点数，不是实际已走步数。是否移动以身体位置与原生终态为准。/u,'；下列为试算，未执行。'));
  if(key==='explorationPulse') {
    const pulse=value.replace(/本服手册待核实「([^」\n]+)」[^\n]*?（目录见 mc_options \{intent:"explore"\}）；/u,
      delta?'':'手册待核「$1」；')
      .replace('按现有任务和目标安排探索；前沿记录不代表路线已验证。','路线未验。')
      .replace('可核对配方做地图开图记边界（mc_options {intent:"explore"}）或换方向突破；','可制图或换向；')
      .replace('八方均有 ','八向').replace(' 格以上的历史记录；单向最远 ','+，最远').replace('当前档位 ','').replace('随身未备：','缺');
    return pulse.replace(/^\[探索与成长脉搏\] /u,'[探索] ');
  }
  return value;
}

function compactStep(text:string):string {
  return text.replace('本次只满足水平接近条件，高度未作为到达条件','仅水平到达，未核高度')
    .replace(/^(到了 )\((-?\d+), (-?\d+), (-?\d+)\)/u,'$1($2,$3,$4)')
    .replace('沿现有通路到达，未挖掘或垫脚','未挖未垫')
    .replace(/本次满足目标 (\([-\d,. ]+\)) 的 (\d+) 格邻域条件，未精确站上目标格；精确站位用 exact:true/gu,'$1的$2格邻域，非精确站位')
    .replace('目标那一格站不进人:它和四周都被方块占着','目标不可站，周围均被占')
    .replace(/；这通常是固定了 y 高度落在山体或地下方块内，不代表该方向无路，水平探路请直接改用二维 at:\[x, z\] 重试(?:，勿误判路断掉头|…)/u,'；未证整向不通')
    .replace('复核原回执与参数后再调整做法。','核对原回执。')
    .replace(/目标附近有能容身的空位 (\([-\d,. ]+\))，但脚下缺少支撑；没有核实到该高度可站立的落点/u,'$1 缺支撑，未验落脚')
    .replace('高度未知且只需水平接近时用二维 [x, z]；要精确站上地表，先核对实际脚部高度','水平用[x,z]，精确先核脚部Y')
    .replace(/;探路到 (\([-\d,. ]+\)):\n以下仅为路径试算，未执行；步数是规划路点数，不是实际已走步数。是否移动以身体位置与原生终态为准。/u,'；试算$1未执行')
    .replace(/;仅水平到达，未核高度;未挖未垫/gu,'，仅水平，未验高，未挖垫')
    .replace('，一次应只消耗一个；饥饿','；饥饿')
    .replace('先核对当前背包、主手和饥饿读数，不重复使用结果未知的食物','查背包/主手/饥饿，勿盲重吃')
    .replace('先核对当前条件、可见目标或可达入口，避免照原参数再试。','条件不变勿重试。')
    .replace(/前方为长距离水路（已观测连续水面约 (\d+) 格且延伸至视野边缘），/gu,'连续水面约$1格至视野边缘，')
    .replace('不要空身直接下水硬游。你随身已有 ','勿硬游。已带')
    .replace('，无需再造船；先走到水边干燥岸点 ','，勿再造。先到干岸')
    .replace('当前无船且随身木料不足（无足够同木种木料）','无船且同种木料不足')
    .replace('不要空身用 goto 下海硬游，请先沿陆路寻找木材造船、改沿干岸绕行；如确需下水涉险请显式使用 swim。','先岸上造船/绕岸。冒险下水用 swim。');
}

export function projectedSystemPacket(text:string) {
  const view=packetView(text);
  return view ? {systemProjection:view} : {};
}

interface DeliveryState {
  source:string; bodyRun:string; world:string; contextScope:string; readiness:unknown; now:number;
}
function render(e:ProjectableEvent,partition:number,live?:DeliveryState):View | undefined {
  const m=e.meta;
  if (!m?.scope || m.playerPresence || m.taskOutcome && e.type!==EVIDENCE) return;
  // A full working scene also includes ordinary environmental measurements.
  // Only project validated snapshot spans. Worker callbacks or unscoped/malformed
  // task envelopes always retain their original evidence and producer.
  const working = m.workerTaskId !== undefined;
  if (working && (e.type !== SNAPSHOT || typeof m.workerTaskId !== 'string' || !m.workerTaskId
    || !m.bodyRun || !m.world || !m.contextScope || !Number.isSafeInteger(m.workerStepCount)
    || (m.workerStepCount as number) < 0)) return;
  const prefix = /^\[Minecraft · [^\]\n]+\] /u.exec(e.text)?.[0];
  if (!prefix) return;
  const body=e.text.slice(prefix.length), pack=m.serverPack==='qiandengji';
  const scope=JSON.stringify([partition,e.source,m.scope,m.realm,m.world,m.contextScope,m.bodyRun,m.serverPack]);
  const one=(part:Part):View=>({e,prefix,scope,parts:[part]});
  if (e.type===SNAPSHOT) {
    const compact = scene(body,m.sceneSpans,pack);
    if (compact) {
      // A second action, even with the same label, is independent evidence.
      // Do not collapse task-specific fields into the last worker of a batch.
      if (working) for (const p of compact.parts) {
        if (p.key === 'state:worker' || p.key === 'state:lastObstacle' || p.key === 'state:queue') p.key=undefined;
      }
      return {e,prefix,scope,...compact};
    }
  }
  if (e.type===EVIDENCE && m.execution && typeof m.execution==='object') {
    const x=record(m.execution);
    const result=taskView(body,x);
    if (result) return one({text:result});
  }
  if (e.type===OBSERVATION && (m.nativeType==='minecraft.event'||m.nativeType==='mymc.event')) {
    const bar=record(m.bossBar);
    if (bar.kind==='status' && bar.reason==='timer') return one({text:body,omit:true});
    if (bar.reason==='progress' && typeof bar.id==='string')
      return one({key:'hud:'+bar.kind+':'+bar.id,text:body});
    if(/^\[补给观察 nutrition:\d+:\d+\] /u.test(body))return one({text:body
      .replace('按已同步物品和当前注册表识别，随身常规口粮 ','随身常规口粮')
      .replace('原料和未知物品不算现成口粮；没有自动代选危险或特殊食物。请结合当前任务、食物帮助与现场选择进食或补给。原任务仍保留；需要插入短行动时用 afterCheckpoint，不要为了查看状态撤销赶路，也不要把受理当成吃到了。','原料未计，风险/特殊未自动选。保留原任务，插入用afterCheckpoint，受理≠进食。')
      .replace('个进食未确认，已暂停自动使用；命名变体未扣减时不能仅凭饥饿变化重试。请核对背包，优先换用其他口粮或补给。','个进食未确认已暂停，未扣减勿重试，查包换食物。')});
    if (/^生命 [\d./]+，饥饿 [\d./]+，包里的食物：/u.test(body)) {
      return one({text:body.replace('包里的食物：','随身')
        .replace('原版风险参考：河豚原版必定附加中毒 II 60 秒、饥饿 III 15 秒和反胃 I 15 秒；不能当作普通安全生鱼，原版没有可消毒的熟河豚配方。','原版河豚必定中毒II 60s、饥饿III和反胃I各15s，无熟制消毒配方')});
    }
    if (/^位置突然变了:从 \(-?[\d.]+, -?[\d.]+, -?[\d.]+\) 更新到 \(-?[\d.]+, -?[\d.]+, -?[\d.]+\),相差 [\d.]+ 格。/u.test(body)) {
      return one({text:body.replace('位置突然变了:从 ','服务端移位 ').replace(' 更新到 ','→')
        .replace('这是服务端位置更新，原因与发起者未由此事件确认；可能是自己发起的移动/传送，也可能是外部影响，须对照原动作与服务端回执。','原因和发起者未知，核对原回执。')});
    }
    if (/^\[(?:旅途发现|水路交通复核|旅途进度) journey:[\d:]+｜采样 [\dT:Z.-]+\] /u.test(body)) {
      return one({text:body
        .replace('这些线索不证明村庄边界、入口可达或探索已完成。','边界、可达及完成待核。')
        .replace('【P1 高价值发现】赶路时可主动权衡是否值得停下来看：若选择顺路短途探索（如查看村庄/箱子/遗迹），用 mc_do 的 queue:"afterCheckpoint" 插入一小段；安全落脚后让位，之后按原任务ID自动续程。若当前目标更紧迫，可记下坐标继续赶路；不要用 stop/now 撤掉原旅途，也不要把这些线索当成新的强制目标。','P1 可选顺路探查用 mc_do queue:"afterCheckpoint" 落脚后插入再续程，或记下继续，勿stop/now撤原程。')
        .replace('这是局部接触水的实测，不证明整段海域可通航。当时 goto 正在游泳，不会自动造船或驾驶。先核对现在的乘坐与附近船，已乘船就继续 ride.to，能复用先复用。','局部触水≠全程可航。当时goto在游，不能造船或开船。先核对乘坐和附近船，优先复用，已乘用ride.to。')
        .replace('也可 mc_options {"intent":"water"} 读取现有船、材料和工具或 mc_script routine:{op:"read",id:"boat_trip"} 读取放船→上船→分段驾驶流程。','查 mc_options water 或 mc_script boat_trip。')});
    }
    const resume=/^刚才做到一半的任务#(\d+) 接着做\(第 (\d+) 步:(.+)\)。$/u.exec(body);
    if(resume) return one({text:'续办#'+resume[1]+' 步'+resume[2]+' '+resume[3]});
    const skirmish=/^还在打:(\d+) 只在附近\(最近的是([^\n(),]{1,32})\),刀 (\d+) 次命中 (\d+) 次,远程发射 (\d+) 次命中 (\d+) 次,手里是([^\n(),]{1,32}),生命 ([\d./]+)。$/u.exec(body);
    if(skirmish) {
      const [,n,mob,melee,hits,fire,hit,hand,hp]=skirmish;
      return one({text:'战中 近'+mob+' 周围'+n+' 近战命中'+hits+'/'+melee+' 远程命中'+hit+'/'+fire+' 主手'+hand+' HP'+hp});
    }
    const injury=/^轻微扣血 ([\d.]+) 点，当前生命仍很稳\(([\d./]+)(\(来自[^\n()]+\))?\)。$/u.exec(body);
    if(injury)return one({text:'轻伤-'+injury[1]+' HP'+injury[2]+(injury[3]??'')});
    if (m.queryNotice===true) {
      const compact=readNotice(body);
      if (compact) return one({text:compact});
    }
    if (pack) {
      const rpg=nativeStateView(body);
      if (rpg?.unboundText && m.bodyRun && m.realm && !m.world && m.contextScope===null)
        return one({text:rpg.unboundText});
      if (rpg) return one(rpg);
      const compact=body.replace(mobName,'$3 Lv$1 HP$2')
        .replace(/^(「[^」\n]{1,65}」)（协议类型：([^）\n]{1,20})）在([东西南北]{1,2})边 ([\d.]+) 格。$/u,'$1($2) $3$4格');
      if (compact!==body) return one({text:compact});
    }
  }
  if (e.type===OBSERVATION && (m.nativeType==='minecraft.world'||m.nativeType==='mymc.world') &&
      /^往[东西南北]{1,2}走了 [\d.]+ 格,现在在 \(-?[\d.]+, -?[\d.]+, -?[\d.]+\)$/u.test(body)) {
    // Incremental movement is not a total distance or proof of arrival.
    return one({key:'move',text:body.replace(/^往([东西南北]{1,2})走了 ([\d.]+) 格,现在在 /u,'末段$1$2格 @')});
  }
  if (e.type===OBSERVATION && (m.nativeType==='minecraft.world'||m.nativeType==='mymc.world') &&
      /^往[东西南北]{1,2}走了 [\d.]+ 格,现在在 \(-?[\d.]+, -?[\d.]+, -?[\d.]+\);/u.test(body)) {
    // A move plus an inventory or health delta is not a pure position poll.
    // In particular, do not coalesce it with a later movement.
    return one({text:body.replace(/^往([东西南北]{1,2})走了 ([\d.]+) 格,现在在 /u,'末段$1$2格 @')
      .replace(/;当前生物群系：([^;\n]+)（地形类型）$/u,';群系$1')
      .replace(/;(?:不饿|有点饿|饿了)\(饥饿 (\d+\/20)\)$/u,';饥饿$1')});
  }
  if (e.type===OBSERVATION && m.idleReadinessCue) return one({text:body
    .replace(/最近未完成的原生动作 ([a-f0-9]{8})-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}:([1-9]\d*)。现场条件没有改善时，避免原样重试。/u,'上次#$2 @$1未完成，条件未变勿重试。')
    .replace(/^当前无执行中或排队的身体任务，距首次空闲采样约 ([^。]+)。若现场仍适合，可以按现有计划和授权继续下一步。/u,'空闲约$1，按现况和授权。')
    .replace('若仍有可执行目标，按最新回执继续，不要只反复观察或记笔记。mc_do 若因参数被拒且未执行，本轮修正后重新提交；若已执行部分步骤，只续未完成的部分。信息足够就直接行动；缺资料才查 mc_bag 或 mc_options {"intent":"explore"}。尊重停止要求和明确的等待条件。','按回执纠错续做，遵守暂停和等待。')});
  if (e.type===SYSTEM && m.systemState===true && pack) {
    const packet=record(m.systemProjection);
    if(typeof packet.text==='string' && packet.text.length>0 && packet.text.length<=900 &&
        /^(?:\[MC 插件\] MC_RPG|\[MC 系统\] MC_(?:RPG|COMMUNICATION|WAYPOINT_LIST|WAYPOINT_RESULT|PROTECTION|INVENTORY_TIDY|ARENA_ECONOMY|INVENTORY_BATCH|TRADE)) \{/u.test(body)) {
      return one({text:packet.text,...(typeof packet.key==='string'?{key:packet.key}:{}),
        ...(typeof packet.at==='number'?{at:packet.at}:{})});
    }
    const delivery=live && live.source===e.source && live.bodyRun===m.bodyRun && live.world===m.world &&
      live.contextScope===m.contextScope && !!m.bodyRun && !!m.contextScope && !!m.world ? live : undefined;
    const sampledAt=m.nativeType==='mymc.chat' && m.world && m.contextScope && m.bodyRun && m.realm ? e.ts : undefined;
    const s=systemStateView(body,delivery,sampledAt) ?? packetView(body);
    if (s) return one(s);
  }
  // Reuse just the scope label for the same producer. All content and
  // timestamps on unrecognized observations stay byte-identical.
  if (e.type===OBSERVATION || (e.type===SYSTEM && m.systemState===true)) return one({text:body});
}


/** Compare only stamped fields of the same live connection. Keep safety,
 * provenance, progress, blockers and every changed coordinate in the delta.
 * A returned string is only a view. The cache always holds the original. */
function sceneDelta(key:string, full:string, old:string):string {
  if (key==='state:goals' && full.startsWith('[意图待核] 目标:')) {
    // Repeating the entire board alongside one new receipt can obscure
    // what changed. Only abbreviate an identical first line, keeping version,
    // current milestone, active blockers and ALL subsequent evidence.
    const newline=full.indexOf('\n');
    if(newline>0 && old.startsWith(full.slice(0,newline+1))) {
      const [line,...extra]=full.split('\n'), fields=line!.split(' · ');
      const pending=fields[0]==='[意图待核] 目标:暂无可执行步骤，核验待验项目或重新评估阻碍';
      if(pending && /^#\d+ v\d+[候阻](?: #\d+ v\d+[候阻])*$/u.test(fields[1]??'') &&
          fields.slice(2).every(s=>/^#\d+ v\d+(?:阻塞:| )[^#\n]+$/u.test(s)))
        return ['[意图待核] 暂无可执行步骤，原阻碍同前 '+fields[1],...extra].join('\n');
    }
  }
  if (key==='state:goals' && full.startsWith('[意图待核] 目标:#') && old.startsWith('[意图待核] 目标:#')) {
    const [row,...extra]=full.split('\n'), prev=old.split('\n')[0]!;
    const now=row!.split(' · '), before=new Set(prev.split(' · '));
    // Only a complete inactive label that is still present on the versioned
    // board can be redundant. Never elide blockers, new revisions or free text.
    const board=now.find(s=>/^#\d+ v\d+当前(?: #\d+ v\d+[候阻])*$/u.test(s));
    if(!board)return full;
    const kept=now.filter(line=>{
      const id=/^(#\d+ v\d+) [^#\n]+$/u.exec(line)?.[1];
      return !id || !before.has(line) || !(board.includes(' '+id+'候') || board.includes(' '+id+'阻'));
    });
    const current=now[0]!;
    if (current===prev.split(' · ')[0] && /^\[意图待核\] 目标:#\d+ v\d+ .+ 里程碑:\d+\/\d+ 下一步:\S/u.test(current)) {
      kept[0]=current.replace(/^(\[意图待核\] )目标:(#\d+ v\d+) .+? 里程碑:(\d+\/\d+) 下一步:/u,'$1$2 $3 续:');
    }
    return [kept.join(' · '),...extra].join('\n');
  }
  if (key==='state:guildState') {
    // Compare the entire displayed historical line, including the original
    // acceptance time. Never remove a current count, requirement or blocker.
    const lines=full.split('\n'), historical=lines.at(-1);
    if(historical && lines.length>1 && old.endsWith('\n'+historical) &&
       /^\d{4}-\d\d-\d\dT[\d:.+Z-]+ \[历史接单·非现阶段\] 已接公会委托：/u.test(historical))
      return [...lines.slice(0,-1),'历史接单条件同前，非现阶段。'].join('\n');
  }
  if(key==='state:companions' && full.startsWith('[伙伴现况]') && old.startsWith('[伙伴现况]')) {
    // Staleness changes are not sightings. Keep names, identity, timestamps,
    // location and status on the first sample. Preserve new witnesses.
    const tag='\n[伙伴旧采样]\n', a=full.split(tag),b=old.split(tag);
    if(a.length===2 && b.length===2 && (a[1]===b[1] || a[1]!.includes('（历史）')) &&
       a[1]!.replace('（历史）','')===b[1]!.replace('（历史）',''))return a[0]+ '\n旧采样未变，非现况。';
  }
  if (key==='state:place') {
    const place=/^([^\n]+ 脚下[^\n@]+) @\(-?\d+,-?\d+,-?\d+\) 主世界 /u;
    const terrain=place.exec(full)?.[1];
    if(terrain && place.exec(old)?.[1]===terrain) return '地形同前'+full.slice(terrain.length);
  }
  if (key==='state:travelOptions' && full.startsWith('[水路候选]') && old.startsWith('[水路候选]')) {
    const advice='goto不驾船，详查mc_options water。';
    let text=full.endsWith(advice)&&old.endsWith(advice) ? full.slice(0,-advice.length) : full;
    const boat=/核权\+空位后近身ride boat entityId:(\d+)，收自有空船勿pickup，站稳留包位，眼≤3脚≤4.5，单独ride recover:true核入包，近身一次受阻即停。$/u.exec(text);
    if(boat && old.includes(boat[0]) && text.includes('boat#'+boat[1]+' ')) {
      text=text.slice(0,boat.index)+'收船条件同前，勿重复。';
    }
    const land='站稳造船，窄流可游。';
    if (text.includes(land) && old.includes(land) && text.includes('水中不能放台造船，已知干岸')) {
      text=text.replace('水中不能放台造船，已知干岸','上岸造船，干岸').replace(land,'。');
    }
    return text || full;
  }
  if (key==='state:explorationPulse' && full.startsWith('[探索] ') && old.startsWith('[探索] ')) {
    const tag='；八向';
    const start=full.indexOf(tag);
    if(start>0 && full.endsWith('路线未验。') && old.endsWith(full.slice(start)))return full.slice(0,start)+'；前沿同前，路线未验。';
  }
  return full;
}

/** One short-lived baseline per World instance, only for generated scene
 * readings. No chat, task receipts, untyped text or command acknowledgements.
 * Handoff, transition and expiry invalidate it before any subsequent comparison. */
export class DisplayedScene {
  private instructionScope?:string;
  private instructions=new Map<string,{key:string;at:number}>();
  private lastSeries?:{scope:string; keys:string; at:number};
  private listings=new Map<string,{keys:string;at:number;end:number}>();
  // Retain the most recent whole run of rows per family. Do not promote
  // individual rows to "latest state" since A -> B -> A must remain visible.
  listingNotice(rows:View[]):string|undefined {
    const first=rows[0], series=first?.parts[0]?.series, m=first?.e.meta;
    if (!first || !series?.listing) return;
    const at=Date.parse(first.e.ts??''), ids=new Set<string>();
    const prior=this.listings.get(series.group);
    this.listings.delete(series.group);
    if(!m?.bodyRun || !m.world || !m.contextScope || !Number.isFinite(at) ||
       rows.length<4 || rows.length>64 || !rows.every((r,i)=>{
         const s=r.parts[0]?.series, ref=s?.listing;
         if(!ref || ids.has(ref.id) || s?.group!==series.group || r.parts[0]?.omit ||
             r.scope!==first.scope || r.prefix!==first.prefix || r.e.cursor!==first.e.cursor+i ||
             !(Math.abs(Date.parse(r.e.ts??'')-at)<=5000)) return false;
         ids.add(ref.id);
         return true;
       })) return;
    const keys=JSON.stringify([first.scope,first.prefix,...rows.map(r=>r.parts[0]!.series!.listing!.digest)]);
    const same=prior && prior.keys===keys && first.e.cursor>prior.end && at>=prior.at && at-prior.at<300_000;
    this.listings.set(series.group,{keys,at:same ? prior.at : at,end:rows.at(-1)!.e.cursor});
    if(this.listings.size>8)this.listings.delete(this.listings.keys().next().value!);
    if(same)return series.repeated+' ×'+rows.length+'。';
  }
  private indexScope?:string;
  private indexRows=new Map<string,string>();
  // Coalesce scoped, validated blocks of locked reference data only. Each key is
  // a digest of a complete validated source line, not its shortened display.
  // Emit the unchanged count on the last source cursor (no lookahead).
  seriesNotice(rows:View[]):string|undefined {
    const first=rows[0], stamp=Date.parse(first?.e.ts??'');
    const meta=first?.e.meta;
    if (!first || !meta?.bodyRun || !meta.world || !meta.contextScope || !Number.isFinite(stamp)
      || !rows.every((r,i)=>r.scope===first.scope && r.prefix===first.prefix &&
        r.e.cursor===first.e.cursor+i && r.parts.length===1 && r.parts[0]?.series?.repeated &&
        r.parts[0]?.key && !r.parts[0]?.omit && Math.abs(Date.parse(r.e.ts??'')-stamp)<=5000)) {
      this.lastSeries=undefined;
      this.indexRows.clear();
      return;
    }
    const keys=JSON.stringify(rows.map(r=>r.parts[0]!.key));
    const scope=JSON.stringify([first.scope,first.prefix]);
    const prev=this.lastSeries;
    if(prev && prev.scope===scope && keys===prev.keys && stamp>=prev.at && stamp-prev.at<900_000)
      return rows[0]!.parts[0]!.series!.repeated+' ×'+rows.length;
    this.lastSeries={scope,keys,at:stamp};
    // Only index uninterrupted blocks explicitly marked by the server
    // pack. Surface the original rows when a lock or advertised reward changes.
    const counts=new Map<string,number>(), refs=new Map<string,string>();
    const spec=first.parts[0]!.series!.index;
    if (!spec) return;
    for(const row of rows) {
      const p=row.parts[0]!, v=p.series!.index;
      if (!v || v.label!==spec.label || v.lookup!==spec.lookup || refs.has(v.id)) return;
      refs.set(v.id,p.key!);
      counts.set(v.bucket,(counts.get(v.bucket)??0)+1);
    }
    if(this.indexScope!==scope) { this.indexScope=scope; this.indexRows.clear(); }
    let updated=false;
    for(const [id,key] of refs) {
      const prior=this.indexRows.get(id);
      if(prior && prior!==key)updated=true;
      this.indexRows.delete(id);
      this.indexRows.set(id,key);
    }
    while(this.indexRows.size>256)this.indexRows.delete(this.indexRows.keys().next().value!);
    if (updated || rows.length<12) return;
    const note=spec.label+' ×'+rows.length+' '+[...counts].map(([k,n])=>k+'×'+n).join(' ')+'。'+spec.lookup;
    return note.length<=480 ? note : undefined;
  }
  private delivered?: {scope:string; label:string; at:number};
  /** Use a short label only after the same, trusted scope was actually shown.
   * Respect original labels on world/connection changes and every 90 seconds. */
  label(view:View, label:string) {
    const meta=view.e.meta, at=Date.parse(view.e.ts??'');
    if(!meta?.bodyRun || !meta.contextScope || !meta.world || !Number.isFinite(at)){
      this.delivered=undefined;
      return label;
    }
    const prior=this.delivered;
    if(prior && prior.scope===view.scope && prior.label===label && at>=prior.at && at-prior.at<90_000)return '[MC] ';
    this.delivered={scope:view.scope,label,at};
    return label;
  }
  private scope?:string;
  private fields=new Map<string,{text:string,at:number}>();
  private sampled=0;
  private lastBlock?:{at:number;number:string;reason:string};
  private details=new Map<string,{text:string;at:number}>();
  reset(){
    this.scope=undefined;
    this.instructionScope=undefined;
    this.instructions.clear();
    this.listings.clear();
    this.lastSeries=undefined;
    this.indexScope=undefined;
    this.indexRows.clear();
    this.delivered=undefined;
    this.fields.clear();
    this.sampled=0;
    this.lastBlock=undefined;
    this.details.clear();
  }
  apply(view:View):void {
    // Only the pack can mark verbatim status repeats. Never cache the short
    // version as the reference. New sessions, handoffs and changed fields
    // require a full reading, even if the numerical progress did not change.
    if(view.scope!==this.instructionScope){
      this.instructions.clear();
      this.listings.clear();
      this.instructionScope=view.scope;
    }
    const instruction=view.parts.length===1 ? view.parts[0] : undefined;
    if(instruction?.key?.startsWith('stash:hint:') && !instruction.recap)this.instructions.delete('stash');
    if(instruction?.recap && instruction.key && !instruction.omit){
      const meta=view.e.meta, stamp=Date.parse(view.e.ts??'');
      // Two independent, bounded families. A changed reading replaces the
      // old one, so even A -> B -> A cannot drop the last instructions.
      const family=instruction.key.split(':',1)[0]!;
      const prior=this.instructions.get(family);
      if (!meta?.bodyRun || !meta.world || !meta.contextScope || !Number.isFinite(stamp) ||
          (family!=='market' && family!=='stash')) this.instructions.clear();
      else if(prior && prior.key===instruction.key && stamp>=prior.at && stamp-prior.at<120_000 &&
          instruction.recap.length<instruction.text.length)instruction.text=instruction.recap;
      else this.instructions.set(family,{key:instruction.key,at:stamp});
    }
    if(!view.header && view.e.type!==EVIDENCE && !(view.e.meta?.idleReadinessCue && view.e.meta?.bodyRun) && !view.parts.some(p=>p.key==='nativeRpg:profile')) return;
    const meta=view.e.meta, at=Date.parse(view.e.ts??'');
    if(!meta?.bodyRun || !meta.world || !meta.contextScope || !Number.isFinite(at)){
      this.reset();
      return;
    }
    const key=JSON.stringify([view.e.source,meta.scope,meta.realm,meta.world,meta.contextScope,meta.bodyRun,meta.serverPack]);
    if(key!==this.scope || at<this.sampled || at-this.sampled>=180_000)this.reset();
    for(const part of view.parts) if(part.expired){
      const keys=/^以下旧信息已失效，本次无读数：([A-Za-z]+(?:、[A-Za-z]+)*)$/u.exec(part.text)?.[1];
      if(!keys || keys.split('、').includes('nativeRpg'))this.details.clear();
      if(!keys || keys.split('、').includes('goals'))this.details.delete('idle-goal');
      if(!keys)this.fields.clear();
      else for(const k of keys.split('、'))this.fields.delete(k==='nativeRpg'?'nativeRpg:profile':'state:'+k);
    }
    this.scope=key;
    this.sampled=at;
    const x=record(meta.execution);
    if(view.e.type===EVIDENCE && x.terminal===true && x.phase==='blocked' && typeof x.id==='string') {
      const n=/:([1-9]\d{0,8})$/u.exec(x.id)?.[1];
      const steps=record(x.evidence).steps;
      const step=Array.isArray(steps) ? steps.map(record).find(s=>s.outcome==='fail' && s.reason) : undefined;
      if(n && step && typeof step.reason==='string' && /^[\w.-]+$/u.test(step.reason) &&
         view.parts.some(p=>!p.omit && p.text.includes(String(step.reason))))
        this.lastBlock={at,number:n,reason:step.reason};
    }
    let reduced=false;
    for(const part of view.parts) {
      if(part.omit)continue;
      // A snapshot can carry a copy of a full terminal the model has just
      // read. Suppress only the matching blocker, never a new failure.
      const known=this.lastBlock;
      if(part.key==='state:lastObstacle' && known && at>=known.at && at-known.at<60_000 &&
         part.text.startsWith('上次#'+known.number+' blocked：') && part.text.includes(' '+known.reason+' ')) {
        part.text='上次#'+known.number+' 受阻（'+known.reason+'）';
      }
      if(view.e.meta?.idleReadinessCue) {
        part.text=part.text.split('\n').map(line=>{
          const goal=/^当前未完目标 (#\d+ v\d+（\d+\/\d+）)：(.+?)。下一步：(.+)$/u.exec(line);
          if(!goal)return line;
          const prior=this.details.get('idle-goal');
          if(prior && prior.text===line && at-prior.at<120_000)return '未完'+goal[1]+' 下一步 '+goal[3];
          this.details.set('idle-goal',{text:line,at});
          return line;
        }).join('\n');
      }
      if(part.key==='nativeRpg:profile'){
        const profile=part.text.split('\n');
        const prev=this.details.get('profession');
        const line=profile[0]!;
        if (prev && at-prev.at<150_000) {
          const delta=changedProfession(line,prev.text);
          profile[0]=delta;
          this.details.set('profession',{text:line,at:delta===line ? at : prev.at});
        } else this.details.set('profession',{text:line,at});
        part.text=profile.filter(line=>{
          const k=/^(技能 |专用入口 |上次可学候选|天赋点 |\[职业技能现读\] |服务端建议数据)/u.exec(line)?.[1];
          if(!k)return true;
          const old=this.details.get(k);
          if(old && old.text===line && at-old.at<180_000)return false;
          this.details.set(k,{text:line,at});
          return true;
        }).join('\n');
      }
      if(!part.key || part.omit || !part.scene || (!part.key.startsWith('state:') && part.key!=='nativeRpg:profile'))continue;
      const prior=this.fields.get(part.key);
      if(prior && at-prior.at<300_000 && part.text===prior.text) {
        part.omit=true;
        reduced=true;
      } else {
        const full=part.text;
        if(prior && at-prior.at<150_000 && ((part.key!=='state:companions'&&part.key!=='state:guildState')||meta.serverPack==='qiandengji')){
          part.text=sceneDelta(part.key,full,prior.text);
          if (part.text!==full) reduced=true;
        }
        this.fields.set(part.key,{text:full,at:part.text===full?at:prior!.at});
      }
    }
    if(reduced && view.header)view.header='[当前现场·变化]';
  }
}

/** Per-delivery projection. The input archive is immutable. No shared or
 * process-wide cache. Chat and unrecognized events pass through unchanged. */
export function projectMinecraftBatch(events: readonly ProjectableEvent[], history?:DisplayedScene, live?:DeliveryState): ReadonlyMap<number,string|null> {
  const changes=new Map<number,string|null>();
  const latest=new Map<string,Part>(), views:(View|null)[]=[];
  // No current restriction is projected back across a delivery containing
  // a respawn, dimension switch or body handover, even on a round trip.
  if(live && events.some(e=>e.meta?.worldTransition||e.meta?.bodyTransition))live=undefined;
  let partition=0;
  for (const e of events) {
    if(e.meta?.worldTransition||e.meta?.bodyTransition) views.push(null);
    const b=record(e.meta?.bossBar);
    if (e.meta?.worldTransition || e.meta?.bodyTransition || (b.reason && b.reason!=='progress' && b.reason!=='timer')) partition++;
    const v=render(e,partition,live);
    if (!v) {
      if(e.type===SNAPSHOT)views.push(null);
      continue;
    }
    views.push(v);
    for (const part of v.parts) {
      if (!part.key || part.omit) continue;
      const key=JSON.stringify([v.scope,part.key]), old=latest.get(key);
      if (old && old.at!==undefined && part.at!==undefined && old.at>part.at) { part.omit=true; continue; }
      if (old) old.omit=true;
      latest.set(key,part);
    }
  }
  // Compact only adjacent, structurally validated records of one scoped
  // series. Preserve one independently attributed line per event. Never
  // span an unprojected message or put a later event before its original time.
  const order = new Map(events.map((e,i)=>[e.cursor,i]));
  let group:Part[]=[];
  let lastSeries:string|undefined, previous=-2;
  const flush=()=>{
    if(group.length>=4) {
      for(const [index,p] of group.entries())
        p.text=(index===0 ? p.series!.header+' · ' : '')+p.series!.row;
    }
    group=[];
  };
  for(const v of views) {
    const at=v ? order.get(v.e.cursor) : undefined;
    const part=v?.parts.length===1 ? v.parts[0] : undefined;
    const tag=v && part?.series && !part.omit && at!=null
      ? JSON.stringify([v.scope,v.prefix,part.series.group]) : undefined;
    if(!tag || tag!==lastSeries || at!==previous+1)flush();
    if(tag && part)group.push(part);
    previous=at??-2;lastSeries=tag;
  }
  flush();
  let lastScope='',lastLabel='';
  let repeatEnd=-1;
  for (const [index,v] of views.entries()) {
    if(!v){history?.reset();lastScope='';lastLabel='';continue;}
    history?.apply(v);
    if(history && index>repeatEnd && v.parts.length===1 && v.parts[0]?.series?.repeated) {
      const rows=[v];
      const family=v.parts[0].series.listing ? v.parts[0].series.group : undefined;
      for (let j=index+1;j<views.length;j++) {
        const next=views[j];
        if(!next?.parts[0]?.series?.repeated || next.parts.length!==1 || next.e.cursor!==rows.at(-1)!.e.cursor+1 ||
          (next.parts[0].series.listing ? next.parts[0].series.group : undefined)!==family ||
          next.scope!==v.scope || next.prefix!==v.prefix || order.get(next.e.cursor)!==order.get(v.e.cursor)!+rows.length) break;
        rows.push(next);
      }
      repeatEnd=index+rows.length-1;
      const notice=family ? history.listingNotice(rows) : rows.length>=6 ? history.seriesNotice(rows) : undefined;
      if(notice){
        for(const row of rows.slice(0,-1)) row.parts[0]!.omit=true;
        const summary=rows.at(-1)!.parts[0]!;
        summary.text=notice;
      }
    }
    const remaining=v.parts.filter(p=>!p.omit);
    if (!remaining.length) { changes.set(v.e.cursor,null); continue; }
    // Keep full identity on every scope change. The shared vanilla dimension
    // key may be shortened only when metadata agrees with the printed one.
    const label=v.e.meta?.world==='minecraft:overworld' && v.prefix.endsWith(' · minecraft:overworld] ')
      ? v.prefix.replace('[Minecraft · ','[MC ').replace(' · minecraft:overworld] ',' · overworld] ') : v.prefix;
    const prefix=v.scope===lastScope && lastLabel===label?'[MC] ':history?.label(v,label) ?? label;
    const body=(v.header ? v.header+'\n':'')+remaining.map(p=>p.text).join('\n');
    // Keep the source unambiguous without repeating the producer name twice.
    const output=prefix==='[MC] ' && v.e.meta?.systemState===true && v.e.type===SYSTEM && /^\[MC (?:插件|系统)\] /u.test(body)
      ? body
      : prefix==='[MC] ' && v.header && body.startsWith('[当前现场·变化]\n')
      ? '[MC现场变化]\n'+body.slice('[当前现场·变化]\n'.length) : prefix+body;
    if (output!==v.e.text) changes.set(v.e.cursor,output);
    lastScope=v.scope;
    lastLabel=label;
  }
  return changes;
}
