import type { Lang } from '../types.js';
import { normalize } from './normalizer/index.js';

export interface MatchResult {
  matchCount: number;
  /** Positions in the original (non-normalized) text */
  positions: number[];
}

export function findMatches(
  pageText: string,
  citedText: string,
  lang: Lang,
): MatchResult {
  const normalizedPage = normalize(pageText, lang);
  const normalizedCited = normalize(citedText, lang);

  if (normalizedCited.length === 0) {
    return { matchCount: 0, positions: [] };
  }

  // Build a mapping from normalized positions back to original positions
  const posMap = buildPositionMap(pageText, normalizedPage);

  const positions: number[] = [];
  let searchFrom = 0;
  while (true) {
    const idx = normalizedPage.indexOf(normalizedCited, searchFrom);
    if (idx === -1) break;
    positions.push(posMap[idx] ?? idx);
    searchFrom = idx + 1;
  }

  return { matchCount: positions.length, positions };
}

/**
 * Build a rough mapping from normalized string positions to original string positions.
 * This is a simplified approach — for production use, a character-by-character
 * mapping during normalization would be more accurate.
 */
function buildPositionMap(original: string, normalized: string): number[] {
  const map: number[] = new Array(normalized.length);
  let oi = 0;
  let ni = 0;

  while (ni < normalized.length && oi < original.length) {
    map[ni] = oi;
    ni++;
    oi++;
    // Skip extra characters consumed by normalization (whitespace collapsing, etc.)
    while (oi < original.length && ni < normalized.length) {
      break;
    }
  }

  // Fill remaining positions
  for (let i = ni; i < normalized.length; i++) {
    map[i] = oi;
  }

  return map;
}
