import { expect, it, vi } from 'vitest';
import { TacticalMinecraftWorld } from 'agent-mc-world/tactics';
import { MYMC_DEFAULTS } from '../integrations/qiandengji/config.ts';
import { AdventureGatherings } from '../integrations/qiandengji/engine/adventure-gatherings.ts';
import { QiandengjiEngine } from '../integrations/qiandengji/engine/world.ts';

const self = 'self-fixture';
const row = { id:'qd-ruins-gather', name:'遗迹远征', eventId:'qd-ruins-gather:5000', expiresAt:5000,
  remainingSeconds:4, progressMeaning:'event_time_remaining', isTaskProgress:false, participationAutomatic:false,
  nextCommand:'/mycli dungeon list', type:'adventure_gathering', recipient:self, requiresDecision:true };
const line = (edits = {}) => 'MC_COACH ' + JSON.stringify({...row, ...edits});
it('retains each addressed, unexpired native gathering once, without extending its deadline on replay', () => {
  const notices = new AdventureGatherings();
  for (const edits of [{recipient:'other'},{type:'adventure_hint'},{eventId:'old'},{participationAutomatic:true},{isTaskProgress:true}]) {
    notices.observe(line(edits),self,1000);
  }
  expect(notices.current(1000)).toEqual([]);
  notices.observe(line(),self,1000);
  notices.observe(line({remainingSeconds:999}),self,4900);
  expect(notices.current(4900)).toHaveLength(1);
  expect(notices.current(5000)).toEqual([]);
  notices.observe(line(),self,5001);
  expect(notices.current(5001)).toEqual([]);
});
it('keeps optional gatherings out of an active trial and offers the same actual event when planning resumes', () => {
  const clock=vi.spyOn(Date,'now').mockReturnValue(1000);
  const base=vi.spyOn(TacticalMinecraftWorld.prototype,'requestFacts').mockReturnValue({
    text:'body',parts:[],snapshotTypes:[],decision:{sampledAtMs:1000,state:{ready:true}}});
  try {
    const engine=new QiandengjiEngine({cfg:structuredClone(MYMC_DEFAULTS) as never});
    (engine as any).bridge = {bot:{username:'ag_fixture',player:{uuid:self}}};
    (engine as any).extensionServerFeedback(line());
    const trial=vi.spyOn((engine as any).trialSearch,'facts').mockReturnValue({fresh:true,participant:true});
    expect(engine.requestFacts()?.decision?.state?.adventureGatherings).toBeUndefined();
    trial.mockReturnValue({fresh:true,participant:false});
    expect(engine.requestFacts()?.decision?.state?.adventureGatherings).toMatchObject([{eventId:row.eventId,nextCommand:row.nextCommand}]);
    clock.mockReturnValue(5000);
    expect(engine.requestFacts()?.decision?.state?.adventureGatherings).toBeUndefined();
  } finally { base.mockRestore(); clock.mockRestore(); }
});

const player='fixture', actor={ownerUuid:'fixture-id',revision:1,connection:7,worldKey:'minecraft:overworld'};
const take='/mycli photo take';
const photo=(edits={})=>'MC_PHOTO '+JSON.stringify({recipient:player,ready:false,cooldownSeconds:0,status:'denied',...edits});
const gather=()=>line({id:'qd-explorers-gather',eventId:'qd-explorers-gather:601000',expiresAt:601000});

it('does not treat quoted text, other recipients, job status or cooldown alone as camera unavailability',()=>{
  const g=new AdventureGatherings();
  for (const s of [photo({recipient:'other'}),'user: '+photo(),'MC_PHOTO {',photo({ready:undefined}),
    photo({ready:'false'}),photo({cooldownSeconds:4}),photo({status:'queued'}),photo({status:'stopped',ready:true})])
    g.photoFeedback(s,actor,player,1000);
  g.photoFeedback(photo(),undefined,player,1000);
  expect(g.admission(take,actor,player,1200)).toBeUndefined();
});

it('leaves exploration and status available, bounded to one actor and connection without extending on replay',()=>{
  const g=new AdventureGatherings();
  g.observe(gather(),self,1000);
  g.photoFeedback(photo(),actor,player,3000);
  g.photoFeedback(photo({status:'stopped'}),actor,player,590000);
  expect(g.admission(' /MYCLI  Photo TAKE ',actor,player,600999)).toContain('继续探路');
  expect(g.admission(take,actor,player,601000)).toBeUndefined();
  for(const cmd of ['/mycli photo status','/mycli photo menu','/mycli photo album','/mycli waypoint list',
    '/mycli goto personal:ridge','/msg player /mycli photo take','/mycli photo takeout'])
    expect(g.admission(cmd,actor,player,6000)).toBeUndefined();
  for(const delta of [{ownerUuid:'other'},{worldKey:'minecraft:world_new'},{revision:2},{connection:8}])
    expect(g.admission(take,{...actor,...delta},player,6000)).toBeUndefined();
  expect(g.admission(take,actor,'newuser',6000)).toBeUndefined();
  expect(g.admission(take,actor,player,2000)).toBeUndefined();
});

it('reopens on positive capability or stale evidence without requiring an active gathering',()=>{
  const g=new AdventureGatherings();
  g.photoFeedback(photo(),actor,player,3000);
  expect(g.admission(take,actor,player,122999)).toContain('未提交');
  expect(g.admission(take,actor,player,123000)).toBeUndefined();
  g.photoFeedback(photo({status:'stopped'}),actor,player,130000);
  g.photoFeedback(photo({status:'ok',ready:true,recipient:'another'}),actor,player,131000);
  expect(g.admission(take,actor,player,132000)).toContain('未提交');
  g.photoFeedback(photo({status:'ok',ready:true}),actor,player,133000);
  expect(g.admission(take,actor,player,134000)).toBeUndefined();
});

it('projects the fallback for the native event and covers single-command and batched admissions',()=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(5000);
  const base=vi.spyOn(TacticalMinecraftWorld.prototype,'requestFacts').mockReturnValue({
    text:'body',parts:[],snapshotTypes:[],decision:{sampledAtMs:5000,state:{ready:true}}});
  try {
    const engine=new QiandengjiEngine({cfg:structuredClone(MYMC_DEFAULTS) as never}) as any;
    engine.bridge={bot:{username:player,player:{uuid:self}}};
    engine.housingViewer=()=>actor;
    engine.extensionServerFeedback(gather());
    engine.extensionServerFeedback(photo());
    expect(engine.extensionCommandAdmission(take)).toContain('未提交拍摄');
    expect(engine.extensionAdmission([{skill:'chat',text:take}])).toContain('未提交拍摄');
    expect(engine.requestFacts().decision.state.gatheringCamera?.lastReady).toBe(false);
    expect(engine.requestFacts().parts.find((p:any)=>p.key==='adventureGatherings').text).toContain('不计作服务端照片');
    engine.extensionServerFeedback(photo({ready:true,status:'ok'}));
    expect(engine.requestFacts().decision.state.gatheringCamera).toBeUndefined();
  } finally {base.mockRestore();clock.mockRestore();}
});
