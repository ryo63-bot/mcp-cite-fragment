import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { generateTextFragment } from './tools/generate.js';
import { checkFragmentUrl } from './tools/check.js';
import { highlightPdfTool } from './tools/highlight.js';
import { verifyClaims } from './tools/verify.js';

export function createServer(): McpServer {
  const server = new McpServer({
    name: 'text-fragment',
    version: '1.1.0',
    description: `Cite-Fragment: ソース文書の主張を検証し、該当箇所に直接ジャンプできる引用リンクを生成するMCPサーバー。
調査・リサーチタスクにおいて、AIの回答に含まれる主張を一次ソースで裏付けるために使用する。

## いつ使うか
- Web検索結果を引用して主張を書いたとき → verify_claims で一括検証
- 単一の引用リンクが必要なとき → generate_text_fragment
- PDFの該当箇所にハイライトを付けたいとき → highlight_pdf
- 既存のFragment URLが有効か確認したいとき → check_fragment_url

## 重要な設計思想
- NOT_FOUND は「主張がソースに裏付けられない」ことを意味する。ユーザーに明示せよ。
- matched_text / surrounding_context を使って、主張が正確な引用か意訳かを判断せよ。
- 1つの文書に複数の主張がある場合は verify_claims を使え（ページを1回だけ取得する）。`,
  });

  // ─── Primary tool: Batch claim verification ───
  server.tool(
    'verify_claims',
    `複数の主張を一括でソース文書と照合し、各主張の裏付けを検証する。
同一URLへの主張は1回のfetchで処理するため、調査レポートの全主張を一度に検証できる。
各結果には fragment_url（該当箇所へのジャンプリンク）と surrounding_context（前後の文脈）を含む。`,
    {
      claims: z
        .array(
          z.object({
            url: z.string().url().describe('主張の出典URL（https://）'),
            claim: z
              .string()
              .min(1)
              .describe(
                '検証したい引用テキスト（ソース文書の原文に近い表現を使うこと）',
              ),
            lang: z
              .enum(['ja', 'en'])
              .optional()
              .describe('言語ヒント（省略時は自動検出）'),
          }),
        )
        .min(1)
        .max(20)
        .describe('検証する主張の配列（最大20件）'),
    },
    async ({ claims }) => {
      const result = await verifyClaims(claims);
      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify(result, null, 2),
          },
        ],
      };
    },
  );

  // ─── Single citation: generate fragment URL ───
  server.tool(
    'generate_text_fragment',
    `ソース文書（HTML/PDF）から引用テキストの該当箇所にジャンプできるURLを生成する。
成功時は fragment_url に加え、matched_text（実際にマッチした原文）と surrounding_context（前後100文字の文脈）を返す。
NOT_FOUNDの場合、主張がソースの原文と一致しない可能性がある。原文に近い表現で再試行せよ。`,
    {
      url: z.string().url().describe('出典URL（https:// のみ。PDFも対応）'),
      cited_text: z
        .string()
        .min(1)
        .describe(
          '引用テキスト（ソースの原文をそのまま使うこと。意訳や要約ではなく原文）',
        ),
      lang: z
        .enum(['ja', 'en'])
        .optional()
        .describe('言語ヒント（省略時は自動検出）'),
      context_count: z
        .number()
        .int()
        .positive()
        .optional()
        .describe('prefix/suffixの単位数（通常は省略でよい）'),
    },
    async ({ url, cited_text, lang, context_count }) => {
      const result = await generateTextFragment({
        url,
        cited_text,
        lang,
        context_count,
      });

      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify(result, null, 2),
          },
        ],
      };
    },
  );

  // ─── Fragment URL validation ───
  server.tool(
    'check_fragment_url',
    `生成済みのFragment URLが現在も有効かを検証する。ページが更新されてテキストが消えた場合にも検出できる。`,
    {
      fragment_url: z
        .string()
        .url()
        .describe('検証するFragment URL'),
    },
    async ({ fragment_url }) => {
      const result = await checkFragmentUrl({ fragment_url });

      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify(result, null, 2),
          },
        ],
      };
    },
  );

  // ─── PDF highlight annotation ───
  server.tool(
    'highlight_pdf',
    `PDFをダウンロードし、引用テキストの該当箇所に黄色ハイライト注釈を追加して保存する。
レビュー用にPDFの該当箇所を視覚的にマークしたい場合に使用する。`,
    {
      url: z.string().url().describe('PDF URL（.pdfで終わるURL）'),
      cited_text: z.string().min(1).describe('ハイライトするテキスト'),
      lang: z
        .enum(['ja', 'en'])
        .optional()
        .describe('言語ヒント（省略時は自動検出）'),
      output_dir: z
        .string()
        .optional()
        .describe('保存先ディレクトリ（省略時はシステムtemp）'),
    },
    async ({ url, cited_text, lang, output_dir }) => {
      const result = await highlightPdfTool({
        url,
        cited_text,
        lang,
        output_dir,
      });

      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify(result, null, 2),
          },
        ],
      };
    },
  );

  return server;
}
