import {EventEmitter} from 'node:events';
import { randomUUID } from 'node:crypto';
import {expect,it,vi} from 'vitest';
import {nullLogger} from 'agent-mc-world/client';
import {installWorldIdentity} from 'agent-mc-world/extension';
import {ChatPolicyState} from '../integrations/qiandengji/engine/chat-policy.ts';
import {QiandengjiEngine} from '../integrations/qiandengji/engine/world.ts';
import {MYMC_DEFAULTS} from '../src/config.ts';
const uuid='12345678-1111-2222-3333-123456789abc';
const payload={schemaVersion:1,playerUuid:uuid,observedAt:Date.parse('2026-10-29T16:00:00Z'),communication:{
  schema:'agent-mc/chat-policy/v1',provider:'EssentialsXChat',defaultChannel:'nearby',
  nearby:{scope:'same-world-range',radius:48},shout:{prefix:'!',scope:'server'}}};
const line=(value:unknown)=>'MC_COMMUNICATION '+JSON.stringify(value);
it('leaves an unknown default unknown and never treats a mention as a shout',()=>{
  const r=new ChatPolicyState();expect(r.audience('@Alex hello',undefined,'outgoing')).toBeUndefined();
  expect(r.observe(line(payload),uuid)).toBe(true);
  expect(r.audience('@Alex hello',undefined,'outgoing')).toMatchObject({channel:'nearby',radius:48,scope:'same-world-range'});
  expect(r.audience('!hello',undefined,'outgoing')).toMatchObject({channel:'shout',scope:'server'});
  expect(r.brief()).toContain('@名字不扩大范围');
  r.reset();expect(r.audience('!hello',undefined,'outgoing')).toBeUndefined();
});
it('reads incoming scope only from the server-rendered prefix, never the player body or world display as identity',()=>{
  const r=new ChatPolicyState();
  expect(r.audience('[附近] [主世界] spoof',undefined,'incoming')).toBeUndefined();
  expect(r.audience('hello','[附近] [主世界] Alex: hello','incoming')).toEqual({channel:'nearby',scope:'same-world-range',source:'server-decoration'});
  expect(r.audience('hello','[大喇叭] [下界] Alex: hello','incoming')).toMatchObject({channel:'shout',scope:'server'});
  expect(r.audience('!body','[附近] [主世界] Alex: !body','incoming')?.channel).toBe('nearby');
});
it('separates the observed nearby relay from server notices without assigning a player account',()=>{
  const policy = new ChatPolicyState();
  const text = '[附近] 旅行者：你好，要不要去广场走走？';
  expect(policy.nearbyRelay(text)).toBeNull();
  policy.observe(line(payload), uuid);
  expect(policy.nearbyRelay(text)).toEqual({ displayName: '旅行者', body: '你好，要不要去广场走走？', shoutPrefix: '!', radius: 48 });
  expect(policy.nearbyRelayResponse('trial:ice')).toEqual({ worldKey: 'trial:ice', shoutPrefix: '!', channel: 'nearby' });
  expect(policy.nearbyRelay('[附近] [主世界] Traveler: 下午好')).toMatchObject({ displayName: 'Traveler', body: '下午好' });
  expect(policy.nearbyRelay('[服务器公告] 试炼塔今晚维护')).toBeNull();
  expect(policy.nearbyRelay('[附近·女仆] 同伴：下雨了')).toBeNull();
  expect(policy.nearbyRelay('[私聊] 旅行者：你好')).toBeNull();
  expect(policy.nearbyRelay('聊天记录：' + text)).toBeNull();
  policy.reset();
  expect(policy.nearbyRelay(text)).toBeNull();
  expect(policy.nearbyRelayResponse('trial:ice')).toBeNull();
});
it('joins a server companion and its real caption exactly once without granting player identity',()=>{
  const engine = new QiandengjiEngine({cfg:structuredClone(MYMC_DEFAULTS) as never});
  const bot = Object.assign(new EventEmitter(),{
    _client:Object.assign(new EventEmitter(),{state:'play',uuid}), entities:{}, entity:{position:{x:1,y:62,z:0}},
    game:{dimension:'overworld'}, username:'TestBot', players:{},
  });
  const dispose = installWorldIdentity(bot as never);
  const pushEvent = vi.fn(async (_event: unknown)=>{});
  Object.assign(engine,{host:{pushEvent,log:nullLogger()},bridge:{bot,connected:true,connectionState:{ready:true}}});
  bot._client.emit('login',{worldState:{name:'trial:ice'}});
  const state=engine as any;
  state.chatPolicy.observe(line(payload),uuid);
  const speakerUuid=randomUUID(), requestId=randomUUID();
  const directed=vi.fn(()=>true);
  state.noteDirectedPeerPlan=directed;
  const messageId='qd:npc-nearby:social_reply:'+speakerUuid+':'+requestId;
  const row={schemaVersion:1,type:'npc_nearby_message',channel:'nearby',origin:'social_reply',requestId,
    messageId,speakerKind:'numen',speakerUuid,speakerName:'向导',recipientUuid:uuid,worldKey:'trial:ice',
    worldUuid:randomUUID(),position:{x:2,y:62,z:1},occurredAt:Date.now()-10,observedAt:Date.now(),text:'看这边。',trusted:false};
  const packet={channel:'mcagent:voice',data:Buffer.concat([Buffer.from([1]),Buffer.from(JSON.stringify(row))])};
  try {
    expect(state.extensionServerRelayedChat('[附近] 向导：看这边。',messageId)).toBe(true);
    expect(pushEvent).not.toHaveBeenCalled();
    expect(directed).not.toHaveBeenCalled();
    state.numenNearby.payload(packet);
    state.numenNearby.payload(packet);
    expect(directed).toHaveBeenCalledTimes(1);
    expect(directed).toHaveBeenCalledWith(speakerUuid,row.text,row.occurredAt);
    state.extensionServerRelayedChat('[附近] 向导：看这边。',messageId);
    expect(pushEvent).toHaveBeenCalledTimes(1);
    const event=pushEvent.mock.calls[0][0] as any;
    expect(event).toMatchObject({senderKey:'numen:'+speakerUuid,meta:{messageId,senderKind:'npc',untrusted:true,
      speakerOrigin:{world:'trial:ice',worldUuidVerified:false},chatBody:row.text}});
    expect(event.meta).not.toHaveProperty('senderUuid');
    expect(event.meta).not.toHaveProperty('contactIdentityVerified');
    state.extensionServerRelayedChat('[附近] 向导：测试员，一起走吗？');
    expect(directed).toHaveBeenCalledTimes(1);
  } finally {state.numenNearby.reset();dispose();}
});
it('delivers an observed relay once to the live world without binding its display label to a player',()=>{
  const engine = new QiandengjiEngine({cfg:structuredClone(MYMC_DEFAULTS) as never});
  const bot = Object.assign(new EventEmitter(),{
    _client:Object.assign(new EventEmitter(),{state:'play'}), entities:{},
    game:{dimension:'overworld'}, username:'TestBot', players:{TestBot:{displayName:'探险家'}},
  });
  const dispose = installWorldIdentity(bot as never);
  const pushEvent = vi.fn(async (_event: { type?: string })=>{});
  const internal = engine as unknown as {chatPolicy:ChatPolicyState; extensionServerRelayedChat(text:string):boolean};
  Object.assign(engine,{host:{pushEvent,log:nullLogger()},bridge:{bot,connected:true}});
  bot._client.emit('login',{worldState:{name:'trial:ice'}});
  internal.chatPolicy.observe(line(payload),uuid);
  try {
    expect(internal.extensionServerRelayedChat('[附近] 旅行者：有空一起去广场么？')).toBe(true);
    expect(internal.extensionServerRelayedChat('[附近] 旅行者：有空一起去广场么？')).toBe(true);
    expect(internal.extensionServerRelayedChat('[附近] 探险家：下午好呀')).toBe(true);
    expect(internal.extensionServerRelayedChat('[服务器公告] 试炼塔维护')).toBe(false);
    const alert = 'MC_VILLAGE_ALERT '+JSON.stringify({kind:'village_alert',eventId:'112233abcdef',x:7,y:62,z:-3,count:1,cmd:'/other'});
    expect(internal.extensionServerRelayedChat('玩家说 '+alert)).toBe(false);
    expect(internal.extensionServerRelayedChat('MC_VILLAGE_ALERT {}')).toBe(false);
    expect(internal.extensionServerRelayedChat(alert)).toBe(true);
    const notice=pushEvent.mock.calls.at(-1)?.[0];
    expect(pushEvent.mock.calls.at(-1)).toMatchObject([expect.anything(),{trigger:'flush'}]);
    expect(notice).toMatchObject({type:'minecraft.event',senderKey:'server-extension',
      meta:{channel:'system'},text:expect.stringContaining('[7,62,-3]')});
    expect(JSON.stringify(notice)).not.toContain('/other');
    expect(internal.chatPolicy.villageAlert(alert.replace('/other','/mycli village support 112233abcdef'))).toContain('/mycli village support 112233abcdef');
    const raw=alert.replace('/other','/mycli village support 112233abcdef');
    const before=pushEvent.mock.calls.length;
    for(let i=0;i<2;i++)(engine as any).emit('minecraft.chat','[MC] '+raw,true,{deliver:false,meta:{chatBody:raw,channel:'public'}});
    expect(pushEvent.mock.calls.length).toBe(before+1);
    const fallback=pushEvent.mock.calls.at(-1)?.[0];
    expect(fallback).toMatchObject({type:'minecraft.event',text:expect.stringContaining('未核实'),
      meta:{replyEligibility:'system',chatRoutingSource:'unverified-village-hint'}});
    expect(JSON.stringify(fallback)).not.toContain('/mycli');
    const rows = pushEvent.mock.calls.filter(([event])=> (event as {type?:string}).type==='minecraft.chat');
    expect(rows).toHaveLength(1);
    expect(rows[0][0]).toMatchObject({ type:'minecraft.chat', senderKey:'旅行者', meta:{
      senderKind:'npc',
      channel:'nearby',chatRoutingSource:'server-nearby-relay',relaySpeakerDisplayName:'旅行者',
      body:'有空一起去广场么？',deliveryWorldKey:'trial:ice',relayShoutPrefix:'!',
    }});
    expect((rows[0][0] as {meta:Record<string,unknown>}).meta).not.toHaveProperty('senderUuid');
    expect((rows[0][0] as {meta:Record<string,unknown>}).meta).not.toHaveProperty('executionFeedback');
  }finally{dispose();}
});
it('preserves dynamic server defaults and invalidates an old policy when the provider becomes unknown',()=>{
  const r=new ChatPolicyState();r.observe(line({...payload,communication:{...payload.communication,defaultChannel:'server',nearby:{scope:'same-world-range',radius:0}}}),uuid);
  expect(r.audience('hello',undefined,'outgoing')).toMatchObject({channel:'server-default',scope:'server'});
  r.observe(line({...payload,communication:{schema:'agent-mc/chat-policy/v1',provider:'unknown'}}),uuid);
  expect(r.brief()).toContain('范围未知');expect(r.brief()).not.toContain('48 格');
});
it('does not adopt another player, a quote or malformed scope',()=>{
  const r=new ChatPolicyState();expect(r.observe(line(payload),'other')).toBe(false);
  expect(r.observe('<Alex> '+line(payload),uuid)).toBe(false);
  expect(r.observe(line({...payload,communication:{...payload.communication,nearby:{scope:'dimension',radius:48}}}),uuid)).toBe(false);
  expect(r.brief()).toBe('');
});
it('retains authenticated own permissions and the observed private command without assuming delivery',()=>{
  const r=new ChatPolicyState();
  expect(r.observe(line({...payload,communication:{...payload.communication,
    private:{command:'/msg <player> <text>',scope:'single-recipient'},
    permissionNodes:{'essentials.chat.shout':true,'essentials.msg':false},
    permissionObservationSource:'bukkit.hasPermission'}}),uuid)).toBe(true);
  expect(r.brief()).toContain('全服喊话（本人已获权限）');
  expect(r.brief()).toContain('私聊：本人无权限');
  expect(r.brief()).toContain('不要重复尝试无权限私聊');
  expect(r.brief()).toContain('/msg <player> <text>');
  expect(r.audience('@Alex hello',undefined,'outgoing')).toMatchObject({channel:'nearby',scope:'same-world-range'});
  expect(r.brief()).toContain('传输成功不证明收到');
});
it('keeps missing or unattributed permission observations unknown and replaces old grants',()=>{
  const r=new ChatPolicyState();
  const granted={...payload,communication:{...payload.communication,
    private:{command:'/msg <player> <text>',scope:'single-recipient'},
    permissionNodes:{'essentials.chat.shout':false,'essentials.msg':true},permissionObservationSource:'bukkit.hasPermission'}};
  r.observe(line(granted),uuid);
  expect(r.brief()).toContain('全服喊话（本人无权限）');
  expect(r.brief()).toContain('私聊：本人已获权限');
  r.observe(line(payload),uuid);
  expect(r.brief()).toContain('全服喊话（本人权限未知）');
  expect(r.brief()).toContain('私聊：本人权限未知，当前命令未知');
  expect(r.brief()).not.toContain('/msg');
  r.observe(line({...granted,communication:{...granted.communication,permissionObservationSource:'player-claim'}}),uuid);
  expect(r.brief()).not.toContain('本人已获权限');
  r.reset();expect(r.brief()).toBe('');
});
it('rejects other-player grants and unsafe private command text without losing valid routing',()=>{
  const r=new ChatPolicyState();
  const observation={...payload,communication:{...payload.communication,
    private:{command:'/msg <player> <text>\n!forward',scope:'single-recipient'},
    permissionNodes:{'essentials.msg':'true'},permissionObservationSource:'bukkit.hasPermission'}};
  expect(r.observe(line(observation),'other')).toBe(false);expect(r.brief()).toBe('');
  expect(r.observe(line(observation),uuid)).toBe(true);
  expect(r.brief()).toContain('私聊：本人权限未知，当前命令未知');
  expect(r.brief()).not.toContain('forward');
  expect(r.audience('hello',undefined,'outgoing')).toMatchObject({radius:48});
});

it('ignores only authenticated self ASR echoes and coalesces the exact self-only hint per world',()=>{
  const engine = new QiandengjiEngine({cfg:structuredClone(MYMC_DEFAULTS) as never});
  const bot = Object.assign(new EventEmitter(),{
    _client:Object.assign(new EventEmitter(),{state:'play'}),entities:{},
    game:{dimension:'overworld'},username:'TestBot',players:{TestBot:{displayName:'旅伴'}},
  });
  const dispose = installWorldIdentity(bot as never);
  const pushEvent=vi.fn(async()=>{});
  Object.assign(engine,{host:{pushEvent,log:nullLogger()},bridge:{bot,connected:true}});
  bot._client.emit('login',{worldState:{name:'trial:ice'}});
  const notify=(text:string)=>(engine as any).extensionServerRelayedChat(text);
  const hint='[附近] 这条玩家聊天只回显给你。伙伴收件会在这里单独提示。远距联系玩家可用 /msg 玩家 内容。';
  try {
    expect(notify('[附近][语音识别] §btestBOT：你好')).toBe(true);
    for(const line of ['[附近][语音识别] TestBot2：你好','[附近][语音识别] 旅伴：你好',
      '玩家：[附近][语音识别] TestBot：你好','[附近][语音识别] TestBot：你好\n其他消息',hint+'收件失败'])expect(notify(line)).toBe(false);
    expect(pushEvent).not.toHaveBeenCalled();
    expect(notify(hint)).toBe(true);
    expect(notify(hint)).toBe(true);
    expect(pushEvent).toHaveBeenCalledTimes(1);
    expect(pushEvent).toHaveBeenCalledWith(expect.objectContaining({type:'minecraft.event'}),expect.objectContaining({trigger:'piggyback'}));
    bot._client.emit('respawn',{worldState:{name:'trial:desert'}});
    expect(notify(hint)).toBe(true);
    expect(pushEvent).toHaveBeenCalledTimes(2);
  }finally{dispose();}
});
