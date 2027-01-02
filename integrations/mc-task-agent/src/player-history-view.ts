import { EventCondenser, type EventEnvelope } from 'agent-mc-world/client';
import type { ProjectableEvent } from './event-view.ts';
import { MEMORY } from './observation.ts';

type Delivery = ProjectableEvent & {origin?: string; senderKey?:string};
type Last = {scope:string; world:string; contextScope:string; at:number; cursor:number; ordinal:number};

/**
 * The SDK already defines an unchanged player history. Adapt only trusted
 * native records back to that shape after the host has attached its scope.
 * The full event stays in the journal. Forget this single-entry view at each
 * handoff and refresh from the last visible copy, even under constant speech.
 */
export class PlayerHistoryView {
  private recent?: Last;
  private sdk = new EventCondenser({window:1});

  reset(){
    this.recent=undefined;
    this.sdk=new EventCondenser({window:1});
  }

  project(events:readonly Delivery[],run:string,common:ReadonlyMap<number,string|null>) {
    let out: Map<number,string|null>|undefined;
    for (const e of events) {
      const m=e.meta;
      if(m?.worldTransition || m?.bodyTransition || (m?.bodyRun && m.bodyRun!==run) ||
          (this.recent && ((m?.world && m.world!==this.recent.world) ||
            (m?.contextScope && m.contextScope!==this.recent.contextScope)))) this.reset();
      if(e.type!==MEMORY) continue;
      const text=e.text.replace(/^\[Minecraft · [^\]\r\n]{1,200}\] /u,'');
      const ordinal=m?.bodyCursor, ref=m?.gamePlayerMemorySubjectRef, at=Date.parse(e.ts??'');
      if(!m || e.origin!=='external' || e.senderKey!==e.source || !e.source ||
          !run || m.bodyRun!==run || typeof m.world!=='string' || !m.world ||
          typeof m.contextScope!=='string' || !m.contextScope || typeof ref!=='string' || !/^[a-f0-9]{32}$/u.test(ref) ||
          (m.nativeType!=='mymc.memory' && m.nativeType!=='minecraft.memory') ||
          typeof ordinal!=='number' || !Number.isSafeInteger(ordinal) || ordinal<0 || !Number.isSafeInteger(e.cursor) ||
          !e.ts || !Number.isFinite(at) || text===e.text || !text.startsWith('[游戏玩家历史] 账号 ') ||
          common.has(e.cursor) || m.channel || m.uname || m.taskOutcome) {
        this.reset();
        continue;
      }
      const scope=JSON.stringify([e.source,run,m.contextScope,m.world,m.nativeType]);
      const old=this.recent;
      if(old && old.scope===scope && (at<old.at || ordinal<=old.ordinal || e.cursor<=old.cursor)){
        this.reset();
        continue;
      }
      if(old && (old.scope!==scope || at-old.at>=120_000)) this.reset();
      const row:EventEnvelope={source:e.source,run,type:m.nativeType,origin:'external',ts:e.ts,cursor:e.cursor,
        text,meta:{gamePlayerMemory:m.gamePlayerMemory,gamePlayerMemorySubjectRef:ref}};
      const previous=this.sdk.stats.deduped;
      this.sdk.push([row]);
      const next={scope,contextScope:m.contextScope,world:m.world,at,cursor:e.cursor,ordinal};
      if(old && this.sdk.stats.deduped>previous) {
        (out??=new Map(common)).set(e.cursor,null);
        next.at=old.at;
      }
      this.recent=next;
    }
    return out??common;
  }
}
