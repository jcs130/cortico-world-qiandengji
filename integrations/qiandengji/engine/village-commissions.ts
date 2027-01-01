import {createHash} from 'node:crypto';

/** Personal village orders are distinct from the public village board and
 * from regular guild contracts. Never promote a sighting to a personal order. */
type Point=readonly [number,number,number];
type Viewer={ownerUuid:string;worldKey:string;revision:number;connection:number;at?:Point;gotoWithin?:boolean};
type IssuerReach={at:Point;radius:number;near:boolean};
type Card={id:string;deadlineAt:number;status:string;type:string;quantity:number;progress:number;target?:string;issuer?:IssuerReach};
type Order={card:Card;state:'open'|'mine'|'unknown'|'released'|'complete';seen:number;
  asked?:number;checked?:number;away?:boolean;settlement?:string;review?:string};
const session=(v:Viewer)=>JSON.stringify([v.ownerUuid,v.worldKey,v.revision,v.connection]);
const status='/mycli guild village status';
const list='/mycli guild village list';
const guildRoot='/mycli guild village ';
const idPattern=/^vq_[a-f0-9]{16}$/iu;
/** The village emergency command and the guild order API are different
 * namespaces. Return corrective commands only, never transform a write. */
function syntaxIssue(raw:string){
  const match=/^\/mycli\s+(?:(village\s+quests?)|(?:guild|公会|工会)\s+village)(?:\s+(\S+))?(?:\s+(\S+))?(\s.*)?$/iu.exec(raw);
  if(!match)return;
  const [,legacy,verb,ref,rest]=match;
  const op=verb?.toLowerCase(),key=ref?.toLowerCase();
  const keyed=op==='info'||op==='accept'||op==='deliver';
  if(!legacy && (!keyed||!ref||!/^\d+$/u.test(ref)))return;
  const exact=keyed&&key&&idPattern.test(key)&&!rest;
  const correct=exact?guildRoot+op+' '+key:op==='status'?status:list;
  return '未发送。村民单用公会命令，完整编号不是列表序号。'+(op==='deliver'?'先用 '+status+' 查本人在办，村民会移动，勿追旧坐标。':'')
    +'核对后可用 '+correct+'。'+(op==='accept'?'收到本人接单回执后再出发。':'');
}

const target=/^\/(?:villagerquests:)?(?:vq|委托|villagerquests)\s+(abandon|accept)(?:\s+(?:vq_)?([a-f0-9]{4,16}))?(?:\s|$)/iu;
const acceptance=/^\/mycli\s+(?:guild|公会|工会)\s+village\s+accept\s+(vq_[a-f0-9]{16})\s*$/iu;
const delivery=/^\/mycli\s+(?:guild|公会|工会)\s+village\s+deliver\s+(vq_[a-f0-9]{16})(?:\s|$)/iu;
const fresh=(row:Order,now:number)=>now<row.card.deadlineAt&&now>=row.seen-2000&&(row.review!==undefined||now-row.seen<900_000);
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
// A floored card coordinate is a navigation landmark, never delivery proof.
// A moving issuer and a player's fractional position can change the answer.
function issuerReach(location:Record<string,unknown>):IssuerReach|undefined{
  const {x,y,z,deliverRadius,withinDeliverRadius}=location;
  if(![x,y,z].every(Number.isSafeInteger)||Math.abs(Number(x))>30_000_000||Math.abs(Number(z))>30_000_000||
     Math.abs(Number(y))>4096||typeof deliverRadius!=='number'||!Number.isFinite(deliverRadius)||
     deliverRadius<2||deliverRadius>64||typeof withinDeliverRadius!=='boolean')return;
  return {at:[Number(x),Number(y),Number(z)],radius:deliverRadius,near:withinDeliverRadius};
}
function reachHint(row:Order,view:Viewer,now:number){
  const loc=row.card.issuer;
  if(!loc||row.card.progress>=row.card.quantity||now-row.seen>30_000)return '';
  const distance=view.at?Math.hypot(...loc.at.map((v,i)=>v-view.at![i]!)):Infinity;
  const attempt='交货半径 '+loc.radius+' 格。';
  if(!row.away&&loc.near&&distance<=loc.radius+1.75&&now-row.seen<8000)
    return attempt+'回包时已在范围，备齐可直接尝试交付。';
  // Leave a margin for the floored coordinates. If the server just refused
  // a hand-in, don't recommend the same already-satisfied movement again.
  const within=Math.min(16,Math.floor(loc.radius)-(row.away?2:1));
  if(within<1||distance<=within)
    return attempt+'已靠近但距离未确认，先查 '+status+'，勿追旧点。';
  if(!view.gotoWithin)return attempt+'沿可通行处靠近后查本人委托确认范围。';
  return attempt+'备齐后可走到附近 '+JSON.stringify({skill:'goto',at:loc.at,within,walkOnly:true})+'。';
}
function card(value:unknown,view:Viewer,now:number,allowUnloaded=false):Card|undefined{
  if(!object(value)||typeof value.id!=='string'||!/^vq_[a-f0-9]{16}$/.test(value.id)
    ||typeof value.status!=='string'||typeof value.type!=='string'
    ||(value.location===undefined? !allowUnloaded : !object(value.location)||value.location.world!==view.worldKey)
    ||value.subjectUuid!==undefined&&value.subjectUuid!==view.ownerUuid
    ||!Number.isSafeInteger(value.deadlineAt)||Number(value.deadlineAt)<=now
    ||!Number.isSafeInteger(value.quantity)||Number(value.quantity)<=0
    ||!Number.isSafeInteger(value.progress)||Number(value.progress)<0)return;
  return {id:value.id,status:value.status,type:value.type,deadlineAt:Number(value.deadlineAt),
    quantity:Number(value.quantity),progress:Number(value.progress),issuer:object(value.location)?issuerReach(value.location):undefined,
    ...(typeof value.target==='string'&&value.target.length<=160?{target:value.target}:{})};
}

function orderScope(c:Card,view:Viewer){
  const identity=[view.ownerUuid,view.worldKey,c.id,c.type,c.target,c.quantity,c.deadlineAt];
  return 'village:'+createHash('sha256').update(JSON.stringify(identity)).digest('hex');
}
type Lead={slot?:number;revision?:number;text:string;target?:string|null;status?:string;evidenceScope?:string;at?:number;
  plan?:{steps:readonly {do:string;judgment?:string|null;state?:string}[]}|null};
// A draft may remember an old target after the planner changed only its
// description. Never choose one of two identifiers by title, NPC or location.
function ids(goal:Lead):string[] {
  if (goal.evidenceScope && !goal.evidenceScope.startsWith('village:'))return [];
  const explicit=goal.target?.trim().toLowerCase();
  const refs=new Set<string>();
  if(explicit&&/^vq_[a-f0-9]{16}$/.test(explicit))refs.add(explicit);
  for (const m of (goal.text??'').matchAll(/\bvq_[a-f0-9]{16}\b/gi))refs.add(m[0].toLowerCase());
  return [...refs];
}
/** Slot numbers are reusable. Another job's settlement must not dispose
 * of a village request. A real dependency or a deliberate cancellation may
 * mention both jobs without claiming this village request was completed. */
export function wrongVillageSettlement(g:Lead,reason:string){
  const keys=ids(g);
  if(!keys.length)return;
  const named=[...reason.matchAll(/\bvq_[a-f0-9]{16}\b/gi)].map(m=>m[0].toLowerCase());
  if(named.some(id=>keys.includes(id)))return;
  if(!/(?:村庄收购单|\bcontract:[\w.:-]+|\bvq_[a-f0-9]{16}\b)(?:[」”）)]?\s*)(?:已|已经)(?:完成|达成|交付|结束|领奖)/iu.test(reason))return;
  if(/(?:此单|本单|验收条件|本目标|此目标|本人目标|目标\s*#?\d+)\s*(?:已|已经)(?:完成|达成|交付|结束|满足)/u.test(reason)||
     /^(?:村庄收购单|\bcontract:[\w.:-]+|\bvq_[a-f0-9]{16})已(?:完成|达成|交付|结束|领奖)[。！!]?\s*$/iu.test(reason.trim())){
    return '当前是村民委托，另一张委托的完成消息不能作为本单阻塞或取消的依据。用 '+status+' 核对本人编号与进度。';
  }
}

export function villageReferenceIssue(goal:Lead){
  if(ids(goal).length>1)return '村民单编号冲突。先查 '+status+'，核实本人在办后 revise 同时修订 target、text 与计划。未核实先 pause，不沿旧坐标找人。';
  return null;
}
export function villagePlanKey(goal:Lead){
  const refs=ids(goal);
  return refs.length===1?'village:'+refs[0]:undefined;
}

// A slot can be recycled and an edit can change the job even in place.
// A recheck belongs to an existing version, never a prospect or a new goal.
function reviewable(g:Lead){
  return !g.status||g.status==='active'||g.status==='blocked';
}
function reviewKey(goal:Lead){
  if(!goal.evidenceScope||!/^village:[a-f0-9]{64}$/u.test(goal.evidenceScope)||
    !Number.isSafeInteger(goal.at)||!Number.isSafeInteger(goal.slot)||!Number.isSafeInteger(goal.revision??1)||
    !deliveryIntent(goal)||ids(goal).length!==1)return;
  const [id]=ids(goal);
  if(ids({text:goal.target??''}).some(key=>key!==id))return;
  return JSON.stringify([goal.evidenceScope,goal.slot,goal.at,goal.revision??1,id]);
}

function deliveryIntent(g:Lead){
  if(g.evidenceScope&&!g.evidenceScope.startsWith('village:'))return false;
  const text=g.text??'';
  if(!ids(g).length&&!/(?:村庄|村民)(?:的)?委托/u.test(text+' '+(g.target??'')))return false;
  // A deliberate plan to check or take an order is not a claim of ownership.
  if(/(?:核对是否|查看是否|查询是否|能否接|尚未接|先接|待接|尝试接|考虑接|复盘|历史记录)/u.test(text)
    ||/^(?:查询|查看|核对|确认|检查).{0,50}(?:是否|在办列表|接单状态|进度)[^，。；]*$/u.test(text))return false;
  return /(?:送|交付|交单|提交|上交|完成|交货|在办|已接)/u.test(text);
}

const noBinding='送货目标未绑定村民单。先查 '+status+'，匹配本人单后将完整 vq_ 编号写进 target。没有在办就看 '+list+'，接单并等确认再出发。坐标不是接单回执。';

export class VillageCommissions {
  private limit?:{id:string;at:number};
  private pending?:{id:string;at:number};
  /** An offer isn't an assignment. A settlement can verify an existing
   * binding, but must never enroll a fresh goal after the hand-in. */
  binding(goal:Lead,view:Viewer|undefined,now:number){
    if(!view||session(view)!==this.scope||!deliveryIntent(goal))return;
    const refs=ids(goal);
    const row=refs.length===1?this.rows.get(refs[0]):undefined;
    if(!row||!fresh(row,now)||row.card.type!=='gather'||!row.card.target)return;
    const key=orderScope(row.card,view);
    if(row.review&&row.review!==reviewKey(goal))return;
    if(row.state==='mine'||row.settlement===key&&goal.evidenceScope===key)return key;
  }
  /** undefined leaves unrelated claims to the ordinary game evidence gate. */
  deliveryRejection(goal:Lead,view:Viewer|undefined,now:number,action:'done'|'milestone',step=''){
    if(!deliveryIntent(goal)&&!goal.evidenceScope?.startsWith('village:'))return;
    if(action==='milestone'&&!/(?:送达|送交|交付|交单|提交|上交|完成委托|委托完成|整单|验收|领奖|奖励|deliver)/iu.test(step))return;
    const scope=this.binding(goal,view,now);
    const row=this.rows.get(ids(goal)[0]);
    if(!scope||scope!==goal.evidenceScope||!row||row.state!=='complete'||row.settlement!==scope||
      goal.at!==undefined&&goal.at>row.seen)
      return '缺少原单本人足额交付回执。查 '+status+'，材料齐、到达或退出在办都不能证明完成。';
    const claim=action==='done'?[goal.text,...(goal.plan?.steps??[]).filter(x=>x.state!=='skipped').flatMap(x=>[x.do,x.judgment])].join(' '):step;
    if(/(?:奖励|领奖|申领|领取|声望|入账|入箱|副本|试炼|通关|证书|组队|协作|\bcontract:)/iu.test(claim)
      ||ids({text:claim}).some(id=>id!==row.card.id))
      return '仅核实本单交付。奖励及其他条件另查对应回执。';
    return null;
  }
  /** Lets the original blocked slot enter review. Does not advance its plan. */
  canReview(goal:Lead,view:Viewer|undefined,now:number){
    const binding=this.binding(goal,view,now);
    return !!binding&&binding===goal.evidenceScope&&this.rows.get(ids(goal)[0])?.settlement===binding;
  }
  dispatchIssue(goal:Lead,view:Viewer|undefined,now:number){
    if(!deliveryIntent(goal))return;
    const refs=ids(goal);
    if(refs.length!==1)return noBinding;
    const id=refs[0],state=view&&this.known(id,view,now);
    if(state==='mine')return;
    if(view&&this.scope===session(view)&&this.limit?.id===id&&now>=this.limit.at-2000&&now-this.limit.at<180_000)
      return this.hint(view,now);
    if(state==='complete')return '已确认此单交付，勿再出发。请核对原目标和奖励状态。';
    if(state==='open')return '公开待接，未核实本人接单。先查 '+status+'，有空位再用 '+guildRoot+'accept '+id+'，等本人接单回执再出发。';
    return '村民单尚无本人在办凭据。先查 '+status+'，不要按旧坐标追人或连续提交。';
  }
  /** Only a complete personal response can attest absence. A public page
   * can show an open offer, never assignment or completion. */
  private personal?:{at:number;ids:Set<string>};
  private board?:{at:number;open:Map<string,number>};
  private queried?:string;
  private known(id:string,view:Viewer,now:number){
    if(session(view)!==this.scope)return;
    const row=this.rows.get(id);
    if(row&&fresh(row,now))return row.state;
    const own=this.personal;
    if(own&&now>=own.at-2000&&now-own.at<180_000&&!own.ids.has(id))return 'released';
    const list=this.board;
    if(list&&now>=list.at-2000&&now-list.at<180_000&&(list.open.get(id)??0)>now)return 'open';
  }
  defer(goal:Lead,view:Viewer|undefined,now:number){
    if(!view||goal.status&&goal.status!=='active')return;
    const refs=ids(goal);
    if(refs.length!==1)return deliveryIntent(goal)?noBinding:undefined;
    const state=this.known(refs[0],view,now);
    if((state==='open'||!state&&goal.status==='active')&&deliveryIntent(goal))return this.dispatchIssue(goal,view,now);
    if(state==='released' && !/(?:领取结果|核对是否|核实是否|曾经|历史|曾交付|核对奖励|查奖励)/u.test(goal.text))return '村民单未列入本人在办，保留记录，勿追旧落点。不能据此确认已交付。';
    if(state==='unknown')return '归属变动待核。先查 '+status+'，勿重复接单或提交。';
    // A plan to inspect or to accept an open offer is still legitimate.
    if(state==='open'&&/(?:已接|在办|交付|交单|送达|送去|提交|当前委托|本人委托)/u.test(goal.text)
      &&!/(?:是否|尚未|先接|尝试接|待接|查询|查看|核对能否)/u.test(goal.text))
      return '这是公开待接单，不在本人名下。核对 '+status+'，要做需先接取，勿直接跑交付。';
  }
  /** One optional private status read per connection on entry, never from
   * prompt generation. Only a matching goal can authorize this observation. */
  initialRead(goals:readonly Lead[],view:Viewer|undefined,now:number){
    if(!view||!view.ownerUuid||!view.worldKey||this.queried===session(view))return;
    const pending=(plans:readonly Lead[],at:number)=>plans.some(g=>
      (!g.status||g.status==='active') && (ids(g).some(id=>!this.known(id,view,at))||
        deliveryIntent(g)&&!ids(g).length&&!(session(view)===this.scope&&this.personal&&at>=this.personal.at-2000&&at-this.personal.at<180_000)));
    if(!pending(goals,now))return;
    const key=this.queried=session(view);
    return {command:status,valid:(latest:readonly Lead[],current:Viewer|undefined,t:number)=>
      !!current&&this.queried===key&&session(current)===key&&t>=now&&t-now<=5000&&pending(latest,t)};
  }

  // One exact read per restored revision. No polling, no side effects from
  // projecting facts, and no lookups by issuer, title or a shortened id.
  private readonly reviewed=new Map<string,number|null>();
  private checking?:{id:string;key:string;sent:number};
  /** Only hold a retirement briefly while an authorized read is queued or in flight. */
  reviewing(goal:Lead,view:Viewer,now:number){
    const key=reviewKey(goal);
    if(!key||session(view)!==this.scope)return false;
    if(this.checking?.key===key)return now>=this.checking.sent&&now-this.checking.sent<10_000;
    const queued=this.reviewed.get(key);
    return queued!=null&&now>=queued&&now-queued<5000;
  }
  detailRead(goals:readonly Lead[],view:Viewer|undefined,now:number,allowed:(command:string)=>boolean=()=>true){
    if(!view?.ownerUuid||!view.worldKey)return;
    const scope=session(view);
    if(scope!==this.scope){this.reset();this.scope=scope;}
    if(this.reviewed.size>=8||this.checking&&now-this.checking.sent<10_000)return;
    const eligible=(g:Lead,t:number)=>{
      if(!reviewable(g)||!reviewKey(g)||Number(g.at)>t)return false;
      const state=this.known(ids(g)[0],view,t);
      return state!=='mine'&&state!=='open'&&!this.canReview(g,view,t);
    };
    const goal=goals.find(g=>eligible(g,now)&&!this.reviewed.has(reviewKey(g)!));
    if(!goal)return;
    const key=reviewKey(goal)!,id=ids(goal)[0];
    const command=guildRoot+'info '+id;
    if(!allowed(command))return;
    this.reviewed.set(key,now);
    let used=false;
    return {command,begin:(latest:readonly Lead[],v:Viewer|undefined,t:number)=>{
      if(used||!v||session(v)!==scope||scope!==this.scope||!this.reviewed.has(key)||t<now||t-now>5000||
        this.checking&&t-this.checking.sent<10_000||
        !latest.some(g=>reviewKey(g)===key&&eligible(g,t)))return false;
      used=true;
      this.reviewed.set(key,null);
      this.checking={id,key,sent:t};
      return true;
    },failed:()=>{if(this.checking?.key===key)this.checking=undefined;}};
  }

  private scope='';
  private latest=0;
  private readonly rows=new Map<string,Order>();
  reset(){this.reviewed.clear();this.checking=undefined;this.scope='';this.latest=0;this.rows.clear();this.board=undefined;this.personal=undefined;this.queried=undefined;this.limit=undefined;this.pending=undefined;}
  /** Called only on the server feedback channel, after chat provenance checks. */
  observe(text:string,view?:Viewer,now=Date.now(),goals?:()=>readonly Lead[]){
    if(!view||!text.startsWith('MC_VILLAGE_GUILD '))return;
    let v:unknown;
    try{v=JSON.parse(text.slice('MC_VILLAGE_GUILD '.length));}catch{return;}
    if(!object(v)||v.schemaVersion!==1||v.source!=='villager_quests'
      ||v.worldKey!==undefined&&v.worldKey!==view.worldKey||v.subjectUuid!==undefined&&v.subjectUuid!==view.ownerUuid
      ||!Number.isSafeInteger(v.observedAt))return;
    const at=Number(v.observedAt),scope=session(view);
    if(at>now+2000||at<now-90_000||scope===this.scope&&at<this.latest)return;
    // GuildBoard.select returns a completed card only to its assignee.
    // observedAt dates this recheck, NOT the hand-in. A board listing, an
    // empty status, a free-standing detail or a second assignment never counts.
    if(v.action==='info'&&v.status==='observed'&&object(v.card)&&v.card.status==='completed'){
      const q=this.checking;
      if(!q||scope!==this.scope||q.id!==v.card.id||now<q.sent||now-q.sent>10_000||at<q.sent-2000)return;
      this.checking=undefined;
      const goal=goals?.().find(g=>reviewKey(g)===q.key&&reviewable(g));
      if(!goal)return;
      // The NPC can be unloaded. In that case the saved hash must still
      // validate this exact server-side order against the current world.
      const c=card(v.card,view,now,true);
      if(!c||c.type!=='gather'||!c.target||c.progress!==c.quantity||orderScope(c,view)!==goal.evidenceScope)return;
      delete c.issuer;
      this.latest=at;
      this.rows.delete(q.id);
      this.rows.set(q.id,{card:c,state:'complete',seen:at,settlement:goal.evidenceScope,review:q.key});
      if(this.rows.size>64)this.rows.delete(this.rows.keys().next().value!);
      return;
    }
    const personal=v.action==='status'&&v.status==='observed'&&Array.isArray(v.active);
    if(v.action==='list'&&v.status==='observed'&&Array.isArray(v.cards)){
      // Do not clobber a newer or personal record, including unacknowledged
      // acceptance. A page reports only the IDs actually seen on that page.
      if(v.cards.length>64||this.scope===scope&&this.board&&at<this.board.at)return;
      const open=new Map<string,number>();
      for(const x of v.cards){
        const c=card(x,view,now);
        if(c?.status==='open')open.set(c.id,c.deadlineAt);
      }
      if(scope!==this.scope){this.reset();this.scope=scope;}
      this.board={at,open};
      return;
    }
    if(v.action==='accept'&&v.status==='player_limit'){
      const rejected=card(v.card,view,now);
      if(!rejected||rejected.status!=='open')return;
      if(scope!==this.scope){this.reset();this.scope=scope;}
      this.latest=at;
      this.limit={id:rejected.id,at};
      if(this.pending?.id===rejected.id)this.pending=undefined;
      return;
    }
    if(personal&&(v.pages!==undefined&&v.pages!==1||v.page!==undefined&&v.page!==1||
      v.total!==undefined&&v.total!==(v.active as unknown[]).length||v.truncated===true||v.hasMore===true))return;
    const input=personal?v.active as unknown[]:[v.card];
    if(input.length>64)return;
    const orders:Card[]=[];
    for(const x of input){
      const c=card(x,view,now);
      if(!c||personal&&c.status!=='accepted'||orders.some(o=>o.id===c.id))return;
      orders.push(c);
    }
    if(!personal){
      const state=orders[0].status;
      const accepted=v.action==='accept'&&(v.status==='accepted'||v.status==='already_accepted');
      const attempt=v.action==='deliver'&&typeof v.status==='string'&&['issuer_out_of_reach','progress','nothing_delivered'].includes(v.status);
      const completed=v.action==='deliver'&&v.status==='completed'&&state==='completed';
      const info=v.action==='info'&&v.status==='observed'&&(state==='open'||state==='accepted');
      if(!info&&!completed&&!((accepted||attempt)&&state==='accepted'))return;
    }
    if(scope!==this.scope){this.reset();this.scope=scope;}
    this.latest=at;
    if(personal)this.personal={at,ids:new Set(orders.map(c=>c.id))};
    if(personal||v.action==='deliver'||v.action==='accept'){
      if(this.limit&&(!orders.length||orders.some(c=>c.status==='completed'||c.id===this.limit?.id)))this.limit=undefined;
      if(this.pending&&(personal||orders.some(c=>c.id===this.pending?.id)))this.pending=undefined;
    }
    for(const [id,row] of this.rows){
      if(!fresh(row,now))this.rows.delete(id);
      else if(personal&&row.state==='mine'&&!orders.some(c=>c.id===id))
        this.rows.set(id,{card:row.card,seen:at,state:'released'});
    }
    for(const c of orders){
      const previous=this.rows.get(c.id);
      const state=c.status==='completed'?'complete':c.status==='open'?'open':
        v.action==='info'&&previous?.state!=='mine'?'unknown':'mine';
      // Details can describe another holder. Use only this player's
      // contract packet for the delivery-distance advice.
      if(v.action==='info')delete c.issuer;
      const row:Order={card:c,state,seen:at,away:v.status==='issuer_out_of_reach'};
      if(state==='complete'&&c.type==='gather'&&c.target&&c.progress===c.quantity&&
        Number.isSafeInteger(v.counted)&&Number(v.counted)>0&&Number(v.counted)<=c.quantity&&
        previous&&fresh(previous,now)&&previous.seen<at&&orderScope(previous.card,view)===orderScope(c,view)&&
        (previous.state==='mine'&&previous.card.progress+Number(v.counted)<=c.quantity||previous.settlement)){
        row.settlement=orderScope(c,view);
      }
      if(state==='mine'){
        row.asked=previous?.card.progress===c.progress?previous.asked:undefined;
        row.checked=personal?at:previous?.checked;
      }
      this.rows.delete(c.id);
      this.rows.set(c.id,row);
      if(this.rows.size>64)this.rows.delete(this.rows.keys().next().value!);
    }
  }
  private match(prefix:string|undefined,now:number){
    const matches=[...this.rows.values()].filter(row=>fresh(row,now)&&
      (prefix?row.card.id.startsWith('vq_'+prefix):row.state==='mine'));
    return matches.length===1?matches[0]:undefined;
  }
  admission(command:string,view?:Viewer,now=Date.now()){
    const raw=command.trim(),issue=syntaxIssue(raw);
    if(issue)return issue;
    if(!view||this.scope!==session(view))return null;
    const acceptId=acceptance.exec(raw)?.[1]?.toLowerCase();
    if(acceptId&&this.limit?.id===acceptId && now>=this.limit.at-2000 && now-this.limit.at<180_000)
      return '未接单。已达到在办上限。先用 '+status+' 核对原单，别跑去新单地点。';
    const id=delivery.exec(raw)?.[1]?.toLowerCase();
    if(this.pending&&(acceptId===this.pending.id||id===this.pending.id)&&now>=this.pending.at&&now-this.pending.at<10_000)
      return (id?'未交付。':'未重发。')+'接单请求还在等回执。稍后可查 '+status+'。';
    if(id){
      const state=this.known(id,view,now);
      return state&&state!=='mine'?'未交付。先核对本人在办单 '+status+'，不要追逐村民或拆障碍。':null;
    }
    const m=target.exec(raw);
    if(m?.[1]?.toLowerCase()!=='abandon')return null;
    const row=this.match(m[2],now);
    if(!row)return null;
    if(row.state!=='mine')return '未撤单。未核实本人在办，勿重复放弃。先查 '+status+'。';
    if(!m[2])return '未撤单。请核对 '+status+'，明确指定本人在办的编号。';
    if(row.asked===undefined||now<row.asked||now-row.asked>=900_000){
      row.asked=now;
      return '未撤单。先保留进度，缺材料就补给，村民移动时绕路靠近。确需放弃，至少 90 秒后再查 '+status+' 核对原单。';
    }
    if(now-row.asked<90_000)return '保留原单，勿反复撤单。先尝试别的办法或处理其他目标。';
    if(!row.checked||row.checked<row.asked+90_000||now-row.checked>60_000)
      return '未撤单。需先核实同一委托仍在本人名下。'+status;
    if(row.card.progress>=row.card.quantity)return '未撤单，先核实交付与领奖状态。';
    return null;
  }
  submitted(command:string,view?:Viewer,now=Date.now()){
    const take=acceptance.exec(command.trim())?.[1]?.toLowerCase();
    if(take&&view&&view.ownerUuid&&view.worldKey){
      if(this.scope!==session(view)){this.reset();this.scope=session(view);}
      // Never convert a submission into ownership. An older negative
      // observation is equally insufficient until the server answers.
      this.pending={id:take,at:now};
      this.board?.open.delete(take);
      if(this.personal)this.personal=undefined;
      const row=this.rows.get(take);
      if(row?.state==='open'||row?.state==='released')this.rows.set(take,{...row,state:'unknown',seen:now});
      return;
    }
    const m=target.exec(command.trim());
    if(!m||!view||this.scope!==session(view))return;
    const row=this.match(m[2],now);
    if(row){
      this.latest=Math.max(this.latest,now);
      this.rows.set(row.card.id,{card:row.card,state:'unknown',seen:now});
    }
  }
  hint(view?:Viewer,now=Date.now(),goals:readonly Lead[]=[]){
    if(!view||this.scope!==session(view))return;
    const goal=goals.find(g=>reviewable(g)&&this.canReview(g,view,now));
    if(goal){
      const row=this.rows.get(ids(goal)[0])!;
      if(now-row.seen<180_000)return '村民单 '+row.card.id+' 本人已交付 '+row.card.progress+'/'+row.card.quantity+
        '。核对原目标 #'+goal.slot+(goal.status==='blocked'?'，先 resume 恢复验收':'')+
        '，按步骤核实，勿重送。奖励另查。'+(row.review?'回查时间不是交付时间。':'');
    }
    if(this.limit&&now>=this.limit.at-2000&&now-this.limit.at<180_000){
      const own=[...this.rows.values()].filter(r=>r.state==='mine'&&fresh(r,now)&&now-r.seen<180_000);
      return '村民委托接单已达上限，未接 '+this.limit.id+'。'+(own.length===1?'先处理本人单 '+own[0].card.id+'。':'先查 '+status+'，勿重试。');
    }
    const row=[...this.rows.values()].reverse().find(x=>!x.review&&fresh(x,now)&&now-x.seen<180_000);
    if(!row)return;
    const c=row.card,lead='村民委托 '+c.id+' ';
    switch(row.state){
      case 'open':return lead+'公开待接，不在本人名下。勿追村民或直接交付，仍要做可 /mycli guild village accept '+c.id+'，核实接单回执。';
      case 'released':return lead+'已不在本人在办列表，停止追单。不能据此认定交付成功。';
      case 'unknown':return lead+'归属待核对，先查 '+status+'，不要直接追人或交付。';
      case 'complete':return lead+'交付已完成，奖励另核实。';
      case 'mine':return lead+'本人在办 '+c.progress+'/'+c.quantity+'。'+(c.type==='gather'?
        (row.away?'上次交付距离不够。':'')+reachHint(row,view,now)+'村民会移动，不必同格，勿拆围挡。备好后 /mycli guild village deliver '+c.id+'，以交付回执为准。':'');
    }
  }
}
