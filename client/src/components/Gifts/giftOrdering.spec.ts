import { describe, expect, test } from 'vitest';
import { Gift } from '@/LoginContext';
import { reorderGifts, sortGifts } from './giftOrdering';

const makeGift = (id: string, rank: number, overrides: Partial<Gift> = {}): Gift => ({
  id,
  name: id,
  rank,
  createdAt: new Date(0),
  updatedAt: new Date(0),
  selectedById: null,
  selectedAt: null,
  links: [],
  images: [],
  ...overrides,
});

describe('sortGifts', () => {
  test('sorts favorites, available gifts and reserved gifts by rank', () => {
    const gifts = [
      makeGift('reserved-1', 0, { selectedById: 'user' }),
      makeGift('available-2', 2),
      makeGift('favorite-2', 2, { isFavorite: true }),
      makeGift('available-1', 1),
      makeGift('favorite-1', 1, { isFavorite: true, selectedById: 'user' }),
    ];

    expect(sortGifts(gifts).map(gift => gift.id)).toEqual([
      'favorite-1',
      'favorite-2',
      'available-1',
      'available-2',
      'reserved-1',
    ]);
    expect(gifts[0].id).toBe('reserved-1');
  });

  test('uses the id as a deterministic tie breaker', () => {
    const gifts = [makeGift('b', 0), makeGift('a', 0)];
    expect(sortGifts(gifts).map(gift => gift.id)).toEqual(['a', 'b']);
  });
});

describe('reorderGifts', () => {
  const gifts = () => [
    makeGift('favorite', 0, { isFavorite: true }),
    makeGift('available-1', 1),
    makeGift('available-2', 2),
    makeGift('available-3', 3),
    makeGift('reserved', 4, { selectedById: 'user' }),
  ];

  test('moves a gift vertically and normalizes every rank', () => {
    const reordered = reorderGifts(gifts(), 'available-1', 'available-3');

    expect(reordered?.map(gift => gift.id)).toEqual([
      'favorite',
      'available-2',
      'available-3',
      'available-1',
      'reserved',
    ]);
    expect(reordered?.map(gift => gift.rank)).toEqual([0, 1, 2, 3, 4]);
  });

  test('also supports moving a gift upwards', () => {
    const reordered = reorderGifts(gifts(), 'available-3', 'available-1');
    expect(reordered?.map(gift => gift.id)).toEqual([
      'favorite',
      'available-3',
      'available-1',
      'available-2',
      'reserved',
    ]);
  });

  test('does not change category or accept unknown targets', () => {
    expect(reorderGifts(gifts(), 'available-1', 'reserved')).toBeNull();
    expect(reorderGifts(gifts(), 'favorite', 'available-1')).toBeNull();
    expect(reorderGifts(gifts(), 'available-1', 'missing')).toBeNull();
    expect(reorderGifts(gifts(), 'available-1', 'available-1')).toBeNull();
  });
});
