import {TacticalMinecraftWorld} from 'agent-mc-world/tactics';
import {expect,it,vi} from 'vitest';
import {listBlueprintCatalog,selectBlueprintCatalog} from 'agent-mc-world/extension';
import {MYMC_DEFAULTS} from '../integrations/qiandengji/config.ts';
import {QiandengjiEngine} from '../integrations/qiandengji/engine/world.ts';
import {ShelterExam,choices,examCue,review,roomPlan,roomId} from '../integrations/qiandengji/engine/shelter-exam.ts';
import {inspectShelter} from '../integrations/qiandengji/engine/shelter-plan.ts';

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
