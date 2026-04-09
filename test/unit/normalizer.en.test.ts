import { describe, test, expect } from 'vitest';
import { normalizeEnglish } from '../../src/lib/normalizer/english.js';

describe('normalizeEnglish', () => {
  test('大文字 → 小文字', () =>
    expect(normalizeEnglish('The Quick Brown')).toBe('the quick brown'));

  test('連続空白の正規化', () =>
    expect(normalizeEnglish('foo   bar')).toBe('foo bar'));

  test('ダッシュは保持', () =>
    expect(normalizeEnglish('well-known')).toBe('well-known'));

  test('前後の空白を除去', () =>
    expect(normalizeEnglish('  hello world  ')).toBe('hello world'));
});
