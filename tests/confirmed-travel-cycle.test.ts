import {it,expect,vi} from 'vitest';
import * as sdk from 'agent-mc-world/extension';
import {TravelLandings} from '../integrations/qiandengji/engine/travel-points.ts';
import {QiandengjiEngine} from '../integrations/qiandengji/engine/world.ts';
import {MYMC_DEFAULTS} from '../integrations/qiandengji/config.ts';
const worldKey='minecraft:overworld',view={worldKey,ownerUuid:'owner',revision:3,connection:1,at:[10,62,3]};
const receipt=(id:string,x:number)=>'MC_TRAVEL id='+id+' mana=6 dimension='+worldKey+' x='+x+' y=62 z=3';
it('ignores pending travel, player quotes and unverified coordinates',()=>{
  const s=new TravelLandings();
  for(const id of ['a','b','a']){
    s.observe('MC_TRAVEL target='+id+' status=pending reason=loading',0,view);
    s.observe('<other> '+receipt(id,10),0,view);
  }
  expect(s.cycleIssue('/mycli goto b',view,40)).toBeNull();
});
it.skipIf(!('ConfirmedTravelCycle' in sdk))('checks both action entry and final command dispatch without blocking escape or other routes',()=>{
  vi.useFakeTimers();
  try {
    const w=new QiandengjiEngine({cfg:structuredClone(MYMC_DEFAULTS) as never}) as any;
    w.housingViewer=()=>view;
    w.bridge={bot:{health:50,entity:{}}};
    const s=w.landings as TravelLandings;
    s.observe(receipt('village',10),Date.now()-21000,view);
    s.observe(receipt('arena',130),Date.now()-6000,view);
    expect(s.cycleIssue('/mycli goto village',view)).toBeNull();
    s.observe(receipt('village',10),Date.now(),view);
    const cmd='/mycli goto arena';
    expect(w.extensionCommandAdmission(cmd)).toContain('反复往返');
    expect(w.extensionAdmission([{skill:'server_travel',command:cmd}])).toBeTruthy();
    expect(s.cycleIssue('/mycli goto personal:camp',view)).toBeNull();
    expect(s.cycleIssue(cmd,{...view,at:[100,62,3]})).toBeNull();
    expect(s.cycleIssue(cmd,{...view,connection:2})).toBeNull();
    expect(s.cycleIssue(cmd,{...view,revision:4})).toBeNull();
    for (const flag of ['isInLava','isInWater']){
      w.bridge.bot.entity={[flag]:true};
      expect(w.travelCycleIssue(cmd)).toBeNull();
    }
    w.bridge.bot.entity={};
    Object.assign(w.bridge.bot,{health:25,maxHealth:100});
    expect(w.travelCycleIssue(cmd)).toBeNull();
    w.bridge.bot.health=5;
    expect(w.travelCycleIssue(cmd)).toBeNull();
    expect(s.cycleIssue(cmd,view,Date.now()+45000)).toBeNull();
    s.reset();
    expect(s.cycleIssue(cmd,view)).toBeNull();
  }finally{vi.useRealTimers();}
});

it('offers one local escape only for a recently executed, confirmed public teleport',()=>{
  const s=new TravelLandings();
  const wet={...view,at:[11,60,3]};
  s.submitted('/mycli goto pier',view,500);
  s.observe(receipt('pier',10),1500,view);
  for(const different of [view,{...wet,at:[33,59,3]},{...wet,ownerUuid:'other'},{...wet,revision:9},
    {...wet,worldKey:'minecraft:world_new'},{...wet,connection:11}]){
    expect(s.waterReturnHint(different,2500)).toBeUndefined();
  }
  expect(s.waterReturnHint(wet,3000)).toContain('/mycli goto pier');
  expect(s.waterReturnHint(wet,3100)).toBeUndefined();
  s.submitted('/mycli goto pier',view,5000);
  s.observe(receipt('pier',10),6000,view);
  s.reset();
  expect(s.waterReturnHint(wet,6100)).toBeUndefined();
});
it('does not turn a different trip, stale arrival, generic id or player chat into a command',()=>{
  for(const test of ['quote','team','failed','expired','late','mismatch','missing','reconnect','new-order']){
    const s=new TravelLandings();
    const wet={...view,at:[11,60,3]};
    if(test!=='missing')s.submitted(test==='team'?'/mycli locate tp traveller':'/mycli goto pier',view,5);
    if(test==='failed')s.observe('MC_TRAVEL id=pier status=failed',10,view);
    const id=test==='team'?'team':test==='mismatch'?'pier2':'pier';
    s.observe((test==='quote'?'<somebody> ':'')+receipt(id,10),test==='late'?21_000:45,
      test==='reconnect'?{...view,connection:3}:view);
    if(test==='new-order')s.submitted('/mycli goto other',view,46);
    expect(s.waterReturnHint(wet,test==='expired'?300_500:21_500),test).toBeUndefined();
  }
});
