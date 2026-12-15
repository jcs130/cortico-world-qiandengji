import {createHash, randomBytes} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, renameSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import type {ToolDef,ToolOutcome} from 'agent-mc-world/contracts';
import {landAccessStatus,parseProtectReply,PROTECTION_CHANNEL,type ProtectReply} from './agentfriend-protection.ts';

const pos={type:'array',minItems:3,maxItems:3,items:{type:'integer'}};
const roles=['builder','supplier','reviewer'] as const;
export const CO_BUILD_TOOL:Omit<ToolDef,'handler'>={
  name:'mc_co_build',tags:['write'],bodyControl:'independent',readOnlyCall:a=>a.action==='status',
  description:'千灯纪本地共建账本。plan 绑定 blueprint、at、可选 chest。invite 用 player、role 生成邀约，另发聊天。按项目 project 核对 supply 工地箱、inspect 实测整图、credit 同意署名、close 归档。status 看进度。不会代答、聊天或施工。',
  parameters:{type:'object',additionalProperties:false,required:['action'],properties:{
    action:{type:'string',enum:['status','plan','invite','supply','inspect','credit','close','cancel']},
    project:{type:'string',pattern:'^[a-f0-9]{12}$'},blueprint:{type:'string',maxLength:96},
    at:pos,chest:pos,player:{type:'string',pattern:'^[a-zA-Z0-9_]{1,16}$'},role:{type:'string',enum:roles},
  }},
};
type Point=[number,number,number];
type Role=typeof roles[number];
type Peer={name:string;uuid:string;role:Role;nonce:string;invitedAt:number;accepted?:string;consent?:string;
  review?:string;withdrawn?:boolean;deposit?:{item:string;count:number;at:number};credit?:string};
type Contents={at:number;items:Record<string,number>};
type Project={project:string;blueprint:string;version:string;anchor:Point;chest?:Point;createdAt:number;
  peers:Peer[];before?:Contents;change?:{from:number;to:number;delta:Record<string,number>};
  inspection?:{at:number;ok:boolean;text:string;challenge?:string};
  signed?:string[];closed?:'cancelled'|'archived'};
type Access={at:Point;status:string;checkedAt:number};
export type CoopPort={
  design:(id:string)=>{version:string;anchor:readonly number[]|null}|undefined;
  player:(name:string)=>string|undefined;
  inventory:(at:Point)=>Contents|undefined;
  survey:(id:string)=>string|null;
};
const xyz=(v:unknown):v is Point=>Array.isArray(v)&&v.length===3&&v.every(x=>Number.isSafeInteger(x)&&Math.abs(x)<=30000000);
const same=(a:readonly number[],b:readonly number[])=>a.length===b.length&&a.every((x,i)=>x===b[i]);
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
const token=()=>randomBytes(6).toString('hex');
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const mat=/^[a-z][a-z0-9_]{0,63}$/;
const fail=(text:string):ToolOutcome=>({text,failed:true});
const instructions=(p:Peer)=>'同意共建 '+p.nonce;
const roleName={builder:'施工',supplier:'供料',reviewer:'验收'};
const validAge=(at:number,now:number,ttl:number)=>now>=at&&now-at<=ttl;

/** One local, opt-in project per native world, player and server. No game write,
 * automatic invitation, role assignment, inferred partner or simulated player. */
export class CoBuild {
  private active?:Project;
  private permission?:Access;
  private readonly file?:string;
  private readonly key:string;
  private broken=false;
  constructor(dir:string|undefined,readonly scope:string,readonly world:string,readonly owner:string){
    this.key=hash(JSON.stringify([scope,world,owner]));
    if(!dir)return;
    this.file=join(dir,'mc-co-build',this.key+'.json');
    if(!existsSync(this.file))return;
    try{
      const v=JSON.parse(readFileSync(this.file,'utf8'));
      if(v.version!==1||v.key!==this.key||v.checksum!==hash(JSON.stringify(v.record)))throw Error();
      this.active=v.record;
    }catch{this.broken=true;}
  }
  private save(p:Project){
    if(this.file){
      const folder=join(this.file,'..');
      mkdirSync(folder,{recursive:true});
      const data=JSON.stringify({version:1,key:this.key,record:p,checksum:hash(JSON.stringify(p))});
      if(p.closed)writeFileSync(join(folder,this.key+'-'+p.project+'.json'),data,'utf8');
      writeFileSync(this.file+'.tmp',data,'utf8');renameSync(this.file+'.tmp',this.file);
    }
    this.active=p;
  }
  private record(p:Project){
    try{this.save(p);}catch{this.broken=true;}
  }
  /** No transcript or name-only relay can stand in for an explicit response. */
  chat(meta:Record<string,unknown>,now=Date.now(),nearSite?:(name:string,uuid:string,anchor:Point)=>boolean){
    const p=this.active;
    if(this.broken||!p||p.closed||meta.identityEvidence!=='packet-sender'||meta.outgoing===true||
      typeof meta.messageId!=='string'||!meta.messageId||meta.messageId.length>180||
      !['private','nearby','public'].includes(String(meta.channel))||meta.address==='other'||
      typeof meta.chatBody!=='string'||meta.chatBody.length>90||meta.utteranceId||
      (meta.deliveryWorldKey!==undefined&&meta.deliveryWorldKey!==this.world)||
      (meta.sourceWorld!==undefined&&meta.sourceWorld!==this.world))return;
    const record=structuredClone(p);
    const peer=record.peers.find(x=>x.uuid===meta.senderUuid&&x.name===meta.uname);
    if(!peer||peer.withdrawn||now<peer.invitedAt)return;
    const msg=meta.chatBody.trim(),receipt=meta.messageId;
    if(msg==='退出共建 '+peer.nonce){
      peer.withdrawn=true;delete peer.consent;delete peer.credit;delete peer.review;
    }else if(msg==='撤回署名 '+peer.nonce){delete peer.consent;}
    else if(msg===instructions(peer)&&!peer.accepted&&validAge(peer.invitedAt,now,30*60_000)){
      peer.accepted=receipt;
    }else if(!peer.accepted)return;
    else if(msg==='同意署名 '+peer.nonce){peer.consent=receipt;}
    else if(msg==='验收通过 '+record.inspection?.challenge&&record.inspection?.ok&&record.inspection.challenge&&
      validAge(record.inspection.at,now,5*60000)&&peer.role==='reviewer'&&nearSite?.(peer.name,peer.uuid,p.anchor)){
      peer.review=receipt;peer.credit='复核';
    }else return;
    delete record.signed;
    this.record(record);
  }
  private protection(check:ProtectReply|null,now:number){
    if(check?.action==='place'&&check.dimension===this.world.replace(/^minecraft:/,''))this.permission={
      at:[check.x,check.y,check.z],status:check.status,checkedAt:now};
  }
  observePayload(channel:unknown,data:unknown,now=Date.now()){
    if(channel===PROTECTION_CHANNEL)this.protection(parseProtectReply(data,channel,now),now);
  }
  /** Called only by the core's trusted server feedback path. Old guild events
   * lack coordinates. Preserve that uncertainty: never credit by category. */
  observe(text:string,now=Date.now()){
    if(this.broken||text.length>8192)return;
    if(/^MC_PROTECT(?:ION)? /u.test(text)){
      this.protection(parseProtectReply(text,undefined,now),now);
      return;
    }
    const m=/^MC_(LAND_ACCESS|GUILD_CHEST_EVENT) (\{[^\n\r]*\})$/.exec(text);
    if(!m)return;
    let v:Record<string,unknown>;
    try{v=JSON.parse(m[2]);}catch{return;}
    if(!v||v.world!==this.world)return;
    const at=[v.x,v.y,v.z];
    if(!xyz(at))return;
    if(m[1]==='LAND_ACCESS'){
      if(v.action==='place')this.permission={at,status:landAccessStatus(v),checkedAt:now};
      return;
    }
    const p=this.active;
    if(!p||p.closed||!p.chest||!p.before||!same(p.chest,at)||v.schemaVersion!==1||v.type!=='guild_chest_access'||
      v.action!=='deposit'||!Array.isArray(v.deposited)||v.deposited.length!==1||!validAge(p.before.at,now,120000))return;
    const item=v.deposited[0],name=typeof item?.material==='string'?item.material.replace(/^minecraft:/,''):'';
    if(!mat.test(name)||!Number.isSafeInteger(item.quantity)||item.quantity<=0)return;
    const record=structuredClone(p);
    const peer=record.peers.find(peer=>peer.accepted&&!peer.withdrawn&&(peer.role==='supplier'||peer.role==='builder')&&
      peer.uuid===v.actorUuid&&peer.name===v.actorName);
    if(!peer)return;
    peer.deposit={item:name,count:item.quantity,at:now};
    this.record(record);
  }
  private access(p:Project,now:number){
    const check=this.permission;
    return check&&same(check.at,p.anchor)&&validAge(check.checkedAt,now,15000)?check.status:'unknown';
  }
  brief(now=Date.now()){
    const p=this.active;if(!p||p.closed)return;
    return {project:p.project,anchor:p.anchor,blueprint:p.blueprint,inspection:p.inspection?.ok??null,
      text:'[共建 '+p.project+'] '+p.blueprint+' @'+p.anchor.join(',')+'，仅锚点权限 '+this.access(p,now)+
        '，已应邀 '+p.peers.filter(x=>x.accepted&&!x.withdrawn).map(x=>x.name+'('+roleName[x.role]+')').join('、').slice(0,96)+
        '，上次整图 '+(!p.inspection?'未验':p.inspection.ok?'通过':'待补')+'。mc_co_build status 核对分工、签收和署名。'};
  }

  private stock(p:Project,port:CoopPort,now:number){
    if(!p.chest)return '计划中未指定工地箱。';
    const current=port.inventory(p.chest);
    if(!current||current.at<p.createdAt||!validAge(current.at,now,60_000))return '请在现场打开绑定单箱获取新读数。';
    const prev=p.before;
    if(!prev){p.before=current;return '已记下单箱基线，实际存取后重新打开同箱再查 supply。';}
    if(current.at<=prev.at)return '同一快照不重复计算，待新开箱。';
    const delta:Record<string,number>={};
    for(const name of new Set([...Object.keys(prev.items),...Object.keys(current.items)])){
      const diff=(current.items[name]??0)-(prev.items[name]??0);
      if(diff)delta[name]=diff;
    }
    p.change={from:prev.at,to:current.at,delta};
    for(const peer of p.peers){
      const d=peer.deposit;
      if(!d)continue;
      // A player claim, an unrelated box and a chest delta alone are insufficient.
      if(!peer.withdrawn&&peer.accepted&&d.at>prev.at&&d.at<current.at&&delta[d.item]===d.count&&
          p.peers.filter(other=>other.deposit?.item===d.item).length===1){
        peer.credit='供料 '+d.item+'×'+d.count;
      }
    }
    for(const peer of p.peers)delete peer.deposit;
    p.before=current;
    return '同一工地箱实测净变化（正值入箱，负值取出）。无逐人同箱凭证不署供料者。';
  }
  private inspect(p:Project,port:CoopPort,now:number){
    const result=port.survey(p.blueprint);
    // Reuse the core's strict checkAir=true, missing/conflicts/unknown=0 verdict.
    // The server extension API currently exposes only its rendered success.
    const count=result?.match(/^蓝图「[^」\r\n]+」对上 (\d+)\/(\d+) 格,绑定原点 /);
    const expected='蓝图「'+p.blueprint+'」对上 '+count?.[1]+'/'+count?.[2]+' 格,绑定原点 ('+p.anchor.join(', ')+')';
    const ok=!!count&&Number(count[1])>0&&count[1]===count[2]&&result!.startsWith(expected)&&result!.endsWith(',整张图都到位了');
    const repeat=p.inspection?.ok&&validAge(p.inspection.at,now,300000);
    if(!ok||!repeat){
      for(const peer of p.peers)if(peer.review){delete peer.review;delete peer.credit;}
      delete p.signed;
    }
    p.inspection={at:ok&&repeat?p.inspection!.at:now,ok,text:result?.slice(0,300)??'暂无读数',challenge:ok?(repeat?p.inspection?.challenge:token()):undefined};
    return ok;
  }
  run(args:Record<string,unknown>,port:CoopPort,now=Date.now()):ToolOutcome{
    if(this.broken)return fail('共建账本不可用，保留原档待检查。');
    if(Object.keys(args).some(k=>!Object.hasOwn((CO_BUILD_TOOL.parameters.properties as object),k)))return fail('只接受计划参数，玩家答复与工程证据不能手填。');
    const action=args.action;
    let p=this.active?structuredClone(this.active):undefined;
    let note='';
    if(action==='plan'){
      const bp=args.blueprint;
      if(typeof bp!=='string'||!/^[a-zA-Z0-9_.:-]{1,96}$/.test(bp))return fail('需要已装载的蓝图键。');
      const d=port.design(bp);
      if(!d?.version)return fail('先装载蓝图。');
      const anchor=args.at??d.anchor;
      if(!xyz(anchor)||d.anchor&&!same(anchor,d.anchor))return fail('请提供拟建锚点 at，已绑定蓝图必须使用原锚点。');
      const chest=args.chest;
      if(chest!==undefined&&(!xyz(chest)||Math.hypot(...chest.map((x,i)=>x-anchor[i]))>32))return fail('工地箱须在锚点 32 格内。');
      if(p&&!p.closed){
        if(p.blueprint!==bp||p.version!==d.version||!same(p.anchor,anchor)||JSON.stringify(chest)!==JSON.stringify(p.chest))
          return fail('已有在办项目，先按原编号查验或取消。');
      }else p={project:token(),blueprint:bp,version:d.version,anchor:[...anchor],chest:chest as Point|undefined,createdAt:now,peers:[]};
      note='仅登记计划。按 housing.status 核验整地后，用 /mycli protect place '+p.anchor.join(' ')+' 核对该格，地块变化即停工。仅接受可核验 UUID 的在线玩家文字应邀及现场复核，NPC 和语音不代签。';
    }else{
      if(!p)return action==='status'?{text:'尚无共建项目。用 plan 指定 blueprint、at 和可选 chest。'}:fail('尚未登记项目。');
      if((action!=='status'||args.project!==undefined)&&args.project!==p.project)return fail('请用原项目 project，先查 status。');
      if(action!=='status'&&p.closed)return fail('该项目已关闭。');
      if(action==='cancel'){p.closed='cancelled';note='仅取消共建计划，未拆除建筑。';}
      else if(action!=='status'){
        const d=port.design(p.blueprint);
        if(!d||d.version!==p.version||d.anchor&&!same(p.anchor,d.anchor))return fail('工程版本或锚点已变，不能移用旧记录。');
        if(action==='invite'){
          const name=args.player,role=args.role as Role;
          if(typeof name!=='string'||!/^[A-Za-z0-9_]{1,16}$/.test(name)||!roles.includes(role))return fail('请选择在线账号 player 与 role。');
          const id=port.player(name);
          if(!id||!uuid.test(id)||id===this.owner)return fail('需要核实其他在线玩家 UUID。');
          let peer=p.peers.find(x=>x.uuid===id||x.name===name);
          if(peer&&(peer.name!==name||peer.uuid!==id||peer.role!==role||peer.withdrawn))return fail('该身份或分工冲突，拒绝移用。');
          if(!peer){
            if(p.peers.length>=8)return fail('分工名额已满。');
            peer={uuid:id,name,role,nonce:token(),invitedAt:now};
            p.peers.push(peer);
          }else if(!peer.accepted&&!validAge(peer.invitedAt,now,1800000)){
            peer.nonce=token();peer.invitedAt=now;
          }
          note=peer.accepted?'已接受，勿重邀。':'尚未发送。请私聊 '+name+' 邀其在 '+p.anchor.join(',')+' 参与 '+p.blueprint+' 的'+roleName[role]+'。愿意请回复「'+instructions(peer)+'」，可另回「同意署名 '+peer.nonce+'」。';
        }else if(action==='supply')note=this.stock(p,port,now);
        else if(action==='inspect'||action==='credit'||action==='close'){
          if(!d.anchor)return fail('尚未实地绑定工地锚点。');
          const ok=this.inspect(p,port,now);
          if(!ok)note='未验收，不可完工或署名。';
          else if(action==='inspect')note='整图通过。请已应邀的在线玩家复核人在锚点 16 格内现场检查，确认后文字回复「验收通过 '+p.inspection!.challenge+'」。NPC 和语音不能代签，不代表通过考试。';
          else{
            const names=p.peers.filter(x=>x.accepted&&!x.withdrawn&&x.consent&&x.credit).map(x=>x.name+' '+x.credit);
            if(action==='credit'){
              p.signed=names;
              note=names.length?'仅生成获同意的贡献清单。实体告示牌仍需另行书写和回读。':'无已核实且同意署名的伙伴，未生成署名。';
            }else if(!p.peers.some(x=>x.accepted&&!x.withdrawn&&x.review))note='还需同伴复核，未关闭。';
            else if(JSON.stringify(p.signed)!==JSON.stringify(names))note='请先执行 credit 核对署名，未关闭。';
            else {p.closed='archived';note='共建整图与同伴复核通过，已归档。不代表考试通过或奖励领取。';}
          }
        }else return fail('未知共建动作。');
      }
    }
    if(action!=='status')this.record(p);
    if(this.broken)return fail('共建记录未能可靠保存，先检查磁盘。');
    const data={project:p.project,blueprint:p.blueprint,anchor:p.anchor,chest:p.chest,closed:p.closed,
      world:this.world,anchorOnly:this.access(p,now),signed:p.signed,
      latestNet:p.change,inspection:p.inspection,
      peers:p.peers.map(x=>({name:x.name,role:x.role,accepted:!!x.accepted&&!x.withdrawn,
        consent:!!x.consent&&!x.withdrawn,contribution:x.credit,withdrawn:x.withdrawn,
        respond:x.withdrawn?undefined:!x.accepted?instructions(x):!x.consent?'同意署名 '+x.nonce:undefined}))};
    return {text:[note,JSON.stringify(data)].filter(Boolean).join('\n'),data};
  }
}
