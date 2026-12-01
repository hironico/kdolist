import { describe, expect, test } from 'vitest';

import { findMatches, fold, matchesTerms, searchTerms } from './search';

describe('searchTerms', () => {
  test('folds case and accents, splits on spaces', () => {
    expect(searchTerms('  Idée  CADEAU ')).toEqual(['idee', 'cadeau']);
    expect(searchTerms('   ')).toEqual([]);
  });
});

describe('matchesTerms', () => {
  test('ignores case and accents', () => {
    expect(matchesTerms("Une IDÉE d'été", searchTerms('idee ete'))).toBe(true);
  });

  test('all the words must be found, in any order', () => {
    expect(matchesTerms('un livre de cuisine', searchTerms('cuisine livre'))).toBe(true);
    expect(matchesTerms('un livre de cuisine', searchTerms('livre jardin'))).toBe(false);
  });

  test('no terms: everything matches', () => {
    expect(matchesTerms('texte', [])).toBe(true);
  });
});

describe('findMatches', () => {
  test('ranges are in the original text, whatever the accents and the case', () => {
    const original = 'Une Idée à ÉTÉ';
    const ranges = findMatches(original, searchTerms('idee ete'));
    expect(ranges.map(([start, end]) => original.slice(start, end))).toEqual(['Idée', 'ÉTÉ']);
  });

  test('overlapping and adjacent matches are merged', () => {
    const original = 'abcdef';
    const ranges = findMatches(original, searchTerms('abc cde'));
    expect(ranges).toEqual([[0, 5]]);
  });

  test('every occurrence is found', () => {
    const ranges = findMatches('lego et Lego et LEGO', searchTerms('lego'));
    expect(ranges).toHaveLength(3);
  });

  test('no match, no terms, empty text', () => {
    expect(findMatches('abc', searchTerms('xyz'))).toEqual([]);
    expect(findMatches('abc', [])).toEqual([]);
    expect(findMatches('', searchTerms('a'))).toEqual([]);
  });
});

describe('fold', () => {
  test('keeps the same length for accented letters', () => {
    expect(fold('Éé').folded).toBe('ee');
    expect(fold('Éé').starts).toEqual([0, 1]);
  });
});
