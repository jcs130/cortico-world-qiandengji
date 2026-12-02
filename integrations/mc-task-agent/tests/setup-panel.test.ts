import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readSetupAuth, setupAuthPanel, setupServerGuidePanel, setupConfigGroup, setupConfigOptions, setupDefaults, setupLamps } from '../src/setup-panel.ts';

test('stock World settings provide labeled server presets, blank advanced override and no password field', () => {
  const group = setupConfigGroup('zh');
  assert.equal(group.owner, 'world:mc-task-agent');
  const fields = group.schema.properties;
  const prefix = 'worlds.mc-task-agent.';
  const choices = setupConfigOptions(fields[prefix + 'serverPreset']['x-options']!, 'zh');
  assert.deepEqual(choices.map(row => row.value).sort(), ['custom', 'qiandengji', 'tig']);
  assert.deepEqual(choices.map(row => row.label), ['千灯纪（RPG 模组服）', 'TIG 小鱼服（Paper 原版玩法）', '自定义服务器']);
  assert.deepEqual(setupServerGuidePanel('zh'), { id: 'servers', title: '服务器介绍' });
  assert.deepEqual(setupServerGuidePanel('en'), { id: 'servers', title: 'Server guide' });
  assert.match(fields[prefix + 'serverPreset'].description ?? '', /原版 Java 客户端/u);
  assert.match(fields[prefix + 'version'].description ?? '', /千灯纪.*1\.21\.1/u);
  assert.match(fields[prefix + 'loginConfigFile'].description ?? '', /千灯纪首次入服/u);
  assert.match(fields[prefix + 'desktopInteraction'].description ?? '', /Minecraft 回执/u);
  assert.deepEqual(setupConfigOptions(fields[prefix + 'auth']['x-options']!, 'en').map(row => row.value),
    ['', 'microsoft', 'offline']);
  assert.equal(fields[prefix + 'loginConfigFile']['x-path']?.kind, 'file');
  assert.equal(Object.keys(fields).some(key => /password|token|secret/i.test(key)), false);
  assert.ok(Object.values(fields).every(field => field['x-hot'] === false));
  assert.equal(setupDefaults.username, '');
  assert.equal(setupDefaults.auth, '');
  assert.equal(setupDefaults.viewerPort, 0);
  assert.equal(setupDefaults.memoryMode, 'local-vector');
  assert.equal(setupDefaults.memoryProvider, 'powercontext');
  assert.equal(setupDefaults.memoryReadPreference, 'balanced');
  assert.equal(setupDefaults.system1CombatMode, 'off');
  assert.deepEqual(setupConfigOptions(fields[prefix + 'memoryMode']['x-options']!, 'en').map(row => row.value),
    ['local-vector', 'local', 'vector', 'remote']);
  assert.deepEqual(setupConfigOptions(fields[prefix + 'memoryProvider']['x-options']!, 'en').map(row => row.value),
    ['powercontext', 'mem0-platform', 'mem0-oss', 'bailian', 'http']);
  assert.deepEqual(setupConfigOptions(fields[prefix + 'memoryReadPreference']['x-options']!, 'en').map(row => row.value),
    ['balanced', 'local-first', 'remote-first']);
  assert.deepEqual(setupConfigOptions(fields[prefix + 'system1CombatMode']['x-options']!, 'en').map(row => row.value),
    ['off', 'shadow', 'act']);
  assert.deepEqual(setupConfigOptions('unknown', 'en'), []);
});

test('connection lamps distinguish disconnected, connecting, ready and changed settings', () => {
  assert.equal(setupLamps({ configured: false }, 'en')[0].state, 'offline');
  assert.equal(setupLamps({ configured: true, phase: 'retrying' }, 'en')[0].state, 'loading');
  assert.equal(setupLamps({ configured: true, ready: true }, 'en')[0].state, 'online');
  assert.match(setupLamps({ configured: true, ready: true, needsRestart: true }, 'en')[0].hint ?? '', /Restart/);
});

test('operator POST returns only a current Microsoft device challenge for the actual agent account', async () => {
  assert.equal(setupAuthPanel().id, 'account');
  assert.equal(setupAuthPanel().getMethods, undefined);
  const expiresAt = new Date(Date.now() + 60_000).toISOString();
  const challenge = {
    verificationUri: 'https://www.microsoft.com/link', userCode: 'AB12-34CD', expiresAt,
    deviceCode: 'must-not-leave-sdk', accessToken: 'must-not-leave-sdk',
  };
  const state = {
    configuredAuthentication: { agent: 'microsoft' },
    connection: { accounts: {
      observer: { mode: 'microsoft', phase: 'awaiting-user', challenge },
      agent: { mode: 'microsoft', phase: 'awaiting-user', challenge, detail: 'must-not-leave-sdk' },
    } },
    facts: { text: 'must-not-leave-sdk' },
  };
  assert.deepEqual(await readSetupAuth(async () => state), {
    phase: 'awaiting-user',
    challenge: { verificationUri: challenge.verificationUri, userCode: challenge.userCode, expiresAt },
  });
  for (const uri of [
    'javascript:alert(1)', 'http://www.microsoft.com/link', 'https://www.microsoft.com.evil.test/link',
    'https://www.microsoft.com/link?code=AB12', 'https://www.microsoft.com:8080/link',
  ]) {
    challenge.verificationUri = uri;
    assert.deepEqual(await readSetupAuth(async () => state), { phase: 'connecting' });
  }
  challenge.verificationUri = 'https://www.microsoft.com/link';
  challenge.expiresAt = new Date(Date.now() - 10_000).toISOString();
  assert.deepEqual(await readSetupAuth(async () => state), { phase: 'connecting' });
  state.connection.accounts.agent.mode = 'offline';
  state.configuredAuthentication.agent = 'offline';
  assert.deepEqual(await readSetupAuth(async () => state), { phase: 'offline' });
  assert.deepEqual(await readSetupAuth(async () => { throw new Error('must-not-leave-sdk'); }), { phase: 'unavailable' });
  assert.deepEqual(await readSetupAuth(), { phase: 'inactive' });
});

test('Qiandengji account status distinguishes private binding, server confirmation and game readiness', async () => {
  const server = { host: 'micro.kangqiang.site', port: 25702, actualVersion: '1.21.1', username: 'private-account' };
  const login = { stage: 'disabled', reason: '', authSuccessReceived: false, detail: 'private diagnostic' };
  const connection = { ready: false, serverLogin: login };
  const state = { connection: { server, connection }, privateBindingPath: 'hidden-file' };
  const read = () => readSetupAuth(async () => state);

  assert.deepEqual(await read(), { phase: 'server-binding-needed' });
  login.stage = 'blocked';
  login.reason = 'account-not-matched';
  assert.deepEqual(await read(), { phase: 'server-binding-invalid' });
  login.reason = 'server-rejected';
  assert.deepEqual(await read(), { phase: 'server-login-rejected' });
  login.stage = 'submitted';
  assert.deepEqual(await read(), { phase: 'server-login-pending' });
  login.stage = 'confirmed';
  login.authSuccessReceived = true;
  assert.deepEqual(await read(), { phase: 'server-login-pending' });
  connection.ready = true;
  assert.deepEqual(await read(), { phase: 'game-ready', version: '1.21.1' });
  server.actualVersion = 'private/invalid';
  assert.deepEqual(await read(), { phase: 'game-ready' });
  connection.ready = false;
  login.stage = 'disabled';
  server.host = 'unrelated.test';
  assert.deepEqual(await read(), { phase: 'offline' });
});

test('account panel uses only its POST status method and clears a stale or removed device code', async () => {
  const module = await import(new URL('../src/setup-webui.mjs', import.meta.url).href);
  class Element {
    readonly children: Element[] = [];
    textContent = '';
    hidden = false;
    href = '';
    append(...children: Element[]) { this.children.push(...children); }
    setAttribute() {}
    removeAttribute(name: string) { if (name === 'href') this.href = ''; }
  }
  const doc = { createElement: () => new Element(), createTextNode: () => new Element() };
  const root = Object.assign(new Element(), { ownerDocument: doc });
  const controller = new AbortController();
  let poll: (() => void) | undefined;
  const calls: Array<[string, unknown[]]> = [];
  let reply: unknown = { phase: 'awaiting-user', challenge: { verificationUri: 'https://www.microsoft.com/link',
    userCode: 'AB12-34CD', expiresAt: new Date(Date.now() + 60_000).toISOString() } };
  module.default.panels.account.mount({
    root, language: 'en', signal: controller.signal,
    interval(fn: () => void) { poll = fn; },
    async invoke(method: string, args: unknown[]) { calls.push([method, args]); return reply; },
  });
  await Promise.resolve();
  const challenge = root.children[2];
  const [code, , link] = challenge.children;
  assert.equal(code.textContent, 'AB12-34CD');
  assert.equal(link.href, 'https://www.microsoft.com/link');
  assert.equal(challenge.hidden, false);
  reply = { phase: 'game-ready', version: '1.21.1' };
  poll?.();
  await Promise.resolve();
  assert.equal(challenge.hidden, true);
  assert.equal(code.textContent, '');
  assert.equal(link.href, '');
  assert.match(root.children[1].textContent, /joined on Java 1\.21\.1/u);
  controller.abort();
  poll?.();
  assert.deepEqual(calls, [['status', []], ['status', []]]);
});
