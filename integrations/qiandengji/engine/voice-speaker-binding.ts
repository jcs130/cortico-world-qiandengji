import type { MinecraftBot as Bot } from 'agent-mc-world/extension';

const CHANNEL = 'mcagent:voice';
const MAX_CHANNELS = 64;
const MAX_VALID_MS = 35_000;
const CAPTION_MS = 2500;
const uuid = (value: unknown): string | undefined => typeof value === 'string' &&
  /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(value) &&
  value !== '00000000-0000-0000-0000-000000000000' ? value.toLowerCase() : undefined;
const decoder = new TextDecoder('utf-8', {fatal:true});
type Scope = {key:string|null; revision:number};
type Binding = {
  speaker: string; recipient: string; request: string; projection: string; entityId: number;
  world: string; revision: number; expires: number; captioned: boolean; timer: NodeJS.Timeout;
};

/**
 * Position audio carries a channel ID, not an entity UUID. Only the server can
 * attest its speaker. No name, proximity or channel-as-player fallback.
 * This table gates transcription only; it never alters positional playback.
 */
export class PositionVoiceBindings {
  private readonly channels = new Map<string, Binding>();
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
    if (row?.schemaVersion !== 1 || row.type !== 'speaker_binding' || row.transport !== 'simple_voice_chat_position') return;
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
    if (row.speakerKind !== 'maid' || !speaker || speaker === recipient || !projection || projection === recipient ||
        typeof entityId !== 'number' || !Number.isSafeInteger(entityId) || entityId < 0 ||
        typeof request !== 'string' || !/^[\w.:-]{1,128}$/.test(request) ||
        typeof intent !== 'string' || !/^[a-z_]{1,48}$/.test(intent) || intent === 'combat' ||
        typeof ttl !== 'number' || !Number.isSafeInteger(ttl) || ttl < 1 || ttl > MAX_VALID_MS ||
        this.channels.size >= MAX_CHANNELS) return;
    const now = this.now();
    const repeated = old?.speaker === speaker && old.request === request && old.revision === scope.revision && old.world === scope.key;
    const expires = Math.min(now + ttl, repeated ? old.expires : Infinity);
    if (expires <= now) return;
    const recent = this.captions.get(speaker);
    const captioned = (repeated && old.captioned) || Boolean(recent && recent.scope.key === scope.key &&
      recent.scope.revision === scope.revision && now - recent.at < CAPTION_MS);
    const timer = setTimeout(()=>this.channels.delete(channel), Math.ceil(expires-now));
    timer.unref();
    this.channels.set(channel,{speaker,recipient,request,projection,entityId,world:scope.key,revision:scope.revision,
      expires,captioned,timer});
  };

  /** Native speech can precede the binding or arrive while ASR runs. */
  noteCaption(senderUuid: unknown): void {
    const speaker = uuid(senderUuid), scope = this.current();
    if (!speaker || this.closed || !scope?.key) return;
    if (this.captions.size >= MAX_CHANNELS) this.captions.delete(this.captions.keys().next().value!);
    this.captions.set(speaker,{at:this.now(),scope});
    for (const binding of this.channels.values()) {
      if (binding.speaker === speaker || binding.projection === speaker) binding.captioned = true;
    }
  }

  resolve(bot: Bot, channelId: string): string | undefined {
    if (this.closed || bot !== this.bot || bot._client.state !== 'play') return;
    const channel = uuid(channelId), binding = channel ? this.channels.get(channel) : undefined;
    if (!binding || binding.captioned || this.now() >= binding.expires) return;
    const scope = this.current();
    if (scope?.key !== binding.world || scope.revision !== binding.revision ||
        uuid(bot.player?.uuid ?? bot._client.uuid) !== binding.recipient) return;
    const actor = bot.entities?.[binding.entityId];
    if (actor && actor !== bot.entity && actor.isValid !== false && actor.id === binding.entityId &&
      uuid(actor.uuid) === binding.projection) return binding.projection;
  }

  private readonly gone = (entity: Bot['entity']) => {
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
