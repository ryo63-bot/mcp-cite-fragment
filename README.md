# Cite-Fragment MCP Server

AIが生成する調査レポートの主張をソース文書で裏付け、該当箇所に直接ジャンプできる引用リンクを生成するMCPサーバー。

W3C [Text Fragments](https://wicg.github.io/scroll-to-text-fragment/) (`#:~:text=`) とPDFページリンク (`#page=N`) を活用し、引用の透明性を確保する。

## 解決する課題

AIがWeb検索結果を引用する際、ソースURLは提示されるが **ページ内のどの箇所を参照しているかは不明瞭** である。ユーザーが事実確認するには長いページをスクロールして該当箇所を探す必要があり、ファクトチェックのコストが高い。

```
Before: [Source](https://example.com/article)
After:  [Source](https://example.com/article#:~:text=引用テキスト)
        クリックすると該当箇所が黄色ハイライトされた状態で表示される
```

[v1.3〜v1.5の拡張方針と認証設計](docs/gemini-decisions.md) に従い、原文照合と根拠検索はGoogle認証なしで動作する。Gemini Decision 2 による評価は明示的に有効化した場合だけ使う。

## 提供ツール

| ツール | 用途 | 主な利用シーン |
|---|---|---|
| `find_evidence` | 根拠候補をローカル検索 | 引用の原文が分からない場合 |
| `verify_claims` | 複数の主張を一括でソース文書と照合 | 調査レポートの全主張を一度に検証 |
| `generate_text_fragment` | 単一の引用テキストからFragment URLを生成 | 個別の引用リンク作成 |
| `check_fragment_url` | 生成済みFragment URLの有効性検証 | ページ更新後のリンク切れ確認 |
| `highlight_pdf` | PDF内の該当テキストに黄色ハイライト注釈を追加して保存 | レビュー用のPDF配布 |

### `find_evidence` と意味判定

原文が不明なときは `find_evidence` に次の形式で渡す。

```json
{"url":"https://example.org/report","claim":"営業利益が約2割伸びた","top_k":3}
```

出典の取得後、候補をローカルで順位付けする。日本語の文字2-gramと英数語を使い、BM25で検索する。完全一致がある場合はその開始位置の候補を優先する。`top_k` は1〜5、既定3。候補の `score` は検索スコアであり支持確率ではない。`source_version` と `id` の組で原文範囲を特定する。HTMLでは見出しや表行、PDFではページ番号を取得できる範囲で保持する。同じ抜粋が複数ある場合やURLが長すぎる場合、HTML候補のリンクを省略する。文字の重なりがない意訳は検索できないことがある。

`verify_claims` の `mode` は以下から選ぶ。

| モード | ローカル処理 | Google送信を許可した場合 |
|---|---|---|
| `exact`（既定） | 原文照合 | 送信しない |
| `semantic` | 原文照合と根拠候補検索 | 根拠候補の選択（selected / no_match） |
| `verify` | 原文照合と根拠候補検索 | 支持・矛盾・情報不足の判定（supported / contradicted / insufficient） |

```json
{
  "mode": "verify",
  "allow_external": true,
  "claims": [{"url":"https://example.org/report","claim":"営業利益が約2割伸びた"}]
}
```

`status` と `summary` は従来どおり原文の一致だけを示す。意訳では `status: not_found` と `assessment.status: supported` が両立する。`candidates` は検索結果、`evidence` はモデルが選んだ候補。未許可・障害・判断保留時は `assessment.status: not_evaluated` と `reason` を確認する。判定は抽出した候補の範囲に限られる。公開前に必ず原文を確認する。

Google送信には運用者による [ADCと公開URLの設定](docs/gemini-decisions.md) と、リクエストごとの `allow_external: true` が必要。送信可能な公開情報だけを対象とし、機密情報には指定しない。

### `verify_claims` (推奨: 調査タスクのメインツール)

複数の主張を一括でソース文書と照合する。1回の呼び出しで最大4件（同一オリジンは最大2件）を並列取得し、入力順で結果を返す。同一URLは取得に失敗してもバッチ内では再取得せず、次の呼び出しで再試行する。正規化した本文は言語ごとに再利用する。

同じプロセスの `verify_claims` と `generate_text_fragment` 間では、抽出した本文が25万文字以下の文書を最大16件保持する。配信元の `max-age` の範囲内で最長60秒間再利用し、期限切れや `no-cache` の場合はETagがあれば条件付きで再取得する。`no-store`、`private`、Vary、Set-Cookie付きの応答は保存しない。

PDFの引用が複数ページにまたがる場合、`verify_claims` と `generate_text_fragment` は開始ページの `page_number` に加えて `end_page_number` を返す。リンクは開始ページを開く。

```json
// 入力
{
  "claims": [
    {"url": "https://example.com/article", "claim": "actual text from the source", "lang": "en"},
    {"url": "https://example.com/article", "claim": "another claim from same page"},
    {"url": "https://example.jp/doc.pdf",  "claim": "PDF内のテキスト", "lang": "ja"}
  ]
}

// 出力
{
  "results": [
    {
      "claim": "actual text from the source",
      "url": "https://example.com/article",
      "status": "verified",
      "fragment_url": "https://example.com/article#:~:text=actual%20text%20from%20the%20source",
      "matched_text": "actual text from the source",
      "surrounding_context": "...preceding text actual text from the source following text..."
    },
    {
      "claim": "another claim from same page",
      "status": "not_found",
      "message": "引用テキストがページ内に見つかりません"
    },
    {
      "claim": "PDF内のテキスト",
      "status": "verified",
      "fragment_url": "https://example.jp/doc.pdf#page=5",
      "page_number": 5,
      "matched_text": "PDF内のテキスト",
      "surrounding_context": "...前後100文字の文脈..."
    }
  ],
  "summary": { "total": 3, "verified": 2, "not_found": 1, "fetch_failed": 0 }
}
```

**出力フィールドの意味:**

| フィールド | 意味 |
|---|---|
| `status` | `verified` = ソースに存在, `not_found` = 見つからない, `fetch_failed` = ページ取得失敗 |
| `matched_text` | ソース上で実際にマッチしたテキスト（正規化前の原文） |
| `surrounding_context` | マッチ箇所の前後100文字。主張が正確な引用か意訳かを判断するために使用 |
| `fragment_url` | 該当箇所に直接ジャンプするURL（HTML: `#:~:text=...`, PDF: `#page=N`） |

### `generate_text_fragment`

単一の引用テキストからFragment URLを生成する。

```json
// 入力
{ "url": "https://example.com/article", "cited_text": "引用テキスト", "lang": "ja" }

// 出力 (成功)
{
  "fragment_url": "https://example.com/article#:~:text=引用テキスト",
  "detected_lang": "ja",
  "is_unique": true,
  "context_used": false,
  "match_count": 1,
  "matched_text": "引用テキスト",
  "surrounding_context": "...前後の文脈..."
}

// 出力 (エラー)
{
  "error": "NOT_FOUND",
  "message": "引用テキストがページ内に見つかりません",
  "suggestion": "引用テキストを短縮して再試行してください"
}
```

### 引用元の情報を再利用する

`verify_claims` の各要素に `quote` を指定すると、その原文を検索する。例えば `{"url":"https://example.org/news","claim":"売上が伸びた","quote":"売上高は前年比10%増加した"}` の場合、`verified` は quote の文字列照合が成功したことを示す。意味判定は `assessment` に分けて返す。

両ツールとも、結果の `source_version`（抽出本文のSHA-256）、`start_index` と `end_index`（UTF-16、0起点、終端を含まない）、PDFの `page_number`（入力名は `page_hint`、1起点）を次回の入力に使える。PDF本文は各ページを改行1つで連結する。引用文との一致を確認し、位置が使えた場合に `hint_used: true` を返す。版違い・位置不一致で複数候補が残ると単発生成は `AMBIGUOUS`、一括照合は `not_found` と理由を返す。位置指定を省略した場合は従来どおり先頭候補を使用する。

`generate_text_fragment` には抽出済みの全文も渡せる。HTMLは `source_text`、PDFはページ順の文字列配列 `source_pages` を使う。

```json
{"url":"https://example.org/report.pdf","source_pages":["表紙","売上高は前年比10%増加した"],"page_hint":2,"cited_text":"売上高は前年比10%増加した"}
```

この場合はネットワーク接続も共有キャッシュへの書き込みも行わない。`source_origin: "provided"` は公開先未確認、`"remote"` はサーバーが取得した文書（キャッシュ含む）を示す。

### `check_fragment_url`

```json
{"fragment_url":"https://example.org/news#:~:text=quick%20brown,fox","browser":true}
```

HTMLの単一のtextディレクティブが対象。文書キャッシュを破棄して再取得し、前後の文脈・開始句・終了句を確認する。通常は抽出本文の照合結果を `valid` として返す。ブラウザの単語境界などは再現しない。

`browser: true` の場合は別ページからリンクをクリックしてChromeの画面内でハイライトの色が変化するかを確認する。`valid` は表示を検出した場合だけtrueとなる。本文照合結果は `text_found` で別途確認できる。`browser_status` は highlighted、not_highlighted、unavailable（Chrome起動・実行失敗）、not_run（入力・取得エラー）、not_requested のいずれか。重複箇所の意味上の正しさは判定しない。

Chromeのインストールが必要。別の実行ファイルには環境変数 `CITE_CHROME_PATH` を設定する。標準DockerイメージにChromeは含まれない。隔離したブラウザに取得済みHTMLを渡し、JavaScriptや外部リソースを無効化するため、動的ページや外部CSS適用後の実表示とは異なる場合がある。PDFビューアは対象外。

### 性能計測

- `npm run bench:decisions` で20件の直列処理と一括処理を比較する。既定は模擬判定。[実APIの計測手順と結果](docs/gemini-decisions.md) も参照。
- `npm run bench` で模擬通信と文字列検索のp50・p95を計測する。初回を除く20回。実サイトへの接続は行わない。
- `npm run test:browser` で日英・段落間の移動と不成立の例をChromeで検証する。
- `CITE_METRICS=1 npm start` で処理ごとの経過時間（ms）を標準エラーにJSON出力する。URL・本文は計測ログに含めない。並列区間の合計とバッチ全体の所要時間は異なる。

### `highlight_pdf`

```json
// 入力
{ "url": "https://example.jp/doc.pdf", "cited_text": "ハイライトするテキスト", "lang": "ja" }

// 出力
{
  "file_path": "/tmp/mcp-text-fragment/doc_highlighted.pdf",
  "page_number": 5,
  "match_count": 3,
  "detected_lang": "ja"
}
```

## セットアップ

### 前提条件

- Node.js 20.16以降の20系、または22.3以上（PDF解析の要件。22系推奨）
- `qpdf` (暗号化PDFのハイライトに必要。オプション)

```bash
# macOS
brew install qpdf

# Ubuntu/Debian
apt-get install qpdf
```

### Claude Code

以下は GitHub Releases の v1.5.0 配布ファイルを直接指定する。

```bash
claude mcp add --transport stdio cite-fragment -- npx -y https://github.com/ryo63-bot/mcp-cite-fragment/releases/download/v1.5.0/mcp-cite-fragment-1.5.0.tgz
```

これだけで完了。次回の Claude Code セッションから `verify_claims` 等のツールが利用可能になる。

**スコープの選択:**

```bash
# ローカル (デフォルト) — このプロジェクトの自分だけ
claude mcp add --transport stdio cite-fragment -- npx -y https://github.com/ryo63-bot/mcp-cite-fragment/releases/download/v1.5.0/mcp-cite-fragment-1.5.0.tgz

# プロジェクト共有 — .mcp.json に保存、チーム全員が利用可能
claude mcp add --transport stdio --scope project cite-fragment -- npx -y https://github.com/ryo63-bot/mcp-cite-fragment/releases/download/v1.5.0/mcp-cite-fragment-1.5.0.tgz

# ユーザー全体 — すべてのプロジェクトで利用可能
claude mcp add --transport stdio --scope user cite-fragment -- npx -y https://github.com/ryo63-bot/mcp-cite-fragment/releases/download/v1.5.0/mcp-cite-fragment-1.5.0.tgz
```

### Claude Desktop

1. Settings → Developer → Edit Config を開く
2. `claude_desktop_config.json` に以下を追加:

```json
{
  "mcpServers": {
    "cite-fragment": {
      "command": "npx",
      "args": ["-y", "https://github.com/ryo63-bot/mcp-cite-fragment/releases/download/v1.5.0/mcp-cite-fragment-1.5.0.tgz"]
    }
  }
}
```

設定ファイルの場所:

| OS | パス |
|---|---|
| macOS | `~/Library/Application Support/Claude/claude_desktop_config.json` |
| Windows | `%APPDATA%\Claude\claude_desktop_config.json` |
| Linux | `~/.config/Claude/claude_desktop_config.json` |

3. Claude Desktop を再起動

### 確認

```bash
# Claude Code の場合
claude mcp list
# cite-fragment: npx -y https://github.com/ryo63-bot/mcp-cite-fragment/releases/download/v1.5.0/mcp-cite-fragment-1.5.0.tgz - ✓ Connected と表示されれば成功
```

### ソースからビルド (開発者向け)

```bash
git clone --branch v1.5.0 https://github.com/ryo63-bot/mcp-cite-fragment
cd mcp-cite-fragment
npm ci
npm run build

# ローカルビルドを直接指定して接続
claude mcp add --transport stdio cite-fragment -- node dist/index.js
```

### Docker

```bash
docker compose up --build       # ビルド＆起動
docker compose up -d            # バックグラウンド起動
```

## Claudeへの指示例 (System Prompt)

```
Web検索で情報を引用する際、以下を実行すること:

1. 調査レポートを書き終えたら、全主張を verify_claims で一括検証する
2. status: "not_found" の主張はソースの原文を確認し、正確な表現に修正する
3. status: "verified" の主張は fragment_url をMarkdownリンクとして使用する
4. surrounding_context を確認し、主張が文脈的にも正確か検証する
5. PDFからの引用が重要な場合、highlight_pdf でハイライト付きPDFを保存する

書式例:
[Source](https://example.com/article#:~:text=引用テキスト)
```

## 対応コンテンツ

| コンテンツ種別 | Fragment形式 | 対応状況 |
|---|---|---|
| HTML (静的/SSR) | `#:~:text=...` | 対応 |
| PDF | `#page=N` | 対応 |
| PDF (暗号化) | `#page=N` + ハイライト | 対応 (qpdf必要) |
| SPA / CSR (React等) | - | 非対応 (Phase 2) |
| ログイン必須サイト | - | 非対応 |

## 言語対応

日本語と英語に最適化。言語は自動検出される（`lang` パラメータで明示指定も可能）。

| 処理 | 英語 | 日本語 |
|---|---|---|
| 正規化 | 小文字化 + 空白正規化 | 全角/半角統一 + カタカナ→ひらがな |
| Context抽出 | スペース区切り3語 | `Intl.Segmenter` 6形態素 |
| 長文閾値 | 60文字 → start,end形式 | 30文字 → start,end形式 |
| 最小引用長 | 5文字 | 4文字 |

## エラーコード

| コード | 意味 | 推奨対応 |
|---|---|---|
| `NOT_FOUND` | 引用テキストがソースに存在しない | ソースの原文を確認して再試行 |
| `FETCH_FAILED` | ページの取得に失敗 (403, timeout等) | ソースURLのみ提示 |
| `INVALID_URL` | https以外のURL | httpsのURLを使用 |
| `TEXT_TOO_SHORT` | 引用テキストが最小長未満 | より長いテキストを使用 |
| `ENCODE_TOO_LONG` | Fragment URL が2000文字超 | 引用テキストを短縮 |

## アーキテクチャ

```
┌──────────────────────────────────────────────────────────┐
│  Claude (Claude Code / Claude Desktop)                   │
│                                                          │
│  verify_claims([{url, claim}, ...])                      │
└───────────────────┬──────────────────────────────────────┘
                    │ stdio (JSON-RPC)
┌───────────────────▼──────────────────────────────────────┐
│  Cite-Fragment MCP Server (Node.js 22推奨)                  │
│                                                          │
│  ┌─────────────────────────────────────────────────────┐ │
│  │  Tools                                              │ │
│  │  find_evidence | verify_claims | generate | check | highlight_pdf   │ │
│  └─────────────────────┬───────────────────────────────┘ │
│                        ↓                                 │
│  ┌─────────────────────────────────────────────────────┐ │
│  │  Core Pipeline                                      │ │
│  │                                                     │ │
│  │  fetcher ─→ extractor (HTML) ─→ detector            │ │
│  │         └→ pdf-extractor (PDF)      ↓               │ │
│  │                              normalizer (ja|en)     │ │
│  │                                     ↓               │ │
│  │                              matcher → context      │ │
│  │                                     ↓               │ │
│  │                              fragment → encoder     │ │
│  │                                                     │ │
│  │  pdf-highlighter (pdfjs-dist + pdf-lib + qpdf)      │ │
│  └─────────────────────────────────────────────────────┘ │
└───────────────────┬──────────────────────────────────────┘
                    │ HTTPS
              ┌─────▼─────┐
              │ Web / PDF  │
              └───────────┘
```

## 開発

```bash
npm run build        # TypeScriptコンパイル
npm run dev          # 開発モード (tsx)
npm test             # 全テスト (vitest)
npm run test:unit    # ユニットテストのみ
npm run test:integ   # 統合テストのみ
npm run lint         # ESLint
npm run format       # Prettier
```

### ディレクトリ構成

```
src/
├── index.ts                  # エントリポイント (stdio接続)
├── server.ts                 # MCPサーバー定義 (5ツール登録)
├── types.ts                  # 型定義 (Lang, LangConfig, 入出力型)
├── tools/
│   ├── generate.ts           # generate_text_fragment 実装
│   ├── verify.ts             # verify_claims 実装 (ページキャッシュ付き)
│   ├── check.ts              # check_fragment_url 実装
│   └── highlight.ts          # highlight_pdf 実装
└── lib/
    ├── fetcher.ts             # HTML/PDF取得 (タイムアウト・サイズ制限)
    ├── extractor.ts           # HTML本文抽出 (Readability + linkedom)
    ├── pdf-extractor.ts       # PDFテキスト抽出 (pdf-parse, ページ単位)
    ├── pdf-highlighter.ts     # PDFハイライト注釈 (pdfjs-dist + pdf-lib)
    ├── detector.ts            # 言語自動検出 (ja/en)
    ├── matcher.ts             # テキスト検索・位置マッピング
    ├── fragment.ts            # Fragment URL組み立て・エンコード
    ├── boundary.ts            # ブロック境界検出
    ├── normalizer/
    │   ├── index.ts           # 言語ディスパッチ
    │   ├── english.ts         # 英語正規化 (小文字・空白)
    │   └── japanese.ts        # 日本語正規化 (全角半角・カナ変換)
    └── context/
        ├── index.ts           # 言語ディスパッチ
        ├── english.ts         # 英語context抽出 (スペース区切り)
        └── japanese.ts        # 日本語context抽出 (Intl.Segmenter)
```

## ブラウザ対応

Text Fragments (`#:~:text=`) のブラウザ対応状況:

| ブラウザ | 対応状況 |
|---|---|
| Chrome / Edge | 80+ で対応 |
| Firefox | 131+ で対応 |
| Safari | 16.1+ で対応 |

PDF `#page=N` は主要ブラウザの内蔵PDFビューアすべてで対応。

## ライセンス

Apache License 2.0
