import { describe, test, expect } from 'vitest';
import { detectLanguage } from '../../src/lib/detector.js';

describe('detectLanguage', () => {
  test('日本語テキストを検出', () =>
    expect(detectLanguage('人工知能技術が急速に発展している')).toBe('ja'));

  test('英語テキストを検出', () =>
    expect(detectLanguage('The quick brown fox jumps over the lazy dog')).toBe('en'));

  test('日英混在で日本語文字が10%超 → ja', () =>
    expect(detectLanguage('AIは人工知能の略称です')).toBe('ja'));

  test('空文字列 → unknown', () =>
    expect(detectLanguage('')).toBe('unknown'));

  test('数字のみ → unknown', () =>
    expect(detectLanguage('12345')).toBe('unknown'));
});
