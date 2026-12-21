import type { Lang } from '../types.js';
import { normalize } from './normalizer/index.js';

export interface MatchResult {
  matchCount: number;
  positions: number[];
  /** Exclusive UTF-16 offsets in the original document. */
  ends: number[];
}

// Width and kana conversions preserve UTF-16 length. Only whitespace runs
// and the lowercase expansion of İ change offsets in either normalizer.
export function prepareMatcher(text: string, lang: Lang) {
  const page = normalize(text, lang);
  let starts: Uint32Array | undefined;
  let ends: Uint32Array | undefined;
  if (
    text.includes('İ') ||
    (page.length !== text.length && text.trimEnd().length !== page.length)
  ) {
    starts = new Uint32Array(page.length);
    ends = new Uint32Array(page.length);
    let offset = 0;
    let source = 0;
    function copyUntil(limit: number) {
      while (source < limit) {
        starts![offset] = source;
        ends![offset++] = ++source;
      }
    }
    for (const token of text.matchAll(/\s+|İ/g)) {
      const start = token.index!;
      copyUntil(start);
      source = start + token[0].length;
      const expands = token[0] === 'İ';
      if (!expands && (start === 0 || source === text.length)) continue;
      for (let i = 0; i < (expands ? 2 : 1); i++) {
        starts[offset] = start;
        ends[offset++] = source;
      }
    }
    copyUntil(text.length);
  }

  return (citation: string): MatchResult => {
    const needle = normalize(citation, lang);
    const positions: number[] = [];
    const limits: number[] = [];
    if (needle) {
      let idx = page.indexOf(needle);
      while (idx !== -1) {
        positions.push(starts?.[idx] ?? idx);
        limits.push(ends?.[idx + needle.length - 1] ?? idx + needle.length);
        idx = page.indexOf(needle, idx + 1);
      }
    }
    return { matchCount: positions.length, positions, ends: limits };
  };
}

export function findMatches(text: string, citation: string, lang: Lang): MatchResult {
  return prepareMatcher(text, lang)(citation);
}
