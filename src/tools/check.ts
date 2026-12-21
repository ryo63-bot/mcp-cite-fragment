import { fetchPage, isDisallowedByRobots } from '../lib/fetcher.js';
import { extractText } from '../lib/extractor.js';
import { invalidateDocument } from '../lib/documents.js';
import { highlighted } from '../lib/browser.js';
import { timing } from '../lib/metrics.js';

export interface CheckInput {
  fragment_url: string;
  browser?: boolean;
}

export interface CheckResult {
  valid: boolean;
  url: string;
  text_found: boolean;
  match_count: number;
  message: string;
  robots_warning?: boolean;
  browser_status: 'not_requested' | 'highlighted' | 'not_highlighted' | 'unavailable' | 'not_run';
}

function terms(value: string) {
  const parts = value.split(',');
  const prefix = parts[0].endsWith('-') ? parts.shift()!.slice(0, -1) : undefined;
  const suffix = parts.at(-1)?.startsWith('-') ? parts.pop()!.slice(1) : undefined;
  if (value.includes('&') || parts.length < 1 || parts.length > 2)
    throw new Error('Text Fragment 構文が不正です');
  return [prefix, parts[0], parts[1], suffix].map((term) => {
    if (term === undefined) return '';
    const decoded = decodeURIComponent(term).replace(/\s+/g, ' ').trim().toLowerCase();
    if (!decoded) throw new Error('空の検索語です');
    return decoded;
  });
}

// Each term stays inside a block. Start and end may span separate blocks.
function countRanges(text: string, [prefix, start, end, suffix]: string[]) {
  const page = text
    .toLowerCase()
    .split(/\n{2,}/)
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .join('\n');
  function occurrences(term: string, context: string, before: boolean) {
    const hits: number[] = [];
    for (let i = page.indexOf(term); i >= 0; i = page.indexOf(term, i + 1)) {
      if (context) {
        let edge = before ? i : i + term.length;
        if (before) {
          while (edge && /\s/.test(page[edge - 1])) edge--;
          if (edge < context.length || !page.startsWith(context, edge - context.length)) continue;
        } else {
          while (edge < page.length && /\s/.test(page[edge])) edge++;
          if (!page.startsWith(context, edge)) continue;
        }
      }
      hits.push(i);
    }
    return hits;
  }
  const starts = occurrences(start, prefix, true);
  const ends = new Set(occurrences(end || start, suffix, false));
  if (!end) return starts.filter((i) => ends.has(i)).length;
  let last = -1;
  for (const i of ends) last = i;
  return starts.filter((i) => i + start.length <= last).length;
}

export async function checkFragmentUrl({
  fragment_url,
  browser,
}: CheckInput): Promise<CheckResult> {
  const [url, value, ...extra] = fragment_url.split('#:~:text=');
  const result: CheckResult = {
    url,
    valid: false,
    text_found: false,
    match_count: 0,
    browser_status: browser ? 'not_run' : 'not_requested',
    message: 'Text Fragment 構文が見つかりません',
  };
  try {
    if (!value || extra.length || url.includes('#')) return result;
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password)
      throw new Error('HTTPS URL required');
    const query = terms(value);
    if (await isDisallowedByRobots(url)) result.robots_warning = true;
    invalidateDocument(url);
    const html = await fetchPage(url);
    result.match_count = countRanges(extractText(html, url), query);
    result.text_found = result.match_count > 0;
    result.valid = result.text_found;
    result.message = result.valid ? '本文と照合しました' : '本文内に指定範囲が見つかりません';
    if (browser) {
      const start = performance.now();
      result.browser_status = 'unavailable';
      result.valid = false;
      try {
        result.valid = await highlighted('#:~:text=' + value, html);
        result.browser_status = result.valid ? 'highlighted' : 'not_highlighted';
        result.message = result.valid
          ? 'Chromeでハイライトを確認しました'
          : 'Chromeでハイライトを確認できませんでした';
      } catch {
        result.message =
          'Chromeで検証できませんでした。インストールとCITE_CHROME_PATHを確認してください';
      } finally {
        timing('browser', start);
      }
    }
  } catch (error) {
    result.message = error instanceof Error ? error.message : 'ページの取得に失敗しました';
  }
  return result;
}
