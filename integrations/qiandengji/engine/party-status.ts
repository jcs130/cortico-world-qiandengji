// Render only a typed, self-containing status packet. Never promote arbitrary
// server prose, skin URLs, display names or suggested commands to instructions.
type Row = Record<string,unknown>;
const obj=(v:unknown):v is Row=>!!v&&typeof v==='object'&&!Array.isArray(v);
const id=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu.test(v)?v.toLowerCase():'';
const at=(v:unknown):v is number[]=>Array.isArray(v)&&v.length===3&&v.every(n=>Number.isFinite(n)&&Math.abs(n)<=30_000_000);
export function cleanPartyLine(text:string){
  return text.replace(/ ⟨点击(?:「[^」\r\n]{0,30}」)?→打开链接 https?:\/\/[^⟨⟩\r\n]+⟩$/u,'');
}
export function successfulPartyView(r:Row){
  return r.success===true&&(r.action==='status'||r.action==='ready'&&typeof r.selfReady==='boolean'||
    r.action==='gather'&&obj(r.gathering)&&r.gathering.schemaVersion===1&&r.gathering.event==='party_gather');
}
export function partyStatusBrief(text:string,recentlyGathered=false){
  if(text.length>65536)return;
  const match=/^\[MC (?:系统|插件)\] MC_PARTY_STATE (\{[^\r\n]*\})$/u.exec(cleanPartyLine(text));
  if(!match)return;
  let r:unknown;
  try{r=JSON.parse(match[1]);}catch{return;}
  if(!obj(r)||r.schemaVersion!==1||!id(r.selfUuid)||!successfulPartyView(r)||
     typeof r.inParty!=='boolean'||!Array.isArray(r.roster)||r.roster.length>64)return;
  const self=id(r.selfUuid),leader=id(r.leaderUuid);
  if(!r.inParty)return r.roster.length===0?'[队伍] 仍未入队。发出邀请不等于被拒绝，先做独立事项。':undefined;
  const seen=new Set<string>();
  const rows:Row[]=[];
  for(const m of r.roster){
    if(!obj(m)||typeof m.online!=='boolean'||!id(m.uuid)||seen.has(id(m.uuid)))return;
    seen.add(id(m.uuid));rows.push(m);
  }
  const me=rows.find(m=>id(m.uuid)===self);
  if(!me?.online||!seen.has(leader)||r.memberCount!==undefined&&r.memberCount!==rows.length)return;
  const here=me.position;
  const peers=rows.filter(m=>id(m.uuid)!==self);
  let close=false;
  const members=peers.map(m=>{
    const name=typeof m.name==='string'&&/^[A-Za-z0-9_]{1,16}$/u.test(m.name)?m.name:'队友';
    if(!m.online)return name+'离线';
    const there=m.position;
    let dist='位置待核';
    if(typeof me.dimension==='string'&&typeof m.dimension==='string'){
      if(me.dimension!==m.dimension)dist='异世界';
      else if(at(here)&&at(there)){
        const d=Math.hypot(there[0]-here[0],there[1]-here[1],there[2]-here[2]);
        dist='相距'+Math.round(d)+'格';
        if(d<=16)close=true;
      }
    }
    return name+'（'+dist+(m.ready===true?'，已准备':'')+'）';
  });
  const online=rows.filter(m=>m.online).length;
  const detail=members.slice(0,4).join('、')+(members.length>4?'等':'');
  const signal=r.action==='gather'?'已发集结，未证明队友到场。先别重发。':
    r.action==='ready'?(r.selfReady?'本人已准备，尚未确认队友就位。':'本人已取消准备。'):'';
  const hint=recentlyGathered?'刚发过试炼集结，名单不证明到场。先做独立事项，别拆队重邀。':signal?signal+'先查 trial.status 核对同台资格，没到可先做别的。':online<2?'无人同行时先做独立事项，保留组队目标。':
    (close?'在附近不等于同台，桥上不算。':leader===self?
      '若约好组队试炼且尚未通知，队长可发一次 /mycli social party gather arena --json，别在附近频道反复喊。':'若已约好试炼，按正式集结前往。')+
    '入场前用 mc_query {"query":"trial.status"} 核对本人和同队玩家同台。';
  return '[队伍] 在线 '+online+'/'+rows.length+'（含本人，仅队伍名单，未核同台）'+(leader===self?'，我是队长':'')+'。'+detail+'。'+hint;
}

// The query lane caps reply.text before reply.data. A player skin can put
// even two-member status frames over the text limit. Never parse a prefix.
export function partyQueryBrief(reply:unknown,recent:boolean){
  if(!obj(reply)||reply.ok!==true)return;
  if(reply.textTruncated===false&&typeof reply.text==='string')
    return partyStatusBrief('[MC 系统] '+reply.text,recent);
  if(reply.textTruncated===true&&!reply.dataTruncated&&obj(reply.data)&&reply.data.action==='status')
    return partyStatusBrief('[MC 系统] MC_PARTY_STATE '+JSON.stringify(reply.data),recent);
}
