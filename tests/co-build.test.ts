import {expect,it} from 'vitest';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {CoBuild,type CoopPort} from '../integrations/qiandengji/engine/co-build.ts';
import {MymcWorld} from '../integrations/qiandengji/world.ts';
import {MYMC_DEFAULTS} from '../integrations/qiandengji/config.ts';
import {QiandengjiEngine,SERVER_TOOLS} from '../integrations/qiandengji/engine/world.ts';

const scope='fixture',world='minecraft:fixture';
const owner='00000000-0000-4000-8000-000000000001';
const other='00000000-0000-4000-8000-000000000002';
const plan={action:'plan',blueprint:'hut',at:[1,62,5],chest:[3,62,8]};
function setup(dir?:string){
 const book=new CoBuild(dir,scope,world,owner);
 const port:CoopPort={
  player:name=>name==='peer'?other:undefined,
  design:id=>id==='hut'?{version:'one',anchor:plan.at}:undefined,
  inventory:()=>({at:1200,items:{stone:2}}),
  survey:()=> '蓝图「hut」对上 6/6 格,绑定原点 (1, 62, 5),整张图都到位了',
 };
 const project=book.run(plan,port,1000).data!.project;
 const run=(action:string,args:Record<string,unknown>={},now=1800)=>book.run({action,project,...args},port,now);
 const invite=(role:string)=>{
   const result=run('invite',{role,player:'peer'},1100);
   return (result.data!.peers as {respond:string}[])[0].respond.split(' ')[1];
 };
 const reply=(chatBody:string,overrides:Record<string,unknown>={})=>book.chat({
   messageId:'id-'+chatBody,identityEvidence:'packet-sender',senderUuid:other,uname:'peer',channel:'private',chatBody,...overrides
 },1900,()=>true);
 return {book,port,run,project,invite,reply};
}
it('exposes an independent local project ledger, refuses invented chat, stale plans and mismatched site bindings',()=>{
 expect(SERVER_TOOLS.find(t=>t.name==='mc_co_build')).toMatchObject({bodyControl:'independent'});
 const {book,port,run}=setup();
 expect(run('invite',{player:'peer',role:'builder',accepted:true}).failed).toBe(true);
 expect(run('close',{project:'anything'}).failed).toBe(true);
 expect(book.run({...plan,chest:[40,60,5]},port).failed).toBe(true);
 port.design=()=>({anchor:[2,62,5],version:'one'});
 expect(run('inspect').failed).toBe(true);
 port.design=()=>({anchor:plan.at,version:'two'});
 expect(run('inspect').failed).toBe(true);
});
it('checks single-cell authority without granting blanket land rights',()=>{
 const {book,run}=setup();
 const cell={action:'place',status:'deny',world,x:1,y:62,z:5};
 book.observe('MC_LAND_ACCESS '+JSON.stringify({...cell,z:6}),1100);
 expect(run('status').data?.anchorOnly).toBe('unknown');
 book.observe('MC_LAND_ACCESS '+JSON.stringify(cell),1150);
 expect(run('status').data?.anchorOnly).toBe('deny');
 expect(run('status',{},40000).data?.anchorOnly).toBe('unknown');
});
it('requires consistent placement permission and also accepts native protection payloads for the exact site',()=>{
 const {book,run}=setup();
 const cell={action:'place',status:'allow_likely',world,x:1,y:62,z:5};
 const status=()=>run('status').data?.anchorOnly;
 const feed=(fields:Record<string,unknown>)=>book.observe('MC_LAND_ACCESS '+JSON.stringify({...cell,...fields}),1200);
 feed({allowed:true});
 expect(status()).toBe('allow_likely');
 feed({allowed:false});
 expect(status()).toBe('unknown');
 feed({});
 expect(status()).toBe('unknown');
 feed({status:'deny',allowed:true});
 expect(status()).toBe('unknown');
 const wire=(fields:Record<string,unknown>={})=>Buffer.from(JSON.stringify({...cell,...fields}));
 book.observePayload('other:protection',wire(),1250);
 book.observePayload('mcagent:protection',wire({world:'minecraft:other'}),1250);
 book.observePayload('mcagent:protection',wire({action:'break'}),1250);
 expect(status()).toBe('unknown');
 book.observePayload('mcagent:protection',wire(),1300);
 expect(status()).toBe('allow_likely');
 book.observePayload('mcagent:protection',wire({allowed:false}),1400);
 expect(status()).toBe('unknown');
 book.observe('MC_PROTECT '+JSON.stringify({...cell,status:'deny'}),1500);
 expect(status()).toBe('deny');
});
it('requires packet UUID, nonce, acceptance, review and separate consent before credit; withdrawal revokes it',()=>{
 const {run,invite,reply}=setup(),nonce=invite('reviewer');
 const msg='同意共建 '+nonce;
 for(const spoof of [{senderUuid:owner},{identityEvidence:'alias'},{sourceWorld:'else'},{messageId:''},{address:'other'},
    {identityEvidence:'qiandengji-maids/v1'},{identityEvidence:'player-list-format'},{utteranceId:'voice'}])reply(msg,spoof);
 reply('我不同意共建 '+nonce);
 expect(run('status').data?.peers).toMatchObject([{accepted:false}]);
 reply(msg);
 expect(run('status').data?.peers).toMatchObject([{accepted:true}]);
 const token=(run('inspect').data!.inspection as {challenge:string}).challenge;
 reply('验收通过 '+token);
 expect(run('credit').data?.signed).toEqual([]);
 reply('同意署名 '+nonce);
 expect(run('credit').data?.signed).toEqual(['peer 复核']);
 reply('撤回署名 '+nonce);
 expect(run('status').data?.signed).toBeUndefined();
 reply('退出共建 '+nonce);
 expect(run('close').data?.closed).toBeUndefined();
});
it('rejects a failed final air/unknown check even after an accepted review',()=>{
 const {run,invite,reply,port}=setup(),nonce=invite('reviewer');
 reply('同意共建 '+nonce);
 const token=(run('inspect').data!.inspection as {challenge:string}).challenge;
 reply('验收通过 '+token);
 reply('同意署名 '+nonce);
 run('credit');
 port.survey=()=> '蓝图「hut」对上 6/6 格,绑定原点 (1, 62, 5);尚未通过完整核验;2 格未观察';
 expect(run('close').data).toMatchObject({inspection:{ok:false},peers:[{accepted:true}]});
 expect(run('status').data?.closed).toBeUndefined();
});
it('requires exact world, actor, chest, item and observed stock delta before attributing public supplies',()=>{
 const {book,run,invite,reply,port}=setup(),nonce=invite('supplier');
 reply('同意共建 '+nonce);reply('同意署名 '+nonce);
 run('supply');
 const event={schemaVersion:1,type:'guild_chest_access',action:'deposit',world,x:3,y:62,z:8,actorUuid:other,actorName:'peer',
   deposited:[{material:'minecraft:stone',quantity:8}]};
 book.observe('MC_GUILD_CHEST_EVENT '+JSON.stringify({...event,x:0}),2000);
 port.inventory=()=>({at:2250,items:{stone:10}});
 expect(run('supply',{},2300).data?.latestNet).toMatchObject({delta:{stone:8}});
 expect(run('credit',{},2400).data?.signed).toEqual([]);
 book.observe('MC_GUILD_CHEST_EVENT '+JSON.stringify(event),2500);
 port.inventory=()=>({at:2700,items:{stone:18}});
 run('supply',{},2800);
 expect(run('credit',{},2900).data?.signed).toEqual(['peer 供料 stone×8']);
 expect(run('supply',{},3000).text).toContain('不重复');
});
it('resumes only the exact scope after restart and requires an independent participant for archival',()=>{
 const dir=mkdtempSync(join(tmpdir(),'co-build-'));
 try{
  const {run,invite,reply,project}=setup(dir),nonce=invite('reviewer');
  expect(new CoBuild(dir,'different',world,owner).brief()).toBeUndefined();
  expect(new CoBuild(dir,scope,world,other).brief()).toBeUndefined();
  expect(new CoBuild(dir,scope,'other',owner).brief()).toBeUndefined();
  expect(new CoBuild(dir,scope,world,owner).brief()?.project).toBe(project);
  expect(run('close').data?.closed).toBeUndefined();
  reply('同意共建 '+nonce);
  const token=(run('inspect').data!.inspection as {challenge:string}).challenge;
  reply('验收通过 '+token);run('credit');
  expect(run('close').data?.closed).toBe('archived');
  expect(new CoBuild(dir,scope,world,owner).brief()).toBeUndefined();
 }finally{rmSync(dir,{recursive:true,force:true});}
});
it('mounts through the real engine and mapped world without sending a chat or changing a block',async()=>{
 const engine=new QiandengjiEngine({cfg:structuredClone(MYMC_DEFAULTS) as never});
 const world=new MymcWorld({cfg:structuredClone(MYMC_DEFAULTS)},engine as never);
 const tool=world.tools().find(x=>x.name==='mymc_co_build')!;
 expect(tool).toBeDefined();
 expect(await tool.handler({action:'status'},{role:'main',log:{} as never})).toMatchObject({failed:true});
});
it('rejects a stale review and a survey from a different blueprint or anchor',()=>{
 const {book,port,run,invite,reply}=setup(),key=invite('reviewer');
 reply('同意共建 '+key);reply('同意署名 '+key);
 port.survey=()=> '蓝图「other」对上 6/6 格,绑定原点 (1, 62, 5),整张图都到位了';
 expect(run('inspect').data?.inspection).toMatchObject({ok:false});
 port.survey=()=> '蓝图「hut」对上 6/6 格,绑定原点 (2, 62, 5),整张图都到位了';
 expect(run('inspect').data?.inspection).toMatchObject({ok:false});
 port.survey=()=> '蓝图「hut」对上 6/6 格,绑定原点 (1, 62, 5),整张图都到位了';
 const token=(run('inspect').data!.inspection as {challenge:string}).challenge;
 book.chat({messageId:'remote',identityEvidence:'packet-sender',senderUuid:other,uname:'peer',channel:'private',
    chatBody:'验收通过 '+token},2200,()=>false);
 expect(run('credit',{},2500).data?.signed).toEqual([]);
 reply('验收通过 '+token);
 expect(run('credit',{},410000).data?.signed).toEqual([]);
});

it('tracks a current read-only protection reply for the exact anchor only',()=>{
 const {book,run}=setup();
 const cell={action:'place',status:'allow_likely',world,x:1,y:62,z:5,
   schemaVersion:1,readOnly:true,allowed:true,observedAt:1200};
 const report=(patch:object)=>book.observe('MC_PROTECTION '+JSON.stringify({...cell,...patch}),1200);
 for(const patch of [{x:2},{action:'break'},{readOnly:false},{observedAt:-9000},{world:'minecraft:other'}]){
   report(patch);
   expect(run('status').data?.anchorOnly).toBe('unknown');
 }
 report({});
 expect(run('status').data?.anchorOnly).toBe('allow_likely');
 expect(run('status',{},40000).data?.anchorOnly).toBe('unknown');
});
