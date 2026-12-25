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
export function describeCircuit(sample?:CircuitReading) {
  if(!sample)return '';
  const rows=[...sample.failures].map(([key,s])=>key+' '+stateText[s]);
  return (sample.missing.length?'先补 '+sample.missing.map(x=>x.item+'×'+x.need).join('、')+'。':sample.partsComplete?'上次验收部件数量已够。':'')+
    (rows.length?'本次缺路 '+rows.join('；')+'。':'');
}
