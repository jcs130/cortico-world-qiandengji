import { expect,it } from 'vitest';
import { mkdtempSync,rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { RpgProgress } from '../integrations/qiandengji/engine/rpg-progress.ts';
import { TrialSearchState } from '../integrations/qiandengji/engine/trial-search.ts';
import { GuildProgress } from '../integrations/qiandengji/guild-progress.ts';
const uuid='00000000-0000-4000-8000-000000000002';
const none=new TrialSearchState().facts();
const task={schemaVersion:1,kind:'task_transition',scope:'self',subjectUuid:uuid,sessionId:'s',sequence:3,
 sourceSystem:'contract',sourceId:'repair',runId:'first',state:'active',durableConfirmed:true,observedAt:1200};
const exam={schemaVersion:1,type:'status',scope:'self',subjectUuid:uuid,examId:'shelter_basic',
  state:'submitted',runId:'exam1',expiresAt:3000,gradeIndex:1,available:true,nextCommand:'/mycli guild exam status'};
function create(){const r=new RpgProgress();r.bind('minecraft:overworld');return r;}
it('rejects stale, expired, quoted or mismatched evidence and distinguishes submission from exam acceptance',()=>{
 const r=create(),goal={text:'通过公会考试 shelter_basic'};
 const line=(v={})=>'MC_GUILD_EXAM '+JSON.stringify({...exam,...v});
 r.observe(line({subjectUuid:'else'}),'me',uuid,1000);
 r.observe('[chat] '+line(),'me',uuid,1000);
 r.observe(line({worldKey:'minecraft:else'}),'me',uuid,1000);
 expect(r.facts(none,1000)).toEqual([]);
 r.observe(line(),'me',uuid,1100);
 const binding=r.scope(goal,none,1100);
 expect(r.rejection(goal,'done',none,undefined,binding,1200)).toContain('submitted');
 expect(r.facts(none,3001)[0]).toMatchObject({phase:'expired',next:'guild.exam.status',verified:false});
 r.observe(line({state:'passed',runId:'exam2'}),'me',uuid,2000);
 expect(r.rejection(goal,'done',none,undefined,binding,2050)).toContain('场次已变更');
 expect(r.rejection(goal,'done',none,undefined,undefined,2050)).toBeNull();
 expect(r.facts(none,200000)).toEqual([]);
});
it('ties a durable task result to subject, exact run and sequence, clearing when leaving a world',()=>{
 const r=create(),goal={kind:'contract',target:'repair',text:'交付公会委托'};
 const feed=(v={})=>r.observe('MC_TASK_STATE '+JSON.stringify({...task,...v}),'me',uuid,1500);
 feed();feed({state:'completed',sequence:2});feed({durableConfirmed:false,state:'completed',sequence:4});
 expect(r.rejection(goal,'done',none,undefined,undefined,1700)).toContain('active');
 feed({state:'completed',sequence:4});
 expect(r.rejection(goal,'done',none,undefined,undefined,1800)).toBeNull();
 expect(r.rejection({...goal,text:'领取奖励'},'done',none,undefined,undefined,1800)).toContain('未确认奖励');
 r.bind('minecraft:another');expect(r.facts(none,1800)).toEqual([]);
});
it('does not upgrade a single layer or failed run to cleared, nor resurrect a terminal run',()=>{
 const s=new TrialSearchState(),r=create();
 const m={recipient:'me',schemaVersion:1,activityType:'trial_tower',run:'r',active:true,participant:true,floor:6,maxFloor:15,revision:3,remainingMobs:1};
 const state='MC_TRIAL_STATE '+JSON.stringify(m);
 s.observe(state,'me',1000);
 const g={text:'试炼塔到第6层'};
 expect(r.rejection(g,'done',s.facts(1001),undefined,undefined,1001)).toBeNull();
 expect(r.rejection({text:'试炼塔到第7层'},'done',s.facts(1001),undefined,undefined,1001)).toContain('目标层');
 const result={...m,revision:4,status:'cancelled',outcome:'failed',reason:'party_defeated'};
 s.observe('MC_TRIAL_RESULT '+JSON.stringify(result),'me',1002);
 s.observe('MC_TRIAL_STATE '+JSON.stringify({...m,revision:5}),'me',1003);
 expect(s.facts(1004)).toMatchObject({active:false,terminal:{outcome:'failed'}});
 expect(r.rejection(g,'done',s.facts(1004),undefined,undefined,1004)).toContain('failed');
});
it('scopes commission observations by server, account and native world without relabeling legacy data',()=>{
 const dir=mkdtempSync(join(tmpdir(),'guild-scope-'));
 try{
 const g=new GuildProgress('srv:me',dir,true);
 g.bind('abc');g.observe('[MC 系统] 已接公会委托：巡逻。',new Date(Date.now()-121000).toISOString());
 expect(g.facts()).toContain('过期');
 g.observe('[MC 系统] 已接公会委托：调查。',new Date().toISOString());
 g.bind('def');expect(g.facts()).toBe('');
 g.bind('abc');expect(g.facts()).toContain('调查');
 const alt=new GuildProgress('srv:other',dir,true);alt.bind('abc');expect(alt.facts()).toBe('');
 }finally{rmSync(dir,{recursive:true,force:true});}
});
it('limits single-cell and supply observations to the site context and never infers a project handoff',()=>{
 const r=create();
 r.observe('MC_LAND_ACCESS '+JSON.stringify({action:'place',world:'minecraft:overworld',x:1,y:2,z:3,status:'deny',allowed:false,reason:'denied'}),'me',uuid,1100);
 r.observe('MC_GUILD_CHEST_EVENT '+JSON.stringify({schemaVersion:1,type:'guild_chest_access',action:'deposit',actorUuid:uuid,category:'a',deposited:[{material:'stone',quantity:3}]}),'me',uuid,1150);
 expect(r.coBuild(false,1300)).toBeUndefined();
 expect(r.coBuild(true,1300)?.text).toContain('禁放');
 expect(r.coBuild(true,1300)?.text).toContain('stone×3');
 expect(r.coBuild(true,121151)?.supply).toBeUndefined();
});

it('exposes journal incompatibility without adopting an unbound history as a valid exam',()=>{
 const r=create();
 const msg={schemaVersion:1,type:'journal',scope:'self',readOnly:true,subjectUuid:uuid,filter:'all',groups:['guild','skills'],page:1,pages:1,pageSize:7,items:[
  {itemId:'assessment:exam_a',sourceId:'exam_a',sourceSystem:'assessment',group:'guild',state:'unavailable',phase:'interrupted',
   reason:'exam_contract_incompatible',runId:'previous',nextCommand:'/mycli journal'}]};
 r.observe('MC_JOURNAL '+JSON.stringify(msg),'me',uuid,1500);
 expect(r.facts(none,1501)).toMatchObject([{kind:'exam',blockedBy:'exam_contract_incompatible',verified:false}]);
 expect(r.scope({text:'通过公会考试 exam_a'},none,1502)).toBeUndefined();
});
