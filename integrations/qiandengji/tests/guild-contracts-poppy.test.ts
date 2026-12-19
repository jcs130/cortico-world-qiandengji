import assert from 'node:assert/strict';
import test from 'node:test';
import { GuildContracts, matchingContractSlot, unboundContractTitle } from '../engine/guild-contracts.ts';

test('normalizes legacy 罂粟/罂粟花 contract titles to 虞美人 across journal, notices and board matching', () => {
  const gc = new GuildContracts();
  gc.notice('已接公会委托：采摘8朵虞美人。', 1000, 'u1', 'qdj');
  gc.notice('[委托] 采摘8朵罂粟花（herb_poppy），共1阶段', 1500, 'u1', 'qdj');
  const active = gc.current(2000);
  assert.ok(active);
  assert.deepEqual(active.names, ['采摘8朵虞美人']);

  // Matching works regardless of whether goal still used legacy 罂粟花 or canonical 虞美人:
  assert.ok(gc.match({ text: '完成公会委托「采摘8朵罂粟花」' }, 2000));
  assert.ok(gc.match({ text: '完成公会委托「采摘8朵虞美人」' }, 2000));

  const titleFromLegacy = unboundContractTitle({ text: '委托「采摘8朵罂粟花」' });
  assert.equal(titleFromLegacy, '采摘8朵虞美人');

  const slotMatch = matchingContractSlot(
    { slot: 2, text: '委托「采摘8朵罂粟花」' } as any,
    [
      {
        slot: 1,
        text: '完成公会委托「采摘8朵虞美人」',
        target: 'contract:herb_poppy',
        evidenceScope: 'contract:herb_poppy:r1',
      },
      { slot: 2, text: '委托「采摘8朵罂粟花」' },
    ] as any,
  );
  assert.equal(slotMatch?.slot, 1);
});
