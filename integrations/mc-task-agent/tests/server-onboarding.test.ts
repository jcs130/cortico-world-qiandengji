import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildServerArrivalNotice,
  PLUGIN_SERVER_DISCOVERY_GUIDE,
  recordServerVisit,
} from '../src/server-onboarding.ts';

test('tracks first visits and increments visit count per server scope', () => {
  const first = recordServerVisit(undefined, {
    serverId: 'tangerine',
    scope: 'mc.tangerinecology.top:25565',
    scopeLabel: '橘乡 Tangerine Ecology（26.2）',
    at: '2026-12-11T12:00:00.000Z',
  });
  assert.equal(first.isFirstVisit, true);
  assert.equal(first.visits, 1);

  const second = recordServerVisit(first.ledger, {
    serverId: 'tangerine',
    scope: 'mc.tangerinecology.top:25565',
    scopeLabel: '橘乡 Tangerine Ecology（26.2）',
    at: '2026-12-11T13:00:00.000Z',
  });
  assert.equal(second.isFirstVisit, false);
  assert.equal(second.visits, 2);
  assert.equal(second.ledger['mc.tangerinecology.top:25565']?.firstSeenAt, '2026-12-11T12:00:00.000Z');
});

test('builds a full onboarding checklist on first visit to a new server', () => {
  const notice = buildServerArrivalNotice({
    changedServer: true,
    isFirstVisit: true,
    prevLabel: '小鱼的 TIG（Paper 1.21.11）',
    newLabel: '橘乡 Tangerine Ecology（26.2）',
    publicServerAddress: 'mc.tangerinecology.top',
    serverPack: 'none',
    switchedBy: 'agent',
    reason: '想去新服逛逛',
  });
  assert.ok(notice);
  assert.match(notice, /\[服务器已切换\]/);
  assert.match(notice, /新服上手学习/);
  assert.match(notice, /detail:"book"/);
  assert.match(notice, /mc_window/);
  assert.match(notice, /mc_memory/);
  assert.match(notice, /请教在线玩家/);
});

test('builds a concise recall reminder when returning to a visited server and skips unchanged restarts', () => {
  const returning = buildServerArrivalNotice({
    changedServer: true,
    isFirstVisit: false,
    prevLabel: '橘乡',
    newLabel: '小鱼的 TIG',
    publicServerAddress: 'fish.xyz.ci',
    serverPack: 'none',
    switchedBy: 'operator',
  });
  assert.ok(returning);
  assert.match(returning, /\[服务器已切换\]/);
  assert.match(returning, /回顾本服已验证的传送点\/功能菜单/);
  assert.doesNotMatch(returning, /新服上手学习/);

  const sameServerRestart = buildServerArrivalNotice({
    changedServer: false,
    isFirstVisit: false,
    newLabel: '小鱼的 TIG',
    serverPack: 'none',
  });
  assert.equal(sameServerRestart, null);
  assert.match(PLUGIN_SERVER_DISCOVERY_GUIDE, /detail:"book"/);
  assert.match(PLUGIN_SERVER_DISCOVERY_GUIDE, /mc_memory/);
});
