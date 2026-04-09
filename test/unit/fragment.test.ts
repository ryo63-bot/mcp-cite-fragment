import { describe, test, expect } from 'vitest';
import { buildFragment, encodeFragmentTerm } from '../../src/lib/fragment.js';

describe('encodeFragmentTerm', () => {
  test('スペースをエンコード', () =>
    expect(encodeFragmentTerm('quick brown')).toBe('quick%20brown'));

  test('ダッシュをエンコード', () =>
    expect(encodeFragmentTerm('well-known')).toBe('well%2Dknown'));

  test('日本語をエンコード', () => {
    const encoded = encodeFragmentTerm('人工知能');
    expect(encoded).toBe('%E4%BA%BA%E5%B7%A5%E7%9F%A5%E8%83%BD');
  });
});

describe('buildFragment', () => {
  test('EN unique', () =>
    expect(
      buildFragment({
        citedText: 'quick brown fox',
        lang: 'en',
        isUnique: true,
        contextBefore: '',
        contextAfter: '',
      }),
    ).toBe('#:~:text=quick%20brown%20fox'));

  test('EN with context', () =>
    expect(
      buildFragment({
        citedText: 'brown',
        lang: 'en',
        isUnique: false,
        contextBefore: 'the quick',
        contextAfter: 'fox jumps',
      }),
    ).toBe('#:~:text=the%20quick-,brown,-fox%20jumps'));

  test('EN dash escaped', () =>
    expect(
      buildFragment({
        citedText: 'well-known',
        lang: 'en',
        isUnique: true,
        contextBefore: '',
        contextAfter: '',
      }),
    ).toBe('#:~:text=well%2Dknown'));

  test('JA unique', () =>
    expect(
      buildFragment({
        citedText: '人工知能',
        lang: 'ja',
        isUnique: true,
        contextBefore: '',
        contextAfter: '',
      }),
    ).toBe('#:~:text=%E4%BA%BA%E5%B7%A5%E7%9F%A5%E8%83%BD'));

  test('JA long text uses start,end', () => {
    const longText = 'この技術は世界中で急速に普及しており様々な分野で活用されている';
    const frag = buildFragment({
      citedText: longText,
      lang: 'ja',
      isUnique: true,
      contextBefore: '',
      contextAfter: '',
    });
    expect(frag).toContain(',');
  });
});
