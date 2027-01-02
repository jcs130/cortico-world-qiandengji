import * as client from 'agent-mc-world/client';
import { guildLifeProgress } from './guild-contracts.ts';
import { tradeView } from './event-projection.ts';
import type { RpgProgress } from './rpg-progress.ts';

type Order=NonNullable<ReturnType<RpgProgress['merchantOrder']>>;
type At=readonly [number,number,number];
type Viewer={ownerUuid:string;worldKey:string;connection:number;revision:number;at?:At};
type Quote={job:string;at:At;item:string;need:number;seen:number};
type Stock={item:string;count:number};
// The older, supported SDK does not export the vanilla profession table.
const legacyNames:readonly (readonly [string,string])[]=[['armorer','盔甲匠'],['butcher','屠夫'],['cartographer','制图师'],['cleric','牧师'],
  ['farmer','农民'],['fisherman','渔夫'],['fletcher','制箭师'],['leatherworker','皮匠'],['librarian','图书管理员'],
  ['mason','石匠'],['shepherd','牧羊人'],['toolsmith','工具匠'],['weaponsmith','武器匠']];
const shared=(client as {villagerProfessions?:readonly {trader:boolean;id:string;label:string}[]}).villagerProfessions;
const jobs=new Map(shared?.filter(p=>p.trader).map(p=>[p.id,p.label] as const)??legacyNames);
const jobId=(v:unknown)=>typeof v==='string'
  ?jobs.has(v)?v:[...jobs].find(([,name])=>name===v)?.[0]:undefined;
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const identity=(v:Viewer)=>JSON.stringify([v.ownerUuid,v.worldKey,v.connection,v.revision]);
const fresh=(at:number,now:number,ms=120000)=>at<=now&&now-at<ms;
// Limit only incidental nearby recommendations. A known offer is still
// queryable and never blocks deliberate long-distance travel.
const nearbyOffer=(a:At,b:At)=>Math.hypot(a[0]-b[0],a[2]-b[2])<=96;
const distance=(a:At,b:At)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
const validItem=(id:unknown):id is string=>typeof id==='string'&&/^minecraft:[a-z_][a-z0-9_]{0,62}$/u.test(id)&&id!=='minecraft:emerald';
const validCount=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>0&&n<=64;

function quotes(text:string,world:string,seen:number):Quote[] {
  if(text.length>9000)return [];
  try{
    // Read-only lead. No entity ID, inventory debit or job credit can
    // be inferred from a coordinate in the village directory.
    const m=/^村民 ([a-z_]{1,32}) @ (-?\d{1,8}) (-?\d{1,5}) (-?\d{1,8})；收购 (\[[^\r\n]*\])$/u.exec(text);
    if(m&&jobs.has(m[1])){
      const offers:unknown=JSON.parse(m[5]);
      if(!Array.isArray(offers)||offers.length>16)return [];
      const at=[Number(m[2]),Number(m[3]),Number(m[4])] as const;
      if(Math.abs(at[0])>30000000||Math.abs(at[1])>4096||Math.abs(at[2])>30000000)return [];
      return offers.flatMap(o=>object(o)&&Object.keys(o).length===3&&validItem(o.item)&&validCount(o.count)&&validCount(o.emeralds)
        ?[{job:m[1],at,item:o.item.slice(10),need:o.count,seen}]:[]);
    }
    if(text.startsWith('MC_TRADE ')){
      const value=JSON.parse(text.slice(9));
      if(!object(value)||typeof value.observedAt!=='number'||!fresh(value.observedAt,seen,30_000)||
        !Array.isArray(value.offers)||!tradeView(value))return [];
      const time=value.observedAt;
      return value.offers.flatMap(o=>{
        if(o.source!=='vanilla'||o.direction!=='player_sells'||o.outOfStock||o.remainingUses<1||
           o.result.id!=='minecraft:emerald'||o.costs.length!==1)return [];
        const job=jobId(o.profession),c=o.costs[0],p=o.location;
        if(!job||!validItem(c.id)||!validCount(c.count)||c.details||Object.keys(c.enchantments??{}).length||
           p.world!==world&&!(p.world==='world'&&world==='minecraft:overworld'))return [];
        return [{job,at:[p.x,p.y,p.z] as const,item:c.id.slice(10),need:c.count,seen:time}];
      });
    }
  }catch{/* Partial or modified offers convey no actionable lead. */}
  return [];
}

type LeadGoal={evidenceScope?:string;text?:string;target?:string|null;kind?:string|null;
  blueprint?:string|null;siteId?:string|null;structureId?:string|null;projectId?:string|null;
  plan?:{steps:readonly {do:string;state:string}[]}|null};
export function possibleSaleDraft(g:LeadGoal){
  return !g.evidenceScope&&!g.target&&!g.blueprint&&!g.siteId&&!g.structureId&&!g.projectId&&
    (!g.kind||/^(?:goal|task|quest)$/u.test(g.kind))&&
    /^(?:公会)?(?:村庄收购单|收购委托|村庄收购委托)[：:]/u.test(g.text?.trim()??'')&&
    !/私人|私单|自用|玩家|朋友|额外|另行|独立|单独|非公会|@|(?:vq|pc)_/u.test(g.text??'');
}

/** Transient, per-connection join. Only trusted server feedback is fed to
 * this class. No writes to goals, no trades, no inventory changes. */
export class MerchantSupply {
  private viewer?:string;
  private frame?:{seen:number;progress:number;scope?:string;sold?:string[]};
  private offers:Quote[]=[];
  private directory?:{seen:number;from:At};
  private last?:{scope:string;task:number;seen:number;page:number;job?:string;confirmed:boolean;rechecked?:boolean};
  private conflict?:{scope:string;page:number};

  current(v:Viewer,order:Order){
    return this.viewer!==identity(v)||this.conflict?.scope!==order.scope||this.conflict.page<order.at;
  }
  // Receipt time is local. The personal page uses the server clock, which can
  // lag behind it. A read started after this sale and joined to a newer page
  // is a recheck; an older in-flight, stale or reused read is not.
  rechecked(v:Viewer,order:Order,sentAt:number,at:number,now:number){
    if(this.viewer!==identity(v)||!this.last||this.last.scope!==order.scope||
      !Number.isSafeInteger(sentAt)||sentAt<=this.last.seen||sentAt>now||
      at!==order.at||at<=this.last.page)return;
    this.last.rechecked=true;
  }

  clear(){this.viewer=undefined;this.frame=undefined;this.offers=[];this.directory=undefined;this.last=undefined;this.conflict=undefined;}
  private bind(view:Viewer){
    const id=identity(view);
    if(id!==this.viewer){this.clear();this.viewer=id;}
  }
  private paired(v:Viewer,order:Order,now:number){
    const f=this.frame;
    if(this.viewer!==identity(v)||!f||!fresh(f.seen,now)||f.seen<order.acceptedAt||
      f.progress!==order.progress||(f.scope!==order.scope&&!!f.scope)||
      !f.scope&&Math.abs(order.at-f.seen)>10_000)return;
    return f;
  }
  /** A name without an attempt may be joined once, to an immediately
   * corroborating personal journal response, never to a future attempt. */
  reconcile(v:Viewer,order:Order|undefined,now:number){
    this.bind(v);
    if(!order){this.clear();this.bind(v);return;}
    if(this.conflict&&!this.current(v,order))return;
    this.conflict=undefined;
    const paired=this.paired(v,order,now);
    if(paired)paired.scope=order.scope;
    else this.frame=undefined;
  }
  observe(text:string,v:Viewer,order:Order|undefined,now:number){
    this.bind(v);
    if(text.startsWith('公会生活委托：')){
      const status=guildLifeProgress(text);
      this.frame=undefined;
      if(order&&status&&(status.title!=='村庄收购单'||status.target!==2||status.progress!==order.progress)){
        this.conflict={scope:order.scope,page:order.at};
        if(status.title!=='村庄收购单'||status.target!==2||status.progress>=2)return 'journal';
      }
      if(status?.title!=='村庄收购单'||status.target!==2||status.progress>=2)return;
      this.frame={seen:now,progress:status.progress,scope:order?.scope};
      return order?.progress===status.progress?'status':'journal';
    }
    if(text.startsWith('已向这些职业出售：')){
      const f=this.frame;
      const m=/^已向这些职业出售：(\[[^\r\n]{0,100}\])；\/mycli village villagers 查附近村民的真实收购报价。$/u.exec(text);
      if(!f||!m||!fresh(f.seen,now,2000))return;
      try{
        const sold=JSON.parse(m[1]);
        if(Array.isArray(sold)&&sold.length===f.progress&&sold.every(id=>typeof id==='string'&&jobs.has(id))){
          if(f.sold&&JSON.stringify(f.sold)!==JSON.stringify(sold)){this.frame=undefined;return;}
          f.sold=sold;
          return 'roster';
        }
      }catch{/* No attribution. */}
      return;
    }
    const found=quotes(text,v.worldKey,now);
    if(!found.length)return;
    if(text.startsWith('村民 ')&&v.at){
      if(!this.directory||!fresh(this.directory.seen,now,2500))this.offers=[];
      this.directory={seen:now,from:v.at};
    }
    for(const o of found){
      this.offers=this.offers.filter(q=>fresh(q.seen,now)&&!(q.job===o.job&&q.item===o.item&&distance(q.at,o.at)<3));
      this.offers.push(o);
    }
    this.offers=this.offers.slice(-40);
    return 'quotes';
  }
  sale(v:Viewer,order:Order,task:number,steps:readonly {skill?:string;outcome?:string;observation?:unknown}[],now:number){
    this.bind(v);
    if(this.last?.scope===order.scope&&task<=this.last.task)return false;
    for(const step of steps){
      const o=step.observation;
      if(step.skill!=='use'||!object(o)||o.kind!=='merchant-trade'||o.merchant!=='villager')continue;
      const job=jobId(o.profession);
      if(o.matched===true&&(step.outcome!=='ok'||o.tradeSubmitted!==true||!object(o.output)||
        o.output.item!=='emerald'||!validCount(o.output.count)||!Array.isArray(o.inputs)||!o.inputs.length||
        !o.inputs.every(x=>object(x)&&x.item!=='emerald'&&typeof x.item==='string'&&validCount(x.count))))continue;
      if(o.matched!==true&&!(o.matched===false&&(o.tradeSubmitted===null||o.tradeSubmitted===true)))continue;
      this.last={scope:order.scope,task,job,seen:now,page:order.at,confirmed:o.matched===true};
      return true;
    }
    return false;
  }
  private waiting(v:Viewer,order:Order,now:number){
    return this.viewer===identity(v)&&this.last?.scope===order.scope&&!this.last.rechecked&&this.last.seen>=order.at&&fresh(this.last.seen,now);
  }
  rosterKnown(v:Viewer,order:Order,now:number){
    return order.progress===0 || !!this.paired(v,order,now)?.sold;
  }
  command(command:string,v:Viewer,order:Order,now:number){
    if(this.viewer!==identity(v)||!this.current(v,order))return;
    const cmd=command.trim().replace(/\s+(?:--json|--verbose)$/iu,'').replace(/\s+/gu,' ');
    if(cmd==='/mycli village villagers'&&this.directory&&v.at&&fresh(this.directory.seen,now,8000)&&distance(this.directory.from,v.at)<4){
      return '刚查过附近收购报价，未重复发命令。以本次报价和商人窗口为准，勿把村民坐标当方块右键。';
    }
    if(cmd!=='/mycli guild claim'&&cmd!=='/mycli journal submit contract:trader_supply:'+order.run)return;
    if(this.waiting(v,order,now))return '交易后本人委托进度待核，未交单。查 journal mine，勿重复付款。';
    return '村庄收购单 '+order.progress+'/2，未交单。要向不同职业卖出，换村民但不换职业不增加进度。';
  }
  advise(v:Viewer,order:Order,now:number,bag:readonly {name:string;count:number}[]|undefined,stash:readonly Stock[]){
    const label='村庄收购单 '+order.progress+'/2（不同职业）';
    if(this.waiting(v,order,now)){
      return {text:label+'，'+(this.last?.confirmed?'交易收支已核':'交易收支未核')+'，新任务进度待查 journal mine；勿重复付款或据此交单。'};
    }
    const sold=this.paired(v,order,now)?.sold??[];
    if(order.progress&&!sold.length)return {text:label+'，尚不知已卖给哪些职业。先查 guild.status，勿照旧计划刷货。'};
    const first=label+(sold.length?'，已卖给'+sold.map(x=>jobs.get(x)).join('、')+'，勿为这单重复备货或再找同职业。':'。');
    const rows=this.viewer===identity(v)?this.offers.filter(o=>fresh(o.seen,now)&&!sold.includes(o.job)):[];
    if(rows.length&&!v.at)return {text:first+'当前位置待同步，勿按旧坐标赶路。'};
    const local=rows.filter(o=>v.at&&nearbyOffer(o.at,v.at));
    if(rows.length&&!local.length)return {text:first+'旧报价点已远离，查 /mycli village villagers 核当前附近职业，勿当作眼前村庄。'};
    const near=local.filter(o=>v.at&&Math.abs(o.at[1]-v.at[1])<=10);
    if(!near.length)return {text:first+(local.length?'有报价但高差大；先找通路或同层其他职业，勿直挖。':'查 /mycli village villagers 找其他职业，商店成交不计入村民收购。')};
    if(!bag)return {text:first+'背包数量待同步，勿按旧库存下单。'};
    const rank=near.map(o=>{
      const held=bag.filter(i=>i.name===o.item).reduce((n,x)=>n+x.count,0);
      const stored=stash.filter(i=>i.item===o.item).reduce((n,x)=>n+x.count,0);
      const shortage=Math.max(0,o.need-held);
      return {...o,held,stored,shortage,missing:Math.max(0,shortage-stored)};
    }).sort((a,b)=>a.missing-b.missing||a.shortage-b.shortage||distance(a.at,v.at!)-distance(b.at,v.at!));
    const next=rank[0];
    const amount=next.item+'×'+next.need+'，随身'+next.held;
    const source=next.shortage?'，差'+next.shortage+(next.stored?'，已查箱候选'+next.stored:'')+'。先补货，勿空跑。':
      '。线索['+next.at.join(',')+']，水平靠近，find target:"'+(shared?next.job:'villager')+'" 后 use target:"villager"+当场 entityId 核现价，勿点方块。';
    return {text:first+jobs.get(next.job)+'参考收'+amount+source, next, sold};
  }
  location(v:Viewer,order:Order,at:At,now:number){
    return this.viewer===identity(v)&&this.current(v,order)&&
      this.offers.some(o=>fresh(o.seen,now,30000)&&o.at.every((n,i)=>n===at[i]));
  }
  route(v:Viewer,order:Order,now:number,x:number,y:number|undefined,z:number) {
    if(this.viewer!==identity(v)||!v.at||!this.current(v,order))return;
    const matches=this.offers.filter(o=>fresh(o.seen,now)&&Math.hypot(o.at[0]-x,o.at[2]-z)<=3&&
      (y===undefined||Math.abs(o.at[1]-y)<=3));
    if(!matches.length)return;
    const sold=this.paired(v,order,now)?.sold??[];
    if(matches.every(o=>sold.includes(o.job)))
      return '该处报价均来自已经成交的职业，走到那里不能单凭同职业交易增加委托进度。';
    if(matches.every(o=>Math.abs(o.at[1]-v.at![1])>10))
      return '这里的报价点与脚下高差超过10格。水平到达不等于能交易，不能穿墙或直挖。';
  }
  // A narrowly identified unbound draft may be put aside for review only
  // alongside the matching, live, signed slot. It can never gain its evidence.
  stale(v:Viewer,order:Order,goal:LeadGoal,now:number,boundSlot?:number){
    if(!order.progress)return;
    const draft=!goal.evidenceScope&&boundSlot!==undefined&&possibleSaleDraft(goal);
    if(goal.evidenceScope!==order.scope&&!draft)return;
    const step=goal.plan?.steps.find(s=>s.state==='pending');
    const sold=this.paired(v,order,now)?.sold;
    if(!step||!sold?.length||!/(?:卖|交易|补|收购|买卖)/u.test(step.do)||
      /^(?:先)?(?:核|查|检查|复盘|确认|回顾)|已(?:卖|售|成交)|不再|别再|跳过|换(?:成|到|个|一)/u.test(step.do))return;
    const mentioned=[...jobs].filter(([id,name])=>step.do.includes(name)||step.do.toLowerCase().match(/[a-z_]+/gu)?.includes(id));
    if(mentioned.length===1&&sold.includes(mentioned[0][0])||!draft&&!mentioned.length&&/(?:第|先完成)[一1]笔/u.test(step.do)){
      const label=sold.map(j=>jobs.get(j)).join('、');
      return draft?'未绑定的收购草稿仍要找'+label+'，本人委托 #'+boundSlot+' 已向该职业出售。先核对原槽；无关的个人交易另行明确。'
        :'本人收购单已售给'+label+'。先 revise 换不同职业，勿照首笔路线跑。';
    }
  }
}
