import { EventEmitter } from 'node:events';
import { Vec3 } from 'vec3';
import * as extension from 'agent-mc-world/extension';
import { describe, expect, it } from 'vitest';
import { installWorldIdentity, MINECRAFT_DEFAULTS, MinecraftWorld, type SkillCall } from 'agent-mc-world/extension';
import { PROTECTION_CHANNEL } from '../integrations/qiandengji/engine/agentfriend-protection.ts';
import { Housing } from '../integrations/qiandengji/engine/housing.ts';
import { qiandengjiServerQueriesForPlayer } from '../integrations/qiandengji/engine/server-query.ts';
import { QiandengjiEngine } from '../integrations/qiandengji/engine/world.ts';

const ownerUuid='aaaaaaaa-0000-4444-aaaa-aaaaaaaaaaaa';
const viewer={ownerUuid,worldKey:'minecraft:custom',revision:1,connection:1};
const when=1700000000000;
const grant=(extra:object={})=>'MC_HOUSING '+JSON.stringify({schemaVersion:1,ownerUuid,worldKey:viewer.worldKey,
  status:'assigned',purpose:'residence',plotId:'lot-1',min:[0,60,0],max:[12,70,10],validUntil:null,...extra});
const design=()=>({size:[9,8,7],anchor:[2,63,2]});
const house:SkillCall={skill:'build',blueprint:'cabin'};
const row:SkillCall={skill:'build',material:'stone',anchors:[[0,60,0],[12,70,10]]};

describe('Qiandengji residential plots',()=>{
  it('only submits the no-argument read and authenticates the receiving account',()=>{
    const query=(id?:string)=>qiandengjiServerQueriesForPlayer(id).find(q=>q.id==='housing.status')!;
    expect(query().command([])).toBe('/mycli housing status --json');
    expect(query().command(['claim'])).toBeNull();
    expect(query().matchReply(grant(),[],'Agent')).toBeNull();
    expect(query(ownerUuid).matchReply(grant(),[],'Agent')).toMatchObject({ok:true,data:{plotId:'lot-1'}});
    expect(query(ownerUuid).matchReply(grant({status:'unassigned'}),[],'Agent')).toMatchObject({data:{status:'unassigned'}});
    for (const text of ['<Agent> '+grant(),grant({ownerUuid:'someone'}),grant({purpose:'project'}),
      grant({schemaVersion:2}),grant({max:[12,70]}),grant({min:[13,60,0]}),grant({validUntil:'forever'})]) {
      expect(query(ownerUuid).matchReply(text,[],'Agent')).toBeNull();
    }
  });
  it('gives a two-dimensional return point instead of guessing the ground from the lower boundary',()=>{
    const h=new Housing();
    h.observe(grant({min:[-42,5,-29],max:[-29,80,-15]}),viewer,when);
    const brief=h.brief(viewer,when);
    expect(brief).toContain('goto at:[-36,-22]');
    expect(brief).toContain('到场实测');
    expect(brief).not.toContain('goto at:[-36,5,');
    expect(h.brief({...viewer,worldKey:'minecraft:other'},when)).toBeUndefined();
  });
  it('keeps the reported ground and outside entrance separate from both authorization and a survey anchor',()=>{
    const h=new Housing(),min=[-490,65,-223],max=[-476,115,-209];
    const site={min,max,groundBlockY:70,standingY:71,boundsInclusive:true,
      entrance:{position:[-483,71,-208],insideBounds:false}};
    h.observe(grant(site),viewer,when);
    expect(h.grade(viewer,when)).toEqual({min,max,groundBlockY:70,standingY:71});
    expect(h.brief(viewer,when)).toContain('入口 goto at:[-483,71,-208] 在地块外');
    expect(h.brief(viewer,when)).toContain('地面块 Y=70，站立层 Y=71');
    const dry={...house,at:[-484,71,-203] as [number,number,number],dryRun:true};
    expect(h.admit([dry],viewer,design,when)).toBeNull();
    expect(h.preview(dry,viewer,design(),when)).toContain('建议 X=-487、Z=-219');
    expect(h.preview({...dry,at:[-487,70,-219]},viewer,design(),when)).toBeUndefined();
    expect(h.admit([{...dry,dryRun:false}],viewer,design,when)).toContain('地面块 Y=70');
    expect(h.admit([{skill:'build',material:'chest',anchors:[[-483,71,-208]]}],viewer,design,when)).not.toBeNull();
    expect(h.grade(viewer,when+600000)).toBeUndefined();
    for(const change of [{ownerUuid:'other'},{worldKey:'other'},{revision:2},{connection:2}])
      expect(h.grade({...viewer,...change},when)).toBeUndefined();
    for(const change of [{standingY:72},{standingY:70.5},{groundBlockY:64,standingY:65},
      {groundBlockY:115,standingY:116},{groundBlockY:'70'},{validUntil:when},{boundsInclusive:false}]){
      h.observe(grant({...site,...change}),viewer,when);
      expect(h.grade(viewer,when)).toBeUndefined();
    }
    h.observe(grant({...site,entrance:{position:[-484,71,-203],insideBounds:false}}),viewer,when);
    expect(h.brief(viewer,when)).toContain('二维 goto');
  });
  it('derives inclusive horizontal anchor ranges from the current design and keeps terrain out of the suggestion',()=>{
    const h=new Housing();
    h.observe(grant({min:[-42,5,-29],max:[-28,80,-15]}),viewer,when);
    const run=(at:[number,number,number])=>h.admit([{...house,at}],viewer,design,when);
    const note=run([-35,50,-22]);
    expect(note).toContain('X∈[-40,-38]，Z∈[-27,-23]');
    expect(note).toContain('建议 X=-39、Z=-25，Y 到场实测');
    expect(note).not.toContain('confirm:true');
    for(const x of [-40,-39,-38])for(const z of [-27,-25,-23])expect(run([x,50,z])).toBeNull();
    expect(run([-39,7,-25])).not.toBeNull();
    expect(run([-39,74,-25])).not.toBeNull();
    expect(run([-41,50,-25])).not.toBeNull();
    expect(run([-39,50,-22])).not.toBeNull();
    expect(h.admit([{skill:'level',blueprint:'cabin',margin:3}],viewer,design,when)).toContain('X∈[-39,-39]，Z∈[-26,-24]');
    expect(h.admit([house],viewer,design,when+600000)).not.toContain('建议 X=');
    expect(h.admit([house],{...viewer,connection:2},design,when)).not.toContain('建议 X=');
    expect(h.admit([house],viewer,()=>undefined,when)).toContain('核实蓝图尺寸');
  });
  it('gives no anchor when the protected envelope cannot fit or the failed step is not a design',()=>{
    const h=new Housing();
    h.observe(grant(),viewer,when);
    for(const size of [[10,8,7],[9,8,8],[9,9,7]]){
      const note=h.admit([house],viewer,()=>({size}),when);
      expect(note).toContain('容不下');
      expect(note).not.toContain('建议 X=');
    }
    expect(h.admit([house,{...row,shape:'arc'}],viewer,design,when)).not.toContain('建议 X=');
  });
  it('revokes stale, reassigned, unknown and wrong-world permits, including respawn and reconnect',()=>{
    const h=new Housing();
    const run=(t=when,v=viewer)=>h.admit([house],v,design,t);
    h.observe('MC_LAND_ACCESS {"status":"allow_likely","allowed":true}',viewer,when);
    expect(run()).toContain('housing.status');
    h.observe(grant(),viewer,when);
    expect(run()).toBeNull();
    expect(h.brief(viewer,when)).toContain('lot-1');
    expect(h.brief({...viewer,connection:2},when)).toBeUndefined();
    expect(h.brief(viewer,when+600000)).toBeUndefined();
    expect(run(when-1)).not.toBeNull();
    expect(run(when+600000)).not.toBeNull();
    for (const other of [{ownerUuid:'b'},{worldKey:'minecraft:overworld'},{revision:2},{connection:2}])
      expect(run(when,{...viewer,...other})).not.toBeNull();
    h.observe(grant({validUntil:when+1}),viewer,when);
    expect(run(when+1)).not.toBeNull();
    for (const revoke of [{status:'unassigned'},{min:['0',60,0]},{worldKey:'minecraft:other'}]) {
      h.observe(grant(),viewer,when);
      h.observe(grant(revoke),viewer,when);
      expect(run()).not.toBeNull();
    }
  });
  it('checks complete batch, automatic foundations, perimeter, old bindings and face offsets',()=>{
    const h=new Housing();
    h.observe(grant(),viewer,when);
    const run=(...steps:SkillCall[])=>h.admit(steps,viewer,design,when);
    expect(run(house,row,{skill:'level',blueprint:'cabin'})).toBeNull();
    expect(h.admit([house],viewer,design,when,[12,70,10])).toBeNull();
    expect(h.admit([house],viewer,design,when,[13,70,10])).toContain('工地箱');
    expect(run({...house,at:[2,63,3]})).toContain('lot-1');
    expect(run({...house,at:[2,62,2]})).not.toBeNull();
    expect(run({...house,at:['~',63,2]})).not.toBeNull();
    expect(h.admit([house],viewer,()=>({...design(),anchor:[120,63,2]}),when)).not.toBeNull();
    expect(run({skill:'level',blueprint:'cabin',margin:3})).not.toBeNull();
    expect(run(row,{skill:'build',material:'stone',on:[{at:[12,63,2],face:'east'}]})).not.toBeNull();
    expect(run({skill:'build',material:'stone',on:[{at:[12,63,2],face:'west'}]})).toBeNull();
    expect(run({...row,shape:'arc'})).not.toBeNull();
    expect(run({skill:'level',anchors:[[1,61,1],[2,61,2]]})).not.toBeNull();
  });
  it('preserves read-only planning and a single temporary escape step, not split permanent walls',()=>{
    const h=new Housing();
    const temp:SkillCall={skill:'build',material:'dirt',temporary:true,anchors:[[11,65,1]]};
    expect(h.admit([{...house,dryRun:true},temp],undefined,design)).toBeNull();
    expect(h.admit([temp,temp],undefined,design)).not.toBeNull();
    expect(h.admit([{...temp,material:'stone'}],undefined,design)).not.toBeNull();
    for(const material of ['torch','crafting_table','scaffolding'])
      expect(h.admit([{...temp,temporary:false,material}],undefined,design)).toBeNull();
    expect(h.admit([{...temp,temporary:false}],undefined,design)).not.toBeNull();
    expect(h.admit([row],undefined,design)).not.toBeNull();
  });
  it('uses only verified server feedback in the optional engine and leaves vanilla admission alone',()=>{
    const e=new QiandengjiEngine({cfg:structuredClone(MINECRAFT_DEFAULTS)}) as any;
    const vanilla=new MinecraftWorld({cfg:structuredClone(MINECRAFT_DEFAULTS)}) as any;
    const bot=Object.assign(new EventEmitter(),{game:{dimension:'overworld'},player:{uuid:ownerUuid},username:'Agent',_client:new EventEmitter()});
    const dispose=installWorldIdentity(bot as any);
    try{
      e.bridge={bot,connected:true,connectionState:{ready:true}};
      bot._client.emit('login',{worldName:viewer.worldKey});
      expect(vanilla.extensionAdmission([row])).toBeNull();
      e.extensionMessage(grant());
      expect(e.extensionAdmission([row])).not.toBeNull();
      e.extensionServerFeedback(grant({groundBlockY:62,standingY:63}));
      expect(e.extensionAdmission([row])).toBeNull();
      expect(e.extensionResidentialGrade()).toEqual({groundBlockY:62,standingY:63,min:[0,60,0],max:[12,70,10],margin:2});
      bot._client.emit('respawn',{worldName:'minecraft:other'});
      expect(e.extensionAdmission([row])).not.toBeNull();
      expect(e.extensionResidentialGrade()).toBeUndefined();
    }finally{dispose();}
  });
});

it('bounds residential demolition before dispatch, preserving mining, dry runs and unrelated worlds',()=>{
  const h=new Housing();
  h.observe(grant(),viewer,when);
  const dig=(x:number,z:number):SkillCall=>({skill:'excavate',shape:'box',anchors:[[x,63,z],[x,63,z]],built:'remove'});
  const check=(s:SkillCall,t=when+1)=>h.admit([s],viewer,design,t);
  expect(check(dig(0,0))).toBeNull();
  expect(check(dig(-1,1))).toContain('公共道路');
  expect(check({skill:'excavate',shape:'box',anchors:[[-7,61,-4],[4,61,10]],built:'remove'})).toContain('公共道路');
  expect(check(dig(70,73))).toBeNull();
  expect(check({skill:'excavate',shape:'box',anchors:[[-1,61,1],[0,61,1]]})).toBeNull();
  expect(check({skill:'excavate',shape:'box',anchors:[[-1,61,1],[0,61,1]],built:'remove',dryRun:true})).toBeNull();
  expect(h.admit([dig(-1,0)],{...viewer,worldKey:'minecraft:other'},design,when+3)).toBeNull();
  expect(check(dig(1,2),when+604000)).toContain('刷新');
  expect(check(house,when+604000)).toContain('已过期');
  h.observe(grant(),viewer,when+605000);
  expect(check(dig(1,2),when+605001)).toBeNull();
});

describe('residential cultivation preflight',()=>{
  const crop=(z:number, replant=true):SkillCall=>({skill:'harvest',block:'wheat',at:[0,70,z],replant});
  function farm(){
    const e=new QiandengjiEngine({cfg:structuredClone(MINECRAFT_DEFAULTS)}) as any;
    e.housingViewer=()=>viewer;
    e.bridge={connected:true,connectionState:{ready:true},bot:{blockAt(){throw Error('not a terrain probe')}}};
    return e;
  }
  const scope={boundsInclusive:true,placementAcrossWorlds:true,placementScope:'assigned_plot_or_active_project_or_editable_dungeon'};
  function preflight(e:any,sequence:number,action:string,patch:object={}){
    const reply={sessionId:'bbbbbbbb-0000-4000-bbbb-bbbbbbbbbbbb',schemaVersion:1,sequence,readOnly:true,
      observedAt:Date.now(),action,x:0,y:70,z:11,world:viewer.worldKey,subjectUuid:ownerUuid,status:'allow_likely',allowed:true,...patch};
    e.checks.observe(PROTECTION_CHANNEL,Buffer.from(JSON.stringify(reply)),viewer);
  }
  it('keeps the whole operation intact before the first cut and uses the crop cell, not the soil or air above',()=>{
    const e=farm();
    e.housing.observe(grant(scope),viewer);
    expect(e.extensionAdmission([crop(10)])).toBeNull();
    expect(e.extensionAdmission([crop(10),crop(11)])).toContain('第 2 步原位补种 [0,70,11]');
    expect(e.extensionAdmission([crop(11,false)])).toBeNull();
    expect(e.extensionAdmission([{...crop(10),at:['~',70,10]}])).toContain('绝对坐标');
    expect(e.extensionAdmission([{...crop(10),at:[0,71,10]}])).toContain('原位补种');
    e.trialSearch.facts=()=>({fresh:true,active:true,participant:true});
    expect(e.extensionAdmission([crop(11)])).toBeNull();
    const plain=new MinecraftWorld({cfg:structuredClone(MINECRAFT_DEFAULTS)}) as any;
    expect(plain.extensionAdmission([crop(11)])).toBeNull();
  });
  it('asks for a current site or both checks and does not use an old plot across identities or connections',()=>{
    const e=farm();
    expect(e.extensionAdmission([crop(10)])).toContain('housing.status');
    e.housing.observe(grant(scope),viewer,Date.now()-601000);
    expect(e.extensionAdmission([crop(10)])).toContain('housing.status');
    e.housing.observe(grant(scope),viewer);
    for(const who of [undefined,{...viewer,worldKey:'minecraft:other'},{...viewer,connection:2},{...viewer,revision:2},{...viewer,ownerUuid:'other'}]){
      e.housingViewer=()=>who;
      expect(e.extensionAdmission([crop(10)])).toContain('未收割');
    }
  });
  it('never substitutes one read, another cell, rejected, expired or spoofed evidence for a matching pair',()=>{
    const e=farm();
    preflight(e,1,'break');
    preflight(e,2,'place',{x:1});
    preflight(e,3,'place',{subjectUuid:'other'});
    expect(e.extensionAdmission([crop(11)])).toContain('未收割');
    preflight(e,4,'place',{allowed:false,status:'deny'});
    expect(e.extensionAdmission([crop(11)])).toContain('拒绝');
    preflight(e,5,'place');
    expect(e.extensionAdmission([crop(11)])).toBeNull();
    e.housing.observe(grant(scope),viewer);
    expect(e.extensionAdmission([crop(11)])).toContain('住宅');
    e.housing.clear();
    expect(e.checks.harvestChecks([0,70,11],viewer,Date.now()+45000)).toEqual({});
    e.housingViewer=()=>({...viewer,connection:2});
    expect(e.extensionAdmission([crop(11)])).toContain('未收割');
  });
  it('honors an explicit break denial even in the residential area, without granting any rights to a neighboring block',()=>{
    const e=farm();
    e.housing.observe(grant(scope),viewer);
    preflight(e,1,'break',{z:10,allowed:false,status:'deny'});
    expect(e.extensionAdmission([crop(10)])).toContain('拒绝');
    expect(e.extensionAdmission([crop(9)])).toBeNull();
  });
  it('defers pending or unknown preflight without caching an unknown answer as an authoritative reply',()=>{
    const e=farm();
    e.housing.observe(grant(scope),viewer);
    const q='/mycli protect place 0 70 10';
    e.checks.submitted(q,viewer);
    expect(e.extensionAdmission([crop(10)])).toContain('尚未返回');
    preflight(e,1,'place',{z:10,allowed:false,status:'unknown'});
    expect(e.extensionAdmission([crop(10)])).toContain('未知');
    expect(e.checks.replay(q,viewer)).toBeUndefined();
    preflight(e,2,'place',{z:10});
    expect(e.extensionAdmission([crop(10)])).toBeNull();
  });
  const sow={sowVersion:1,crop:'minecraft:wheat',seedItem:'minecraft:wheat_seeds',farmId:'farm-1',sowPhase:'after_harvest'};
  it('advertises the crop probe only after a bound capability and never treats a sow result as a break check',()=>{
    const e=farm();
    e.housing.observe(grant(scope),viewer);
    expect(e.extensionAdmission([crop(11)])).not.toContain('protect sow');
    preflight(e,1,'sow',sow);
    expect(e.extensionAdmission([crop(11)])).toContain('protect break');
    preflight(e,2,'break',{sowVersion:1});
    const notice=e.extensionAdmission([crop(11)]);
    expect(notice).toContain('单步 harvest');
    expect(notice).toContain('protect sow wheat 0 70 11 --json');
    expect(notice).toContain('未收割');
    expect(e.extensionAdmission([{...crop(11),block:'potatoes'}])).not.toContain('单步 harvest');
    preflight(e,3,'break',{sowVersion:1,status:'deny',allowed:false});
    expect(e.extensionAdmission([crop(11)])).toContain('拒绝');
    e.checks.clear();
    e.housing.observe(grant({...scope,sowVersion:1}),viewer);
    expect(e.extensionAdmission([crop(11)])).toContain('protect sow wheat');
    e.housingViewer=()=>({...viewer,connection:3});
    expect(e.extensionAdmission([crop(11)])).not.toContain('protect sow');
  });
  it('accepts only a fresh owner, post-cut phase, exact cell, registered crop and matching seed for public replant',()=>{
    const e=farm();
    e.housing.observe(grant(scope),viewer);
    e.bridge.bot={blockAt:()=>({name:'farmland'}),canSeeBlock:()=>true};
    const plant=(item='wheat_seeds',z=11):SkillCall=>({skill:'use',item,at:[0,69,z],face:'up'});
    preflight(e,1,'sow',sow);
    expect(e.extensionAdmission([plant()])).toContain('越出本人');
    const after={...sow,sowPhase:'replant'};
    preflight(e,2,'sow',{...after,seedItem:'minecraft:potato'});
    expect(e.extensionAdmission([plant()])).toContain('越出本人');
    preflight(e,3,'sow',{...after,farmId:''});
    expect(e.extensionAdmission([plant()])).toContain('越出本人');
    preflight(e,4,'sow',{...after,subjectUuid:'other'});
    expect(e.extensionAdmission([plant()])).toContain('越出本人');
    preflight(e,5,'sow',after);
    expect(e.extensionAdmission([plant()])).toBeNull();
    expect(e.extensionAdmission([plant('potato')])).toContain('越出本人');
    expect(e.extensionAdmission([plant('wheat_seeds',12)])).toContain('越出本人');
    expect(e.checks.harvestChecks([0,70,11],viewer,Date.now()+15000).sowing).toBeUndefined();
    expect(e.extensionAdmission([crop(11)])).toContain('不重复收割');
    e.checks.submitted('/mycli protect sow wheat 0 70 11 --json',viewer);
    expect(e.extensionAdmission([plant()])).toContain('越出本人');
  });
  const hoe=(x:number,z:number):SkillCall=>({skill:'use',item:'iron_hoe',at:[x,63,z]});
  const seed=(y:number):SkillCall=>({skill:'use',item:'minecraft:wheat_seeds',at:[0,y,10]});
  it('uses the inclusive soil cell for tilling and the destination above the bed for sowing',()=>{
    const h=new Housing();
    h.observe(grant(),viewer,when);
    const inside=hoe(0,10),outside=hoe(2,11);
    expect(h.cultivationIssue([inside],viewer,()=> 'dirt',when)).toBeNull();
    expect(h.cultivationIssue([inside,outside],viewer,()=> 'grass_block',when)).toContain('第 2 步锄地的土格 [2,63,11]');
    expect(h.cultivationIssue([outside],viewer,()=> 'dirt_path',when)).toContain('不代表宅地内不能耕作');
    expect(h.cultivationIssue([seed(69)],viewer,()=> 'farmland',when)).toBeNull();
    expect(h.cultivationIssue([seed(70)],viewer,()=> 'farmland',when)).toContain('作物格 [0,71,10]');
    expect(h.cultivationIssue([outside],viewer,()=> 'grass_block',when+600_000)).toContain('housing.status');
    expect(h.cultivationIssue([outside],viewer,()=> 'grass_block',when+600_000)).not.toContain('越出本人');
  });
  it('does not infer a denied interaction from unrelated items, hidden blocks, other players or dimensions',()=>{
    const h=new Housing();
    h.observe(grant(),viewer,when);
    const outside=hoe(-1,1);
    for(const who of [undefined,{...viewer,worldKey:'minecraft:other'},{...viewer,revision:2},{...viewer,connection:2},{...viewer,ownerUuid:'other'}]){
      expect(h.cultivationIssue([outside],who,()=>{throw Error('unexpected block read')},when)).toBeNull();
    }
    for(const name of ['composter','chest','lever',undefined])expect(h.cultivationIssue([outside,seed(70)],viewer,()=>name,when)).toBeNull();
    expect(h.cultivationIssue([{skill:'use',item:'bone_meal',at:[0,63,-1]}],viewer,()=> 'dirt',when)).toBeNull();
    h.clear();
    expect(h.cultivationIssue([outside],viewer,()=> 'dirt',when)).toBeNull();
  });
  it('checks only visible farm actions in the optional server pack, outside an active dungeon',()=>{
    const e=new QiandengjiEngine({cfg:structuredClone(MINECRAFT_DEFAULTS)}) as any;
    const vanilla=new MinecraftWorld({cfg:structuredClone(MINECRAFT_DEFAULTS)}) as any;
    const steps=[hoe(5,11)];
    let visible=false;
    e.housingViewer=()=>viewer;
    e.housing.observe(grant(),viewer);
    e.bridge={connected:true,connectionState:{ready:true},bot:{blockAt:()=>({name:'dirt'}),canSeeBlock:()=>visible}};
    expect(e.extensionAdmission(steps)).toBeNull();
    visible=true;
    expect(e.extensionAdmission(steps)).toContain('锄地的土格');
    expect(vanilla.extensionAdmission(steps)).toBeNull();
    e.trialSearch.facts=()=>({fresh:true,active:true,participant:true});
    expect(e.extensionAdmission(steps)).toBeNull();
  });
});

it('a held final verification never presents earlier steps of the refused batch as progress',()=>{
  const e=new QiandengjiEngine({cfg:structuredClone(MINECRAFT_DEFAULTS)}) as any;
  e.circuitAdmission=(command:string)=>command==='/mycli guild verify'?'上次通断没有变化。':null;
  const check={skill:'chat',text:'/mycli guild verify'};
  expect(e.extensionAdmission([{skill:'use',at:[8,65,9]},check])).toContain('整单未执行');
  expect(e.extensionAdmission([check])).not.toContain('前面的施工');
});

it('only suggests sites on the owner’s fresh residential grant and never counts or authorizes lights',()=>{
  const h=new Housing();
  const policy={placementScope:'assigned_plot_or_active_project_or_editable_dungeon',placementAcrossWorlds:true,boundsInclusive:true,
    entrance:{position:[0,65,5],insideBounds:true}};
  h.observe(grant(),viewer,when);
  expect(h.lightPlot(viewer,when)).toBeUndefined();
  h.observe(grant(policy),viewer,when);
  const site=h.lightPlot(viewer,when)!;
  expect(site.allows([1,65,5])).toBe(true);
  expect(site.allows([0,65,5])).toBe(false);
  expect(site.allows([1,71,5])).toBe(false);
  expect(site.allows([13,65,5])).toBe(false);
  for(const other of [{revision:2},{worldKey:'minecraft:world_new'},{connection:10},{ownerUuid:'other'}]){
    expect(h.lightPlot({...viewer,...other},when)).toBeUndefined();
  }
  expect(h.lightPlot(viewer,when+600_000)).toBeUndefined();
  h.observe(grant({...policy,placementScope:'future'}),viewer,when);
  expect(h.lightPlot(viewer,when)).toBeUndefined();
});

it('coalesces lighting reads, drops stale sends and limits only placement hints, never dungeon actions',async()=>{
  const engine=new QiandengjiEngine({cfg:structuredClone(MINECRAFT_DEFAULTS)}) as any;
  let revision=1,allowed=true,need=true;
  engine.housingViewer=()=>({...viewer,revision,at:[8,66,4]});
  engine.bridge={bot:{_client:{state:'play'},blockAt:()=>{throw new Error('passive facts sampled terrain');}}};
  engine.canReadAtSpawn=(cmd:string)=>allowed&&cmd==='mycli housing status';
  engine.rpgProgress={needsStandingLight:()=>need};
  engine.goals=()=>({list:[]});
  const sent:Array<{query:string;stillNeeded:()=>boolean}>=[];
  engine.queryServer=async(args:{query:string},signal:unknown,options:{stillNeeded:()=>boolean})=>{
    sent.push({query:args.query,stillNeeded:options.stillNeeded});
    return {text:'pending'};
  };
  const check=async()=>{engine.checkLightPlot();engine.checkLightPlot();await Promise.resolve();await Promise.resolve();};
  allowed=false;await check();
  allowed=true;need=false;await check();
  expect(sent).toHaveLength(0);
  need=true;
  expect(engine.lightingCue(when)).toContain('housing.status');
  await check();await check();
  expect(sent.map(x=>x.query)).toEqual(['housing.status']);
  expect(sent[0]!.stillNeeded()).toBe(true);
  revision++;
  expect(sent[0]!.stillNeeded()).toBe(false);
  const now=Date.now();
  engine.housing.observe(grant({placementScope:'assigned_plot_or_active_project_or_editable_dungeon',
    placementAcrossWorlds:true,boundsInclusive:true}),engine.housingViewer(),now);
  expect(engine.lightingCue(now)).toContain('上方空格');
  engine.bridge.bot.entity={position:new Vec3(8.5,66,4.5),height:1.8,width:0.6,eyeHeight:1.62};
  engine.bridge.bot.blockAt=(position:Vec3)=>{
    const stone=position.x===9&&position.y===65&&position.z===4;
    return {name:stone?'stone':'air',position,boundingBox:stone?'block':'empty',shapes:stone?[[0,0,0,1,1,1]]:[],getProperties:()=>({})};
  };
  const cue=engine.lightingCue(now,true);
  if('standingLightCandidates' in extension){
    expect(cue).toContain('"on":[{"at":[9,65,4],"face":"up"}]');
    expect(cue).not.toContain('anchors');
  }else expect(cue).toContain('anchors');
  expect(engine.extensionPlacementHintAllowed({x:13,y:65,z:5},'torch')).toBe(false);
  expect(engine.extensionPlacementHintAllowed({x:3,y:65,z:5},'torch')).toBe(true);
  expect(engine.extensionPlacementHintAllowed({x:13,y:65,z:5},'stone')).toBe(true);
  await check();
  expect(sent).toHaveLength(1);
  revision++;
  engine.checkLightPlot();need=false;await Promise.resolve();
  expect(sent).toHaveLength(1);
  expect(engine.lightingCue(now)).toBeUndefined();
});

it('does not turn missing local grant state into a denial of a project or home',()=>{
  const h=new Housing();
  const steps=[{skill:'goto',at:[10,65,11]},{skill:'build',material:'redstone',anchors:[[10,65,12]]}] as SkillCall[];
  const msg=h.admit(steps,viewer,design,when);
  expect(msg).toContain('未受理');
  expect(msg).toContain('缺凭证不等于被拒');
  expect(msg).toContain('移动另下单');
  expect(msg!.indexOf('guild market')).toBeLessThan(msg!.indexOf('housing.status'));
  expect(h.current(viewer,when)).toBeUndefined();
  expect(h.engineering.current(viewer,when)).toBeUndefined();
});
