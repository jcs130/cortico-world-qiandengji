import test from 'node:test';
import assert from 'node:assert/strict';
import {PlayerHistoryView} from '../src/player-history-view.ts';
import {minecraftObservation, MEMORY} from '../src/observation.ts';

const run='active-body';
const epoch=Date.parse('2026-10-21T10:00:00Z');
const world='sandbox:plain';
const subject='a'.repeat(32);
const mem={protocol:'agent-mc/player-memory/v1',localOnly:true,historical:true,currentWorldVerified:false,
  playerName:'Alex',playerUuid:'eb07bf73-83bc-4087-90ad-d8b19fa6ed38',entries:[{id:'note1',revision:1,summary:'Met by the lake'}]};
const message='[游戏玩家历史] 账号 Alex；Met by the lake';
function row(n:number,meta:Record<string,unknown>={},ms=n*1000){
  return {source:'engine',senderKey:'engine',cursor:n,origin:'external',type:MEMORY,
    ts:new Date(epoch+ms).toISOString(),text:'[Minecraft · Example] '+message,
    meta:{world,bodyRun:run,contextScope:'realm-1',bodyCursor:n,nativeType:'minecraft.memory',
      gamePlayerMemory:mem,gamePlayerMemorySubjectRef:subject,...meta}};
}
const project=(view:PlayerHistoryView,input:ReturnType<typeof row>[])=>[...view.project(input,run,new Map()).keys()];

test('pass the SDK subject token through for a local recall only',()=>{
  for(const ref of [subject,undefined,'not-a-hash','A'.repeat(32)]) {
    const m=minecraftObservation({origin:'external',source:'minecraft',cursor:4,ts:'2026-10-21T10:00:00Z',
      type:'minecraft.memory',text:message,meta:{gamePlayerMemory:mem,gamePlayerMemorySubjectRef:ref}});
    assert.equal(m?.type,MEMORY);
    assert.equal((m?.meta as Record<string,unknown>)?.gamePlayerMemorySubjectRef,ref===subject?subject:undefined);
  }
});
test('refresh unchanged notes after a handoff and after two minutes from the visible copy',()=>{
  for(const nativeType of ['minecraft.memory','mymc.memory']){
    const view=new PlayerHistoryView();
    const rows=[1,7,35,120,121].map(n=>row(n,{nativeType}));
    const original=structuredClone(rows);
    assert.deepEqual(project(view,rows),[7,35,120]);
    assert.deepEqual(rows,original);
    assert.deepEqual(project(view,[row(122,{nativeType})]),[122]);
    view.reset();
    assert.deepEqual(project(view,[row(123,{nativeType})]),[]);
  }
});
test('keep new evidence, real chat and unknown, scoped, private or reordered records',()=>{
  for(const middle of [
    row(2,{world:'sandbox:elsewhere'}),row(2,{contextScope:'realm-2'}),row(2,{bodyRun:'other'}),
    row(2,{gamePlayerMemory:{...mem,entries:[{...mem.entries[0],revision:2}]}}),
    row(2,{gamePlayerMemorySubjectRef:'b'.repeat(32)}),row(2,{gamePlayerMemorySubjectRef:undefined}),
    row(2,{gamePlayerMemory:{...mem,localOnly:false}}),row(2,{bodyCursor:1}),row(2,{channel:'private'}),
    {...row(2),origin:'internal'}, {...row(2),senderKey:'player:other'},row(2,{},10),
    {...row(2),text:'[Minecraft · Example] '+message+'!'},
  ]) assert.deepEqual(project(new PlayerHistoryView(),[row(1),middle,row(3)]),[],JSON.stringify(middle));
  const view=new PlayerHistoryView();
  const record={...row(2),type:'mc-task-agent.chat',senderKey:'player:Alex'};
  const other=new Map([[10,'unrelated projection']]);
  assert.deepEqual([...view.project([row(1),record,row(3)],run,other)],[[10,'unrelated projection'],[3,null]]);
  assert.deepEqual([...other],[[10,'unrelated projection']]);
  assert.deepEqual([...view.project([{...record,meta:{...record.meta,world:'sandbox:island'}},row(4)],run,new Map())],[]);
});
