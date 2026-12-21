// npm run build && node docs/bench.mjs
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { verifyClaims } from '../dist/tools/verify.js';
import { findMatches, prepareMatcher } from '../dist/lib/matcher.js';

async function measure(label, fn) {
  await fn();
  const times = [];
  for (let i = 0; i < 20; i++) {
    const start = performance.now();
    await fn();
    times.push(performance.now() - start);
  }
  times.sort((a, b) => a - b);
  console.log(label, 'p50', times[9].toFixed(2), 'p95', times[18].toFixed(2), 'ms');
}
const claim = '当社の売上は前年比で増加しました';
let calls = 0;
globalThis.fetch = async (url) => {
  if (url.endsWith('/robots.txt')) {
    await wait(20);
    return new Response('');
  }
  calls++;
  await wait(60);
  return url.endsWith('/fail')
    ? new Response('', { status: 503 })
    : new Response(
        '<html><head></head><body><article><p>冒頭   説明。' +
          claim +
          '。</p></article></body></html>',
      );
};
let run = 0;
for (const concurrency of [1, 4]) {
  await measure('8 origins, concurrency ' + concurrency, async () => {
    run++;
    const inputs = Array.from({ length: 8 }, (_, i) => ({
      url: 'https://s' + i + '-' + run + '.example.org/',
      claim,
      lang: 'ja',
    }));
    const outputs = [];
    if (concurrency === 1) {
      for (const input of inputs) outputs.push(await verifyClaims([input]));
    } else outputs.push(await verifyClaims(inputs));
    assert.deepEqual(
      outputs.flatMap((x) => x.results.map((r) => r.url)),
      inputs.map((x) => x.url),
    );
    assert.equal(
      outputs.reduce((s, x) => s + x.summary.verified, 0),
      8,
    );
  });
}
const sample = { claim, lang: 'ja', url: 'https://demo.example.org/' };
console.log((await verifyClaims([sample])).results[0]);
calls = 0;
await verifyClaims(Array(5).fill({ ...sample, url: sample.url + 'fail' }));
console.log('503 body requests', calls);
const queries = Array.from({ length: 20 }, (_, i) => '対象年度の売上高は' + (100 + i) + '万円');
const page = 'この資料は検証向けです。'.repeat(8000) + queries.join('。');
console.log('characters', page.length);
await measure('current matcher x20', () => {
  for (const q of queries) assert.equal(findMatches(page, q, 'ja').matchCount, 1);
});
const expected = queries.map((q) => findMatches(page, q, 'ja'));
await measure('shared matcher x20', () => {
  const matcher = prepareMatcher(page, 'ja');
  assert.deepEqual(queries.map(matcher), expected);
});

const paragraphs = Array.from({ length: 500 }, (_, i) =>
  (
    '第' +
    i +
    '部門の売上高は前年同期比で' +
    (i + 1) +
    '%増加した。' +
    '現地の市場動向と物流費について検討した。'.repeat(12)
  ).slice(0, 200),
);
const localHtml =
  '<html><body><article><p>' + paragraphs.join('</p><p>') + '</p></article></body></html>';
globalThis.fetch = async (url) => new Response(url.endsWith('robots.txt') ? '' : localHtml);
const batch = Array.from({ length: 20 }, (_, i) => ({
  claim: '第' + i * 20 + '部門の売上高が伸びた',
  url: 'https://local.example.org/report',
}));
await measure('100k HTML + BM25 x20 (no network, no model)', async () => {
  const { results } = await verifyClaims(batch, { mode: 'semantic' });
  assert.ok(results.every((r, i) => r.candidates[0].text === paragraphs[i * 20]));
});
console.log('peak RSS MiB', process.resourceUsage().maxRSS / 1024);
