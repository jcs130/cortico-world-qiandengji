import type { MinecraftBot as Bot } from 'agent-mc-world/extension';
import type { MaidReply } from './maid-port.mjs';

const CHANNEL = 'mcagent:voice';
const MAX_CHANNELS = 64;
const MAX_VALID_MS = 35_000;
const CAPTION_MS = 2500;
// Only these intents represent actual conversation in the server protocol.
// Ambient and combat audio may play, but must never trigger a voice reply.
const DIALOGUE_INTENTS = new Set(['reply', 'social_reply', 'owner_reply']);
const uuid = (value: unknown): string | undefined => typeof value === 'string' &&
  /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(value) &&
  value !== '00000000-0000-0000-0000-000000000000' ? value.toLowerCase() : undefined;
const decoder = new TextDecoder('utf-8', {fatal:true});
const validName = (v:unknown):string|undefined => typeof v==='string' && /^[^\u0000-\u001f\u007f§]{1,64}$/u.test(v)
  && v.trim() && !uuid(v.trim()) ? v.trim() : undefined;
type Scope = {key:string|null; revision:number};
type Binding = {
  speaker: string; recipient: string; request: string; projection: string; entityId: number;
  speakerName?: string;
  world: string; revision: number; expires: number; captioned: boolean; timer: NodeJS.Timeout;
};

type NpcReceipt = {scope:Scope;channel:string;sender:string;actor:string;worldUuid:string;
  line:string;start:number;end:number;closed?:number};
type NativeCaption = {scope:Scope;line:string;at:number};
const sameScope=(a:Scope,b:Scope)=>a.key===b.key&&a.revision===b.revision;
const captionLine=(line:string)=>line.replace(/§[0-9a-fk-orx]/giu,'').trim();

/** Match an already rendered, trusted server subtitle to a specific entity
 * stream. This never creates a player identity or consumes the actual audio. */
class NpcCaptions {
  private readonly captions=new Map<string,NativeCaption>();
  private readonly streams=new Map<string,NpcReceipt>();
  clear(){this.captions.clear();this.streams.clear();}
  private put<T>(table:Map<string,T>,key:string,value:T) {
    if(!table.has(key)&&table.size>=MAX_CHANNELS)table.delete(table.keys().next().value!);
    table.set(key,value);
  }
  observe(scope:Scope,line:string,marker:string|undefined) {
    if(!scope.key||!marker?.startsWith('qdv:')||!uuid(marker.slice(4))||line.length>1200)return;
    this.put(this.captions,marker,{scope,line:captionLine(line),at:Date.now()});
  }
  bind(scope:Scope,row:Record<string,unknown>,self:string) {
    const speech=uuid(row.speechId),channel=uuid(row.channelId),actor=uuid(row.actorUuid);
    const sender=uuid(row.senderUuid),worldUuid=uuid(row.worldUuid);
    if(!scope.key||row.worldKey!==scope.key||!worldUuid||!speech||!channel||!actor||!sender||
        row.transport!=='simple_voice_chat_entity'||row.scope!=='nearby'||row.speakerKind!=='villager'||
        row.messageId!=='qdv:'+speech||uuid(row.recipientUuid)!==self||
        sender===self||actor===self||channel===sender||channel===actor)return;
    const now=Date.now(),id=String(row.messageId),old=this.streams.get(id);
    if(row.state==='revoked'){
      // A late ASR result still belongs to the original capture interval.
      // Never silence audio that starts after revocation.
      if(old&&sameScope(scope,old.scope)&&old.sender===sender&&old.actor===actor&&old.channel===channel&&old.worldUuid===worldUuid)
        old.closed??=now;
      return;
    }
    if(old&&sameScope(scope,old.scope))return;
    const {occurredAt,issuedAt,expiresAt,text,range}=row;
    const name=validName(row.speakerName);
    if(row.state!=='active'||!name||typeof text!=='string'||!text.trim()||text.length>1024||
        typeof range!=='number'||!Number.isFinite(range)||range<=0||range>256||
        typeof issuedAt!=='number'||typeof expiresAt!=='number'||typeof occurredAt!=='number'||
        ![issuedAt,expiresAt,occurredAt].every(Number.isSafeInteger)||
        issuedAt>now+2000||occurredAt>issuedAt||issuedAt-occurredAt>MAX_VALID_MS||
        expiresAt<=now||expiresAt<=issuedAt||expiresAt-issuedAt>MAX_VALID_MS)return;
    this.put(this.streams,id,{scope,sender,actor,channel,worldUuid,line:captionLine('['+name+'] '+text),
      start:issuedAt-1000,end:expiresAt});
  }
  covers(scope:Scope,speaker:string,channel:string,at:number):boolean {
    const now=Date.now();
    if(!scope.key||!Number.isFinite(at)||at>now||now-at>60_000)return false;
    for(const [id,stream] of this.streams){
      if(stream.sender!==speaker||stream.channel!==channel||!sameScope(stream.scope,scope)
          ||at<stream.start||at>=stream.end||stream.closed!==undefined&&at>=stream.closed)continue;
      const caption=this.captions.get(id);
      if(caption&&sameScope(caption.scope,scope)&&caption.line===stream.line&&
          caption.at>=stream.start-MAX_VALID_MS&&caption.at<stream.end)return true;
    }
    return false;
  }
}

/**
 * Position audio carries a channel ID, not an entity UUID. Only the server can
 * attest its speaker. No name, proximity or channel-as-player fallback.
 * This table gates transcription only; it never alters positional playback.
 */
export class PositionVoiceBindings {
  private readonly channels = new Map<string, Binding>();
  private readonly npc=new NpcCaptions();

  noteNpcCaption(line:string,marker:string|undefined) {
    if(!marker||this.closed||!this.registered)return;
    const scope=this.current();
    if(scope)this.npc.observe(scope,line,marker);
  }
  hasCaption(bot:Bot,speaker:string,channel:string,capturedAt:number):boolean {
    if(this.closed||bot!==this.bot||!this.registered||bot._client.state!=='play')return false;
    const scope=this.current();
    return !!scope&&this.npc.covers(scope,speaker.toLowerCase(),channel.toLowerCase(),capturedAt);
  }
  private readonly projections = new Map<string, Scope>();
  private readonly names = new Map<string,{scope:Scope; name:string; projection:string; entityId:number; sampledAt:number}>();
  private readonly captions = new Map<string, {at:number; scope:Scope}>();
  private closed = false;
  private registered = false;

  constructor(private readonly bot: Bot, private readonly current: () => Scope | undefined,
    private readonly now = () => performance.now()) {
    const client = bot._client;
    client.on('custom_payload',this.packet);
    client.on('respawn',this.reset);
    client.once('end',this.close);
    bot.on('entityGone',this.gone);
    bot.on('spawn',this.register);
    bot.once('end',this.close);
    this.register();
  }

  private readonly register = () => {
    const client = this.bot._client;
    if (this.closed || client.state !== 'play') return;
    try {
      // Shared channel with the optional native voice transport. Do not
      // subscribe to captions or unregister another consumer on close.
      client.write('custom_payload',{channel:'minecraft:register',data:Buffer.from(CHANNEL)});
      this.registered = true;
    } catch { this.registered = false; }
  };

  private readonly packet = (packet:{channel?:unknown;data?:unknown}) => {
    if (!this.registered || this.closed || this.bot._client.state !== 'play' ||
      packet?.channel !== CHANNEL || !Buffer.isBuffer(packet.data) || packet.data[0] !== 1 || packet.data.length > 4096) return;
    let row: Record<string,unknown>;
    try { row = JSON.parse(decoder.decode(packet.data.subarray(1))); } catch { return; }
    if(row?.schemaVersion!==1)return;
    if(row.type==='npc_spoken_text'){
      const self=uuid(this.bot.player?.uuid??this.bot._client.uuid),scope=this.current();
      if(self&&scope)this.npc.bind(scope,row,self);
      return;
    }
    if (row.type !== 'speaker_binding' || row.transport !== 'simple_voice_chat_position') return;
    const channel = uuid(row.channelId), recipient = uuid(row.recipientUuid);
    const scope = this.current();
    if (!channel || !recipient || recipient !== uuid(this.bot.player?.uuid ?? this.bot._client.uuid) ||
        !scope?.key || scope.key !== row.world) return;
    // A newer binding supersedes the previous projection even when tracking
    // ended (both fields null), the new pair is incomplete or speech is ambient.
    const old = this.channels.get(channel);
    this.forget(channel);
    const speaker = uuid(row.speakerUuid), projection = uuid(row.projectedEntityUuid);
    const {projectedEntityId:entityId, validForMs:ttl, speechRequestId:request, intent} = row;
    if ((row.speakerKind !== 'companion' && row.speakerKind !== 'maid') || !speaker || speaker === recipient || !projection || projection === recipient ||
        channel === projection || speaker === uuid(this.bot.entity?.uuid) || projection === uuid(this.bot.entity?.uuid) ||
        typeof entityId !== 'number' || !Number.isSafeInteger(entityId) || entityId < 0 ||
        entityId === this.bot.entity?.id ||
        typeof request !== 'string' || !/^[\w.:-]{1,128}$/.test(request) ||
        typeof ttl !== 'number' || !Number.isSafeInteger(ttl) || ttl < 1 || ttl > MAX_VALID_MS) return;
    this.rememberProjection(projection, scope);
    if (typeof intent !== 'string' || !DIALOGUE_INTENTS.has(intent) || this.channels.size >= MAX_CHANNELS) return;
    const now = this.now();
    const repeated = old?.speaker === speaker && old.request === request && old.revision === scope.revision && old.world === scope.key;
    const expires = Math.min(now + ttl, repeated ? old.expires : Infinity);
    if (expires <= now) return;
    // A native operationId and an SVC speechRequestId are different namespaces.
    const captioned = (repeated && old.captioned) || [speaker, projection].some(id => {
      const recent = this.captions.get(id);
      return recent && recent.scope.key === scope.key && recent.scope.revision === scope.revision &&
        now - recent.at < CAPTION_MS;
    });
    const timer = setTimeout(()=>this.channels.delete(channel), Math.ceil(expires-now));
    timer.unref();
    const speakerName = row.projectionKind === 'player' ? validName(row.speakerName) : undefined;
    this.channels.set(channel,{speaker,recipient,request,projection,entityId,speakerName,world:scope.key,revision:scope.revision,
      expires,captioned,timer});
  };

  private rememberProjection(id: string, scope: Scope) {
    this.projections.delete(id);
    if (this.projections.size >= MAX_CHANNELS) this.projections.delete(this.projections.keys().next().value!);
    this.projections.set(id,scope);
  }

  /** A public nearby observation is distinct from the authenticated owner's roster.
   * Keep only the exact projected body, never grant ownership or mint player identities. */
  observeNearby(reply: MaidReply): void {
    const scope = this.current();
    const recipient = uuid(reply.recipientUuid);
    const sampledAt = Date.parse(reply.sampledAt);
    if (this.closed || !scope?.key || !reply.ok || reply.action !== 'nearby' || !Number.isFinite(sampledAt)
        || reply.protocol !== 'qiandengji-maids/v1' || reply.schema !== 1 || !recipient ||
        recipient !== uuid(this.bot.player?.uuid ?? this.bot._client.uuid) || !Array.isArray(reply.data?.maids)) return;
    for (const row of reply.data.maids.slice(0,12)) {
      const speaker = uuid(row?.maidId);
      if (!speaker || speaker === recipient || sampledAt < (this.names.get(speaker)?.sampledAt ?? 0)) continue;
      this.names.delete(speaker);
      const projection = uuid(row.projectedEntityUuid);
      const entityId = row.projectedEntityId;
      if (!projection || projection === recipient || !Number.isSafeInteger(entityId) || entityId < 0 ||
          row.projectionKind !== 'player' || row.lifeState === 'dead') continue;
      this.rememberProjection(projection,scope);
      const name = validName(row.name);
      if (!name) continue;
      if (this.names.size >= MAX_CHANNELS) this.names.delete(this.names.keys().next().value!);
      this.names.set(speaker,{scope,projection,entityId,name,sampledAt});
    }
  }

  /** A known projection must never fall through to the player / tab list path,
   * including after its binding expires, is revoked or was already captioned. */
  identity(bot: Bot, entityUuid: string, ownerName: (speaker: string) => string | undefined):
    {name:string} | null | undefined {
    const projection = uuid(entityUuid);
    if (!projection || bot !== this.bot) return;
    const observed = this.projections.get(projection);
    if (!observed) return;
    const scope = this.current();
    if (!scope?.key || observed.key !== scope.key || observed.revision !== scope.revision) return null;
    const speaker = this.speakerForProjection(projection);
    if (!speaker) return null;
    const row = this.names.get(speaker);
    for (const binding of this.channels.values()) {
      if (binding.projection !== projection || binding.speaker !== speaker ||
          binding.captioned || !this.currentActor(binding)) continue;
      const name = binding.speakerName ?? (row && row.scope.key === scope.key && row.scope.revision === scope.revision &&
        row.entityId === binding.entityId && row.projection === projection
        ? row.name : validName(ownerName(speaker)));
      if (name && name.toLowerCase() !== bot.username?.toLowerCase()) return {name};
    }
    return null;
  }

  /** Native speech can precede the binding or arrive while ASR runs. */
  captionSpeakers(): Set<string> {
    const speakers = new Set<string>();
    const scope = this.current();
    if (!scope?.key || this.closed || this.bot._client.state !== 'play') return speakers;
    for (const [speaker, row] of this.names) {
      const actor = this.bot.entities?.[row.entityId];
      if (row.scope.key !== scope.key || row.scope.revision !== scope.revision || !actor ||
          actor === this.bot.entity || actor.isValid === false || actor.id !== row.entityId ||
          uuid(actor.uuid) !== row.projection) continue;
      speakers.add(speaker);
    }
    for (const binding of this.channels.values()) {
      if (this.currentActor(binding) && this.speakerForProjection(binding.projection) === binding.speaker) {
        speakers.add(binding.speaker);
      }
    }
    return speakers;
  }

  noteCaption(senderUuid: unknown): void {
    const speaker = uuid(senderUuid), scope = this.current();
    if (!speaker || this.closed || !scope?.key) return;
    if (this.captions.size >= MAX_CHANNELS) this.captions.delete(this.captions.keys().next().value!);
    this.captions.set(speaker,{at:this.now(),scope});
    for (const binding of this.channels.values()) {
      if (scope.key === binding.world && scope.revision === binding.revision &&
          (binding.speaker === speaker || binding.projection === speaker)) binding.captioned = true;
    }
  }

  resolve(bot: Bot, channelId: string): string | undefined {
    if (bot !== this.bot) return;
    const channel = uuid(channelId), binding = channel ? this.channels.get(channel) : undefined;
    if (!binding || binding.captioned || this.speakerForProjection(binding.projection) !== binding.speaker ||
      !this.currentActor(binding)) return;
    return binding.projection;
  }

  /** Only a fresh, unambiguous server binding can link an ASR utterance
   * to a companion. Keep senderKey/senderUuid as transport evidence. */
  conversationIdentity(bot: Bot, senderKey: unknown, meta: Record<string,unknown>) {
    const projection = uuid(meta.senderUuid);
    if (bot !== this.bot || !projection || senderKey !== 'voice:companion:' + projection
      || meta.senderKind !== 'companion' || meta.channel !== 'nearby-voice'
      || meta.source !== 'simple-voice-chat/asr' || meta.transcript !== true || meta.outgoing
      || meta.speakerId !== senderKey || meta.replyEligibility !== 'eligible') return;
    const speaker = this.speakerForProjection(projection);
    if (!speaker || !this.identity(bot,projection,() => typeof meta.speaker === 'string' ? meta.speaker : undefined)) return;
    return {speakerId: 'companion:' + speaker, identityEvidence:'server-companion'};
  }

  /** Only a unique, live, server-attested pair can join a projection to its native roster row. */
  speakerForProjection(entityUuid: unknown): string | undefined {
    const projection = uuid(entityUuid);
    if (!projection) return;
    let found: string | undefined;
    for (const binding of this.channels.values()) {
      if (binding.projection !== projection || !this.currentActor(binding)) continue;
      if (found && found !== binding.speaker) return;
      found = binding.speaker;
    }
    return found;
  }

  private currentActor(binding: Binding): boolean {
    const bot = this.bot;
    if (this.closed || bot._client.state !== 'play' || this.now() >= binding.expires) return false;
    const scope = this.current();
    if (scope?.key !== binding.world || scope.revision !== binding.revision ||
        uuid(bot.player?.uuid ?? bot._client.uuid) !== binding.recipient) return false;
    const actor = bot.entities?.[binding.entityId];
    return !!actor && actor !== bot.entity && actor.id !== bot.entity?.id && actor.isValid !== false &&
      actor.id === binding.entityId && uuid(actor.uuid) === binding.projection;
  }

  private readonly gone = (entity: Bot['entity']) => {
    for (const [speaker,row] of this.names) {
      if (entity.id === row.entityId && (!entity.uuid || uuid(entity.uuid) === row.projection)) this.names.delete(speaker);
    }
    for (const [channel,binding] of this.channels) {
      if (entity.id === binding.entityId && (!entity.uuid || uuid(entity.uuid) === binding.projection)) this.forget(channel);
    }
  };

  private forget(channel: string): void {
    const binding = this.channels.get(channel);
    if (binding) clearTimeout(binding.timer);
    this.channels.delete(channel);
  }

  private readonly reset = () => {
    for (const key of this.channels.keys()) this.forget(key);
    this.captions.clear();
    this.npc.clear();
    this.projections.clear();
    this.names.clear();
  };

  readonly close = () => {
    if (this.closed) return;
    this.closed = true;
    this.reset();
    this.bot._client.off('custom_payload',this.packet);
    this.bot._client.off('respawn',this.reset);
    this.bot._client.off('end',this.close);
    this.bot.off('entityGone',this.gone);
    this.bot.off('spawn',this.register);
    this.bot.off('end',this.close);
  };
}
