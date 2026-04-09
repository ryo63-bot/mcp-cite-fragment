import type {
  VerifyClaimInput,
  ClaimVerification,
  VerifyClaimsResult,
  Lang,
} from '../types.js';
import { LANG_CONFIG } from '../types.js';
import { fetchPage, fetchPdf, isPdfUrl, isDisallowedByRobots } from '../lib/fetcher.js';
import { extractText } from '../lib/extractor.js';
import { extractPdfText } from '../lib/pdf-extractor.js';
import { detectLanguage } from '../lib/detector.js';
import { findMatches } from '../lib/matcher.js';
import { getContext } from '../lib/context/index.js';
import { buildFragment } from '../lib/fragment.js';
import { truncateAtBlockBoundary } from '../lib/boundary.js';

const MAX_URL_LENGTH = 2000;

/** Cache fetched pages within a single verify_claims call */
interface PageCache {
  text: string;
  lang: Lang;
  isPdf: boolean;
  pdfPages?: Array<{ pageNumber: number; text: string }>;
  robotsWarning: boolean;
}

export async function verifyClaims(
  claims: VerifyClaimInput[],
): Promise<VerifyClaimsResult> {
  const pageCache = new Map<string, PageCache>();
  const results: ClaimVerification[] = [];

  for (const { url, claim, lang: langHint } of claims) {
    // Reuse cached page data for same URL
    let cached = pageCache.get(url);
    if (!cached) {
      const fetched = await fetchAndCache(url);
      if (fetched) {
        cached = fetched;
        pageCache.set(url, cached);
      }
    }

    if (!cached) {
      results.push({
        claim,
        url,
        status: 'fetch_failed',
        message: 'ページの取得に失敗しました',
      });
      continue;
    }

    const detectedLang: Lang =
      langHint && langHint !== 'unknown' ? langHint : cached.lang;
    const effectiveLang = detectedLang === 'unknown' ? 'en' : detectedLang;
    const config = LANG_CONFIG[effectiveLang as 'ja' | 'en'];

    if (claim.length < config.minCitedLength) {
      results.push({
        claim,
        url,
        status: 'not_found',
        message: `テキストが短すぎます（最小: ${config.minCitedLength}文字）`,
      });
      continue;
    }

    const { matchCount, positions } = findMatches(
      cached.text,
      claim,
      effectiveLang,
    );

    if (matchCount === 0) {
      results.push({
        claim,
        url,
        status: 'not_found',
        message: '引用テキストがページ内に見つかりません',
      });
      continue;
    }

    // Build fragment URL
    let fragmentUrl: string;
    let pageNumber: number | undefined;

    if (cached.isPdf && cached.pdfPages) {
      // Find which page
      let matchPage = 1;
      for (const page of cached.pdfPages) {
        const pm = findMatches(page.text, claim, effectiveLang);
        if (pm.matchCount > 0) {
          matchPage = page.pageNumber;
          break;
        }
      }
      fragmentUrl = `${url}#page=${matchPage}`;
      pageNumber = matchPage;
    } else {
      // HTML: build text fragment
      const isUnique = matchCount === 1;
      let contextBefore = '';
      let contextAfter = '';
      const ctxCount = config.contextCount;

      if (!isUnique && positions.length > 0) {
        const matchPos = positions[0];
        const beforeText = truncateAtBlockBoundary(
          cached.text.slice(Math.max(0, matchPos - 200), matchPos),
          'before',
        );
        const afterText = truncateAtBlockBoundary(
          cached.text.slice(
            matchPos + claim.length,
            matchPos + claim.length + 200,
          ),
          'after',
        );
        contextBefore = getContext(beforeText, 'before', ctxCount, effectiveLang);
        contextAfter = getContext(afterText, 'after', ctxCount, effectiveLang);
      }

      const fragment = buildFragment({
        citedText: claim,
        lang: effectiveLang,
        isUnique,
        contextBefore,
        contextAfter,
      });

      fragmentUrl = `${url}${fragment}`;
      if (fragmentUrl.length > MAX_URL_LENGTH) {
        fragmentUrl = url; // fallback to plain URL
      }
    }

    // Extract matched text and surrounding context
    const matchPos = positions[0];
    const matchedText = cached.text.slice(matchPos, matchPos + claim.length);
    const ctxStart = Math.max(0, matchPos - 100);
    const ctxEnd = Math.min(
      cached.text.length,
      matchPos + claim.length + 100,
    );
    const surroundingContext = cached.text
      .slice(ctxStart, ctxEnd)
      .replace(/\s+/g, ' ')
      .trim();

    results.push({
      claim,
      url,
      status: 'verified',
      fragment_url: fragmentUrl,
      matched_text: matchedText,
      surrounding_context: surroundingContext,
      page_number: pageNumber,
      ...(cached.robotsWarning && { robots_warning: true }),
    });
  }

  const summary = {
    total: results.length,
    verified: results.filter((r) => r.status === 'verified').length,
    not_found: results.filter((r) => r.status === 'not_found').length,
    fetch_failed: results.filter((r) => r.status === 'fetch_failed').length,
  };

  return { results, summary };
}

async function fetchAndCache(url: string): Promise<PageCache | null> {
  try {
    const robotsWarning = await isDisallowedByRobots(url);

    if (isPdfUrl(url)) {
      const buffer = await fetchPdf(url);
      const pdfResult = await extractPdfText(buffer);
      const lang = detectLanguage(pdfResult.fullText);
      return {
        text: pdfResult.fullText,
        lang,
        isPdf: true,
        pdfPages: pdfResult.pages,
        robotsWarning,
      };
    } else {
      const html = await fetchPage(url);
      const text = extractText(html, url);
      const lang = detectLanguage(text);
      return { text, lang, isPdf: false, robotsWarning };
    }
  } catch {
    return null;
  }
}
