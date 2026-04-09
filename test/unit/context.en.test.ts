import { describe, test, expect } from 'vitest';
import { getContextEn } from '../../src/lib/context/english.js';

describe('getContextEn', () => {
  test('3語抽出（after）', () =>
    expect(getContextEn('the quick brown fox', 'after', 3)).toBe('the quick brown'));

  test('3語抽出（before）', () =>
    expect(getContextEn('the quick brown fox', 'before', 3)).toBe('quick brown fox'));

  test('単語数が足りない場合', () =>
    expect(getContextEn('only two', 'after', 3)).toBe('only two'));
});
