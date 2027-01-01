import { expect, it } from 'vitest';
import { RpgProgress } from '../integrations/qiandengji/engine/rpg-progress.ts';
import { TrialSearchState } from '../integrations/qiandengji/engine/trial-search.ts';

const user='test_player', uuid='00000000-0000-4000-8000-000000000001', world='minecraft:overworld';
const practice={text:'普通难度试炼单人练习，本次以推进楼层为准',at:900};
const practiceAny={text:'试炼单人练习，以实际清层回执为准',at:900};
function scene(){
  const r=new RpgProgress(),s=new TrialSearchState();
  r.bind(world);
  function feed(wire:string,at:number){
    s.observe(wire,user,at,world);
    r.observe(wire,user,uuid,at);
    if(/^MC_(?:TRIAL_STATE |DUNGEON status )/u.test(wire))r.noteTrialFloor(s.facts(at));
  }
  const tower=(floor:number,revision:number,now:number,cleared=false,run='current',globalDifficulty='apocalypse')=>
    feed('MC_TRIAL_STATE '+JSON.stringify({schemaVersion:1,recipient:user,activityType:'trial_tower',
      worldKey:world,run,revision,active:true,participant:true,globalDifficulty,selectedDifficulty:'normal',
      floor,selfFloor:floor,globalFloor:floor,maxFloor:15,remainingMobs:cleared?0:2,globalState:cleared?'cleared':'fighting'}),now);
  tower(2,3,1000);
  const binding=r.scope({target:'trial_tower',text:'试炼塔'},s.facts(1001),1001)!;
  expect(binding).toMatch(/^trial:/u);
  const check=(claim:string,goal=practiceAny,step='核对本层',criterion='本人实际回执',ms=1021)=>
    r.rejection(goal,'milestone',s.facts(ms),step+' '+claim,binding,ms,{do:step,judgment:criterion,claim});
  return {r,s,feed,tower,binding,check};
}

it('binds tower practice without a literal tower suffix, never a trial chamber or an unrelated errand',()=>{
  const {r,s,binding}=scene();
  for(const text of ['去单刷试炼','末日难度试炼','末日试炼，清第2层','试炼第2层清场','试炼单人练习']){
    expect(r.scope({text},s.facts(1002),1002),text).toBe(binding);
  }
  expect(r.scope(practice,s.facts(1002),1002)).toBeUndefined();
  for(const text of ['探索试炼密室第2层','去单刷试炼密室','单人挖试炼刷怪笼','打造试炼钥匙','试炼之后回家钓鱼',
    '非试炼，去第二层采矿','整理普通难度副本资料','复盘试炼失败原因','给朋友备一点试炼用口粮']){
    expect(r.scope({text},s.facts(1002),1002),text).toBeUndefined();
    expect(r.rejection({text},'done',s.facts(1002),undefined,undefined,1002),text).toBeNull();
  }
  expect(r.scope({text:'公会委托：单刷试炼',kind:'contract',target:'contract:demo'},s.facts(1002),1002)).toBeUndefined();
});

it('cannot promote already-paid daily loot or a pair of floors to an independent completion',()=>{
  const {s,r,feed,tower,binding,check}=scene();
  feed('MC_DUNGEON_LOOT floor=2 category=daily_limit runId=current coinsDue=0 itemsEligible=false credited=false coinsConfirmed=false recipient='+user+' run=current revision=4',1009);
  tower(2,4,1010,true);
  expect(check('第2层已通关')).toBeNull();
  expect(check('第2层和第3层均已通关')).toContain('单层');
  const claim='试炼塔第2层和第3层均已通关并领取本层奖励，屏幕显示本层今日奖励已领，奖励存进个人箱子';
  expect(check(claim,practiceAny,'交付并核对奖励','交付或领奖回执')).toContain('未确认奖励');
  expect(check('第2层已通关',practiceAny,'核对','领取本层奖励')).toContain('未确认奖励');
  for(const msg of ['已领取本层奖励','奖励已存入个人箱子','拿到了本层奖励','本层今日奖励已领','本场金币到账','已领奖','奖励已发放']){
    expect(check(msg),msg).toContain('未确认奖励');
  }
  const legacy={...practiceAny,plan:{steps:[{do:'核对',judgment:'本人结算',state:'judged',evidence:{note:claim}}]}};
  expect(r.rejection(legacy,'done',s.facts(1021),undefined,binding,1021)).toContain('未确认奖励');
  expect(r.rejection({...practiceAny,text:'完成单人试炼练习'},'done',s.facts(1021),undefined,binding,1021)).toBeTruthy();
});

it('checks actual difficulty rather than next selection and never uses it across attempts',()=>{
  const {tower,s,check,feed}=scene();
  tower(2,4,1010,true);
  expect(check('第2层已通关',practice)).toContain('难度');
  expect(check('第2层已通关',{...practice,text:'末日试炼第2层'})).toBeNull();
  expect(check('第2层已通关',{...practice,text:'试炼单人练习，普通难度试炼已结束，这次改为末日试炼'})).toBeNull();
  expect(check('已备好装备',practice,'核查背包')).toBeNull();
  tower(2,1,1040,true,'new','normal');
  expect(check('第2层已通关',practice,'核对','结果',1042)).toContain('场次');
  s.reset();
  feed('MC_DUNGEON status participant=true globalActive=true globalState=cleared activityType=trial_tower globalDifficulty=apocalypse selectedDifficulty=normal selfFloor=2 globalFloor=2 remainingMobs=0 run=current revision=5 recipient='+user,1060);
  expect(check('第2层已通关',practice,'清场','结果',1061)).toContain('难度');
});

it('keeps unrelated worlds and current floor results separate even when the checkpoint is renamed',()=>{
  const {s,r,check,tower,binding}=scene();
  tower(2,4,1010,true);
  expect(r.rejection({text:'练习',evidenceScope:binding},'milestone',s.facts(1021),'第2层通关并拿到奖励',binding,1021)).toContain('未确认奖励');
  expect(check('已通关第3层')).toBeTruthy();
  expect(check('亲手击杀第2层所有怪物')).toBeTruthy();
  r.bind('minecraft:elsewhere');
  expect(check('第2层已通关')).toBeTruthy();
});

const wallet='MC_DUNGEON_LOOT floor=2 category=difficulty_wallet request=trial:current:2 amount=7 recipient='+user+' alreadyPaid=false';
const settlement='MC_DUNGEON_LOOT floor=2 category=daily_items runId=current coinsDue=7 itemsEligible=true credited=true coinsConfirmed=true recipient='+user+' run=current revision=4';
it('only confirms coins from the same wallet, settlement, participant, revision and room',()=>{
  const {r,s,feed,tower,check,binding}=scene();
  const receipt='第2层金币到账7枚';
  const progress=(claim=receipt,doStep='核对第2层金币到账',ms=1021)=>check(claim,practiceAny,doStep,'本人金币回执',ms);
  feed(wallet,1004);feed(settlement,1005);
  expect(progress(receipt,undefined,1006)).toContain('未确认奖励');
  tower(2,4,1010,true);
  expect(progress()).toBeNull();
  expect(progress('第二层收到了7枚金币')).toBeNull();
  expect(progress('第2层金币到账8枚')).toContain('未确认奖励');
  expect(progress('第3层金币到账7枚')).toBeTruthy();
  expect(progress(receipt,'第1层金币入账')).toBeTruthy();
  expect(progress(receipt,'核对第2层金币到账8枚')).toBeTruthy();
  expect(progress(receipt,'核对金币到账并取得物品')).toBeTruthy();
  expect(progress(receipt+'，奖励已存入个人箱子')).toBeTruthy();
  expect(progress('奖励已领取')).toBeTruthy();
  expect(r.rejection({...practiceAny,at:1006},'milestone',s.facts(1021),receipt,binding,1021,
    {do:'金币到账',judgment:'金币回执',claim:receipt})).toBeTruthy();
  expect(r.rejection({...practiceAny,revisionStartedAt:1006},'milestone',s.facts(1021),receipt,binding,1021,
    {do:'金币到账',judgment:'金币回执',claim:receipt})).toBeTruthy();
  tower(3,5,1040);
  expect(progress(receipt,undefined,1042)).toBeNull();
  expect(progress(receipt,undefined,601040)).toBeTruthy();
  tower(2,1,1050,true,'other');
  expect(progress(receipt,undefined,1051)).toBeTruthy();
});
it('does not promote incomplete, invalidated or foreign payouts',()=>{
  for(const [payment,payout] of [
    ['',settlement],[wallet,''],[wallet.replace(user,'another'),settlement],
    [wallet.replace('current','other'),settlement],[wallet.replace('Paid=false','Paid=true'),settlement],
    [wallet.replace('amount=7','amount=6'),settlement],[wallet,settlement.replace('revision=4','revision=5')],
    [wallet,settlement.replace('daily_items','daily_limit')],[wallet,settlement.replace('runId=current','runId=next')],
    [wallet,settlement.replace('credited=true','credited=false')],[wallet,settlement.replace('Confirmed=true','Confirmed=false')],
    [wallet,settlement+' floor=2'],[wallet,settlement.replace(user,'another')],[wallet,settlement.replace('floor=2','floor=1')]
  ]){
    const {feed,tower,check}=scene();feed(payment,1004);feed(payout,1005);tower(2,4,1010,true);
    expect(check('第2层金币到账7枚',practiceAny,'金币到账','金币回执')).toContain('未确认奖励');
  }
  const {feed,tower,check,r}=scene();feed(wallet,1004);feed(settlement,1005);
  r.bind('minecraft:elsewhere');r.bind(world);tower(2,4,1010,true);
  expect(check('第2层金币到账7枚',practiceAny,'金币到账','金币回执')).toBeTruthy();
});

it('treats a tower direction or departure point as a landmark even during another run',()=>{
  const {r,s}=scene(),trial=s.facts(1002);
  for(const goal of [
    {text:'沿试炼塔方向核对返程路线，以到达和脚下支撑验收',
     plan:{steps:[{do:'向试炼塔入口方向走一段现有通路',judgment:'落脚处有支撑'}]}},
    {text:'从试炼塔入口沿小路返回营地，核对落脚点'},
    {text:'确认已返回营地',target:'检查从试炼塔入口沿现有道路返回小屋的路线'},
    {text:'补足干粮，核对现有库存',target:'确认从试炼塔方向返回林间小屋的落脚点'},
    {text:'核对试炼塔方向到小屋的返程路线',plan:{steps:[{do:'查看附近路标'}]}}
  ]){
    expect(r.scope(goal,trial,1002),goal.text).toBeUndefined();
    expect(r.rejection(goal,'milestone',trial,'核对脚下支撑',undefined,1002,
      {do:'核对脚下支撑',judgment:'可站立',claim:'已在路面站稳'})).toBeNull();
    expect(r.rejection(goal,'done',trial,undefined,undefined,1002)).toBeNull();
  }
});

it('keeps explicit tower identifiers, bound runs and claims on the trial evidence path',()=>{
  const {r,s,binding}=scene(),trial=s.facts(1002),route={text:'沿试炼塔方向核对返程路线'};
  for(const goal of [
    {...route,kind:'trial'}, {...route,target:'trial_tower'}, {...route,target:'试炼塔'},
    {...route,evidenceScope:binding}, {...route,text:route.text+'，再进塔清场'},
    {...route,text:route.text+'，挑战试炼塔'}, {...route,text:'试炼塔入口集合，准备通关'},
    {...route,text:'沿试炼塔方向回营地，领取奖励'}, {...route,text:'前往试炼塔入口'},
    {...route,plan:{steps:[{do:'核对记录',evidence:{note:'金币已到账'}}]}},
    {...route,plan:{steps:[{do:'过关',judgment:'本层清场'}]}},
    {...route,plan:{steps:[{do:'核对脚下支撑',evidence:{note:'组队击败守卫并获得奖励'}}]}}
  ])expect(r.scope(goal,trial,1002),JSON.stringify(goal)).toBe(binding);
  expect(r.rejection(route,'done',trial,undefined,binding,1002)).toBeTruthy();
  expect(r.rejection(route,'milestone',trial,'核对回程',undefined,1002,
    {do:'核对回程',judgment:'实际回到营地',claim:'第2层清场，已领奖'})).toBeTruthy();
  expect(r.rejection({...route,plan:{steps:[{do:'核对落脚点',evidence:{note:'本人收到本层奖励'}}]}},
    'done',trial,undefined,undefined,1002)).toBeTruthy();
});

it('separates route evidence about the entrance and non-participation from a tower result',()=>{
  const {r,s}=scene(),trial=s.facts(1002);
  const goal={text:'沿试炼塔方向回家',target:'从试炼塔入口沿原路返回据点',
    plan:{steps:[{do:'从试炼塔入口向林间方向出发',judgment:'实际抵达',
      evidence:{note:'已到试炼塔入口。试炼管理员有提示，尚未参赛，未继续开场。'}}]}};
  expect(r.scope(goal,trial,1002)).toBeUndefined();
  expect(r.rejection(goal,'done',trial,undefined,undefined,1002)).toBeNull();
  const check=(claim:string)=>r.rejection(goal,'milestone',trial,'检查返程路线 '+claim,undefined,1002,
    {do:'检查返程路线',judgment:'路面可用',claim});
  expect(check('前往试炼塔途中，看见入口路标；本人未参赛。')).toBeNull();
  for(const claim of ['未参赛，仍声称通关第1层','成功通过试炼','试炼塔已完成','已入场，canStart=true','获得金币']){
    expect(check(claim),claim).toBeTruthy();
    expect(r.rejection({...goal,plan:{steps:[{do:'沿途记录',judgment:claim}]}},'done',trial,undefined,undefined,1002),claim).toBeTruthy();
  }
});

it('only advises a review of a stale route hold and never resumes or completes a goal on its own',()=>{
  const r=new RpgProgress();r.bind(world);
  const base={slot:4,status:'blocked',target:'确认从试炼塔入口沿路返回营地',text:'补给核实',blockerReason:'结案时没有该目标的有效场次'};
  const snap=Object.freeze({...base});
  expect(r.brief([],1000,undefined,[snap])).toContain('{"resume":4}');
  expect(snap.status).toBe('blocked');
  for(const g of [{...base,status:'active'},{...base,blockerReason:'路面中断'},
    {...base,text:'实际进塔清场'},{...base,target:'trial_tower'},{...base,evidenceScope:'trial:old'},
    {...base,plan:{steps:[{do:'完成试炼'}]}}]){
    expect(r.brief([],1000,undefined,[g])).not.toContain('{"resume"');
  }
});

it('does not enroll a storage errand in an unrelated active trial',()=>{
  const {r,s,binding}=scene();
  const trial=s.facts(1002);
  for (const text of ['补足村庄收购单：从试炼塔共享材料箱取出小麦去卖',
    '回村买鱼。刚才查过试炼塔箱子，没找到绿宝石。','整理试炼塔的个人储物箱']) {
    expect(r.scope({text},trial,1002),text).toBeUndefined();
    expect(r.scope({target:'trial_tower',text},trial,1002)).toBe(binding);
  }
  for (const text of ['整理试炼塔箱子，再进塔通关','领取试炼塔奖励箱的奖励','试炼塔箱子旁集合，挑战下一层'])
    expect(r.scope({text},trial,1002),text).toBe(binding);
  expect(r.scope({text:'试炼塔共享箱',plan:{steps:[{do:'清场后领奖'}]}},trial,1002)).toBe(binding);
});
