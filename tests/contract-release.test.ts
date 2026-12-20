import {expect,it} from 'vitest';
import { ContractRelease } from '../integrations/qiandengji/engine/contract-release.ts';

const viewer={ownerUuid:'aaaaaaaa-0000-4444-aaaa-aaaaaaaaaaaa',worldKey:'minecraft:custom',revision:1,connection:1};
const cmd='/mycli guild abandon tm_example';
const item={group:'guild',sourceSystem:'contract',sourceId:'tm_example',itemId:'contract:tm_example',state:'active',journalState:'in_progress'};
const page={filter:'mine',items:[item]};
it('reserves the one guild slot only for a fresh personal active record and leaves independent activities available',()=>{
  const g=new ContractRelease(),next='/mycli guild accept db_other';
  g.journal({...page,filter:'all'},1000,viewer);
  expect(g.admission(next,viewer,2000)).toBeNull();
  g.journal(page,3000,viewer);
  expect(g.admission(next,viewer,3500)).toContain('在办 tm_example');
  expect(g.admission('/mycli guild accept tm_example',viewer,3500)).toContain('未重复接单');
  expect(g.admission('/mycli dungeon start elsewhere normal',viewer,3500)).toBeNull();
  expect(g.admission(next,{...viewer,revision:2},3500)).toBeNull();
  // The accepted journal page is still current at 96s. Use the same
  // two-minute freshness horizon for planning and command admission.
  expect(g.admission(next,viewer,99000)).toContain('未重复接单');
  expect(g.admission(next,viewer,123000)).toBeNull();
  g.journal(page,95000,viewer);
  g.notice('已放弃「示例」，本次进度清零；可重新接单。');
  expect(g.admission(next,viewer,96000)).toBeNull();
});
it('keeps blocked work, never schedules abandonment, and accepts an intentional exit after a fresh check',()=>{
  const g=new ContractRelease();
  expect(g.admission('/mycli guild status',viewer,1000)).toBeNull();
  expect(g.admission('/mycli 工会 放弃',viewer,1000)).toContain('ID');
  expect(g.admission(cmd,viewer,1000)).toContain('guild market tm_example');
  g.journal(page,80000,viewer);
  expect(g.admission(cmd,viewer,92000)).toContain('重新确认');
  g.journal(page,93000,viewer);
  expect(g.admission(cmd,viewer,94000)).toBeNull();
  expect(g.admission(cmd,viewer,94001)).toBeNull();
  g.submitted(cmd);
  expect(g.admission(cmd,viewer,94003)).toContain('未撤单');
});
it('rejects stale, completed, mismatched and cross-world work',()=>{
  for(const change of [{sourceId:'new'},{subjectUuid:'someone'},{worldKey:'elsewhere'},{journalState:'ready_to_claim'},{remaining:0}]){
    const g=new ContractRelease();
    g.admission(cmd,viewer,0);
    g.journal({...page,items:[{...item,...change}]},94000,viewer);
    expect(g.admission(cmd,viewer,95000)).toContain('未撤单');
  }
  const g=new ContractRelease();
  g.admission(cmd,viewer,0); g.journal(page,94000,viewer);
  expect(g.admission(cmd,{...viewer,connection:2},95000)).toContain('未撤单');
});

it('uses a server conflict only for the current session and never as evidence for dropping work',()=>{
  const g=new ContractRelease(),next='/mycli guild accept other';
  const conflict='已有在途委托「示例 (tm_example)」，暂不能同时接取「other」；请先核实进度。';
  g.notice('<Speaker> '+conflict,viewer,2000);
  expect(g.admission(next,viewer,3000)).toBeNull();
  g.admission(cmd,viewer,3000);
  g.notice(conflict,viewer,98000);
  expect(g.admission(next,viewer,99000)).toContain('在办 tm_example');
  expect(g.admission(next,{...viewer,connection:2},99000)).toBeNull();
  expect(g.admission(cmd,viewer,99000)).toContain('重新确认');
  g.journal({...page,items:[]},100000,viewer);
  expect(g.admission(next,viewer,100100)).toBeNull();
});

it('mirrors review and busy slots only within the verified session and does not guess task type',()=>{
  const g=new ContractRelease();
  g.journal(page,1000,viewer);
  const reply=g.admission(cmd,viewer,2000);
  expect(reply).not.toMatch(/场地|材料|建造/);
  expect(reply).toContain('本阶段要求');
  expect(g.actionGates(viewer,3000)).toEqual([
    {tool:'command:abandon',until:92000},{tool:'command:accept',occupied:true,until:121000}]);
  for(const other of [undefined,{...viewer,worldKey:'elsewhere'},{...viewer,ownerUuid:'other'},{...viewer,revision:2},{...viewer,connection:2}])
    expect(g.actionGates(other,3000)).toEqual([]);
  expect(g.actionGates(viewer,0)).toEqual([]);
  expect(g.actionGates(viewer,92000)).toHaveLength(1);
  expect(g.admission(cmd,viewer,93000)).toContain('重新确认');
  expect(g.actionGates(viewer,121000)).toEqual([]);
});
it('a sent or refused operation never clears a verified active contract',()=>{
  const g=new ContractRelease(), next='/mycli guild accept other';
  g.journal(page,1000,viewer);
  for(const submitted of [next,'/mycli guild claim',cmd]){
    g.submitted(submitted);
    expect(g.admission(next,viewer,3000)).toContain('未重复接单');
  }
  g.notice('已放弃「示例」，本次进度清零；可重新接单。');
  expect(g.actionGates(viewer,4000)).toEqual([]);
  expect(g.admission(next,viewer,4000)).toBeNull();
});

it('stops replaying a refused exam only with a correlated personal busy reply, not on speculation',()=>{
  const g=new ContractRelease(), exam='/mycli guild exam start basic';
  const denied='MC_GUILD_EXAM {"type":"error","ok":false,"reason":"task_slot_busy"}';
  g.journal(page,1000,viewer);
  g.notice(denied,viewer,1100);
  expect(g.admission(exam,viewer,1150)).toBeNull();
  g.submitted(exam,viewer,1200);
  g.notice(denied,{...viewer,revision:2},1250);
  expect(g.admission(exam,viewer,1300)).toBeNull();
  g.notice(denied,viewer,1400);
  expect(g.admission(exam,viewer,2000)).toContain('task_slot_busy');
  expect(g.admission(exam,{...viewer,connection:2},2000)).toBeNull();
  expect(g.admission('/mycli guild exam status',viewer,2000)).toBeNull();
  expect(g.admission(exam+'_other',viewer,2000)).toBeNull();
  expect(g.admission(exam,viewer,125000)).toBeNull();
  g.journal(page,126000,viewer);
  expect(g.admission(exam,viewer,127000)).toContain('task_slot_busy');
  g.journal({filter:'mine',items:[]},128000,viewer);
  expect(g.admission(exam,viewer,129000)).toBeNull();
});
