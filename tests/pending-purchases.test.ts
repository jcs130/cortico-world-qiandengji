import { expect, it } from 'vitest';
import { PendingPurchases } from '../integrations/qiandengji/engine/pending-purchases.ts';

const view = { ownerUuid: 'aaaaaaaa-0000-4444-aaaa-aaaaaaaaaaaa', connection: 2, worldKey: 'minecraft:overworld', revision: 1 };
const buy = '/mycli trade shop buy iron_leggings';
const offer = '铁护腿 ×1 / 12金币；购买 /mycli trade shop buy iron_leggings';
const receipt = '【购买成功】铁护腿 ×1；已扣 12 金币，余额 648.0。商品已保存至个人箱待入箱队列；取货 /mycli arena stash page 1。箱满则继续保留，不要重复购买。';

function purchase() {
  const guard = new PendingPurchases();
  guard.feedback(offer, view, 0);
  expect(guard.admit(buy, view, 100)).toBeNull();
  expect(guard.admit(buy, view, 101)).toBeNull();
  guard.feedback(receipt, view, 200);
  return guard;
}

it('only discourages an implicit repeat of the same paid offer and never extends the interval on rejection', () => {
  const guard = purchase();
  expect(guard.admit('/mycli trade shop buy iron_boots', view, 300)).toBeNull();
  expect(guard.admit('/msg Ada ' + buy, view, 400)).toBeNull();
  expect(guard.admit(buy, view, 37_000)).toMatch(/本次未发送.*铁护腿 ×1.*12 金币.*待入箱.*storage.stash/);
  expect(guard.admit(buy + ' 1', view, 38_000)).toBeNull();
  expect(guard.admit(buy + ' 3', view, 39_000)).toBeNull();
  expect(guard.admit(buy, view, 45_200)).toBeNull();
});

it('recognizes withdrawal, not a mere attempt or a failed take', () => {
  const guard = purchase();
  expect(guard.admit('/mycli arena stash take 41', view, 250)).toBeNull();
  guard.feedback('MC_STASH_TAKE slot=41 moved=0 reason=empty', view, 300);
  guard.feedback('MC_STASH_TAKE slot=41 id=minecraft:iron_chestplate moved=1', view, 400);
  expect(guard.admit(buy, view, 500)).not.toBeNull();
  guard.feedback('MC_STASH_TAKE slot=41 id=minecraft:iron_leggings moved=1', view, 600);
  expect(guard.admit(buy, view, 700)).toBeNull();
});

it('follows the server offer key even when it is not a registry item ID', () => {
  const guard = new PendingPurchases();
  const food = '/mycli trade shop buy food';
  guard.feedback('牛排 ×8 / 4金币；购买 ' + food, view, 10);
  guard.admit(food, view, 20);
  guard.feedback(receipt.replace('铁护腿 ×1', '牛排 ×8').replace('12 金币', '4 金币'), view, 30);
  expect(guard.admit(food, view, 50)).toContain('牛排 ×8');
  guard.feedback('MC_STASH_TAKE slot=42 id=minecraft:cooked_beef moved=8', view, 90);
  expect(guard.admit(food, view, 100)).toBeNull();
});

it.each(['quote', 'no list', 'no attempt', 'late', 'expired list', 'ambiguous', 'changed', 'price', 'amount',
  'partial', 'wrong viewer', 'unknown viewer', 'wrong offer'])('fails open for %s', reason => {
  const guard = new PendingPurchases();
  if (reason !== 'no list') guard.feedback(offer, view, 0);
  if (reason === 'ambiguous') guard.feedback(offer + '_other', view, 10);
  const now = reason === 'expired list' ? 121_000 : 20;
  if (reason !== 'no attempt') guard.admit(reason === 'wrong offer' ? buy + '_other' : buy, view, now);
  if (reason === 'changed') guard.feedback(offer.replace('12金币', '11金币'), view, now + 1);
  const line = reason === 'quote' ? '[玩家] ' + receipt : reason === 'amount' ? receipt.replace('×1', '×2')
    : reason === 'price' ? receipt.replace('12 金币', '14 金币') : reason === 'partial' ? receipt.slice(0, 35) : receipt;
  const owner = reason === 'wrong viewer' ? { ...view, ownerUuid: 'bbbbbbbb-0000-4444-bbbb-bbbbbbbbbbbb' }
    : reason === 'unknown viewer' ? undefined : view;
  guard.feedback(line, owner, now + (reason === 'late' ? 5001 : 2));
  expect(guard.admit(buy, view, now + 5200)).toBeNull();
});

it.each([{ connection: 3 }, { revision: 2 }, { worldKey: 'minecraft:other' },
  { ownerUuid: 'bbbbbbbb-0000-4444-bbbb-bbbbbbbbbbbb' }])('clears on scope change %o', change => {
  const guard = purchase();
  expect(guard.admit(buy, { ...view, ...change }, 250)).toBeNull();
  expect(guard.admit(buy, view, 300)).toBeNull();
});
