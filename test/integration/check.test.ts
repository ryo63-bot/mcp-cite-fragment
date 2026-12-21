import { afterEach, test, vi, expect } from 'vitest';
import { checkFragmentUrl } from '../../src/tools/check.js';
import { verifyClaims } from '../../src/tools/verify.js';

afterEach(() => vi.unstubAllGlobals());
const url = 'https://check.example.org/page';
const check = (term: string) => checkFragmentUrl({ fragment_url: url + '#:~:text=' + term });
const html =
  '<html><head></head><body><article><p>The quick brown fox.</p><p>Final conclusion, today.</p></article></body></html>';
test('checks both context terms and end across blocks, with escaped punctuation', async () => {
  vi.stubGlobal('fetch', async () => new Response(html));
  expect(await check('The-,quick,brown,-fox.')).toMatchObject({
    valid: true,
    browser_status: 'not_requested',
  });
  expect(await check('quick,conclusion%2C,-today.')).toMatchObject({ valid: true });
  for (const term of [
    'quick,missing',
    'wrong-,quick',
    'quick,-fox',
    'final,quick',
    '%FF',
    'quick,,fox',
    'fox.%20Final',
  ]) {
    expect((await check(term)).valid, term).toBe(false);
  }
});
test('checks the latest document even if verify has a fresh entry', async () => {
  let current = html;
  vi.stubGlobal(
    'fetch',
    async () => new Response(current, { headers: { 'Cache-Control': 'max-age=50' } }),
  );
  expect((await verifyClaims([{ url, claim: 'quick brown' }])).summary.verified).toBe(1);
  current = html.replace('quick', 'slow');
  expect((await check('quick')).valid).toBe(false);
  expect((await verifyClaims([{ url, claim: 'quick brown' }])).summary.not_found).toBe(1);
});
