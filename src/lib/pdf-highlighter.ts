import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { PDFDocument, rgb } from 'pdf-lib';
import { normalize } from './normalizer/index.js';
import { execFile } from 'child_process';
import { writeFile, readFile, unlink } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';
import { promisify } from 'util';
import type { Lang } from '../types.js';

const execFileAsync = promisify(execFile);

interface TextRect {
  pageIndex: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface HighlightResult {
  pdfBytes: Uint8Array;
  pageNumber: number;
  matchCount: number;
}

export async function highlightPdf(
  pdfBuffer: Buffer,
  citedText: string,
  lang: Lang,
): Promise<HighlightResult | null> {
  const effectiveLang = lang === 'unknown' ? 'en' : lang;

  // 1. Find text coordinates using pdfjs-dist
  const rects = await findTextRects(pdfBuffer, citedText, effectiveLang);
  if (rects.length === 0) return null;

  // 2. Decrypt PDF if encrypted, then load with pdf-lib
  const decryptedBuffer = await decryptPdf(pdfBuffer);
  const pdfDoc = await PDFDocument.load(decryptedBuffer);
  const pages = pdfDoc.getPages();

  const highlightedPages = new Set<number>();

  for (const rect of rects) {
    const page = pages[rect.pageIndex];
    if (!page) continue;

    // PDF coordinate system: origin at bottom-left
    // pdfjs-dist transform y is already in PDF coordinates (from bottom)
    const annotY = rect.y;
    const padding = 2;

    // Create highlight annotation
    page.drawRectangle({
      x: rect.x - padding,
      y: annotY - padding,
      width: rect.width + padding * 2,
      height: rect.height + padding * 2,
      color: rgb(1, 1, 0), // yellow
      opacity: 0.35,
    });

    highlightedPages.add(rect.pageIndex + 1);
  }

  const pdfBytes = await pdfDoc.save();
  const firstPage = Math.min(...highlightedPages);

  return {
    pdfBytes,
    pageNumber: firstPage,
    matchCount: rects.length,
  };
}

async function decryptPdf(pdfBuffer: Buffer): Promise<Buffer> {
  // Try loading directly first
  try {
    await PDFDocument.load(pdfBuffer);
    return pdfBuffer; // Not encrypted, use as-is
  } catch {
    // Encrypted — try qpdf to decrypt
  }

  const tmpIn = join(tmpdir(), `mcp-pdf-in-${Date.now()}.pdf`);
  const tmpOut = join(tmpdir(), `mcp-pdf-out-${Date.now()}.pdf`);

  try {
    await writeFile(tmpIn, pdfBuffer);
    await execFileAsync('qpdf', ['--decrypt', tmpIn, tmpOut]);
    return await readFile(tmpOut);
  } catch {
    // qpdf not available or failed — try ignoreEncryption as last resort
    return pdfBuffer;
  } finally {
    await unlink(tmpIn).catch(() => {});
    await unlink(tmpOut).catch(() => {});
  }
}

async function findTextRects(
  pdfBuffer: Buffer,
  citedText: string,
  lang: Lang,
): Promise<TextRect[]> {
  const normalizedCited = normalize(citedText, lang);
  const doc = await getDocument({ data: new Uint8Array(pdfBuffer) }).promise;
  const rects: TextRect[] = [];

  try {
    for (let i = 0; i < doc.numPages; i++) {
      const page = await doc.getPage(i + 1);
      const textContent = await page.getTextContent();

      // Build a sequence of text items with their positions
      const items: Array<{
        str: string;
        normalizedStr: string;
        x: number;
        y: number;
        width: number;
        height: number;
      }> = [];

      for (const item of textContent.items) {
        if (!('str' in item) || !item.str) continue;
        const transform = (item as Record<string, unknown>).transform as number[];
        items.push({
          str: item.str,
          normalizedStr: normalize(item.str, lang),
          x: transform[4],
          y: transform[5],
          width: (item as Record<string, unknown>).width as number ?? 0,
          height: Math.abs(transform[3]),
        });
      }

      // Strategy 1: exact match within a single text item
      for (const item of items) {
        if (item.normalizedStr.includes(normalizedCited)) {
          rects.push({
            pageIndex: i,
            x: item.x,
            y: item.y,
            width: item.width,
            height: item.height,
          });
        }
      }

      // Strategy 2: match spanning multiple consecutive items
      if (rects.filter((r) => r.pageIndex === i).length === 0) {
        const concatenated = items.map((it) => it.normalizedStr).join('');
        let searchFrom = 0;
        while (true) {
          const idx = concatenated.indexOf(normalizedCited, searchFrom);
          if (idx === -1) break;

          // Map back to item ranges
          let charCount = 0;
          let startItem = -1;
          let endItem = -1;
          for (let j = 0; j < items.length; j++) {
            const itemEnd = charCount + items[j].normalizedStr.length;
            if (startItem === -1 && itemEnd > idx) startItem = j;
            if (itemEnd >= idx + normalizedCited.length) {
              endItem = j;
              break;
            }
            charCount = itemEnd;
          }

          if (startItem >= 0 && endItem >= 0) {
            // Highlight all items in the range
            for (let j = startItem; j <= endItem; j++) {
              rects.push({
                pageIndex: i,
                x: items[j].x,
                y: items[j].y,
                width: items[j].width,
                height: items[j].height,
              });
            }
          }

          searchFrom = idx + 1;
        }
      }
    }
  } finally {
    await doc.destroy();
  }

  return rects;
}
