import {createHash} from 'node:crypto';
import { QIANDENGJI_SERVER_QUERIES } from './server-query.ts';
import type { TrialSearchState } from './trial-search.ts';

type Goal={kind?:string|null;text:string;target?:string|null};
type Trial=ReturnType<TrialSearchState['facts']>;
type Row=Record<string,unknown>;
type Kind='main'|'contract'|'exam'|'village'|'trial';
type Progress={kind:Kind;id:string;runId:string|null;floor?:number;phase:string;expiresAt:number|null;
  observedAt:number;blockedBy:string|null;next:string|null;reward:string;verified:boolean};
const obj=(v:unknown):v is Row=>!!v && typeof v==='object' && !Array.isArray(v);
const id=(v:unknown)=>typeof v==='string'&&/^[\w:.-]{1,100}$/u.test(v)?v:null;
const time=(n:unknown)=>Number.isSafeInteger(n)&&Number(n)>0&&Number(n)<8640000000000000?Number(n):null;
const cmd=(s:unknown)=>typeof s==='string'&&/^\/mycli [\w .:-]{1,112}$/u.test(s)?s:null;
const kindOf=(v:unknown):Kind|undefined=>v==='assessment'?'exam':v==='contract'?'contract':
  v==='story'||v==='mainline'||v==='main'?'main':undefined;
function reward(r:Row){
  return r.rewardClaimed===true?'claimed':r.rewardClaimed===false?'unclaimed':id(r.rewardStatus)??'unknown';
}
function goalKind(goal:Goal):Kind|undefined{
  const value=[goal.kind,goal.target,goal.text].join(' ');
  if(/trial_tower|试炼塔/.test(value))return 'trial';
  if(/公会考试|公会实操|晋级考|\b(?:exam|assessment)\b/.test(value))return 'exam';
  if(/村民委托|村庄委托|\bvq_/.test(value))return 'village';
  if(/公会委托|\bcontract\b/.test(value))return 'contract';
  if(/主线任务|主线第|\bmainline\b/.test(value))return 'main';
}

/** Receives only trusted server notices, scoped to one live connection and actual world.
 * Do not infer a claim, promotion, construction right or acceptance from a goal string. */
export class RpgProgress {
  private records=new Map<string,Progress>();
  private sequence=new Map<string,number>();
  private world='';
  private site?:{checkedAt:number;at:number[];allowed:boolean;reason:string|null};
  private supply?:{at:number;category:string;materials:string[]};
  reset(){this.records.clear();this.sequence.clear();this.site=undefined;this.supply=undefined;this.world='';}
  bind(world:string){
    if(world!==this.world){this.reset();this.world=world;}
  }
  private store(row:Progress){
    const key=row.kind+':'+row.id;
    if((this.records.get(key)?.observedAt??0)>row.observedAt)return;
    if(row.kind==='exam')for(const [k,v]of this.records)if(v.kind==='exam')this.records.delete(k);
    this.records.delete(key);
    if(this.records.size>=24)this.records.delete(this.records.keys().next().value!);
    this.records.set(key,row);
  }
  observe(text:string,username:string,uuid:string|undefined,now=Date.now()){
    if(!this.world||!uuid||!username||text.length>65536)return;
    const wire=/^MC_(GUILD_EXAM|JOURNAL|TASK_STATE|VILLAGE_GUILD|GUILD_CHEST_EVENT|LAND_ACCESS) (\{[^\r\n]*\})$/u.exec(text);
    if(!wire)return;
    let v:unknown;
    try{v=JSON.parse(wire[2]);}catch{return;}
    if(!obj(v))return;
    if(wire[1]==='LAND_ACCESS'){
      if(v.action==='place'&&v.world===this.world&&[v.x,v.y,v.z].every(Number.isSafeInteger)
        &&(v.status==='deny'&&v.allowed===false||v.status==='allow_likely'&&v.allowed===true))
        this.site={checkedAt:now,at:[Number(v.x),Number(v.y),Number(v.z)],allowed:v.allowed===true,reason:id(v.reason)};
      return;
    }
    if(v.schemaVersion!==1)return;
    if(wire[1]==='GUILD_CHEST_EVENT'){
      if(v.type!=='guild_chest_access'||v.actorUuid!==uuid||v.action!=='deposit'||!Array.isArray(v.deposited))return;
      const materials=v.deposited.slice(0,4).flatMap(x=>obj(x)&&id(x.material)&&time(x.quantity)?[String(x.material)+'×'+x.quantity]:[]);
      if(materials.length)this.supply={at:now,category:id(v.category)??'?',materials};
      return;
    }
    if(wire[1]==='VILLAGE_GUILD'){
      if(v.source!=='villager_quests'||v.action!=='info'||v.status!=='observed'||!obj(v.card))return;
      const card=v.card;
      if(!obj(card.location)||card.location.world!==this.world||!id(card.id)||!id(card.status))return;
      if(v.subjectUuid!==undefined&&v.subjectUuid!==uuid)return;
      // Individual cards are a sighting, not evidence of who accepted or claimed a reward.
      this.store({kind:'village',id:String(card.id),runId:null,phase:'observed_'+card.status,
        expiresAt:time(card.deadlineAt),observedAt:now,blockedBy:'ownership_unverified',next:cmd(card.nextCommand),
        reward:'unknown',verified:false});
      return;
    }
    if(v.subjectUuid!==uuid||v.scope!=='self')return;
    if(v.worldKey!==undefined&&v.worldKey!==this.world)return;
    const ingest=(r:Row,kind:Kind,key:string,at=now)=>{
      const phase=id(r.phase)??id(r.state);
      if(!phase)return;
      const runId=id(r.runId);
      const expired=!!time(r.expiresAt)&&Number(r.expiresAt)<=now;
      const reason=id(r.reason);
      // "submitted", "available", "ready" and a historical result are never acceptance.
      const verified=!!runId&&!expired&&r.durableConfirmed!==false&&
        (kind==='exam'? phase==='passed' && r.reason!=='timeout':phase==='completed'&&r.durableConfirmed===true);
      this.store({kind,id:key,runId,phase,observedAt:at,expiresAt:time(r.expiresAt)??time(r.deadlineAt),
        blockedBy:reason&&reason!=='ok'?reason:id(r.blockedBy),next:cmd(r.nextCommand),reward:reward(r),verified});
    };
    if(wire[1]==='TASK_STATE'){
      const kind=kindOf(v.sourceSystem),key=id(v.sourceId),session=id(v.sessionId),at=time(v.observedAt);
      if(!kind||!key||!session||!at||at>now+5000||now-at>120000||v.kind!=='task_transition'||v.durableConfirmed!==true||
        !Number.isSafeInteger(v.sequence)||Number(v.sequence)<=(this.sequence.get(session)??-1))return;
      if(!this.sequence.has(session)&&this.sequence.size>=8)this.sequence.delete(this.sequence.keys().next().value!);
      this.sequence.set(session,Number(v.sequence));
      ingest(v,kind,key,at);return;
    }
    if(wire[1]==='GUILD_EXAM'){
      if(v.type!=='status'||!id(v.examId)||!QIANDENGJI_SERVER_QUERIES.find(q=>q.id==='guild.exam.status')!.matchReply(text,[],username))return;
      ingest(v,'exam',String(v.examId));return;
    }
    if(wire[1]==='JOURNAL'){
      const args=v.filter==='all'? [String(v.page)] : [String(v.filter),String(v.page)];
      if(!QIANDENGJI_SERVER_QUERIES.find(q=>q.id==='journal')!.matchReply(text,args,username))return;
      if(v.page===1 && v.pages===1 && v.filter==='all')for(const [k,r] of this.records)if(r.kind!=='village')this.records.delete(k);
      for(const item of v.items as Row[]){
        const kind=kindOf(item.sourceSystem), key=id(item.sourceId);
        if(kind&&key)ingest(item,kind,key);
      }
    }
  }
  facts(trial:Trial,now=Date.now()){
    const rows:Progress[]=[];
    if('run' in trial&&trial.fresh&&trial.run&&trial.revision!==null&&(trial.active&&trial.participant||trial.terminal)){
      rows.push({kind:'trial',id:'trial_tower',runId:trial.run,floor:trial.floor,phase:trial.terminal?.outcome??
        (trial.floorCleared?'floor_clear':'active'),expiresAt:null,observedAt:trial.observedAtMs,
        blockedBy:trial.terminal?.reason??null,next:'trial.status',reward:'unknown',
        verified:trial.terminal?.outcome==='won'&&trial.terminal.reason==='cleared'});
    }
    for(const row of [...this.records.values()].reverse()){
      if(now-row.observedAt>120000||now<row.observedAt-5000)continue;
      rows.push(row.expiresAt!==null&&now>=row.expiresAt&&!row.verified?
        {...row,phase:'expired',blockedBy:'timeout',verified:false,next:row.kind==='exam'?'guild.exam.status':'journal'}:{...row});
    }
    return rows;
  }
  brief(rows:Progress[]){
    if(!rows.length)return '';
    return '[本服当前实证，奖励未知不作已领] '+rows.slice(0,4).map(r=>r.id+'@'+(r.runId??'场次待查')+
      (r.floor?' 第'+r.floor+'层':'')+' '+r.phase+(r.blockedBy?' 阻碍 '+r.blockedBy:'')+
      (r.expiresAt?' 截止 '+new Date(r.expiresAt).toISOString():'')+' 奖励 '+r.reward+' 下一步 '+(r.next??'journal')).join('\n');
  }
  coBuild(building:boolean,now=Date.now()){
    if(!building)return;
    const site=this.site&&now-this.site.checkedAt<60000?this.site:undefined;
    const supply=this.supply&&now-this.supply.at<120000?this.supply:undefined;
    return {site,supply,text:'[共建] mc_co_build plan 绑定项目。'+(site?site.at.join(',')+(site.allowed?' 单格可能允许':' 禁放 '+site.reason)+'。':'')+
      '选址先查 /mycli protect place X Y Z --verbose --json，确认地基范围及授权。问清伙伴意愿，分别认领供料、主体、验收，约定写入目标。'+
      (supply?'本人公箱已存 '+supply.materials.join('、')+'，不等于工地签收。':'供料按同箱存取回执核对。')+
      '按锚点核对实测缺格，考试另验。获同意后用告示牌署名实际贡献者。'};
  }

  private match(goal:Goal,trial:Trial,now:number){
    const kind=goalKind(goal);
    const rows=this.facts(trial,now).filter(r=>r.kind===kind);
    const target=goal.target?.trim();
    const explicit=rows.filter(r=>r.id===target||goal.text.split(/[^a-z0-9_.:-]+/i).includes(r.id));
    if(explicit.length===1)return explicit[0];
    if(kind==='trial')return rows[0];
    if(kind==='exam'&&!/\b[a-z]+_[a-z]+\b/.test(goal.text)&&!target&&rows.length===1)return rows[0];
    return undefined;
  }
  scope(goal:Goal,trial:Trial,now=Date.now()){
    const row=this.match(goal,trial,now);
    if(!row?.runId||['expired','interrupted','failed','lost','aborted'].includes(row.phase))return;
    return row.kind+':'+createHash('sha256').update(JSON.stringify([this.world,row.kind,row.id,row.runId])).digest('hex');
  }
  rejection(goal:Goal,action:'done'|'milestone',trial:Trial,milestone?:string,binding?:string,now=Date.now()){
    const kind=goalKind(goal);
    if(!kind)return null;
    const text=action==='done'?goal.text:milestone??'';
    if(action==='milestone'&&!/验收|通关|通过考试|交付委托|第\s*\d+\s*层|领奖/.test(text))return null;
    const row=this.match(goal,trial,now);
    const query=kind==='trial'?'trial.status':kind==='exam'?'guild.exam.status':'journal';
    const reject=(why:string)=>why+'。先查 mc_query '+query+'，按原任务和场次核对，不能把完成一步、历史成绩或已提交当验收。';
    if(!row?.runId||row.phase==='expired')return reject('没有该目标的有效场次');
    if(binding&&!['failed','lost','aborted','interrupted'].includes(row.phase)&&this.scope(goal,trial,now)!==binding)return reject('场次已变更');
    if(/领奖|领取奖励/.test(text)&&row.reward!=='claimed')return reject('未确认奖励领取');
    if(kind==='trial'){
      const floor=Math.max(0,...Array.from(text.matchAll(/(?:第|到|至)\s*(\d+)\s*层/g),m=>Number(m[1])));
      if(/击败|击杀|打败/.test(text))return reject('本层回执不证明指定目标击败归属');
      if(floor){
        if(!row.floor||row.floor<floor)return reject('没有到达目标层的证据');
        if(!/击败|击杀|打败|通关|清空|打通|清掉|清完|通过|战胜/.test(text)&&['active','floor_clear'].includes(row.phase))return null;
        if(row.phase==='floor_clear'&&row.floor===floor&&!/击败|击杀|打败/.test(text))return null;
      }
    }
    return row.verified?null:reject('本场未确认验收成功，状态 '+row.phase);
  }
}
