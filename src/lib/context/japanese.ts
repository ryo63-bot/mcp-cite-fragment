export function getContextJa(text: string, direction: 'before' | 'after', count: number): string {
  const segmenter = new Intl.Segmenter('ja', { granularity: 'word' });
  const segments = [...segmenter.segment(text)];
  const words = segments.filter((s) => s.isWordLike);

  if (words.length === 0) return '';

  if (direction === 'after') {
    const last = words[Math.min(count, words.length) - 1];
    return text.slice(0, last.index + last.segment.length).trim();
  } else {
    return text.slice(words[Math.max(0, words.length - count)].index).trim();
  }
}
