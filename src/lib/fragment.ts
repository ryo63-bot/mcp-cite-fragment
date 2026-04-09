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
  const { citedText, lang, isUnique, contextBefore, contextAfter } = opts;
  const config = LANG_CONFIG[lang === 'unknown' ? 'en' : lang];

  let textPart: string;

  if (citedText.length > config.longTextThreshold) {
    const [start, end] = buildStartEnd(citedText, lang);
    textPart = `${encodeFragmentTerm(start)},${encodeFragmentTerm(end)}`;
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
    const segments = [...segmenter.segment(citedText)]
      .filter((s) => s.isWordLike)
      .map((s) => s.segment);
    const start = segments.slice(0, 3).join('');
    const end = segments.slice(-3).join('');
    return [start, end];
  } else {
    const words = citedText.trim().split(/\s+/);
    const start = words.slice(0, 3).join(' ');
    const end = words.slice(-3).join(' ');
    return [start, end];
  }
}
