import type { VerifyClaimInput, ClaimVerification, VerifyClaimsResult } from '../types.js';
import { getDocument, processUrls } from '../lib/documents.js';
import { timing } from '../lib/metrics.js';
import { assess, type Options } from '../lib/decision.js';
import { retrieve } from '../lib/retrieval.js';
import { locate } from './generate.js';

export async function verifyClaims(
  claims: VerifyClaimInput[],
  options: Options = {},
): Promise<VerifyClaimsResult> {
  const start = performance.now();
  const groups = new Map<string, number[]>();
  claims.forEach(({ url }, index) => {
    const key = url.split('#')[0];
    const group = groups.get(key) ?? [];
    group.push(index);
    groups.set(key, group);
  });

  const results: ClaimVerification[] = new Array(claims.length);
  await processUrls([...groups.keys()], async (key) => {
    const cached = await getDocument(key).catch(() => null);
    const indices = groups.get(key)!;
    for (const index of indices) {
      try {
        results[index] = verifyOne(claims[index], cached, key);
      } catch (error) {
        const { url, claim } = claims[index];
        results[index] = {
          url,
          claim,
          status: 'not_found',
          message: error instanceof Error ? error.message : '引用の処理に失敗しました',
        };
      }
    }
    if (!options.mode || options.mode === 'exact') return;
    if (!cached) {
      for (const i of indices)
        results[i].assessment = { status: 'not_evaluated', reason: 'fetch_failed' };
      return;
    }
    const t = performance.now();
    let ranked;
    try {
      ranked = retrieve(
        cached,
        key,
        indices.map((i) => results[i]),
        options.top_k ?? 3,
      );
    } catch {
      for (const i of indices)
        results[i].assessment = { status: 'not_evaluated', reason: 'retrieval_failed' };
      return;
    }
    timing('retrieval', t, indices.length);
    const decisions = new Map<string, ReturnType<typeof assess>>();
    await Promise.all(
      indices.map(async (i, j) => {
        const row = results[i];
        row.candidates = ranked[j];
        row.source_version = cached.source_version;
        if (cached.robotsWarning) row.robots_warning = true;
        const signature = JSON.stringify([row.claim, ranked[j].map((c) => c.id)]);
        let pending = decisions.get(signature);
        if (!pending) {
          pending = assess(key, cached.redirected, row.claim, ranked[j], options);
          decisions.set(signature, pending);
        }
        row.assessment = await pending;
        row.evidence = ranked[j].find((c) => c.id === row.assessment?.candidate_id);
      }),
    );
  });

  const summary = {
    total: results.length,
    verified: results.filter((r) => r.status === 'verified').length,
    not_found: results.filter((r) => r.status === 'not_found').length,
    fetch_failed: results.filter((r) => r.status === 'fetch_failed').length,
  };

  timing('verify_total', start, claims.length);
  return { results, summary };
}

function verifyOne(
  input: VerifyClaimInput,
  doc: Awaited<ReturnType<typeof getDocument>> | null,
  base: string,
): ClaimVerification {
  const { url, claim, quote } = input;
  const info = { url, claim, ...(quote && { quote }) };
  if (!doc) return { ...info, status: 'fetch_failed', message: 'ページの取得に失敗しました' };
  const result = locate({ ...input, cited_text: quote ?? claim }, doc, base, 'remote');
  if ('error' in result) {
    if (result.error === 'ENCODE_TOO_LONG')
      return { ...info, status: 'verified', fragment_url: base, message: result.message };
    return { ...info, status: 'not_found', message: result.message };
  }
  return { ...info, ...result, status: 'verified' };
}

export async function findEvidence(input: VerifyClaimInput, top_k = 3) {
  const {
    results: [result],
  } = await verifyClaims([input], { mode: 'semantic', top_k });
  return {
    url: input.url,
    claim: input.claim,
    source_version: result.source_version,
    status:
      result.status === 'fetch_failed'
        ? 'fetch_failed'
        : result.candidates?.length
          ? 'found'
          : 'not_found',
    candidates: result.candidates ?? [],
    robots_warning: result.robots_warning,
  };
}
