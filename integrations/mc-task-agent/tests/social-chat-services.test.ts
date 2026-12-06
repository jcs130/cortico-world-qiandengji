import assert from 'node:assert/strict';
import test from 'node:test';
import { wrapMinecraftDraftChat } from '../src/services.ts';

test('wrapMinecraftDraftChat injects host persona summary and verified non-bystander contacts only', async () => {
  const captured: Array<{ instruction: string; payload: string }> = [];
  const wrapped = wrapMinecraftDraftChat(async input => {
    captured.push({ instruction: input.instruction, payload: input.payload });
    return JSON.stringify({ kind: 'reply', text: '早安呀' });
  }, {
    fastChatContext(req) {
      assert.equal(req.serverRealm, 'fixture.realm:25565');
      return {
        persona: { version: 'p-1234', summary: '说话轻快俏皮、自然接地气，不背机械模板。' },
        contacts: {
          'msg-1': { name: '星星鱼', aliases: ['小星星'], confirmedAt: '2026-12-06T00:00:00Z' },
          'msg-bystander': { name: '不应出现', aliases: ['误认'], confirmedAt: '2026-12-06T00:00:00Z' },
          'msg-unverified': { name: '未核验不能用', confirmedAt: '2026-12-06T00:00:00Z' },
        },
      };
    },
  })!;

  const basePayload = JSON.stringify({
    channel: 'public',
    messages: [
      { messageId: 'msg-1', speaker: 'StarFish', text: '嗨' },
      { messageId: 'msg-bystander', speaker: 'PlayerBeta', text: '你们好' },
      { messageId: 'msg-unverified', speaker: 'Spoofed', text: '嗨' },
    ],
  });

  const out = await wrapped({
    instruction: '自然回复玩家。',
    payload: basePayload,
    context: {
      channel: 'public',
      serverRealm: 'fixture.realm:25565',
      worldKey: 'overworld',
      connectionGeneration: 1,
      needsSharedHistory: false, needsCurrentFacts: false,
      messages: [
        { messageId: 'msg-1', speaker: 'StarFish', speakerUuid: '33333333-3333-4333-8333-333333333333', observedAt: 1, verified: true, address: 'self', replyEligibility: 'eligible' },
        { messageId: 'msg-bystander', speaker: 'PlayerBeta', speakerUuid: '22222222-2222-4222-8222-222222222222', observedAt: 1, verified: true, address: 'other', replyEligibility: 'bystander' },
        { messageId: 'msg-unverified', speaker: 'Spoofed', observedAt: 1, verified: false, address: 'self', replyEligibility: 'eligible' },
      ],
    },
  }, new AbortController().signal);

  assert.equal(JSON.parse(out).text, '早安呀');
  assert.equal(captured.length, 1);
  assert.match(captured[0]!.instruction, /\[人设摘要 p-1234\] 说话轻快俏皮、自然接地气/);
  const forwarded = JSON.parse(captured[0]!.payload) as { messages: Array<{ messageId: string; contact?: { name?: string } }> };
  assert.equal(forwarded.messages.find(m => m.messageId === 'msg-1')?.contact?.name, '星星鱼');
  assert.equal(forwarded.messages.find(m => m.messageId === 'msg-bystander')?.contact, undefined);
  assert.equal(forwarded.messages.find(m => m.messageId === 'msg-unverified')?.contact, undefined);
});

test('wrapMinecraftDraftChat degrades cleanly when host fastChatContext throws or omits provider', async () => {
  const seen: string[] = [];
  const wrapped = wrapMinecraftDraftChat(async input => {
    seen.push(input.instruction);
    return JSON.stringify({ kind: 'reply', text: '好的' });
  }, {
    fastChatContext() {
      throw new Error('simulated host failure');
    },
  })!;

  const res = await wrapped({
    instruction: '原始指令',
    payload: JSON.stringify({ channel: 'public', messages: [] }),
    context: {
      channel: 'public',
      serverRealm: 'fixture.realm:25565',
      worldKey: null,
      connectionGeneration: 1,
      needsSharedHistory: false, needsCurrentFacts: false,
      messages: [],
    },
  }, new AbortController().signal);

  assert.equal(JSON.parse(res).text, '好的');
  assert.deepEqual(seen, ['原始指令']);
});

test('revoking a pin while drafting hands the reply back without publishing the stale name', async () => {
  let pinned = true;
  const contact = { name: 'Fixture', confirmedAt: '2026-01-01T00:00:00Z' };
  const wrapped = wrapMinecraftDraftChat(async input => {
    assert.equal(JSON.parse(input.payload).messages[0].contact.name, contact.name);
    pinned = false;
    return '{"kind":"reply","text":"Hi Fixture"}';
  }, { fastChatContext: () => pinned ? { contacts: { msg: contact } } : null })!;
  const row = { messageId: 'msg', speaker: 'Alpha', speakerUuid: '33333333-3333-4333-8333-333333333333',
    observedAt: 1, verified: true, address: 'self', replyEligibility: 'eligible' } as const;
  const input = { instruction: '', payload: JSON.stringify({ channel: 'public', messages: [row] }),
    context: { channel: 'public', serverRealm: 'fixture', worldKey: null, connectionGeneration: 1, needsSharedHistory: false, needsCurrentFacts: false, messages: [row] } } as const;
  assert.equal(JSON.parse(await wrapped(input, new AbortController().signal)).kind, 'handoff');
});

test('contact hints require a matching channel, unique id and eligible verified speaker on both sides', async () => {
  const row = { messageId: 'msg', speaker: 'Alpha', speakerUuid: '33333333-3333-4333-8333-333333333333',
    observedAt: 1, verified: true, address: 'self', replyEligibility: 'eligible' } as const;
  const wrapped = wrapMinecraftDraftChat(async input => input.payload, {
    fastChatContext: () => ({ contacts: { msg: { name: 'Fixture', confirmedAt: '2026-01-01T00:00:00Z' } } }),
  })!;
  for (const [channel, messages] of [
    ['private', [row]], ['public', [row, row]], ['public', [{ ...row, speaker: 'Beta' }]],
    ['public', [{ ...row, replyEligibility: 'ambiguous' }]], ['public', [{ ...row, address: 'other' }]],
  ]) {
    const input = { instruction: '', payload: JSON.stringify({ channel, messages }),
      context: { channel: 'public', serverRealm: 'fixture', worldKey: null, connectionGeneration: 1, needsSharedHistory: false, needsCurrentFacts: false, messages: [row] } } as const;
    assert.equal(await wrapped(input, new AbortController().signal), input.payload);
  }
});
