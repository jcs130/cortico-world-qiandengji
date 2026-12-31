// V1 reuses perform_action for both catching and handing in fish. Match
// only the fixed, authenticated donation instruction, never a public listing.
// This describes a material requirement, not a grant, debit or completion.
export function ordinaryDonation(v:Record<string, unknown>){
  if(v.phase!=='perform_action'||typeof v.nextAction!=='string'||v.command!=='/mycli guild status'||
    v.nextCommand!==v.command||!Number.isSafeInteger(v.target)||Number(v.target)>4096||
    Number(v.target)<1||!Number.isSafeInteger(v.progress)||Number(v.progress)<0||Number(v.progress)>Number(v.target)||
    (v.type==='MC_MARKET_STATUS'?v.remaining!==Number(v.target)-Number(v.progress):
     v.type!=='MC_MARKET_CHECK'||v.ready!==false||v.reason!=='action_progress_incomplete'))return;
  const m=/^将 ([A-Z][A-Z0-9_]{0,63}) 备在本人随身背包，再用 \/mycli guild claim 主动交付；普通材料和特色物品按原物品规则区分。(?:需要补给先查看公会公共箱。)?$/u.exec(v.nextAction);
  if(m)return {item:m[1].toLowerCase(),need:Number(v.target)};
}
type Due = {item:string;need:number};
type Entry = {name?:string;count?:number;nbt?:unknown;customName?:unknown;components?:unknown[];removedComponents?:unknown[];componentMap?:Map<string,unknown>};
export function donationInventory(due:Due,slots:readonly (Entry|null|undefined)[]|undefined){
  if(!Array.isArray(slots)||slots.length<45)return;
  let plain=0,custom=0,bar=0;
  for(let i=9;i<45;i++){
    const s=slots[i];
    if(!s||s.name!==due.item)continue;
    if(!Number.isSafeInteger(s.count)||s.count<=0||s.count>99)return;
    if(s.nbt||s.customName||s.components?.length||s.removedComponents?.length||s.componentMap?.size)custom+=s.count;
    else if(i>=36)bar+=s.count;
    else plain+=s.count;
  }
  return {plain,custom,bar};
}
export function donationHint(due:Due,counts:ReturnType<typeof donationInventory>){
  const intro='[公会交物] 普通 '+due.item+'×'+due.need+'，进度是交物，不是继续刷前一阶段。';
  if(!counts)return intro+'库存待同步。实物放主背包，勿存箱。';
  const {plain,custom,bar}=counts;
  const gap=Math.max(0,due.need-plain);
  const step=!gap?'单独用 /mycli guild claim 交付，等本人回执。':
    (bar?'先把快捷栏普通货移入主背包。':'')+(bar<gap?'找普通货，先核库存或交易。':'');
  return intro+'主背包普通候选 '+plain+'/'+due.need+(custom?'，特殊 '+custom+' 不计':'')+
    (bar?'，快捷栏普通 '+bar:'')+'。勿存箱。'+step;
}
