import { Readability } from '@mozilla/readability';
import { parseHTML } from 'linkedom';

export function extractText(html: string, url: string): string {
  const { document } = parseHTML(html);

  // Set the URL for Readability
  const base = document.createElement('base');
  base.setAttribute('href', url);
  document.head.appendChild(base);

  const reader = new Readability(document as unknown as Document);
  const article = reader.parse();

  if (article?.textContent) {
    return article.textContent;
  }

  // Fallback: use body.textContent
  return document.body?.textContent ?? '';
}
