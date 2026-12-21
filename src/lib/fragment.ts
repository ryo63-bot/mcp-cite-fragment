import type { Lang } from '../types.js';
import { LANG_CONFIG } from '../types.js';

export function encodeFragmentTerm(term: string): string {
  let encoded = encodeURIComponent(term);
  encoded = encoded.replace(/-/g, '%2D');
  return encoded;
}

export interface BuildFragmentOptions {
  citedText: string;
  lang: Lang;
  isUnique: boolean;
  contextBefore: string;
  contextAfter: string;
}

export function buildFragment(opts: BuildFragmentOptions): string {
  const { lang, isUnique, contextBefore, contextAfter } = opts;
  const config = LANG_CONFIG[lang === 'unknown' ? 'en' : lang];

  let textPart: string;

  const blocks = opts.citedText
    .split(/\n{2,}/)
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  const citedText = blocks[0] ?? '';
  if (blocks.length > 1) {
    const first = blocks[0],
      last = blocks[blocks.length - 1];
    const start = first.length > config.longTextThreshold ? buildStartEnd(first, lang)[0] : first;
    const end =
      last.length > config.longTextThreshold ? buildStartEnd(last, lang)[1] || last : last;
    textPart = encodeFragmentTerm(start) + ',' + encodeFragmentTerm(end);
  } else if (citedText.length > config.longTextThreshold) {
    const [start, end] = buildStartEnd(citedText, lang);
    textPart = end
      ? `${encodeFragmentTerm(start)},${encodeFragmentTerm(end)}`
      : encodeFragmentTerm(start);
  } else {
    textPart = encodeFragmentTerm(citedText);
  }

  if (isUnique || (!contextBefore && !contextAfter)) {
    return `#:~:text=${textPart}`;
  }

  const parts: string[] = [];
  if (contextBefore) {
    parts.push(`${encodeFragmentTerm(contextBefore)}-,`);
  }
  parts.push(textPart);
  if (contextAfter) {
    parts.push(`,-${encodeFragmentTerm(contextAfter)}`);
  }

  return `#:~:text=${parts.join('')}`;
}

function buildStartEnd(citedText: string, lang: Lang): [string, string] {
  if (lang === 'ja') {
    const segmenter = new Intl.Segmenter('ja', { granularity: 'word' });
    const segments = [...segmenter.segment(citedText)].filter((s) => s.isWordLike);
    if (segments.length < 6) return [citedText, ''];
    const start = citedText.slice(0, segments[2].index + segments[2].segment.length);
    const end = citedText.slice(segments[segments.length - 3].index);
    return [start, end];
  } else {
    const words = citedText.trim().split(/\s+/);
    if (words.length < 6) return [citedText, ''];
    const start = words.slice(0, 3).join(' ');
    const end = words.slice(-3).join(' ');
    return [start, end];
  }
}
