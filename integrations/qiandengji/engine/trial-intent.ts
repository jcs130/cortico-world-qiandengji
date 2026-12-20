import {createHash} from 'node:crypto';
import {existsSync,mkdirSync,readFileSync,renameSync,writeFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {guildContractReleased,matchingTrialWait} from './guild-contracts.ts';

type Row=Record<string,unknown>;
type Goal={text:string;target?:string|null;at?:number;resumedAt?:number;status?:string;slot:number};
function activeTrialContract(row:Row,at:number){
  if(row.state!=='active'||row.phase!=='active'||row.journalState!=='in_progress'||
      row.readOnly!==true||row.available===false||typeof row.sourceId!=='string'||!/^[-\w.:]{1,96}$/u.test(row.sourceId)||
      !Number.isSafeInteger(row.remaining)||Number(row.remaining)<=0||!Number.isSafeInteger(row.progress)||
      Number(row.progress)<0||!Number.isSafeInteger(row.target)||row.remaining!==Number(row.target)-Number(row.progress))return false;
  const until=row.expiresAt??row.deadlineAt;
  if(until!=null&&(!Number.isSafeInteger(until)||Number(until)<=at))return false;
  if(row.acceptedAt!=null&&(!Number.isSafeInteger(row.acceptedAt)||Number(row.acceptedAt)>at+5000))return false;
  return row.runId===undefined?row.taskKey===row.itemId:
    typeof row.runId==='string'&&/^[-\w.:]{1,96}$/u.test(row.runId)&&row.taskKey===row.itemId+':'+row.runId;
}
type Invitation={account:string;at:number;sent:boolean};
type Intent={accepted?:number;observed?:number;firstFloor?:boolean;companionContactAt?:number;invitation?:Invitation};
const windowMs=180_000;
const maxAge=30*60_000;
const active=(g:Goal)=>g.status!=='paused'&&g.status!=='blocked';
const focus=(g:Goal)=>Math.max(g.at??0,g.resumedAt??0);
const playerRule=(text:string)=>/试炼/u.test(text)&&/(?:[两二2]人(?:都)?在线|[两二2](?:人|名(?:玩家|队友))|至少[一1]位队友|组队(?:一起|共同)?通关|party_clear)/u.test(text);
// A saved plan is enough to recheck the roster after a restart. Do not
// infer a server rule, eligibility or journal progress from a local title.
function teamPlan(text:string) {
  if (playerRule(text)) return true;
  if (!/试炼/u.test(text)) return false;
  return text.split(/[。？！；;\n]/u).some(line =>
    !/(?:不必|不要|不再|不用|无需|不需|取消|放弃|不要求|并非|不一定|不是|单人|单刷|独自)/u.test(line) &&
    /(?:需(?:要)?|要求|至少|与|和|找)\s*(?:至少\s*)?[两二2]\s*(?:位(?:队员|队友|玩家)|名队员)\s*(?:都?在线|(?:一起|共同|组队)?(?:通关|过关|完成|参与|进入))/u.test(line));
}
const fromFirst=(text:string)=>/(?:从\s*第?\s*[一1]\s*层开始|通关(?:试炼塔?)?\s*第\s*[1-6一二三四五六]\s*层)/u.test(text);
const practice=(g:Goal)=>active(g)&&!/(?:委托|守约协作|组队|party_clear)/u.test(g.text)
  &&/(?:单人|单刷|独自).{0,10}试炼|试炼.{0,10}(?:单人练习|单刷)/u.test(g.text);

/** A local commitment is a reason to check the roster, never proof of a
 * contract, a companion's consent or a player's presence. No dialogue,
 * account credentials, admission tokens or roster snapshots are saved. */
export class TrialIntent {
  static readonly replyWindow=windowMs;
  private state:Intent={};
  // This permission is stricter and shorter lived than the persisted
  // commitment. Never infer credit or party membership from a planning rule.
  private rule?:{id:string;at:number;until:number;floor:number;route:'companion'|'teammate'|'novice'|'legacy-online'};
  resetRule(){this.rule=undefined;}
  private freshRule(now:number){
    const r=this.rule;
    if(r&&r.at<=now&&now<r.until)return r;
  }
  ruleHint(now:number){
    const r=this.freshRule(now);
    if(!r)return;
    if(r.route==='legacy-online')return '本人委托 contract:'+r.id+' 的旧说明要求两名玩家在线组队。先找玩家队友并核实双方同台。伙伴可同行；本次回执没有开放伙伴参战计入的凭证。';
    return '本人委托 contract:'+r.id+' · 试炼第'+r.floor+'层。'+(r.route==='companion'
      ?'玩家同场或伙伴参战路线。选伙伴就在该目标注明「伙伴参战」。绑定伙伴须同室存活、32格内，接单后本人或伙伴有效伤怪并共同清层。查本人日志的 partyProof、trialRoom 和交付状态。'
      :r.route==='novice'?'需符合条件的新人玩家，伙伴不能替代。':'需玩家队友，伙伴不能替代。');
  }
  journalHint(reply:unknown,uuid:string,now:number){
    const rule=this.freshRule(now);
    if(!rule||!reply||typeof reply!=='object')return;
    const page=(reply as Row).data as Row|undefined;
    if((reply as Row).ok!==true||!page||page.filter!=='mine'||page.scope!=='self'||page.readOnly!==true||
       page.subjectUuid!==uuid||!Array.isArray(page.items))return;
    if(page.items.some((r:Row)=>r?.itemId==='contract:'+rule.id&&activeTrialContract(r,now)))
      return this.ruleHint(now);
  }
  private key?:string;
  private file?:string;
  bind(dir:string,owner:string,now:number){
    if(this.key===owner)return;
    this.resetRule();
    this.key=owner;
    this.state={};
    this.file=dir?join(dir,'trial-intent-'+createHash('sha256').update(owner).digest('hex')+'.json'):undefined;
    if(!this.file||!existsSync(this.file))return;
    try{
      const raw=JSON.parse(readFileSync(this.file,'utf8'));
      const recent=(v:number,ttl:number)=>Number.isSafeInteger(v)&&v<=now&&now-v<ttl;
      if(recent(raw.observed,maxAge)&&Number.isSafeInteger(raw.accepted)&&raw.accepted<=raw.observed){
        this.state.accepted=raw.accepted;this.state.observed=raw.observed;
        this.state.firstFloor=raw.firstFloor===true;
      }
      // The old timestamp key is a read-only migration alias, never evidence of attendance.
      const contact=Object.hasOwn(raw,'companionContactAt')?raw.companionContactAt:raw.maid;
      if(recent(contact,windowMs))this.state.companionContactAt=contact;
      const i=raw.invitation;
      if(i&&recent(i.at,windowMs)&&typeof i.account==='string'&&/^[a-z0-9_]{3,16}$/iu.test(i.account))
        this.state.invitation={account:i.account,at:i.at,sent:i.sent===true};
    }catch{/* Damaged local state cannot establish a server fact. */}
  }
  private save(){
    if(!this.file)return;
    try{
      mkdirSync(dirname(this.file),{recursive:true});
      writeFileSync(this.file+'.tmp',JSON.stringify(this.state),'utf8');
      renameSync(this.file+'.tmp',this.file);
    }catch{/* Keep the live gate even when the local store is unavailable. */}
  }
  get invitation(){return this.state.invitation;}
  set invitation(row:Invitation|undefined){this.state.invitation=row;this.save();}
  waiting(now:number){
    const row=this.invitation;
    if(row&&now>=row.at&&now<row.at+windowMs)return row;
  }
  private contract(needed:boolean,at:number,newAttempt=false,firstFloor=false){
    if(at<(this.state.observed??0))return;
    if(!needed&&this.state.accepted===undefined)return;
    this.state.accepted=needed?(newAttempt?at:this.state.accepted??at):undefined;
    this.state.firstFloor=needed&&(firstFloor||!newAttempt&&this.state.firstFloor);
    if(!needed||newAttempt){this.state.companionContactAt=undefined;this.resetRule();}
    this.state.observed=needed?at:undefined;
    this.save();
  }
  // Dedicated, self-scoped server plugin frame. Not from player chat, a
  // market listing, a goal title or an NPC's prose. Tighten, never grant, entry.
  market(text:string,now:number):boolean{
    if(text.length>8192||!text.startsWith('{"type":"MC_MARKET_STATUS"'))return false;
    let v:Row;
    try{v=JSON.parse(text);}catch{return false;}
    if(v.schemaVersion!==1||v.type!=='MC_MARKET_STATUS'||v.task!=='tm_companion_trial'||
       v.phase!=='perform_action'||v.progress!==0||v.target!==1||v.remaining!==1||
       v.command!=='/mycli arena status'||v.nextCommand!==v.command||
       typeof v.nextAction!=='string'||!/^至少两名队友共同通关试炼场第\s*2\s*层/u.test(v.nextAction))return false;
    this.contract(true,now,false,true);
    // A current structured journal can establish a distinct companion route.
    // A generic status page must never silently create one.
    if(!this.freshRule(now))this.rule={id:'tm_companion_trial',at:now,until:now+120_000,floor:2,route:'teammate'};
    return true;
  }
  notice(text:string,now:number){
    if(/^已接公会委托：[^。；\n]+[。；]/u.test(text))this.contract(playerRule(text),now,true,fromFirst(text));
    else if(guildContractReleased(text)||text.startsWith('委托交付成功！'))this.contract(false,now);
  }
  // Called only for validated, fresh self journal pages. A team contract can
  // lack a runId. Its missing conditions still constrain *planning*.
  journal(page:Row,at:number,world:string,uuid:string){
    if(!['mine','all','guild'].includes(String(page.filter))||page.subjectUuid!==uuid||page.scope!=='self'||
       page.readOnly!==true||at<(this.state.observed??0))return;
    const items=page.items as Row[];
    const contracts=items.filter(r=>r.group==='guild'&&r.sourceSystem==='contract'&&r.itemId==='contract:'+r.sourceId
      &&(!r.worldKey||r.worldKey===world)&&(!r.subjectUuid||r.subjectUuid===uuid)
      &&['active','in_progress','ready_to_claim','ready_to_turn_in'].includes(String(r.journalState??r.state)));
    const row=contracts[0],counts=page.counts as Row|undefined;
    if(!items.some(r=>r.sourceSystem==='contract')&&page.filter==='mine'&&page.pages===1&&counts?.sourcesPending===0&&items.length===counts.accepted)
      this.contract(false,at);
    if(contracts.length!==1){
      if(contracts.length>1)this.resetRule();
      return;
    }
    if(row.journalState==='ready_to_claim'||row.journalState==='ready_to_turn_in'||row.remaining===0){
      this.contract(false,at);return;
    }
    // Only an active self entry on the mine page may loosen the old
    // two-player constraint. A conflicting or legacy entry revokes it.
    if(page.filter==='mine'||row.sourceId!==this.rule?.id)this.resetRule();
    const floor=row.requiredFloor,code=row.partyRequirement;
    if(page.filter==='mine'&&activeTrialContract(row,at)&&Number.isSafeInteger(floor)&&Number(floor)>0&&
       (code==='teammate_or_companion_combat'||code==='teammate'||code==='novice_teammate')){
      this.contract(true,at,false,Number(floor)<7);
      const allow=code==='teammate_or_companion_combat'&&row.companionEligible===true;
      const until=Math.min(at+120_000,Number(row.expiresAt??row.deadlineAt??Infinity));
      this.rule={id:String(row.sourceId),at,until,floor:Number(floor),route:allow?'companion':code==='novice_teammate'?'novice':'teammate'};
    }else if(row.state==='active'&&Array.isArray(row.missingConditions)&&row.missingConditions.some(x=>typeof x==='string'&&playerRule(x))){
      this.contract(true,at,false,row.missingConditions.some(x=>typeof x==='string'&&fromFirst(x)));
      // A v1 journal sometimes calls the second online player a “伙伴”.
      // It is a planning cue only and can never authorize a solo entry.
      if(page.filter==='mine'&&code===undefined&&row.companionEligible===undefined&&activeTrialContract(row,at)){
        for(const line of row.missingConditions){
          const legacy=typeof line==='string'&&/伙伴组队[（(]需[两二2]人都在线[）)].{0,18}通关试炼塔?第\s*(\d{1,3})\s*层/u.exec(line);
          if(legacy&&Number(legacy[1])>0){
            this.rule={id:String(row.sourceId),at,until:Math.min(at+120_000,Number(row.expiresAt??row.deadlineAt??Infinity)),
              floor:Number(legacy[1]),route:'legacy-online'};
            break;
          }
        }
      }
    }
  }
  /** Only for a resolved companion addressee. A companion can participate
   * without being a player. Do not restrict ordinary invitations to play. */
  playerSeatIssue(text:string,now:number,companionName?:string){
    const rule=this.freshRule(now);
    // A contract may count a companion in combat, but the player /party
    // command still takes an account. No active journal is needed for this.
    const wantsInvite=text.split(/[，,！!。；;\n]/u).some(part=>{
      if(/不能|不要|不可|不必|不用|无需|不需要|无法|别|请勿|例如|之前|上次|刚才|帮忙|帮我|不是|为什么|怎么|没法|不支持/u.test(part))return false;
      const cmd=/\/(?:mycli\s+(?:social|guild)\s+)?party\s+invite\s+([^\s，,。!！?？]+)/iu.exec(part);
      return (!!companionName&&cmd?.[1]===companionName)||/(?:我|来|再|就|先|要|想|能|请|可以|^)(?:邀请你组队|拉你进队|邀你入队)/u.test(part);
    });
    if(wantsInvite)return '未发送。组队邀请只接收玩家账号。伙伴可用跟随或一起参战，不必发玩家邀请。'+(this.ruleHint(now)??'能否计入委托须核对本人当前条件。');
    // An explicitly identified companion may still be invited to accompany
    // the player. Only an ask to fill the two-person requirement is refused.
    if(rule&&rule.route!=='companion'&&/委托/u.test(text)&&/试炼/u.test(text)&&
       /(?:需要|要|需|缺|差)\s*[两二2]个?人(?:组队|一起|都在线|通关)/u.test(text)&&
       /(?:一起去吗|你.{0,5}有空吗|快过来一起开|能.{0,3}过来吗|你来补)/u.test(text)&&
       !/(?:叫|问|帮忙|联系|陪|观战|跟随|护卫|不用|不用来|别来|不必|无需)/u.test(text))
      return '未发送。'+this.ruleHint(now);
    if(!/入队|进队|加入.*队伍|队友|玩家/u.test(text))return;
    if(/帮我(?:叫|问|邀|联系)|不用(?:再)?入队|不必(?:再)?入队|无需(?:再)?入队/u.test(text))return;
    const orders=/(?:^|[，,！!。；;\s])(?:你|请你?|麻烦你?|快点?|赶紧|现在|先|再|可以|能不能|来|赶快){0,3}(?:入队|进队|加入(?:我的?|这个)?队伍)(?:[了吧呀啊呢嘛吗哦啦~～！!，,。？?\s]|$)/u;
    const wantsSeat=orders.test(text)||/(?:还差|缺|需要|还要)\s*(?:一|1|两|2)\s*(?:名|位|个)?(?:在线)?(?:队友|玩家).{0,16}(?:邀请你|请你|邀你|你来|来补)/u.test(text);
    if(!wantsSeat)return;
    return '未发送。该伙伴不是玩家账号，不能要求入队补位。'+(this.ruleHint(now)??
      '按本人委托核对玩家条件。可正常聊天或约同行；无人可组就保留目标，先做不占委托位的事。');
  }
  companionChat(text:unknown,now:number,companionRoute=false){
    if(typeof text!=='string'||!/试炼|集合平台/u.test(text)||!/等你|一起(?:开场|来|打|去|过|组队)|邀请|组队通关/u.test(text))return;
    const rule=this.ruleHint(now);
    if(rule)return rule;
    if(companionRoute&&!playerRule(text)&&this.state.accepted===undefined)
      return '伙伴路线查 guild.exam.status 核实参战与清层凭证，对话本身不算到场。';
    this.state.companionContactAt=now;this.save();
    return '伙伴对话不计入参赛玩家数。需要两名玩家时，另约在线队友并核对同队同平台；等待期间先做独立任务。';
  }
  need(goals:readonly Goal[],now:number){
    const {accepted,observed,companionContactAt}=this.state;
    const contract=accepted!==undefined&&observed!==undefined&&now>=observed&&now-observed<maxAge;
    const invitation=companionContactAt!==undefined&&now>=companionContactAt&&now-companionContactAt<windowMs;
    const team=goals.filter(g=>active(g)&&teamPlan(g.text)&&!/守约协作/u.test(g.text));
    const since=Math.max(contract?accepted:0,invitation?companionContactAt:0,...team.map(focus));
    if(!contract&&!invitation&&!team.length||goals.some(g=>practice(g)&&focus(g)>since))return;
    const rule=contract?this.freshRule(now):undefined;
    const companion=rule?.route==='companion'&&goals.some(g=>active(g)&&g.target==='contract:'+rule.id&&
      /(?:伙伴|女仆).{0,10}(?:参战|协战|共同清层)/u.test(g.text)&&
      !/(?:不|禁|取消|无需|放弃).{0,5}(?:伙伴|女仆)|(?:伙伴|女仆).{0,3}(?:不|未|无法)|玩家组队/u.test(g.text))&&
      !team.some(g=>g.target!=='contract:'+rule.id);
    // A verified personal assignment can have a free-form title. Associate
    // the wait with its exact goal even if no team words occur in that title.
    // This is a planning filter only: never derive consent, entry or credit
    // from a goal, or let resume change the actual invitation/assembly clock.
    const slots=new Set(team.map(g=>g.slot));
    if(rule)for(const g of goals)if(active(g)&&g.target==='contract:'+rule.id)slots.add(g.slot);
    // A reconnect can defer the bound slot pending journal confirmation.
    // Its separately phrased platform wait still depends on assembly. Attach
    // only to the planning view. Do not refresh the attempt or invitation time.
    if(slots.size)for(const g of goals)if(active(g)&&!slots.has(g.slot)){
      const parent=matchingTrialWait(g,goals);
      if(parent&&slots.has(parent.slot))slots.add(g.slot);
    }
    return {companion,attempt:'party-trial:'+(contract?accepted:team[0]?.at??companionContactAt??0),since,slots:[...slots],
      firstFloor:contract&&this.state.firstFloor||team.some(g=>fromFirst(g.text)),
      expiresAt:contract?observed+maxAge:invitation?companionContactAt+windowMs:now+maxAge,
      label:rule?.route==='companion'?'公会试炼·玩家同场或伙伴实际参战':rule?.route==='novice'?'公会试炼·需新人玩家':contract?'公会试炼委托·需两名在线玩家':team.length?'组队试炼·在线玩家':'试炼邀约·伙伴尚未确认'};
  }
}
