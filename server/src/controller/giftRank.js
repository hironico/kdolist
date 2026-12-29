const getNextGiftRank = (gifts) => gifts.reduce(
  (nextRank, gift) => Number.isInteger(gift.rank) ? Math.max(nextRank, gift.rank + 1) : nextRank,
  0,
);

/**
 * Returns the rank updates for the requested complete order, or null when the
 * request does not contain exactly every gift of the list once.
 */
const buildGiftRankUpdates = (gifts, orderedGiftIds) => {
  if (!Array.isArray(orderedGiftIds) || orderedGiftIds.length !== gifts.length) return null;

  const giftIds = new Set(gifts.map(gift => gift.id));
  const requestedIds = new Set(orderedGiftIds);
  if (requestedIds.size !== orderedGiftIds.length) return null;
  if (orderedGiftIds.some(id => typeof id !== 'string' || !giftIds.has(id))) return null;

  return orderedGiftIds.map((id, rank) => ({ id, rank }));
};

module.exports = { getNextGiftRank, buildGiftRankUpdates };
