export function getContextJa(
  text: string,
  direction: 'before' | 'after',
  count: number,
): string {
  const segmenter = new Intl.Segmenter('ja', { granularity: 'word' });
  const segments = [...segmenter.segment(text)];
  const words = segments.filter((s) => s.isWordLike);

  if (words.length === 0) return '';

  if (direction === 'after') {
    return words.slice(0, count).map((s) => s.segment).join('');
  } else {
    return words.slice(-count).map((s) => s.segment).join('');
  }
}
