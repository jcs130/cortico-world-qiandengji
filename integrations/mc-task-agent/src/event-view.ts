import { nativeStateView, packSceneView, systemStateView, packetView } from '#qiandengji';
import { SNAPSHOT, SYSTEM, OBSERVATION, EVIDENCE } from './observation.ts';

export interface ProjectableEvent {
  cursor:number; ts?:string; source:string; type:string; text:string; meta?:Record<string,unknown>;
}
type Part = { key?:string; text:string; at?:number; omit?:boolean; scene?:boolean; expired?:boolean };
type View = { e:ProjectableEvent; scope:string; prefix:string; parts:Part[]; header?:string };
type Span = [key:string,length:number];
const movable = new Set(['place','clock','body','life','queue','worker','goals','goalMaterials','currentTrial','travelOptions',
  'socialRoster','lastObstacle','trialHistory','companions','construction','nativeRpg','rpgProgress','coBuild','guildState','communication','messages','explorationPulse','ownBase']);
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

function taskView(text:string, x:Record<string,unknown>):string|undefined {
  if (x.kind!=='task'||x.terminal!==true||typeof x.id!=='string'||!['completed','blocked','cancelled','partial','superseded','rejected'].includes(String(x.phase))) return;
  const newline=text.indexOf('\n');
  const suffix=newline<0?'':text.slice(newline);
  let obj:Record<string,unknown>;
  try { obj=record(JSON.parse(newline<0?text:text.slice(0,newline))); } catch { return; }
  if (obj.id!==x.id || obj.kind!==x.kind || obj.phase!==x.phase || !Array.isArray(obj.steps)) return;
  const lines:string[]=[];
  for (const entry of obj.steps) {
    const s=record(entry);
    if(typeof s.skill!=='string'||typeof s.outcome!=='string'||
        Object.keys(s).some(k=>!['skill','outcome','reason','detail'].includes(k)))return;
    const code=typeof s.reason==='string'&&s.reason!==s.outcome?' '+s.reason:'';
    if(s.reason!==undefined&&typeof s.reason!=='string'||s.detail!==undefined&&typeof s.detail!=='string')return;
    lines.push(s.skill+' '+s.outcome+code+(s.detail?' '+compactStep(String(s.detail)):''));
  }
  const extras=Object.entries(obj).filter(([k])=>!['id','kind','phase','steps'].includes(k));
  for(const [k,v] of extras) {
    const lesson=record(v);
    if(k==='recoveryLesson'&&lesson.historical===true&&typeof lesson.summary==='string'&&typeof lesson.id==='string'&&
       Object.keys(lesson).every(key=>['id','summary','historical','lessonRef','usage'].includes(key))) {
      lines.push('[历史经验 '+lesson.id+'] '+lesson.summary);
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
    .replace(/^周边视线（64 格；近处 8 格内未直视实体另列，来自当前实体同步，不是声音）。\n/u,'')
    .replace(/^看得见的：/u,'视野 ')
    .replace(/外观显示名，不能据此私聊或认定队友，entityId=(\d+)/gu,'外观非身份#$1')
    .replace(/「([^」\n]+)」（协议类型：([^）\n]+)）（敌对种类，攻击意图未确认，entityId=(\d+)，名字「\1」，UUID=[a-fA-F0-9-]{36}）/gu,
      '「$1」（协议类型：$2）(敌意待核#$3)')

    .replace(mobName,'$3 Lv$1 HP$2')
    .replace(/（entityId=(\d+)）/gu,'#$1')
    .replace(/（entityId=(\d+)，生命 ([\d./]+)）/gu,'#$1 HP$2')
    .replace(/「([^」\n]+)」（协议类型：([^）\n]+)）（敌对种类，攻击意图未确认，entityId=(\d+)，名字「\1」，UUID=[a-fA-F0-9-]*…$/gu,'「$1」（协议类型：$2）(敌意待核#$3)…')
    .replace(/（敌对种类，攻击意图未确认，entityId=/gu,'（敌意待核#')
    .replace(/([东西南北])边(上方|下方)? (\d+(?:\.\d+)?) 格有/gu,'$1$2$3格 ');
}

function travelHint(value:string) {
  if(!value.startsWith('[水路候选]'))return value;
  return value.replace('当前未乘坐；已见船：本次近处未报告（非全域搜索，归属/空座待核）。','未乘，近处未报船。')
    .replace('长段通航水面先在岸上确认可用船，无船先在岸上造 1 条再下水；小水沟不用船。','远航先在岸上备船。')
    .replace('原料≠可合成；附近/存放处的材料与工作台未查询。','合成及储物待查。')
    .replace('goto 只步行/游泳。mc_options {"intent":"water"} 查入口；mc_script 的 boat_trip 可分段驾驶与回收。','goto不驾船，详查mc_options water。');
}
function compactPart(key:string,value:string,delta:boolean):string {
  if(key==='goals')return value.replace(/^登记意图，进度待核对，变化时用 mc_goal 订正。/u,'[意图待核] ')
    .replace('已改计划，旧阻塞待核实:','旧阻碍待核:')
    .replace('，条件变化核实后 resume','，核实后resume');
  if(key==='socialRoster' && value.startsWith('[社交名录（跨世界服务器共享，请勿混淆账号与昵称）]')) {
    // Long, often incomplete diary quotes should not present historical party
    // membership as live presence. Keep observed accounts, aliases and status.
    return value.replace(/^.*\n在线玩家：/u,'[名录·账号≠昵称] 在线 ')
      .replace(/，备注:[^\n]*?(?=；[A-Za-z0-9_.-]+\((?:在线|离线)|\n|$)/gu,'…')
      .replace(/\(在线\)：/gu,'：').replace(/熟悉(\d+)\/100，好感(-?\d+)/gu,'熟$1/好感$2');
  }
  if(key==='ownBase')return value.split('清理改造自家区域时：')[0]!;
  if(key==='life')return localEntities(value);
  if(key==='travelOptions')return travelHint(value);
  if(key==='place')return value.replace(/^生物群系：/u,'').replace('，脚下是',' 脚下').replace('，站在格 ',' @')
    .replace('，主世界，世界 minecraft:overworld。',' 主世界 ')
    .replace('我站着没动，面朝','静止朝');
  if(key==='body')return value.replace(/（生命 ([\d./]+)）/u,' HP$1').replace(/（饥饿 ([\d./]+)）/u,' 饥饿$1');
  if(key==='queue')return value.replace('手上没有在做的事','空闲').replace('后面没有排着的了','无排队')
    .replace('正在做任务#','进行#').replace('后面排着 ','排队 ').replace('整单已跑','整单')
    .replace('「去水平坐标 ','「水平').replace('「去坐标 ','「到')
    .replace('(第 1/1 步,已跑 ','(').replace('(第 1/1 步,整单 ','(').replace(/(\d+s),整单 \1\)/gu,'$1)');
  if(key==='lastObstacle')return compactStep(value.replace(/^最近一次任务#/u,'上次#'));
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
    .replace('沿现有通路到达，未挖掘或垫脚','未挖未垫')
    .replace('，一次应只消耗一个；饥饿','；饥饿')
    .replace('先核对当前背包、主手和饥饿读数，不重复使用结果未知的食物','查背包/主手/饥饿，勿盲重吃')
    .replace('先核对当前条件、可见目标或可达入口，避免照原参数再试。','条件不变勿重试。')
    .replace('不要空身用 goto 下海硬游，请先沿陆路寻找木材造船、改沿干岸绕行；如确需下水涉险请显式使用 swim。','先岸上造船/绕岸。冒险下水用 swim。');
}

export function projectedSystemPacket(text:string) {
  const view=packetView(text);
  return view ? {systemProjection:view} : {};
}

function render(e:ProjectableEvent,partition:number):View | undefined {
  const m=e.meta;
  if (!m?.scope || m.workerTaskId || m.playerPresence || m.taskOutcome && e.type!==EVIDENCE) return;
  const prefix = /^\[Minecraft · [^\]\n]+\] /u.exec(e.text)?.[0];
  if (!prefix) return;
  const body=e.text.slice(prefix.length), pack=m.serverPack==='qiandengji';
  const scope=JSON.stringify([partition,e.source,m.scope,m.realm,m.world,m.contextScope,m.bodyRun,m.serverPack]);
  const one=(part:Part):View=>({e,prefix,scope,parts:[part]});
  if (e.type===SNAPSHOT) {
    const compact = scene(body,m.sceneSpans,pack);
    if (compact) return {e,prefix,scope,...compact};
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
    if (m.queryNotice===true) {
      const compact=readNotice(body);
      if (compact) return one({text:compact});
    }
    if (pack) {
      const rpg=nativeStateView(body);
      if (rpg) return one(rpg);
      const compact=body.replace(mobName,'$3 Lv$1 HP$2');
      if (compact!==body) return one({text:compact});
    }
  }
  if (e.type===OBSERVATION && (m.nativeType==='minecraft.world'||m.nativeType==='mymc.world') &&
      /^往[东西南北]{1,2}走了 [\d.]+ 格,现在在 \(-?[\d.]+, -?[\d.]+, -?[\d.]+\)$/u.test(body)) {
    // Incremental movement is not a total distance or proof of arrival.
    return one({key:'move',text:body.replace(/^往([东西南北]{1,2})走了 ([\d.]+) 格,现在在 /u,'末段$1$2格 @')});
  }
  if (e.type===OBSERVATION && m.idleReadinessCue) return one({text:body
    .replace(/^当前无执行中或排队的身体任务，距首次空闲采样约 ([^。]+)。若现场仍适合，可以按现有计划和授权继续下一步。/u,'空闲约$1，按当前授权和现场判断。')
    .replace('若仍有可执行目标，按最新回执继续，不要只反复观察或记笔记。mc_do 若因参数被拒且未执行，本轮修正后重新提交；若已执行部分步骤，只续未完成的部分。信息足够就直接行动；缺资料才查 mc_bag 或 mc_options {"intent":"explore"}。尊重停止要求和明确的等待条件。','按最新回执续未完成部分，参数错当轮纠正，尊重停止与等待。')});
  if (e.type===SYSTEM && m.systemState===true && pack) {
    const packet=record(m.systemProjection);
    if(typeof packet.text==='string' && packet.text.length>0 && packet.text.length<=900 &&
        /^\[MC 系统\] MC_(?:RPG|COMMUNICATION|WAYPOINT_LIST|WAYPOINT_RESULT) \{/u.test(body)) {
      return one({text:packet.text,...(typeof packet.key==='string'?{key:packet.key}:{}),
        ...(typeof packet.at==='number'?{at:packet.at}:{})});
    }
    const s=systemStateView(body) ?? packetView(body);
    if (s) return one(s);
  }
  // Reuse just the scope label for the same producer. All content and
  // timestamps on unrecognized observations stay byte-identical.
  if (e.type===OBSERVATION || (e.type===SYSTEM && m.systemState===true)) return one({text:body});
}

/** One short-lived baseline per World instance, only for generated scene
 * readings. No chat, task receipts, untyped text or command acknowledgements.
 * Handoff, transition and expiry invalidate it before any subsequent comparison. */
export class DisplayedScene {
  private scope?:string;
  private fields=new Map<string,{text:string,at:number}>();
  private sampled=0;
  private lastBlock?:{at:number;number:string;reason:string};
  private details=new Map<string,{text:string;at:number}>();
  reset(){
    this.scope=undefined;
    this.fields.clear();
    this.sampled=0;
    this.lastBlock=undefined;
    this.details.clear();
  }
  apply(view:View):void {
    if(!view.header && view.e.type!==EVIDENCE && !view.parts.some(p=>p.key==='nativeRpg:profile')) return;
    const meta=view.e.meta, at=Date.parse(view.e.ts??'');
    if(!meta?.bodyRun || !meta.world || !meta.contextScope || !Number.isFinite(at)){
      this.reset();
      return;
    }
    const key=JSON.stringify([view.e.source,meta.scope,meta.realm,meta.world,meta.contextScope,meta.bodyRun,meta.serverPack]);
    if(key!==this.scope || at<this.sampled || at-this.sampled>=180_000)this.reset();
    for(const part of view.parts) if(part.expired){
      const keys=/^以下旧信息已失效，本次无读数：([A-Za-z]+(?:、[A-Za-z]+)*)$/u.exec(part.text)?.[1];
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
      if(part.key==='nativeRpg:profile'){
        part.text=part.text.split('\n').filter(line=>{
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
      } else this.fields.set(part.key,{text:part.text,at});
    }
    if(reduced && view.header)view.header='[当前现场·变化]';
  }
}

/** Per-delivery projection. The input archive is immutable. No shared or
 * process-wide cache. Chat and unrecognized events pass through unchanged. */
export function projectMinecraftBatch(events: readonly ProjectableEvent[], history?:DisplayedScene): ReadonlyMap<number,string|null> {
  const changes=new Map<number,string|null>();
  const latest=new Map<string,Part>(), views:(View|null)[]=[];
  let partition=0;
  for (const e of events) {
    if(e.meta?.worldTransition||e.meta?.bodyTransition) views.push(null);
    const b=record(e.meta?.bossBar);
    if (e.meta?.worldTransition || e.meta?.bodyTransition || (b.reason && b.reason!=='progress' && b.reason!=='timer')) partition++;
    const v=render(e,partition);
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
  let lastScope='';
  for (const v of views) {
    if(!v){history?.reset();lastScope='';continue;}
    history?.apply(v);
    const remaining=v.parts.filter(p=>!p.omit);
    if (!remaining.length) { changes.set(v.e.cursor,null); continue; }
    // Keep full identity on every scope change. The shared vanilla dimension
    // key may be shortened only when metadata agrees with the printed one.
    const label=v.e.meta?.world==='minecraft:overworld' && v.prefix.endsWith(' · minecraft:overworld] ')
      ? v.prefix.replace('[Minecraft · ','[MC ').replace(' · minecraft:overworld] ',' · overworld] ') : v.prefix;
    const prefix=v.scope===lastScope?'[MC] ':label;
    const body=(v.header ? v.header+'\n':'')+remaining.map(p=>p.text).join('\n');
    if (prefix+body!==v.e.text) changes.set(v.e.cursor,prefix+body);
    lastScope=v.scope;
  }
  return changes;
}
