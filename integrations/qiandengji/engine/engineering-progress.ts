// Read-only engineering evidence. Authorization stays in Housing.siteGrant.
// The contract describes block types, while a player actually carries items.
type Row=Record<string,unknown>;
type CellFault='missing_on'|'missing_off'|'not_sampled'|'wrong_material'|'unchanged_baseline'|'verified';
const stateText:Record<CellFault,string>={missing_on:'缺通电',missing_off:'缺断电',not_sampled:'未采样',
  wrong_material:'器件不符',unchanged_baseline:'仍是底图',verified:'已验'};
export interface CircuitReading {
  missing: {item:string;need:number}[];
  failures: Map<string,CellFault>;
  signature:string;
  partsComplete?:true;
  /** Set only by a fresh current_step sample. Independent of signal count. */
  connected?:boolean;
  /** Surplus is valid only for this complete, identified check. */
  wireSurplus?:number;
}
function record(v:unknown):v is Row {return v!==null&&typeof v==='object'&&!Array.isArray(v);}
export function readCircuit(e:Row,project:{components:ReadonlyMap<string,number>;outputs:ReadonlyMap<string,string>},
  reason:unknown,verified:number,total:number):CircuitReading|undefined {
  if(reason!=='signal_not_observed'&&reason!=='missing_components')return;
  const missing=[],failures=new Map<string,CellFault>();
  if (e.missingComponents!==undefined) {
    if(!record(e.missingComponents)||Object.keys(e.missingComponents).length>24)return;
    for(const [key,need] of Object.entries(e.missingComponents)){
      const block=key.toLowerCase(),required=project.components.get(block);
      if(!required||key!==key.toUpperCase()||typeof need!=='number'||!Number.isSafeInteger(need)||need<1||need>required)return;
      if(e.added!==undefined&&(!record(e.added)||(e.added[key]??0)!==required-need))return;
      missing.push({item:block==='redstone_wire'?'redstone':block,need});
    }
    missing.sort((a,b)=>a.item.localeCompare(b.item));
  }
  if((reason==='missing_components')!==!!missing.length)return;
  if(e.signalOutputs!==undefined){
    if(!Array.isArray(e.signalOutputs)||e.signalOutputs.length!==total||total!==project.outputs.size)return;
    const seen=new Set<string>();
    for(const out of e.signalOutputs){
      if(!record(out)||typeof out.at!=='string'||seen.has(out.at)||typeof out.material!=='string'
          ||project.outputs.get(out.at)!==out.material.toLowerCase()||typeof out.reason!=='string'
          ||!Object.hasOwn(stateText,out.reason))return;
      const state=out.reason as CellFault;
      if(out.verified!==(state==='verified')||out.seenOn!==(state==='verified'||state==='missing_off')
        ||out.seenOff!==(state==='verified'||state==='missing_on'))return;
      seen.add(out.at);
      if(!out.verified)failures.set(out.at,state);
    }
    if(total-failures.size!==verified)return;
  }
  const added=e.added;
  const complete=reason==='signal_not_observed'&&record(added)&&project.components.size>0
    &&[...project.components].every(([k,n])=>{const found=added[k.toUpperCase()];return typeof found==='number'&&Number.isSafeInteger(found)&&found>=n;});
  const goal=project.components.get('redstone_wire');
  const wire=complete&&record(added)&&goal?Number(added.REDSTONE_WIRE)-goal:0;
  return {missing,failures,...(complete?{partsComplete:true as const}:{}),
    ...(Number.isSafeInteger(wire)&&wire>0?{wireSurplus:wire}:{}),signature:JSON.stringify([missing,[...failures].sort()])};
}
// Bill of materials, required output locations and switch samples are
// independent. A spare actuator anywhere in the plot can satisfy the bill.
export function outputPlacementIssue(sample:CircuitReading|undefined,outputs:ReadonlyMap<string,string>){
  if(!sample)return;
  for(const [key,reason] of sample.failures){
    const material=outputs.get(key);
    if(!material||!(reason==='wrong_material'||reason==='unchanged_baseline'))continue;
    return '指定输出 ['+key+'] 需 '+material+'，'+stateText[reason]+'。'+
      (sample.partsComplete?'场内总数够，先核对是否装错位置。':'')+
      '先核对该格和占用，别拆底图或别人的设备。修正后再测通断。';
  }
}
export function describeCircuit(sample?:CircuitReading,current?:{outputs:ReadonlyMap<string,string>}) {
  if(!sample)return '';
  const rows=[...sample.failures].map(([key,s])=>{
    const expected=current?.outputs.get(key);
    return key+' '+stateText[s]+(expected&&(s==='wrong_material'||s==='unchanged_baseline')?'（需 '+expected+'）':'');
  });
  const count=sample.missing.length?'场内还缺 '+sample.missing.map(x=>x.item+'×'+x.need).join('、')+'。'
    :sample.partsComplete?(current?'场内部件总数够。':'上次验收部件数量已够。'):'';
  return count+(rows.length?'未通过的输出 '+rows.join('；')+'。':'');
}

/** Site details are observations, never claim/verification receipts. Both
 * parts of a reading must identify the exact frozen step. Never supplement
 * an unavailable current sample with blocks from a historical check. */
export function readEngineeringDetail(d:Row,p:{task:string;run:string;stage:number;plot:{plotId:string};
  components:ReadonlyMap<string,number>;outputs:ReadonlyMap<string,string>},now:number) {
  const e=d.engineeringEvidence;
  if(!record(e)||d.runId!==p.run||d.id!==p.task||d.currentStep!==p.stage||e.schemaVersion!==1||e.readOnly!==true||
     e.scope!=='current_step'||e.step!==p.stage||e.task!==p.task||e.runId!==p.run||e.site!==p.plot.plotId)return;
  const c=e.current;
  if(!record(c)||c.status!=='observed'||!record(c.evidence)||!Number.isSafeInteger(c.observedAt)||
     !Number.isSafeInteger(d.observedAt)||Number(c.observedAt)>Number(d.observedAt)||
     Number(c.observedAt)>now+5000||now-Number(c.observedAt)>30_000)return;
  const value=c.evidence;
  if(value.site!==p.plot.plotId||!record(value.missingComponents)||!record(value.added)||
      !p.outputs.size||!Array.isArray(value.signalOutputs)||value.signalOutputsRequired!==p.outputs.size||
      !Number.isSafeInteger(value.signalOutputsVerified))return;
  const count=Number(value.signalOutputsVerified),total=p.outputs.size;
  for(const [material,required] of p.components){
    const key=material.toUpperCase(),made=value.added[key]??0;
    if(!Number.isSafeInteger(made)||Number(made)<0||
      (value.missingComponents[key]??0)!==Math.max(0,required-Number(made)))return;
  }
  const reason=Object.keys(value.missingComponents).length?'missing_components':'signal_not_observed';
  const sample=readCircuit(value,p,reason,count,total);
  if(!sample)return;
  if(typeof value.connected==='boolean'){
    sample.connected=value.connected;
    sample.signature+=value.connected?':linked':':split';
  }
  return {sample,count,total,at:Math.min(now,Number(c.observedAt))};
}
