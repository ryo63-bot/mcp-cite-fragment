import { Readability } from '@mozilla/readability';
import { parseHTML } from 'linkedom';

export function extractText(html: string, url: string): string {
  return extractArticle(html, url).text;
}

export function extractArticle(html: string, url: string) {
  const { document } = parseHTML(html);

  // Set the URL for Readability
  const base = document.createElement('base');
  base.setAttribute('href', url);
  document.head.appendChild(base);

  const labels = new Map<string, 'heading' | 'table_row'>();
  for (const el of document.querySelectorAll('h1,h2,h3,h4,h5,h6,tr')) {
    if (el.localName === 'tr') {
      for (const cell of el.querySelectorAll('td,th')) cell.after(document.createTextNode(' '));
    }
    const label = el.textContent?.replace(/\s+/g, ' ').trim();
    if (label) labels.set(label, el.localName === 'tr' ? 'table_row' : 'heading');
  }
  // Keep paragraph boundaries after Readability flattens the DOM.
  for (const block of document.querySelectorAll(
    'p, h1, h2, h3, h4, h5, h6, li, tr, div, section, blockquote, pre',
  )) {
    block.after(document.createTextNode('\n\n'));
  }
  const reader = new Readability(document as unknown as Document);
  const article = reader.parse();

  return { text: article?.textContent || document.body?.textContent || '', labels };
}
