import {it,expect} from 'vitest';
import {StationRecovery,deniedStation} from '../integrations/qiandengji/engine/station-recovery.ts';
const view={worldKey:'test',ownerUuid:'one',connection:1,revision:3};
const step={skill:'craft' as const,item:'oak_boat',count:1};
const refusal={taskId:3,kind:'blocked',steps:[{skill:'craft',outcome:'fail',why:null,detail:{text:'脚边 2 个位置都放不下工作台(服务端放置保护预检 deny: (-1, 64, 3) housing_outside_assigned_plot)。'},practiceInput:{item:step.item}}]};
function setup(){
  const r=new StationRecovery(), bot:any={entity:{position:{x:1,y:2,z:3}},
    registry:{blocksByName:{crafting_table:{id:3}},itemsByName:{oak_boat:{id:1}}},
    findBlocks:()=>[],recipesAll:(_:unknown,m:unknown,table:boolean)=>table?[{}]:[]};
  r.observe(refusal,view,bot,100);
  return {r,bot};
}
it('intercepts only local consecutive table-bound replays with unchanged prerequisites',()=>{
 const {r,bot}=setup();
 expect(r.admission([step],view,bot,110)).toContain('未再次排队');
 expect(r.admission([step,step],view,bot,110)).toBeNull();
 expect(r.admission([{...step,item:'stick'}],view,bot,110)).toBeNull();
 expect(r.admission([step],view,bot,15200)).toBeNull();
 bot.entity.position.x+=4;
 expect(r.admission([step],view,bot,110)).toBeNull();
 bot.entity.position.x-=4;bot.findBlocks=()=>[{}];
 expect(r.admission([step],view,bot,110)).toBeNull();
 bot.findBlocks=()=>[];bot.recipesAll=()=>[{}];
 expect(r.admission([step],view,bot,110)).toBeNull();
});
it('does not globalize permissions, carry stale guidance or consume chat text',()=>{
 const {r,bot}=setup();
 expect(deniedStation({...refusal,kind:'cancelled'})).toBeUndefined();
 expect(deniedStation({...refusal,steps:[{...refusal.steps[0],skill:'chat'}]})).toBeUndefined();
 for(const change of [{ownerUuid:'other'},{connection:2},{worldKey:'new'},{revision:4}])
   expect(r.hint({...view,...change},110)).toBe('');
 expect(r.hint(view,110)).toContain('现成工作台');
 expect(r.hint(view,90101)).toBe('');
 r.observe({...refusal,kind:'done',steps:[{...refusal.steps[0],outcome:'ok'}]},view,bot,120);
 expect(r.hint(view,130)).toBe('');
});
