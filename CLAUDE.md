# Cite-Fragment MCP Server

ソース文書の主張を検証し、該当箇所にジャンプできる引用リンクを生成するMCPサーバー。
W3C Text Fragments (`#:~:text=`) + PDF `#page=N` 対応。

## Quick Start

```bash
npm install
npm run build
npm start
```

## Build & Run

```bash
npm run build        # TypeScriptコンパイル (dist/ に出力)
npm run dev          # tsx で開発実行
npm start            # コンパイル済みの dist/index.js を実行
```

### Docker

```bash
docker compose up --build       # コンテナでビルド＆起動
docker compose up -d            # バックグラウンド起動
```

## Test

```bash
npm test             # 全テスト実行 (vitest)
npm run test:unit    # ユニットテストのみ
npm run test:integ   # 統合テストのみ
npm run test:watch   # watchモード
```

## Lint & Format

```bash
npm run lint         # ESLint
npm run lint:fix     # ESLint 自動修正
npm run format       # Prettier
```

## Architecture

- `src/index.ts` - エントリポイント
- `src/server.ts` - MCPサーバー初期化・4ツール登録
- `src/tools/` - MCPツール定義 (verify, generate, check, highlight)
- `src/lib/` - コアロジック (fetcher, extractor, pdf-extractor, pdf-highlighter, normalizer, matcher, context, fragment, boundary, detector)
- `src/types.ts` - 型定義

## Tools

| ツール | 用途 |
|---|---|
| `verify_claims` | 複数主張を一括検証（同一URLは1回fetch） |
| `generate_text_fragment` | 単一引用リンク生成 (HTML: `#:~:text=`, PDF: `#page=N`) |
| `check_fragment_url` | Fragment URL有効性検証 |
| `highlight_pdf` | PDFに黄色ハイライト注釈を追加して保存 |

## Conventions

- Node.js 18+ 必須 (`Intl.Segmenter` 日本語対応)
- PDF暗号化解除に `qpdf` が必要（オプション）
- テストは vitest を使用。ファイル名は `*.test.ts`
- 日本語・英語それぞれに正規化・context抽出の専用モジュールがある
- エラーは `GenerateErrorCode` 型で統一 (NOT_FOUND, FETCH_FAILED, INVALID_URL, TEXT_TOO_SHORT, ENCODE_TOO_LONG)
- MCP stdio 接続のみ対応
- 出力に `matched_text` / `surrounding_context` を含み、主張の正確性を判断可能

## Key Dependencies

- `@modelcontextprotocol/sdk` - MCP公式SDK
- `@mozilla/readability` - HTML本文抽出
- `linkedom` - サーバーサイドDOM
- `pdf-parse` - PDFテキスト抽出（ページ単位）
- `pdf-lib` - PDFハイライト注釈追加
- `zod` - スキーマバリデーション

## Spec

詳細な仕様書は `docs/req.md` を参照。
