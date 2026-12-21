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

function wrapHtml(body: string): string {
  return `<!DOCTYPE html><html lang="en"><head><title>Test</title></head><body><article>${body}</article></body></html>`;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('generate_text_fragment English integration', () => {
  test('unique match returns fragment URL without context', async () => {
    const html = wrapHtml('<p>The quick brown fox jumps over the lazy dog.</p>');
    mockFetchPage.mockResolvedValue({ body: html, headers: new Headers() });

    const result = await generateTextFragment({
      url: 'https://example.com/article',
      cited_text: 'quick brown fox',
    });

    expect('fragment_url' in result).toBe(true);
    if (!('fragment_url' in result)) return;
    expect(result.fragment_url).toContain('#:~:text=');
    expect(result.fragment_url).toContain('quick');
    expect(result.detected_lang).toBe('en');
    expect(result.is_unique).toBe(true);
    expect(result.context_used).toBe(false);
    expect(result.match_count).toBe(1);
  });

  test('non-unique match adds context prefix/suffix', async () => {
    const html = wrapHtml('<p>The first brown fox jumped. Then the second brown fox ran.</p>');
    mockFetchPage.mockResolvedValue({ body: html, headers: new Headers() });

    const result = await generateTextFragment({
      url: 'https://example.com/article',
      cited_text: 'brown fox',
    });

    expect('fragment_url' in result).toBe(true);
    if (!('fragment_url' in result)) return;
    expect(result.is_unique).toBe(false);
    expect(result.match_count).toBe(2);
    // context should be used for disambiguation
    expect(result.context_used).toBe(true);
    expect(result.fragment_url).toMatch(/-,|,-/);
  });

  test('dash in cited text is percent-encoded', async () => {
    const html = wrapHtml('<p>This is a well-known fact about state-of-the-art technology.</p>');
    mockFetchPage.mockResolvedValue({ body: html, headers: new Headers() });

    const result = await generateTextFragment({
      url: 'https://example.com/article',
      cited_text: 'well-known fact',
    });

    expect('fragment_url' in result).toBe(true);
    if (!('fragment_url' in result)) return;
    expect(result.fragment_url).toContain('%2D');
    expect(result.fragment_url).not.toMatch(/#:~:text=.*[^%]-.*/);
  });

  test('long text uses start,end format', async () => {
    const longText =
      'The rapid advancement of artificial intelligence technology has transformed the way we work and communicate across all industries';
    const html = wrapHtml(`<p>${longText}</p>`);
    mockFetchPage.mockResolvedValue({ body: html, headers: new Headers() });

    const result = await generateTextFragment({
      url: 'https://example.com/article',
      cited_text: longText,
    });

    expect('fragment_url' in result).toBe(true);
    if (!('fragment_url' in result)) return;
    // start,end format contains comma between encoded parts
    expect(result.fragment_url).toMatch(/#:~:text=[^,]+,[^,]+$/);
  });

  test('NOT_FOUND when cited text is missing', async () => {
    const html = wrapHtml('<p>This page has completely different content.</p>');
    mockFetchPage.mockResolvedValue({ body: html, headers: new Headers() });

    const result = await generateTextFragment({
      url: 'https://example.com/article',
      cited_text: 'nonexistent text that does not appear',
    });

    expect('error' in result).toBe(true);
    if (!('error' in result)) return;
    expect(result.error).toBe('NOT_FOUND');
    expect(result.suggestion).toBeDefined();
  });

  test('INVALID_URL for http URLs', async () => {
    const result = await generateTextFragment({
      url: 'http://example.com/article',
      cited_text: 'some text here',
    });

    expect('error' in result).toBe(true);
    if (!('error' in result)) return;
    expect(result.error).toBe('INVALID_URL');
  });

  test('TEXT_TOO_SHORT for very short cited text', async () => {
    const html = wrapHtml('<p>Hello world</p>');
    mockFetchPage.mockResolvedValue({ body: html, headers: new Headers() });

    const result = await generateTextFragment({
      url: 'https://example.com/article',
      cited_text: 'Hi',
      lang: 'en',
    });

    expect('error' in result).toBe(true);
    if (!('error' in result)) return;
    expect(result.error).toBe('TEXT_TOO_SHORT');
  });

  test('FETCH_FAILED when page cannot be fetched', async () => {
    mockFetchPage.mockRejectedValue(new Error('HTTP 403 Forbidden'));

    const result = await generateTextFragment({
      url: 'https://example.com/protected',
      cited_text: 'some content here',
    });

    expect('error' in result).toBe(true);
    if (!('error' in result)) return;
    expect(result.error).toBe('FETCH_FAILED');
  });

  test('case-insensitive matching for English', async () => {
    const html = wrapHtml('<p>Machine Learning is transforming industries worldwide.</p>');
    mockFetchPage.mockResolvedValue({ body: html, headers: new Headers() });

    const result = await generateTextFragment({
      url: 'https://example.com/article',
      cited_text: 'machine learning is transforming',
    });

    expect('fragment_url' in result).toBe(true);
    if (!('fragment_url' in result)) return;
    expect(result.match_count).toBeGreaterThanOrEqual(1);
  });
});
