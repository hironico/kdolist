const test = require('node:test');
const assert = require('node:assert');

const { getNextGiftRank, buildGiftRankUpdates } = require('./giftRank');

const gifts = () => [{ id: 'a', rank: 0 }, { id: 'b', rank: 4 }, { id: 'c', rank: 2 }];

test('a new gift is appended after the highest existing rank', () => {
  assert.strictEqual(getNextGiftRank([]), 0);
  assert.strictEqual(getNextGiftRank(gifts()), 5);
  assert.strictEqual(getNextGiftRank([{ rank: null }, { rank: 1 }]), 2);
});

test('a complete order produces consecutive ranks', () => {
  assert.deepStrictEqual(
    buildGiftRankUpdates(gifts(), ['c', 'a', 'b']),
    [{ id: 'c', rank: 0 }, { id: 'a', rank: 1 }, { id: 'b', rank: 2 }],
  );
});

test('an empty list accepts an empty order', () => {
  assert.deepStrictEqual(buildGiftRankUpdates([], []), []);
});

test('incomplete, duplicated, unknown and malformed orders are rejected', () => {
  assert.strictEqual(buildGiftRankUpdates(gifts(), ['a', 'b']), null);
  assert.strictEqual(buildGiftRankUpdates(gifts(), ['a', 'a', 'b']), null);
  assert.strictEqual(buildGiftRankUpdates(gifts(), ['a', 'b', 'unknown']), null);
  assert.strictEqual(buildGiftRankUpdates(gifts(), ['a', 'b', 3]), null);
  assert.strictEqual(buildGiftRankUpdates(gifts(), null), null);
});
