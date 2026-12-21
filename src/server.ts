import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { generateTextFragment } from './tools/generate.js';
import { checkFragmentUrl } from './tools/check.js';
import { highlightPdfTool } from './tools/highlight.js';
import { verifyClaims, findEvidence } from './tools/verify.js';

const hints = {
  source_version: z.string().optional().describe('以前の応答の本文バージョン'),
  start_index: z.number().int().nonnegative().optional().describe('抽出本文のUTF-16開始位置'),
  end_index: z.number().int().positive().optional().describe('終了位置（含まない）'),
  page_hint: z.number().int().positive().optional().describe('PDFの開始ページ（1から）'),
};

export function createServer(): McpServer {
  const server = new McpServer({
    name: 'text-fragment',
    version: '1.5.0',
    description: `Cite-Fragment: ソース文書の主張を検証し、該当箇所に直接ジャンプできる引用リンクを生成するMCPサーバー。
調査・リサーチタスクにおいて、AIの回答に含まれる主張を一次ソースで裏付けるために使用する。

## いつ使うか
- Web検索結果を引用して主張を書いたとき → verify_claims で一括検証
- 単一の引用リンクが必要なとき → generate_text_fragment
- PDFの該当箇所にハイライトを付けたいとき → highlight_pdf
- 既存のFragment URLが有効か確認したいとき → check_fragment_url

## 重要な設計思想
- NOT_FOUND は原文一致を確認できなかったことを示す。verified は引用文の一致のみを示し、意味の支持は未評価。
- matched_text / surrounding_context を使って、主張が正確な引用か意訳かを判断せよ。
- 1つの文書に複数の主張がある場合は verify_claims を使え（ページを1回だけ取得する）。`,
  });

  const top_k = z.number().int().min(1).max(5).optional().describe('返す根拠候補数。既定3件');
  server.tool(
    'find_evidence',
    'HTMLまたはPDFから根拠候補をローカル検索する。候補は意味上の支持を保証しない。',
    {
      url: z.string().url(),
      claim: z.string().min(1).max(4000),
      quote: z.string().min(1).max(4000).optional(),
      top_k,
      lang: z.enum(['ja', 'en']).optional(),
    },
    async ({ top_k, ...input }) => ({
      content: [{ type: 'text' as const, text: JSON.stringify(await findEvidence(input, top_k)) }],
    }),
  );

  // ─── Primary tool: Batch claim verification ───
  server.tool(
    'verify_claims',
    `複数の主張を一括でソース文書と照合し、引用原文の存在を調べる。quoteがあればclaimの代わりにquoteを照合し、statusは原文一致のみ。semanticは候補検索、verifyは意味の判定も要求する。assessmentがnot_evaluatedなら未評価。
同一URLへの主張は1回のfetchで処理するため、調査レポートの全主張を一度に検証できる。
各結果には fragment_url（該当箇所へのジャンプリンク）と surrounding_context（前後の文脈）を含む。`,
    {
      mode: z
        .enum(['exact', 'semantic', 'verify'])
        .optional()
        .describe('既定exact。semanticで根拠候補を検索し、verifyで支持・矛盾・情報不足を判定'),
      top_k,
      allow_external: z
        .boolean()
        .optional()
        .describe(
          '公開可能な主張・根拠のGoogle送信を明示的に許可。機密情報には指定しない。既定false',
        ),
      claims: z
        .array(
          z.object({
            url: z.string().url().describe('主張の出典URL（https://）'),
            ...hints,
            quote: z.string().min(1).optional().describe('検索元から得た原文'),
            claim: z
              .string()
              .min(1)
              .describe('検証したい引用テキスト（ソース文書の原文に近い表現を使うこと）'),
            lang: z.enum(['ja', 'en']).optional().describe('言語ヒント（省略時は自動検出）'),
          }),
        )
        .min(1)
        .max(20)
        .describe('検証する主張の配列（最大20件）'),
    },
    async ({ claims, ...options }) => {
      const result = await verifyClaims(claims, options);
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
      ...hints,
      source_text: z
        .string()
        .max(5000000)
        .optional()
        .describe('抽出済み全文。指定時は公開先を取得しない'),
      source_pages: z
        .array(z.string())
        .min(1)
        .optional()
        .describe('PDF各ページの本文。指定時は公開先を取得しない'),
      cited_text: z
        .string()
        .min(1)
        .describe('引用テキスト（ソースの原文をそのまま使うこと。意訳や要約ではなく原文）'),
      lang: z.enum(['ja', 'en']).optional().describe('言語ヒント（省略時は自動検出）'),
      context_count: z
        .number()
        .int()
        .positive()
        .optional()
        .describe('prefix/suffixの単位数（通常は省略でよい）'),
    },
    async (input) => {
      const result = await generateTextFragment(input);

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
      browser: z.boolean().optional().describe('Chromeで静的HTMLのハイライトを確認する'),
      fragment_url: z.string().url().describe('検証するFragment URL'),
    },
    async ({ fragment_url, browser }) => {
      const result = await checkFragmentUrl({ fragment_url, browser });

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
      lang: z.enum(['ja', 'en']).optional().describe('言語ヒント（省略時は自動検出）'),
      output_dir: z.string().optional().describe('保存先ディレクトリ（省略時はシステムtemp）'),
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
