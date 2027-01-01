import {expect,it} from 'vitest';
import {wrongVillageSettlement,VillageCommissions,villagePlanKey,villageReferenceIssue} from '../integrations/qiandengji/engine/village-commissions.ts';

const view={ownerUuid:'aaaaaaaa-0000-4444-abcd-aaaaaaaaaaaa',worldKey:'minecraft:custom',revision:3,connection:7};
const order={id:'vq_abcd000012345678',deadlineAt:5_000_000,location:{world:view.worldKey},
  type:'gather',quantity:3,progress:0,status:'accepted'};
const abandon='/vq abandon abcd00',deliver='/mycli guild village deliver '+order.id;
const line=(observedAt:number,extra={})=>'MC_VILLAGE_GUILD '+JSON.stringify({schemaVersion:1,
  source:'villager_quests',action:'accept',status:'accepted',observedAt,card:order,...extra});
const status=(active:unknown[]=[order])=>({action:'status',status:'observed',active,card:undefined});
const detail=(state='open')=>({action:'info',status:'observed',card:{...order,status:state}});

const different='vq_ffff000012345678';
const draft={text:'当前委托 '+order.id+' 需交付。',target:order.id};
const board={action:'list',status:'observed',card:undefined,cards:[{...order,status:'open'}]};
it('distinguishes an invitation from an assignment, an absence check, and an actual hand-in',()=>{
  const v=new VillageCommissions();
  v.observe(line(1000,board),view,1000);
  expect(v.defer(draft,view,1100)).toContain('公开待接');
  expect(v.defer({...draft,status:'paused'},view,1100)).toBeUndefined();
  expect(v.defer({...draft,text:'查看是否可交付'},view,1100)).toBeUndefined();
  expect(v.defer({...draft,text:'准备接受新订单',target:different},view,1100)).toBeUndefined();
  expect(v.defer(draft,{...view,ownerUuid:'someone'},1100)).toBeUndefined();
  expect(v.defer(draft,view,200_000)).toBeUndefined();
  v.submitted('/mycli guild village accept '+order.id,view,2000);
  expect(v.defer(draft,view,2000)).toBeUndefined();
  expect(v.hint(view,2000)).toBeUndefined();
  v.observe(line(3000,status([])),view,3000);
  expect(v.defer(draft,view,3100)).toContain('未列入本人在办');
  v.observe(line(4000,status()),view,4000);
  v.observe(line(5000,board),view,5000);
  expect(v.defer(draft,view,5000)).toBeUndefined();
  expect(v.hint(view,5000)).toContain('本人在办');
});

it('does not infer a missing order from an incomplete, public, or cross-world list',()=>{
  const v=new VillageCommissions();
  for(const partial of [{...status([]),total:2},{...status([]),pages:2},{...status([]),hasMore:true},
    {...status([]),truncated:true},{...status([]),subjectUuid:'wrong'}, {...board,cards:[{...order,status:'open',id:different}]},
    {...board,cards:[{...order,status:'open',location:{world:'minecraft:elsewhere'}}]}]){
    v.observe(line(1200,partial),view,1200);
    expect(v.defer(draft,view,1200)).toBeUndefined();
  }
  v.observe(line(1300,status([])),view,1300);
  expect(v.defer(draft,view,1300)).toContain('未列入本人在办');
  expect(v.defer(draft,{...view,revision:12},1300)).toBeUndefined();
  v.reset();
  expect(v.defer(draft,view,1400)).toBeUndefined();
});
it('requests one read-only personal check for an unverified saved order and cancels stale tickets',()=>{
  const v=new VillageCommissions();
  expect(v.initialRead([{...draft,status:'paused'}],view,1000)).toBeUndefined();
  expect(v.initialRead([{text:'找植物'}],view,1000)).toBeUndefined();
  const t=v.initialRead([draft],view,1000)!;
  expect(t.command).toBe('/mycli guild village status');
  expect(t.valid([draft],view,1200)).toBe(true);
  expect(t.valid([draft],view,8100)).toBe(false);
  expect(t.valid([],view,1200)).toBe(false);
  for(const change of [{ownerUuid:'someone'},{connection:8},{worldKey:'minecraft:overworld'},{revision:20}]){
    expect(t.valid([draft],{...view,...change},1200)).toBe(false);
  }
  expect(v.initialRead([draft],view,2000)).toBeUndefined();
  v.observe(line(3000,status()),view,3000);
  expect(t.valid([draft],view,3000)).toBe(false);
  expect(v.initialRead([draft],view,3000)).toBeUndefined();
});
it('uses exact IDs and diagnoses a disagreement without picking a public order by name',()=>{
  expect(villagePlanKey(draft)).toBe('village:'+order.id);
  expect(villagePlanKey({text:'本人委托 '+order.id})).toBe(villagePlanKey(draft));
  expect(villageReferenceIssue({...draft,target:different})).toContain('编号冲突');
  expect(villagePlanKey({...draft,target:different})).toBeUndefined();
  expect(villageReferenceIssue({...draft,target:different,evidenceScope:'contract:another'})).toBeNull();
  expect(villagePlanKey({text:'记录x'+order.id+'x'})).toBeUndefined();
  expect(villagePlanKey({text:'同名村庄'})).toBeUndefined();
});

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

it('separates a merchant settlement from the completion of an individual request',()=>{
  const g={text:'带材料',target:order.id};
  expect(wrongVillageSettlement(g,'村庄收购单已完成，任务 contract:fixture 已结束，目标#2的验收条件已达成')).toContain('当前是村民委托');
  expect(wrongVillageSettlement(g,'村庄收购单已完成。')).toContain('本人编号');
  for(const reason of ['需要给收购单留点材料。','村庄收购单已完成，我想换个任务。','我决定先换地方。',order.id+'已完成']){
    expect(wrongVillageSettlement(g,reason)).toBeUndefined();
  }
  expect(wrongVillageSettlement({text:'卖给商人'},'村庄收购单已完成')).toBeUndefined();
});

const oldDelivery={text:'完成河畔村民的村庄委托：送3根木棍到 (12,64,-7)'};
const handIn={...oldDelivery,target:order.id};
const accept='/mycli guild village accept '+order.id;
const personal='/mycli guild village status';
it('returns the real guild syntax without silently committing a different operation',()=>{
  const v=new VillageCommissions();
  for (const verb of ['info','accept','deliver']) {
    const denial=v.admission('/mycli village quest '+verb+' '+order.id,view,3000);
    expect(denial).toContain('未发送');
    expect(denial).toContain('/mycli guild village '+verb+' '+order.id);
  }
  expect(v.admission('/mycli village quest status',view,3000)).toContain(personal);
  expect(v.admission('/mycli guild village info 1',view,3000)).toContain('/mycli guild village list');
  for(const cmd of [personal,accept,'/mycli village threat','/mycli village support','/mycli village villagers',
    '/say /mycli village quest status','/mycli quest status','/mycli guild village list 2'])
    expect(v.admission(cmd,view,3100)).toBeNull();
});
it('never turns a board offer, bare destination, material count or an unacknowledged accept into a delivery trip',()=>{
  const v=new VillageCommissions();
  v.observe(line(1000,board),view,1000);
  expect(v.dispatchIssue(oldDelivery,view,1100)).toContain('target');
  expect(v.dispatchIssue(handIn,view,1100)).toContain(accept);
  expect(v.admission(deliver,view,1100)).toContain('未交付');
  expect(v.dispatchIssue({...handIn,text:'先接取村庄委托，再送材料'},view,1100)).toBeUndefined();
  expect(v.dispatchIssue({text:'给村民盖小屋，自己送木棍给朋友'},view,1100)).toBeUndefined();
  expect(v.dispatchIssue({text:'完成村庄收购单，送木棍'},view,1100)).toBeUndefined();
  expect(v.dispatchIssue({text:'查询是否有村民委托'},view,1100)).toBeUndefined();
  v.submitted(accept,view,1150);
  expect(v.dispatchIssue(handIn,view,1200)).toContain(personal);
  expect(v.admission(deliver,view,1200)).toContain('未交付');
  v.observe(line(1300),view,1300);
  expect(v.dispatchIssue(handIn,view,1500)).toBeUndefined();
  expect(v.admission(deliver,view,1500)).toBeNull();
  expect(v.dispatchIssue({...handIn,target:different},view,1500)).toContain(personal);
  for(const other of [{...view,worldKey:'foreign'},{...view,connection:9},{...view,ownerUuid:'other'}])
    expect(v.dispatchIssue(handIn,other,1500)).toContain(personal);
  expect(v.dispatchIssue(handIn,view,1_000_000)).toContain(personal);
});
it('recovers a legacy destination using one personal read and no inference by issuer or coordinates',()=>{
  const v=new VillageCommissions();
  const t=v.initialRead([oldDelivery],view,1000)!;
  expect(t.command).toBe(personal);
  expect(v.initialRead([oldDelivery],view,1200)).toBeUndefined();
  v.observe(line(1500,status()),view,1500);
  expect(t.valid([oldDelivery],view,1600)).toBe(false);
  expect(v.defer(oldDelivery,view,1600)).toContain('target');
  expect(v.defer({...oldDelivery,status:'paused'},view,1600)).toBeUndefined();
  expect(v.defer(handIn,view,1700)).toBeUndefined();
  expect(villagePlanKey(oldDelivery)).toBeUndefined();
});
it('does not keep retrying an order declined by player_limit or mistake the active job for the other one',()=>{
  const v=new VillageCommissions();
  const active={...order,id:different};
  v.observe(line(1000,status([active])),view,1000);
  v.observe(line(1100,{status:'player_limit',card:{...order,status:'open'}}),view,1100);
  expect(v.admission(accept,view,1300)).toContain('上限');
  expect(v.admission(deliver,view,1400)).toContain('未交付');
  expect(v.hint(view,1400)).toContain(different);
  expect(v.admission('/mycli guild village deliver '+different,view,1400)).toBeNull();
  expect(v.admission(accept,{...view,revision:4},1400)).toBeNull();
  expect(v.admission(accept,view,200_000)).toBeNull();
  v.observe(line(2000,status([])),view,2000);
  expect(v.admission(accept,view,2100)).toBeNull();
});

const bread={...order,target:'minecraft:bread'};
const sendBread={text:'村民委托：送3个面包',target:bread.id,at:1050,status:'active'};
const done={action:'deliver',status:'completed',counted:3,card:{...bread,progress:3,status:'completed'}};
it('binds delivery only before hand-in and matches a fresh counted receipt without claiming a reward',()=>{
  const v=new VillageCommissions();
  v.observe(line(1000,{card:bread}),view,1000);
  const evidenceScope=v.binding(sendBread,view,1100);
  expect(evidenceScope).toMatch(/^village:[a-f0-9]{64}$/);
  const bound={...sendBread,evidenceScope};
  expect(v.deliveryRejection(bound,view,1150,'done')).toBeTruthy();
  expect(v.deliveryRejection(bound,view,1150,'milestone','备好粮食')).toBeUndefined();
  expect(v.deliveryRejection(bound,view,1150,'milestone','交付3个面包')).toBeTruthy();
  v.observe(line(1200,{action:'deliver',status:'issuer_out_of_reach',card:bread,counted:0}),view,1200);
  expect(v.deliveryRejection(bound,view,1210,'done')).toBeTruthy();
  v.observe(line(1300,done),view,1300);
  expect(v.binding(sendBread,view,1400)).toBeUndefined();
  expect(v.binding(bound,view,1400)).toBe(evidenceScope);
  expect(v.deliveryRejection(bound,view,1400,'done')).toBeNull();
  expect(v.deliveryRejection(bound,view,1400,'milestone','交付3个面包')).toBeNull();
  expect(v.deliveryRejection(bound,view,1400,'milestone','交付并已领取奖励')).toBeTruthy();
  expect(v.deliveryRejection({...bound,text:'交付面包并通关副本'},view,1400,'done')).toBeTruthy();
  for(const other of [{...view,ownerUuid:'other'},{...view,connection:8},{...view,worldKey:'elsewhere'}])
    expect(v.deliveryRejection(bound,other,1400,'done')).toBeTruthy();
  for(const next of [sendBread,{...bound,target:different},{...bound,at:1500},{...bound,evidenceScope:'village:stale'}])
    expect(v.deliveryRejection(next,view,1400,'done')).toBeTruthy();
  expect(v.deliveryRejection(bound,view,1_500_000,'done')).toBeTruthy();
  expect(v.deliveryRejection({text:'造小屋'},view,1400,'done')).toBeUndefined();
});
it('requires compatible prior personal assignment, full count and original order identity',()=>{
  for(const partial of [{counted:0},{counted:4},{counted:null},{counted:1.5},{status:'observed'},
    {card:{...done.card,target:'minecraft:stick'}},{card:{...done.card,progress:1}},
    {card:{...done.card,quantity:4}},{card:{...done.card,deadlineAt:9_000_000}}]){
    const v=new VillageCommissions();
    v.observe(line(1000,status([bread])),view,1000);
    const g={...sendBread,evidenceScope:v.binding(sendBread,view,1100)};
    v.observe(line(1300,{...done,...partial}),view,1300);
    expect(v.deliveryRejection(g,view,1400,'done')).toBeTruthy();
  }
  const v=new VillageCommissions();
  v.observe(line(1000,{card:bread}),view,1000);
  const g={...sendBread,evidenceScope:v.binding(sendBread,view,1100)};
  v.reset();
  v.observe(line(1300,done),view,1300);
  expect(v.deliveryRejection(g,view,1400,'done')).toBeTruthy();
});
it('does not hold ordinary scouting, gathering or another type of contract',()=>{
  const v=new VillageCommissions();
  for(const text of ['查询村民委托是否已完成','查看村庄委托在办列表','为村民委托采集小麦','公会委托，送货给村民','村民委托的历史记录']){
    expect(v.dispatchIssue({text},view,1000)).toBeUndefined();
  }
  expect(v.defer(sendBread,view,1200)).toContain(personal);
  v.submitted(accept,view,1300);
  expect(v.admission(accept,view,1400)).toContain('等回执');
  expect(v.admission(accept,view,15_000)).toBeNull();
});

const located=(patch:Record<string,unknown>={})=>({...order,location:{world:view.worldKey,x:-8,y:64,z:0,
  deliverRadius:6,withinDeliverRadius:false,...patch}});
const far={...view,gotoWithin:true,at:[2,64,0] as const},wall={...view,gotoWithin:true,at:[-4,64,-1] as const};
it('uses a fresh personal issuer approach without assuming delivery or tunnelling through a wall',()=>{
  const v=new VillageCommissions();
  v.observe(line(1000,status([located()])),far,1000);
  expect(v.hint(far,1001)).toContain('{"skill":"goto","at":[-8,64,0],"within":5,"walkOnly":true}');
  expect(v.hint({...far,gotoWithin:false},1002)).toContain('交货半径 6 格');
  expect(v.hint({...far,gotoWithin:undefined},1003)).not.toContain('"goto"');
  expect(v.hint(wall,1200)).toContain('距离未确认');
  expect(v.hint(wall,1200)).not.toContain('"goto"');
  v.observe(line(2000,status([located({withinDeliverRadius:true})])),wall,2000);
  expect(v.hint(wall,2100)).toContain('直接尝试交付');
  expect(v.hint(wall,2100)).toContain('本人在办 0/3');
  expect(v.hint(far,2200)).not.toContain('直接尝试');
  expect(v.hint(wall,10_200)).not.toContain('直接尝试');
  expect(v.hint(far,32_001)).not.toContain('within');
  expect(v.hint({...far,revision:6},32_005)).toBeUndefined();
});
it('does not turn public, mismatched or old protocol rows into travel instructions',()=>{
  for(const c of [order,located({deliverRadius:0}),located({x:4.4}),located({y:null}),
        located({withinDeliverRadius:1}),located({deliverRadius:undefined}),located({z:2**27}),
        located({world:'minecraft:other'}),{...located(),type:'kill'},{...located(),progress:order.quantity}]){
    const v=new VillageCommissions();
    v.observe(line(1000,status([c])),far,1000);
    expect(v.hint(far,1100)??'').not.toMatch(/交货半径|within/u);
  }
  const v=new VillageCommissions();
  v.observe(line(1000,{...detail('accepted'),card:located()}),far,1000);
  expect(v.hint(far,1100)??'').not.toContain('within');
  v.observe(line(2000,status([located()])),far,2000);
  v.observe(line(3000,{action:'deliver',status:'issuer_out_of_reach',card:located()}),wall,3000);
  expect(v.hint(wall,3100)).toContain('"within":4');
  v.observe(line(4000,status([])),wall,4000);
  expect(v.hint(far,4500)??'').not.toContain('within');
});

const recheckCard={action:'info',status:'observed',card:done.card};
function restore(){
  const v=new VillageCommissions();
  v.observe(line(1000,{card:bread}),view,1000);
  const saved={...sendBread,slot:3,revision:7,status:'blocked',evidenceScope:v.binding(sendBread,view,1100)!};
  v.reset();
  const read=v.detailRead([saved],view,2000)!;
  return {v,saved,read};
}

it('rechecks only the pre-bound delivery after reconnect, never inferring its time or rewards',()=>{
  const {v,saved,read}=restore();
  expect(read.command).toBe('/mycli guild village info '+order.id);
  expect(v.detailRead([saved],view,2001)).toBeUndefined();
  v.observe(line(2001,recheckCard),view,2002,()=>[saved]);
  expect(v.deliveryRejection(saved,view,2003,'done')).toBeTruthy();
  expect(read.begin([saved],view,2010)).toBe(true);
  expect(read.begin([saved],view,2011)).toBe(false);
  v.observe(line(2012,status([])),view,2012);
  expect(v.deliveryRejection(saved,view,2013,'done')).toBeTruthy();
  v.observe(line(2014,recheckCard),view,2900,()=>[saved]);
  expect(v.canReview(saved,view,3000)).toBe(true);
  expect(v.hint(view,3000,[saved])).toMatch(/本人已交付 3\/3.*#3.*resume.*回查时间不是交付时间/);
  expect(v.deliveryRejection(saved,view,3000,'done')).toBeNull();
  expect(v.deliveryRejection(saved,view,3000,'milestone','交付并领奖')).toBeTruthy();
  expect(v.dispatchIssue(saved,view,3000)).toContain('勿再出发');
  expect(v.admission(deliver,view,3000)).toBeTruthy();
  expect(v.binding(sendBread,view,3000)).toBeUndefined();
  for(const change of [{slot:7},{revision:8},{at:1051},{target:different},{evidenceScope:'village:other'}])
    expect(v.deliveryRejection({...saved,...change},view,3000,'done')).toBeTruthy();
  expect(v.deliveryRejection(saved,view,950_000,'done')).toBeNull();
  expect(v.deliveryRejection(saved,view,5_000_001,'done')).toBeTruthy();
  v.reset();
  expect(v.deliveryRejection(saved,view,3100,'done')).toBeTruthy();
});
it('requires a live matching scoped read, exact owner, realm, slot and complete card',()=>{
  for(const change of [{id:different},{subjectUuid:'other'},{type:'visit'},{status:'accepted'},
      {location:{world:'other'}},{quantity:5,progress:5},{progress:2},{progress:4},{deadlineAt:100_000},
      {target:'minecraft:stick'},{target:undefined}]){
    const {v,saved,read}=restore();
    expect(read.begin([saved],view,2010)).toBe(true);
    v.observe(line(2011,{...recheckCard,card:{...done.card,...change}}),view,2012,()=>[saved]);
    expect(v.deliveryRejection(saved,view,2013,'done')).toBeTruthy();
  }
  for(const changed of [{connection:9},{revision:6},{worldKey:'minecraft:elsewhere'},{ownerUuid:'other'}]){
    const {v,saved,read}=restore();
    expect(read.begin([saved],{...view,...changed},2100)).toBe(false);
    expect(read.begin([saved],view,2110)).toBe(true);
    v.observe(line(2200,recheckCard),{...view,...changed},2200,()=>[saved]);
    expect(v.canReview(saved,view,2200)).toBe(false);
  }
  for(const change of [{revision:8},{status:'paused'},{text:'交付 '+different},{slot:7},{evidenceScope:undefined}]){
    const {v,saved,read}=restore();
    const other={...saved,...change};
    expect(read.begin([other],view,2100)).toBe(false);
    expect(read.begin([saved],view,2110)).toBe(true);
    v.observe(line(2200,recheckCard),view,2200,()=>[other]);
    expect(v.canReview(saved,view,2200)).toBe(false);
  }
  for(const t of [12050,13000]){
    const {v,saved,read}=restore();
    expect(read.begin([saved],view,2010)).toBe(true);
    v.observe(line(t,recheckCard),view,t,()=>[saved]);
    expect(v.canReview(saved,view,t)).toBe(false);
  }
});
it('keeps observations and modified drafts inert, accepts an unloaded issuer only via the original scope',()=>{
  const {v,saved,read}=restore();
  const another=new VillageCommissions();
  for(const change of [{status:'paused'},{slot:undefined},{at:undefined},{evidenceScope:undefined},{text:'交付 '+order.id,target:different}])
    expect(another.detailRead([{...saved,...change}],view,2050)).toBeUndefined();
  expect(read.begin([saved],view,2050)).toBe(true);
  v.observe(line(2060,{...recheckCard,card:{...done.card,location:undefined}}),view,2100,()=>[saved]);
  expect(v.deliveryRejection(saved,view,2100,'done')).toBeNull();
  expect(v.hint(view,2100,[])).toBeUndefined();
  expect(v.hint(view,2100,[{...saved,status:'paused'}])).toBeUndefined();
});

it('accepts an omitted active status and bounds the review delay even if the private read never returns',()=>{
  const {saved}=restore(),v=new VillageCommissions();
  const active={...saved,status:undefined};
  expect(v.detailRead([active],view,2100,()=>false)).toBeUndefined();
  expect(v.reviewing(active,view,2100)).toBe(false);
  const read=v.detailRead([active],view,2200)!;
  expect(v.reviewing(active,view,2200)).toBe(true);
  expect(v.reviewing({...active,revision:8},view,2200)).toBe(false);
  expect(read.begin([active],view,2300)).toBe(true);
  expect(v.reviewing(active,view,7300)).toBe(true);
  expect(v.reviewing(active,view,12301)).toBe(false);
  expect(v.detailRead([active],view,12302)).toBeUndefined();
  v.reset();
  const again=v.detailRead([active],view,12400)!;
  expect(again.begin([active],view,12401)).toBe(true);
  v.observe(line(12402,recheckCard),view,12403,()=>[active]);
  expect(v.reviewing(active,view,12403)).toBe(false);
  expect(v.canReview(active,view,12404)).toBe(true);
  expect(v.hint(view,12405,[active])).toContain('已交付');
});
