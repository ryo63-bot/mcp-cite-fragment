import { fetchPage, isDisallowedByRobots } from '../lib/fetcher.js';
import { extractText } from '../lib/extractor.js';
import { detectLanguage } from '../lib/detector.js';
import { findMatches } from '../lib/matcher.js';

export interface CheckInput {
  fragment_url: string;
}

export interface CheckResult {
  valid: boolean;
  url: string;
  text_found: boolean;
  match_count: number;
  message: string;
  robots_warning?: boolean;
}

export async function checkFragmentUrl(input: CheckInput): Promise<CheckResult> {
  const { fragment_url } = input;

  // Parse the fragment URL
  const fragmentMatch = fragment_url.match(/#:~:text=(.+)$/);
  if (!fragmentMatch) {
    return {
      valid: false,
      url: fragment_url,
      text_found: false,
      match_count: 0,
      message: 'Text Fragment 構文が見つかりません',
    };
  }

  const baseUrl = fragment_url.replace(/#:~:text=.+$/, '');
  const textParam = fragmentMatch[1];

  // Decode the text fragment to extract the search text
  const searchText = extractSearchText(textParam);

  try {
    const robotsWarning = await isDisallowedByRobots(baseUrl);
    const html = await fetchPage(baseUrl);
    const pageText = extractText(html, baseUrl);
    const lang = detectLanguage(pageText);
    const { matchCount } = findMatches(pageText, searchText, lang);

    return {
      valid: matchCount > 0,
      url: baseUrl,
      text_found: matchCount > 0,
      match_count: matchCount,
      message: matchCount > 0
        ? `テキストが見つかりました（${matchCount}件）`
        : 'テキストがページ内に見つかりません',
      ...(robotsWarning && { robots_warning: true }),
    };
  } catch (e) {
    return {
      valid: false,
      url: baseUrl,
      text_found: false,
      match_count: 0,
      message: e instanceof Error ? e.message : 'ページの取得に失敗しました',
    };
  }
}

function extractSearchText(textParam: string): string {
  // Remove prefix (xxx-,) and suffix (,-xxx)
  let text = textParam;
  text = text.replace(/^[^,]*-,/, '');
  text = text.replace(/,-[^,]*$/, '');

  // Handle start,end format
  if (text.includes(',')) {
    text = text.split(',')[0];
  }

  return decodeURIComponent(text);
}
