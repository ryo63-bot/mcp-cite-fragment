// Deterministic bilingual challenge set. No external documents or user input.
import { documentFor } from '../dist/lib/documents.js';
import { retrieve } from '../dist/lib/retrieval.js';
import { Gemini } from '../dist/lib/decision.js';
import assert from 'node:assert/strict';

// An abstention is an evaluation outcome. Only operational failures stop the run.
const abstentions = new Set(['no_candidates', 'low_confidence', 'conflicting_evidence']);
const live = process.argv.includes('--cloud');
const smoke = process.argv.includes('--smoke');
if (live && !(process.env.CITE_GOOGLE_PROJECT && process.env.CITE_ENABLE_CLOUD === '1'))
  throw new Error('Explicit project and opt-in required');
const provider = live && new Gemini(process.env.CITE_GOOGLE_PROJECT);
function sample(ja, n) {
  const year = 2000 + n,
    pct = 10 + n;
  const name = ja ? '北斗' + n + '社' : 'Orchid ' + n;
  const evidence = ja
    ? name + 'の' + year + '年度の営業利益は前年同期比で' + pct + '%増加した。'
    : name + ' reported a ' + pct + '% rise in operating profit in ' + year + '.';
  const rows = ja
    ? [
        evidence,
        name + 'の売上高は' + year + '年度に前年同期比5%伸びた。',
        '同社は新しい工場を開設した。',
        '社員数は前年比で減少した。',
        '設備投資額は未公表。',
      ]
    : [
        evidence,
        name + ' posted sales growth of 5% in ' + year + '.',
        'A new factory opened.',
        'The workforce declined year over year.',
        'Capital spending was not disclosed.',
      ];
  const tests = ja
    ? [
        [evidence, 'supported'],
        [year + '年度に' + name + 'の営業利益が' + pct + '％伸びた', 'supported'],
        [year + '年度の' + name + 'の営業利益は' + (pct + 5) + '%増加', 'contradicted'],
        [year + '年度の' + name + 'の営業利益は増えなかった', 'contradicted'],
        [name + 'の' + (year + 1) + '年度の営業利益が' + pct + '%上昇', 'insufficient'],
        ['南星社の' + year + '年度の営業利益は' + pct + '%増', 'insufficient'],
        ['研究費は前年比5%増えた', 'insufficient'],
        [name + 'の営業利益は' + year + '年度に' + pct + '%減少した', 'contradicted'],
        [name + 'の営業利益の増加率は' + year + '年度に' + pct + '%だった', 'supported'],
        [name + 'の' + year + '年度の純利益は' + pct + '%増加した', 'insufficient'],
      ]
    : [
        [evidence, 'supported'],
        [name + ' increased operating profit by ' + pct + '% in ' + year, 'supported'],
        [name + ' grew operating profit by ' + (pct + 5) + '% in ' + year, 'contradicted'],
        [name + ' did not increase operating profit in ' + year, 'contradicted'],
        [name + ' had ' + pct + '% higher operating profit in ' + (year + 1), 'insufficient'],
        ['Daisy increased operating profit by ' + pct + '% in ' + year, 'insufficient'],
        ['Research spending rose 5%', 'insufficient'],
        [name + ' operating profit dropped by ' + pct + '% in ' + year, 'contradicted'],
        ['Operating profit at ' + name + ' was up ' + pct + '% in ' + year, 'supported'],
        [name + ' net profit rose ' + pct + '% in ' + year, 'insufficient'],
      ];
  return {
    doc: documentFor([...rows.slice(n % 5), ...rows.slice(0, n % 5)].join('\n\n')),
    tests,
    evidence,
  };
}
for (const lang of ['ja', 'en']) {
  const times = [];
  let hits = 0,
    rank = 0,
    answerable = 0,
    correct = 0,
    abstain = 0,
    positive = 0,
    falseSupport = 0,
    tokens = 0,
    missing = 0,
    missingCorrect = 0,
    selected = 0;
  const reasons = {};
  for (let n = 0; n < (smoke ? 1 : 10); n++) {
    const { doc, tests, evidence } = sample(lang === 'ja', n);
    for (const [claim, label] of smoke ? [tests[1], tests[3], tests[9]] : tests) {
      const start = performance.now();
      const rows = retrieve(doc, 'https://example.org/report', [{ claim }], 3)[0];
      const r = rows.findIndex((c) => c.text === evidence);
      if (label !== 'insufficient') {
        answerable++;
        if (r >= 0) {
          hits++;
          rank += 1 / (1 + r);
        }
      } else missing++;
      if (live) {
        const result = rows.length
          ? await provider.decide(claim, rows, true)
          : { status: 'not_evaluated', reason: 'no_candidates' };
        if (smoke) console.log(lang, label, result.status, result.reason ?? '');
        if (result.reason) reasons[result.reason] = (reasons[result.reason] ?? 0) + 1;
        if (result.status === 'not_evaluated' && !abstentions.has(result.reason))
          throw Error('Cloud evaluation stopped: ' + result.reason);
        if (result.status === 'not_evaluated') abstain++;
        if (result.status === label) correct++;
        if (result.status === 'insufficient' && label === result.status) missingCorrect++;
        if (result.status === 'supported') {
          positive++;
          if (label !== 'supported') falseSupport++;
        }
        if (
          label !== 'insufficient' &&
          rows.find((c) => c.id === result.candidate_id)?.text === evidence
        )
          selected++;
        tokens += result.input_tokens ?? 0;
      }
      times.push(performance.now() - start);
    }
  }
  times.sort((a, b) => a - b);
  console.log({
    lang,
    cases: times.length,
    answerable,
    recall3: hits / answerable,
    mrr3: rank / answerable,
    p50: times[Math.ceil(times.length * 0.5) - 1],
    p95: times[Math.ceil(times.length * 0.95) - 1],
    ...(live && {
      correct,
      selected,
      abstain,
      falseSupport,
      positive,
      missingCorrect,
      missing,
      tokens,
      reasons,
    }),
  });
  assert.ok(hits / answerable >= 0.9);
}
