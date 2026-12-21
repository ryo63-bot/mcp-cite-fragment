import { expect, test } from 'vitest';
import { prepareMatcher } from '../../src/lib/matcher.js';

test('maps both boundaries through collapsed whitespace and Unicode expansion', () => {
  const text = '  😀 İ   Quick\n  FOX! quick fox  ';
  const search = prepareMatcher(text, 'en');
  const { positions, ends } = search('quick fox');
  expect(positions.map((p, i) => text.slice(p, ends[i]))).toEqual(['Quick\n  FOX', 'quick fox']);
  expect(search('i\u0307').ends[0]).toBe(text.indexOf('İ') + 1);
  expect(search('  ').matchCount).toBe(0);
});

test('restores Japanese source characters and preserves overlapping hits', () => {
  const text = '冒頭   説明。😀ＡＢＣ　\nｶﾀカナです';
  const match = prepareMatcher(text, 'ja')('abc かたかな');
  expect(text.slice(match.positions[0], match.ends[0])).toBe('ＡＢＣ　\nｶﾀカナ');
  expect(prepareMatcher('aaaa', 'en')('aaa').positions).toEqual([0, 1]);
});
