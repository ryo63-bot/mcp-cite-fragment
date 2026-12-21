import { PDFParse } from 'pdf-parse';

export interface PdfPage {
  pageNumber: number;
  text: string;
}

export interface PdfExtractResult {
  pages: PdfPage[];
  fullText: string;
}

export async function extractPdfText(buffer: Buffer): Promise<PdfExtractResult> {
  const parser = new PDFParse({ data: new Uint8Array(buffer) });

  try {
    const result = await parser.getText();

    const pages: PdfPage[] = result.pages.map((p) => ({
      pageNumber: p.num,
      text: p.text.trim(),
    }));

    return {
      pages,
      fullText: pages.map((page) => page.text).join('\n'),
    };
  } finally {
    await parser.destroy();
  }
}

export function pdfRange(pages: PdfPage[], start: number, end: number) {
  let offset = 0;
  let first: number | undefined;
  for (const page of pages) {
    const limit = offset + page.text.length;
    if (start < limit) first ??= page.pageNumber;
    if (end <= limit) {
      return {
        page_number: first,
        ...(first !== page.pageNumber && { end_page_number: page.pageNumber }),
      };
    }
    offset = limit + 1; // fullText joins pages with one newline
  }
  throw new RangeError('Invalid PDF match offsets');
}
