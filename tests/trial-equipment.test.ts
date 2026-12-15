import {it,expect,vi,afterEach} from 'vitest';
import {TrialEquipment} from '../integrations/qiandengji/engine/trial-equipment.ts';
import {PendingPurchases} from '../integrations/qiandengji/engine/pending-purchases.ts';
import {QiandengjiEngine} from '../integrations/qiandengji/engine/world.ts';
import {TrialSearchState} from '../integrations/qiandengji/engine/trial-search.ts';

const view={ownerUuid:'00000000-0000-4000-8000-000000000001',connection:1,revision:1,worldKey:'minecraft:overworld'};
const status=(changes={})=>'MC_TRIAL_STATE '+JSON.stringify({recipient:'Tester',schemaVersion:1,activityType:'trial_tower',
  worldKey:view.worldKey,participant:false,active:false,missingEquipment:['靴子','护腿'],...changes});
const boots='chest 槽300 · 铁靴子 ×1；耐久 195/195；单价 5金币。报价：/mycli trade recycle quote chest 300 1';
const legs='chest 槽403 · 铁护腿 ×1；耐久 225/225；单价 5金币。报价：/mycli trade recycle quote chest 403 1';
const quote='/mycli trade recycle quote chest 300 1',sell='/mycli trade recycle sell '+view.ownerUuid;
const reply='【回收报价】铁靴子 ×1，可得 5 金币；尚未卖出，5分钟有效；不同槽位报价互不覆盖。确认：'+sell+'；取消无需操作。';
const buy='/mycli trade shop buy iron_boots';
function rig(){
  const tracker=new TrialEquipment(),slots=Array(46).fill(null),goals=[{text:'与一名在线玩家组队通关试炼第 1 层',status:'active'}];
  const w=Object.assign(Object.create(QiandengjiEngine.prototype),{
    bridge:{bot:{username:'Tester',player:{uuid:view.ownerUuid},inventory:{slots}}},housingViewer:()=>view,trialEquipment:tracker,
    trialSearch:new TrialSearchState(),pendingPurchases:new PendingPurchases(),progressHere:()=>undefined,combatSpells:{noteTargetFeedback:vi.fn()},
    goalTable:()=>({list:goals}),checkStore:()=>null,cooperationGate:()=>null
  });
  return {slots,goals,tracker,receive:(text:string)=>w.extensionServerFeedback(text),
    admit:(cmd:string)=>w.extensionCommandAdmission(cmd),send:(cmd:string)=>w.extensionCommandSubmitted(cmd),cue:()=>w.trialGearCue()};
}
afterEach(()=>vi.useRealTimers());
it('rechecks direct chest quotes even without a list or a recent trial preview',()=>{
  const a=rig();
  a.send(quote);a.receive(reply);
  expect(a.admit(sell)).toContain('耐久待核');
  expect(a.admit(sell)).toContain('第6页槽300');
  expect(a.admit(sell)).not.toContain('满耐久');
  expect(a.admit(buy)).toContain('trial.status');
  expect(a.cue()).toBeUndefined();
  a.receive(status({missingEquipment:[]}));
  expect(a.admit(sell)).toBeNull();
  a.receive(status());a.send('/mycli arena stash take 300 1');
  expect(a.admit(sell)).toBeNull();
});
it('never correlates a bag quote, late receipt or a different quote id',()=>{
  vi.useFakeTimers();
  const a=rig();a.receive(status());
  a.send(quote.replace('chest','bag'));a.receive(reply);
  expect(a.admit(sell)).toBeNull();
  a.send(quote);vi.advanceTimersByTime(6000);a.receive(reply);
  expect(a.admit(sell)).toBeNull();
  a.send(quote);a.receive(reply);
  expect(a.admit(sell.replace(/1$/,'2'))).toBeNull();
});
it('links the actual chest text to the required slots, not to physical chests, and protects only the correlated sale',()=>{
  vi.useFakeTimers();
  const a=rig();
  a.receive(status());a.receive(boots);a.receive(legs);
  a.receive('【回收成功】盾牌 ×1；金币 +4，余额 11.0。购买补给：/mycli trade shop list');
  expect(a.cue()).toContain('第6页槽300');
  expect(a.cue()).toContain('第8页槽403');
  expect(a.admit(quote)).toBeNull();
  expect(a.admit(sell)).toBeNull();
  vi.advanceTimersByTime(90000);
  a.send(quote);a.receive(reply);vi.advanceTimersByTime(36000);
  expect(a.admit(sell)).toContain('stash take 300 1');
  expect(a.admit(sell.replace(/1$/,'2'))).toBeNull();
  expect(a.admit(buy)).toContain('MC_STASH_TAKE moved=1');
  expect(a.admit(buy+' 1')).toBeNull();
  expect(a.admit('/mycli trade shop buy arrows')).toBeNull();
  a.goals[0].status='paused';expect(a.admit(sell)).toBeNull();
  a.goals[0].status='active';vi.advanceTimersByTime(180000);
  expect(a.cue()).toBeUndefined();expect(a.admit(sell)).toBeNull();
});
it('drops obsolete evidence on withdrawal, corrected listings, worn or carried gear and revised server status',()=>{
  const a=rig();a.receive(boots);a.receive(status());
  a.slots[8]={name:'diamond_boots'};expect(a.cue()).toBeUndefined();
  a.slots[8]=null;a.slots[40]={name:'iron_boots'};expect(a.cue()).toBeUndefined();
  a.slots[40]=null;expect(a.cue()).toContain('iron_boots');
  a.receive(boots.replace('195/','115/'));expect(a.cue()).toBeUndefined();
  a.receive(boots);a.receive('MC_STASH_TAKE slot=300 id=minecraft:iron_boots moved=1');expect(a.admit(buy)).toBeNull();
  a.receive(boots);a.receive(status({missingEquipment:[]}));expect(a.cue()).toBeUndefined();
});
it('does not infer presence from malformed, foreign, uncorrelated or previous-connection evidence',()=>{
  const a=rig();a.receive(status({recipient:'Other'}));a.receive(boots);expect(a.cue()).toBeUndefined();
  a.receive(status());a.receive(reply);expect(a.admit(sell)).toBeNull();
  a.tracker.feedback(status(),{...view,connection:2},'Tester');expect(a.cue()).toBeUndefined();
  a.receive(status());a.receive(boots.replace('chest 300','chest 301'));expect(a.cue()).toBeUndefined();
  a.receive(boots);a.goals[0].text='回收闲置物品';expect(a.admit(buy)).toBeNull();
});
it('retains only validated complete recycle pages and revokes a slot contradicted by a later stash read',()=>{
  vi.useFakeTimers();const a=rig();a.receive(status());
  const row={source:'chest',slot:300,unitPrice:5,item:{id:'minecraft:iron_boots',quantity:1,maxDurability:195,remainingDurability:195}};
  const receipt={username:'Tester',phase:'replied',outcomeUnknown:false,query:'trade.recycle.list',sentAtMs:Date.now(),
    arguments:['1'],reply:{ok:true,data:{complete:true,page:1,items:[row]}}};
  a.tracker.terminal({...receipt,phase:'timeout'},view,'Tester');expect(a.cue()).toBeUndefined();
  a.tracker.terminal(receipt,view,'Tester');expect(a.cue()).toContain('第6页槽300');
  a.tracker.terminal({...receipt,query:'storage.stash',arguments:['6'],
    reply:{ok:true,data:{source:'personal_stash',page:6,complete:true,occupiedOnPage:0,items:[]}}},view,'Tester');
  expect(a.cue()).toBeUndefined();
});
