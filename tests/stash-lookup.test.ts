import {expect,it,vi} from 'vitest';
import { RepairLookup, type SupplyRead } from '../integrations/qiandengji/engine/stash-find.ts';
import { QiandengjiEngine } from '../integrations/qiandengji/engine/world.ts';
import { attemptScope } from '../integrations/qiandengji/engine/rpg-progress.ts';
import {qiandengjiServerQueriesForPlayer} from '../integrations/qiandengji/engine/server-query.ts';
import {StashMaterials} from '../integrations/qiandengji/engine/stash-materials.ts';

const ownerUuid='aaaaaaaa-0000-4444-aaaa-aaaaaaaaaaaa',other='bbbbbbbb-0000-4444-aaaa-aaaaaaaaaaaa';
const view={ownerUuid,worldKey:'minecraft:fixture',connection:1,revision:1},now=Date.now();
const find=(id?:string)=>qiandengjiServerQueriesForPlayer(id).find(x=>x.id==='storage.find')!;
const args=['minecraft:stone_button'];
const value={schemaVersion:1,kind:'stash_find',scope:'personal_stash',playerUuid:ownerUuid,sessionId:other,
  sequence:6,observedAt:now,readOnly:true,itemId:args[0],matchMode:'base_material',totalCount:3,matchedSlots:1,
  pages:[7],slots:[{slot:325,page:7,count:3}],limit:16,truncated:false};
const match=(patch={},uid:string|undefined=ownerUuid)=>find(uid).matchReply('MC_STASH_FIND '+JSON.stringify({...value,...patch}),args,'Agent');
it('allows only one explicit vanilla item and a self-bound read-only answer',()=>{
  expect(find(ownerUuid).command(args)).toBe('/mycli arena stash find minecraft:stone_button --json');
  expect(find(ownerUuid).command(['stone_button'])).toBe('/mycli arena stash find minecraft:stone_button --json');
  for(const input of [[],['minecraft:'],['mod:name'],['1 2'],['stone\n'],['stone','64'],['*'],['-h'],['stone --json']])
    expect(find(ownerUuid).command(input)).toBeNull();
  expect(match()).toMatchObject({ok:true,data:{matchedSlots:1,totalCount:3,truncated:false}});
  expect(match({},other)).toBeNull();
  expect(find().matchReply('MC_STASH_FIND '+JSON.stringify(value),args,'Agent')).toBeNull();
  for(const bad of [{readOnly:false},{kind:'stash'},{scope:'all'},{itemId:'minecraft:stone'},{matchMode:'any'},
    {playerUuid:other},{sessionId:'x'},{sequence:0},{observedAt:now-60_000},{schemaVersion:3},{matchedSlots:2},
    {limit:0},{truncated:true},{totalCount:0},{pages:[8]},{slots:[{slot:325,page:1,count:3}]},
    {slots:[{slot:541,page:11,count:3}]},{slots:[...value.slots,...value.slots],matchedSlots:2,totalCount:6}])
    expect(match(bad)).toBeNull();
});
it('accepts empty and bounded prefix results without attributing the missing slots to a known stack',()=>{
  expect(match({matchedSlots:0,totalCount:0,pages:[],slots:[]})).toMatchObject({ok:true,data:{matchedSlots:0}});
  const slots=Array.from({length:16},(_,i)=>({slot:325+i,page:7,count:1}));
  expect(match({slots,pages:[7,8],totalCount:32,matchedSlots:17,truncated:true})).toMatchObject({ok:true,data:{truncated:true}});
  expect(match({slots,pages:[7,8],totalCount:16,matchedSlots:17,truncated:true})).toBeNull();
});
const lookup=(patch={})=>({query:'storage.find',arguments:args,username:'Agent',phase:'replied',outcomeUnknown:false,
  sentAtMs:now-10,endedAt:new Date(now).toISOString(),reply:match(),...patch});
const detail=(entries:unknown[],at=now+30)=>({query:'storage.stash',arguments:['7'],username:'Agent',phase:'replied',outcomeUnknown:false,
  sentAtMs:at-1,endedAt:new Date(at).toISOString(),reply:{ok:true,data:{source:'personal_stash',complete:true,page:7,
    occupiedOnPage:entries.length,items:entries}}});
it('narrows the lookup to a page without counting base matches as usable or authorizing a take',()=>{
  const s=new StashMaterials(),item='stone_button';
  const hint=()=>s.retrieval(view,item,now+50);
  s.terminal(lookup(),view,'Agent');
  expect(hint()).toContain('["7"]');
  expect(hint()).not.toContain('stash take');
  expect(s.stock(view,now)).toEqual([]);
  const button={id:'minecraft:stone_button',slot:325,count:3};
  s.terminal(detail([{...button,displayName:'collectible'}]),view,'Agent');
  expect(s.stock(view,now+40)).toEqual([]);
  expect(hint()).not.toContain('stash take');
  s.terminal(detail([button],now+42),view,'Agent');
  expect(hint()).toContain('/mycli arena stash take 325 1');
  s.dispatch('/mycli arena stash take 325 1',now+45);
  expect(hint()).not.toContain('stash take');
  s.terminal(lookup(),view,'Agent');
  expect(hint()).not.toContain('["7"]');
});
it('never carries a location across reconnects, worlds, timeouts, stale samples or a new owner',()=>{
  for(const target of [{...view,revision:2},{...view,connection:2},{...view,worldKey:'other'},{...view,ownerUuid:other}]){
    const s=new StashMaterials();
    s.terminal(lookup(),view,'Agent');
    expect(s.retrieval(target,'stone_button',now+1)).not.toContain('["7"]');
  }
  for(const pre of [{username:'Bob'},{phase:'timed_out'},{outcomeUnknown:true},{sentAtMs:now+1},{reply:{...match(),dataTruncated:true}}]){
    const s=new StashMaterials();
    s.terminal(lookup(pre),view,'Agent');
    expect(s.retrieval(view,'stone_button',now+1)).not.toContain('["7"]');
  }
  const s=new StashMaterials();
  s.terminal(lookup(),view,'Agent');
  expect(s.retrieval(view,'stone_button',now+60_001)).not.toContain('["7"]');
});

const help=(patch={})=>'MC_CLI_HELP '+JSON.stringify({path:'/mycli arena stash find',actionReadOnly:true,
  jsonSupported:true,resultPrefix:'MC_STASH_FIND',...patch});
it('accepts a capability proof only on a live read request and never scans all pages',()=>{
  const r=new RepairLookup(),s=new StashMaterials(),events:unknown[]=[];
  let signal:AbortSignal|undefined;
  const ports={plan:()=>s.lookup(view,'stone_button',now+1),send:(read:SupplyRead)=>events.push(read),
    help:(v:AbortSignal)=>{signal=v;events.push('help');}};
  r.advance(help(),now,ports);
  r.begin('attempt',now,ports);
  r.begin('attempt',now+1,ports);
  for(const msg of ['[sender] '+help(),help({jsonSupported:false}),help({actionReadOnly:false}),help({path:'stash'}),
    help({resultPrefix:'arbitrary'})])r.advance(msg,now+2,ports);
  expect(events).toEqual(['help']);
  r.advance(help(),now+3,ports);
  r.advance(help(),now+4,ports);
  r.advance('storage.find',now+5,ports);
  expect(events).toEqual(['help',{query:'storage.find',arguments:['stone_button']}]);
  s.terminal(lookup(),view,'Agent');
  r.advance('storage.find',now+6,ports);
  r.advance('storage.find',now+7,ports);
  r.begin('attempt',now+99_000,ports);
  expect(events).toHaveLength(3);
  expect(events[2]).toEqual({query:'storage.stash',arguments:['7']});
  r.clear();
  expect(signal?.aborted).toBe(true);
  r.advance(help(),now+9,ports);
  r.begin('other',now+20,ports);
  expect(events[3]).toEqual({query:'storage.stash',arguments:['7']});
});
it('fails closed with old servers, late help or an expired grant',()=>{
  const r=new RepairLookup(),sent:unknown[]=[];
  const ports={plan:()=>({query:'storage.find',arguments:['stone_button']}),help:()=>sent.push('help'),
    send:()=>sent.push('send')};
  r.begin('a',now,ports);
  r.advance(help(),now+15_001,ports);
  r.begin('b',now+45_000,ports);
  r.advance(help(),now+45_001,{...ports,plan:()=>undefined});
  expect(sent).toEqual(['help']);
});
it('only reopens a blocked project on a useful page or a carried control, never unpauses it or stores its last control',()=>{
  const task='fixture',run='a',scope=attemptScope(view.worldKey,'contract',task,run),item='stone_button';
  const goal={text:'公会委托「测试」',status:'blocked',evidenceScope:scope};
  const items:{name:string;count:number}[]=[];
  const engine=Object.create(QiandengjiEngine.prototype);
  const stash=new StashMaterials();
  Object.assign(engine,{housingViewer:()=>view,housing:{engineering:{
    repairSupply:()=>({task,run,stage:0,item}),repairKit:()=>[item],
    parkedBrief:(_:unknown,f:Function)=>f(task,run)?'parked':undefined}},
    goalTable:()=>({list:[goal]}),materialReservations:()=>[],stashMaterials:stash,
    bridge:{invSynced:true,bot:{inventory:{items:()=>items}}}});
  const parked=()=>engine.projectParked(task,run,view.worldKey,now+50);
  expect(parked()).toBe(true);
  stash.terminal(lookup(),view,'Agent');
  expect(parked()).toBe(true);
  stash.terminal(detail([{id:'minecraft:'+item,slot:325,count:1}]),view,'Agent');
  expect(parked()).toBe(false);
  goal.status='paused';
  expect(parked()).toBe(true);
  goal.status='blocked';
  stash.clear();
  items.push({name:item,count:1});
  expect(parked()).toBe(false);
  expect(engine.checkStore('/mycli inventory store')).toContain(item);
  expect(engine.checkStore('/mycli arena stash put stone_button 1')).toContain(item);
  expect(engine.checkStore('/mycli arena stash put stone 1')).toBeNull();
  engine.bridge.invSynced=false;
  expect(parked()).toBe(true);
});

it('can start one owner-scoped page check on actual resume after the detail arrived while paused',()=>{
  const task='fixture',run='a',scope=attemptScope(view.worldKey,'contract',task,run);
  const goal={slot:1,text:'公会委托「测试」',status:'paused',evidenceScope:scope};
  const item='stone_button';
  const engine=Object.create(QiandengjiEngine.prototype);
  const g={repairSupply:()=>({task,run,stage:1,item}),parkedBrief:(_:unknown,f:Function)=>f(task,run)?'parked':undefined};
  let requests=0;
  Object.assign(engine,{housingViewer:()=>view,housing:{engineering:g},goalTable:()=>({list:[goal]}),
    stashMaterials:new StashMaterials(),circuitRepair:()=>undefined,repairStock:()=>{requests++;},
    bridge:{invSynced:true,bot:{inventory:{items:()=>[]}}}});
  engine.resumeProjectRead(1,now);
  expect(engine.extensionProjectDecision()).toBeUndefined();
  goal.status='blocked';
  expect(engine.extensionProjectDecision()).toContain('storage.find');
  engine.resumeProjectRead(1,now);
  goal.status='active';
  engine.resumeProjectRead(2,now);
  expect(requests).toBe(0);
  engine.resumeProjectRead(1,now);
  expect(requests).toBe(1);
  engine.bridge.invSynced=false;
  engine.resumeProjectRead(1,now);
  expect(requests).toBe(1);
});

it('links only live empty ration edges to a verified personal provision slot, once and without withdrawing',async()=>{
  const engine=Object.create(QiandengjiEngine.prototype);
  const stash=new StashMaterials(),observed:string[]=[],items:{name:string;count:number}[]=[];
  const bot={food:16,health:12,inventory:{items:()=>items},registry:{foodsByName:{cooked_beef:{foodPoints:8},bread:{foodPoints:5}}},_client:{state:'play'}};
  const need={schema:'agent-mc-nutrition-need/v1',atMs:now,scope:'realm',generation:'1',availableRoutineUnits:0,routineUnits:0,food:16,pendingMeal:false};
  const v={...view};
  Object.assign(engine,{housingViewer:()=>v,journeyScope:()=>need.scope,connectionGeneration:1,bridge:{invSynced:true,bot},
    stashMaterials:stash,rationLookup:new RepairLookup(),repairStock:(event:string,_text:string,kind:string)=>observed.push(event+'/'+kind)});
  for(const bad of [{pendingMeal:true},{food:20},{food:14},{atMs:now+1},{atMs:now-5001},{generation:'2'},
    {scope:'other'},{availableRoutineUnits:1},{routineUnits:1},{schema:'other'}])
    expect(engine.onNutritionNeed({...need,...bad},now)).toBeUndefined();
  expect(engine.onNutritionNeed(need,now)).toContain('storage.find');
  expect(engine.onNutritionNeed(need,now+100)).toBeUndefined();
  await Promise.resolve();
  expect(observed).toEqual(['site/ration']);
  expect(engine.rationLead(now+20)).toBeUndefined();
  stash.terminal(detail([{id:'minecraft:cooked_beef',slot:327,count:8,displayName:'collectible'}]),view,'Agent');
  expect(engine.rationLead(now+31)).toBeUndefined();
  stash.terminal(detail([{id:'minecraft:cooked_beef',slot:327,count:4}],now+70),view,'Agent');
  v.revision++;
  expect(engine.rationLead(now+71)).toBeUndefined();
  v.revision--;
  items.push({name:'bread',count:1});
  expect(engine.rationLead(now+72)).toBeUndefined();
  items.length=0;
  engine.bridge.invSynced=false;
  expect(engine.rationLead(now+73)).toBeUndefined();
  engine.bridge.invSynced=true;
  expect(engine.rationLead(now+74)).toContain('stash take 327 1');
  expect(engine.rationLead(now+75)).toBeUndefined();
  for(const t of [1000,21000,55000])expect(engine.rationCarry(now+t)).toContain('stash take 327 1');
  expect(engine.rationCarry(now+60001)).toBeUndefined();
  bot.food=20;
  expect(engine.rationCarry(now+8500)).toBeUndefined();
  bot.food=16;
  v.revision++;
  expect(engine.rationCarry(now+8600)).toBeUndefined();
  v.revision--;
  items.push({name:'bread',count:1});
  expect(engine.rationCarry(now+9000)).toBeUndefined();
  expect(engine.rationLead(now+9000)).toBeUndefined();
  expect(observed).toEqual(['site/ration']);
});

it('holds an active site while its own page is in flight, then projects one actionable lead outside the camera',()=>{
  const task='fixture',run='c',scope=attemptScope(view.worldKey,'contract',task,run),item='stone_button';
  const goal={slot:1,text:'公会委托「工程」',status:'active',evidenceScope:scope};
  const e=Object.create(QiandengjiEngine.prototype),lookupLane=new RepairLookup(),s=new StashMaterials();
  const v={...view},hold={task,run,reason:'no more edges'};
  Object.assign(e,{housingViewer:()=>v,progressHere:()=>({contractIdentity:()=>scope}),
    goalTable:()=>({list:[goal]}),stashMaterials:s,repairLookup:lookupLane,
    housing:{engineering:{repairSupply:()=>({task,run,stage:1,item}),stalledCircuit:()=>hold}},
    bridge:{invSynced:true,bot:{inventory:{items:()=>[]}}}});
  const {key}=e.supplyContext(now);
  s.terminal(lookup(),view,'Agent');
  const page=s.lookup(view,item,now+21);
  lookupLane.begin(key,now+21,{plan:()=>page,help:()=>{throw Error('no help');},send:()=>{}});
  const parked=()=>e.projectParked(task,run,view.worldKey,now+23);
  expect(parked()).toBe(false);
  expect(e.extensionGoalDeferral(goal,now+23)).toBeUndefined();
  expect(e.circuitRepair(now+23)).toContain('正核对');
  expect(e.extensionGoalDeferral(goal,now+16_000)).toBe(hold.reason);
  goal.status='blocked';expect(parked()).toBe(true);
  goal.status='paused';expect(parked()).toBe(true);
  goal.status='active';v.revision=2;expect(parked()).toBe(true);
  v.revision=1;
  expect(lookupLane.confirmedPage(key,'1',now+22,now+25)).toBe(false);
  expect(lookupLane.confirmedPage(key,'7',now+1,now+25)).toBe(false);
  const receipt=detail([{id:args[0],count:3,slot:325}]);
  expect(s.terminal(receipt,view,'Agent')).toBe(true);
  expect(lookupLane.confirmedPage(key,'7',receipt.sentAtMs,now+31)).toBe(true);
  expect(lookupLane.confirmedPage(key,'7',receipt.sentAtMs,now+32)).toBe(false);
  expect(e.circuitRepair(now+32)).toContain('stash take 325 1');
  expect(e.extensionGoalDeferral(goal,now+32)).toBeUndefined();
  expect(s.terminal(detail([],now+20),view,'Agent')).toBeUndefined();
  expect(e.circuitRepair(now+34)).toContain('stash take 325 1');
});
it('only another demand after a proven local refusal can refresh a failed passive read',()=>{
  for(const unsent of [false,true]){
    const r=new RepairLookup(),queued:AbortSignal[]=[];
    const ports={plan:()=>({query:'storage.stash',arguments:['7']}),help:()=>{},
      send:(_:SupplyRead,signal:AbortSignal)=>queued.push(signal)};
    r.begin('food',now,ports);
    r.failed(queued[0]!,'find',true);
    expect(r.inFlight('food',now+1)).toBe(true);
    r.failed(queued[0]!,'page',unsent);
    expect(r.inFlight('food',now+2)).toBe(false);
    r.begin('food',now+20_000,ports);
    expect(queued.length).toBe(1);
    r.begin('food',now+70_000,ports);
    expect(queued.length).toBe(unsent?2:1);
    r.failed(queued[0]!,'page',true);
    expect(r.inFlight('food',now+70_001)).toBe(unsent);
  }
});
it('gives a page its own send budget but cancels before dispatch on an inventory or scope change',async()=>{
  const s=new StashMaterials(),r=new RepairLookup(),e=Object.create(QiandengjiEngine.prototype);
  const bot={_client:{state:'play'}},ctx={key:'fixture',item:'stone_button',carried:false,view,bot};
  const seen:boolean[]=[];
  s.terminal(lookup(),view,'Agent');
  const at=Date.now();
  // Match fixture time to an actual demand and refresh the short-lived index.
  s.terminal(lookup({sentAtMs:at-1,endedAt:new Date(at).toISOString()}),view,'Agent');
  Object.assign(e,{supplyContext:()=>ctx,repairLookup:r,stashMaterials:s,canReadAtSpawn:()=>true,
    queryServer:async(read:SupplyRead,_:AbortSignal,ticket:{stillNeeded:()=>boolean;maxWaitMs:number})=>{
      expect(read.query).toBe('storage.stash');
      expect(ticket.maxWaitMs).toBe(6500);
      seen.push(ticket.stillNeeded());ctx.carried=true;seen.push(ticket.stillNeeded());
      ctx.carried=false;ctx.key='changed';seen.push(ticket.stillNeeded());
      return {failed:true,data:{sent:false}};
    }});
  e.repairStock('site');
  await Promise.resolve();await Promise.resolve();
  expect(seen).toEqual([true,false,false]);
  expect(r.inFlight('fixture',Date.now())).toBe(false);
});

function provision(){
  const e=Object.create(QiandengjiEngine.prototype),observed={...view};
  const queries:{query:string;arguments:string[]}[]=[],chats:string[]=[],s=new StashMaterials();
  const item='stone_button',due={item,need:3},slots=Array(46).fill(null);
  const bot={inventory:{slots},chat:(command:string)=>chats.push(command),_client:{state:'play'}};
  const taskKey='contract:sample:run';
  const demand={...due,taskKey};
  Object.assign(e,{bridge:{bot,invSynced:true},housingViewer:()=>observed,stashMaterials:s,deliveryLookup:new RepairLookup(),
    cfg:{serverSafety:{commands:{mode:'allowlist',allow:['mycli']}}},surveyReads:new Map(),
    rpgProgress:{deliveryDemand:()=>demand,ordinaryDelivery:()=>due},
    queryServer:async(q:typeof queries[number],signal:AbortSignal|undefined,permit:{stillNeeded():boolean})=>{
      if(permit.stillNeeded()&&!signal?.aborted)queries.push(q);
      return {failed:false,data:{phase:'sent'}};
    }});
  return {e,observed,queries,chats,s,item,slots,demand,taskKey};
}
it('requests mine on fresh acceptance and rechecks the connection before any packet',async()=>{
  vi.useFakeTimers({toFake:['Date','setTimeout','clearTimeout']});
  try{
    const {e,observed,queries,taskKey}=provision();
    e.rpgProgress.deliveryDemand=()=>undefined;
    e.prepareDeliveryRead(taskKey);
    observed.connection++;
    await vi.advanceTimersByTimeAsync(380);
    expect(queries).toEqual([]);
    e.prepareDeliveryRead(taskKey);
    e.prepareDeliveryRead(taskKey);
    await vi.advanceTimersByTimeAsync(380);
    e.prepareDeliveryRead(taskKey);
    await vi.advanceTimersByTimeAsync(380);
    expect(queries).toEqual([{query:'journal',arguments:['mine']}]);
  }finally{vi.useRealTimers();}
});
it('locates plain personal stock once, shows only the missing amount and never transfers it',async()=>{
  vi.useFakeTimers({toFake:['Date','setTimeout','clearTimeout']});
  try{
    vi.setSystemTime(now-1000);
    const {e,queries,chats,s,slots,item}=provision();
    slots[36]={name:item,count:1};
    slots[12]={name:item,count:2,customName:'not eligible'};
    e.prepareDeliveryLookup();e.prepareDeliveryLookup();
    await vi.advanceTimersByTimeAsync(235);
    expect(chats).toHaveLength(1);
    expect(chats[0]).toContain('help');
    expect(queries).toEqual([]);
    e.repairStock('help',help(),'delivery');
    await vi.advanceTimersByTimeAsync(765);
    expect(queries).toEqual([{query:'storage.find',arguments:[item]}]);
    s.terminal(lookup(),view,'Agent');
    expect(s.lookup(view,item,now)).toEqual({query:'storage.stash',arguments:['7']});
    e.repairStock('receipt','','delivery');
    await vi.advanceTimersByTimeAsync(30);
    expect(queries[1]).toEqual({query:'storage.stash',arguments:['7']});
    const page=detail([{id:'minecraft:'+item,slot:325,count:3}]);
    expect(s.terminal(page,view,'Agent')).toBeTruthy();
    const key=e.deliveryContext(now+30).key;
    expect(e.deliveryLookup.confirmedPage(key,'7',page.sentAtMs,now+30)).toBe(true);
    expect(e.deliveryCheck(now+30).hint).toContain('stash take 325 2');
    expect(e.deliveryCheck(now+30).hint).toContain('1/3');
    s.dispatch('/mycli arena stash take 325 2',now+31);
    expect(e.deliveryCheck(now+32).hint).not.toContain('stash take');
    await vi.advanceTimersByTimeAsync(65_000);
    e.prepareDeliveryLookup();
    await vi.advanceTimersByTimeAsync(300);
    expect(queries).toHaveLength(2);
    expect(chats).toHaveLength(1);
    slots[9]={name:item,count:2};
    expect(e.deliveryCheck(Date.now()).hint).toContain('单独用 /mycli guild claim');
    expect(e.deliveryCheck(Date.now()).hint).not.toContain('storage.find');
  }finally{vi.useRealTimers();}
});
it('does not read across an actor, run, lifecycle, inventory, combat or connection boundary',async()=>{
  vi.useFakeTimers({toFake:['Date','setTimeout','clearTimeout']});
  try{
    for(const change of ['owner','connection','world','run','cleared','unsynced','enough','combat','denied','ended']){
      const {e,observed,queries,chats,slots,demand,item}=provision();
      e.prepareDeliveryLookup();
      if(change==='owner')observed.ownerUuid=other;
      if(change==='connection')observed.connection++;
      if(change==='world')observed.worldKey='minecraft:other';
      if(change==='run')demand.taskKey+='2';
      if(change==='cleared')e.clearDeliveryReads();
      if(change==='unsynced')e.bridge.invSynced=false;
      if(change==='enough')slots[9]={name:item,count:3};
      if(change==='combat')e.combat={active:true};
      if(change==='denied')e.cfg.serverSafety.commands.allow=[];
      if(change==='ended')e.rpgProgress.deliveryDemand=()=>undefined;
      await vi.advanceTimersByTimeAsync(300);
      expect(queries,change).toEqual([]);
      expect(chats,change).toEqual([]);
    }
  }finally{vi.useRealTimers();}
});

function provisions(food=6,busy=false){
  const stash=new StashMaterials(),viewer={...view},items:{name:string;count:number}[]=[];
  const bot={food,health:11,inventory:{items:()=>items},registry:{foodsByName:{cooked_beef:{foodPoints:8}}},_client:{state:'play'}};
  const bridge={invSynced:true,bot};
  const engine=Object.assign(Object.create(QiandengjiEngine.prototype),{
    bridge,housingViewer:()=>viewer,journeyScope:()=>'realm',connectionGeneration:1,
    stashMaterials:stash,rationLookup:new RepairLookup(),rosterGuard:()=>undefined,
  });
  stash.terminal(detail([{id:'minecraft:cooked_beef',slot:327,count:5},
    {id:'minecraft:cooked_beef',slot:328,count:1,displayName:'trophy'},
    {id:'minecraft:stone',slot:329,count:1}],now),viewer,'Agent');
  const need={schema:'agent-mc-nutrition-need/v1',atMs:now,scope:'realm',generation:'1',
    availableRoutineUnits:0,routineUnits:0,food,pendingMeal:false};
  if(busy)engine.executor={currentTask:{id:7}};
  const cue=engine.onNutritionNeed(need,now);
  if(busy){
    expect(cue).toContain('手上正忙');
    expect(cue).not.toContain('/mycli');
  }else expect(cue).toContain('stash take 327 1');
  const meal={food,candidates:0,pending:false,paused:0};
  const read=(ms:number,patch={})=>engine.rationProgress({at:now+ms,meal,...patch},now+ms);
  return {engine,bot,bridge,viewer,items,read,stash,meal};
}

it('waits for the body to become free before offering a personal slot, without synthetic busy receipts',()=>{
  const {engine,read}=provisions(1,true);
  expect(read(1,{commandBusy:true})).toBeUndefined();
  expect(engine.rationProgress(undefined,now+1)).toBeUndefined();
  engine.executor.currentTask=undefined;
  expect(engine.rationProgress(undefined,now+500)).toContain('stash take 327 1');
  expect(read(500)).toContain('stash take 327 1');
  expect(read(500)).not.toContain('未发送');
  expect(read(60_001)).toBeUndefined();
});

it.each([0,1,6])('keeps a verified supply lead at hunger %i only with no carried or pending meal',food=>{
  const {engine,bot,bridge,viewer,items,read,meal}=provisions(food);
  expect(read(1)).toContain('stash take 327 1');
  expect(read(2)).not.toContain('未发送');
  for(const patch of [{commandBusy:true},{escaping:true},{engaging:true},{submerged:{}},{windowId:0},
    {at:now-5200},{at:now+500},{routineItem:'bread'},{meal:undefined},{meal:null},
    ...[{pending:true},{candidates:1},{food:7},{paused:1},{pending:undefined}].map(m=>({meal:{...meal,...m}}))]){
    expect(read(20,patch)).toBeUndefined();
  }
  expect(engine.rememberBusyRation(328,now+30)).toBeUndefined();
  expect(engine.rememberBusyRation(329,now+30)).toBeUndefined();
  expect(engine.rememberBusyRation(327,now+30)).toBe(true);
  expect(read(35,{commandBusy:true})).toBeUndefined();
  expect(read(35)).toContain('未发送、未排队');
  expect(read(35)).toContain('stash take 327 1');
  bridge.invSynced=false;expect(read(40)).toBeUndefined();bridge.invSynced=true;
  items.push({name:'cooked_beef',count:1});expect(read(41)).toBeUndefined();items.length=0;
  bot.health=0;expect(read(42)).toBeUndefined();bot.health=10;
  viewer.revision++;expect(read(43)).toBeUndefined();viewer.revision--;
  viewer.worldKey='minecraft:other';expect(read(44)).toBeUndefined();viewer.worldKey=view.worldKey;
  viewer.ownerUuid=other;expect(read(45)).toBeUndefined();viewer.ownerUuid=ownerUuid;
  viewer.connection++;expect(read(46)).toBeUndefined();viewer.connection--;
  expect(engine.rememberBusyRation(327,now+55_000)).toBe(false);
  expect(read(60_000)).toContain('storage.find');
  expect(read(60_000)).not.toContain('327');
  expect(read(120_030)).toBeUndefined();
});

it('drops unsent food leads after dispatch or a real transfer, never persisting the command',()=>{
  for(const mode of ['dispatch','feedback']){
    const {engine,stash,read,viewer}=provisions();
    expect(engine.rememberBusyRation(327,now+15)).toBe(true);
    expect(JSON.stringify(engine.rationTicket)).not.toMatch(/327|mycli/);
    if(mode==='dispatch')stash.dispatch('/mycli arena stash take 327 1',now+20);
    else stash.feedback('MC_STASH_TAKE {}',viewer,now+20);
    expect(read(30)).toBeUndefined();
    expect(read(65_000)).toBeUndefined();
  }
});

it('does not send, retry or infer a withdrawal from a busy command receipt',async()=>{
  const {engine,read}=provisions();
  const signal=new AbortController().signal;
  const unsent={text:'occupied',failed:true,data:{status:'not_dispatched',sent:false,reason:'body_busy'}};
  const raw=vi.fn(async()=>unsent);
  const spy=vi.spyOn(Object.getPrototypeOf(QiandengjiEngine.prototype),'tools')
    .mockReturnValue([{name:'mc_command',handler:raw}]);
  const clock=vi.spyOn(Date,'now').mockReturnValue(now+20);
  try{
    const tool=engine.tools()[0];
    const run=(spec:string)=>tool.handler({action:'run',command:'/mycli arena stash take '+spec},{signal});
    for(const spec of ['327 2','328 1','329 1'])expect(await run(spec)).toEqual(unsent);
    raw.mockResolvedValueOnce({...unsent,data:{...unsent.data,sent:true}});
    await run('327 1');
    raw.mockResolvedValueOnce({...unsent,data:{...unsent.data,reason:'not_allowed'}});
    await run('327 1');
    expect(read(30)).not.toContain('未发送');
    const r=await run('327 1');
    expect(r.data).toEqual(unsent.data);
    expect(r.text).toContain('没有排队');
    expect(read(35)).toContain('未发送、未排队');
    expect(read(60_000)).not.toContain('327');
    expect(raw).toHaveBeenCalledTimes(6);
  }finally{clock.mockRestore();spy.mockRestore()}
});
