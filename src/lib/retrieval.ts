import type { documentFor } from './documents.js';
import { buildFragment } from './fragment.js';
import { normalize } from './normalizer/index.js';

type Document = ReturnType<typeof documentFor>;
export interface Candidate {
  id: string;
  source_version: string;
  start_index: number;
  end_index: number;
  text: string;
  kind: 'paragraph' | 'heading' | 'table_row';
  heading?: string;
  page_number?: number;
  score: number;
  fragment_url?: string;
}

function tokens(text: string) {
  const terms: string[] = [];
  const normalized = normalize(text, 'ja');
  // Keep identifiers such as 第20部門 distinct from a percentage in another row.
  for (const m of normalized.matchAll(/[\p{Script=Han}a-z]{0,5}\d+(?:[\p{Script=Han}a-z%]+)?/gu)) {
    if (!/^\d+$/.test(m[0])) terms.push(m[0]);
  }
  for (const word of normalized.match(/[a-z0-9]+|[\p{Script=Han}\p{Script=Hiragana}ー]+/gu) ?? []) {
    if (/^[a-z0-9]/.test(word)) {
      if (!/^(a|the|of|in|to|was|is|and|for|on|by)$/.test(word)) terms.push(word);
    } else {
      const chars = Array.from(word);
      if (chars.length === 1) terms.push(word);
      for (let i = 1; i < chars.length; i++) terms.push(chars[i - 1] + chars[i]);
    }
  }
  return terms;
}

function* sections(doc: Document) {
  let offset = 0;
  for (const page of doc.pages ?? [{ text: doc.text, pageNumber: undefined }]) {
    let heading: string | undefined;
    for (const match of page.text.matchAll(/[^\n]+/g)) {
      const line = match[0].trim();
      if (!line) continue;
      const kind: Candidate['kind'] = doc.labels?.get(line.replace(/\s+/g, ' ')) ?? 'paragraph';
      if (kind === 'heading') heading = line.slice(0, 120);
      const base = offset + match.index! + match[0].indexOf(line);
      for (let i = 0; i < line.length; ) {
        let end = Math.min(i + 480, line.length);
        if (end < line.length) {
          const cut = Math.max(line.lastIndexOf('。', end - 1), line.lastIndexOf(' ', end - 1));
          if (cut > i + 240) end = cut + 1;
          if (/[\uD800-\uDBFF]/.test(line[end - 1])) end--;
        }
        const text = line.slice(i, end).trimEnd();
        if (text)
          yield {
            text,
            kind,
            heading: kind === 'heading' ? undefined : heading,
            page_number: page.pageNumber,
            start_index: base + i,
            end_index: base + i + text.length,
          };
        i = end;
        while (i < line.length && /\s/.test(line[i])) i++;
      }
    }
    offset += page.text.length + 1;
  }
}

// Index only the terms needed by this batch. Discard postings after ranking.
export function retrieve(
  doc: Document,
  url: string,
  queries: { claim: string; quote?: string; start_index?: number }[],
  k: number,
) {
  const sets = queries.map((q) => new Set(tokens(q.claim + ' ' + (q.quote ?? ''))));
  const wanted = new Set(sets.flatMap((s) => [...s]));
  const rows: Omit<Candidate, 'id' | 'score' | 'source_version'>[] = [];
  for (const row of sections(doc)) {
    if (rows.length >= 50000) throw new RangeError('Too many document sections');
    rows.push(row);
  }
  const postings = new Map<string, number[]>();
  let total = 0;
  const lengths = rows.map((row, i) => {
    const terms = tokens((row.heading ?? '') + ' ' + row.text);
    total += terms.length;
    const counts = new Map<string, number>();
    for (const t of terms) if (wanted.has(t)) counts.set(t, (counts.get(t) ?? 0) + 1);
    for (const [term, n] of counts) {
      const list = postings.get(term) ?? [];
      list.push(i, n);
      postings.set(term, list);
    }
    return terms.length;
  });
  const avg = total / rows.length || 1;
  return sets.map((set, q) => {
    const scores = new Float64Array(rows.length);
    for (const term of set) {
      const list = postings.get(term);
      if (!list) continue;
      const idf = Math.log((rows.length + 1) / (list.length / 2 + 0.5));
      for (let j = 0; j < list.length; j += 2) {
        const i = list[j],
          f = list[j + 1];
        scores[i] += (idf * f * 2.2) / (f + 1.2 * (0.25 + (0.75 * lengths[i]) / avg));
      }
    }
    const pin = queries[q].start_index;
    const exact =
      pin === undefined ? -1 : rows.findIndex((r) => r.start_index <= pin && pin < r.end_index);
    const ranked: number[] = [];
    for (let i = 0; i < rows.length; i++) {
      if (!scores[i] && i !== exact) continue;
      const at = ranked.findIndex((j) => i === exact || (j !== exact && scores[i] > scores[j]));
      if (at >= 0) ranked.splice(at, 0, i);
      else if (ranked.length < k) ranked.push(i);
      if (ranked.length > k) ranked.pop();
    }
    return ranked.map((i): Candidate => {
      const r = rows[i];
      const fragment = r.page_number
        ? '#page=' + r.page_number
        : buildFragment({
            citedText: r.text,
            lang: doc.lang,
            isUnique: true,
            contextBefore: '',
            contextAfter: '',
          });
      const link = url + fragment;
      return {
        ...r,
        id: 'p' + r.start_index + '_' + r.end_index,
        source_version: doc.source_version,
        score: +scores[i].toFixed(5),
        ...(link.length <= 2000 &&
          (r.page_number || doc.text.indexOf(r.text) === doc.text.lastIndexOf(r.text)) && {
            fragment_url: link,
          }),
      };
    });
  });
}
