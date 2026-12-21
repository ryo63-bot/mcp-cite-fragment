import { PDFDocument } from 'pdf-lib';
import { afterEach, expect, test, vi } from 'vitest';
import { verifyClaims } from '../../src/tools/verify.js';
import { generateTextFragment } from '../../src/tools/generate.js';
import * as matcher from '../../src/lib/matcher.js';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const html =
  '<html><head></head><body><article><p>Start   here. Quick   brown fox.</p></article></body></html>';
const input = (url: string) => ({ url, claim: 'quick brown', lang: 'en' as const });

function mockNetwork(body: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const request = vi.fn(body);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) =>
      url.endsWith('/robots.txt')
        ? new Response('User-agent: *\nDisallow: /deny')
        : request(url, init),
    ),
  );
  return request;
}

test('limits parallel jobs, shares robots and restores input order', async () => {
  let active = 0;
  let peak = 0;
  let same = 0;
  let samePeak = 0;
  mockNetwork(async (url) => {
    const local = url.startsWith('https://one/');
    if (local) samePeak = Math.max(samePeak, ++same);
    peak = Math.max(peak, ++active);
    await new Promise((resolve) => setTimeout(resolve, local ? 10 : 1));
    if (local) same--;
    active--;
    return new Response(html);
  });
  const claims = ['one/deny', 'one/b', 'one/c', 'two/a', 'three/a'].map((path) =>
    input('https://' + path),
  );
  const { results } = await verifyClaims(claims);
  expect(peak).toBe(4);
  expect(samePeak).toBe(2);
  expect(results.map((r) => r.url)).toEqual(claims.map((c) => c.url));
  expect(results.filter((r) => r.robots_warning).map((r) => r.url)).toEqual(['https://one/deny']);
  expect(
    vi.mocked(fetch).mock.calls.filter(([url]) => url === 'https://one/robots.txt'),
  ).toHaveLength(1);
});

test('shares failures within a batch and retries next time', async () => {
  const request = mockNetwork(() => new Response(html));
  request.mockImplementationOnce(() => new Response('', { status: 503 }));
  const item = input('https://retry/a');
  expect((await verifyClaims(Array(5).fill(item))).summary.fetch_failed).toBe(5);
  expect((await verifyClaims([item])).summary.verified).toBe(1);
  expect(request).toHaveBeenCalledTimes(2);
});

test('shares normalized text per language across fragments and fresh cache hits', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  const prepare = vi.spyOn(matcher, 'prepareMatcher');
  const request = mockNetwork(
    () => new Response(html, { headers: { 'Cache-Control': 'max-age=600' } }),
  );
  const item = input('https://fresh/a');
  const { results } = await verifyClaims([item, input(item.url + '#old'), { ...item, lang: 'ja' }]);
  expect(results[1]).toMatchObject({
    matched_text: 'Quick   brown',
    fragment_url: item.url + '#:~:text=Quick%20brown',
  });
  await verifyClaims([item]);
  expect(prepare).toHaveBeenCalledTimes(2);
  expect(request).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(61_000);
  await verifyClaims([item]);
  expect(request).toHaveBeenCalledTimes(2);
});

test('revalidates ETags, replaces changed text and respects no-store', async () => {
  const item = input('https://etag/a');
  const request = mockNetwork(() => new Response(html));
  request
    .mockImplementationOnce(() => new Response(html, { headers: { ETag: '"1"' } }))
    .mockImplementationOnce(() => new Response(null, { status: 304 }))
    .mockImplementationOnce(
      () =>
        new Response(html.replace('Quick', 'Slow'), {
          headers: { 'Cache-Control': 'no-store, max-age=60', ETag: '"2"' },
        }),
    );
  for (const verified of [1, 1, 0, 1]) {
    expect((await verifyClaims([item])).summary.verified).toBe(verified);
  }
  expect(request.mock.calls[1][1].headers).toMatchObject({ 'If-None-Match': '"1"' });
  expect(request.mock.calls[3][1].headers).not.toHaveProperty('If-None-Match');
});

test('locates PDF hits and cross-page citations from one full-text search per claim', async () => {
  const pdf = await PDFDocument.create();
  for (const text of ['cover', 'Quick brown', 'fox jumps']) {
    pdf.addPage().drawText(text);
  }
  const bytes = await pdf.save();
  mockNetwork(() => new Response(new Uint8Array(bytes)));
  const item = input('https://pdf/file.pdf');
  const { results } = await verifyClaims([item, { ...item, claim: 'fox jumps' }]);
  expect(results[0]).toMatchObject({ page_number: 2, matched_text: 'Quick brown' });
  expect(results[1].page_number).toBe(3);
  expect(await generateTextFragment({ url: item.url, cited_text: 'brown fox' })).toMatchObject({
    page_number: 2,
    end_page_number: 3,
    matched_text: 'brown\nfox',
    fragment_url: item.url + '#page=2',
  });
});

test('resolves a quote separately from the claim and shares the snapshot with generate', async () => {
  const url = 'https://reuse/a';
  const request = mockNetwork(
    () => new Response(html, { headers: { 'Cache-Control': 'max-age=60' } }),
  );
  const {
    results: [result],
  } = await verifyClaims([{ url, claim: 'Summary of article', quote: 'quick brown' }]);
  expect(result).toMatchObject({
    status: 'verified',
    matched_text: 'Quick   brown',
    source_origin: 'remote',
  });
  expect(
    await generateTextFragment({
      url,
      cited_text: 'quick brown',
      source_version: result.source_version,
      start_index: result.start_index,
      end_index: result.end_index,
    }),
  ).toMatchObject({ hint_used: true });
  expect(request).toHaveBeenCalledTimes(1);
});

test('uses supplied text without fetching or poisoning remote cache and rejects ambiguous stale hints', async () => {
  const request = mockNetwork(() => new Response(html));
  const source_text = 'First cited phrase here. Second cited phrase there.';
  const data = {
    url: 'https://provided/a',
    source_text,
    cited_text: 'cited phrase',
    start_index: source_text.lastIndexOf('cited phrase'),
  };
  expect(await generateTextFragment(data)).toMatchObject({
    source_origin: 'provided',
    hint_used: true,
    start_index: data.start_index,
  });
  expect(await generateTextFragment({ ...data, source_version: 'stale' })).toMatchObject({
    error: 'AMBIGUOUS',
  });
  expect(
    await generateTextFragment({
      url: data.url + '.pdf',
      source_pages: ['cited phrase', 'cited phrase'],
      page_hint: 2,
      cited_text: 'cited phrase',
    }),
  ).toMatchObject({ page_number: 2, hint_used: true, source_origin: 'provided' });
  expect(request).not.toHaveBeenCalled();
  expect((await verifyClaims([input(data.url)])).summary.verified).toBe(1);
});

test('shares a pending fetch across callers and avoids caching private content', async () => {
  const item = input('https://pending/a');
  const request = mockNetwork(async () => {
    await new Promise((resolve) => setTimeout(resolve, 10));
    return new Response(html, { headers: { 'Cache-Control': 'private, max-age=60' } });
  });
  await Promise.all([
    verifyClaims([item]),
    generateTextFragment({ url: item.url, cited_text: item.claim }),
  ]);
  expect(request).toHaveBeenCalledTimes(1);
  await verifyClaims([item]);
  expect(request).toHaveBeenCalledTimes(2);
});
