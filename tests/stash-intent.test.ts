import {expect,it} from 'vitest';
import {MINECRAFT_DEFAULTS} from 'agent-mc-world/extension';
import {QiandengjiEngine} from '../integrations/qiandengji/engine/world.ts';
import {personalStashHelp,STORAGE_TRADE_QUERIES} from '../integrations/qiandengji/engine/storage-trade-query.ts';
import {storeAdmission} from '../integrations/qiandengji/engine/stash-materials.ts';

const inventory=STORAGE_TRADE_QUERIES.find(q=>q.id==='storage.inventory')! as any;
function page(){
  const items=Array.from({length:36},(_,slot)=>({slot,id:'minecraft:stone',count:slot+1,
    displayName:slot===2?'sample name':null,enchantments:slot===30?'unbreaking:2':null}));
  const text='MC_INVENTORY_SUMMARY slots=0-35';
  return {ok:true,text,textTruncated:false,data:inventory.matchReply(text,[],'fixture',items).data};
}
it('projects only the model text of a proved, complete carried inventory including slot zero',()=>{
  const input=page(), saved=structuredClone(input);
  const {itemColumns,items,...metadata}=inventory.presentReply(input).data;
  const decoded=items.map((a:unknown[])=>Object.fromEntries(itemColumns.map((name:string,i:number)=>[name,a[i]])));
  expect({...metadata,items:decoded}).toEqual(input.data);
  expect([decoded[0].slot,decoded[35].slot]).toEqual([0,35]);
  expect(input).toEqual(saved);
  expect(JSON.stringify(inventory.presentReply(input)).length).toBeLessThan(JSON.stringify(saved).length*0.6);
});
it('leaves partial, failed, extended and mixed-slot replies untouched',()=>{
  const raw=page(), first=raw.data.items[0],tail=raw.data.items.slice(1);
  for(const patch of [{ok:false},{textTruncated:true},{dataTruncated:true},{text:'MC_STASH_SUMMARY'}])
    expect(inventory.presentReply({...raw,...patch})).toBeUndefined();
  for(const patch of [{complete:false},{capacity:540},{source:'personal_stash'},{occupied:1},
      {items:[{...first,customData:'keep'},...tail]},{items:[{...first,slot:36},...tail]},
      {items:[{...first,slot:2},...tail]},{items:[{...first,count:-1},...tail]}])
    expect(inventory.presentReply({...raw,data:{...raw.data,...patch}})).toBeUndefined();
});
it('finds an item before paging and keeps the two directions distinct',async()=>{
  const world=new QiandengjiEngine({cfg:structuredClone(MINECRAFT_DEFAULTS)});
  const tool=world.tools().find(t=>t.name==='mc_help')!;
  const q='from personal stash take item by slot';
  const reply=await tool.handler({query:q},{} as never);
  expect(reply).toMatchObject({data:{topic:'storage.stash',sent:false}});
  const help=personalStashHelp('怎么从个人箱取回材料')!;
  for(const s of ['storage.find','storage.stash','take <全局箱槽1–540>','putslot <随身槽0–35>'])
    expect(help).toContain(s);
  for(const s of ['普通箱子怎么取','take from a chest','如何取个人箱待领奖励','个人箱和末影箱能交换吗','从个人箱取物'+'x'.repeat(250)])
    expect(personalStashHelp(s)).toBeUndefined();
  const controller=new AbortController();
  controller.abort();
  await expect(tool.handler({query:q},{signal:controller.signal} as never)).rejects.toThrow();
});
it('never silently turns incorrect deposit syntax into a withdrawal or sends a global slot as a bag slot',()=>{
  const check=(cmd:string)=>storeAdmission('/mycli arena stash '+cmd,()=>[]);
  for(const s of ['putslot 477 minecraft:torch 1','putslot -1 1','putslot 42 2','putslot 1 0','putslot 0 65'])
    expect(check(s)).toContain('未发送');
  for(const s of ['putslot 0 1','putslot 35 64','take 477 1','list 4','collect'])
    expect(check(s)).toBeNull();
});
