import {guildContractReleased} from './guild-contracts.ts';

const recheck='用 mc_query {"query":"journal","arguments":["mine"]} 查当前本人委托。';
const abandon=/^\/mycli\s+(?:guild|公会|工会)\s+(?:abandon|放弃)(?:\s|$)/iu;
type Session={ownerUuid:string;worldKey:string;revision:number;connection:number};
const slotFreshMs=120_000;
const examStart=/^\/mycli\s+guild\s+exam\s+start\s+([-\w.:]{1,64})(?:\s+--json)?$/iu;
const reviewMs=90_000;
const key=(s:Session)=>JSON.stringify([s.ownerUuid,s.worldKey,s.revision,s.connection]);

/** In-memory review window only. An unresolved request is never scheduled for
 * delivery. Check the authenticated journal again before an intentional exit. */
export class ContractRelease {
  private pending?:{id:string;session:string;asked:number;checked?:number;claim?:boolean};
  private active?:{id:string;session:string;at:number};
  private examRequest?:{exam:string;session:string;at:number};
  private rejected?:{exam:string;session:string;at:number;contract?:string};
  reset(){this.pending=undefined;this.active=undefined;this.examRequest=undefined;this.rejected=undefined;}
  examHint(viewer?:Session,now=Date.now(),exam?:string) {
    const r=this.rejected;
    if(!r || !viewer || r.session!==key(viewer) || now<r.at || (exam && exam!==r.exam))return;
    const a=this.active;
    const same=a && r.contract && a.id===r.contract && a.session===r.session && now>=a.at && now-a.at<slotFreshMs;
    if(!same && now-r.at>=slotFreshMs)return;
    return '考试 '+r.exam+' 已被服务器拒绝（task_slot_busy）。委托位未释放前不重试，不自动弃单。保留晋升目标，先做在办委托或补给备装。';
  }
  notice(text:string,viewer?:Session,now=Date.now()){
    if(viewer && text.startsWith('MC_GUILD_EXAM ') && this.examRequest){
      const p=this.examRequest;
      if(p.session===key(viewer) && now>=p.at && now-p.at<10_000){
        let event;
        try { event=JSON.parse(text.slice('MC_GUILD_EXAM '.length)); } catch { return; }
        if(event?.type==='error' && event.ok===false && event.reason==='task_slot_busy'
            && (!event.subjectUuid || event.subjectUuid===viewer.ownerUuid)
            && (!event.exam || event.exam===p.exam)){
          const a=this.active;
          this.rejected={...p,at:now,contract:a && a.session===p.session && now>=a.at && now-a.at<slotFreshMs ? a.id:undefined};
          this.examRequest=undefined;
        }
      }
    }
    // An authenticated conflict can reserve the slot for planning only.
    // It never grants consent to abandon or verifies any progress.
    if(viewer&&text.startsWith('已有在途委托「')){
      const id=/^已有在途委托「[^「」\n]{1,96} \(([-\w.:]{1,96})\)」，暂不能同时接取「[-\w.:]{1,96}」；/u.exec(text)?.[1];
      if(id)this.active={session:key(viewer),at:now,id};
    }
    if(guildContractReleased(text)||/^(?:已接公会委托|委托交付成功|阶段已交付)/u.test(text))this.reset();
  }
  // The observer has validated recipient, session, observation time and page.
  journal(page:Record<string,unknown>,at:number,viewer?:Session){
    const p=this.pending;
    if(!viewer||page.filter!=='mine'||!Array.isArray(page.items))return;
    const session=key(viewer);
    if(this.active?.session===session&&at<this.active.at)return;
    const rows=page.items.filter(x=>x?.group==='guild'&&x.sourceSystem==='contract'&&x.itemId==='contract:'+x.sourceId);
    const one=rows.length===1?rows[0]:null;
    this.active=one?.state==='active'&&typeof one.sourceId==='string'&&/^[-\w.:]{1,96}$/u.test(one.sourceId)
      &&(!one.subjectUuid||one.subjectUuid===viewer.ownerUuid)&&(!one.worldKey||one.worldKey===viewer.worldKey)
      ?{session,at,id:one.sourceId}:undefined;
    const rejected=this.rejected;
    if(rejected && rejected.session===session && at>=rejected.at) {
      if (!rows.length || (this.active && rejected.contract && rejected.contract!==this.active.id)) this.rejected=undefined;
      else if(this.active && !rejected.contract) rejected.contract=this.active.id;
    }
    if(!p||session!==p.session||at<=p.asked)return;
    if(rows.length!==1||rows[0].sourceId!==p.id){p.checked=undefined;return;}
    const r=rows[0];
    if(r.subjectUuid&&r.subjectUuid!==viewer.ownerUuid||r.worldKey&&r.worldKey!==viewer.worldKey)return;
    p.claim=['ready_to_claim','ready_to_turn_in'].includes(r.journalState)||r.remaining===0;
    p.checked=r.state==='active'&&['active','in_progress','blocked'].includes(r.journalState??r.state)?at:undefined;
  }
  // Display only. Timer expiry alone never permits a withdrawal.
  actionGates(viewer?:Session,now=Date.now()){
    const gates:{tool:string;until:number;occupied?:true}[]=[];
    if(!viewer)return gates;
    const scope=key(viewer), p=this.pending, a=this.active;
    if(p?.session===scope && now>=p.asked && now-p.asked<reviewMs)
      gates.push({tool:'command:abandon',until:p.asked+reviewMs});
    if(a?.session===scope && now>=a.at && now-a.at<slotFreshMs)
      gates.push({tool:'command:accept',occupied:true,until:a.at+slotFreshMs});
    return gates;
  }
  admission(command:string,viewer?:Session,now=Date.now()){
    const raw=command.trim();
    const exam=examStart.exec(raw)?.[1]?.toLowerCase();
    if(exam){
      const hint=this.examHint(viewer,now,exam);
      if(hint)return '未重新发起。'+hint;
    }
    const live=this.active;
    if(live&&viewer&&key(viewer)===live.session&&now>=live.at&&now-live.at<slotFreshMs&&
      /^\/mycli\s+(?:guild|工会|公会)\s+(?:accept|接取)\s+[-\w.:]+(?:\s+--json)?$/iu.test(raw))
      return '未重复接单。本人在办 '+live.id+' 占用公会委托位。保留原单；等队友时可补给、整理装备或探索无需接单的遗迹。'+recheck;
    if(!abandon.test(raw))return null;
    const id=raw.replace(abandon,'').trim();
    if(!viewer||!/^[-\w.:]{1,96}$/u.test(id))return '未撤单。不能按默认槽放弃。'+recheck+'确需终止须指定原任务 ID。';
    const session=key(viewer),p=this.pending;
    if(!p||p.session!==session||p.id!==id||now<p.asked||now-p.asked>=15*60_000){
      this.pending={id,session,asked:now};
      const alternate=id.startsWith('tm_')?'查 /mycli guild market '+id+' 核对本阶段要求和可选项，以 /mycli guild status 的实际进度为准。':'先换方法，缺同伴就核对在线队伍与集合条件。';
      return '未撤单，放弃会清零。'+alternate+'无解就 block 保留目标，改做独立事项。确需终止，至少 90 秒后再'+recheck+'不自动重发。';
    }
    if(p.claim)return '未撤单，先核实交付与领奖状态。';
    if(now-p.asked<reviewMs)return '原委托已保留，勿连续撤单。先排障或做别的，条件变化后再核实。';
    if(!p.checked||p.checked<p.asked+reviewMs||p.checked>now+2000||now-p.checked>60_000)
      return '未撤单，须重新确认同一任务尚未达标。'+recheck;
    return null;
  }
  submitted(command:string,viewer?:Session,now=Date.now()){
    const exam=examStart.exec(command.trim())?.[1]?.toLowerCase();
    if(exam && viewer)this.examRequest={exam,session:key(viewer),at:now};
    // Sending a command is not evidence of release or award. Consume only the
    // intentional exit review; a matching receipt or a fresh journal clears the slot.
    if(abandon.test(command.trim()))this.pending=undefined;
  }
}
