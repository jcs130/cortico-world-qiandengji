import { QIANDENGJI_SERVER_QUERIES } from './server-query.ts';

/** The server counts bodies for encounter scaling, but only participating
 * players for the guild's party-clear proof. Never infer either from chat. */
function floorParty(value:Record<string,unknown>,floor:number){
  const {presentCount,presentPlayers}=value;
  const presentCompanions=Object.hasOwn(value,'presentCompanions')?value.presentCompanions:value.presentMaidAgents;
  if(Object.hasOwn(value,'presentMaidAgents')&&value.presentMaidAgents!==presentCompanions)return;
  if(value.schemaVersion!==1||value.active!==true||value.participant!==true||!floor||
    typeof value.run!=='string'||!value.run.trim()||!Number.isSafeInteger(value.revision)||Number(value.revision)<0||
    value.globalFloor!==undefined&&value.globalFloor!==floor||
    typeof presentCount!=='number'||typeof presentPlayers!=='number'||typeof presentCompanions!=='number'||
    ![presentCount,presentPlayers,presentCompanions].every(n=>Number.isSafeInteger(n)&&n>=0)||
    presentCount!==presentPlayers+presentCompanions)return;
  return {presentCount,presentPlayers,presentCompanions};
}

/** Only trusted server messages reach this state; player chat is never parsed.
 * An unfinished room is a reason to look, not a position or permission to attack.
 */
export class TrialSearchState {
  private current: {key:string;remaining:number;observedAtMs:number;expiresAtMs:number} | undefined;
  private progress: {source:string;run:string|null;revision:number|null;participant:boolean;active:boolean;
    canStart?:boolean;worldKey?:string;party?:ReturnType<typeof floorParty>;runDifficulty?:string;
    floor:number;remainingMobs:number|null;floorCleared:boolean;observedAtMs:number;
    guidance?:Record<string,unknown>;terminal?:{status:string;outcome:string;reason:string|null}} | undefined;
  private epoch=0;
  private startedAt?:number;
  private lastClearProbe?:string;
  /** A broadcast may prompt one self query before transfer. It never proves
   * progress. Only a response with the player's own run can do that. */
  requestClearCheck(text:string,user:string,world:string|null|undefined,now:number){
    const clear=/^(?:【试炼塔·第(\d+)层】\s*)?第\s*(\d+)\s*\/\s*\d+\s*层已通关[。！!]/u.exec(text);
    const r=this.room;
    if(!clear||!r||!user||!world||r.user!==user||r.world&&r.world!==world||
       r.moved!==undefined||r.cleared||now<r.at||now-r.at>=180000||
       !r.run||r.floor!==Number(clear[2])||clear[1]&&Number(clear[1])!==r.floor)return false;
    const marker=JSON.stringify([user,world,r.run,r.floor]);
    if(marker===this.lastClearProbe)return false;
    this.lastClearProbe=marker;
    return true;
  }
  /** An identical query can legitimately reuse a pre-start receipt. The old
   * request stays readable by ID but cannot describe the new attempt. */
  predatesStart(receipt:Record<string,unknown>|undefined){
    return this.startedAt!==undefined && receipt?.reused===true && receipt.phase==='replied'
      && typeof receipt.endedAt==='string' && Date.parse(receipt.endedAt)<this.startedAt;
  }
  private transit?:{sample:NonNullable<TrialSearchState['progress']>; until:number; user:string; world:string};
  // Keep room policy separate from historical clear evidence. A forced
  // return can leave the player alive in the same world, even without a result.
  private room?:{user:string;world?:string;run:string;revision:number;floor:number;at:number;moved?:number;cleared?:boolean};
  viewerRoom() {
    const r = this.room;
    return r && { run: r.run, floor: r.floor, cleared: r.cleared === true };
  }
  inRoom(now=Date.now()){
    const r=this.room;
    return !!r&&r.moved===undefined&&!r.cleared&&now>=r.at&&now-r.at<180000;
  }
  reset(){this.startedAt=undefined;this.room=undefined;this.current=undefined;this.progress=undefined;this.transit=undefined;this.epoch++;}
  /** Teleports invalidate the room immediately. A return packet may precede
   * the matching result, so keep a short correlation slot, never a live room. */
  relocate(user:string,world:string|null|undefined,now=Date.now()){
    const sample=this.progress;
    if(this.room){
      if(!world||user!==this.room.user||this.room.world&&this.room.world!==world||now<this.room.at||now-this.room.at>=180000)this.room=undefined;
      else this.room.moved??=now;
    }
    if(user&&world&&sample?.active&&sample.participant&&sample.run&&sample.revision!==null
      &&(!sample.worldKey||sample.worldKey===world)&&sample.observedAtMs<=now&&now-sample.observedAtMs<60000)
      this.transit={sample,until:now+30000,user,world};
    else if(sample||this.transit?.world!==world||this.transit?.user!==user)this.transit=undefined;
    this.current=undefined;this.progress=undefined;this.epoch++;
  }
  read(now=Date.now()){return this.current&&this.current.expiresAtMs>now?{...this.current}:undefined;}
  facts(now=Date.now()){
    if(!this.progress)return {source:'server',fresh:false,status:'unverified',floorCleared:null,query:'trial.status'};
    const fresh=now>=this.progress.observedAtMs&&now-this.progress.observedAtMs<60000;
    const {party:counts,...progress}=this.progress;
    const party=fresh&&progress.source==='MC_TRIAL_STATE'&&counts?{...counts}:undefined;
    return {...(party?{party}:{}),...progress,fresh,status:fresh?'observed':'stale',
      canStart:fresh&&this.progress.source==='MC_TRIAL_STATE'?this.progress.canStart:undefined,
      guidance:fresh?this.progress.guidance??null:null,
      requiresStatusRead:!!this.progress.terminal||!fresh||this.progress.source!=='MC_TRIAL_STATE',
      floorCleared:fresh?this.progress.floorCleared:null,query:'trial.status',
      meaning:(party?'本层玩家 '+party.presentPlayers+' 名，伙伴 '+party.presentCompanions+' 名。'+
        (party.presentPlayers<2?'未见两名参赛玩家，伙伴同行不补足组队通关人数。':'在场人数不证明协作已通过。'):'')+
        '当前挑战观察；participant=false 只表示没有参赛身份，不证明已离开试炼建筑。历史 lastOutcome、局部战斗 clear、没看见敌人均不是本层通关证据。过期后须重新查询 trial.status 获取当前指引。'};
  }
  observe(text:string,username:string,now=Date.now(),worldKey?:string|null){
    // This method is only fed trusted server feedback. The server decorates
    // room lifecycle messages; preserve that protocol instead of losing them.
    text=text.replace(/^【试炼塔·第\d+层】\s*/, '');
    if(text.startsWith('MC_DUNGEON_START ')&&username&&text.split(/\s+/u).includes('recipient='+username)){
      this.reset();
      const f=Object.fromEntries(text.split(/\s+/u).slice(1).map(s=>s.split('=')));
      if(!f.run||!/^\d+$/.test(f.revision)||!Number.isSafeInteger(+f.revision)||!Number.isSafeInteger(+f.floor)||+f.floor<1)return;
      this.startedAt=now;
      this.room={user:username,world:worldKey??undefined,run:f.run,revision:+f.revision,floor:+f.floor,at:now};
      return;
    }
    const room=this.room;
    if(room&&room.user===username){
      const entered=/^已传送 \d+ 位登记参赛者进入第\s*(\d+)\s*\/\s*\d+\s*层[：:]/u.exec(text);
      // A public room announcement alone never enrolls a bystander.
      if(entered&&room.moved!==undefined&&now>=room.moved&&now-room.moved<=3000&&+entered[1]===room.floor+1)
        this.room={...room,floor:+entered[1],at:now,moved:undefined,cleared:false};
      const cleared=/^第\s*(\d+)\s*\/\s*\d+\s*层已通关/u.exec(text);
      if(cleared&&+cleared[1]===room.floor)room.cleared=true;
    }
    const native=QIANDENGJI_SERVER_QUERIES.find(q=>q.id==='trial.status')!.matchReply(text,[],username)?.data as Record<string,unknown>|undefined;
    if(native){
      this.record({...native,worldKey:native.worldKey??worldKey},'MC_TRIAL_STATE',now);return;
    }
    if(text.startsWith('MC_TRIAL_RESULT ')){
      let result:Record<string,unknown>;
      try {result=JSON.parse(text.slice('MC_TRIAL_RESULT '.length));}catch{return;}
      if(!result||typeof result!=='object'||Array.isArray(result))return;
      if(room&&room.user===username&&result.schemaVersion===1&&result.activityType==='trial_tower'
        &&result.recipient===username&&result.run===room.run&&Number.isSafeInteger(result.revision)&&Number(result.revision)>room.revision
        &&Number.isSafeInteger(result.floor)&&Number(result.floor)>=room.floor
        &&(!result.worldKey||result.worldKey===(worldKey??room.world))
        &&(result.status==='completed'||result.status==='cancelled'))this.room=undefined;
      const pending=this.transit;
      const previous=this.progress??(pending&&pending.user===username&&pending.world===worldKey
        &&pending.until>=now&&pending.sample.observedAtMs<=now?pending.sample:undefined);
      if(result.worldKey!==undefined&&result.worldKey!==(worldKey??previous?.worldKey))return;
      if(!previous||previous.terminal||!previous.active||!previous.participant||!username||result.schemaVersion!==1||result.recipient!==username||result.activityType!=='trial_tower'
        ||typeof result.run!=='string'||result.run!==previous.run
        ||!Number.isSafeInteger(result.revision)||Number(result.revision)<=(previous.revision??-1)
        ||!Number.isSafeInteger(result.floor)||Number(result.floor)<previous.floor
        ||!(result.status==='completed'&&['won','lost','aborted'].includes(String(result.outcome))
          ||result.status==='cancelled'&&result.outcome==='failed'))return;
      this.current=undefined;
      this.transit=undefined;
      // An explicit run terminal retires active-room facts immediately. It does
      // not prove a route, reward pickup or physical departure from the room.
      this.progress={...previous,floor:Number(result.floor),source:'MC_TRIAL_RESULT',revision:Number(result.revision),
        active:false,participant:false,remainingMobs:null,floorCleared:false,observedAtMs:now,guidance:undefined,
        terminal:{status:String(result.status),outcome:String(result.outcome),reason:typeof result.reason==='string'&&result.reason.length<=1024?result.reason:null}};
      return;
    }
    if(text.startsWith('MC_DUNGEON status ')){
      const fields=Object.fromEntries(text.slice('MC_DUNGEON status '.length).split(/\s+/).map(s=>{const i=s.indexOf('=');return [s.slice(0,i),s.slice(i+1)];}));
      if(!username||fields.recipient!==username||fields.activityType!=='trial_tower'
        ||!['true','false'].includes(fields.participant)||!['true','false'].includes(fields.globalActive))return;
      this.record({recipient:username,active:fields.globalActive==='true',participant:fields.participant==='true',
        floor:Number(fields.selfFloor),globalFloor:Number(fields.globalFloor),remainingMobs:Number(fields.remainingMobs),globalState:fields.globalState,
        run:fields.run,revision:fields.revision,globalDifficulty:fields.globalDifficulty},'MC_DUNGEON status',now);return;
    }
    // The native self/global distinction is mandatory. A global count alone
    // cannot enlist this player or resurrect a previous challenge.
    // The same /arena status response sends JSON, a localized sentence and
    // then the legacy wire echo. Keep all three at the JSON observation time.
    const p=this.progress;
    if(text.startsWith('本人试炼：')&&p?.source==='MC_TRIAL_STATE'&&now>=p.observedAtMs&&now-p.observedAtMs<=1500){
      if(!p.participant&&text.startsWith('本人试炼：未参赛；全服试炼：'))return;
      const heading=/^本人试炼：参赛中；全服试炼：第\s*(\d+)\/\d+\s*层/.exec(text);
      if(heading&&p.participant&&p.active&&Number(heading[1])===p.floor){
        const left=/本层剩余\s*(\d+)\s*只怪物[。.]?$/.exec(text);
        if(left?Number(left[1])===p.remainingMobs:
          p.remainingMobs===0&&(p.floorCleared?text.includes('秒后自动下楼'):text.includes('准备刷怪')))return;
      }
    }
    const match=/^本人试炼：参赛中；全服试炼：第\s*(\d+)\/\d+\s*层[^\n]*本层剩余\s*(\d+)\s*只怪物[。.]?$/.exec(text);
    if(match){this.record({active:true,participant:true,floor:Number(match[1]),remainingMobs:Number(match[2])},'server-message',now);return;}
    const entered=/^(?:附近\s+\d+\s+人进入第|进入第|已恢复第)\s*(\d+)\s*\/\s*\d+\s*层/.exec(text);
    if(entered){
      // Nearby room broadcasts alone cannot prove that this account entered.
      // Preserve a verified participant; otherwise require a self query.
      const previous=this.progress;this.current=undefined;this.epoch++;
      this.progress=previous?.participant&&previous.active&&now>=previous.observedAtMs&&now-previous.observedAtMs<60000?{...previous,source:'server-room-transition',
        floor:Number(entered[1]),remainingMobs:null,floorCleared:false,observedAtMs:now,guidance:undefined}:undefined;return;
    }
    const cleared=/^第\s*(\d+)\s*\/\s*\d+\s*层已通关/.exec(text);
    if(cleared&&this.progress?.active&&now>=this.progress.observedAtMs&&now-this.progress.observedAtMs<60000&&this.progress.participant&&this.progress.floor===Number(cleared[1])){
      this.current=undefined;this.progress={...this.progress,source:'server-floor-clear',remainingMobs:0,floorCleared:true,observedAtMs:now,guidance:undefined};return;
    }
    if(/^(?:进入第|已恢复第|第\s*\d+\s*\/\s*\d+\s*层已通关|本人试炼：)/.test(text)){
      const next=this.room?.cleared&&text.startsWith('第')?this.room:undefined;
      this.reset();this.room=next;
    }
  }
  private record(native:Record<string,unknown>,source:string,now:number){
    const floor=Number(native.selfFloor??native.floor),remaining=Number(native.remainingMobs);
    if(!Number.isSafeInteger(floor)||floor<0||!Number.isSafeInteger(remaining)||remaining<0)return;
    const run=typeof native.run==='string'?native.run:null;
    const revision=native.revision!==undefined&&Number.isSafeInteger(Number(native.revision))?Number(native.revision):null;
    // The same status command also emits a legacy summary milliseconds later.
    // A compatible, unversioned or same-revision echo cannot erase the richer native reply or
    // extend its freshness. Conflicting legacy facts still require a new query.
    const previous=this.progress;
    if(source==='MC_DUNGEON status'&&previous&&
      ((run===null&&revision===null)||(run!==null&&run===previous.run&&revision!==null&&revision===previous.revision))){
      if(previous.terminal){this.current=undefined;return;}
      if(previous.source==='MC_TRIAL_STATE'&&previous.floor===floor&&previous.remainingMobs===remaining
        &&previous.participant===(native.participant===true)&&previous.active===(native.active===true)
        &&(!Number.isFinite(native.globalFloor)||!previous.participant||native.globalFloor===floor)
        &&(native.globalState===undefined||previous.floorCleared===(native.globalState==='cleared'&&remaining===0&&previous.participant&&previous.active)))return;
    }
    if(run&&run===previous?.run&&(previous.terminal||revision===null&&previous.revision!==null))return;
    if(run&&run===this.progress?.run&&revision!==null&&this.progress.revision!==null&&revision<this.progress.revision)return;
    if(run&&run!==this.progress?.run)this.epoch++;
    // AgentFriend's JSON uses a reason during the floor break. The textual
    // echo uses globalState=cleared. The countdown fields disappear on the
    // last tick, so neither a timer nor a zero mob count proves a clear.
    const intermission=source==='MC_TRIAL_STATE'&&!!run&&revision!==null&&floor>0
      &&native.reason==='wait_next_floor'&&native.floor===floor&&floor<Number(native.maxFloor)
      &&(native.nextFloor===undefined||native.nextFloor===floor+1)
      &&(native.state===undefined||native.state==='cleared')
      &&(native.globalState===undefined||native.globalState==='cleared');
    this.transit=undefined;
    // selectedDifficulty is the preference for the NEXT start, not evidence for this room.
    const difficulty=native.globalDifficulty;
    this.progress={source,run,revision,participant:native.participant===true,active:native.active===true,
      ...(run&&revision!==null&&native.participant===true&&native.active===true
        &&typeof difficulty==='string'&&/^[a-z_]{1,32}$/u.test(difficulty)?{runDifficulty:difficulty}:{}),
      party:source==='MC_TRIAL_STATE'?floorParty(native,floor):undefined,
      canStart:typeof native.canStart==='boolean'?native.canStart:undefined,
      worldKey:typeof native.worldKey==='string'?native.worldKey:undefined,
      floor,remainingMobs:remaining,floorCleared:native.participant===true&&native.active===true&&remaining===0
        &&(native.globalFloor===undefined||Number(native.globalFloor)===floor)
        &&(native.globalState==='cleared'||native.state==='cleared'||intermission),observedAtMs:now,
      guidance:this.guidance(native)};
    if(source==='MC_TRIAL_STATE'||source==='MC_DUNGEON status'){
      if(!native.active||!native.participant)this.room=undefined;
      else if(run&&revision!==null&&floor>0&&typeof native.recipient==='string')
        this.room={user:native.recipient,world:this.progress.worldKey??(this.room?.run===run?this.room.world:undefined),
          run,revision,floor,at:now,cleared:this.progress.floorCleared};
    }
    if(native.active&&native.participant&&remaining>0)this.set(floor,remaining,now);
    else this.current=undefined;
  }
  private guidance(native:Record<string,unknown>){
    const value:Record<string,unknown>={source:'server',automaticExecution:false};
    for(const key of ['reason','nextAction','nextCommand','verifyCommand']){
      if(typeof native[key]==='string'&&native[key].length<=1024)value[key]=native[key];
    }
    // This is the optional server query adapter's validated landing profile,
    // not a fabricated path from the entrance button coordinates.
    if(native.reason==='reach_trial_entrance'&&native.participant===false&&native.canStart===false
      &&native.nextCommand==='/mycli goto arena'&&native.entryTravel)value.entryTravel=native.entryTravel;
    return Object.keys(value).length>2?value:undefined;
  }
  private set(floor:number,remaining:number,now:number){
    if(!Number.isSafeInteger(floor)||floor<1||!Number.isSafeInteger(remaining)||remaining<=0){this.reset();return;}
    this.current={key:`trial-room:${this.epoch}:${floor}`,remaining,observedAtMs:now,expiresAtMs:now+60000};
  }
}
