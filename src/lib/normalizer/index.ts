import type { Lang } from '../../types.js';
import { normalizeEnglish } from './english.js';
import { normalizeJapanese } from './japanese.js';

export function normalize(text: string, lang: Lang): string {
  switch (lang) {
    case 'ja':
      return normalizeJapanese(text);
    case 'en':
    case 'unknown':
    default:
      return normalizeEnglish(text);
  }
}

export { normalizeEnglish, normalizeJapanese };
