/**
 * Search in the conversation with Shopia: case and accent insensitive, all the
 * words of the query must be found (in any order).
 */

const COMBINING_MARKS = /[\u0300-\u036f]/g;

/**
 * Lower case text without accents, and for each character of the folded text
 * the start / end index of the original character (the folded text can be
 * longer or shorter than the original, so the indexes are mapped).
 */
export const fold = (text: string): { folded: string; starts: number[]; ends: number[] } => {
  let folded = '';
  const starts: number[] = [];
  const ends: number[] = [];
  let index = 0;
  for (const char of text) {
    const part = char.normalize('NFD').replace(COMBINING_MARKS, '').toLowerCase();
    for (let k = 0; k < part.length; k++) {
      starts.push(index);
      ends.push(index + char.length);
    }
    folded += part;
    index += char.length;
  }
  return { folded, starts, ends };
};

/** The words of a query, folded (empty when the query is blank). */
export const searchTerms = (query: string): string[] =>
  fold(query).folded.split(/\s+/).filter(Boolean);

/** True when all the terms are in the text (no terms: everything matches). */
export const matchesTerms = (text: string, terms: string[]): boolean => {
  if (terms.length === 0) return true;
  const { folded } = fold(text);
  return terms.every((term) => folded.includes(term));
};

/** Sorted, non overlapping [start, end) ranges of the text where a term is found. */
export const findMatches = (text: string, terms: string[]): Array<[number, number]> => {
  if (terms.length === 0 || !text) return [];
  const { folded, starts, ends } = fold(text);
  const ranges: Array<[number, number]> = [];
  for (const term of terms) {
    let from = 0;
    for (;;) {
      const at = folded.indexOf(term, from);
      if (at === -1) break;
      ranges.push([starts[at], ends[at + term.length - 1]]);
      from = at + term.length;
    }
  }
  ranges.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const merged: Array<[number, number]> = [];
  for (const range of ranges) {
    const last = merged[merged.length - 1];
    if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
    else merged.push([range[0], range[1]]);
  }
  return merged;
};
