import * as extension from 'agent-mc-world/extension';

// The published compatibility SDK predates this optional capability. Do not
// implement a second copy of its policy for hosts on the old SDK.
interface Cycle {
  arrived(scope:string,key:string,now:number):void;
  retryAfterMs(scope:string,key:string,now:number):number;
  clear():void;
}
const Cycle = (extension as unknown as {ConfirmedTravelCycle?:new()=>Cycle}).ConfirmedTravelCycle;
type View = {ownerUuid:string;worldKey:string;connection:number;revision:number;at?:readonly number[]};
const scope=(v:View)=>JSON.stringify([v.ownerUuid,v.worldKey,v.connection,v.revision]);

/** Verified arrival and nearby route landmarks for the optional server profile. */
export const TRIAL_ARENA_TRAVEL = {
  name: '试炼场入口', target: { x: -594, y: 91, z: -313 }, radius: 4,
  landing: [-590, 91, -314], command: '/mycli goto arena',
} as const;

export const VILLAGE_TRAVEL = {
  name: '出生村庄', target: { x: -544, y: 66, z: -440 }, radius: 5,
  landing: [-544, 67, -440], command: '/mycli goto village',
} as const;

type Point = readonly [number, number, number];
const verified = new Map<string, Point>([
  ['arena', TRIAL_ARENA_TRAVEL.landing],
  ['village', VILLAGE_TRAVEL.landing],
  ['guild', [-489, 67, -498]],
]);

/** Per connection. Only trusted server arrival coordinates can override public landmarks.
 * Personal waypoints can move; never store them across connections or treat them as static. */
export class TravelLandings {
  private readonly recent = new Map<string, { dimension: string; point: Point; time: number }>();
  private readonly cycle = Cycle ? new Cycle() : undefined;
  private last?:Point;
  private requested?: { id:string; scope:string; time:number };
  private localReturn?: { id:string; scope:string; time:number; point:Point };
  reset() {
    this.recent.clear(); this.cycle?.clear(); this.last=undefined;
    this.requested=undefined; this.localReturn=undefined;
  }

  // Server arrival ids are not a command catalogue. Some arrivals report
  // a category (e.g. team) rather than a valid public destination.
  submitted(command:string, view?:View, now=Date.now()) {
    if(!/^\/mycli\s+(?:goto\b|locate\s+tp\b|guild\s+hall\b)/iu.test(command.trim()))return;
    this.localReturn=undefined;
    const id=/^\/mycli\s+goto\s+([a-z][a-z0-9_-]{0,47})$/iu.exec(command.trim())?.[1];
    this.requested=id && view?.ownerUuid ? {id,scope:scope(view),time:now} : undefined;
  }

  /** Optional, one-shot escape lead. Does not send a command or spend mana. */
  waterReturnHint(view:View|undefined, now=Date.now()):string|undefined {
    const proof=this.localReturn;
    if(!proof || !view?.at || view.at.length!==3 || !view.at.every(Number.isFinite)
        || scope(view)!==proof.scope || now<proof.time || now-proof.time>=300_000
        || view.at[1]>=proof.point[1] || Math.hypot(...proof.point.map((v,i)=>v-view.at![i]))>14)return;
    this.localReturn=undefined;
    const command='/mycli goto '+proof.id;
    if(this.cycleIssue(command,view,now))return;
    return '[落水回程] 刚才 '+command+' 到过 ['+proof.point.join(', ')+']。若低岸走不通，可核实魔力后尝试返回，未代发。以脚下干地站稳为准。';
  }

  cycleIssue(command:string,view:View|undefined,now=Date.now()) {
    const id=/^\/mycli\s+goto\s+([a-z][a-z0-9_-]{0,47})$/iu.exec(command.trim())?.[1].toLowerCase();
    if(!id||!view?.at||!this.last||view.at.length!==3||!view.at.every(Number.isFinite)||
        Math.hypot(...this.last.map((v,i)=>v-view.at![i]))>14)return null;
    const wait=this.cycle?.retryAfterMs(scope(view),id,now);
    return wait?'刚在两个传送点反复往返，未再次传送或扣魔力。先核实本地补给和委托所需入口，换有效路线。该方向还需 '+Math.ceil(wait/1000)+' 秒。':null;
  }

  observe(text: string, now = Date.now(), view?:View) {
    const m = /^MC_TRAVEL id=([^\s=]{1,80}) mana=\d+ dimension=([a-z0-9_.:/-]+) x=(-?\d{1,8}) y=(-?\d{1,5}) z=(-?\d{1,8})$/u.exec(text);
    if (!m) {
      if(/^MC_TRAVEL\s+.*\bstatus=(?:failed|cancelled|denied|rejected)\b/u.test(text))this.requested=undefined;
      return;
    }
    const [, id, dimension, x, y, z] = m;
    const request=this.requested;
    this.requested=undefined;
    this.localReturn=undefined;
    // Only authenticated, completed arrivals count. Pending, failed,
    // ordinary chat, and admission calls never arm or extend the limit.
    if(view?.ownerUuid && dimension===view.worldKey && /^[a-z][a-z0-9_-]{0,47}$/iu.test(id)){
      this.last=[+x,+y,+z];
      if(request && request.id===id && request.scope===scope(view) && now>=request.time && now-request.time<20_000){
        this.localReturn={id,scope:request.scope,time:now,point:this.last};
      }
      this.cycle?.arrived(scope(view),id.toLowerCase(),now);
    } else {this.last=undefined;this.cycle?.clear();}
    this.recent.delete(id);
    if (this.recent.size >= 32) this.recent.delete(this.recent.keys().next().value!);
    this.recent.set(id, { dimension: dimension.replace(/^minecraft:/, ''), point: [+x, +y, +z], time: now });
  }

  mismatch(step: { command: string; at: readonly (string | number)[]; within: number; dimension?: string },
           current: string, now = Date.now()): {block: boolean; hint: string} | null {
    const cmd = step.command.trim();
    // A relative zero origin in the same realm trivially satisfies the arrival
    // predicate. Keep absolute, offset and cross-world arrival checks intact.
    if (/^\/(?:home|(?:warp|mycli\s+(?:travel|cast))\s+home)$/iu.test(cmd)
        && (!step.dimension || step.dimension.replace(/^minecraft:/, '') === current.replace(/^minecraft:/, ''))
        && step.at.length === 3 && step.at.every(v => typeof v === 'string' && /^~(?:[+-]?0+)?$/u.test(v))) {
      return {block:true, hint:'server_travel.at 填的是脚下，无法验证归乡。未发送命令，未确认回家。千灯纪可用 mc_cast {"spell":"home"} 尝试归乡，核对服务端回执、世界和位置；冷却时不要重发。'};
    }
    const id = cmd === '/mycli guild hall' ? 'guild' : /^\/mycli goto ([^\s=]{1,80})$/u.exec(cmd)?.[1];
    if (!id || step.at.length !== 3 || !step.at.every(Number.isFinite)) return null;
    const dimension = (step.dimension || current).replace(/^minecraft:/, '');
    const seen = this.recent.get(id);
    const fresh = seen && now >= seen.time && now - seen.time < 300_000 ? seen : undefined;
    const point = fresh ? (fresh.dimension === dimension ? fresh.point : undefined)
      : dimension === 'overworld' ? verified.get(id) : undefined;
    if (!point || Math.hypot(...point.map((v, i) => v - Number(step.at[i]))) <= step.within + 1) return null;
    const hint = 'server_travel.at 核验的是传送落点。' + cmd + ' 在 ' + dimension + ' 的'
      + (fresh ? '最近回执' : '已核验落点') + '为 [' + point.join(',') + ']。用该点验收到达，再独立 goto 目的地。';
    return verified.has(id) ? {block:true, hint} : {block:false, hint:hint + '个人路标可能已移动，先核对 /mycli waypoint list。'};
  }
}
