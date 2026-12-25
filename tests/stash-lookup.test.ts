import {expect,it} from 'vitest';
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
  expect(observed).toEqual(['site/ration']);
});
