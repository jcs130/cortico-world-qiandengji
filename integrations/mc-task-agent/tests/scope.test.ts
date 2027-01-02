import assert from 'node:assert/strict';
import test from 'node:test';
import { currentHandoff, unreadyHandoff, handoffProposal, minecraftScope, observedScope, sameGeneration, scopePrefix, withScopePrefix } from '../src/scope.ts';

test('same player name, coordinates and level key do not merge different configured servers', () => {
  const account = { auth: 'offline', username: 'SameName', port: 25565 };
  const a = minecraftScope({ ...account, activeServer: 'tig', host: 'one.test' }, 'TIG');
  const b = minecraftScope({ ...account, activeServer: 'qiandengji', host: 'two.test' }, '千灯纪');
  const delivery = { key: 'minecraft:overworld', source: 'vanilla-login', position: [0, 64, 0] };
  assert.notEqual(a.scope, b.scope);
  assert.equal(observedScope(a, null, delivery).world, observedScope(b, null, delivery).world);
  assert.notEqual(scopePrefix(observedScope(a, null, delivery)), scopePrefix(observedScope(b, null, delivery)));
  assert.ok(!JSON.stringify(a).includes('one.test') && !JSON.stringify(a).includes(account.username));
  assert.equal(minecraftScope({ ...account, activeServer: 'tig', host: 'ONE.test' }, '新名字').scope, a.scope);
});

test('world and realm stay absent until the SDK attests them', () => {
  const scope = minecraftScope({ activeServer: 'tig', host: 'one.test', port: 25565, username: 'SameName' }, '');
  const current = { ...scope };
  assert.equal(current.scopeLabel, 'tig');
  assert.deepEqual(observedScope(scope, null, { key: 'minecraft:overworld', source: 'unknown' }), scope);
  assert.equal(observedScope(scope, null, { key: 'minecraft:overworld', source: 'vanilla-respawn' }).world, 'minecraft:overworld');
  assert.equal(observedScope(scope, null, { key: null, source: 'vanilla-login' }).world, undefined);
});

test('an acknowledgement delayed across a body generation or run stays stale', async () => {
  let live = { run: 'body-run-a', generation: 9 };
  const atSubmission = live;
  let accept!: () => void;
  const delayed = new Promise<void>(resolve => { accept = resolve; });
  const acknowledged = delayed.then(() => sameGeneration(atSubmission, live));
  live = { run: 'body-run-a', generation: 10 };
  accept();
  assert.equal(await acknowledged, false);
  assert.equal(sameGeneration(atSubmission, { run: 'body-run-b', generation: 9 }), false);
  assert.equal(sameGeneration(atSubmission, { ...atSubmission }), true);
});

test('withScopePrefix avoids duplicating a leading [Minecraft] tag', () => {
  const scope = observedScope(
    minecraftScope({ activeServer: 'tig', host: 'one.test', port: 25565, username: 'Cormy' }, 'TIG 小鱼服'),
    null,
    { key: 'minecraft:overworld', source: 'vanilla-login' },
  );
  assert.equal(
    withScopePrefix(scope, '[Minecraft] 【状态快照】生命 20/20'),
    '[Minecraft · TIG 小鱼服 · minecraft:overworld] 【状态快照】生命 20/20',
  );
  assert.equal(
    withScopePrefix(scope, '[Minecraft]'),
    '[Minecraft · TIG 小鱼服 · minecraft:overworld]',
  );
  assert.equal(
    withScopePrefix(scope, '普通文本保留'),
    '[Minecraft · TIG 小鱼服 · minecraft:overworld] 普通文本保留',
  );
});

import { switchReceipt } from '../src/scope.ts';
test('switches end dispatch on the old tool set; a failed reconnect never confirms rollback',()=>{
  const arrival={id:'to',label:'Next'};
  for(const ready of [true,false]){
    const out=switchReceipt('First','from',arrival,'to',ready,null);
    assert.equal(out.terminalNoRetry,true);
    assert.match(out.text,ready?/已就绪/:/等待登录/);
    assert.ok(!out.text.includes('mc_memory'));
    const rb=switchReceipt('First','from',arrival,'from',ready,Error('test'));
    assert.equal(rb.failed,true);
    assert.equal(rb.text.includes('已重新连上'),ready);
    assert.ok(!switchReceipt('First','from',arrival,undefined,ready,Error('test')).text.includes('已重新连上'));
  }
});

test('a verified public proposal and the privacy cue coexist only in a fresh same-world handoff',()=>{
  const scope={scope:'mc:here',scopeLabel:'Here',world:'minecraft:overworld'};
  const now=1_800_000_000_000;
  const p={worldKey:scope.world,at:now-44_000,line:'测试向导 提过“一起找山脊登高”'};
  const read=(extra={})=>handoffProposal({publicPeerProposal:{...p,...extra}} as unknown as Parameters<typeof handoffProposal>[0],scope,now);
  const line=read();
  assert.match(line!,/未确认.*一起找山脊登高/u);
  const exchange={line:'测试向导 提过“我继续找村庄”',reply:'我先备料'};
  assert.match(read(exchange)!,/未确认.*我继续找村庄.*我发过“我先备料”/u);
  for(const reply of ['我先备料 /run','我先备料？','已经完成','我先备料。',false])
    assert.equal(read({...exchange,reply}),undefined);
  assert.equal(read({...exchange,worldKey:'other'}),undefined);
  const card=currentHandoff(scope,{commitments:'只在原私聊核对'},undefined,undefined,line);
  assert.deepEqual(card.pending,[line,'只在原私聊核对']);
  assert.deepEqual(currentHandoff(scope,null,undefined,undefined,line).pending,[]);
  for(const extra of [{at:now+1},{at:now-300_000},{line:p.line+' /trade'},{worldKey:'minecraft:other'}])
    assert.equal(read(extra),undefined);
});

test('only confirmed connection waits signal idle backoff and carry no old work', () => {
  const empty = currentHandoff(undefined, null);
  for (const phase of ['connecting','retrying']) {
    assert.deepEqual(unreadyHandoff({ phase, ready:false }), { ...empty, connectionPending:true });
    assert.deepEqual(unreadyHandoff({ phase, ready:true }), empty);
  }
  for (const phase of ['offline','failed','ready']) {
    assert.deepEqual(unreadyHandoff({ phase, ready:false }), empty);
  }
  assert.deepEqual(unreadyHandoff(), empty);
  assert.deepEqual(unreadyHandoff(null), empty);
  assert.equal('connectionPending' in currentHandoff(minecraftScope({host:'plain.test',port:25565,username:'Player'},'Base'), null), false);
});
