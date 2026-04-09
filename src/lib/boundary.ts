const BLOCK_BOUNDARY_PATTERN = /\n{2,}|。\s*\n|\.[\s]{2,}/;

export function truncateAtBlockBoundary(
  text: string,
  direction: 'before' | 'after',
): string {
  if (direction === 'before') {
    const lastBoundary = text.search(
      new RegExp(`(?:${BLOCK_BOUNDARY_PATTERN.source})[^]*$`),
    );
    return lastBoundary >= 0 ? text.slice(lastBoundary).trimStart() : text;
  } else {
    const match = text.match(BLOCK_BOUNDARY_PATTERN);
    return match && match.index !== undefined
      ? text.slice(0, match.index).trimEnd()
      : text;
  }
}
