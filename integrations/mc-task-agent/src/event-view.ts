import { nativeStateView, packSceneView, systemStateView } from '#qiandengji';
import { SNAPSHOT, SYSTEM, OBSERVATION, EVIDENCE } from './observation.ts';

export interface ProjectableEvent {
  cursor:number; source:string; type:string; text:string; meta?:Record<string,unknown>;
}
type Part = { key?:string; text:string; at?:number; omit?:boolean };
type View = { e:ProjectableEvent; scope:string; prefix:string; parts:Part[]; header?:string };
type Span = [key:string,length:number];
const movable = new Set(['place','clock','body','life','queue','worker','goals','goalMaterials','currentTrial','travelOptions',
  'companions','construction','nativeRpg','rpgProgress','coBuild','guildState','communication','messages','explorationPulse','ownBase']);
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
    if (rpg) { parts.push(rpg); continue; }
    let projected = pack ? packSceneView(key,value) : value;
    if (key==='goals') projected = projected.replace(/^登记意图，进度待核对，变化时用 mc_goal 订正。/u,'[意图待核] ');
    if (key==='ownBase') projected = projected.split('清理改造自家区域时：')[0]!;
    if (key==='place') projected = projected.replace('周边视线（64 格；近处 8 格内未直视实体另列，来自当前实体同步，不是声音）。\n','');
    parts.push({key:movable.has(key) ? 'state:'+key : undefined,text:projected});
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
    return '[查询索引·非完成证明] '+data.query+' '+JSON.stringify(data.arguments ?? [])+' @'+data.observedAt+
      ' mc_query_receipt '+JSON.stringify({requestId:data.requestId});
  } catch { return; }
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
    if (x.kind==='task' && x.terminal && x.phase==='completed' && !m.recoveryProbe) {
      // Only shorten the lossless JSON wrapper for a successful step.
      try {
        const data=JSON.parse(body);
        if (data.id===x.id && data.phase===x.phase && Array.isArray(data.steps) &&
          Object.keys(data).every(k=>['id','kind','phase','steps'].includes(k)) &&
          data.steps.every((s:Record<string,unknown>)=>s.outcome==='ok' &&
            Object.keys(s).every(k=>['skill','outcome','detail','observedEffect'].includes(k)))) {
          const lines = data.steps.map((s:Record<string,unknown>) => {
            const change=record(record(s.observedEffect).changed);
            const changed=Object.keys(change).filter(k=>change[k]===true);
            return String(s.skill)+' '+(s.detail ?? '')+(changed.length?' Δ'+changed.join(','):'');
          });
          return one({text:'[动作完成 '+x.id+'] '+lines.join('；')});
        }
      } catch { /* Opaque evidence is never discarded. */ }
    }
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
    }
  }
  if (e.type===SYSTEM && m.systemState===true && pack) {
    const s=systemStateView(body);
    if (s) return one(s);
  }
}

/** Per-delivery projection. No cross-turn cache, no mutation, and no access to
 * another producer's state. Interruptions, chat and unrecognized events pass through. */
export function projectMinecraftBatch(events: readonly ProjectableEvent[]): ReadonlyMap<number,string|null> {
  const changes=new Map<number,string|null>();
  const latest=new Map<string,Part>(), views:View[]=[];
  let partition=0;
  for (const e of events) {
    const b=record(e.meta?.bossBar);
    if (e.meta?.worldTransition || e.meta?.bodyTransition || (b.reason && b.reason!=='progress' && b.reason!=='timer')) partition++;
    const v=render(e,partition);
    if (!v) continue;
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
    const remaining=v.parts.filter(p=>!p.omit);
    if (!remaining.length) { changes.set(v.e.cursor,null); continue; }
    const prefix=v.scope===lastScope?'[MC] ':v.prefix;
    const body=(v.header ? v.header+'\n':'')+remaining.map(p=>p.text).join('\n');
    if (prefix+body!==v.e.text) changes.set(v.e.cursor,prefix+body);
    lastScope=v.scope;
  }
  return changes;
}
