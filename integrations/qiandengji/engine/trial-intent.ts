import {createHash} from 'node:crypto';
import {existsSync,mkdirSync,readFileSync,renameSync,writeFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {guildContractReleased} from './guild-contracts.ts';

type Row=Record<string,unknown>;
type Goal={text:string;at?:number;resumedAt?:number;status?:string;slot:number};
type Invitation={account:string;at:number;sent:boolean};
type Intent={accepted?:number;observed?:number;firstFloor?:boolean;maid?:number;invitation?:Invitation};
const windowMs=180_000;
const maxAge=30*60_000;
const active=(g:Goal)=>g.status!=='paused'&&g.status!=='blocked';
const focus=(g:Goal)=>Math.max(g.at??0,g.resumedAt??0);
const playerRule=(text:string)=>/试炼/u.test(text)&&/(?:[两二2]人(?:都)?在线|[两二2](?:人|名(?:玩家|队友))|至少[一1]位队友|组队(?:一起|共同)?通关|party_clear)/u.test(text);
const fromFirst=(text:string)=>/(?:从\s*第?\s*[一1]\s*层开始|通关(?:试炼塔?)?\s*第\s*[1-6一二三四五六]\s*层)/u.test(text);
const practice=(g:Goal)=>active(g)&&!/(?:委托|守约协作|组队|party_clear)/u.test(g.text)
  &&/(?:单人|单刷|独自).{0,10}试炼|试炼.{0,10}(?:单人练习|单刷)/u.test(g.text);

/** A local commitment is a reason to check the roster, never proof of a
 * contract, a companion's consent or a player's presence. No dialogue,
 * account credentials, admission tokens or roster snapshots are saved. */
export class TrialIntent {
  static readonly replyWindow=windowMs;
  private state:Intent={};
  private key?:string;
  private file?:string;
  bind(dir:string,owner:string,now:number){
    if(this.key===owner)return;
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
      if(recent(raw.maid,windowMs))this.state.maid=raw.maid;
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
    if(!needed||newAttempt)this.state.maid=undefined;
    this.state.observed=needed?at:undefined;
    this.save();
  }
  notice(text:string,now:number){
    if(/^已接公会委托：[^。；\n]+[。；]/u.test(text))this.contract(playerRule(text),now,true,fromFirst(text));
    else if(guildContractReleased(text)||text.startsWith('委托交付成功！'))this.contract(false,now);
  }
  // Called only for validated, fresh self journal pages. A team contract can
  // lack a runId. Its missing conditions still constrain *planning*.
  journal(page:Row,at:number,world:string,uuid:string){
    if(!['mine','all','guild'].includes(String(page.filter)))return;
    const items=page.items as Row[];
    const contracts=items.filter(r=>r.group==='guild'&&r.sourceSystem==='contract'&&r.itemId==='contract:'+r.sourceId
      &&(!r.worldKey||r.worldKey===world)&&(!r.subjectUuid||r.subjectUuid===uuid)
      &&['active','in_progress','ready_to_claim','ready_to_turn_in'].includes(String(r.journalState??r.state)));
    const row=contracts[0],counts=page.counts as Row|undefined;
    if(!items.some(r=>r.sourceSystem==='contract')&&page.filter==='mine'&&page.pages===1&&counts?.sourcesPending===0&&items.length===counts.accepted)
      this.contract(false,at);
    if(contracts.length!==1)return;
    if(row.journalState==='ready_to_claim'||row.journalState==='ready_to_turn_in'||row.remaining===0)this.contract(false,at);
    else if(row.state==='active'&&Array.isArray(row.missingConditions)&&row.missingConditions.some(x=>typeof x==='string'&&playerRule(x)))
      this.contract(true,at,false,row.missingConditions.some(x=>typeof x==='string'&&fromFirst(x)));
  }
  maidChat(text:unknown,now:number,companionRoute=false){
    if(typeof text!=='string'||!/试炼|集合平台/u.test(text)||!/等你|一起(?:开场|来|打|去|过|组队)|邀请|组队通关/u.test(text))return;
    if(companionRoute&&!playerRule(text)&&this.state.accepted===undefined)
      return '伙伴路线查 guild.exam.status 核实参战与清层凭证，对话本身不算到场。';
    this.state.maid=now;this.save();
    return '女仆对话不计入参赛玩家数。需要两名玩家时，另约在线队友并核对同队同平台；等待期间先做独立任务。';
  }
  need(goals:readonly Goal[],now:number){
    const {accepted,observed,maid}=this.state;
    const contract=accepted!==undefined&&observed!==undefined&&now>=observed&&now-observed<maxAge;
    const invitation=maid!==undefined&&now>=maid&&now-maid<windowMs;
    const team=goals.filter(g=>active(g)&&playerRule(g.text)&&!/守约协作/u.test(g.text));
    const since=Math.max(contract?accepted:0,invitation?maid:0,...team.map(focus));
    if(!contract&&!invitation&&!team.length||goals.some(g=>practice(g)&&focus(g)>since))return;
    return {attempt:'party-trial:'+(contract?accepted:team[0]?.at??maid??0),since,slots:team.map(g=>g.slot),
      firstFloor:contract&&this.state.firstFloor||team.some(g=>fromFirst(g.text)),
      expiresAt:contract?observed+maxAge:invitation?maid+windowMs:now+maxAge,
      label:contract?'公会试炼委托·需两名在线玩家':team.length?'组队试炼·在线玩家':'试炼邀约·同伴尚未确认'};
  }
}
