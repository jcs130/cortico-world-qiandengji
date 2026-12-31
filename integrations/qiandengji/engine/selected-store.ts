import { createHash } from 'node:crypto';
import * as sdk from 'agent-mc-world/extension';
import type { InventoryArrivalMatcher } from 'agent-mc-world/extension';

type Viewer={ownerUuid:string;worldKey:string;revision:number;connection:number};
type Counts=Record<string,number>;
type Reject={rejected:string};
type Make=(key:string,read:(line:string)=>{debits:Counts}|Reject|null)=>InventoryArrivalMatcher;
const id=/^minecraft:[a-z0-9_]{1,80}$/;
const uuid=/^[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}$/;
const count=(n:unknown):n is number=>Number.isSafeInteger(n)&&Number(n)>=0&&Number(n)<=1_000_000;
function counts(r:unknown):r is Counts{
  return !!r&&typeof r==='object'&&!Array.isArray(r)&&Object.keys(r).length<=36
    &&Object.entries(r).every(([k,n])=>id.test(k)&&count(n));
}

function selection(command:string){
  const line=command.trim();
  if(!/^\/(?:agentfriend:)?mycli\s+(?:inventory|背包)\s+store\s+/i.test(line))return;
  const tokens=line.split(/\s+/),keep:Counts={};
  let includeHotbar=false;
  for(let i=3;i<tokens.length;i++){
    if(tokens[i]==='--json')continue;
    if(tokens[i]==='--include-hotbar'){includeHotbar=true;continue;}
    if(tokens[i]!=='--keep')return; // Includes previews and help.
    const m=/^(minecraft:[a-z0-9_]{1,80})=(\d{1,7})$/.exec(tokens[++i]??'');
    if(!m||Object.hasOwn(keep,m[1]!)||!count(+m[2]!))return;
    keep[m[1]!]=+m[2]!;
  }
  if(Object.keys(keep).length>0&&counts(keep))return {keep,includeHotbar};
}

// Selection is an allowlist. The server provides no nonce on an empty result.
// Use it only as a negative terminal for this request, never as proof of stock.
export function selectedStoreMatch(command:string,view?:Viewer,make=(sdk as {inventoryDebitMatcher?:Make}).inventoryDebitMatcher){
  const plan=selection(command);
  if(!make||!plan||!view||!uuid.test(view.ownerUuid)||!view.worldKey)return;
  const ids=Object.keys(plan.keep).sort();
  const key=createHash('sha256').update(JSON.stringify([view.ownerUuid,view.worldKey,view.revision,
    view.connection,plan.includeHotbar,ids.map(k=>[k,plan.keep[k]])])).digest('hex');
  return make('store:selected:'+key,line=>{
    if(line.length>16_384||!line.startsWith('MC_INVENTORY_BATCH '))return null;
    let row:Record<string,unknown>;
    try{row=JSON.parse(line.slice('MC_INVENTORY_BATCH '.length));}catch{return null;}
    if(!row||row.schemaVersion!==1||row.action!=='store_selected'||row.playerUuid!==view.ownerUuid||
        row.success!==true||row.dryRun!==false||row.outcomeUnknown===true||row.includeHotbar!==plan.includeHotbar||
        !counts(row.keep)||!counts(row.items)||!counts(row.carriedBefore)||!counts(row.projectedCarried)||!counts(row.carriedAfter)||
        ![row.plannedItems,row.moved,row.plannedFreedSlots,row.freedSlots,row.manaSpent,row.quotedMana].every(count)||
        row.plannedItems!==row.moved||row.freedSlots!==row.plannedFreedSlots||row.quotedMana!==row.manaSpent||
        row.leftForCapacity!==0||row.leftForUnavailableChest!==0)return null;
    const {keep,items,carriedBefore,projectedCarried,carriedAfter}=row;
    if(Object.keys(keep).length!==ids.length||
        Object.keys(items).some(k=>!ids.includes(k)||items[k]===0)||
        ids.some(k=>keep[k]!==plan.keep[k]||carriedBefore[k]===undefined||carriedAfter[k]===undefined||
          projectedCarried[k]!==carriedAfter[k]||carriedBefore[k]! - carriedAfter[k]! !==(items[k]??0)||
          (items[k]&&carriedAfter[k]!<keep[k]!))||
        Object.values(items).reduce((n,c)=>n+c,0)!==row.moved)return null;
    if(row.reason==='nothing_to_move'&&row.moved===0&&row.freedSlots===0&&row.manaSpent===0&&!('requestId' in row))
      return {rejected:'已核实此次没有可转移余量，未腾格。--keep 只处理列出的物品，不是把其余全存。改选未预留的多余整组，先看预览，勿重发原单。'};
    if(row.reason!=='completed'||!row.moved||typeof row.requestId!=='string'||!uuid.test(row.requestId))return null;
    return {debits:Object.fromEntries(Object.entries(items).map(([k,v])=>[k.slice(10),v]))};
  });
}
