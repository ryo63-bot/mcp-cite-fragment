// Same 20 synthetic claims and HTML for both paths. Never fetch any user documents.
import assert from 'node:assert/strict';
import { verifyClaims } from '../dist/tools/verify.js';
const live = process.argv.includes('--cloud');
if (live && (!process.env.CITE_GOOGLE_PROJECT || process.env.CITE_ENABLE_CLOUD !== '1'))
  throw Error('Project and cloud opt-in required');
const url = 'https://fixture.invalid/annual';
process.env.CITE_PUBLIC_URLS = url;
if (!live) {
  process.env.CITE_GOOGLE_PROJECT = 'local-fixture';
  process.env.CITE_ENABLE_CLOUD = '1';
  const { Gemini } = await import('../dist/lib/decision.js');
  Gemini.prototype.decide = async function (_claim, items) {
    await new Promise((resolve) => setTimeout(resolve, 50));
    return { status: 'supported', candidate_id: items[0].id };
  };
}
const source = Array.from(
  { length: 20 },
  (_, i) => '第' + i + '部門の2025年度の営業利益は前年同期比で' + (i + 10) + '%増加した。',
);
const claims = source.map((_, i) => ({
  url,
  claim: '第' + i + '部門の2025年度の営業利益は前年比で' + (i + 10) + '%伸びた。',
}));
const html = '<html><body><article><p>' + source.join('</p><p>') + '</p></article></body></html>';
const network = globalThis.fetch;
globalThis.fetch = async (target, options) => {
  if (target === url) return new Response(html, { headers: { 'Cache-Control': 'max-age=60' } });
  if (target === 'https://fixture.invalid/robots.txt') return new Response('');
  if (!live) throw Error('Unexpected network request');
  return network(target, options);
};
const options = { mode: 'verify', allow_external: true };
const coldStart = performance.now();
const warm = await verifyClaims(claims.slice(0, 1), options);
console.log({ firstMs: Math.round(performance.now() - coldStart), live });
assert.notEqual(
  warm.results[0].assessment.status,
  'not_evaluated',
  warm.results[0].assessment.reason,
);
for (const sequential of [true, false]) {
  const start = performance.now();
  const results = [];
  if (sequential) {
    for (const claim of claims) results.push(...(await verifyClaims([claim], options)).results);
  } else results.push(...(await verifyClaims(claims, options)).results);
  assert.deepEqual(
    results.map((r) => r.claim),
    claims.map((c) => c.claim),
  );
  console.log({
    sequential,
    ms: Math.round(performance.now() - start),
    tokens: results.reduce((s, r) => s + (r.assessment.input_tokens ?? 0), 0),
    supported: results.filter((r) => r.assessment.status === 'supported').length,
    correctExcerpt: results.filter((r, i) => r.evidence?.text === source[i]).length,
    abstained: results.filter((r) => r.assessment.status === 'not_evaluated').length,
  });
}
