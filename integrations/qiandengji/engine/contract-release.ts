import {guildContractReleased} from './guild-contracts.ts';

const recheck='用 mc_query {"query":"journal","arguments":["mine"]} 查当前本人委托。';
const abandon=/^\/mycli\s+(?:guild|公会|工会)\s+(?:abandon|放弃)(?:\s|$)/iu;
type Session={ownerUuid:string;worldKey:string;revision:number;connection:number};
const key=(s:Session)=>JSON.stringify([s.ownerUuid,s.worldKey,s.revision,s.connection]);

/** In-memory review window only. An unresolved request is never scheduled for
 * delivery. Check the authenticated journal again before an intentional exit. */
export class ContractRelease {
  private pending?:{id:string;session:string;asked:number;checked?:number;claim?:boolean};
  reset(){this.pending=undefined;}
  notice(text:string){
    if(guildContractReleased(text)||/^(?:已接公会委托|委托交付成功|阶段已交付)/u.test(text))this.reset();
  }
  // The observer has validated recipient, session, observation time and page.
  journal(page:Record<string,unknown>,at:number,viewer?:Session){
    const p=this.pending;
    if(!p||!viewer||key(viewer)!==p.session||page.filter!=='mine'||at<=p.asked||!Array.isArray(page.items))return;
    const rows=page.items.filter(x=>x?.group==='guild'&&x.sourceSystem==='contract'&&x.itemId==='contract:'+x.sourceId);
    if(rows.length!==1||rows[0].sourceId!==p.id){p.checked=undefined;return;}
    const r=rows[0];
    if(r.subjectUuid&&r.subjectUuid!==viewer.ownerUuid||r.worldKey&&r.worldKey!==viewer.worldKey)return;
    p.claim=['ready_to_claim','ready_to_turn_in'].includes(r.journalState)||r.remaining===0;
    p.checked=r.state==='active'&&['active','in_progress','blocked'].includes(r.journalState??r.state)?at:undefined;
  }
  admission(command:string,viewer?:Session,now=Date.now()){
    const raw=command.trim();
    if(!abandon.test(raw))return null;
    const id=raw.replace(abandon,'').trim();
    if(!viewer||!/^[-\w.:]{1,96}$/u.test(id))return '未撤单。不能按默认槽放弃。'+recheck+'确需终止须指定原任务 ID。';
    const session=key(viewer),p=this.pending;
    if(!p||p.session!==session||p.id!==id||now<p.asked||now-p.asked>=15*60_000){
      this.pending={id,session,asked:now};
      const alternate=id.startsWith('tm_')?'查 /mycli guild market '+id+' 核实承包场地、材料与验收条件。':'先换方法，缺同伴就核对在线队伍与集合条件。';
      return '未撤单，放弃会清零。'+alternate+'无解就 block 保留目标，改做独立事项。确需终止，至少 90 秒后再'+recheck+'不自动重发。';
    }
    if(p.claim)return '未撤单，先核实交付与领奖状态。';
    if(now-p.asked<90_000)return '原委托已保留，勿连续撤单。先排障或做别的，条件变化后再核实。';
    if(!p.checked||p.checked<p.asked+90_000||p.checked>now+2000||now-p.checked>60_000)
      return '未撤单，须重新确认同一任务尚未达标。'+recheck;
    return null;
  }
  submitted(command:string){
    if(abandon.test(command.trim())||/^\/mycli\s+(?:guild|公会|工会)\s+(?:accept|claim|接取|领取|交付)(?:\s|$)/iu.test(command.trim()))this.reset();
  }
}
