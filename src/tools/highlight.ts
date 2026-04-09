import type { Lang } from '../types.js';
import { LANG_CONFIG } from '../types.js';
import { fetchPdf, isPdfUrl } from '../lib/fetcher.js';
import { extractPdfText } from '../lib/pdf-extractor.js';
import { highlightPdf } from '../lib/pdf-highlighter.js';
import { detectLanguage } from '../lib/detector.js';
import { writeFile, mkdir } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';

export interface HighlightInput {
  url: string;
  cited_text: string;
  lang?: Lang;
  output_dir?: string;
}

export interface HighlightSuccess {
  file_path: string;
  page_number: number;
  match_count: number;
  detected_lang: Lang;
}

export interface HighlightError {
  error: string;
  message: string;
  url: string;
  suggestion?: string;
}

export type HighlightResult = HighlightSuccess | HighlightError;

export async function highlightPdfTool(
  input: HighlightInput,
): Promise<HighlightResult> {
  const { url, cited_text, lang: langHint, output_dir } = input;

  // 1. Validate URL
  if (!isPdfUrl(url)) {
    return {
      error: 'INVALID_URL',
      message: 'PDF URLを指定してください（.pdfで終わるURL）',
      url,
      suggestion: 'generate_text_fragment を使用してください（HTML用）',
    };
  }

  try {
    new URL(url);
  } catch {
    return { error: 'INVALID_URL', message: 'URLの形式が不正です', url };
  }

  // 2. Fetch PDF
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

  // 3. Detect language from PDF text
  let detectedLang: Lang;
  try {
    const pdfResult = await extractPdfText(pdfBuffer);
    detectedLang =
      langHint && langHint !== 'unknown'
        ? langHint
        : detectLanguage(pdfResult.fullText);
  } catch {
    detectedLang = langHint ?? 'en';
  }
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

  // 5. Highlight PDF
  const result = await highlightPdf(pdfBuffer, cited_text, effectiveLang);

  if (!result) {
    return {
      error: 'NOT_FOUND',
      message: '引用テキストがPDF内に見つかりません',
      url,
      suggestion: '引用テキストを短縮して再試行してください',
    };
  }

  // 6. Save highlighted PDF
  const outDir = output_dir || join(tmpdir(), 'mcp-text-fragment');
  await mkdir(outDir, { recursive: true });

  const urlObj = new URL(url);
  const baseName = urlObj.pathname.split('/').pop()?.replace('.pdf', '') || 'document';
  const fileName = `${baseName}_highlighted.pdf`;
  const filePath = join(outDir, fileName);

  await writeFile(filePath, result.pdfBytes);

  return {
    file_path: filePath,
    page_number: result.pageNumber,
    match_count: result.matchCount,
    detected_lang: detectedLang,
  };
}
