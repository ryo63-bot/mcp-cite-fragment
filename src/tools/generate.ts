import type { GenerateInput, GenerateResult, Lang } from '../types.js';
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

function validateUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') {
      return 'httpsのURLを指定してください';
    }
    return null;
  } catch {
    return 'URLの形式が不正です';
  }
}

export async function generateTextFragment(
  input: GenerateInput,
): Promise<GenerateResult> {
  const { url, cited_text, lang: langHint, context_count } = input;

  // 1. URL validation
  const urlError = validateUrl(url);
  if (urlError) {
    return {
      error: 'INVALID_URL',
      message: urlError,
      url,
      suggestion: 'httpsのURLを指定してください',
    };
  }

  // Check robots.txt (non-blocking, warn only)
  const robotsWarning = await isDisallowedByRobots(url);

  // PDF handling: separate pipeline
  if (isPdfUrl(url)) {
    return generatePdfFragment(input, robotsWarning);
  }

  // 2. Fetch HTML
  let html: string;
  try {
    html = await fetchPage(url);
  } catch (e) {
    return {
      error: 'FETCH_FAILED',
      message: e instanceof Error ? e.message : 'Fetch failed',
      url,
      suggestion: 'ソースURLのみ提示します',
    };
  }

  // 3. Extract text
  const pageText = extractText(html, url);

  // 4. Detect language
  const detectedLang: Lang = langHint && langHint !== 'unknown'
    ? langHint
    : detectLanguage(pageText);
  const effectiveLang = detectedLang === 'unknown' ? 'en' : detectedLang;
  const config = LANG_CONFIG[effectiveLang as 'ja' | 'en'];

  // 5. Check minimum length
  if (cited_text.length < config.minCitedLength) {
    return {
      error: 'TEXT_TOO_SHORT',
      message: `引用テキストが短すぎます（最小: ${config.minCitedLength}文字）`,
      url,
      suggestion: `${config.minCitedLength}文字以上のテキストを指定してください`,
    };
  }

  // 6. Find matches
  const { matchCount, positions } = findMatches(pageText, cited_text, effectiveLang);

  if (matchCount === 0) {
    return {
      error: 'NOT_FOUND',
      message: '引用テキストがページ内に見つかりません',
      url,
      suggestion: '引用テキストを短縮して再試行してください',
    };
  }

  // 7. Determine context
  const isUnique = matchCount === 1;
  const ctxCount = context_count ?? config.contextCount;
  let contextBefore = '';
  let contextAfter = '';

  if (!isUnique && positions.length > 0) {
    const matchPos = positions[0];
    const beforeText = truncateAtBlockBoundary(
      pageText.slice(Math.max(0, matchPos - 200), matchPos),
      'before',
    );
    const afterText = truncateAtBlockBoundary(
      pageText.slice(matchPos + cited_text.length, matchPos + cited_text.length + 200),
      'after',
    );
    contextBefore = getContext(beforeText, 'before', ctxCount, effectiveLang);
    contextAfter = getContext(afterText, 'after', ctxCount, effectiveLang);
  }

  // 8. Build fragment
  const fragment = buildFragment({
    citedText: cited_text,
    lang: effectiveLang,
    isUnique,
    contextBefore,
    contextAfter,
  });

  const fragmentUrl = `${url}${fragment}`;

  // 9. Check URL length
  if (fragmentUrl.length > MAX_URL_LENGTH) {
    return {
      error: 'ENCODE_TOO_LONG',
      message: `Fragment URL が ${MAX_URL_LENGTH} 文字を超えました`,
      url,
      suggestion: '引用テキストを短縮してください',
    };
  }

  // 10. Extract matched text and surrounding context
  const matchPos = positions[0];
  const matchedText = pageText.slice(matchPos, matchPos + cited_text.length);
  const ctxStart = Math.max(0, matchPos - 100);
  const ctxEnd = Math.min(pageText.length, matchPos + cited_text.length + 100);
  const surroundingContext = pageText.slice(ctxStart, ctxEnd).replace(/\s+/g, ' ').trim();

  return {
    fragment_url: fragmentUrl,
    detected_lang: detectedLang,
    is_unique: isUnique,
    context_used: !isUnique && (contextBefore !== '' || contextAfter !== ''),
    match_count: matchCount,
    matched_text: matchedText,
    surrounding_context: surroundingContext,
    ...(robotsWarning && { robots_warning: true }),
  };
}

async function generatePdfFragment(
  input: GenerateInput,
  robotsWarning: boolean,
): Promise<GenerateResult> {
  const { url, cited_text, lang: langHint } = input;

  // 1. Fetch PDF
  let pdfBuffer: Buffer;
  try {
    pdfBuffer = await fetchPdf(url);
  } catch (e) {
    return {
      error: 'FETCH_FAILED',
      message: e instanceof Error ? e.message : 'PDF fetch failed',
      url,
      suggestion: 'ソースURLのみ提示します',
    };
  }

  // 2. Extract text from PDF
  let pdfResult;
  try {
    pdfResult = await extractPdfText(pdfBuffer);
  } catch (e) {
    return {
      error: 'FETCH_FAILED',
      message: `PDF解析に失敗しました: ${e instanceof Error ? e.message : 'Unknown error'}`,
      url,
      suggestion: 'ソースURLのみ提示します',
    };
  }

  if (!pdfResult.fullText.trim()) {
    return {
      error: 'NOT_FOUND',
      message: 'PDFからテキストを抽出できませんでした（画像PDFの可能性があります）',
      url,
      suggestion: 'テキストベースのPDFを指定してください',
    };
  }

  // 3. Detect language
  const detectedLang: Lang = langHint && langHint !== 'unknown'
    ? langHint
    : detectLanguage(pdfResult.fullText);
  const effectiveLang = detectedLang === 'unknown' ? 'en' : detectedLang;
  const config = LANG_CONFIG[effectiveLang as 'ja' | 'en'];

  // 4. Check minimum length
  if (cited_text.length < config.minCitedLength) {
    return {
      error: 'TEXT_TOO_SHORT',
      message: `引用テキストが短すぎます（最小: ${config.minCitedLength}文字）`,
      url,
      suggestion: `${config.minCitedLength}文字以上のテキストを指定してください`,
    };
  }

  // 5. Search across all pages for the cited text
  const fullTextMatch = findMatches(pdfResult.fullText, cited_text, effectiveLang);

  if (fullTextMatch.matchCount === 0) {
    return {
      error: 'NOT_FOUND',
      message: '引用テキストがPDF内に見つかりません',
      url,
      suggestion: '引用テキストを短縮して再試行してください',
    };
  }

  // 6. Find which page contains the first match
  let matchPage = 1;
  for (const page of pdfResult.pages) {
    const pageMatch = findMatches(page.text, cited_text, effectiveLang);
    if (pageMatch.matchCount > 0) {
      matchPage = page.pageNumber;
      break;
    }
  }

  // 7. Build PDF fragment URL with #page=N
  const fragmentUrl = `${url}#page=${matchPage}`;

  // 8. Extract matched text and surrounding context from the matched page
  let matchedText: string | undefined;
  let surroundingContext: string | undefined;
  for (const page of pdfResult.pages) {
    const pageMatch = findMatches(page.text, cited_text, effectiveLang);
    if (pageMatch.matchCount > 0 && pageMatch.positions.length > 0) {
      const pos = pageMatch.positions[0];
      matchedText = page.text.slice(pos, pos + cited_text.length);
      const ctxStart = Math.max(0, pos - 100);
      const ctxEnd = Math.min(page.text.length, pos + cited_text.length + 100);
      surroundingContext = page.text.slice(ctxStart, ctxEnd).replace(/\s+/g, ' ').trim();
      break;
    }
  }

  return {
    fragment_url: fragmentUrl,
    detected_lang: detectedLang,
    is_unique: fullTextMatch.matchCount === 1,
    context_used: false,
    match_count: fullTextMatch.matchCount,
    page_number: matchPage,
    matched_text: matchedText,
    surrounding_context: surroundingContext,
    ...(robotsWarning && { robots_warning: true }),
  };
}
