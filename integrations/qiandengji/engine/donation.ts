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

// Called after the self/connection/run checks. Server progress is a snapshot
// of ordinary carried items, not a debit. Recompute shortages from live slots.
export function deliveryRequirement(row:Record<string,unknown>):Due|undefined{
  const req=row.deliveryRequirement;
  if(!req||typeof req!=='object'||Array.isArray(req))return;
  const {itemId,quantity,progress,remaining,plainOnly,inventory}=req as Record<string,unknown>;
  if(inventory!=='player_storage'||plainOnly!==true||typeof itemId!=='string'||
    !/^minecraft:[a-z][a-z0-9_]{0,62}$/u.test(itemId)||itemId==='minecraft:air'||
    !Number.isSafeInteger(quantity)||Number(quantity)<1||Number(quantity)>4096||
    !Number.isSafeInteger(progress)||Number(progress)<0||Number(progress)>Number(quantity)||
    remaining!==Number(quantity)-Number(progress)||row.target!==quantity||row.progress!==progress||
    row.remaining!==undefined&&row.remaining!==remaining)return;
  return {item:itemId.slice('minecraft:'.length),need:Number(quantity)};
}
type Entry = {name?:string;count?:number;nbt?:unknown;customName?:unknown;components?:unknown[];removedComponents?:unknown[];componentMap?:Map<string,unknown>};
/** Use the same component test on player slots and live container stacks.
 * Inventory location is checked separately at claim time. */
export function ordinaryStack(s:Entry){
  return !s.nbt && !s.customName && !s.components?.length && !s.removedComponents?.length && !s.componentMap?.size;
}
export function donationInventory(due:Due,slots:readonly (Entry|null|undefined)[]|undefined){
  if(!Array.isArray(slots)||slots.length<45)return;
  let plain=0,custom=0,bar=0;
  for(let i=9;i<45;i++){
    const s=slots[i];
    if(!s||s.name!==due.item)continue;
    if(!Number.isSafeInteger(s.count)||s.count<=0||s.count>99)return;
    if(!ordinaryStack(s))custom+=s.count;
    else if(i>=36)bar+=s.count;
    else plain+=s.count;
  }
  return {plain,custom,bar};
}
// GuildManager.countPlainStorage iterates PlayerInventory.getStorageContents:
// both the ordinary inventory and the hotbar, never armor or the offhand.
export function donationAvailable(counts:ReturnType<typeof donationInventory>){
  return counts ? counts.plain+counts.bar : 0;
}
export function donationHint(due:Due,counts:ReturnType<typeof donationInventory>){
  const intro='[公会交物] 普通 '+due.item+'×'+due.need+'，进度是交物，不是继续刷前一阶段。';
  if(!counts)return intro+'库存待同步。背包和快捷栏可用，勿存箱。';
  const {custom,bar}=counts;
  const have=donationAvailable(counts);
  const step=have>=due.need?'单独用 /mycli guild claim 交付，等本人回执。':
    '还缺 '+(due.need-have)+'，先核库存或交易。';
  return intro+'随身普通候选 '+have+'/'+due.need+(bar?'（含快捷栏 '+bar+'）':'')+
    (custom?'，特殊 '+custom+' 不计':'')+'。勿存箱。'+step;
}
