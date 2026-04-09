import { describe, test, expect } from 'vitest';
import { normalizeJapanese } from '../../src/lib/normalizer/japanese.js';

describe('normalizeJapanese', () => {
  test('全角英字 → 半角小文字', () =>
    expect(normalizeJapanese('ＡＩ技術')).toBe('ai技術'));

  test('カタカナ → ひらがな', () =>
    expect(normalizeJapanese('アイ技術')).toBe('あい技術'));

  test('半角カナ → ひらがな', () =>
    expect(normalizeJapanese('ｱｲ技術')).toBe('あい技術'));

  test('全角スペース → 半角', () =>
    expect(normalizeJapanese('AI\u3000技術')).toBe('ai 技術'));

  test('混在パターン', () =>
    expect(normalizeJapanese('ＡＩがアイを学ぶ')).toBe('aiがあいを学ぶ'));
});
