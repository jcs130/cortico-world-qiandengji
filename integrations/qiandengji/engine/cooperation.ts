import {cleanPartyLine,successfulPartyView} from './party-status.ts';
import {TRIAL_ARENA_TRAVEL} from './travel-points.ts';
import {TrialIntent} from './trial-intent.ts';
/** The native party roster concerns players only. Companions, invites and the
 * head count in a social message cannot satisfy the trial's admission rule. */
type Self={name:string;uuid:string;scope:string;world:string;worldUuid?:string|null};
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const uuid=(s:unknown)=>typeof s==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu.test(s)?s.toLowerCase():'';
/** All three namespaces address the same server roster. Normalize for
 * validation and tracking only, never resubmit a mutation through an alias. */
export function partyGuardKey(command:string){
  return command.trim().replace(/^\/(?:vortexrpg:)?party(?= +(?:invite|kick|disband|leave|accept)(?: +|$))/iu,'/mycli social party');
}
export function partyRead(command:string){
  return /^\/(?:(?:vortexrpg:)?party +info|mycli +(?:guild|social) +party +(?:status|info|list)(?: +--json)?)$/iu.test(command);
}
export function invitationTarget(command:string){
  return /^\/mycli\s+(?:social|guild)\s+party\s+invite\s+([a-z0-9_]{3,16})(?:\s+--json)?$/iu.exec(partyGuardKey(command))?.[1];
}
// Validate the command before it can escape through a different alias or a
// queued chat step. A well-formed account still needs the server's consent flow.
export function invitationAddressIssue(command:string,self?:string){
  if(!/^\/mycli\s+(?:social|guild)\s+party\s+invite(?:\s|$)/iu.test(partyGuardKey(command)))return null;
  const account=invitationTarget(command);
  if(account&&account.toLowerCase()!==self?.toLowerCase())return null;
  return '未发邀请。仅用其他在线玩家的账号，不能填自己、商人或伙伴显示名。各指令入口共用队伍，勿换入口重试。用 /mycli locate list 核对在线玩家；暂无合适队友就保留目标，先做独立事项。';
}
export function locateTarget(command:string) {
  return /^\/mycli\s+locate\s+tp\s+([A-Za-z0-9_]{1,16})(?:\s+--json)?$/iu.exec(command.trim())?.[1];
}
export function trialEntry(command:string){
  return /^\/mycli\s+(?:arena|试炼)\s+start(?:\s|$)/iu.test(command.trim())||trialCheckpoint(command);
}
export function trialCheckpoint(command:string){
  return /^\/mycli\s+(?:arena|试炼)\s+(?:rest|checkpoint|驿站)(?:\s|$)/iu.test(command.trim());
}
// Claims about the current player roster are different from invitations,
// account mentions and plans. Do not infer the addressee from another
// member's proximity, a pending invitation or a companion display name.
export function partyRosterClaims(text:string,to?:string){
  const accounts=new Set<string>();
  if(text.length>4096||!/名单|队里|队伍里|队中|队友|同队/u.test(text))return accounts;
  for(const clause of text.split(/(?<=[?？])|[，,！!。；;\n]/u)){
    if(/[?？]|[吗嘛么没否]|(?:还|尚)未|不在|如果|要是|只要|等到|等(?:我|你|队)|假如|一旦|之后|以后|听说|谁|并非|还不|刚才|之前|上次|曾经|昨天|记得|想要|希望|(?:未|待)核实|[「“"]/u.test(clause))continue;
    const list=/(?:队伍|组队|(?:本|我|同|小)队)(?:成员)?名单(?:上|里|中)?\s*(?:已经|现在|目前|确实|还|已|只)?(?:有|是|显示|包括|包含|[:：])\s*[:：]?\s*/u.exec(clause);
    const rows=list?clause.slice(list.index+list[0].length):'';
    for(const field of rows.split(/[、和与]/u)){
      const id=/^\s*@?([a-zA-Z0-9_]{1,16})(?![a-zA-Z0-9_])/u.exec(field)?.[1];
      if(id)accounts.add(id);
      if(to&&/^\s*你(?:我|俩|了|呢|啊|呀|啦|[（(～~\s]|$)/u.test(field))accounts.add(to);
    }
    if(to&&/(?:你(?:已(?:经)?|还|现在)?在(?:我|我们|咱们|同一|这|本)(?:的|个)?队(?:伍)?(?:里|中|名单)|(?:我们俩|咱俩|你我|我俩|我和你)(?:已(?:经)?|现在|还)?(?:在同一个队|同队))/u.test(clause))accounts.add(to);
  }
  return accounts;
}
/** A free-form note can describe an earlier team. Annotate only its
 * presentation, never update the stored goal or attribute it to a new party. */
export function rosterHistoryHint(text:string){
  return partyRosterClaims(text).size?'目标中记录的队员和距离只代表当时的说法。私聊或集合以本人当前 party.status 为准，再核对 trial.status。':'';
}
// inParty=true includes solo parties. Distinguish assertions from questions
// and requests, including the case where an invite is still pending.
export function claimsPartyEntry(text:string){
  return text.split(/[，,！!。；;\n]/u).some(s=>
    !/[?？]|[吗嘛么没否]|还未|尚未|如果|要是|等你|记得|请先|只要|等到|假如|一旦|之后|以后|再说|听说|谁|并非|还不|是否/u.test(s)&&
    /(?:组队|队伍|入队)邀请.{0,6}(?:接受了|已接受|同意了|已同意)|(?:(?:已(?:经)?|刚刚?).{0,3}(?:接受|同意)了?|(?:你|对方).{0,3}(?:接受|同意)了)(?:我的?)?(?:组队|队伍|入队)邀请|(?:已(?:经)?|你|咱们|我们).{0,4}(?:入队了|进队了|加入了队伍|组好队了|同队了|在一个队了)|已经(?:入队|进队|组好队|同队)/u.test(s));
}
const difficulty=(v:unknown)=>v==='normal'||v==='adventure'||v==='apocalypse'?v:undefined;
type Preparation={scope:string;at:number;missing?:string[];difficulty?:string;practice:boolean};

export class Cooperation {
  private roster?:{scope:string;at:number;others:string[];names:Map<string,string>;signature:string};
  private rally?:{scope:string;at:number;signature:string};
  private assembly?:{scope:string;at:number;others:string[];confirmation?:string;expiresAt?:number};
  private platform?:{scope:string;at:number;away:boolean};
  private preparation?:Preparation;
  private departure?:Preparation;
  readonly intent=new TrialIntent();
  private scope?:string;
  bind(scope:string,dir:string,owner:string){
    if(scope!==this.scope)this.reset();
    this.scope=scope;
    this.intent.bind(dir,owner,Date.now());
  }
  reset(){
    this.intent.resetRule();
    this.roster=undefined;this.assembly=undefined;this.rally=undefined;
    this.preparation=undefined;this.departure=undefined;this.platform=undefined;
  }
  // A submitted command is not proof of delivery. Keep the local wait even
  // if its goal is dropped, renamed, or replaced while the server replies.
  submitted(scope:string,account:string,now:number){
    this.scope=scope;
    this.intent.invitation={account,at:now,sent:false};
  }
  waiting(scope:string,now:number){
    if(this.scope===scope)return this.intent.waiting(now);
  }
  waitingUntil(scope:string,now:number){
    const row=this.waiting(scope,now);
    return row?row.at+TrialIntent.replyWindow:undefined;
  }
  preview(scope:string,now:number){
    const p=this.preparation;
    if(p&&p.scope===scope&&now>=p.at&&now-p.at<15_000)return p;
  }
  takeDeparture(scope:string,now:number){
    const p=this.departure;
    this.departure=undefined;
    if(p&&p.scope===scope&&now>=p.at&&now-p.at<5000)return p;
  }
  // This must only receive notices from the verified server lane.
  observe(text:string,self:Self,now:number){
    if(!uuid(self.uuid)||!self.name||!self.scope||text.length>65536)return;
    if(text.startsWith('[队伍 ')){
      const sent=/^\[队伍 completed\] 已向 ([a-z0-9_]{3,16}) 发送邀请(?:，|。|$)/iu.exec(text);
      const pending=this.waiting(self.scope,now);
      if(sent&&sent[1]===self.name)return;
      if(sent){
        this.scope=self.scope;
        this.intent.invitation={account:sent[1],at:pending?.account.toLowerCase()===sent[1].toLowerCase()?pending.at:now,sent:true};
      }else if(pending&&!pending.sent&&now-pending.at<5000&&/^\[队伍 (?:player_offline|invalid_argument|party_rejected)\]/u.test(text)){
        this.intent.invitation=undefined;
      }
      return;
    }
    if(text.startsWith('MC_DUNGEON_START ')){
      const fields=Object.fromEntries(text.slice(17).trim().split(/\s+/u).map(pair=>pair.split('=')));
      if(fields.recipient!==self.name||!uuid(fields.run))return;
      this.assembly=undefined;this.preparation=undefined;this.platform=undefined;
      if(fields.partySize==='1')return fields.run;
      if(Number(fields.partySize)>=2&&this.intent.invitation)this.intent.invitation=undefined;
      return;
    }
    // A rendered texture URL can append a click annotation containing JSON
    // fragments. Ignore only this suffix, never search arbitrary text for JSON.
    if(text.startsWith('MC_PARTY_STATE '))
      text=cleanPartyLine(text);
    const wire=/^MC_(PARTY_STATE|TRIAL_ASSEMBLY|TRIAL_STATE) (\{[^\r\n]*\})$/u.exec(text);
    if(!wire)return;
    let r:unknown;
    try {r=JSON.parse(wire[2]);}catch{return;}
    if(!obj(r)||r.schemaVersion!==1||[r.subjectUuid,r.selfUuid].some(id=>id!==undefined&&uuid(id)!==uuid(self.uuid)))return;
    if(wire[1]!=='PARTY_STATE'){
      const preview=wire[1]==='TRIAL_STATE';
      if(preview&&(r.activityType!=='trial_tower'||r.recipient!==self.name||r.worldKey!==self.world))return;
      if(self.worldUuid&&r.worldUuid!==undefined&&r.worldUuid!==self.worldUuid)return;
      const previous=this.preview(self.scope,now);
      this.assembly=undefined;this.preparation=undefined;
      this.platform=undefined;
      if(preview&&(r.active!==false||r.participant!==false))return;
      if(preview&&r.reason==='reach_trial_entrance'){
        this.platform={scope:self.scope,at:now,away:true};
        return;
      }
      const a=preview?r.assembly:r;
      if(!obj(a)||a.schemaVersion!==1||a.groupRule!=='party_on_platform'||!Array.isArray(a.members))return;
      const me=a.members.find(m=>obj(m)&&uuid(m.uuid)===uuid(self.uuid));
      if(!obj(me))return;
      const missing=Array.isArray(me.missingEquipment)&&me.missingEquipment.every(v=>typeof v==='string')
        ?me.missingEquipment:undefined;
      const prep={scope:self.scope,at:now,missing,difficulty:difficulty(a.difficulty??r.selectedDifficulty),
        practice:a.onboardingPractice===true};
      if(!preview&&a.phase==='result'&&a.runStarted===true&&me.status==='entered'){
        this.departure=prep;
        return;
      }
      if(a.runStarted!==false||a.phase!==(preview?'preview':'confirmation_required'))return;
      const unique=new Set<string>();
      const allowed=new Set<string>();
      for(const member of a.members){
        if(!obj(member)||!uuid(member.uuid)||unique.has(uuid(member.uuid)))return;
        unique.add(uuid(member.uuid));
        if(member.canEnterOnConfirmation===true)allowed.add(uuid(member.uuid));
      }
      if(a.admissibleOnConfirmationCount!==allowed.size||!allowed.delete(uuid(self.uuid)))return;
      this.platform={scope:self.scope,at:now,away:false};
      this.assembly={scope:self.scope,at:now,others:[...allowed],
        confirmation:a.requiresConfirmation===true?uuid(a.confirmationId):undefined,
        expiresAt:Number.isSafeInteger(a.expiresAt)?Number(a.expiresAt):undefined};
      // A confirmation can omit difficulty. Keep the last selection only
      // inside its original freshness window, never renew it from a prompt.
      this.preparation=!preview&&a.difficulty===undefined&&previous?.difficulty
        ?{...prep,at:previous.at,difficulty:previous.difficulty}:prep;
      return;
    }
    const world=obj(r.location)&&obj(r.location.world)?r.location.world:undefined;
    if(world&&(world.key!==self.world||self.worldUuid&&world.uuid!==self.worldUuid))return;
    if(!successfulPartyView(r)||typeof r.inParty!=='boolean'||!Array.isArray(r.roster))return;
    const seen=new Set<string>();
    const listed=new Set<string>();
    for(const member of r.roster){
      if(!obj(member)||typeof member.online!=='boolean'||!uuid(member.uuid)||listed.has(uuid(member.uuid)))return;
      listed.add(uuid(member.uuid));
      if(member.online)seen.add(uuid(member.uuid));
    }
    if(r.inParty&&!seen.has(uuid(self.uuid))||r.memberCount!==undefined&&r.memberCount!==listed.size)return;
    seen.delete(uuid(self.uuid));
    const names=new Map<string,string>();
    const duplicate=new Set<string>();
    const trusted=uuid(r.selfUuid)===uuid(self.uuid);
    if(trusted&&r.inParty){
      for(const m of r.roster){
        if(!obj(m)||!seen.has(uuid(m.uuid))||typeof m.name!=='string'||!/^[a-z0-9_]{1,16}$/iu.test(m.name))continue;
        const account=m.name.toLowerCase();
        if(names.has(account))duplicate.add(account);
        names.set(account,uuid(m.uuid));
      }
      for(const key of duplicate)names.delete(key);
    }
    const signature=JSON.stringify([r.partyId,uuid(r.leaderUuid),...Array.from(listed).sort()]);
    this.roster={scope:self.scope,at:now,others:r.inParty?[...seen]:[],names,signature};
    const pending=this.waiting(self.scope,now);
    if(pending&&pending.at<=now&&names.has(pending.account.toLowerCase()))this.intent.invitation=undefined;
    if(!r.inParty||this.rally?.signature!==signature)this.rally=undefined;
    // Protect a recent, *acknowledged* invitation to gather. A later status
    // cannot extend it. Never treat a rally or "ready" as physical attendance.
    if(trusted&&r.inParty&&r.action==='gather'&&obj(r.gathering)&&r.gathering.goal==='arena'&&
       uuid(r.gathering.leaderUuid)===uuid(self.uuid)&&uuid(r.leaderUuid)===uuid(self.uuid)&&
       Number.isSafeInteger(r.notifiedMembers)&&Number(r.notifiedMembers)>0&&seen.size)
      this.rally={scope:self.scope,signature,at:now};
    if(!r.inParty||!this.assembly?.others.some(id=>seen.has(id)))this.assembly=undefined;
  }
  // Reconcile names from the authenticated self roster with online UUIDs.
  // Display names, companions and the pending invitation are not members.
  joined(scope:string,now:number,account:string,onlineId?:string){
    const r=this.roster;
    if(!r||scope!==r.scope||now<r.at||now-r.at>60_000&&!this.recentlyGathered(scope,now))return false;
    const id=r.names.get(account.toLowerCase());
    return !!id&&uuid(onlineId)===id;
  }
  recentlyGathered(scope:string,now:number){
    const r=this.rally;
    return !!r&&r.scope===scope&&r.signature===this.roster?.signature&&now>=r.at&&now-r.at<TrialIntent.replyWindow;
  }
  rosterAt(scope:string){
    return this.roster?.scope===scope?this.roster.at:undefined;
  }
  platformAt(scope:string){
    return this.platform?.scope===scope?this.platform.at:undefined;
  }
  assemblyHint(scope:string,now:number,online:readonly string[],after=0){
    const state=this.platform;
    if(!state||state.scope!==scope||state.at<after||now<state.at||now-state.at>=15_000)return;
    if(state.away)return '本人还没到试炼集合区，桥上不算。用 trial.status 的 entryTravel.step（'+TRIAL_ARENA_TRAVEL.command+'）到平台，复查后再决定，别追着队友传送。';
    if(!this.assembled(scope,now,online,after))return '本人在集合区，未核实同一名在线队友也可入场。locate tp 只移动本人，不能带人回来。集结后等队友响应，先推进独立事项，别原地反复查。';
    return '最新名单与本次平台预检有同一名可入场队友。现在可按约定尝试开场；仍须核实实际入场和同层结算。';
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
  assembled(scope:string,now:number,online:readonly string[],after=0,command=''){
    const a=this.assembly,r=this.roster;
    if(!r||!a||a.at<after||r.at<after||this.players(scope,now,online)<2)return false;
    if(a.confirmation&&a.expiresAt!==undefined&&now>=a.expiresAt)return false;
    if(/\sconfirm(?:\s|$)/iu.test(command)){
      const token=/\sconfirm\s+(\S+)\s*$/iu.exec(command)?.[1];
      if(!a.confirmation||a.confirmation!==uuid(token)||!a.expiresAt||now>=a.expiresAt)return false;
    }
    return this.together(scope,now,online.filter(id=>r.others.includes(uuid(id))));
  }
}

type Defeat={scope:string;run:string;floor:number;at:number;goals:number[];
  difficulty?:string;missing?:string[];count:number;expiresAt:number};
/** Goal adjustment applies on the first loss. Repeated losses are scoped
 * to the actual difficulty and player, independent of goal slot churn. */
export class TrialRetry {
  private started?:{scope:string;run:string;at:number;revision:number;difficulty?:string;missing?:string[];
    pending?:{revision:number;floor:number;endedAt:unknown}};
  private failed?:Defeat;
  private defeats=new Map<string,Defeat>();
  private seen=new Set<string>();
  // Retire the old tactic when a verified assessment takes precedence, even after submission.
  supersede(){this.started=undefined;this.failed=undefined;this.defeats.clear();}
  joined(scope:string,run:string){
    if(this.started?.scope===scope&&this.started.run===run)this.started=undefined;
  }
  observe(text:string,self:Self,now:number,targets:()=>number[],departure?:Preparation){
    if(!self.name||!uuid(self.uuid)||!self.scope||text.length>65536)return;
    if(text.startsWith('MC_DUNGEON_START ')){
      const f=Object.fromEntries(text.slice(17).trim().split(/\s+/u).map(p=>p.split('=')));
      if(f.recipient!==self.name||!uuid(f.run)||!/^\d+$/u.test(f.revision)||!Number.isSafeInteger(+f.revision))return;
      if(!/^[1-9]\d*$/u.test(f.partySize)||this.seen.has(f.run))return;
      if(f.partySize==='1'){
        if(this.seen.size>=64)this.seen.delete(this.seen.values().next().value!);
        this.seen.add(f.run);
      }
      this.failed=undefined;
      this.started=f.partySize==='1'&&!departure?.practice
        ?{scope:self.scope,run:f.run,at:now,revision:+f.revision,difficulty:difficulty(f.difficulty),missing:departure?.missing}
        :undefined;
      return;
    }
    const start=this.started;
    const returned=text.startsWith('MC_TRIAL_RETURN ');
    if(!start||start.scope!==self.scope||now<start.at||now-start.at>3600000||!(returned||text.startsWith('MC_TRIAL_RESULT ')))return;
    let r:unknown;
    try{r=JSON.parse(text.slice(text.indexOf(' ')+1));}catch{return;}
    if(!obj(r)||r.recipient!==self.name||r.schemaVersion!==1||r.activityType!=='trial_tower'||r.run!==start.run||
      !Number.isSafeInteger(r.revision)||Number(r.revision)<=start.revision||
      !Number.isSafeInteger(r.floor)||Number(r.floor)<1)return;
    const lost=r.status==='cancelled'&&r.reason==='party_defeated'&&r.outcome==='failed';
    // A return after a deferred teleport echoes the result at the SAME
    // revision. Match the original defeat before consuming either receipt.
    if(!returned&&r.returnPending===true&&lost){
      if(!start.pending)start.pending={revision:Number(r.revision),floor:Number(r.floor),endedAt:r.endedAt};
      return;
    }
    if(r.returnPending!==false)return;
    if(returned&&(!start.pending||!lost||r.returnStatus!=='arrived'||r.revision!==start.pending.revision||
      r.floor!==start.pending.floor||r.endedAt!==start.pending.endedAt))return;
    this.started=undefined;
    if(r.status==='completed'&&r.outcome==='won'&&start.difficulty)this.defeats.delete(start.difficulty);
    if(!lost)return;
    const goals=targets().filter(at=>at<=start.at);
    const prior=start.difficulty?this.defeats.get(start.difficulty):undefined;
    const count=prior&&prior.scope===self.scope&&now>=prior.at&&now-prior.at<2*3600_000?prior.count+1:1;
    const delayMinutes=count===1?10:count===2?15:count===3?30:60;
    this.failed={scope:self.scope,run:start.run,at:now,floor:Number(r.floor),goals,
      difficulty:start.difficulty,missing:start.missing,count,expiresAt:now+delayMinutes*60_000};
    if(start.difficulty)this.defeats.set(start.difficulty,this.failed);
  }
  current(scope:string,now:number,preview?:Preparation){
    if(this.started?.scope===scope&&now-this.started.at<3600_000)return;
    const f=preview?.difficulty?this.defeats.get(preview.difficulty):this.failed;
    if(!f||scope!==f.scope||now<f.at||now>=f.expiresAt)return;
    if(preview&&preview.at>=f.at&&(preview.practice||f.missing?.length&&preview.missing?.length===0))return;
    return {...f,attempt:'trial-retry:'+f.run};
  }
}
