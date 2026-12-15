/** Personal village orders are distinct from the public village board and
 * from regular guild contracts. Never promote a sighting to a personal order. */
type Viewer={ownerUuid:string;worldKey:string;revision:number;connection:number};
type Card={id:string;deadlineAt:number;status:string;type:string;quantity:number;progress:number};
type Order={card:Card;state:'open'|'mine'|'unknown'|'released'|'complete';seen:number;
  asked?:number;checked?:number;away?:boolean};
const session=(v:Viewer)=>JSON.stringify([v.ownerUuid,v.worldKey,v.revision,v.connection]);
const status='/mycli guild village status';
const target=/^\/(?:villagerquests:)?(?:vq|委托|villagerquests)\s+(abandon|accept)(?:\s+(?:vq_)?([a-f0-9]{4,16}))?(?:\s|$)/iu;
const delivery=/^\/mycli\s+(?:guild|公会|工会)\s+village\s+deliver\s+(vq_[a-f0-9]{16})(?:\s|$)/iu;
const fresh=(row:Order,now:number)=>now<row.card.deadlineAt&&now>=row.seen-2000&&now-row.seen<900_000;
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
function card(value:unknown,view:Viewer,now:number):Card|undefined{
  if(!object(value)||typeof value.id!=='string'||!/^vq_[a-f0-9]{16}$/.test(value.id)
    ||typeof value.status!=='string'||typeof value.type!=='string'||!object(value.location)
    ||value.location.world!==view.worldKey||value.subjectUuid!==undefined&&value.subjectUuid!==view.ownerUuid
    ||!Number.isSafeInteger(value.deadlineAt)||Number(value.deadlineAt)<=now
    ||!Number.isSafeInteger(value.quantity)||Number(value.quantity)<=0
    ||!Number.isSafeInteger(value.progress)||Number(value.progress)<0)return;
  return {id:value.id,status:value.status,type:value.type,deadlineAt:Number(value.deadlineAt),
    quantity:Number(value.quantity),progress:Number(value.progress)};
}

export class VillageCommissions {
  private scope='';
  private latest=0;
  private readonly rows=new Map<string,Order>();
  reset(){this.scope='';this.latest=0;this.rows.clear();}
  /** Called only on the server feedback channel, after chat provenance checks. */
  observe(text:string,view?:Viewer,now=Date.now()){
    if(!view||!text.startsWith('MC_VILLAGE_GUILD '))return;
    let v:unknown;
    try{v=JSON.parse(text.slice('MC_VILLAGE_GUILD '.length));}catch{return;}
    if(!object(v)||v.schemaVersion!==1||v.source!=='villager_quests'
      ||v.worldKey!==undefined&&v.worldKey!==view.worldKey||v.subjectUuid!==undefined&&v.subjectUuid!==view.ownerUuid
      ||!Number.isSafeInteger(v.observedAt))return;
    const at=Number(v.observedAt),scope=session(view);
    if(at>now+2000||at<now-90_000||scope===this.scope&&at<this.latest)return;
    const personal=v.action==='status'&&v.status==='observed'&&Array.isArray(v.active);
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
    for(const [id,row] of this.rows){
      if(!fresh(row,now))this.rows.delete(id);
      else if(personal&&row.state==='mine'&&!orders.some(c=>c.id===id))
        this.rows.set(id,{card:row.card,seen:at,state:'released'});
    }
    for(const c of orders){
      const previous=this.rows.get(c.id);
      const state=c.status==='completed'?'complete':c.status==='open'?'open':
        v.action==='info'&&previous?.state!=='mine'?'unknown':'mine';
      const row:Order={card:c,state,seen:at,away:v.status==='issuer_out_of_reach'};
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
    if(!view||this.scope!==session(view))return null;
    const raw=command.trim(),id=delivery.exec(raw)?.[1];
    if(id){
      const row=this.rows.get(id);
      return row&&fresh(row,now)&&row.state!=='mine'?'未交付。先核对本人在办单 '+status+'，不要追逐村民或拆障碍。':null;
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
    const m=target.exec(command.trim());
    if(!m||!view||this.scope!==session(view))return;
    const row=this.match(m[2],now);
    if(row){
      this.latest=Math.max(this.latest,now);
      this.rows.set(row.card.id,{card:row.card,state:'unknown',seen:now});
    }
  }
  hint(view?:Viewer,now=Date.now()){
    if(!view||this.scope!==session(view))return;
    const row=[...this.rows.values()].reverse().find(x=>fresh(x,now)&&now-x.seen<180_000);
    if(!row)return;
    const c=row.card,lead='村民委托 '+c.id+' ';
    switch(row.state){
      case 'open':return lead+'公开待接，不在本人名下。勿追村民或直接交付，仍要做可 /mycli guild village accept '+c.id+'，核实接单回执。';
      case 'released':return lead+'已不在本人在办列表，停止追单。不能据此认定交付成功。';
      case 'unknown':return lead+'归属待核对，先查 '+status+'，不要直接追人或交付。';
      case 'complete':return lead+'交付已完成，奖励另核实。';
      case 'mine':return lead+'本人在办 '+c.progress+'/'+c.quantity+'。'+(c.type==='gather'?
        (row.away?'上次交付距离不够。':'')+'村民会移动，绕路靠近即可，不必同格，勿拆围挡。备好后 /mycli guild village deliver '+c.id+'，以交付回执为准。':'');
    }
  }
}
