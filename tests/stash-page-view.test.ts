import {describe,expect,it} from 'vitest';
import {STORAGE_TRADE_QUERIES} from '../integrations/qiandengji/engine/storage-trade-query.ts';

import {QIANDENGJI_SERVER_QUERIES} from '../integrations/qiandengji/engine/server-query.ts';

it('limits opt-in echo folding to state packet projections',()=>{
  const selected=QIANDENGJI_SERVER_QUERIES.filter(q=>'foldProjectedEcho' in q && q.foldProjectedEcho===true);
  expect(selected.map(q=>q.id).sort()).toEqual(['dungeon.status','party.status','trial.status']);
  for (const q of selected) expect('presentReply' in q && typeof q.presentReply==='function').toBe(true);
});

const declared=STORAGE_TRADE_QUERIES.find(q=>q.id==='storage.stash')!;
type RowView=(reply:Readonly<{text:string;textTruncated:boolean;data?:unknown;ok?:boolean;dataTruncated?:boolean}>)=>
  {text:string;data?:unknown}|undefined;
const query=declared as typeof declared & {presentReply:RowView};
const row=(slot:number)=>({slot,id:'minecraft:stone',count:2,displayName:null,enchantments:null});
function fixture() {
  const items=Array.from({length:54},(_,i)=>row(i+55));
  return {ok:true,text:'MC_STASH_SUMMARY occupied=54/54 page=2 pages=10 capacity=540',textTruncated:false,
    data:{source:'personal_stash',page:2,pages:10,pageSize:54,capacity:540,
      occupiedOnPage:54,freeSlotsOnPage:0,slotRange:[55,108],items,complete:true,
      scope:'requested_page_only',pendingRewards:null,note:'Use global slots. Other pages are unknown.'}};
}

describe('read-only slot tuples for personal stash pages',()=>{
  it('keeps actual global slot numbers, custom names, enchantments and page limits',()=>{
    const input=fixture();
    const item={...row(58),displayName:'标记 "A"\t/ 测试',enchantments:'sample:glow:1'};
    Object.assign(input.data.items[3],item);
    input.data.items.reverse();
    const before=JSON.stringify(input);
    const view=query.presentReply!(input) as {text:string;data:Record<string,any>};
    expect(view.text).toBe(input.text);
    expect(view.data.itemColumns).toEqual(['slot','id','count','displayName','enchantments']);
    const {items,itemColumns,...meta}=view.data;
    expect(JSON.stringify(view).length).toBeLessThan(before.length*0.55);
    const decoded=items.map((values:unknown[])=>Object.fromEntries(itemColumns.map((k:string,i:number)=>[k,values[i]])));
    expect({...meta,items:decoded}).toEqual(input.data);
    expect(JSON.stringify(input)).toBe(before);
  });

  it('uses the actual multi-line match result without mixing slots or merging stacks',()=>{
    const parts:unknown[]=[];
    for(const slot of [487,490,530,539]){
      const raw='MC_STASH slot='+slot+' id=minecraft:oak_log count=5 name=- enchants=-';
      const r=query.matchReply(raw,['10'],'sample',parts)!;
      expect(r.partial).toBe(true);
      parts.push(r.data);
    }
    const text='MC_STASH_SUMMARY occupied=4/54 page=10 pages=10 capacity=540';
    const parsed=query.matchReply(text,['10'],'sample',parts)!;
    const view=query.presentReply!({text,textTruncated:false,...parsed})!;
    expect(view.data).toMatchObject({page:10,freeSlotsOnPage:50,scope:'requested_page_only',pendingRewards:null,
      items:[487,490,530,539].map(slot=>[slot,'minecraft:oak_log',5,null,null])});
  });

  it('keeps partial reads, unexpected fields, failures and small pages untouched',()=>{
    const input=fixture(),d=input.data;
    for (const patch of [{ok:false},{text:'unknown'},{textTruncated:true},{dataTruncated:true}]){
      expect(query.presentReply!({...input,...patch})).toBeUndefined();
    }
    for (const patch of [{source:'inventory'},{items:[]},{itemColumns:['slot']},{page:3},{complete:false},
      {items:[row(55),...d.items.slice(0,-1)]},{occupiedOnPage:1},{freeSlotsOnPage:1},{scope:'all'},
      ...[{itemValue:1},{id:'bad'},{slot:1},{count:-1},{displayName:{}}].map(change=>({
        items:[{...row(55),...change},...d.items.slice(1)]}))]){
      expect(query.presentReply!({...input,data:{...d,...patch}})).toBeUndefined();
    }
    const tiny={...d,items:[row(55)],occupiedOnPage:1,freeSlotsOnPage:53};
    expect(query.presentReply!({...input,text:input.text.replace('54/54','1/54'),data:tiny})).toBeUndefined();
  });
});
