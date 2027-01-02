type Gathering = { id: string; name: string; eventId: string; expiresAt: number; nextCommand: string };

type PhotoViewer = {ownerUuid:string;worldKey:string;revision:number;connection:number};
const photoBlocked = '上次相机回执为未就绪，冷却为零也未拍成。留影可选，先继续探路或原计划。只需本地画面可用 mc_photo，不计作服务端照片。改日或得知恢复时用 /mycli photo status 核实。';
const photoCapture = /^\/mycli\s+photo\s+take(?:\s|$)/iu;

function viewerKey(who: PhotoViewer | undefined, username: string | undefined) {
  if (!who?.ownerUuid || !who.worldKey || !username || !Number.isSafeInteger(who.revision) || !Number.isSafeInteger(who.connection)) return;
  return JSON.stringify([who.ownerUuid,who.worldKey,who.revision,who.connection,username]);
}

/** AgentCoach sends at most four active WorldEvents. Attendance is a separate server receipt. */
export class AdventureGatherings {
  private readonly notices = new Map<string, Gathering>();
  private unavailable?: {viewer:string;at:number;until:number};
  /** Called only from the trusted feedback lane. A stopped old job alone says
   * nothing about camera availability. Never infer success from a ready flag. */
  photoFeedback(text:string, who:PhotoViewer|undefined, username:string|undefined, now=Date.now()) {
    if(!text.startsWith('MC_PHOTO ')||text.length>8192)return;
    const viewer=viewerKey(who,username);
    if(!viewer)return;
    let packet;
    try {packet=JSON.parse(text.slice('MC_PHOTO '.length));}catch{return;}
    if(!packet||packet.recipient!==username||typeof packet.status!=='string')return;
    if(packet.ready===true) {
      if(this.unavailable?.viewer===viewer)this.unavailable=undefined;
      return;
    }
    if(packet.ready!==false||packet.cooldownSeconds!==0||
      !['denied','stopped','unavailable','not_ready'].includes(packet.status))return;
    // Replays cannot advance the deadline of an existing hold. Only the camera
    // is affected. A fresh capability reading can reopen capture at any time.
    if(this.cameraHint(who,username,now))return;
    const event=this.current(now).find(v=>v.id==='qd-explorers-gather');
    const ttl=event?Math.min(600_000,event.expiresAt-now):120_000;
    this.unavailable={viewer,at:now,until:now+ttl};
  }

  cameraHint(who:PhotoViewer|undefined, username:string|undefined, now=Date.now()){
    const h=this.unavailable;
    return h && h.viewer===viewerKey(who,username) && now>=h.at && now<h.until ? photoBlocked : undefined;
  }

  admission(command:string, who:PhotoViewer|undefined, username:string|undefined, now=Date.now()){
    if(!photoCapture.test(command.trim()))return;
    const hint=this.cameraHint(who,username,now);
    if(hint)return '未提交拍摄。'+hint;
  }
  current(now = Date.now()) {
    for (const [id, notice] of this.notices) if (notice.expiresAt <= now) this.notices.delete(id);
    return Array.from(this.notices.values(), notice => ({...notice}));
  }
  observe(text: string, recipient: string | undefined, now = Date.now()) {
    if (!recipient || !text.startsWith('MC_COACH ') || text.length > 4096) return;
    let v;
    try { v = JSON.parse(text.slice(9)); } catch { return; }
    if (!v || v.type !== 'adventure_gathering' || v.recipient !== recipient || v.requiresDecision !== true
      || v.participationAutomatic !== false || v.isTaskProgress !== false || v.progressMeaning !== 'event_time_remaining'
      || typeof v.id !== 'string' || !/^[a-z0-9_-]{1,80}$/.test(v.id) || !Number.isSafeInteger(v.expiresAt)
      || v.eventId !== v.id + ':' + v.expiresAt || v.expiresAt <= now || typeof v.name !== 'string'
      || !v.name.length || v.name.length > 120 || typeof v.nextCommand !== 'string' || !v.nextCommand.startsWith('/mycli ')
      || v.nextCommand.length > 160 || /[\u0000-\u001f\u007f]/.test(v.name+v.nextCommand)) return;
    this.current(now);
    const old = this.notices.get(v.id);
    if (old && old.expiresAt >= v.expiresAt) return;
    if (!old && this.notices.size >= 4) return;
    this.notices.set(v.id,{id:v.id,name:v.name,eventId:v.eventId,expiresAt:v.expiresAt,nextCommand:v.nextCommand});
  }
}
