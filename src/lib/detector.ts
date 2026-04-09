import type { Lang } from '../types.js';

export function detectLanguage(text: string): Lang {
  const sample = text.slice(0, 500);
  const stripped = sample.replace(/\s/g, '');
  if (stripped.length === 0) return 'unknown';

  const jaChars = sample.match(/[\u3040-\u9FFF]/g)?.length ?? 0;
  const ratio = jaChars / stripped.length;

  if (ratio > 0.1) return 'ja';
  if (sample.match(/[a-zA-Z]/)) return 'en';
  return 'unknown';
}
