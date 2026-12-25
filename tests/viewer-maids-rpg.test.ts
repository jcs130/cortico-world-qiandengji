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

  function projectionFixture() {
    const owner = '10000000-0000-4000-8000-000000000001';
    const maidId = '20000000-0000-4000-8000-000000000001';
    const actor = {id:4,uuid:'30000000-0000-4000-8000-000000000001',name:'allay',isValid:true};
    const bot = Object.assign(new EventEmitter(), {
      player:{uuid:owner}, _client:Object.assign(new EventEmitter(),{uuid:owner}),
      entities:{4:actor} as Record<number,typeof actor>,
    });
    const chats:unknown[]=[];
    const bridge=createViewerMaidBridge(bot as never,{onChat:msg=>chats.push(msg)});
    const events:Array<[string,any]>=[];
    bridge.subscribeSocket({emit:(name:string,row:unknown)=>events.push([name,row])} as never);
    const send=(data:Record<string,unknown>,action='context',sampledAt='2026-11-01T12:01:00Z')=>seedMaidReply(bot as never,{
      schema:1,protocol:'qiandengji-maids/v1',recipientUuid:owner,action,requestId:'sample',ok:true,
      sampledAt,data:{ownerId:owner,maidId,name:'同行者',...data},
    });
    send({projectedEntityUuid:actor.uuid,projectedEntityId:actor.id});
    return {send,events,bridge,bot,actor,maidId,chats};
  }

  it('ignores stale removals after a tracked body respawns, without keeping a removed body on screen',()=>{
    const {bot,actor,send,events,bridge}=projectionFixture();
    try {
      const next={...actor,id:5};
      bot.entities[5]=next;
      send({projectedEntityUuid:next.uuid,projectedEntityId:next.id});
      bot.emit('entitySpawn',next);
      bot.emit('entityGone',actor);
      send({lifeState:'dead'},'lifecycle','2026-11-01T12:00:00Z');
      expect(events.filter(([name])=>name==='maidAppearanceRemove')).toHaveLength(0);
      expect(events.filter(([name])=>name==='maidAppearanceState').map(([,p])=>p.entityId)).toEqual([4,5]);
      expect(bridge.snapshot()).toMatchObject([{entityId:5}]);
      next.isValid=false;
      bot.emit('entityGone',next);
      send({lifeState:'dead'});
      expect(events.filter(([name])=>name==='maidAppearanceRemove')).toHaveLength(1);
      expect(bridge.snapshot()).toEqual([]);
    } finally {bridge.dispose();}
  });

  it('revokes a projection explicitly, without matching a different player by display name',()=>{
    const {bot,actor,send,events,bridge}=projectionFixture();
    try {
      const stranger={...actor,id:8,uuid:'40000000-0000-4000-8000-000000000001',type:'player',username:'[伙伴] 同行者'};
      bot.entities[8]=stranger;
      bot.emit('entitySpawn',stranger);
      send({projectedEntityId:null,projectedEntityUuid:null});
      bot.emit('entitySpawn',actor);
      expect(events.filter(([name])=>name==='maidAppearanceRemove')).toHaveLength(1);
      expect(bridge.snapshot()).toEqual([]);
    } finally {bridge.dispose();}
  });

  it.each(['caption','receipt'])('deduplicates a companion HUD line when %s arrives first',first=>{
    const {bot,send,bridge,maidId,chats}=projectionFixture();
    try {
      const caption=()=>{
        bot.emit('message','<同行者> 你好','system');
        return bridge.classifySystemChat?.('<同行者> 你好');
      };
      const receipt=()=>send({operationId:'sample',status:'replied',observation:{maidId,reply:'你好'}},'chat-result');
      if(first==='caption'){
        expect(caption()).toMatchObject({sender:'同行者'});
        receipt(); expect(chats).toHaveLength(0);
      } else {
        receipt(); expect(chats).toHaveLength(1);
        expect(caption()).toBe('suppress');
      }
    } finally {bridge.dispose();}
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
      // A placeholder may arrive before the verified bundle on a cold disk.
      await vi.waitFor(() => expect(emitted.some(([name, value]) =>
        name === 'maidAppearanceState' && (!hasCatalog || value.asset?.available === true))).toBe(true),
        {timeout:3000,interval:20});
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

  it('preserves player skins & YSM headroom for player-projected companions (肥鱼 & 结衣) without fallback Reimu overwrite', async () => {
    const owner = '822d173a-7181-3b9b-be60-804f29b24ecc';
    const feiyuMaidId = 'af86ae0c-c524-467b-a28c-8da5af88d45e';
    const feiyuNpcUuid = 'e1f6f2b0-5944-2801-8aab-34d5870d6876';
    const yuiNpcUuid = 'd016043b-9982-219f-aea1-34d14df4163d';
    const skinProp = (url: string) => [{
      name: 'textures',
      value: Buffer.from(JSON.stringify({ textures: { SKIN: { url, metadata: { model: 'slim' } } } }), 'utf8').toString('base64'),
    }];
    const bot = Object.assign(new EventEmitter(), {
      player: { uuid: owner },
      players: {
        '§b[伙伴] §f肥鱼': {
          uuid: feiyuNpcUuid,
          properties: skinProp('http://textures.mymc.net/texture/f59da9a5d77d99c45d77cf89e4b645d36d632226e229ada17e6f0c0fa6b87647'),
        },
        '§b[伙伴] §f结衣': {
          uuid: yuiNpcUuid,
          properties: skinProp('http://textures.mymc.net/texture/d8c68d4b05a1b147b51b68148038f81f07d3413f2b1ec24acc2e1ed6fa76573a'),
        },
      },
      _client: Object.assign(new EventEmitter(), { uuid: owner }),
      entities: {
        89300: { id: 89300, type: 'player', name: 'player', username: '§b[伙伴] §f肥鱼', uuid: feiyuNpcUuid, isValid: true },
        89301: { id: 89301, type: 'player', name: 'player', username: '§b[伙伴] §f结衣', uuid: yuiNpcUuid, isValid: true },
      },
    });
    seedMaidReply(bot as never, {
      schema: 1 as const,
      protocol: 'qiandengji-maids/v1' as const,
      recipientUuid: owner,
      action: 'nearby',
      requestId: 'req-nearby-1',
      ok: true,
      sampledAt: new Date().toISOString(),
      data: {
        maids: [{
          maidId: feiyuMaidId,
          name: '肥鱼',
          owned: true,
          projectedEntityId: 89300,
          projectedEntityUuid: feiyuNpcUuid,
          projectionKind: 'player',
          projectedDisplayName: '§b[伙伴] §f肥鱼',
          appearance: {
            type: 'player_skin_avatar',
            modelId: 'qd_dafeiyu',
            tlmModelId: 'touhou_little_maid:hakurei_reimu',
            ysmModelId: 'qd_dafeiyu',
            texture: 'pearl',
            fallbackModelId: 'touhou_little_maid:hakurei_reimu',
            playerSkinId: 'afu_dafeiyu',
            playerSkinLabel: '大肥鱼 · 蓝色鲸鱼娘',
            playerSkinTextureUrl: 'http://textures.mymc.net/texture/f59da9a5d77d99c45d77cf89e4b645d36d632226e229ada17e6f0c0fa6b87647',
          },
        }],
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
      // Neither player-projected companion should be overwritten with default Reimu TLM model!
      expect(states).toEqual([]);
      expect(bridge.snapshot()).toEqual([]);

      // Also verify context with appearance.type='ysm' + fallbackModelId does NOT trigger fallback Reimu
      seedMaidReply(bot as never, {
        schema: 1 as const,
        protocol: 'qiandengji-maids/v1' as const,
        recipientUuid: owner,
        action: 'context',
        requestId: 'req-ctx-ysm',
        ok: true,
        sampledAt: new Date().toISOString(),
        data: {
          maidId: feiyuMaidId,
          name: '肥鱼',
          lifeState: 'alive',
          modelId: 'touhou_little_maid:hakurei_reimu',
          appearance: {
            type: 'ysm',
            modelId: '大肥鱼.ysm',
            texture: 'texture',
            fallbackModelId: 'touhou_little_maid:hakurei_reimu',
          },
        },
      });
      await new Promise(r => setTimeout(r, 20));
      expect(emitted.filter(([n]) => n === 'maidAppearanceState')).toEqual([]);

      // Scoped system-chat classifier still recognizes BOTH 肥鱼 and 结衣, suppresses QD_*, never mislabels <Server>
      expect(bridge.classifySystemChat?.('QD_MAID {"schemaVersion":1}')).toBe('suppress');
      expect(bridge.classifySystemChat?.('[私聊] 同伴：明天见')).toBe('suppress');
      expect(bridge.classifySystemChat?.('<肥鱼> 欢迎回来！')).toEqual({
        kind: 'chat',
        sender: '肥鱼',
        body: '欢迎回来！',
        text: '[伙伴] 肥鱼: 欢迎回来！',
        senderKind: 'companion',
      });
      expect(bridge.classifySystemChat?.('<结衣> 早上好！')).toEqual({
        kind: 'chat',
        sender: '结衣',
        body: '早上好！',
        text: '[伙伴] 结衣: 早上好！',
        senderKind: 'companion',
      });
      expect(bridge.classifySystemChat?.('<Server> Restarting soon')).toBeNull();
      expect(bridge.classifySystemChat?.('<[VIP] Alice> hi')).toBeNull();
      unsub();
    } finally {
      bridge.dispose();
    }
  });

  it('mounts explicit TLM model on skinless player-projected maid and unmounts cleanly if upgraded to player_skin_avatar', async () => {
    const owner = '822d173a-7181-3b9b-be60-804f29b24ecc';
    const maidId = '11111111-2222-3333-4444-555555555555';
    const npcUuid = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
    const assetsDir = 'I:\\Cormy\\assets\\live-viewer\\1.21.1';
    const hasCatalog = existsSync(`${assetsDir}\\tlm-bedrock-catalog\\catalog.json`);
    if (!hasCatalog) return;
    const bot = Object.assign(new EventEmitter(), {
      player: { uuid: owner },
      players: {},
      _client: Object.assign(new EventEmitter(), { uuid: owner }),
      entities: {
        777: { id: 777, type: 'player', name: 'player', username: '§b[伙伴] §f铃仙', uuid: npcUuid, isValid: true },
      },
    });
    const bridge = createViewerMaidBridge(bot as never, { assetsDir });
    try {
      const emitted: Array<[string, any]> = [];
      const socket = { emit: (name: string, payload: unknown) => emitted.push([name, payload]) };
      const unsub = bridge.subscribeSocket(socket as never);
      await new Promise(r => setTimeout(r, 30));
      // Before any explicit TLM reply, do NOT slap fallback Reimu onto a player entity
      expect(emitted.filter(([n]) => n === 'maidAppearanceState')).toEqual([]);

      // Explicit non-YSM TLM model without player skin -> mounts exact TLM model
      seedMaidReply(bot as never, {
        schema: 1 as const,
        protocol: 'qiandengji-maids/v1' as const,
        recipientUuid: owner,
        action: 'context',
        requestId: 'req-tlm-1',
        ok: true,
        sampledAt: new Date().toISOString(),
        data: {
          maidId,
          name: '铃仙',
          lifeState: 'alive',
          projectedEntityUuid: npcUuid,
          modelId: 'authors_and_credits:wine_fox_maid',
        },
      });
      await vi.waitFor(() => expect(emitted.some(([name, value]) =>
        name === 'maidAppearanceState' && value.uuid === npcUuid)).toBe(true),{timeout:3000,interval:20});
      const mounted = emitted.filter(([n]) => n === 'maidAppearanceState').map(([, p]) => p);
      expect(mounted.length).toBeGreaterThanOrEqual(1);
      expect(mounted.at(-1)).toMatchObject({ uuid: npcUuid, modelId: 'authors_and_credits:wine_fox_maid' });

      // Subsequent nearby reply upgrades to player_skin_avatar -> emits maidAppearanceRemove
      seedMaidReply(bot as never, {
        schema: 1 as const,
        protocol: 'qiandengji-maids/v1' as const,
        recipientUuid: owner,
        action: 'nearby',
        requestId: 'req-nearby-upgrade',
        ok: true,
        sampledAt: new Date().toISOString(),
        data: {
          maids: [{
            maidId,
            name: '铃仙',
            projectedEntityUuid: npcUuid,
            projectionKind: 'player',
            appearance: {
              type: 'player_skin_avatar',
              modelId: 'qd_reisen',
              tlmModelId: 'touhou_little_maid:hakurei_reimu',
              playerSkinTextureUrl: 'http://textures.mymc.net/texture/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
            },
          }],
        },
      });
      const removes = emitted.filter(([n]) => n === 'maidAppearanceRemove').map(([, p]) => p);
      expect(removes).toContainEqual({ schemaVersion: 1, uuid: npcUuid });
      expect(bridge.snapshot()).toEqual([]);
      unsub();
    } finally {
      bridge.dispose();
    }
  });
});
