import type { Lang } from '../types.js';
import { detectLanguage } from './detector.js';
import { extractArticle } from './extractor.js';
import { requestPage, requestPdf, isPdfUrl, isDisallowedByRobots } from './fetcher.js';
import { prepareMatcher, type MatchResult } from './matcher.js';
import { extractPdfText, type PdfPage } from './pdf-extractor.js';

import { timing } from './metrics.js';
import { createHash } from 'node:crypto';

export function documentFor(
  text: string,
  pages?: PdfPage[],
  labels?: ReturnType<typeof extractArticle>['labels'],
  redirected = false,
) {
  const matchers = new Map<Lang, ReturnType<typeof prepareMatcher>>();
  const recent = new Map<string, MatchResult>();
  const source_version = createHash('sha256').update(text).digest('hex');
  return {
    source_version,
    labels,
    redirected,
    text,
    pages,
    lang: detectLanguage(text),
    match(claim: string, lang: Lang) {
      const key = lang + ':' + claim;
      const cached = recent.get(key);
      if (cached) {
        timing('match_hit', performance.now());
        return cached;
      }
      let matcher = matchers.get(lang);
      if (!matcher) {
        const start = performance.now();
        matcher = prepareMatcher(text, lang);
        timing('normalize', start);
        matchers.set(lang, matcher);
      }
      const start = performance.now();
      const result = matcher(claim);
      if (claim.length <= 2048 && result.matchCount <= 100) {
        if (recent.size >= 20) recent.delete(recent.keys().next().value!);
        recent.set(key, result);
      }
      timing('match', start);
      return result;
    },
  };
}

type Document = ReturnType<typeof documentFor>;
interface Entry {
  doc: Document;
  expires: number;
  etag?: string;
}

const cache = new Map<string, Entry>();
const pending = new Map<string, Promise<Document>>();
export function invalidateDocument(url: string) {
  cache.delete(url);
}
let pdfQueue = Promise.resolve();

async function load(url: string): Promise<Document> {
  const start = performance.now();
  const old = cache.get(url);
  cache.delete(url);
  if (old && old.expires > Date.now()) {
    cache.set(url, old);
    timing('cache_hit', start);
    return old.doc;
  }

  const { body, headers, redirected } = await (isPdfUrl(url) ? requestPdf : requestPage)(
    url,
    old?.etag,
  );
  timing(body === null ? 'revalidated' : 'fetch', start);
  const extraction = performance.now();
  let doc: Document;
  if (body === null) {
    doc = redirected ? { ...old!.doc, redirected: true } : old!.doc;
  } else if (typeof body === 'string') {
    const article = extractArticle(body, url);
    doc = documentFor(article.text, undefined, article.labels, redirected);
  } else {
    const parsed = pdfQueue.then(() => extractPdfText(body));
    pdfQueue = parsed.then(
      () => undefined,
      () => undefined,
    );
    const pdf = await parsed;
    doc = documentFor(pdf.fullText, pdf.pages, undefined, redirected);
  }

  timing(doc.pages ? 'pdf_extract' : 'html_extract', extraction);
  const policy = headers.get('cache-control') ?? '';
  const etag = headers.get('etag') ?? (body === null ? old?.etag : undefined);
  const age = Number(headers.get('age') ?? 0);
  const maxAge = Number(policy.match(/(?:^|,)\s*max-age=(\d+)/i)?.[1] ?? 0);
  const ttl = /no-cache/i.test(policy) ? 0 : Math.min(60, maxAge - age);
  if (
    (ttl > 0 || etag) &&
    !/no-store|private/i.test(policy) &&
    !headers.has('vary') &&
    !headers.has('set-cookie') &&
    doc.text.length <= 250_000
  ) {
    if (cache.size >= 16) cache.delete(cache.keys().next().value!);
    cache.set(url, { doc, etag, expires: Date.now() + ttl * 1000 });
  }
  return doc;
}

export async function getDocument(url: string) {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password)
    throw new Error('HTTPS URL required');
  const start = performance.now();
  const robotsWarning = await isDisallowedByRobots(url);
  timing('robots', start);
  let task = pending.get(url);
  if (!task) {
    task = load(url).finally(() => pending.delete(url));
    pending.set(url, task);
  }
  return { ...(await task), robotsWarning };
}

// Keep slow hosts from occupying all four workers.
export async function processUrls(urls: string[], process: (url: string) => Promise<void>) {
  const queue = urls.map((url) => {
    try {
      return { url, origin: new URL(url).origin };
    } catch {
      return { url, origin: url };
    }
  });
  const active = new Map<string, number>();
  async function worker() {
    while (queue.length) {
      const index = queue.findIndex(({ origin }) => (active.get(origin) ?? 0) < 2);
      if (index < 0) return;
      const [{ url, origin }] = queue.splice(index, 1);
      active.set(origin, (active.get(origin) ?? 0) + 1);
      await process(url);
      active.set(origin, active.get(origin)! - 1);
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker));
}
