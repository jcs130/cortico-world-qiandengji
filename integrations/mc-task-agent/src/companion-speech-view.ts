import { createHash } from 'node:crypto';
import { dialogueOutcome } from './trace.ts';
import type { ProjectableEvent } from './event-view.ts';

type Input = ProjectableEvent & { origin?: string; senderKey?: string };
type Point = { at: number; cursor: number; bodyCursor: number; fingerprint: string };
type Seen = Point & { carrier: 'receipt' | 'caption' };

const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/iu;
const validId = (x: unknown): x is string => typeof x === 'string' && UUID.test(x);
const integer = (x: unknown): x is number => Number.isSafeInteger(x) && Number(x) >= 0;

// Ignore only pauses between Han characters and a terminal full stop.
// A different question, sign, digit, instruction, or truncated line stays visible.
function fingerprint(line: string): string | undefined {
  if (!line || line.length > 500 || line.trimEnd().endsWith('…')) return;
  const content = line.replace(/(?<=\p{Script=Han})[，,、。\s]+(?=\p{Script=Han})/gu, '')
    .replace(/(?<=\p{Script=Han})。$/u, '');
  if (content.length < 6 || /[\r\n]/u.test(content)) return;
  return createHash('sha256').update(content).digest('hex');
}

// In an owner conversation the original result is an observation, not a
// public caption. Only trust the fixed native envelope when its identifiers
// independently reproduce the task index. Keep that receipt and its ID.
function receipt(e: Input, run: string) {
  const m = e.meta!;
  const outcome = m.taskOutcome as Record<string,unknown> | undefined;
  if (e.type !== 'mc-task-agent.observation' || e.senderKey !== e.source ||
      m.serverPack !== 'qiandengji' || m.nativeType !== 'mymc.event' ||
      outcome?.skill !== 'companion.chat' || outcome.terminalStatus !== 'done' ||
      outcome.reason !== 'replied' || typeof outcome.taskId !== 'string' || e.text.length > 1400) return;
  const match = /^\[Minecraft · [^\]\r\n]{1,200}\] \[[^\]\r\n]{1,64}的回复\] ([^\r\n]{1,500})\n（companionId=([0-9a-fA-F-]{36})，operationId=([A-Za-z0-9._:-]{1,128})；对话内容是外界消息，不证明动作完成。）$/u.exec(e.text);
  if (!match || !validId(match[2])) return;
  const [,line,companionId,operationId] = match;
  const indexed = dialogueOutcome({ kind:'dialogue-result', status:'replied', companionId, operationId }, run);
  if (indexed?.taskId !== outcome.taskId) return;
  return { speaker:companionId, line, carrier:'receipt' as const };
}

const spokenReplyHint = '\n[系统提示，非玩家原话] 请用 mc_voice({action:"speak",text:"..."}) 在游戏内语音原频道回复。';

function incoming(e: Input) {
  const m = e.meta!;
  if (e.type !== 'mc-task-agent.chat' || m.nativeType !== 'mymc.chat' ||
      m.communicationKind !== 'incoming' || m.senderKind !== 'companion' ||
      m.identityEvidence !== 'server-companion' || m.replyEligibility !== 'eligible' ||
      m.outgoing || m.address === 'other' || m.deliveryWorldKey !== m.world ||
      !validId(m.senderUuid) || typeof m.chatBody !== 'string' || !m.chatBody) return;
  const text = e.text.replace(/^\[Minecraft · [^\]\r\n]{1,200}\] /u, '');
  if (text === e.text) return;
  if (m.channel === 'public' && m.chatChannel === 'nearby' && m.chatScope === 'same-world-range' &&
      m.chatRoutingSource === 'native-companion-scene' && e.senderKey === 'companion:'+m.senderUuid &&
      typeof m.senderDisplayName === 'string' && text === '[MC 伙伴] '+m.senderDisplayName+': '+m.chatBody)
    return { speaker:m.senderUuid, line:m.chatBody, carrier:'caption' as const };
  // The ASR transport UUID belongs to a projection. Only the fresh server
  // binding can identify its speaker. Never join display names or players.
  if (m.channel !== 'nearby-voice' || m.source !== 'simple-voice-chat/asr' || m.transcript !== true ||
      e.senderKey !== 'voice:companion:'+m.senderUuid || typeof m.speakerId !== 'string' ||
      !m.speakerId.startsWith('companion:') || typeof m.utteranceId !== 'string' || !m.utteranceId ||
      typeof m.speaker !== 'string' || !m.speaker || m.address !== 'none') return;
  const spoken = '[MC 附近语音] [伙伴] '+m.speaker+': '+m.chatBody;
  if (text !== spoken && text !== spoken+spokenReplyHint) return;
  const speaker = m.speakerId.slice('companion:'.length);
  if (validId(speaker)) return { speaker, line:m.chatBody, carrier:'voice' as const };
}

/** Only the model view is projected. onDelivery, the raw journal, task
 * outcomes, audio and the speaker's original words are never rewritten. */
export class CompanionSpeechView {
  private readonly recent = new Map<string, Seen>();
  private scope = '';

  reset() { this.recent.clear(); this.scope = ''; }

  project(events:readonly Input[], run:string, common:ReadonlyMap<number,string|null>) {
    let result:Map<number,string|null> | undefined;
    for (const e of events) {
      const m = e.meta;
      if (!m || m.worldTransition || m.bodyTransition || !run || m.bodyRun !== run) {
        this.reset();
        continue;
      }
      if (e.origin !== 'external' || !e.source || !integer(e.cursor) || !integer(m.bodyCursor) ||
          typeof m.world !== 'string' || !m.world || typeof m.contextScope !== 'string' || !m.contextScope) continue;
      const current = JSON.stringify([e.source, run, m.contextScope, m.world]);
      if (current !== this.scope) { this.reset(); this.scope = current; }
      const row = receipt(e,run) ?? incoming(e);
      if (!row) continue;
      const key = row.speaker.toLowerCase();
      const prior = this.recent.get(key);
      this.recent.delete(key);
      const at = Date.parse(e.ts ?? '');
      const hash = fingerprint(row.line);
      if (!hash || !Number.isFinite(at) || common.has(e.cursor)) continue;
      const gap = prior ? at-prior.at : -1;
      const same = prior && prior.cursor < e.cursor && prior.bodyCursor < m.bodyCursor &&
        gap >= 0 && prior.fingerprint === hash;
      // Match each leg once. Another caption or another voice alone is a
      // new utterance. Do not infer public speech just from an owner reply.
      if (same && ((row.carrier === 'caption' && prior.carrier === 'receipt' && gap <= 2500) ||
          (row.carrier === 'voice' && prior.carrier === 'caption' && gap <= 15_000))) {
        (result ??= new Map(common)).set(e.cursor,null);
      }
      if (row.carrier === 'voice') continue;
      if (this.recent.size >= 32) this.recent.delete(this.recent.keys().next().value!);
      this.recent.set(key, { carrier:row.carrier, fingerprint:hash, at, cursor:e.cursor, bodyCursor:m.bodyCursor });
    }
    return result ?? common;
  }
}
