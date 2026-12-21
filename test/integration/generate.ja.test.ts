import { describe, test, expect, vi, beforeEach } from 'vitest';
import { generateTextFragment } from '../../src/tools/generate.js';

vi.mock('../../src/lib/fetcher.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/lib/fetcher.js')>();
  return {
    ...actual,
    requestPage: vi.fn(),
    isDisallowedByRobots: vi.fn().mockResolvedValue(false),
  };
});

import { requestPage } from '../../src/lib/fetcher.js';
const mockFetchPage = vi.mocked(requestPage);

function wrapHtml(body: string, lang = 'ja'): string {
  return `<!DOCTYPE html><html lang="${lang}"><head><title>テスト</title></head><body><article>${body}</article></body></html>`;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('generate_text_fragment Japanese integration', () => {
  test('unique Japanese match returns fragment URL', async () => {
    const html = wrapHtml('<p>人工知能技術が急速に発展しており、世界中で注目されています。</p>');
    mockFetchPage.mockResolvedValue({ body: html, headers: new Headers() });

    const result = await generateTextFragment({
      url: 'https://example.jp/article',
      cited_text: '人工知能技術が急速に発展',
      lang: 'ja',
    });

    expect('fragment_url' in result).toBe(true);
    if (!('fragment_url' in result)) return;
    expect(result.fragment_url).toContain('#:~:text=');
    expect(result.detected_lang).toBe('ja');
    expect(result.is_unique).toBe(true);
    expect(result.context_used).toBe(false);
    expect(result.match_count).toBe(1);
  });

  test('auto-detects Japanese from page content', async () => {
    const html = wrapHtml(
      '<p>日本の技術革新は世界をリードしています。特にロボット工学の分野では先進的な研究が行われています。</p>',
    );
    mockFetchPage.mockResolvedValue({ body: html, headers: new Headers() });

    const result = await generateTextFragment({
      url: 'https://example.jp/article',
      cited_text: '技術革新は世界をリード',
      // lang not specified — should auto-detect
    });

    expect('fragment_url' in result).toBe(true);
    if (!('fragment_url' in result)) return;
    expect(result.detected_lang).toBe('ja');
  });

  test('long Japanese text uses start,end format', async () => {
    const longText =
      'この技術は世界中で急速に普及しており様々な分野で活用されている状況が続いています';
    const html = wrapHtml(`<p>${longText}</p>`);
    mockFetchPage.mockResolvedValue({ body: html, headers: new Headers() });

    const result = await generateTextFragment({
      url: 'https://example.jp/article',
      cited_text: longText,
      lang: 'ja',
    });

    expect('fragment_url' in result).toBe(true);
    if (!('fragment_url' in result)) return;
    // start,end format has a comma
    expect(result.fragment_url).toMatch(/#:~:text=[^,]+,[^,]+$/);
  });

  test('full-width alphanumeric normalization matches half-width', async () => {
    const html = wrapHtml('<p>最新のＡＩ技術を活用したシステムが登場しました。</p>');
    mockFetchPage.mockResolvedValue({ body: html, headers: new Headers() });

    const result = await generateTextFragment({
      url: 'https://example.jp/article',
      cited_text: 'AI技術を活用',
      lang: 'ja',
    });

    expect('fragment_url' in result).toBe(true);
    if (!('fragment_url' in result)) return;
    expect(result.match_count).toBeGreaterThanOrEqual(1);
  });

  test('katakana/hiragana normalization matches', async () => {
    const html = wrapHtml('<p>プログラミング学習の重要性が高まっています。</p>');
    mockFetchPage.mockResolvedValue({ body: html, headers: new Headers() });

    const result = await generateTextFragment({
      url: 'https://example.jp/article',
      cited_text: 'ぷろぐらみんぐ学習',
      lang: 'ja',
    });

    expect('fragment_url' in result).toBe(true);
    if (!('fragment_url' in result)) return;
    expect(result.match_count).toBeGreaterThanOrEqual(1);
  });

  test('non-unique Japanese match adds context', async () => {
    const html = wrapHtml(
      '<p>技術の発展により生活が変わった。新しい技術の発展は社会を変えた。</p>',
    );
    mockFetchPage.mockResolvedValue({ body: html, headers: new Headers() });

    const result = await generateTextFragment({
      url: 'https://example.jp/article',
      cited_text: '技術の発展',
      lang: 'ja',
    });

    expect('fragment_url' in result).toBe(true);
    if (!('fragment_url' in result)) return;
    expect(result.is_unique).toBe(false);
    expect(result.match_count).toBe(2);
    expect(result.context_used).toBe(true);
  });

  test('TEXT_TOO_SHORT for text under 4 chars (Japanese threshold)', async () => {
    const html = wrapHtml('<p>技術が発展しています。</p>');
    mockFetchPage.mockResolvedValue({ body: html, headers: new Headers() });

    const result = await generateTextFragment({
      url: 'https://example.jp/article',
      cited_text: '技術',
      lang: 'ja',
    });

    expect('error' in result).toBe(true);
    if (!('error' in result)) return;
    expect(result.error).toBe('TEXT_TOO_SHORT');
  });

  test('NOT_FOUND when cited text is missing from Japanese page', async () => {
    const html = wrapHtml('<p>今日は天気がとても良いです。散歩に出かけましょう。</p>');
    mockFetchPage.mockResolvedValue({ body: html, headers: new Headers() });

    const result = await generateTextFragment({
      url: 'https://example.jp/article',
      cited_text: '人工知能が世界を変える',
      lang: 'ja',
    });

    expect('error' in result).toBe(true);
    if (!('error' in result)) return;
    expect(result.error).toBe('NOT_FOUND');
  });

  test('mixed Japanese/English content detected as Japanese', async () => {
    const html = wrapHtml(
      '<p>最新のMachine Learning技術により、自然言語処理の精度が大幅に向上しました。Deep Learningの応用範囲も広がっています。</p>',
    );
    mockFetchPage.mockResolvedValue({ body: html, headers: new Headers() });

    const result = await generateTextFragment({
      url: 'https://example.jp/article',
      cited_text: '自然言語処理の精度',
    });

    expect('fragment_url' in result).toBe(true);
    if (!('fragment_url' in result)) return;
    expect(result.detected_lang).toBe('ja');
  });
});
