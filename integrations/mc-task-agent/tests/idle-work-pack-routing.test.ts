import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { MinecraftAgentClient, nullLogger } from 'agent-mc-world/client';
import definition from '../src/index.ts';

for (const serverPack of ['none', 'qiandengji'] as const) {
  test(`idle admission and human stops use public names with ${serverPack} transport`, async t => {
    t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: 2_000_000 });
    const dataDir = mkdtempSync(join(tmpdir(), 'idle-pack-'));
    t.after(() => rmSync(dataDir, { recursive: true, force: true }));
    writeFileSync(join(dataDir, 'client.json'), JSON.stringify({ dataDir: './body', world: {
      serverPack, host: 'sandbox.invalid', username: 'Fixture', version: '1.21.1',
    } }));
    const cfg = { ...definition.defaults(), enabled: true, clientConfig: 'client.json', presentationActivity: false };
    const world = definition.create({ cfg, id: definition.id, botName: 'Fixture', timezone: 'UTC',
      botDir: dataDir, dataDir, packageDir: dataDir, repoRoot: dataDir, secret: () => '', storeSecret() {},
      persist() {}, restart: async () => {} });
    const cues: unknown[] = [];
    const texts: string[] = [];
    const host: Parameters<typeof world.start>[0] = {
      log: nullLogger(),
      async pushEvent({ blobs: _blobs, ...event }) {
        if (event.meta?.idleReadinessCue) {cues.push(event.meta.idleReadinessCue);texts.push(event.text??'');}
        return { ...event, cursor: 1, origin: event.origin ?? 'external' };
      },
      pushDeferred() {}, drainPendingEvents: async () => [], reportUsage() {}, blob: () => null,
      store: { get: () => undefined, latestCursor: () => 0, range: () => [], around: () => [], grep: () => [] },
      modelFacts: { model: () => 'fixture', accepts: () => false, contextWindow: () => undefined },
    };
    const sdk = MinecraftAgentClient.prototype;
    t.mock.method(sdk, 'connect', async () => {});
    t.mock.method(sdk, 'disconnect', async () => {});
    t.mock.method(sdk, 'status', () => ({
      connection: { ready: true },
      facts: {
        parts: serverPack==='qiandengji'?[{key:'projectRecovery',text:'已核验受阻，先推进别项。'}]:[],
        world: { key: 'minecraft:overworld', source: 'vanilla-login', dimensionType: 'minecraft:overworld' },
        performanceActivity: { mode: 'idle', observedAt: Date.now(), activityId: 'idle', scopeId: 'test' },
      },
    }));
    const prefix = serverPack === 'none' ? 'mc_' : 'mymc_';
    let rejected = false;
    let id = 0;
    const sent = t.mock.method(sdk, 'call', async (name: string) => {
      if (rejected) return { text: 'rejected', failed: true };
      if (name === prefix + 'stop') return { text: 'stopped' };
      return { text: 'accepted', execution: {
        id: 'run:' + ++id, kind: name === prefix + 'script' ? 'method' : 'task',
        phase: 'accepted', terminal: false, goalCompleted: false,
      } };
    });
    const invoke = async (name: string, args: Record<string, unknown>, role: 'main' | 'operator' | 'user' = 'main') => {
      const tool = world.tools().find(item => item.name === 'mc_' + name);
      assert.ok(tool);
      const before = sent.mock.callCount();
      await tool.handler(args, { role, log: host.log });
      assert.equal(sent.mock.callCount(), before + 1);
      assert.equal(sent.mock.calls[before].arguments[0], prefix + name);
    };
    const walk = { steps: [{ skill: 'goto', at: [2, 64, 3] }] };
    await world.start(host);
    try {
      // An admission between polls buys a fresh window even for a fast arrival.
      t.mock.timers.tick(5_000);
      await invoke('do', walk);
      t.mock.timers.tick(5_000);
      assert.deepEqual(cues, []);
      await invoke('stop', {}, 'main');
      t.mock.timers.tick(10_000);
      assert.deepEqual(cues, ['initial']);

      // Human stops survive passive reads and rejected orders. A real admission
      // (including a method) reopens the clock. A model cancelling its own task
      // must never be treated as a human request to suspend autonomy.
      for (const role of ['operator', 'user'] as const) {
        cues.length = 0;
        await invoke('stop', {}, role);
        await invoke('do', { steps: [{ skill: 'look', at: [1, 64, 1] }] });
        rejected = true;
        await invoke('do', walk);
        rejected = false;
        t.mock.timers.tick(60_000);
        assert.deepEqual(cues, []);
        if (role === 'operator') await invoke('script', { code: 'return 1' });
        else await invoke('do', walk);
        t.mock.timers.tick(5_000);
        t.mock.timers.tick(10_000);
        assert.deepEqual(cues, ['initial']);
      }
      cues.length=0;
      texts.length=0;
      t.mock.timers.tick(30_000);
      t.mock.timers.tick(30_000);
      t.mock.timers.tick(90_000);
      assert.deepEqual(cues,serverPack==='none'?['retry']:['retry','recheck']);
      assert.equal(texts.some(t=>t.includes('已核验受阻')),serverPack==='qiandengji');
    } finally {
      await world.stop();
    }
  });
}
