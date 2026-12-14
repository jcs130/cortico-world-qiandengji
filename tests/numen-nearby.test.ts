import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { NumenNearbyJoin, type NumenNearbyMessage, type NumenNearbyScope } from '../integrations/qiandengji/engine/numen-nearby.ts';

const packet = (value: unknown) => ({ channel:'mcagent:voice', data:Buffer.concat([Buffer.from([1]),Buffer.from(JSON.stringify(value))]) });
const clock = 1797235200010;
function fixture(origin:'social_reply'|'hosted_speech' = 'social_reply') {
  const recipientUuid=randomUUID(), speakerUuid=randomUUID(), requestId=randomUUID(), worldUuid=randomUUID();
  const worldKey='minecraft:overworld';
  const scope: NumenNearbyScope={ generation:3, revision:4, recipientUuid, worldUuid, worldKey, position:{ x:0.5,y:71,z:0 } };
  const row={ schemaVersion:1, type:'npc_nearby_message', channel:'nearby', origin, requestId,
    messageId:['qd','npc-nearby',origin,speakerUuid,requestId].join(':'), speakerKind:'numen',
    ...(origin==='hosted_speech'?{speechRequestId:randomUUID()}:{}), speakerUuid, speakerName:'测试向导',
    recipientUuid, worldKey, worldUuid, position:{x:0.5,y:71,z:-8.25}, occurredAt:clock-10, observedAt:clock,
    text:'看这边。', trusted:false };
  const relay={displayName:row.speakerName,body:row.text,radius:12};
  const deliver=vi.fn((_row:NumenNearbyMessage|null)=>{});
  const join=new NumenNearbyJoin(()=>scope);
  const caption=()=>join.caption(row.messageId,relay,deliver);
  return {join,scope,row,relay,deliver,caption};
}

describe('recipient-bound Numen near-field events',()=>{
  beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(clock);});
  afterEach(()=>{vi.useRealTimers();});
  it.each(['caption','envelope'] as const)('delivers just once with %s first, never as player, ASR or heard audio',first=>{
    const {join,row,caption,deliver}=fixture('hosted_speech');
    const p=packet({...row,senderKind:'player',playerVerified:true,voice:true,transcript:true,worldUuidVerified:false});
    if(first==='caption'){caption();caption();}else{join.payload(p);join.payload(p);}
    expect(deliver).not.toHaveBeenCalled();
    join.payload(p);caption();join.payload(p);caption();
    vi.advanceTimersByTime(1000);
    expect(deliver.mock.calls).toEqual([[{...row,worldUuidVerified:true}]]);
    expect(vi.getTimerCount()).toBe(0);
  });
  it('requires an exact pair even when the client lacks the world UUID and never claims to have checked it',()=>{
    const {join,scope,row,caption,deliver}=fixture();
    delete scope.worldUuid;
    expect(join.payload(packet({...row,worldUuidVerified:true}))).toBe(true);
    expect(deliver).not.toHaveBeenCalled();
    expect(caption()).toBe(true);
    expect(deliver.mock.calls).toEqual([[{...row,worldUuidVerified:false}]]);
    expect(deliver.mock.calls[0]?.[0]).not.toHaveProperty('speechRequestId');
  });
  it('retains unsigned captions as old unverified relays and expires unmatched evidence without duplicating lines',()=>{
    const {join,row,relay,caption,deliver}=fixture();
    for(const insertion of [undefined,null,'',row.messageId+' extra',{insertion:row.messageId}])
      expect(join.caption(insertion,relay,deliver)).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    expect(caption()).toBe(true);
    vi.advanceTimersByTime(1000);
    expect(deliver.mock.calls).toEqual([[null]]);
    join.payload(packet(row));caption();
    expect(deliver).toHaveBeenCalledOnce();
    const other=fixture();
    other.join.payload(packet(other.row));
    vi.advanceTimersByTime(1000);
    expect(other.deliver).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
  it('does not pair on name, display prefix, text, distance or ID fragments',()=>{
    for(const overrides of [{displayName:'测试'}, {body:'看这边'}, {radius:8}]) {
      const {join,row,relay,deliver}=fixture();
      join.payload(packet(row));
      join.caption(row.messageId,{...relay,...overrides},deliver);
      expect(deliver.mock.calls).toEqual([[null]]);
    }
    const {join,row,relay,deliver}=fixture();
    join.caption(row.messageId.replace(row.requestId,randomUUID()),relay,deliver);
    join.payload(packet(row));
    vi.advanceTimersByTime(1000);
    expect(deliver.mock.calls).toEqual([[null]]);
  });
  it('rejects wrong protocol, recipient, native level, timestamps and forged identity without promoting the caption',()=>{
    const {join,row,caption,deliver}=fixture();
    caption();
    for(const partial of [
      { schemaVersion:2 },{ type:'nearby_voice' },{ channel:'public' },{ trusted:true },{ trusted:undefined },
      { speakerKind:'player' },{ speakerUuid:'bad' },{ speakerUuid:row.recipientUuid,
        messageId:row.messageId.replace(row.speakerUuid,row.recipientUuid) },{ origin:'chat' },{ requestId:randomUUID() },
      { recipientUuid:randomUUID() },{ worldUuid:randomUUID() },{ worldUuid:undefined },{ worldKey:'minecraft:world_new' },
      { messageId:row.messageId.toUpperCase() },{ speechRequestId:'bad' },{ speakerName:'test\nx' },{ text:' ' },
      { position:{x:1,y:null,z:2} },{ occurredAt:clock-15001 },{ occurredAt:clock+1 },
      { occurredAt:clock-16000, observedAt:clock-15001 },{ observedAt:clock+5000 },{ observedAt:'now' },
    ]) expect(join.payload(packet({...row,...partial}))).toBe(false);
    for(const p of [
      {...packet(row),channel:'other'}, {channel:'mcagent:voice',data:'string'},
      {channel:'mcagent:voice',data:Buffer.from([1,0xc0,0xaf])}, {channel:'mcagent:voice',data:Buffer.alloc(16002,1)},
      {channel:'mcagent:voice',data:Buffer.concat([Buffer.from([0]),Buffer.from(JSON.stringify(row))])},
    ]) expect(join.payload(p)).toBe(false);
    vi.advanceTimersByTime(1000);
    expect(deliver.mock.calls).toEqual([[null]]);
  });
  it.each(['revision','generation','recipientUuid','worldKey','worldUuid','reset'] as const)(
    'does not replay a caption after %s changes',field=>{
      for(const captionFirst of [true,false]) {
        const {join,row,scope,caption,deliver}=fixture();
        if(captionFirst)caption();else join.payload(packet(row));
        if(field==='reset')join.reset();
        else if(field==='revision')scope.revision++;
        else if(field==='generation')scope.generation='next';
        else scope[field]=randomUUID();
        if(captionFirst)join.payload(packet(row));else caption();
        vi.advanceTimersByTime(1000);
        expect(deliver).not.toHaveBeenCalled();
        expect(vi.getTimerCount()).toBe(0);
      }
    });
  it('delivers a fresh request with the same words, but never merges the old half across a respawn',()=>{
    const {join,row,relay,caption,deliver}=fixture();
    caption();join.reset();join.payload(packet(row));caption();
    const requestId=randomUUID(),messageId=row.messageId.replace(row.requestId,requestId);
    join.payload(packet({...row,requestId,messageId}));
    join.caption(messageId,relay,deliver);
    expect(deliver).toHaveBeenCalledOnce();
    expect(deliver).toHaveBeenCalledWith(expect.objectContaining({messageId,requestId}));
    expect(vi.getTimerCount()).toBe(0);
  });
});
