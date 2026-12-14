/** The native party roster concerns players only. Companions, invites and the
 * head count in a social message cannot satisfy the trial's admission rule. */
type Self={name:string;uuid:string;scope:string;world:string};
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const uuid=(s:unknown)=>typeof s==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu.test(s)?s.toLowerCase():'';
export function invitationTarget(command:string){
  return /^\/mycli\s+(?:social|guild)\s+party\s+invite\s+([a-z0-9_]{3,16})(?:\s+--json)?$/iu.exec(command.trim())?.[1];
}
export function trialEntry(command:string){
  return /^\/mycli\s+arena\s+(?:start|rest)(?:\s|$)/iu.test(command.trim());
}
export class Cooperation {
  private roster?:{scope:string;at:number;others:string[]};
  private assembly?:{scope:string;at:number;others:string[]};
  reset(){this.roster=undefined;this.assembly=undefined;}
  // This must only receive notices from the verified server lane.
  observe(text:string,self:Self,now:number){
    if(!uuid(self.uuid)||!self.name||!self.scope||text.length>65536)return;
    if(text.startsWith('MC_DUNGEON_START ')){
      const fields=Object.fromEntries(text.slice(17).trim().split(/\s+/u).map(pair=>pair.split('=')));
      if(fields.recipient===self.name&&fields.partySize==='1'&&uuid(fields.run))return fields.run;
      return;
    }
    const wire=/^MC_(PARTY_STATE|TRIAL_ASSEMBLY|TRIAL_STATE) (\{[^\r\n]*\})$/u.exec(text);
    if(!wire)return;
    let r:unknown;
    try {r=JSON.parse(wire[2]);}catch{return;}
    if(!obj(r)||r.schemaVersion!==1||r.subjectUuid!==undefined&&uuid(r.subjectUuid)!==uuid(self.uuid))return;
    if(wire[1]!=='PARTY_STATE'){
      const preview=wire[1]==='TRIAL_STATE';
      if(preview&&(r.activityType!=='trial_tower'||r.recipient!==self.name||r.worldKey!==self.world))return;
      this.assembly=undefined;
      if(preview&&(r.active!==false||r.participant!==false))return;
      const a=preview?r.assembly:r;
      if(!obj(a)||a.schemaVersion!==1||a.runStarted!==false||a.groupRule!=='party_on_platform'||
        a.phase!==(preview?'preview':'confirmation_required')||!Array.isArray(a.members))return;
      const allowed=new Set<string>();
      for(const member of a.members){
        if(obj(member)&&member.canEnterOnConfirmation===true&&uuid(member.uuid))allowed.add(uuid(member.uuid));
      }
      if(a.admissibleOnConfirmationCount!==allowed.size||!allowed.delete(uuid(self.uuid)))return;
      this.assembly={scope:self.scope,at:now,others:[...allowed]};
      return;
    }
    if(r.success!==true||r.action!=='status'||typeof r.inParty!=='boolean'||!Array.isArray(r.roster))return;
    const seen=new Set<string>();
    for(const member of r.roster){
      if(!obj(member)||member.online!==true||!uuid(member.uuid))continue;
      seen.add(uuid(member.uuid));
    }
    if(r.inParty&&!seen.has(uuid(self.uuid)))return;
    seen.delete(uuid(self.uuid));
    this.roster={scope:self.scope,at:now,others:r.inParty?[...seen]:[]};
    if(!r.inParty||!this.assembly?.others.some(id=>seen.has(id)))this.assembly=undefined;
  }
  players(scope:string,now:number,online:readonly string[]){
    const r=this.roster;
    if(!r||scope!==r.scope||now<r.at||now-r.at>60_000)return 1;
    const present=new Set(online.map(uuid).filter(Boolean));
    return 1+r.others.filter(id=>present.has(id)).length;
  }
  together(scope:string,now:number,online:readonly string[]){
    const a=this.assembly;
    return !!a&&a.scope===scope&&now>=a.at&&now-a.at<15_000&&a.others.some(id=>online.map(uuid).includes(id));
  }
}

/** A failed one-player run is a reason to try a different tactic for a
 * short window. It is never proof of an exam requirement or its completion. */
export class TrialRetry {
  private started?:{scope:string;run:string;at:number;revision:number};
  private failed?:{scope:string;run:string;floor:number;at:number;goals:number[]};
  // Retire the old tactic when a verified assessment takes precedence, even after submission.
  supersede(){this.started=undefined;this.failed=undefined;}
  observe(text:string,self:Self,now:number,targets:()=>number[]){
    if(!self.name||!uuid(self.uuid)||!self.scope||text.length>65536)return;
    if(text.startsWith('MC_DUNGEON_START ')){
      const f=Object.fromEntries(text.slice(17).trim().split(/\s+/u).map(p=>p.split('=')));
      if(f.recipient!==self.name||!uuid(f.run)||!/^\d+$/u.test(f.revision)||!Number.isSafeInteger(+f.revision))return;
      if(this.failed?.run===f.run||this.started?.run===f.run)return;
      this.failed=undefined;
      this.started=f.partySize==='1'?{scope:self.scope,run:f.run,at:now,revision:+f.revision}:undefined;
      return;
    }
    const start=this.started;
    if(!start||start.scope!==self.scope||now<start.at||now-start.at>3600000||!text.startsWith('MC_TRIAL_RESULT '))return;
    let r:unknown;
    try{r=JSON.parse(text.slice('MC_TRIAL_RESULT '.length));}catch{return;}
    if(!obj(r)||r.recipient!==self.name||r.schemaVersion!==1||r.activityType!=='trial_tower'||r.run!==start.run||
      !Number.isSafeInteger(r.revision)||Number(r.revision)<=start.revision||
      r.returnPending!==false||!Number.isSafeInteger(r.floor)||Number(r.floor)<1)return;
    this.started=undefined;
    if(r.status!=='cancelled'||r.reason!=='party_defeated'||r.outcome!=='failed')return;
    const goals=targets().filter(at=>at<=start.at);
    if(goals.length)this.failed={scope:self.scope,run:start.run,at:now,floor:Number(r.floor),goals};
  }
  current(scope:string,now:number){
    const f=this.failed;
    if(!f||scope!==f.scope||now<f.at||now>=f.at+600000)return;
    return {attempt:'trial-retry:'+f.run,expiresAt:f.at+600000,floor:f.floor,goals:f.goals};
  }
}
