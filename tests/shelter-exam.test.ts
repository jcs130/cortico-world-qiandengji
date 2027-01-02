import {EventEmitter} from 'node:events';
import {TacticalMinecraftWorld} from 'agent-mc-world/tactics';
import {expect,it,vi} from 'vitest';
import {installWorldIdentity,listBlueprintCatalog,selectBlueprintCatalog} from 'agent-mc-world/extension';
import {MYMC_DEFAULTS} from '../integrations/qiandengji/config.ts';
import {QiandengjiEngine} from '../integrations/qiandengji/engine/world.ts';
import {ShelterExam,choices,examCue,review,roomPlan,roomId} from '../integrations/qiandengji/engine/shelter-exam.ts';
import {inspectShelter} from '../integrations/qiandengji/engine/shelter-plan.ts';
import {attemptScope,RpgProgress} from '../integrations/qiandengji/engine/rpg-progress.ts';
import {TrialSearchState} from '../integrations/qiandengji/engine/trial-search.ts';

const player={ownerUuid:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',worldKey:'minecraft:overworld',revision:2,connection:3};
const definition={id:'shelter_basic',version:'v1',enabled:true,primitive:'contract_record',proofs:['shelter']};
const current={type:'status',scope:'self',schemaVersion:1,subjectUuid:player.ownerUuid,examId:definition.id,gradeIndex:0,
  available:true,runId:'one',state:'active',startedAt:Date.now()-1000,expiresAt:Date.now()+7200000,version:'v1',
  requirements:definition,evaluationPolicy:'direct_result_v1'};
function wire(data:Record<string,unknown>={}){return 'MC_GUILD_EXAM '+JSON.stringify({...current,...data});}
function sheet(){
  const sheet=new ShelterExam();
  sheet.observe(wire(),player,'example');
  return sheet;
}
function engine(){
  const e=new QiandengjiEngine({cfg:structuredClone(MYMC_DEFAULTS) as never});
  Object.assign(e,{housingViewer:()=>player,shelterExam:sheet()});
  return e;
}
function grid(){
  const p=roomPlan()!;
  return p.layers.map(l=>l.map(r=>r.map(i=>p.palette[i])));
}
it('uses the attempt deadline rather than the short card lifetime and refreshes the material plan after a local substitution',()=>{
  const s=new ShelterExam(),now=Date.UTC(2026,1,17,7,5);
  s.observe(wire({startedAt:now-1000,expiresAt:now+1200000}),player,'example',now);
  const c=s.current(player,now)!;
  expect(examCue(c,now)).toContain('15:25:00（北京时间）');
  expect(examCue(c,now+31000)).toBe(examCue(c,now));
  expect(examCue(c,now+600000)).toContain('guild.exam.status');
  const e=engine(),call=(args:Record<string,unknown>)=>e['setBlueprint'](args);
  const key='local-house';
  expect(call({import_template:{id:roomId,key}}).failed).not.toBe(true);
  const before=e['shelterCard']()!.selected!.version;
  const outcome=call({replace_material:{key,replacements:[
    {from:'spruce_log',to:'birch_planks'},{from:'spruce_door',to:'birch_door'},{from:'lantern',to:'torch'}
  ]}});
  expect(outcome.failed,outcome.text).not.toBe(true);
  expect(outcome.text).toContain('净场预检符合');
  const card=e['shelterCard']()!;
  expect(card.selected?.version).not.toBe(before);
  const cue=examCue(card);
  expect(cue).toContain('图 local-house 结构预检符合，优先复用');
  expect(cue).toContain('replace_material');
  expect(cue).toContain('重验并重算');
  expect(cue).not.toMatch(/catalog|已通过|可提交/);
  expect(cue.length).toBeLessThan(145);
});
it('never suggests a new build for a ready attempt, or reports a pass before a confirmed submission',()=>{
  const s=sheet();
  s.observe(wire({canSubmit:true}),player,'example');
  const cue=examCue(s.current(player)!);
  expect(cue).toContain('核对交卷回执');
  expect(cue).not.toMatch(/已通过|catalog|replace_material|先报名/);
});
it('reads the actual status requirements before selection and refuses player-quoted or foreign definitions',()=>{
  const s=new ShelterExam();
  for(const msg of ['<other> '+wire(),wire({subjectUuid:'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'}),wire({scope:'all'}),wire({schemaVersion:2})]){
    s.observe(msg,player,'example');
    expect(s.current(player)).toBeUndefined();
  }
  s.observe(wire(),player,'example');
  expect(s.current(player)).toMatchObject({detail:true,phase:'active'});
  expect(examCue(s.current(player)!)).toContain('catalog');
  s.observe(wire({runId:'two',requirements:undefined,evaluationPolicy:undefined}),player,'example');
  expect(examCue(s.current(player)!)).toContain('guild.exam.info');
  s.observe(wire({type:'definition',...definition,runId:'two',eligibility:'in_progress'}),player,'example');
  expect(s.current(player)?.detail).toBe(true);
  s.observe(wire({type:'status',runId:'two',requirements:{...definition,proofs:['photo']}}),player,'example');
  expect(s.current(player)).toBeUndefined();
});
it('scopes the question to one account, world, visit, connection and live attempt',()=>{
  for(const change of [{ownerUuid:'other'},{worldKey:'minecraft:world_new'},{revision:3},{connection:4}]){
    expect(sheet().current({...player,...change})).toBeUndefined();
  }
  for(const change of [{examId:'other'},{state:'submitted'},{state:'interrupted'},{expiresAt:1},{available:false}]){
    const s=sheet();s.observe(wire(change),player,'example');expect(s.current(player)).toBeUndefined();
  }
  expect(sheet().current(player,Date.now()+600001)).toBeUndefined();
  const s=sheet();s.observe(wire({canSubmit:true}),player,'example');expect(s.current(player)?.phase).toBe('ready');
});
it('offers a separate opt-in plan, never edits the original, and separates proof from design',()=>{
  const original=selectBlueprintCatalog('cozy-cabin')!;
  expect(choices('cabin')).toMatch(/cozy-cabin 缺或待核 完整床、双格门/);
  expect(choices()).toContain(roomId);
  const f=inspectShelter(grid());
  expect(f).toMatchObject({missing:[],cells:15,structural:62});
  expect(review(f)).toContain('31/62');
  expect(selectBlueprintCatalog('cozy-cabin')).toEqual(original);
});
it('does not pool parts from separate rooms or count hidden windows, broken halves, floating thresholds or obstructed doors',()=>{
  for(const [x,y,z,v] of [[2,1,3,'blue_bed[part=head,facing=south]'],[4,2,1,'spruce_door[half=upper,facing=east]'],
    [4,0,0,'air'],[4,1,0,'stone'],[4,1,2,'chest'],[3,0,2,'air'],[1,2,2,'air']] as const){
    const g=grid(); g[y][z][x]=v;expect(inspectShelter(g).missing.length,String([x,y,z])).toBeGreaterThan(0);
  }
  const g=grid().map(l=>l.map(r=>r.map(s=>s.includes('glass')?'stone':s)));
  g[0][0][0]='glass';
  expect(inspectShelter(g).missing).toContain('外窗');
  const other=grid();other[1][0][4]='stone';
  expect(inspectShelter(g.map((l,y)=>l.map((r,z)=>[...r,'air',...other[y][z]]))).missing.length).toBeGreaterThan(0);
  const roof=grid(); for(let h=3;h<roof.length;h++)roof[h][3][4]='air';
  expect(inspectShelter(roof).missing).toContain('全覆盖屋顶');
});
it('executes the real catalog and saves the variant through the public blueprint validator only on explicit import',()=>{
  const e=engine();
  const call=(args:Record<string,unknown>)=>e['setBlueprint'](args);
  const q=call({catalog:{query:'cabin'}});
  expect(q.meta?.blueprintCatalog).toEqual(listBlueprintCatalog({query:'cabin'}));
  expect(q.text).toContain('完整床、双格门');
  const req={import_template:{id:roomId,key:'exam-home'}};
  expect(call({...req,catalog:{}}).failed).toBe(true);
  const out=call(req);
  expect(out.failed,out.text).not.toBe(true);
  expect(out.text).toContain('31/62');
  expect(call(req).failed).toBe(true);
  expect(call({inspect:{key:'exam-home'}}).text).toContain('31/62');
  expect(call({import_template:{id:'cozy-cabin',key:'old'}}).text).toContain('完整床、双格门');
  expect(e['extensionAdmissionNote']([{skill:'build',blueprint:'old'}])).toContain('完整床、双格门');
  e['extensionRespawn']();
  expect(call({catalog:{}}).text).not.toContain(roomId);
  expect(call({import_template:{id:roomId,key:'other'}}).failed).toBe(true);
});
it('surfaces the rubric on the first reply, keeps the selected version in context and retires it on unload or submission',async()=>{
  const e=engine();
  const facts=vi.spyOn(TacticalMinecraftWorld.prototype,'requestFacts').mockReturnValue({text:'body',parts:[],partKeys:[],executionPartKeys:[],snapshotTypes:[]});
  const query=vi.spyOn(TacticalMinecraftWorld.prototype as any,'queryServer').mockResolvedValue({text:'raw',data:{phase:'replied',goal_completed:false}});
  try {
    const actual=await e['queryServer']({query:'guild.exam.status'});
    expect(actual.text).toContain(roomId);
    expect(actual.data?.goal_completed).toBe(false);
    expect(query).toHaveBeenCalledTimes(1);
    e['setBlueprint']({import_template:{id:'cozy-cabin',key:'old'}});
    expect(e.requestFacts()!.text).toContain('图 old 待核或缺 完整床、双格门');
    e['setBlueprint']({unload:'old'});
    expect(e.requestFacts()!.text).not.toContain('图 old');
    e['setBlueprint']({import_template:{id:roomId,key:'new-home'}});
    expect(e.requestFacts()!.text).toContain('图 new-home 结构预检符合');
    e['shelterExam'].observe(wire({state:'submitted'}),player,'example');
    expect(e.requestFacts()!.text).not.toContain('小屋安居');
    expect((await e['queryServer']({query:'guild.exam.status'})).text).toBe('raw');
  } finally {query.mockRestore();facts.mockRestore();}
});
it('allows a read-only preview before signup and prevents carrying the choice to another attempt',()=>{
  const s=new ShelterExam();
  s.observe(wire({type:'definition',...definition,eligibility:'ready',runId:null,startedAt:null,expiresAt:null}),player,'example');
  expect(examCue(s.current(player)!)).toContain('先报名');
  s.observe(wire({result:{newStructuralBlocks:22}}),player,'example');
  expect(examCue(s.current(player)!)).toContain('查缺补漏');
  expect(examCue(s.current(player)!)).not.toContain('catalog');
  s.observe(wire({runId:'next'}),player,'example');
  expect(s.current(player)?.placed).toBeUndefined();
});

function existingRooms(){
  const e=engine();
  for(const key of ['earliest','home-a','home-b','incomplete']){
    const out=e['setBlueprint']({import_template:{id:key==='incomplete'?'cozy-cabin':roomId,key}});
    expect(out.failed,out.text).not.toBe(true);
  }
  e['shelterExam'].clear();
  e['shelterExam'].observe(wire(),player,'example');
  return e;
}
const newRule={untimed:true,timeLimitSeconds:0,expiresAt:undefined,requirements:{...definition,untimed:true,timeLimitSeconds:0,timeout:0}};
const bed={policy:'bed_and_roof_v1',available:true,ready:false,reason:'cover_bed',checks:{bed:true,roof:false},
  bedFoot:{x:-485,y:71,z:-211},bedHead:{x:-484,y:71,z:-211},issue:{x:-485,y:73,z:-211,check:'foot_roof'}};
const filed={...newRule,state:'submitted',reason:'submitted',phase:'complete',practiceProofs:['shelter'],
  missingPracticeProofs:[],missingProofs:[],canSubmit:false,result:{...bed,issue:undefined,reason:'ready',
    actorUuid:player.ownerUuid,runId:current.runId,startedAt:current.startedAt,observedAt:Date.now(),ready:true,
    missingProofs:[],unchecked:[],checks:{bed:true,roof:true},placementProofs:{bed:true,roof:true}}};
const v2='goddess_shelter_v2';
const visualProof={policy:v2,status:'ready',worldUuid:'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
  reviewedAt:current.startedAt+5,sceneSha256:'a'.repeat(64),imageSha256:'b'.repeat(64)};
const fileV2={...filed,purpose:'certificate',result:{...filed.result,policy:v2,visualReview:visualProof}};
it('distinguishes physical work, pending visual review, a filed credential and a promotion',()=>{
  const e=engine(),s=e['shelterExam'],r=new RpgProgress(),trial=new TrialSearchState().facts();
  const goal={kind:'quest',target:'guild.exam.shelter_basic',text:'通过公会考试'};
  const live={...newRule,result:{...bed,policy:v2,visualReview:{policy:v2,status:'cover_bed'}},phase:'awaiting_structure'};
  r.bind(player.worldKey);
  const feed=(a:Record<string,unknown>)=>{
    s.observe(wire(a),player,'example'); r.observe(wire(a),'example',player.ownerUuid);
  };
  feed(live);
  const binding=r.scope(goal,trial);
  expect(binding).toMatch(/^exam:/);
  expect(examCue(s.current(player)!)).toContain('屋顶');
  expect(examCue(s.current(player)!)).not.toContain('只验');
  feed({...live,result:{...live.result,reason:'review_pending',checks:{bed:true,roof:true},
    visualReview:{policy:v2,status:'review_pending'}}});
  expect(examCue(s.current(player)!)).toContain('等待');
  expect(examCue(s.current(player)!)).not.toContain('交卷');
  for(const partial of [{status:'review_pending'},{worldUuid:'broken'},{reviewedAt:1},{reviewedAt:Date.now()+60000},
    {policy:'unknown'},{sceneSha256:'invalid'},{imageSha256:undefined}]){
    feed({...fileV2,result:{...fileV2.result,visualReview:{...visualProof,...partial}}});
    expect(s.current(player)).toBeUndefined();
    expect(r.facts(trial)[0].verified).toBe(false);
  }
  feed(fileV2);
  expect(r.facts(trial)[0].verified).toBe(true);
  expect(s.current(player)?.phase).toBe('filed');
  const stale={...goal,text:'晋级前先完成 shelter_basic 实操考试',plan:{steps:[{state:'pending',do:'回旧床位核验'}]}};
  expect(e['filedRoomRoute'](stale)).toContain('无需重走');
  expect(e['filedRoomRoute']({...stale,plan:{steps:[{state:'pending',do:'执行 /mycli guild exam submit'}]}})).toContain('不重复交卷');
  const command='/mycli guild exam submit';
  expect(e['extensionCommandAdmission'](command)).toContain('未再交卷');
  expect(e['extensionAdmission']([{skill:'chat',text:command}])).toContain('未再交卷');
  expect(e['duplicateRoomSubmission']('/mycli guild exam status')).toBeNull();
  expect(e['duplicateRoomSubmission']('/mycli guild exam submit other')).toBeNull();
  expect(e['filedRoomRoute']({...stale,evidenceScope:'exam:old'})).toBeUndefined();
  expect(e['filedRoomRoute']({...stale,plan:{steps:[{state:'pending',do:'核实段位'}]}})).toBeUndefined();
  expect(r.rejection(goal,'done',trial,undefined,binding)).toBeNull();
  expect(r.rejection({...goal,text:'晋升到下一段位'},'done',trial,undefined,binding)).toContain('晋级');
  expect(s.current({...player,connection:12})).toBeUndefined();
  expect(e['duplicateRoomSubmission'](command)).toBeNull();
});
it('provides opaque route IDs only for current, same-world attempts',()=>{
  const e=engine(),s=e['shelterExam'];
  const runId='39518842-a532-4567-aa1b-ffffff004321';
  const data={...newRule,runId,startedAt:current.startedAt+1,result:{...bed,policy:v2}};
  s.observe(wire(data),player,'example');
  expect(e['extensionRouteIdentifiers']()).toContain(runId);
  Object.assign(e,{housingViewer:()=>({...player,worldKey:'test:other'})});
  expect(e['extensionRouteIdentifiers']()).not.toContain(runId);
  const r=new RpgProgress(); r.bind(player.worldKey);
  r.observe(wire({...data,phase:'awaiting_structure'}),'example',player.ownerUuid);
  const trial=new TrialSearchState().facts(),rows=r.facts(trial);
  expect(r.examContinuity(rows,[])).not.toContain('39518842');
  expect(r.examContinuity(rows,[])).toContain('编号');
  expect(r.brief(rows)).not.toContain('@39518842');
  expect(r.routeIdentifiers(trial)).toContain(runId);
  expect(r.routeIdentifiers(trial,Date.now()+121_000)).not.toContain(runId);
});

it('uses only the verified bed columns for the untimed rubric, avoiding scans and unrelated construction',()=>{
  const e=existingRooms(),s=e['shelterExam'];
  const show=(result:Record<string,unknown>)=>{
    s.observe(wire({...newRule,result}),player,'example');
    return e['shelterCue'](s.current(player)!);
  };
  const outside={x:-484,y:71,z:-203,check:'scan_boundary'};
  s.observe(wire({result:{issue:outside}}),player,'example');
  expect(e['shelterCue'](s.current(player)!)).toContain('扫描边界不是施工坐标');
  expect(show({...bed,reason:'place_complete_bed',unchecked:['roof']})).toContain('屋顶尚未验');
  expect(show(bed)).toContain('再核对屋顶[-485,73,-211]');
  expect(show({...bed,issue:{...outside,check:'foot_roof'}})).not.toContain('-203');
  const cue=show({...bed,reason:'bed_clearance',checks:{bed:false,roof:true},
    issue:{x:-485,y:72,z:-211,check:'bed_clearance'}});
  expect(cue).toContain('本场不限时');
  expect(cue).toContain('净空[-485,72,-211]');
  for(const output of [cue,e['setBlueprint']({inspect:{key:'incomplete'}}).text,
    e['extensionAdmissionNote']([{skill:'build',blueprint:'incomplete'}])]){
    expect(output).toContain('只验床与屋顶');
    expect(output).not.toMatch(/双格门|外窗|截止|六项|31\/62/);
  }
  expect(e['extensionMaterialAlternatives']()).toEqual([]);
  expect(e['extensionMaterialProjects']()).toEqual([]);
  expect(s.current(player,Date.now()+600001)).toBeUndefined();
  for(const change of [{untimed:false},{timeLimitSeconds:400},{expiresAt:1},{result:{policy:'unknown'}},{requirements:definition}]){
    s.observe(wire({...newRule,result:bed,...change}),player,'example');
    expect(s.current(player)).toBeUndefined();
  }
});
it('requires a matched filed certificate to close a shelter attempt and does not turn info into a new exam',()=>{
  const e=existingRooms(),s=e['shelterExam'],r=new RpgProgress(),trial=new TrialSearchState().facts();
  const goal={kind:'quest',target:'guild.exam.shelter_basic',text:'通过公会考试'};
  r.bind(player.worldKey);
  const feed=(a:Record<string,unknown>)=>{
    s.observe(wire(a),player,'example');
    r.observe(wire(a),'example',player.ownerUuid);
  };
  feed({...newRule,result:bed,phase:'awaiting_structure'});
  const scope=r.scope(goal,trial);
  expect(scope).toMatch(/^exam:/);
  for(const bad of [{actorUuid:'other'},{runId:'old'},{startedAt:1},{checks:{bed:true,roof:false}},
    {placementProofs:{bed:false,roof:true}},{unchecked:['roof']},{missingProofs:['bed']}]) {
    feed({...filed,result:{...filed.result,...bad}});
    expect(r.facts(trial)[0].verified).toBe(false);
    expect(s.current(player)).toBeUndefined();
  }
  feed(filed);
  expect(r.facts(trial)[0].verified).toBe(true);
  expect(r.rejection(goal,'done',trial,undefined,scope)).toBeNull();
  expect(r.rejection(goal,'done',trial,undefined,'exam:old')).toContain('场次已变更');
  expect(r.scope(goal,trial)).toBeUndefined();
  feed({type:'definition',...newRule.requirements,eligibility:'ready',runId:null,startedAt:null,expiresAt:null});
  expect(examCue(s.current(player)!)).toContain('证书已入档');
  expect(e['extensionAdmissionNote']([{skill:'build',blueprint:'incomplete'}])).toBeNull();
  expect(e['setBlueprint']({inspect:{key:'incomplete'}}).text).not.toContain('小屋考题');
  feed({examId:'cooperation_basic',runId:'new',startedAt:current.startedAt+1});
  expect(s.current(player)).toBeUndefined();
});
it('prefers at most two exact local keys to another import, including after an occupied key or failed fit',async()=>{
  const e=existingRooms();
  const query=vi.spyOn(TacticalMinecraftWorld.prototype as any,'queryServer').mockResolvedValue({text:'wire',data:{phase:'replied'}});
  try{
    const outputs=[await e['queryServer']({query:'guild.exam.status'}),
      e['setBlueprint']({import_template:{id:roomId,key:'incomplete'}}),
      e['setBlueprint']({inspect:{key:'incomplete'}}),e['setBlueprint']({prep:{key:'incomplete'}})];
    for(const output of outputs){
      expect(output.text).toContain('"home-b"');
      expect(output.text).toContain('"home-a"');
      expect(output.text).toContain('mc_goal.revise');
      expect(output.text).toContain('expectedRevision');
      expect(output.text).toContain('blueprint');
      expect(output.text).not.toContain('earliest');
      expect(output.text).not.toContain('已按 incomplete');
    }
    expect(outputs[0].text).toContain('本场有效');
    expect(outputs[0].text).not.toContain('import_template');
    expect(e['shelterCard']()?.selected).toBeUndefined();
    expect(e['extensionMaterialProjects']()).toEqual([]);
  }finally{query.mockRestore();}
});

const completeSite={key:'incomplete',name:'hut',dimension:player.worldKey,anchor:[-487,70,-219],size:[9,8,7],
  startedAt:current.startedAt+1,updatedAt:Date.now(),pct:100,cursor:28,total:28,doneSteps:28,totalCells:159,matchedCells:159};
const waitingForBed={reason:'place_complete_bed',checks:{bed:false,door:false,window:false},missingProofs:['bed','window','door']};
function finishedShell(){
  const e=existingRooms();
  e['setBlueprint']({unload:'incomplete'});
  const plan=selectBlueprintCatalog('cozy-cabin')!.plan;
  const saved=e['setBlueprint']({save:{...plan,key:'incomplete',
    palette:plan.palette.map(s=>s==='minecraft:glass'?'minecraft:terracotta':s)}});
  expect(saved.failed,saved.text).not.toBe(true);
  return e;
}
it('prioritizes actual completed cells, verified room probes and the existing house in both facts and status',async()=>{
  const e=finishedShell();
  const probes=vi.fn(()=> '床脚[-485,71,-217]，门[-483,71,-219]，外窗[-484,72,-219]');
  Object.assign(e,{roomLayoutHint:probes});
  const sites=vi.spyOn(e['blueprints'],'listBindings').mockReturnValue([completeSite] as never);
  const facts=vi.spyOn(TacticalMinecraftWorld.prototype,'requestFacts').mockReturnValue({text:'body',parts:[],partKeys:[],executionPartKeys:[],snapshotTypes:[]});
  const query=vi.spyOn(TacticalMinecraftWorld.prototype as any,'queryServer').mockResolvedValue({text:'wire',data:{phase:'replied'}});
  try{
    e['shelterExam'].observe(wire({result:waitingForBed}),player,'example');
    for(const text of [e.requestFacts()!.text,(await e['queryServer']({query:'guild.exam.status'})).text,
      e['setBlueprint']({inspect:{key:'incomplete'}}).text]){
      expect(text).toContain('旧图已齐 159/159 格');
      expect(text).toContain('不重建，无需为旧图再补木料');
      expect(text).toContain('床脚[-485,71,-217]');
      expect(text).toContain('避开锚点');
      expect(text).toContain('用 build 补装，勿用 use');
      expect(text.split('[mc_blueprint]')[0]).not.toMatch(/另建|先改图或换图|replace_material|结构参考/);
    }
    expect(probes).toHaveBeenCalledWith('incomplete');
  }finally{sites.mockRestore();facts.mockRestore();query.mockRestore();}
});
it('reserves one choice per missing fixture, honoring held variants, real checks, conflicts and attempt expiry',()=>{
  const e=finishedShell();
  const progress=vi.spyOn(e['blueprints'],'listBindings').mockReturnValue([completeSite] as never);
  const choices=()=>e['extensionMaterialAlternatives']();
  Object.assign(e,{bridge:{bot:{inventory:{items:()=>['blue_bed','white_bed','spruce_door','red_stained_glass_pane']
    .map(name=>({name,count:1}))}}}});
  const observe=(result:Record<string,unknown>)=>e['shelterExam'].observe(wire({result}),player,'example');
  try{
    observe(waitingForBed);
    expect(choices().map(g=>g[0])).toEqual(['white_bed','spruce_door','red_stained_glass_pane']);
    expect(e['shelterCue'](e['shelterCard']()!)).toContain('已有 white_bed');
    expect(choices().flat()).not.toContain('iron_door');
    observe({reason:'room_open_or_over_225_cells',checks:{bed:true,door:false,window:false}});
    expect(e['shelterCue'](e['shelterCard']()!)).toContain('回收移到室内，勿再做床');
    expect(choices().flat().some(id=>id.endsWith('_bed'))).toBe(false);
    observe({checks:{bed:true,door:true,window:false}});
    expect(e['shelterCue'](e['shelterCard']()!)).not.toContain('移到室内');
    expect(choices().map(g=>g[0])).toEqual(['red_stained_glass_pane']);
    observe({checks:{bed:true,door:true,window:true}});
    expect(choices()).toEqual([]);
    progress.mockReturnValue([{...completeSite,key:'home-a'}] as never);
    const fresh=()=>e['shelterExam'].observe(wire({runId:'fresh',result:waitingForBed}),player,'example');
    fresh();
    expect(choices().map(g=>g[0])).toEqual(['white_bed']);
    const scope=attemptScope(player.worldKey,'exam','shelter_basic','fresh');
    e['goals']().list.push({status:'paused',evidenceScope:scope} as never);
    expect(choices()).toEqual([]);
    e['goals']().list.pop();
    for(const sites of [[{...completeSite,matchedCells:null}],[{...completeSite,matchedCells:158}],
      [{...completeSite,startedAt:current.startedAt-1}],[completeSite,{...completeSite,key:'home-a'}]]){
      progress.mockReturnValue(sites as never);
      expect(choices()).toEqual([]);
    }
    progress.mockReturnValue([completeSite] as never);
    expect(choices()).toHaveLength(3);
    e['shelterExam'].observe(wire({runId:'fresh',state:'ready'}),player,'example');
    expect(choices()).toEqual([]);
    fresh();
    e['shelterExam'].observe(wire({runId:'fresh',expiresAt:1}),player,'example');
    expect(choices()).toEqual([]);
  }finally{progress.mockRestore();}
});

it('keeps existing construction on a failed preflight and uses verified slots only when a plan is chosen',()=>{
  const e=existingRooms();
  expect(e['extensionStorageLookupHint']()).toContain('storage.overview → storage.stash');
  e['shelterExam'].observe(wire({result:{newStructuralBlocks:13}}),player,'example');
  const bad=e['setBlueprint']({prep:{key:'incomplete'}});
  expect(bad.failed).not.toBe(true);
  expect(bad.text).toContain('已开工先核现有基底，保留可用部分，改图补缺项，勿叠建');
  expect(bad.text).toContain('home-b');
  expect(bad.text).toContain('只对照缺项');
  expect(bad.text).not.toContain('选一张用');
  expect(e['extensionMaterialProjects']()).toEqual([]);
  Object.assign(e,{reservedGoalMaterials:()=>[{item:'cobblestone',required:10,carried:2,reserved:2}]});
  e['stashMaterials'].terminal({query:'storage.stash',arguments:['1'],phase:'replied',outcomeUnknown:false,
    username:'Agent',sentAtMs:Date.now()-1,endedAt:new Date().toISOString(),reply:{ok:true,data:{
      page:1,source:'personal_stash',complete:true,occupiedOnPage:2,items:[
        {id:'minecraft:cobblestone',slot:7,count:64},{id:'minecraft:cobblestone',slot:8,count:20}]}}},player,'Agent');
  const prep=e['setBlueprint']({prep:{key:'home-a'}});
  expect(prep.text).toContain('cobblestone×84');
  expect(prep.text).toContain('/mycli arena stash take 7 <数量1–64>');
});

it('opts in only on a qualified single-key prep, leaving inspect, catalog, goal slots and later runs alone',()=>{
  const e=existingRooms();
  const call=(args:Record<string,unknown>)=>e['setBlueprint'](args);
  const projects=()=>e['extensionMaterialProjects']();
  const old={slot:2,revision:4,status:'blocked',kind:'quest',target:'guild.exam.shelter_basic',
    text:'公会考试已过期',blueprint:null,evidenceScope:'exam:old',plan:{steps:[]}};
  e['goals']().list.push(structuredClone(old) as never);
  Object.assign(e,{reservedGoalMaterials:()=>projects().length?[{item:'cobblestone',required:10,carried:2,reserved:2}]:[]});
  call({inspect:{key:'home-b'}});
  call({catalog:{query:'cabin'}});
  call({prep:{key:'home-b',targets:[{item:'cobblestone',count:4}]}});
  expect(projects()).toEqual([]);
  const picked=call({prep:{key:'home-a'}});
  expect(picked.text).toContain('小屋安居｜本场截止');
  expect(e['extensionAdmissionNote']([{skill:'build',blueprint:'home-a'}])).toContain('小屋安居｜本场截止');
  expect(picked.text).toContain('已按 home-a 的备料单预留');
  expect(picked.text).toContain('备料不改变目标绑定');
  expect(projects()).toEqual(['home-a']);
  call({inspect:{key:'home-b'}});
  call({prep:{key:'incomplete'}});
  expect(projects()).toEqual(['home-a']);
  expect(e['goals']().list[0]).toEqual(old);
  call({prep:{key:'home-b'}});
  expect(projects()).toEqual(['home-b']);
  e['shelterExam'].observe(wire({state:'ready'}),player,'example');
  expect(projects()).toEqual([]);
  e['shelterExam'].observe(wire({runId:'new'}),player,'example');
  expect(projects()).toEqual([]);
  expect(e['goals']().list[0]).toEqual(old);
});

it('does not override an actual conflicting attempt binding, a paused goal or prior build cursor',()=>{
  const e=existingRooms();
  const id=attemptScope(player.worldKey,'exam','shelter_basic',current.runId);
  const goal={slot:1,text:'公会考试',evidenceScope:id,status:'active',blueprint:'home-a',plan:{steps:[]}};
  e['goals']().list.push(goal as never);
  const prep=(key:string)=>e['setBlueprint']({prep:{key}});
  expect(prep('home-b').text).toContain('冲突');
  expect(e['extensionMaterialProjects']()).toEqual([]);
  prep('home-a');
  expect(e['extensionMaterialProjects']()).toEqual(['home-a']);
  goal.status='paused';
  expect(e['extensionMaterialProjects']()).toEqual([]);
  goal.status='active';
  const binding=vi.spyOn(e['blueprints'],'binding').mockReturnValue({startedAt:current.startedAt-1,cursor:1} as never);
  try{expect(e['canSelectShelter'](e['shelterCard']() as never,'home-a')).toBe(false);}
  finally{binding.mockRestore();}
});

it.each(['fast','delayed','slow status','world change','blocked'] as const)('restores the shelter rubric after a %s login journal without sending actions',async mode=>{
  vi.useFakeTimers();
  const e=new QiandengjiEngine({cfg:structuredClone(MYMC_DEFAULTS) as never}) as any;
  const spawn=vi.spyOn(TacticalMinecraftWorld.prototype as any,'extensionSpawn').mockImplementation(()=>{});
  const emit=vi.spyOn(TacticalMinecraftWorld.prototype as any,'emit').mockImplementation(()=>{});
  const journal='MC_JOURNAL '+JSON.stringify({schemaVersion:1,type:'journal',filter:'all',scope:'self',
    readOnly:true,subjectUuid:player.ownerUuid,groups:['guild','skills'],page:1,pages:2,pageSize:7,items:[
      {itemId:'assessment:shelter_basic',sourceSystem:'assessment',sourceId:'shelter_basic',group:'guild',
        runId:current.runId,state:'active',phase:'awaiting_structure',journalState:'in_progress',
        nextCommand:'/mycli guild exam submit'}]});
  let seq=0;
  const receive=(text:string)=>{
    e.serverQueries.receive(text,e.queryGeneration(),'Agent',++seq);
    e.extensionServerFeedback(text);
  };
  const status='/mycli guild exam status --json';
  const stash='/mycli arena stash list 1';
  const chat=vi.fn((cmd:string)=>{
    if(cmd==='/mycli journal --json'){
      const delayed=mode==='delayed'||mode==='world change';
      setTimeout(()=>receive(journal),delayed?1100:1);
      if(mode==='world change')setTimeout(()=>bot._client.emit('respawn',{worldName:'minecraft:other'}),1500);
    }else if(cmd===status)setTimeout(()=>receive(wire()),mode==='slow status'?1200:50);
    else if(cmd===stash)setTimeout(()=>receive('MC_STASH_SUMMARY occupied=0/54 page=1 pages=10 capacity=540'),1);
  });
  const bot=Object.assign(new EventEmitter(),{username:'Agent',player:{uuid:player.ownerUuid},game:{dimension:'overworld'},
    _client:Object.assign(new EventEmitter(),{state:'play'}),chat});
  const dispose=installWorldIdentity(bot as never);
  e.bridge={bot,connected:true,connectionState:{ready:true}};
  e.connectionGeneration=player.connection;
  e.cfg.serverSafety={commands:{mode:'all',block:mode==='blocked'?[status.slice(1)]:[]}};
  bot._client.emit('login',{worldName:player.worldKey});
  try{
    e.extensionSpawn(bot);
    await vi.advanceTimersByTimeAsync(10000);
    const commands=()=>chat.mock.calls.map(([cmd])=>cmd).filter(cmd=>/exam|stash/.test(cmd));
    if(mode==='world change'||mode==='blocked'){
      expect(commands()).toEqual([]);
      if(mode==='blocked'){
        expect(e.setBlueprint({inspect:{key:'hut'}}).text).toContain('待 guild.exam.status 核实');
        expect(e.extensionAdmissionNote([{skill:'build',blueprint:'hut'}])).toContain('先保留基底');
      }
      return;
    }
    expect(commands()).toEqual([status,stash]);
    expect(e.shelterCard()?.run).toBe(current.runId);
    expect(e.setBlueprint({import_template:{key:'hut',id:'cozy-cabin'}}).failed).not.toBe(true);
    for(const op of ['prep','inspect'])expect(e.setBlueprint({[op]:{key:'hut'}}).text).toContain('本场有效');
    expect(e.extensionAdmissionNote([{skill:'build',blueprint:'hut'}])).toContain('完整床');
    expect(e.extensionMaterialProjects()).toEqual([]);
    e.extensionSpawn(bot);
    await vi.advanceTimersByTimeAsync(10000);
    expect(commands()).toEqual([status,stash]);
  }finally{e.serverQueries.reset('done');spawn.mockRestore();emit.mockRestore();dispose();vi.useRealTimers();}
});

it('reads one background page before selection and ignores an old attempt terminal without suppressing explicit page two',async()=>{
  vi.useFakeTimers();
  const e=engine() as any;
  const chat=vi.fn();
  const bot={username:'Agent',_client:{state:'play'},player:{uuid:player.ownerUuid},game:{dimension:'overworld'},chat};
  e.bridge={bot,connected:true,connectionState:{ready:true}};
  e.connectionGeneration=player.connection;
  e.cfg.serverSafety={commands:{mode:'all'}};
  const emit=vi.spyOn(TacticalMinecraftWorld.prototype as any,'emit').mockImplementation(()=>{});
  const receive=(text:string,seq:number)=>e.serverQueries.receive(text,e.queryGeneration(),'Agent',seq);
  const page=(n:number,seq:number)=>{
    expect(receive(`MC_STASH slot=${(n-1)*54+1} id=minecraft:cobblestone count=64 name=- enchants=-`,seq)).toBe(true);
    expect(receive(`MC_STASH_SUMMARY occupied=1/54 page=${n} pages=10 capacity=540`,seq+1)).toBe(true);
  };
  try{
    e.extensionServerFeedback(wire());
    e.extensionServerFeedback(wire());
    await vi.advanceTimersByTimeAsync(10);
    expect(chat.mock.calls).toEqual([['/mycli arena stash list 1']]);
    expect(e.extensionMaterialProjects()).toEqual([]);
    e.extensionServerFeedback(wire({runId:'new',startedAt:current.startedAt+1}));
    page(1,1);
    expect(e.extensionMaterialStock()).toEqual([]);
    await vi.advanceTimersByTimeAsync(5020);
    expect(chat.mock.calls).toEqual([['/mycli arena stash list 1'],['/mycli arena stash list 1']]);
    page(1,3);
    expect(e.extensionMaterialStock()).toMatchObject([{item:'cobblestone',count:64}]);
    expect(emit.mock.calls.some(call=>String(call[1]).includes('MC_STASH'))).toBe(false);
    e.extensionServerFeedback(wire({runId:'new',startedAt:current.startedAt+1,state:'ready'}));
    expect(e.extensionMaterialStock()).toEqual([]);
    const explicit=e.queryServer({query:'storage.stash',arguments:['2']});
    page(2,5);
    expect((await explicit).data.phase).toBe('replied');
    expect(e.extensionMaterialStock()).toMatchObject([{source:expect.stringContaining('第2页')}]);
  }finally{e.serverQueries.reset('done');emit.mockRestore();vi.useRealTimers();}
});

const bedHere={x:20,y:63,z:10},bedOther={...bedHere,x:21};
const firstCover={...bedHere,y:66},lastCover={...bedOther,y:66};
const roofGap={policy:v2,reason:'roof_placement_unverified',ready:false,available:true,
  checks:{bed:true,roof:true},placementProofs:{bed:true,roof:false},missingProofs:['roof_placement'],unchecked:[],
  bedFoot:bedHere,bedHead:bedOther,footCover:firstCover,headCover:lastCover,
  issue:{...firstCover,check:'roof',observed:'solid'},visualReview:{policy:v2,status:'roof_placement_unverified'}};
const absent={policy:v2,ready:false,available:true,reason:'place_complete_bed',
  checks:{bed:false,roof:false},missingProofs:['bed'],unchecked:['roof']};
function placementFeed(s:ShelterExam,result:unknown,patch:Record<string,unknown>={},now=Date.now()){
  s.observe(wire({...newRule,phase:'awaiting_structure',canSubmit:false,result,...patch}),player,'example',now);
  const card=s.current(player,now);
  return card&&examCue(card,now);
}
it('separates both physical columns from personal placement and only suggests an unverified inner cell',()=>{
  const s=new ShelterExam();
  const both=placementFeed(s,{...roofGap,reason:'bed_placement_unverified',visualReview:undefined,
    placementProofs:{bed:false,roof:false},missingProofs:['roof_placement','bed_placement'],
    issue:{...bedHere,check:'bed',observed:'bed'}});
  expect(both).toContain('床、屋顶放置凭证');
  expect(both).not.toContain('内侧');
  const cue=placementFeed(s,roofGap);
  expect(cue).toContain('缺本人屋顶放置凭证');
  expect(cue).toContain('现场为空');
  expect(cue).toContain('内侧 [20,65,10]');
  expect(cue).toContain('勿叠放或拆屋');
  expect(cue).not.toMatch(/20,66,10|21,65,10|已通过/);
  expect(s.current(player)?.phase).toBe('active');
  expect(placementFeed(s,{...roofGap,issue:{...roofGap.issue,...lastCover}})).toContain('[21,65,10]');
  expect(placementFeed(s,{...roofGap,issue:{...roofGap.issue,y:65},footCover:{...firstCover,y:65}})).toContain('无加层余地');
});
it('requires consistent actor, attempt, policy, evidence and geometry before suggesting a cell',()=>{
  for(const patch of [{actorUuid:visualProof.worldUuid},{runId:'another'},{policy:bed.policy},
    {unchecked:['roof']},{checks:{bed:true,roof:false}},{missingProofs:['bed_placement']},{missingProofs:['roof_placement','roof_placement']},
    {placementProofs:{roof:false}}, {worldKey:'other'}, {ready:true}, {headCover:{...lastCover,y:64}},
    {bedHead:{...bedOther,z:9}},{issue:{...roofGap.issue,y:65}},{footCover:{...firstCover,x:0}},
    {issue:{...roofGap.issue,observed:'air'}},{observedAt:current.startedAt-1},
    {visualReview:{policy:v2,status:'ready'}}]){
    const s=new ShelterExam();
    const text=placementFeed(s,{...roofGap,...patch});
    expect(text??'').not.toContain('内侧');
    expect(s.current(player)?.gap).toBeUndefined();
  }
  expect(placementFeed(new ShelterExam(),roofGap,{subjectUuid:visualProof.worldUuid})).toBeUndefined();
  const s=new ShelterExam();
  placementFeed(s,roofGap);
  expect(placementFeed(s,{...roofGap,visualReview:{policy:v2,status:'review_pending'}})).toContain('等待服务端');
  expect(placementFeed(s,fileV2.result,fileV2)).toContain('证书已入档');
  expect(placementFeed(s,roofGap)).not.toContain('内侧');
});
it('keeps only the last diagnosis off site and never refreshes its age or attaches it to another run or world',()=>{
  const now=Date.now(),s=new ShelterExam();
  placementFeed(s,roofGap,{},now);
  const note=placementFeed(s,absent,{},now+2000);
  expect(note).toContain('上次床旁还缺本人屋顶放置凭证');
  expect(note).not.toContain('20,65,10');
  expect(placementFeed(s,absent,{},now+590000)).toContain('上次床旁');
  expect(placementFeed(s,absent,{},now+600001)).not.toContain('上次床旁');
  placementFeed(s,roofGap,{},now+601000);
  expect(placementFeed(s,absent,{runId:'two',startedAt:now+601100},now+602000)).not.toContain('上次床旁');
  const t=new ShelterExam();
  placementFeed(t,roofGap,{},now);
  expect(t.current({...player,worldKey:'another'},now)).toBeUndefined();
  expect(placementFeed(t,absent,{},now+5000)).not.toContain('上次床旁');
});
