import {afterEach,expect,it,vi} from 'vitest';
import {MYMC_DEFAULTS} from '../integrations/qiandengji/config.ts';
import {QiandengjiEngine} from '../integrations/qiandengji/engine/world.ts';
import {RpgProgress,attemptScope} from '../integrations/qiandengji/engine/rpg-progress.ts';
import {MerchantSupply} from '../integrations/qiandengji/engine/merchant-supply.ts';

const owner='00000000-0000-4000-8000-000000000001',world='minecraft:overworld',now=600_000;
const view={ownerUuid:owner,worldKey:world,revision:2,connection:1,at:[0,65,0] as const};
const item={group:'guild',sourceSystem:'contract',itemId:'contract:trader_supply',sourceId:'trader_supply',
  state:'active',phase:'active',sourceState:'active',runId:'test-run-123',title:'村庄收购单',acceptedAt:1000,
  progress:1,target:2,available:true,journalState:'in_progress',nextCommand:'/mycli guild status'};
const page=(extra:object={},meta:object={})=>'MC_JOURNAL '+JSON.stringify({
  schemaVersion:1,type:'journal',scope:'self',readOnly:true,subjectUuid:owner,filter:'mine',groups:['guild','skills'],
  page:1,pages:1,pageSize:7,counts:{accepted:1,in_progress:1,paused:0,ready_to_turn_in:0,ready_to_claim:0,
    blocked:0,closed:2,available:3,sourcesPending:0},items:[{...item,...extra}],...meta});
const guild='公会生活委托：商旅公会「村庄收购单」 1/2';
const sold='已向这些职业出售：["cleric"]；/mycli village villagers 查附近村民的真实收购报价。';
const cleric='村民 cleric @ 5 65 2；收购 [{"item":"minecraft:rotten_flesh","count":24,"emeralds":1}]';
const pit='村民 farmer @ 5 44 2；收购 [{"item":"minecraft:wheat","count":12,"emeralds":1}]';
const farmer='村民 farmer @ 20 65 3；收购 [{"item":"minecraft:wheat","count":15,"emeralds":1},{"item":"minecraft:carrot","count":17,"emeralds":1}]';
const scope=attemptScope(world,'contract',item.sourceId,item.runId);
const bag=[{name:'rotten_flesh',count:50},{name:'wheat',count:3},{name:'carrot',count:1}];
const trades=[{skill:'use',outcome:'ok',observation:{kind:'merchant-trade',merchant:'villager',tradeSubmitted:true,
  matched:true,output:{item:'emerald',count:1},profession:'农民',inputs:[{item:'wheat',count:15}]}}];
function orderOf(extra:object={},meta:object={},elapsed=0){
  const r=new RpgProgress();r.bind(world);
  r.observe(page(extra,meta),'fixture',owner,now);
  return r.merchantOrder(owner,world,now+elapsed);
}
function fixture(){
  const m=new MerchantSupply(),order=orderOf()!;
  for(const text of [guild,sold,cleric,pit,farmer])m.observe(text,view,order,now);
  return {m,order};
}
afterEach(()=>vi.useRealTimers());

it('requires the exact self journal, a live executable attempt and its two-job target',()=>{
  expect(orderOf()).toEqual({at:now,acceptedAt:1000,scope,run:item.runId,progress:1});
  for(const extra of [{runId:undefined},{available:false},{target:1},{progress:2},{phase:'expired'},
    {canSubmit:true},{acceptedAt:now+1},{worldKey:'minecraft:other'},{journalState:'paused'}])
    expect(orderOf(extra)).toBeUndefined();
  expect(orderOf({},{subjectUuid:'00000000-0000-4000-8000-000000000002'})).toBeUndefined();
  expect(orderOf({}, {},120001)).toBeUndefined();
});
it('filters the credited job, avoids deep references, subtracts actual inventory and checks alternate stash stock',()=>{
  const {m,order}=fixture();
  const a=m.advise(view,order,now,bag,[]);
  expect(a.text).toContain('已卖给牧师');
  expect(a.next).toMatchObject({job:'farmer',item:'wheat',need:15,shortage:12,at:[20,65,3]});
  expect(a.text).not.toContain('[20,65,3]');
  expect(m.advise(view,order,now,bag,[{item:'carrot',count:20}]).next)
    .toMatchObject({job:'farmer',item:'carrot',stored:20,shortage:16});
  const b=m.advise(view,order,now,[{name:'wheat',count:17}],[]);
  expect(b.text).toContain('[20,65,3]');
  expect(b.text).toContain('entityId');
  expect(m.advise(view,order,now,undefined,[]).next).toBeUndefined();
  expect(m.advise(view,order,now,bag,[])).toEqual(a);
});
it('does not send a traveller hundreds of blocks back for a stale nearby offer',()=>{
  const {m,order}=fixture();
  const ready=[{name:'wheat',count:15}];
  const far={...view,at:[700,65,40] as const};
  const text=m.advise(far,order,now,ready,[]);
  expect(text.next).toBeUndefined();
  expect(text.text).toContain('远离');
  expect(text.text).not.toContain('[20,65,3]');
  expect(m.advise({...view,at:undefined},order,now,ready,[]).text).toContain('位置待同步');
  expect(m.route(far,order,now,20,65,3)).toBeUndefined();
  expect(m.advise({...view,at:[116,65,3]},order,now,ready,[]).next?.at).toEqual([20,65,3]);
  expect(m.advise({...view,at:[116,65,4]},order,now,ready,[]).next).toBeUndefined();
  expect(m.advise(view,order,now,ready,[]).next?.job).toBe('farmer');
});
it('does not import a roster from an older job, player chat, stale status, another world or another owner',()=>{
  const {m,order}=fixture();
  for(const diff of [{connection:2},{revision:7},{ownerUuid:'other'},{worldKey:'minecraft:world_new'}])
    expect(m.advise({...view,...diff},order,now,bag,[]).text).toContain('尚不知');
  expect(m.advise(view,{...order,scope:'new'},now,bag,[]).next).toBeUndefined();
  expect(m.advise(view,order,now+120000,bag,[]).next).toBeUndefined();
  m.clear();
  for(const row of [sold,'<fixture> '+guild,sold,guild,'<fixture> '+sold,sold.replace('cleric','custom')])
    m.observe(row,view,order,now);
  m.observe(sold,view,order,now+2000);
  expect(m.rosterKnown(view,order,now+2000)).toBe(false);
  m.observe(guild,view,undefined,now);
  m.observe(sold,view,undefined,now+1);
  m.reconcile(view,order,now+2);
  expect(m.rosterKnown(view,order,now+2)).toBe(true);
  m.reconcile(view,undefined,now+3);
  expect(m.rosterKnown(view,order,now+3)).toBe(false);
});
it('guards only the matching pending submission and coalesces rapid directory reads in place',()=>{
  const {m,order}=fixture();
  expect(m.command('/mycli journal submit contract:trader_supply:'+item.runId,view,order,now)).toContain('1/2');
  expect(m.command('/mycli journal submit contract:trader_supply:other',view,order,now)).toBeUndefined();
  expect(m.command('/mycli guild status',view,order,now)).toBeUndefined();
  expect(m.command('/mycli village villagers',view,order,now)).toContain('刚查过');
  expect(m.command('/mycli village villagers',{...view,at:[20,65,2]},order,now)).toBeUndefined();
  expect(m.command('/mycli village villagers',view,order,now+8000)).toBeUndefined();
  expect(m.stale(view,order,{evidenceScope:scope,plan:{steps:[{state:'pending',do:'先卖给牧师'}]}},now)).toMatch(/revise/u);
  expect(m.stale(view,order,{plan:{steps:[{state:'pending',do:'先卖给牧师'}]}},now)).toBeUndefined();
  expect(m.stale(view,order,{evidenceScope:scope,plan:{steps:[{state:'pending',do:'向农民出售'}]}},now)).toBeUndefined();
});
it('settled and uncertain payments request a single recheck, never self-credit progress or repeat a purchase',()=>{
  const {m,order}=fixture();
  expect(m.sale(view,order,1,[{skill:'use',observation:{kind:'merchant-window'}}],now)).toBe(false);
  expect(m.sale(view,order,1,trades,now+1)).toBe(true);
  expect(m.sale(view,order,1,trades,now+2)).toBe(false);
  expect(m.advise(view,order,now+2,bag,[]).text).toContain('新任务进度待查');
  expect(m.command('/mycli guild claim',view,order,now+2)).toContain('待核');
  expect(m.advise(view,{...order,at:now+3},now+4,bag,[]).text).toContain('1/2');
  expect(m.sale(view,order,2,[{...trades[0],outcome:'partial',observation:{
    ...trades[0].observation,tradeSubmitted:null,matched:false}}],now+5)).toBe(true);
  expect(m.advise(view,order,now+6,bag,[]).text).toContain('收支未核');
  expect(order.progress).toBe(1);
});

it('withdraws stale refusal and routing when the public phase overtakes the journal',()=>{
  const {m,order}=fixture();
  expect(m.route(view,order,now,5,44,2)).toContain('高差');
  expect(m.route(view,order,now,5,65,2)).toContain('已经成交');
  expect(m.route(view,order,now,20,65,3)).toBeUndefined();
  expect(m.route(view,order,now+120000,5,65,2)).toBeUndefined();
  expect(m.observe(guild.replace('1/2','2/2'),view,order,now+10)).toBe('journal');
  expect(m.current(view,order)).toBe(false);
  expect(m.command('/mycli guild claim',view,order,now+11)).toBeUndefined();
  expect(m.route(view,order,now+11,5,65,2)).toBeUndefined();
  m.reconcile(view,order,now+12);
  expect(m.current(view,order)).toBe(false);
  const refreshed={...order,at:now+15};
  m.reconcile(view,refreshed,now+16);
  expect(m.current(view,refreshed)).toBe(true);
  expect(m.advise(view,refreshed,now+16,bag,[]).next).toBeUndefined();
});
it('joins a genuinely subsequent self read rather than comparing server and host clocks',()=>{
  const {m,order}=fixture();
  expect(m.sale(view,order,3,trades,now+2000)).toBe(true);
  const read={...order,at:now+1600};
  for(const [start,stamp] of [[now+1900,read.at],[now+2001,order.at],[now+2800,read.at]]){
    m.rechecked(view,read,start,stamp,now+2100);
    expect(m.command('/mycli guild claim',view,read,now+2100)).toContain('待核');
  }
  m.rechecked(view,read,now+2001,read.at,now+2100);
  expect(m.command('/mycli guild claim',view,read,now+2100)).toContain('1/2');
});
function engineWithGoal(){
  vi.useFakeTimers();vi.setSystemTime(now);
  const engine=new QiandengjiEngine({cfg:structuredClone(MYMC_DEFAULTS) as never}) as any;
  const bot={username:'fixture',player:{uuid:owner},_client:{state:'play'},inventory:{items:()=>bag},currentWindow:null};
  engine.bridge={bot,connected:true,invSynced:true};
  const r=new RpgProgress();r.bind(world);
  r.observe(page(),bot.username,owner,now);
  const goal={text:'村庄收购单：先卖给牧师',slot:1,evidenceScope:scope,target:item.itemId,at:now-100,
    status:'active',plan:{steps:[{do:'先卖给牧师',state:'pending'}]}};
  engine.rpgProgress=r;engine.progressHere=()=>r;
  engine.housingViewer=()=>view;
  engine.goalTable=()=>({list:[goal]});
  engine.canReadAtSpawn=()=>true;
  engine.queryServer=vi.fn(async()=>({text:'sent'}));
  return {engine,bot,goal,r};
}

it('postpones a conflicting village draft and rechecks only the owner at entry',async()=>{
  const {engine,bot}=engineWithGoal();
  const id='vq_0123456789abcdef';
  const a={slot:7,text:'当前委托 '+id,target:'vq_aaaaaaaaaaaaaaaa'};
  const b={...a,target:id};
  engine.goalTable=()=>({list:[a]});
  expect(engine.extensionGoalAdmission(a)).toContain('编号冲突');
  expect(engine.extensionGoalRejection(a,'milestone')).toContain('编号冲突');
  expect(engine.extensionGoalRejection(a,'done')).toContain('编号冲突');
  expect(engine.extensionGoalIdentity(b)).toBe('village:'+id);
  engine.bridge.connectionState={ready:true};
  const send=vi.fn();
  Object.assign(bot,{chat:send});
  engine.canReadAtSpawn=()=>false;
  engine.readVillageOnEntry(bot,view);
  expect(send).not.toHaveBeenCalled();
  engine.canReadAtSpawn=()=>true;
  for(let i=0;i<3;i++)engine.readVillageOnEntry(bot,view);
  await vi.advanceTimersByTimeAsync(200);
  expect(send.mock.calls).toEqual([['/mycli guild village status']]);
  engine.extensionServerFeedback('MC_VILLAGE_GUILD '+JSON.stringify({schemaVersion:1,
    status:'observed',subjectUuid:owner,source:'villager_quests',action:'status',active:[],observedAt:now}));
  expect(engine.extensionGoalDeferral(b,now)).toContain('未列入本人在办');
  expect(engine.extensionGoalDeferral({...b,status:'paused'},now)).toBeUndefined();
  expect(engine.extensionGoalAdmission(b)).toBeNull();
  expect(a.target).toBe('vq_aaaaaaaaaaaaaaaa');
});

it('uses real extension feedback and both command gates without making a purchase, releasing or editing a held goal',async()=>{
  const {engine,goal}=engineWithGoal();
  for(const line of [guild,sold,farmer,pit,cleric])engine.extensionServerFeedback(line);
  const key='/mycli journal submit contract:trader_supply:'+item.runId;
  expect(engine.merchantLead(now).text).toContain('农民参考收wheat×15，随身3，差12');
  expect(engine.extensionCommandAdmission(key)).toContain('1/2');
  expect(engine.extensionAdmission([{skill:'chat',text:key}])).toContain('未交单');
  expect(engine.extensionGoalDeferral(goal,now)).toContain('revise');
  expect(engine.extensionMaterialNeeds()).toContainEqual({item:'wheat',need:15});
  expect(engine.merchantContext(now).carried).toBe(false);
  expect(goal.status).toBe('active');
  goal.status='blocked';
  expect(engine.merchantContext(now)).toBeUndefined();
  expect(engine.merchantContext(now,true)?.need).toBe(15);
  goal.status='paused';
  expect(engine.merchantContext(now,true)).toBeUndefined();
  expect(engine.merchantContext(now)).toBeUndefined();
  expect(engine.extensionMaterialNeeds()).not.toContainEqual({item:'wheat',need:15});
  await vi.advanceTimersByTimeAsync(500);
  expect(engine.queryServer).not.toHaveBeenCalled();
  engine.clearMerchant();
});

it('blocks a walk to click an empty quoted cell, preserving physical block and entity interactions',()=>{
  const {engine,bot}=engineWithGoal();
  for(const line of [guild,sold,farmer])engine.extensionServerFeedback(line);
  const at=[20,65,3],click={skill:'use',at};
  Object.assign(bot,{blockAt:()=>({name:'air'})});
  expect(engine.extensionAdmission([{skill:'goto',at},click])).toMatch(/整单未执行.*entityId/);
  for(const valid of [[{skill:'use',target:'villager',entityId:2}],[{...click,item:'bucket'}],
      [{...click,at:[20,66,3]}],[{skill:'build',at},click]]){
    expect(engine.extensionAdmission(valid)??'').not.toContain('空气');
  }
  Object.assign(bot,{blockAt:()=>({name:'bell'})});
  expect(engine.extensionAdmission([click])??'').not.toContain('空气');
  Object.assign(bot,{blockAt:()=>null});
  expect(engine.extensionAdmission([click])??'').not.toContain('空气');
  Object.assign(bot,{blockAt:()=>({name:'air'})});
  vi.setSystemTime(now+30001);
  expect(engine.extensionAdmission([click])??'').not.toContain('空气');
  engine.clearMerchant();
});
it('sets an ambiguous duplicate aside only while the exact other attempt and a credited job corroborate it',()=>{
  const {engine,goal}=engineWithGoal();
  const original={...goal,status:'blocked',slot:5};
  const draft={slot:4,status:'active',text:'收购委托：给牧师补货',plan:{steps:[{do:'找cleric交易',state:'pending'}]}};
  engine.goalTable=()=>({list:[draft,original]});
  for(const line of [guild,sold,farmer])engine.extensionServerFeedback(line);
  const defer=(g:object)=>engine.extensionGoalDeferral(g,now);
  expect(defer(draft)).toMatch(/未绑定.*#5/);
  expect(draft.status).toBe('active');
  expect(original.status).toBe('blocked');
  for(const diff of [{text:'私人交易'},{target:'other'},{evidenceScope:'contract:other'},
    {text:'收购委托：玩家单独托付'},{text:'收购委托：给朋友换钱'},{siteId:'mine'}])
    expect(defer({...draft,...diff})).toBeUndefined();
  for(const action of ['核对已完成的牧师交易','去找农民交易','把牧师换成农民交易'])
    expect(defer({...goal,plan:{steps:[{state:'pending',do:action}]}})).toBeUndefined();
  original.status='paused';
  expect(defer(draft)).toBeUndefined();
  original.status='blocked';
  expect(engine.extensionGoalDeferral(draft,now+120001)).toBeUndefined();
  engine.clearMerchant();
});
it('bounds progress refresh after expiry even when the owner keeps travelling',async()=>{
  const {engine,goal}=engineWithGoal();
  const read=vi.spyOn(engine,'merchantRead').mockImplementation(()=>{});
  engine.merchantPage={scope,at:now};
  vi.setSystemTime(now+120001);
  const tick=()=>engine.recheckTradeProgress([{skill:'goto',outcome:'ok'}],1);
  goal.status='paused';tick();
  expect(read).not.toHaveBeenCalled();
  goal.status='active';tick();tick();
  expect(read.mock.calls).toEqual([['journal',false]]);
  engine.clearMerchant();tick();
  expect(read).toHaveBeenCalledOnce();
  read.mockRestore();
});

it('joins a fresh legacy guild status with a subsequent personal page once and refuses stale player input',async()=>{
  const {engine,r}=engineWithGoal();
  r.reset();r.bind(world);
  engine.extensionServerFeedback(guild);
  engine.extensionServerFeedback(sold);
  engine.extensionServerFeedback(farmer);
  await vi.advanceTimersByTimeAsync(10);
  expect(engine.merchantLead(Date.now())).toBeUndefined();
  expect(engine.queryServer.mock.calls).toEqual([[{query:'journal',arguments:['mine']}]]);
  engine.extensionServerFeedback(page());
  engine.extensionServerFeedback(guild);
  engine.extensionServerFeedback(sold);
  await vi.advanceTimersByTimeAsync(5);
  expect(engine.merchantLead(Date.now()).text).toContain('已卖给牧师');
  expect(engine.queryServer).toHaveBeenCalledOnce();
  engine.clearMerchant();
});

it('accepts only an ordinary in-stock same-world native quote, never the shop or an unsupported item',()=>{
  const uuid='12345678-1234-1234-1234-123456789abc';
  const cost={id:'minecraft:wheat',name:'小麦',count:15,enchantments:{},details:''};
  const offer={merchantId:'v-12345678',uuid,entityUuid:uuid,name:'田间商贩',profession:'农民',source:'vanilla',
    recipe:0,direction:'player_sells',costs:[cost],result:{...cost,id:'minecraft:emerald',name:'绿宝石',count:1},
    outOfStock:false,remainingUses:3,priceScope:'current_recipe_reference',observedAt:now,location:{world:'world',x:7,y:65,z:6}};
  const make=(change:object)=>'MC_TRADE '+JSON.stringify({schema:1,type:'offers',mode:'sell',query:'wheat',
    page:1,pages:1,total:1,merchantCount:1,scope:'loaded_merchants_only',truncated:false,shopkeepers:'ready',
    unavailableMerchants:0,observedAt:now,offers:[{...offer,...change}],
    nextStep:'trade info <商人ID> 查看，trade locate <商人ID> 定位，步行到场右键交易。'});
  const order=orderOf({progress:0})!;
  const m=new MerchantSupply();
  for(const change of [{location:{...offer.location,world:'other'}},{outOfStock:true},{remainingUses:0},
    {source:'shopkeepers',merchantId:'s-12345678',remainingUses:undefined,priceScope:'viewer_quote'},
    {costs:[{...cost,details:'special'}]}]){
    m.observe(make(change),view,order,now);
    expect(m.advise(view,order,now,bag,[]).next).toBeUndefined();
  }
  m.observe(make({}),view,order,now);
  expect(m.advise(view,order,now,bag,[]).next).toMatchObject({item:'wheat',need:15});
});

it('uses one allowed owner detail request for a blocked slot and only resumes into review',async()=>{
  const {engine,bot}=engineWithGoal();
  const id='vq_0123456789abcdef';
  const card={id,location:{world},type:'gather',target:'minecraft:bread',quantity:2,progress:0,
    deadlineAt:now+600_000,status:'accepted'};
  const feedback=(detail:object)=>engine.extensionServerFeedback('MC_VILLAGE_GUILD '+JSON.stringify({
    schemaVersion:1,source:'villager_quests',observedAt:Date.now(),...detail}));
  const goal={slot:2,revision:3,at:now-2000,day:null,realTime:new Date(now-2000).toISOString(),status:'blocked',
    text:'完成村民委托 '+id+'，交付面包',target:id,evidenceScope:undefined,blockerReason:'待核',
    plan:{steps:[{do:'交付面包',judgment:'交付足额',state:'pending',blocker:{reason:'待核',blockedAt:now-100}}]}};
  const table={list:[goal]};
  engine.goals=engine.goalTable=()=>table;
  engine.bridge.connectionState={ready:true};
  bot.chat=vi.fn();
  feedback({action:'accept',status:'accepted',card});
  goal.evidenceScope=engine.extensionGoalScope(goal);
  expect(goal.evidenceScope).toBeTruthy();
  engine.villageOrders.reset();
  engine.canReadAtSpawn=()=>false;
  engine.readVillageOnEntry(bot,view);
  expect(bot.chat).not.toHaveBeenCalled();
  engine.canReadAtSpawn=()=>true;
  const retire={drop:{slot:2,expectedRevision:3,reason:'village status 为空，不在本人名下，无法交付'}};
  expect(engine.setGoal(retire)).toContain('原单详情待核');
  for(let i=0;i<3;i++)engine.readVillageOnEntry(bot,view);
  await vi.advanceTimersByTimeAsync(200);
  expect(bot.chat.mock.calls).toEqual([['/mycli guild village info '+id]]);
  feedback({action:'info',status:'observed',card:{...card,progress:2,status:'completed'}});
  expect(engine.setGoal(retire)).toContain('本人原单已交付');
  expect(engine.extensionGoalAdmission(goal,[],2)).toContain('勿再出发');
  expect(engine.extensionGoalRejection(goal,'done')).toBeNull();
  expect(goal.status).toBe('blocked');
  if('goalConflict' in engine){
    expect(engine.setGoal({resume:2})).toContain('已恢复');
    expect(goal.status).toBe('active');
    expect(goal.plan.steps[0].state).toBe('pending');
    expect(engine.setGoal({done:2})).toContain('还不能结案');
    expect(engine.extensionGoalAdmission(goal,[],2)).toContain('勿再出发');
  }
  expect(bot.chat).toHaveBeenCalledTimes(1);
});

it('blocks a simulated shop sale before dispatch without needing an active guild contract',()=>{
  const engine=Object.create(QiandengjiEngine.prototype);
  expect(engine.extensionCommandAdmission('/mycli trade sell wheat 8 --merchant s-12345678')).toContain('未发送');
  expect(engine.merchantAdmission('/mycli trade sell wheat')).toBeUndefined();
});
