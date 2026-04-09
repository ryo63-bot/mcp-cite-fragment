export function getContextEn(
  text: string,
  direction: 'before' | 'after',
  count: number,
): string {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (direction === 'after') {
    return words.slice(0, count).join(' ');
  } else {
    return words.slice(-count).join(' ');
  }
}
