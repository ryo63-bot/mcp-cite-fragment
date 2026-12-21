import { afterEach, expect, test, vi } from 'vitest';
import { findEvidence, verifyClaims } from '../../src/tools/verify.js';
import { documentFor } from '../../src/lib/documents.js';
import { retrieve } from '../../src/lib/retrieval.js';
import { Gemini, assess } from '../../src/lib/decision.js';
import { extractArticle } from '../../src/lib/extractor.js';

const url = 'https://evidence.example/report';
const html =
  '<html><body><article><h2>国内事業</h2><p>営業利益は前年比で20%増加した。</p><p>社員数は横ばい。</p><table><tr><th>指標</th><th>増減</th></tr><tr><td>売上高</td><td>12%</td></tr></table></article></body></html>';
const claim = '営業利益が前年より2割伸びた';
const input = { url, claim };
const opts = { mode: 'verify' as const, allow_external: true };
const doc = documentFor('営業利益は前年比20%増加した。');
const candidates = retrieve(doc, url, [input], 3)[0];
const id = candidates[0].id;
const choice = (choice: string) => ({ choice, type: 'choice', confidence: 0.99 });
function setup() {
  vi.stubEnv('CITE_ENABLE_CLOUD', '1');
  vi.stubEnv('CITE_GOOGLE_PROJECT', 'project-test');
  vi.stubEnv('CITE_PUBLIC_URLS', url);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (target: string) => new Response(target.endsWith('robots.txt') ? '' : html)),
  );
}
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

test('ranks Japanese paraphrases and preserves HTML table rows, headings and original positions', async () => {
  setup();
  const result = await findEvidence(input, 1);
  expect(result.candidates).toHaveLength(1);
  const c = result.candidates[0];
  expect(c).toMatchObject({
    kind: 'paragraph',
    heading: '国内事業',
    text: '営業利益は前年比で20%増加した。',
  });
  expect(extractArticle(html, url).text.slice(c.start_index, c.end_index)).toBe(c.text);
  expect(c.fragment_url).toContain('#:~:text=');
  expect((await findEvidence({ ...input, claim: '売上高' }, 1)).candidates[0]).toMatchObject({
    kind: 'table_row',
    text: '売上高 12%',
  });
  expect((await findEvidence({ ...input, claim: '宇宙旅行' })).status).toBe('not_found');
});
test('handles PDF page offsets and exact pinning', () => {
  const pages = [
    { pageNumber: 1, text: 'Sales growth reached 80%.' },
    { pageNumber: 2, text: 'Sales growth rose 10%.' },
  ];
  const doc = documentFor(pages.map((p) => p.text).join('\n'), pages);
  const [[c]] = retrieve(
    doc,
    url,
    [{ claim: 'Sales growth', start_index: pages[0].text.length + 1 }],
    1,
  );
  expect(c.fragment_url).toBe(url + '#page=2');
  expect(doc.text.slice(c.start_index, c.end_index)).toEqual(pages[1].text);
});
test('cloud is opt-in even when enabled by operator; exact and find never call provider', async () => {
  setup();
  const spy = vi.spyOn(Gemini.prototype, 'decide').mockRejectedValue(new Error('unexpected call'));
  await verifyClaims([input], { allow_external: true });
  await findEvidence(input);
  await verifyClaims([input], { mode: 'verify' });
  for (const [src, redirect, reason] of [
    [url, true, 'source_not_approved'],
    [url + '?token=123', false, 'source_not_approved'],
    ['https://other.example', false, 'source_not_approved'],
  ] as const) {
    expect((await assess(src, redirect, claim, candidates, opts)).reason).toBe(reason);
  }
  expect((await assess(url, false, 'https://example.org', candidates, opts)).reason).toBe(
    'input_restricted',
  );
  vi.stubEnv('CITE_ENABLE_CLOUD', '0');
  expect((await verifyClaims([input], opts)).results[0].assessment?.reason).toBe('cloud_disabled');
  expect(spy).not.toHaveBeenCalled();
});
test('separates semantic evidence from literal matches even with an explicit quote', async () => {
  setup();
  vi.spyOn(Gemini.prototype, 'decide').mockImplementation(async (_, rows, verify) => ({
    status: verify ? 'contradicted' : 'selected',
    candidate_id: rows[0].id,
  }));
  const { results } = await verifyClaims(
    [input, { ...input, quote: '営業利益は前年比で20%増加した。', claim: '営業利益は下がった' }],
    opts,
  );
  expect(results[0]).toMatchObject({
    status: 'not_found',
    assessment: { status: 'contradicted' },
    evidence: { heading: '国内事業' },
  });
  expect(results[1]).toMatchObject({ status: 'verified', assessment: { status: 'contradicted' } });
  expect(
    (await verifyClaims([input], { ...opts, mode: 'semantic' })).results[0].assessment?.status,
  ).toBe('selected');
});
test.each(['supported', 'contradicted', 'insufficient'])(
  'uses ADC bearer only for fixed endpoint and validates %s',
  async (relation) => {
    const network = vi.fn(async (_url: string, _init: RequestInit) =>
      Response.json({
        answers: { select: choice(id), [id]: choice(relation) },
        usage: { input_tokens_by_modality: [{ tokens: 55 }] },
      }),
    );
    vi.stubGlobal('fetch', network);
    const result = await new Gemini('test-project', async () => 'test-token').decide(
      claim,
      candidates,
      true,
    );
    expect(result).toMatchObject({ status: relation, input_tokens: 55, candidate_id: id });
    const [endpoint, init] = network.mock.calls[0];
    expect(endpoint).toBe(
      'https://aiplatform.googleapis.com/v1/projects/test-project/locations/global/decisions',
    );
    expect(init.headers).toMatchObject({ Authorization: 'Bearer test-token' });
    expect(init.redirect).toBe('error');
    expect(String(init.body)).not.toContain(url);
    expect(JSON.parse(String(init.body)).questions[id].type).toBe('choice');
  },
);
test('rejects unknown IDs, safety blocks and permission failures; never invents support', async () => {
  const api = new Gemini('test-project', async () => 'token');
  for (const [body, reason] of [
    [{ answers: { select: choice('fake') } }, 'invalid_response'],
    [{ prompt_feedback: { block_reason: 'SAFETY' } }, 'blocked'],
  ] as const) {
    vi.stubGlobal('fetch', async () => Response.json(body));
    expect(await api.decide(claim, candidates, true)).toMatchObject({
      status: 'not_evaluated',
      reason,
    });
  }
  vi.stubGlobal('fetch', async () => new Response(null, { status: 403 }));
  expect((await api.decide(claim, candidates, true)).reason).toBe('http_403');
  expect(
    (await new Gemini('test-project', async () => null).decide(claim, candidates, true)).reason,
  ).toBe('auth_failed');
  vi.stubGlobal('fetch', async () =>
    Response.json({ answers: { select: choice('other'), [id]: choice('insufficient') } }),
  );
  expect(await api.decide(claim, candidates, true)).toMatchObject({ status: 'insufficient' });
});

test('abstains on low confidence and conflicting answers', async () => {
  const provider = new Gemini('test-project', async () => 'token');
  const rows = [...candidates, { ...candidates[0], id: 'p200_250', text: '営業利益は横ばい' }];
  const answers = {
    select: choice(id),
    [id]: choice('supported'),
    p200_250: choice('contradicted'),
  };
  vi.stubGlobal('fetch', async () => Response.json({ answers }));
  expect((await provider.decide(claim, rows, true)).reason).toBe('conflicting_evidence');
  answers.select.confidence = 0.42;
  expect((await provider.decide(claim, rows, true)).reason).toBe('low_confidence');
});
test('ADC timeout yields a reason and never sends text', async () => {
  vi.useFakeTimers();
  try {
    const network = vi.fn();
    vi.stubGlobal('fetch', network);
    const pending = new Gemini('test-project', () => new Promise(() => {})).decide(
      claim,
      candidates,
      true,
    );
    await vi.advanceTimersByTimeAsync(12001);
    expect((await pending).reason).toBe('timeout');
    expect(network).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

test('caps concurrent decisions across batches and shares identical claims within one document', async () => {
  setup();
  let active = 0,
    peak = 0;
  const decide = vi
    .spyOn(Gemini.prototype, 'decide')
    .mockImplementation(async (statement, rows) => {
      peak = Math.max(peak, ++active);
      await new Promise((resolve) => setTimeout(resolve, statement.endsWith('0') ? 20 : 2));
      active--;
      return { status: 'selected', candidate_id: rows[0].id, model: statement };
    });
  const inputs = Array.from({ length: 8 }, (_, i) => ({ ...input, claim: claim + i }));
  inputs.push(inputs[0]);
  const batches = await Promise.all([verifyClaims(inputs, opts), verifyClaims(inputs, opts)]);
  expect(peak).toBe(4);
  expect(decide).toHaveBeenCalledTimes(16);
  for (const batch of batches)
    expect(batch.results.map((row) => row.assessment?.model)).toEqual(
      inputs.map((item) => item.claim),
    );
});

test('does not reuse decisions between distinct quote locations', async () => {
  setup();
  const decide = vi.spyOn(Gemini.prototype, 'decide').mockResolvedValue({ status: 'insufficient' });
  await verifyClaims(
    [
      { ...input, quote: '営業利益は前年比で20%増加した。' },
      { ...input, quote: '社員数は横ばい。' },
    ],
    opts,
  );
  expect(decide).toHaveBeenCalledTimes(2);
});

test('unexpected auth mode fails closed before the API request', async () => {
  vi.stubEnv('CITE_GOOGLE_AUTH', 'unsupported');
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  expect((await new Gemini('project-test').decide(claim, candidates, true)).reason).toBe(
    'auth_failed',
  );
  expect(fetch).not.toHaveBeenCalled();
});
