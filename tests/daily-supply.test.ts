import { EventEmitter } from 'node:events';
import { expect, it, vi } from 'vitest';
import { installWorldIdentity } from 'agent-mc-world/extension';
import { RpgProgress, attemptScope } from '../integrations/qiandengji/engine/rpg-progress.ts';
import { QiandengjiEngine } from '../integrations/qiandengji/engine/world.ts';
import { deliveredSupplyGoal } from '../integrations/qiandengji/engine/daily-supply.ts';

const owner='11111111-1111-4111-8111-111111111111', other='22222222-2222-4222-8222-222222222222';
const id='db_20260621_supply_bread',run='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const session='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', world='minecraft:overworld';
const scope=attemptScope(world,'contract',id,run);
const terminal=(patch={})=>'MC_GUILD_RECEIPT '+JSON.stringify({
  type:'MC_GUILD_RECEIPT',schemaVersion:1,scope:'self',kind:'guild_contract',sessionId:session,
  sequence:7,observedAt:5000,playerUuid:owner,contractId:id,runId:run,taskKey:'contract:'+id+':'+run,
  committed:true,goalCompleted:true,state:'completed',readOnly:false,...patch});
const detail=(patch={})=>'MC_GUILD_DELIVERY '+JSON.stringify({schemaVersion:1,category:'supplies',
  item:'minecraft:bread',amount:6,status:'success',boxes:[],...patch});
const proof={world,owner,id,run,at:5000,amount:6};
const prepare=(action:string,item:string,n:number)=>({do:action,state:'pending',judgment:null,
  verify:[{source:'inventory',item,count:{op:'>=',n}}],blocker:{reason:'缺料',blockedAt:4200}});
const give={do:'交付面包',state:'pending',verify:null,judgment:'公会回执确认交付'};
const original={slot:3,at:3000,revision:4,revisionStartedAt:3600,status:'blocked',evidenceScope:scope,
  text:'公会面包委托 '+id+'：已接，需备6个面包并交付。',plan:{steps:[prepare('查找成熟小麦','wheat',18),
    prepare('合成面包','bread',6),give]}};
const setup=()=>{
  const r=new RpgProgress();r.bind(world);
  const done=vi.fn();
  const recv=(s:string,now=5200,who=owner)=>r.observe(s,'test',who,now,done);
  return {r,done,recv};
};

it('requires both native frames, consumes once, and never reports the intermediate stock as verified',()=>{
  const {recv,done}=setup();
  recv(detail());recv(terminal());recv('委托交付成功！');expect(done).not.toHaveBeenCalled();
  recv(detail(),5210);recv(detail(),5220);recv(terminal());recv(detail());
  expect(done).toHaveBeenCalledOnce();expect(done).toHaveBeenCalledWith(proof);
  expect(deliveredSupplyGoal([original],proof)).toBe(original);
  expect(original.plan.steps.every(s=>s.state==='pending')).toBe(true);
});
it('rejects other owners, stages, runs, worlds, ambiguous or stale proof',()=>{
  for(const d of [{playerUuid:other},{scope:'party'},{sequence:0},{readOnly:true},{observedAt:99999},
    {storageUncertain:true},{storageUncertain:'false'},{state:'active'},{goalCompleted:false},{taskKey:'bad'},
    {committed:false},{worldKey:'minecraft:another'},{historical:true}]){
    const {recv,done}=setup(); recv(terminal(d));recv(detail());expect(done).not.toHaveBeenCalled();
  }
  for(const x of [detail({item:'minecraft:apple'}),detail({amount:0}),detail({status:'error'}),
    detail({subjectUuid:other}),'MC_GUILD_DELIVERY {','MC_JOURNAL_RECEIPT {}','MC_TRIAL_RESULT {}']){
    const {recv,done}=setup();recv(terminal());recv(x);recv(detail());expect(done).not.toHaveBeenCalled();
  }
  for(const mode of ['reset','switch','different','late','before']){
    const {r,recv,done}=setup();recv(terminal());
    if(mode==='reset'){r.reset();r.bind(world);}
    if(mode==='switch')r.bind('minecraft:another');
    recv(detail(),mode==='late'?7300:mode==='before'?5100:5220,mode==='different'?other:owner);
    expect(done).not.toHaveBeenCalled();
  }
});
it('only retires a unique, already bound supply plan, never another obligation',()=>{
  for(const patch of [{status:'paused'},{target:'unrelated'},{at:6000},{revisionStartedAt:5100},
    {evidenceScope:undefined},{evidenceScope:attemptScope(world,'contract',id,session)},
    {evidenceScope:attemptScope('minecraft:another','contract',id,run)},
    {projectId:'q'},{progress:{current:1,total:2}},{text:original.text+'再帮同伴交一次。'},
    {text:original.text.replace('6','9')},{text:original.text.replace('备6','备8')},
    {plan:{steps:[{...give,judgment:'从奖励箱取出绿宝石并交付'}]}},
    {plan:{steps:[prepare('收集小麦','wheat',24),give]}},
    {plan:{steps:[prepare('完成房屋','bread',6),give]}},
    {plan:{steps:[prepare('制作面包','bread',6)]}}]){
    expect(deliveredSupplyGoal([{...original,...patch}],proof)).toBeUndefined();
  }
  expect(deliveredSupplyGoal([original,{...original,slot:4}],proof)).toBeUndefined();
});
it('keeps the checkpoint and other slots intact on write failure or a late world switch',()=>{
  const client=Object.assign(new EventEmitter(),{uuid:owner,state:'play'});
  const bot=Object.assign(new EventEmitter(),{_client:client,game:{dimension:'overworld'}});
  const stop=installWorldIdentity(bot as never);
  client.emit('login',{worldState:{name:world}});
  const unrelated={...original,slot:5,evidenceScope:'other'};
  const table={list:[original,unrelated]};
  const save=vi.fn().mockImplementationOnce(()=>{throw Error('offline');});
  const emit=vi.fn(),markGoalWrite=vi.fn();
  const w=Object.assign(Object.create(QiandengjiEngine.prototype),{
    bridge:{bot,connected:true},goalTable:()=>table,goalCheckpoints:{save},goalCheckpointScope:()=>({realm:'scope'}),
    diag:{write:vi.fn()},markGoalWrite,emit});
  w.settleDeliveredSupply({...proof,world:'minecraft:wrong'});
  w.settleDeliveredSupply({...proof,owner:other});
  expect(save).not.toHaveBeenCalled();
  w.settleDeliveredSupply(proof);
  expect(table.list).toEqual([original,unrelated]);expect(emit).not.toHaveBeenCalled();
  w.settleDeliveredSupply(proof);
  expect(save).toHaveBeenLastCalledWith({realm:'scope'},[unrelated]);
  expect(table.list).toEqual([unrelated]);expect(markGoalWrite).toHaveBeenCalledOnce();
  expect(emit.mock.calls[0][3].meta.guildSettlement.steps).toEqual(['pending','pending','pending']);
  stop();
});

import * as client from 'agent-mc-world/client';

it('pairs the final picnic receipt only once and retires spent ingredients without crediting other goals',()=>{
  const id='tm_fishing_picnic',key=attemptScope(world,'contract',id,run);
  const commit={contractId:id,taskKey:'contract:'+id+':'+run};
  const first=prepare('在主背包备好2个普通面包','bread',2);
  const last={...give,do:'用 /mycli guild claim 交付面包',judgment:'核对公会入口扣物并确认委托完成'};
  const picnic={...original,text:'完成河边野餐委托的阶段2：分享野餐，交付2个普通面包。',target:'contract:'+id,
    evidenceScope:key,plan:{steps:[first,last]}};
  const {recv,done}=setup();
  recv(terminal(commit));recv(detail({amount:2}),5200);recv(detail({amount:2}),5201);
  expect(done).toHaveBeenCalledOnce();
  const proof=done.mock.calls[0][0];
  if(!('consumedPreparation' in client)) {
    expect(deliveredSupplyGoal([original,picnic],proof)).toBeUndefined();
    return;
  }
  expect(deliveredSupplyGoal([original,picnic],proof)).toBe(picnic);
  expect(first.state).toBe('pending');
  expect(deliveredSupplyGoal([picnic,picnic],proof)).toBeUndefined();
  for(const patch of [{text:picnic.text+'另给朋友做一份'},{plan:{steps:[first,{...last,judgment:'核实实际领奖'}]}},
      {target:picnic.target+':'+other},{revisionStartedAt:5001},{status:'paused'},
      {plan:{steps:[prepare('备好2个普通面包','wheat',2),last]}},{progress:{done:1}},
      {plan:{steps:[first,prepare('备好2个普通面包','bread',2),last]}}]){
    expect(deliveredSupplyGoal([{...picnic,...patch}],proof)).toBeUndefined();
  }
  expect(deliveredSupplyGoal([picnic],{...proof,amount:1})).toBeUndefined();
  expect(deliveredSupplyGoal([picnic],{...proof,amount:3})).toBeUndefined();
  for(const delta of [{storageUncertain:'false'},{historical:true},{state:'active'},{playerUuid:other},{sequence:0},
      {contractId:'tm_other',taskKey:'contract:tm_other:'+run}]){
    const {recv,done}=setup();recv(terminal({...commit,...delta}));recv(detail({amount:2}),5200);
    expect(done).not.toHaveBeenCalled();
  }
});
