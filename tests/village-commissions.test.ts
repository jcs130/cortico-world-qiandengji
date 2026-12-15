import {expect,it} from 'vitest';
import {VillageCommissions} from '../integrations/qiandengji/engine/village-commissions.ts';

const view={ownerUuid:'aaaaaaaa-0000-4444-abcd-aaaaaaaaaaaa',worldKey:'minecraft:custom',revision:3,connection:7};
const order={id:'vq_abcd000012345678',deadlineAt:5_000_000,location:{world:view.worldKey},
  type:'gather',quantity:3,progress:0,status:'accepted'};
const abandon='/vq abandon abcd00',deliver='/mycli guild village deliver '+order.id;
const line=(observedAt:number,extra={})=>'MC_VILLAGE_GUILD '+JSON.stringify({schemaVersion:1,
  source:'villager_quests',action:'accept',status:'accepted',observedAt,card:order,...extra});
const status=(active:unknown[]=[order])=>({action:'status',status:'observed',active,card:undefined});
const detail=(state='open')=>({action:'info',status:'observed',card:{...order,status:state}});

it('keeps an accepted order after rapid abandon attempts and requires a fresh personal check',()=>{
  const v=new VillageCommissions();
  v.observe(line(1000),view,1000);
  expect(v.hint(view,2000)).toContain('本人在办 0/3');
  expect(v.admission(deliver,view,2000)).toBeNull();
  expect(v.admission(abandon,view,22_000)).toContain('90 秒');
  expect(v.admission('/委托 abandon '+order.id,view,27_000)).toContain('勿反复');
  v.observe(line(28_000,status()),view,28_000);
  expect(v.admission(abandon,view,113_000)).toContain('核实');
  v.observe(line(113_100,detail('accepted')),view,113_100);
  expect(v.admission(abandon,view,113_200)).toContain('核实');
  v.observe(line(114_000,status()),view,114_000);
  expect(v.admission(abandon,view,115_000)).toBeNull();
  v.submitted(abandon,view,115_000);
  expect(v.hint(view,115_000)).toContain('待核对');
  expect(v.admission(abandon,view,116_000)).toContain('勿重复');
  expect(v.admission(deliver,view,116_000)).toContain('先核对');
});
it('distinguishes open offers, unverified acceptances, personal status and completed deliveries',()=>{
  const v=new VillageCommissions();
  v.observe(line(1000,detail('accepted')),view,1000);
  expect(v.hint(view,1000)).toContain('待核对');
  v.observe(line(2000,status()),view,2000);
  expect(v.hint(view,2000)).toContain(deliver);
  v.observe(line(3000,{action:'deliver',status:'issuer_out_of_reach'}),view,3000);
  expect(v.hint(view,3000)).toContain('不必同格');
  v.observe(line(4000,detail()),view,4000);
  expect(v.hint(view,4000)).toContain('公开待接');
  expect(v.admission(deliver,view,4000)).toContain('未交付');
  v.observe(line(5000,{status:'already_accepted'}),view,5000);
  expect(v.admission(deliver,view,5000)).toBeNull();
  v.observe(line(6000,{action:'deliver',status:'completed',card:{...order,progress:3,status:'completed'}}),view,6000);
  expect(v.hint(view,6000)).toContain('奖励另核实');
  expect(v.admission(abandon,view,6010)).toBeTruthy();
});
it('personal status removes stale assignments without claiming delivery or inferring a reward',()=>{
  const v=new VillageCommissions();
  v.observe(line(1000),view,1000);
  v.observe(line(2000,status([])),view,2000);
  v.observe(line(1500),view,2500);
  expect(v.hint(view,2500)).toContain('已不在');
  expect(v.admission(deliver,view,2600)).toBeTruthy();
  expect(v.hint(view,200_000)).toBeUndefined();
  expect(v.admission(deliver,view,1_000_000)).toBeNull();
});
it('ignores stale, forged, partial, expired and cross-world cards, and isolates sessions',()=>{
  const v=new VillageCommissions();
  for(const text of ['[chat] '+line(1000),line(1000,{subjectUuid:'wrong'}),line(1000,{source:'other'}),
    line(1000,{card:{...order,id:'invalid'}}),line(1000,{card:{...order,deadlineAt:999}}),
    line(1000,{card:{...order,location:{world:'minecraft:overworld'}}}),line(1000,{action:'list'}),
    line(1000,status([{},order])),line(8000),line(-100_000)]) v.observe(text,view,1000);
  expect(v.hint(view,2000)).toBeUndefined();
  v.observe(line(3000),view,3000);
  for(const changes of [{ownerUuid:'other'},{worldKey:'other'},{connection:8},{revision:4}]){
    const other={...view,...changes};
    expect(v.admission(abandon,other,7000)).toBeNull();
    expect(v.hint(other,7000)).toBeUndefined();
  }
  v.reset();
  expect(v.admission(abandon,view,8000)).toBeNull();
});
it('only guards the right village order and does not intercept normal guild, unknown or read commands',()=>{
  const v=new VillageCommissions();
  v.observe(line(1000),view,1000);
  for(const cmd of ['/mycli guild abandon tm_x','/vq status','/vq abandon ffffff','/mycli guild village accept '+order.id])
    expect(v.admission(cmd,view,3000)).toBeNull();
  expect(v.admission('/vq abandon',view,5000)).toContain('明确指定');
  expect(v.admission('/villagerquests:vq abandon abcd',view,5000)).toContain('未撤单');
  v.observe(line(102_000,status([{...order,progress:2}])),view,102_000);
  expect(v.admission(abandon,view,103_000)).toContain('90 秒');
  expect(v.hint(view,103_000)).toContain('2/3');
});
