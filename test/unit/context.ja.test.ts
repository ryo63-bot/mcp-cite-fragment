import { describe, test, expect } from 'vitest';
import { getContextJa } from '../../src/lib/context/japanese.js';

describe('getContextJa', () => {
  test('通常の文から形態素を抽出', () => {
    const result = getContextJa('人工知能技術が急速に発展して', 'after', 6);
    expect(result.length).toBeGreaterThan(0);
  });

  test('before方向の抽出', () => {
    const result = getContextJa('人工知能技術が急速に発展して', 'before', 3);
    expect(result.length).toBeGreaterThan(0);
  });

  test('空文字列の場合', () => {
    expect(getContextJa('', 'after', 6)).toBe('');
  });
});
