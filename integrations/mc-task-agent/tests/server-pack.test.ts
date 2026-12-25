import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve, basename } from 'node:path';
import test, { type TestContext } from 'node:test';
import type { EventEnvelope } from 'agent-mc-world/contracts';
import { createPackClient, listConfiguredServers, loadConnectionFile, packCall, packHostEvent, presentPackOutcome } from '../src/server-pack.ts';
import { qiandengjiTools, worldTools } from '../src/tools.ts';
import { minecraftObservation } from '../src/observation.ts';

function setupFile(t: TestContext, extra: Record<string, unknown>) {
  const parent = resolve(tmpdir());
  const folder = mkdtempSync(join(parent, 'cortico-world-pack-'));
  t.after(() => {
    if (dirname(folder) !== parent || !basename(folder).startsWith('cortico-world-pack-')) throw new Error('Invalid fixture path');
    rmSync(folder, { recursive: true, force: true });
  });
  const path = join(folder, 'client.json');
  writeFileSync(path, JSON.stringify({ dataDir: 'data', world: { host: '127.0.0.1', port: 25565,
    username: 'ag_PackFixture', version: '1.21.1', enabled: true, ...extra } }));
  return path;
}

test('private connection names select only their own explicit pack', t => {
  const host = '127.0.0.1';
  const servers = { rpg: { host, serverPack: 'qiandengji' }, plain: { host }, unrelated: { host, serverPack: 'none' } };
  for (const [server, expected] of [['rpg', 'qiandengji'], ['plain', 'none'], ['unrelated', 'none']]) {
    // The exact same address and legacy top-level pack must not arm another profile.
    const result = loadConnectionFile(setupFile(t, { server, servers, serverPack: 'qiandengji' }));
    assert.equal(result.serverPack, expected);
    assert.equal(result.cfg.host, host);
    assert.equal(result.cfg.activeServer, server);
    assert.equal(result.cfg.servers, undefined);
  }
  assert.equal(loadConnectionFile(setupFile(t, {})).serverPack, 'none');
  assert.equal(loadConnectionFile(setupFile(t, { serverPack: 'qiandengji' })).serverPack, 'qiandengji');
  assert.throws(() => loadConnectionFile(setupFile(t, { serverPack: 'unexpected' })), /serverPack/);
});

test('the mounted catalog resolves exactly to implemented SDK ports without opening sockets', async t => {
  const opts = loadConnectionFile(setupFile(t, { serverPack: 'qiandengji' }));
  const log = { emit() {}, info() {}, warn() {}, error() {}, debug() {}, trace() {}, child() { return this; } };
  const qdj = createPackClient({ ...opts, log }, opts.serverPack);
  const generic = createPackClient({ ...opts, dataDir: join(opts.dataDir, 'generic'), log }, 'none');
  try {
    const qdjNames = new Set(qdj.tools().map(row => row.name));
    for (const row of [...worldTools.filter(row => row.name !== 'mc_escape'), ...qiandengjiTools]) {
      const actual = packCall(row.name, {}, 'qiandengji').name;
      assert.ok(qdjNames.has(actual), actual);
    }
    assert.equal(qdj.toolPrefix, 'mymc');
    assert.equal(qdj.profile, 'qiandengji');
    assert.equal(generic.toolPrefix, 'mc');
    assert.equal(generic.profile, 'minecraft');
    assert.ok(!generic.tools().some(row => row.name === 'mc_cast' || row.name === 'mc_companions'));
    assert.equal(qdj.status().phase, 'disconnected');
    assert.equal(generic.status().phase, 'disconnected');
  } finally {
    await Promise.all([qdj.disconnect(), generic.disconnect()]);
  }
});

test('tool aliasing preserves player names and keeps receipt continuation callable', () => {
  const args = { to: 'mymc_query', text: 'mymc_window' };
  assert.deepEqual(packCall('mc_chat', args, 'qiandengji'), { name: 'mymc_chat', args });
  assert.deepEqual(packCall('mc_tool_help', { name: 'mc_query' }, 'qiandengji'),
    { name: 'mymc_tool_help', args: { name: 'mymc_query' } });
  assert.deepEqual(packCall('mc_tool_help', { name: 'mc_query' }, 'none'),
    { name: 'mc_tool_help', args: { name: 'mc_query' } });
  const data = { requestId: 'qa', reply: { data: { account: 'mymc_query' } },
    next_safe_read: { tool: 'mymc_query_receipt', arguments: { requestId: 'qa', offset: 10 } } };
  const result = presentPackOutcome({ text: '[mymc_query]\n' + JSON.stringify(data), data }, 'mc_query', 'qiandengji');
  assert.match(result.text, /^\[mc_query\]\n/);
  assert.deepEqual(JSON.parse(result.text.split('\n')[1]), {
    ...data, next_safe_read: { ...data.next_safe_read, tool: 'mc_query_receipt' },
  });
  assert.equal((result.data?.reply as typeof data.reply).data.account, 'mymc_query');
});

test('journal renders one complete typed page, keeping raw replies and manual continuation intact',()=>{
  const journal={type:'journal',scope:'self',counts:{accepted:1},items:[{itemId:'contract:fixture',title:'林'.repeat(3600)}]};
  const data={requestId:'query-a',query:'journal',phase:'replied',outcomeUnknown:false,
    reply:{ok:true,text:'MC_JOURNAL '+JSON.stringify(journal),data:journal}};
  const page={requestId:'query-a',receiptView:{offset:808},part:'some text'};
  const reply={text:'OK\n'+JSON.stringify(page),data};
  const view=presentPackOutcome(reply,'mc_query','qiandengji');
  assert.deepEqual(JSON.parse(view.text.split('\n')[1]).reply,{ok:true,data:journal});
  assert.deepEqual(view.data?.reply,data.reply);
  assert.equal(presentPackOutcome(reply,'mc_query_receipt','qiandengji').text,reply.text);
  assert.equal(presentPackOutcome(reply,'mc_query','none').text,reply.text);
  assert.equal(presentPackOutcome({...reply,data:{...data,reply:{...data.reply,dataTruncated:true}}},'mc_query','qiandengji').text,reply.text);
});

test('verified private outcomes can wake a waiting agent, but not player copies, lists or other packs', () => {
  const event: EventEnvelope = { type: 'mymc.chat', source: 'mymc', senderKey: 'minecraft', trigger:'debounce',
    cursor: 9, run: 'qa', ts: '2026-12-01T00:00:00Z', origin: 'external', text: '[MC 系统] 【回收报价】物品',
    meta: {channel:'system',executionFeedback:{protocol:'execution-feedback-context/v1',kind:'server-message',originalSha256:'a'.repeat(64)}} };
  const observe = (patch: Partial<EventEnvelope> = {}) => minecraftObservation(packHostEvent({...event,...patch},'qiandengji'));
  for (const line of ['【回收报价】物品','【购买成功】物品','[队伍 completed] 已邀请','MC_STASH_TAKE slot=4 moved=1']) {
    assert.equal(observe({text:'[MC 系统] '+line})?.trigger,'debounce');
  }
  assert.equal(observe({senderKey:'player'})?.trigger,'piggyback');
  assert.equal(observe({meta:{channel:'system'}})?.trigger,'piggyback');
  assert.equal(observe({text:'[MC 系统] MC_STASH slot=4'})?.trigger,'piggyback');
  assert.equal(observe({trigger:'piggyback'})?.trigger,'piggyback');
  assert.equal(observe({contextDelivery:'archive-only'}),null);
  const vanilla = packHostEvent({...event,type:'minecraft.chat'},'none');
  assert.equal(minecraftObservation(vanilla)?.trigger,'piggyback');
});
test('one event boundary keeps execution identity and emits only a scoped query lookup', () => {
  const event: EventEnvelope = { type: 'mymc.event', source: 'mymc', senderKey: 'mymc',
    cursor: 9, run: 'qa', ts: '2026-12-01T00:00:00Z', origin: 'internal', text: 'full native reply',
    meta: { serverQuery: { requestId: 'qa-typed', phase: 'replied', query: 'skills.status', outcomeUnknown: false,
      reply: { ok: true, data: { text: 'full native reply' } } } } };
  const projected = packHostEvent(event, 'qiandengji');
  assert.equal(projected.type, 'minecraft.event');
  assert.equal(projected.source, 'minecraft');
  assert.equal(projected.senderKey, 'mymc');
  assert.equal(projected.run, event.run);
  assert.equal(projected.cursor, event.cursor);
  assert.equal(JSON.parse(projected.text).next_safe_read.tool, 'mc_query_receipt');
  assert.ok(!projected.text.includes('full native reply'));
  assert.strictEqual(packHostEvent(event, 'none'), event);
});

test('packHostEvent preserves social chat routing metadata across mymc to minecraft boundary', () => {
  const routing = {
    messageId: 'mc-msg-99',
    replyEligibility: 'eligible',
    chatRouting: {
      messageId: 'mc-msg-99',
      speaker: 'StarFish',
      speakerUuid: '33333333-3333-4333-8333-333333333333',
      channel: 'public',
      serverRealm: 'fixture.realm:25565',
      worldKey: 'overworld',
      connectionGeneration: 2,
      address: 'self',
      replyEligibility: 'eligible',
      expiresAt: 1_900_000_000_000,
    },
    connectionGeneration: 2,
    serverRealm: 'fixture.realm:25565',
    routingExpiresAt: 1_900_000_000_000,
    senderDisplayName: 'StarFish_Display',
  };
  const nativeEvent: EventEnvelope = {
    type: 'mymc.communication',
    source: 'mymc',
    senderKey: 'mymc',
    cursor: 12,
    run: 'qa',
    ts: '2026-12-06T00:00:00Z',
    origin: 'external',
    text: '<StarFish> @BotTester 嗨',
    meta: routing,
  };
  const projected = packHostEvent(nativeEvent, 'qiandengji');
  assert.equal(projected.type, 'minecraft.communication');
  assert.deepEqual(projected.meta, routing);
});

test('listConfiguredServers and loadConnectionFile(path, serverOverride) isolate dataDir and pack per server', t => {
  const file = setupFile(t, {
    server: 'qiandengji',
    servers: {
      qiandengji: {
        label: '千灯纪（1.21.1 RPG）',
        host: '192.168.3.163',
        port: 25565,
        version: '1.21.1',
        username: 'ag_CorMy',
        serverPack: 'qiandengji',
        viewerServerAddress: 'micro.kangqiang.site:25702',
        dataDir: 'data-qdj',
      },
      tig: {
        label: '小鱼的 TIG',
        host: 'play.simpfun.cn',
        port: 42539,
        version: 'auto',
        username: 'ag_cormy',
        serverPack: 'none',
        viewerServerAddress: 'fish.xyz.ci',
        dataDir: 'data-tig',
      },
      disabled: {
        label: '不可选测试服',
        host: '127.0.0.1',
        selectable: false,
      },
    },
  });
  const list = listConfiguredServers(file);
  assert.deepEqual(list.map(s => s.id), ['qiandengji', 'tig']);
  assert.equal(list[0]?.publicServerAddress, 'micro.kangqiang.site:25702');
  assert.equal(list[1]?.publicServerAddress, 'fish.xyz.ci');

  const qdj = loadConnectionFile(file, 'qiandengji');
  const tig = loadConnectionFile(file, 'tig');
  assert.equal(qdj.serverPack, 'qiandengji');
  assert.equal(tig.serverPack, 'none');
  assert.equal(qdj.activeServerId, 'qiandengji');
  assert.equal(tig.activeServerId, 'tig');
  assert.ok(qdj.dataDir.endsWith('data-qdj'));
  assert.ok(tig.dataDir.endsWith('data-tig'));
  assert.notEqual(qdj.dataDir, tig.dataDir);
});

test('project a trusted long roster before truncation, leaving the original evidence and other servers alone', () => {
  const uuid='00000000-0000-4000-8000-000000000010';
  const text='[MC 系统] MC_PARTY_STATE '+JSON.stringify({
    schemaVersion:1,action:'status',success:true,inParty:true,leaderUuid:uuid,selfUuid:uuid,
    ignored:'a'.repeat(2500),roster:[
      {uuid,name:'Self',online:true,dimension:'overworld',position:[0,70,0]},
      {uuid:uuid.slice(0,-1)+'1',name:'Teammate',online:true,dimension:'overworld',position:[55,70,0]},
    ],nextGatherCommand:'/unsafe instruction'
  });
  const event:EventEnvelope={type:'mymc.chat',source:'mymc',senderKey:'server-extension',trigger:'piggyback',
    cursor:11,run:'qa',ts:'2026-12-01T00:00:00Z',origin:'external',text,
    meta:{channel:'system',executionFeedback:{protocol:'execution-feedback-context/v1',kind:'server-message',
      originalSha256:createHash('sha256').update(text).digest('hex')}}};
  const projection=minecraftObservation(packHostEvent(event,'qiandengji'));
  assert.match(projection!.text,/Teammate.*55格/u);
  assert.ok(projection!.text.length<300);
  assert.doesNotMatch(projection!.text,/unsafe|00000000/u);
  for(const bad of [{senderKey:'player'},{text:text.replace('Teammate','Other')},{meta:{channel:'system'}}]){
    assert.doesNotMatch(packHostEvent({...event,...bad},'qiandengji').text,/^\[队伍\]/u);
  }
  assert.equal(event.text,text);
  assert.strictEqual(packHostEvent(event,'none'),event);
});

test('a foreign pack command cannot follow an account across profile switches', t => {
  const host='127.0.0.1', safety={privateMessages:false, commands:{mode:'all',block:['other'],minIntervalMs:2134}};
  const path=setupFile(t, {server:'rpg',servers:{
    rpg:{host,serverPack:'qiandengji'}, plain:{host,safety,serverPack:'none'},
    explicit:{host,safety:{commands:{allow:['mycli']}}}
  }});
  const cfg=(name:string)=>loadConnectionFile(path,name).cfg;
  assert.deepEqual(cfg('plain').serverSafety?.commands,{...safety.commands,block:['other','mycli']});
  assert.equal(cfg('plain').serverSafety?.privateMessages,false);
  assert.ok(!cfg('rpg').serverSafety?.commands?.block?.includes('mycli'));
  assert.ok(!cfg('explicit').serverSafety?.commands?.block?.includes('mycli'));
  const standalone=loadConnectionFile(setupFile(t,{server:'plain',servers:{plain:{host,safety}}}),'plain');
  assert.deepEqual(standalone.cfg.serverSafety?.commands,safety.commands);
});
