import { arrayMove } from '@dnd-kit/sortable';
import { Gift } from '@/LoginContext';

export const giftCategory = (gift: Gift): number => {
  if (gift.isFavorite) return 0;
  return gift.selectedById == null ? 1 : 2;
};

export const sortGifts = (gifts: Gift[]): Gift[] => [...gifts].sort((a, b) => {
  const categoryDifference = giftCategory(a) - giftCategory(b);
  if (categoryDifference !== 0) return categoryDifference;
  return a.rank - b.rank || a.id.localeCompare(b.id);
});

/** Reorder within one category and normalize all ranks to their display index. */
export const reorderGifts = (gifts: Gift[], activeId: string, overId: string): Gift[] | null => {
  if (activeId === overId) return null;

  const orderedGifts = sortGifts(gifts);
  const activeIndex = orderedGifts.findIndex(gift => gift.id === activeId);
  const overIndex = orderedGifts.findIndex(gift => gift.id === overId);
  if (activeIndex < 0 || overIndex < 0) return null;

  if (giftCategory(orderedGifts[activeIndex]) !== giftCategory(orderedGifts[overIndex])) {
    return null;
  }

  return arrayMove(orderedGifts, activeIndex, overIndex)
    .map((gift, rank) => ({ ...gift, rank }));
};
