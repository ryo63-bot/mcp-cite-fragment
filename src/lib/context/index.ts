import type { Lang } from '../../types.js';
import { getContextEn } from './english.js';
import { getContextJa } from './japanese.js';

export function getContext(
  text: string,
  direction: 'before' | 'after',
  count: number,
  lang: Lang,
): string {
  switch (lang) {
    case 'ja':
      return getContextJa(text, direction, count);
    case 'en':
    case 'unknown':
    default:
      return getContextEn(text, direction, count);
  }
}

export { getContextEn, getContextJa };
