import type { GenerateInput, GenerateResult, Lang } from '../types.js';
import { LANG_CONFIG } from '../types.js';
import { documentFor, getDocument } from '../lib/documents.js';
import { pdfRange } from '../lib/pdf-extractor.js';
import { getContext } from '../lib/context/index.js';
import { buildFragment } from '../lib/fragment.js';
import { truncateAtBlockBoundary } from '../lib/boundary.js';
import { isPdfUrl } from '../lib/fetcher.js';

type Source = ReturnType<typeof documentFor> & { robotsWarning?: boolean };

export async function generateTextFragment(input: GenerateInput): Promise<GenerateResult> {
  const { url, source_text, source_pages } = input;
  const base = url.split('#')[0];
  try {
    const parsed = new URL(base);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) throw new Error();
  } catch {
    return { error: 'INVALID_URL', message: 'httpsのURLを指定してください', url };
  }
  try {
    if (source_pages || source_text !== undefined) {
      if (isPdfUrl(base) !== !!source_pages || (source_pages && source_text !== undefined)) {
        return {
          error: 'INVALID_URL',
          message: 'PDFにはsource_pages、HTMLにはsource_textを指定してください',
          url,
        };
      }
      const pages = source_pages?.map((text, i) => ({ pageNumber: i + 1, text }));
      const doc = documentFor(source_pages?.join('\n') ?? source_text!, pages);
      return locate(input, doc, base, 'provided');
    }
    return locate(input, await getDocument(base), base, 'remote');
  } catch (e) {
    return {
      error: 'FETCH_FAILED',
      message: e instanceof Error ? e.message : 'Fetch failed',
      url,
      suggestion: 'ソースURLのみ提示します',
    };
  }
}

export function locate(
  input: GenerateInput,
  doc: Source,
  base: string,
  source_origin: 'remote' | 'provided',
): GenerateResult {
  const { url, cited_text, lang, start_index, end_index, page_hint } = input;
  const detected_lang: Lang = lang && lang !== 'unknown' ? lang : doc.lang;
  const effective = detected_lang === 'unknown' ? 'en' : detected_lang;
  const config = LANG_CONFIG[effective];
  if (cited_text.length < config.minCitedLength) {
    return {
      error: 'TEXT_TOO_SHORT',
      message: '引用テキストが短すぎます（最小: ' + config.minCitedLength + '文字）',
      url,
      suggestion: config.minCitedLength + '文字以上のテキストを指定してください',
    };
  }
  const { matchCount, positions, ends } = doc.match(cited_text, effective);
  if (!matchCount) {
    return {
      error: 'NOT_FOUND',
      message: '引用テキストが文書内に見つかりません',
      url,
      suggestion:
        doc.pages && !doc.text.trim()
          ? 'テキストベースのPDFを指定してください'
          : '引用テキストを短縮して再試行してください',
    };
  }
  const current = !input.source_version || input.source_version === doc.source_version;
  let hint = -1;
  if (current && start_index !== undefined) {
    hint = positions.findIndex(
      (p, i) => p === start_index && (end_index === undefined || ends[i] === end_index),
    );
  }
  if (current && hint < 0 && doc.pages && page_hint) {
    let offset = 0;
    for (const page of doc.pages) {
      if (page.pageNumber === page_hint) {
        hint = positions.findIndex((p) => p >= offset && p < offset + page.text.length);
        break;
      }
      offset += page.text.length + 1;
    }
  }
  if (hint < 0 && matchCount > 1 && (start_index !== undefined || page_hint !== undefined)) {
    return {
      error: 'AMBIGUOUS',
      message: '位置を特定できません。候補が複数あります',
      url,
      suggestion: '前後の原文を含めて再指定してください',
    };
  }
  const index = Math.max(0, hint);
  const start = positions[index],
    end = ends[index];
  const matched_text = doc.text.slice(start, end);
  const range = doc.pages && pdfRange(doc.pages, start, end);
  const is_unique = matchCount === 1;
  let contextBefore = '',
    contextAfter = '';
  if (!is_unique && !range) {
    const count = input.context_count ?? config.contextCount;
    contextBefore = getContext(
      truncateAtBlockBoundary(
        doc.text
          .slice(Math.max(0, start - 200), start)
          .split(/\n{2,}/)
          .at(-1)!,
        'before',
      ),
      'before',
      count,
      effective,
    );
    contextAfter = getContext(
      truncateAtBlockBoundary(doc.text.slice(end, end + 200).split(/\n{2,}/)[0], 'after'),
      'after',
      count,
      effective,
    );
  }
  const fragment_url =
    base +
    (range
      ? '#page=' + range.page_number
      : buildFragment({
          citedText: matched_text,
          lang: effective,
          isUnique: is_unique,
          contextBefore,
          contextAfter,
        }));
  if (fragment_url.length > 2000) {
    return {
      error: 'ENCODE_TOO_LONG',
      message: 'Fragment URL が 2000 文字を超えました',
      url,
      suggestion: '引用テキストを短縮して再試行してください',
    };
  }
  return {
    fragment_url,
    detected_lang,
    is_unique,
    context_used: !!(contextBefore || contextAfter),
    match_count: matchCount,
    matched_text,
    ...range,
    source_origin,
    source_version: doc.source_version,
    hint_used: hint >= 0,
    start_index: start,
    end_index: end,
    surrounding_context: doc.text
      .slice(Math.max(0, start - 100), end + 100)
      .replace(/\s+/g, ' ')
      .trim(),
    ...(doc.robotsWarning && { robots_warning: true }),
  };
}
