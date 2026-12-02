import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyServerProfile } from 'agent-mc-world/client';
import { PUBLIC_SERVER_PRESETS, resolvePublicConnection } from '../src/public-profile.ts';
import { minecraftScope } from '../src/scope.ts';

test('ships connection defaults for both official choices and a blank Java server form', () => {
  assert.deepEqual(PUBLIC_SERVER_PRESETS.map(row => row.id), ['qiandengji', 'tig', 'custom']);
  assert.equal(PUBLIC_SERVER_PRESETS[0].onboardingUrl, 'https://mc.kangqiang.site/agent-api.html');
  assert.equal(PUBLIC_SERVER_PRESETS[2].address, undefined);
  assert.throws(() => resolvePublicConnection({ username: 'Player' }), /服务器地址/u);
  assert.throws(() => resolvePublicConnection({ serverPreset: 'tig' }), /游戏账号/u);
});

test('connects the Qiandengji selection to its published endpoint and preserves the actual game name', () => {
  const { preset, cfg } = resolvePublicConnection({
    serverPreset: 'qiandengji', serverAddress: 'old.example.org:25566', username: 'ag_MyRole',
    auth: '', version: '', loginConfigFile: './private/login.json',
  });
  assert.equal(preset, 'qiandengji');
  assert.equal(cfg.host, 'micro.kangqiang.site');
  assert.equal(cfg.port, 25702);
  assert.equal(cfg.version, '1.21.1');
  assert.equal(cfg.username, 'ag_MyRole');
  assert.equal(cfg.auth, 'offline');
  assert.equal(cfg.loginConfirmation, 'mc-auth-success');
  assert.equal(cfg.loginConfigFile, './private/login.json');
  assert.equal(cfg.escapeCommand, '');
  assert.equal(cfg.local.startWithWorld, false);
  assert.equal(applyServerProfile(cfg, { AGENT_MC_SERVER: 'other-host-process-profile' }), cfg);
  assert.throws(() => resolvePublicConnection({ serverPreset: 'qiandengji', username: 'NormalName' }), /ag_/u);
  assert.throws(() => resolvePublicConnection({ serverPreset: 'qiandengji', username: 'ag_MyRole', auth: 'microsoft' }), /离线角色/u);
  assert.equal(resolvePublicConnection({ serverPreset: 'qiandengji', username: 'ag_MyRole', version: '1.20.6' }).cfg.version, '1.20.6');
  assert.equal(cfg.memory?.mode, 'local-vector');
  assert.equal(cfg.memory?.endpoint, '');
  assert.equal(cfg.retrievalEmbeddings, undefined);
});

test('passes explicit reference embeddings separately from the personal notebook configuration', () => {
  const { cfg } = resolvePublicConnection({ serverPreset: 'tig', username: 'Player',
    retrievalEmbeddingsEndpoint: 'http://127.0.0.1:1111/v1/embeddings',
    retrievalEmbeddingsModel: 'fixture', retrievalEmbeddingsApiKeyEnv: 'EMBEDDINGS_KEY' });
  assert.deepEqual(cfg.retrievalEmbeddings, { endpoint: 'http://127.0.0.1:1111/v1/embeddings', model: 'fixture', apiKeyEnv: 'EMBEDDINGS_KEY' });
  assert.equal(cfg.memory?.mode, 'local-vector');
  assert.throws(() => resolvePublicConnection({ serverPreset: 'tig', username: 'Player',
    retrievalEmbeddingsEndpoint: 'https://example.invalid/v1/embeddings' }), /模型名/u);
});

test('keeps TIG and arbitrary servers on the vanilla client path without carrying Qiandengji authority or data', () => {
  const qiandengji = resolvePublicConnection({ serverPreset: 'qiandengji', username: 'ag_MyRole' });
  const tig = resolvePublicConnection({ serverPreset: 'tig', username: 'ag_MyRole' });
  const custom = resolvePublicConnection({
    serverPreset: 'custom', serverAddress: '[2001:db8::1]:25566', username: 'ag_MyRole', viewerPort: 7790,
  });
  assert.equal(tig.cfg.host, 'play.simpfun.cn');
  assert.equal(tig.cfg.port, 42539);
  assert.equal(tig.cfg.version, 'auto');
  assert.equal(custom.cfg.host, '2001:db8::1');
  assert.equal(custom.cfg.port, 25566);
  assert.equal(custom.cfg.viewerPort, 7790);
  for (const connection of [tig, custom]) {
    assert.equal(connection.cfg.loginConfirmation, 'plugin');
    assert.equal(connection.cfg.loginConfigFile, '');
    assert.equal(connection.cfg.escapeCommand, '');
    assert.equal(connection.cfg.knowledge?.server, undefined);
  }
  assert.equal(new Set([qiandengji, tig, custom].map(config =>
    minecraftScope(config.cfg, config.scopeLabel).scope)).size, 3);
});

test('supports a Microsoft account and catches invalid input before a network connection', () => {
  const { cfg } = resolvePublicConnection({
    serverAddress: 'localhost', username: 'Example@local.test', auth: 'microsoft', version: '1.20.6',
  });
  assert.equal(cfg.host, 'localhost');
  assert.equal(cfg.port, 25565);
  assert.equal(cfg.username, 'Example@local.test');
  assert.equal(cfg.auth, 'microsoft');
  assert.equal(cfg.version, '1.20.6');
  assert.throws(() => resolvePublicConnection({ serverAddress: 'https://user:secret@mc.example.org', username: 'Player' }), /credentials/u);
  assert.throws(() => resolvePublicConnection({ serverPreset: 'unsupported', username: 'Player' }), /请选择/u);
  assert.throws(() => resolvePublicConnection({ serverPreset: 'tig', username: 'Player\nlogin' }), /单行文本/u);
  assert.throws(() => resolvePublicConnection({ serverPreset: 'tig', username: 'Player', viewerPort: -1 }), /观战端口/u);
  assert.throws(() => resolvePublicConnection({ serverPreset: 'tig', username: 'Player', auth: 'example' }), /认证/u);
  assert.throws(() => resolvePublicConnection({ serverPreset: 'tig', username: 'Player', version: 'not-java-version' }));
  assert.equal(resolvePublicConnection({ serverPreset: 'tig', username: 'Player', memoryMode: 'local' }).cfg.memory?.mode, 'local');
  const remotePower = resolvePublicConnection({
    serverPreset: 'tig', username: 'Player', memoryMode: 'remote', memoryProvider: 'powercontext',
    memoryEndpoint: 'http://192.168.3.163:8100', memoryScopeId: 'scp_test', memoryApiKeyEnv: 'POWER_KEY', memoryReadPreference: 'remote-first',
  });
  assert.deepEqual({
    mode: remotePower.cfg.memory?.mode, provider: remotePower.cfg.memory?.provider, endpoint: remotePower.cfg.memory?.endpoint,
    scopeId: remotePower.cfg.memory?.scopeId, apiKeyEnv: remotePower.cfg.memory?.apiKeyEnv, readPreference: remotePower.cfg.memory?.readPreference,
  }, {
    mode: 'remote', provider: 'powercontext', endpoint: 'http://192.168.3.163:8100',
    scopeId: 'scp_test', apiKeyEnv: 'POWER_KEY', readPreference: 'remote-first',
  });
  const remoteMem0 = resolvePublicConnection({
    serverPreset: 'tig', username: 'Player', memoryMode: 'remote', memoryProvider: 'mem0-oss',
    memoryEndpoint: 'http://127.0.0.1:8080',
  });
  assert.equal(remoteMem0.cfg.memory?.provider, 'mem0-oss');
  assert.throws(() => resolvePublicConnection({ serverPreset: 'tig', username: 'Player', memoryMode: 'remote' }), /记忆服务地址/u);
  assert.throws(() => resolvePublicConnection({
    serverPreset: 'tig', username: 'Player', memoryMode: 'remote', memoryProvider: 'powercontext', memoryEndpoint: 'http://127.0.0.1:8100',
  }), /Scope ID/u);
  assert.throws(() => resolvePublicConnection({ serverPreset: 'tig', username: 'Player', memoryMode: 'vector' }), /记忆服务地址/u);
  assert.throws(() => resolvePublicConnection({ serverPreset: 'tig', username: 'Player', memoryMode: 'invalid' }), /游戏记忆模式/u);
  assert.throws(() => resolvePublicConnection({ serverPreset: 'tig', username: 'Player', memoryProvider: 'graphiti' }), /远程记忆服务类型/u);
  assert.throws(() => resolvePublicConnection({ serverPreset: 'tig', username: 'Player', memoryReadPreference: 'invalid' }), /检索侧重/u);
});
