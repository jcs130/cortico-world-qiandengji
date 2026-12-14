import {it, expect, vi} from 'vitest';
import { Cooperation, trialEntry, invitationTarget } from '../integrations/qiandengji/engine/cooperation.ts';
import { QiandengjiEngine } from '../integrations/qiandengji/engine/world.ts';
const uuid='00000000-0000-4000-8000-000000000001', peer=uuid.replace(/1$/u,'2');
const self={name:'Tester',uuid,scope:'attempt',world:'minecraft:overworld'};
const party={schemaVersion:1,action:'status',success:true,inParty:true,roster:[
  {uuid,online:true,companion:{loaded:true}},{uuid:peer,online:true}]};
const preview={schemaVersion:1,activityType:'trial_tower',recipient:self.name,active:false,participant:false,worldKey:self.world,
  assembly:{schemaVersion:1,groupRule:'party_on_platform',phase:'preview',runStarted:false,
    members:[{uuid,canEnterOnConfirmation:true},{uuid:peer,canEnterOnConfirmation:true}],admissibleOnConfirmationCount:2}};
it('requires self, a unique online player and current scope; never counts companions',()=>{
 const c=new Cooperation();
 for(const roster of [party.roster.slice(0,1),party.roster.slice(1),[...party.roster.slice(0,1),{uuid:peer,online:false}]]){
   c.observe('MC_PARTY_STATE '+JSON.stringify({...party,roster}),self,1);
   expect(c.players(self.scope,2,[peer])).toBe(1);
 }
 c.observe('MC_PARTY_STATE '+JSON.stringify(party),self,1);
 expect(c.players(self.scope,2,[peer])).toBe(2);
 expect(c.together(self.scope,2,[peer])).toBe(false);
 expect(c.players('other',2,[peer])).toBe(1);
 expect(c.players(self.scope,60002,[peer])).toBe(1);
 expect(c.players(self.scope,2,[])).toBe(1);
});
it('requires current self-scoped assembly, invalidates on new solo preview or disconnect',()=>{
 const c=new Cooperation();
 for(const bad of [{recipient:'someone'},{worldKey:'elsewhere'},{active:true},{assembly:{...preview.assembly,members:[preview.assembly.members[0]]}}]){
    c.observe('MC_TRIAL_STATE '+JSON.stringify({...preview,...bad}),self,1);
    expect(c.together(self.scope,2,[peer])).toBe(false);
 }
 c.observe('MC_TRIAL_STATE '+JSON.stringify(preview),self,1);
 expect(c.together(self.scope,2,[peer])).toBe(true);
 expect(c.together(self.scope,15002,[peer])).toBe(false);
 expect(c.together(self.scope,2,[])).toBe(false);
 c.observe('MC_TRIAL_ASSEMBLY '+JSON.stringify({...preview.assembly,phase:'confirmation_required',members:[preview.assembly.members[0]],admissibleOnConfirmationCount:1}),self,3);
 expect(c.together(self.scope,4,[peer])).toBe(false);
});
it('routes repeat trial entry and submitted invitations, leaves unrelated actions alone',()=>{
 expect(trialEntry('/mycli arena start confirm abc')).toBe(true);
 expect(trialEntry('/mycli arena status')).toBe(false);
 expect(invitationTarget('/mycli social party invite Guest --json')).toBe('Guest');
 expect(invitationTarget('/mycli guild party status')).toBeUndefined();
 const c=new Cooperation();
 const msg='MC_DUNGEON_START difficulty=test starter=Tester partySize=1 floor=1 recipient=Tester run='+peer+' revision=1';
 expect(c.observe(msg,self,2)).toBe(peer);
 expect(c.observe(msg.replace('recipient=Tester','recipient=Another'),self,2)).toBeUndefined();
});
it('gates starts and confirmations, never delays unrelated goals or independent practice',()=>{
 const p=QiandengjiEngine.prototype as any;
 const c=new Cooperation();
 const fixture={progressHere:()=>({cooperation:()=>({stale:false})}),goalTable:()=>({list:[] as {text:string}[]}),
   goalAdjustment:()=>({phase:'invite',cue:'ask Guest'}),cooperationIdentity:()=>self,cooperationParty:c,
   bridge:{bot:{players:{Guest:{uuid:peer}}}},readPartyOnce:()=>{}};
 const check=(cmd='/mycli arena start')=>p.cooperationGate.call(fixture,cmd);
 expect(check()).toContain('ask Guest');
 fixture.goalAdjustment=()=>({phase:'engaged',cue:''});
 expect(check()).toContain('不重复开场');
 expect(check('/mycli dungeon travel other')).toBeNull();
 fixture.goalAdjustment=()=>({phase:'ready',cue:''});
 expect(check('/mycli arena start confirm abc')).toContain('trial.status');
 c.observe('MC_TRIAL_STATE '+JSON.stringify(preview),self,Date.now());
 expect(check()).toBeNull();
 c.reset(); fixture.goalTable=()=>({list:[{text:'单人练习试炼'}]});
 expect(check()).toBeNull();
});

it('refreshes the contract once after contact, never across a changed attempt',()=>{
 vi.useFakeTimers();
 try{
   let scope='a';
   const refreshCooperation=vi.fn(), w={cooperationIdentity:()=>({scope}),progressHere:()=>({cooperation:()=>({})}),refreshCooperation};
   const schedule=(ms:number)=>(QiandengjiEngine.prototype as any).extensionGoalRecheckAfter.call(w,ms);
   schedule(75_000);schedule(300_000);
   vi.advanceTimersByTime(299_999);expect(refreshCooperation).not.toHaveBeenCalled();
   vi.advanceTimersByTime(1);expect(refreshCooperation).toHaveBeenCalledTimes(1);
   schedule(75_000);scope='b';vi.advanceTimersByTime(400_000);
   expect(refreshCooperation).toHaveBeenCalledTimes(1);
 }finally{vi.useRealTimers();}
});
