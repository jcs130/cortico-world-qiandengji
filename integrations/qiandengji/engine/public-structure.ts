/** Public-structure denials are authoritative for the attempted cell.
 * A bounding envelope is NOT a rectangular ACL. Cache only explicitly
 * inclusive cuboids, and only for the rejected action in the actual world. */
type Row = Record<string,unknown>;
const obj=(v:unknown):v is Row=>!!v&&typeof v==='object'&&!Array.isArray(v);
const cell=(v:unknown):v is number[]=>Array.isArray(v)&&v.length===3&&v.every(n=>Number.isSafeInteger(n)&&Math.abs(n)<=30_000_000);
const dim=(s:string)=>s.replace(/^minecraft:/,'');
type Area = { min:number[]; max:number[] };
export function containsCell(box:Area,p:{x:number;y:number;z:number}){
  return [p.x,p.y,p.z].every((n,i)=>Number.isSafeInteger(n)&&box.min[i]<=n&&n<=box.max[i]);
}
export function publicDenial(raw:unknown,world:string,now=Date.now()){
  const text=typeof raw==='string'&&raw.startsWith('MC_PROTECTION ')?raw.slice(14):
    raw instanceof Uint8Array&&raw.byteLength<=32769?Buffer.from(raw.subarray(raw[0]===1?1:0)).toString('utf8'):'';
  if(!text||text.length>32768)return;
  let v:unknown;
  try{v=JSON.parse(text);}catch{return;}
  if(!obj(v)||v.schemaVersion!==1||v.kind!=='building'||v.reason!=='public_structure_guard'||
     v.readOnly!==false||v.cancelled!==true||v.status!=='deny'||v.allowed!==false||
     v.action!=='break'||v.eventType!=='BlockBreakEvent'||v.retrySameAction!==false||
     typeof v.world!=='string'||!world||world==='*'||dim(v.world)!==dim(world)||
     (v.dimension!==undefined&&v.dimension!==v.world)||
     typeof v.sessionId!=='string'||!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu.test(v.sessionId)||
     typeof v.sequence!=='number'||!Number.isSafeInteger(v.sequence)||v.sequence<0||
     v.eventId!==v.sessionId+':'+v.sequence||typeof v.observedAt!=='number'||!Number.isSafeInteger(v.observedAt)||
     now-v.observedAt>5000||v.observedAt-now>2000)return;
  const pos=[v.x,v.y,v.z];
  if(!cell(pos))return;
  const pt={x:pos[0],y:pos[1],z:pos[2]};
  const b=v.ruleBounds;
  let area:Area|undefined;
  if(obj(b)&&b.shape==='cuboid'&&b.envelopeOnly===false&&b.inclusive===true&&v.boundaryInclusive===true&&
     typeof v.ruleId==='string'&&v.ruleId.length>0&&b.id===v.ruleId&&b.world===v.world&&cell(b.min)&&cell(b.max)){
    const bounds={min:b.min,max:b.max};
    if(containsCell(bounds,pt))area=bounds;
  }
  return {eventId:v.eventId,at:v.observedAt,area,
    reply:{...pt,action:'break' as const,dimension:dim(world),status:'deny' as const,reason:'公共设施禁止拆除，换到范围外并重新核实目标格。'}};
}
export type PublicDenial=NonNullable<ReturnType<typeof publicDenial>>;

type Attempt = {at:number;x:number;y:number;z:number};
type Run = {skill?:string;elapsedMs:number};
/** Instant crops can have cleared targetDigBlock before the receipt arrives.
 * Match the last packet, the current step and the server's actual denied cell.
 * An unrelated new step, target or task must not be stopped by a late reply. */
export function sameBreak(d:PublicDenial,step:Run|null|undefined,last:Attempt|undefined,target:Omit<Attempt,'at'>|undefined,now=Date.now()){
  if(!step||!last||!['harvest','dig','collect','excavate','tunnel','level'].includes(step.skill??'')||
    !(step.elapsedMs>=0&&now>=last.at&&now-last.at<=Math.min(step.elapsedMs,5000))||d.at<last.at-1000)return false;
  const same=(p:Omit<Attempt,'at'>)=>p.x===d.reply.x&&p.y===d.reply.y&&p.z===d.reply.z;
  return same(last)&&(!target||same(target));
}
