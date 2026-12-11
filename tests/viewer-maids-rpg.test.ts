import { EventEmitter } from 'node:events';
import { existsSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { createViewerMaidBridge, seedMaidReply } from '../integrations/qiandengji/engine/viewer-maids.mjs';
import { mergeViewerSkillState, parseSkillsPayload, VIEWER_STATE_CHANNEL } from '../integrations/qiandengji/engine/viewer-state.ts';

describe('Qiandengji Web Viewer maid bridge & RPG skills state', () => {
  it('preserves VortexRPG rpg block when mcagent:state merges after mcviewer:state', () => {
    const mcviewerBuf = Buffer.from(JSON.stringify({
      schemaVersion: 1,
      mana: { current: 24, max: 28 },
      skills: [],
      abilities: [{ id: 'mycli:fortify', name: '坚守', level: 1, cooldownMs: 8000, manaCost: 6 }],
      rpg: {
        backend: 'vortex',
        combat: 'knight',
        className: '骑士（坦克）',
        level: 18,
        xpProgress: 163804,
        xpRequired: 262560,
        skillPoints: 13,
        activeSkill: 'echoing_strikes',
        economy: { balance: 1444 },
      },
    }), 'utf8');
    const first = parseSkillsPayload('mcviewer:state', mcviewerBuf);
    expect(first?.rpg).toMatchObject({
      className: '骑士（坦克）',
      combat: 'knight',
      level: 18,
      xpProgress: 163804,
      xpRequired: 262560,
      skillPoints: 13,
      balance: 1444,
    });
    const merged1 = mergeViewerSkillState(null, first!, 'mcviewer:state', false);

    const mcagentBuf = Buffer.from(JSON.stringify({
      schemaVersion: 1,
      mana: { current: 28, max: 28 },
      skills: [],
      abilities: [{ id: 'mycli:fortify', name: '坚守', level: 1, cooldownMs: 8000, manaCost: 6 }],
    }), 'utf8');
    const second = parseSkillsPayload(VIEWER_STATE_CHANNEL, mcagentBuf);
    const merged2 = mergeViewerSkillState(merged1, second!, VIEWER_STATE_CHANNEL, false);
    expect(merged2.mana).toEqual({ current: 28, max: 28 });
    expect(merged2.rpg).toMatchObject({ className: '骑士（坦克）', level: 18, balance: 1444 });
  });

  it('seeds maid appearance into viewer sockets, serves verified TLM bundle, and forwards companion chat replies', async () => {
    const owner = '822d173a-7181-3b9b-be60-804f29b24ecc';
    const maidId = 'af86ae0c-c524-467b-a28c-8da5af88d45e';
    const bot = Object.assign(new EventEmitter(), {
      player: { uuid: owner },
      _client: Object.assign(new EventEmitter(), { uuid: owner }),
      entities: {
        666: { id: 666, uuid: maidId, name: 'allay', isValid: true },
      },
    });
    const listReply = {
      schema: 1 as const,
      protocol: 'qiandengji-maids/v1' as const,
      recipientUuid: owner,
      action: 'context',
      requestId: 'req-1',
      ok: true,
      sampledAt: new Date().toISOString(),
      data: {
        maidId,
        ownerId: owner,
        name: '肥鱼',
        lifeState: 'alive',
        loaded: true,
        sitting: false,
        modelId: 'authors_and_credits:wine_fox_maid',
      },
    };
    seedMaidReply(bot as never, listReply);

    const assetsDir = 'I:\\Cormy\\assets\\live-viewer\\1.21.1';
    const hasCatalog = existsSync(`${assetsDir}\\tlm-bedrock-catalog\\catalog.json`);
    const chats: Array<Record<string, unknown>> = [];
    const bridge = createViewerMaidBridge(bot as never, {
      assetsDir: hasCatalog ? assetsDir : '',
      onChat: msg => chats.push(msg),
    });
    try {
      const emitted: Array<[string, any]> = [];
      const socket = { emit: (name: string, payload: unknown) => emitted.push([name, payload]) };
      const unsub = bridge.subscribeSocket(socket as never);
      await new Promise(r => setTimeout(r, 30));
      const states = emitted.filter(([n]) => n === 'maidAppearanceState').map(([, p]) => p);
      expect(states.length).toBeGreaterThanOrEqual(1);
      const latest = states.at(-1);
      expect(latest).toMatchObject({ uuid: maidId, entityId: 666, name: '肥鱼' });
      if (hasCatalog) {
        expect(latest.asset).toMatchObject({
          available: true,
          format: 'tlm-bedrock-original',
          modelId: 'authors_and_credits:wine_fox_maid',
        });
        const bytes = await bridge.resolveAsset?.(latest.asset.bundleSha256);
        expect(bytes).toBeInstanceOf(Buffer);
        expect(bytes!.length).toBe(latest.asset.bytes);
      }

      // Companion chat-result reply forwards to Web Viewer chat and deduplicates duplicate caption
      seedMaidReply(bot as never, {
        schema: 1 as const,
        protocol: 'qiandengji-maids/v1' as const,
        recipientUuid: owner,
        action: 'chat-result',
        requestId: 'chat-1',
        ok: true,
        sampledAt: new Date().toISOString(),
        data: {
          maidId,
          operationId: 'chat-1',
          status: 'replied',
          observation: { maidId, reply: '收到！马上跟紧你！' },
        },
      });
      expect(chats).toEqual([{
        kind: 'chat',
        sender: '肥鱼',
        body: '收到！马上跟紧你！',
        text: '[伙伴] 肥鱼: 收到！马上跟紧你！',
        senderKind: 'companion',
      }]);
      unsub();
    } finally {
      bridge.dispose();
    }
  });

  it('binds Qiandengji player-projected companion NPCs (§b[伙伴] §f肥鱼) by live entity UUID even before maid list arrives', async () => {
    const owner = '822d173a-7181-3b9b-be60-804f29b24ecc';
    const npcUuid = 'e1f6f2b0-5944-3801-8aab-34d5870d6876';
    const bot = Object.assign(new EventEmitter(), {
      player: { uuid: owner },
      _client: Object.assign(new EventEmitter(), { uuid: owner }),
      entities: {
        89300: { id: 89300, type: 'player', name: 'player', username: '§b[伙伴] §f肥鱼', uuid: npcUuid, isValid: true },
      },
    });
    const assetsDir = 'I:\\Cormy\\assets\\live-viewer\\1.21.1';
    const hasCatalog = existsSync(`${assetsDir}\\tlm-bedrock-catalog\\catalog.json`);
    const bridge = createViewerMaidBridge(bot as never, { assetsDir: hasCatalog ? assetsDir : '' });
    try {
      const emitted: Array<[string, any]> = [];
      const socket = { emit: (name: string, payload: unknown) => emitted.push([name, payload]) };
      const unsub = bridge.subscribeSocket(socket as never);
      await new Promise(r => setTimeout(r, 30));
      const states = emitted.filter(([n]) => n === 'maidAppearanceState').map(([, p]) => p);
      expect(states.length).toBeGreaterThanOrEqual(1);
      expect(states.at(-1)).toMatchObject({ uuid: npcUuid, entityId: 89300, name: '肥鱼' });
      if (hasCatalog) {
        expect(states.at(-1).asset).toMatchObject({ available: true, format: 'tlm-bedrock-original' });
      }
      // Scoped system-chat classifier: suppresses QD_*, promotes known maid <肥鱼>, NEVER mislabels <Server> or real players
      expect(bridge.classifySystemChat?.('QD_MAID {"schemaVersion":1}')).toBe('suppress');
      expect(bridge.classifySystemChat?.('<肥鱼> 欢迎回来！')).toEqual({
        kind: 'chat',
        sender: '肥鱼',
        body: '欢迎回来！',
        text: '[伙伴] 肥鱼: 欢迎回来！',
        senderKind: 'companion',
      });
      expect(bridge.classifySystemChat?.('<Server> Restarting soon')).toBeNull();
      expect(bridge.classifySystemChat?.('<[VIP] Alice> hi')).toBeNull();
      unsub();
    } finally {
      bridge.dispose();
    }
  });
});
