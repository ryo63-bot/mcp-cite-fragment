#!/bin/bash
set -e

echo "=== E2E Test via MCP (claude CLI) ==="
echo ""

# Test 1: English Wikipedia
echo "[TEST 1] EN: Wikipedia - generate_text_fragment"
claude --print -t text-fragment "generate_text_fragment ツールを使って、以下の引数で呼び出してください。結果のJSONをそのまま返してください。

url: https://en.wikipedia.org/wiki/Text_fragment
cited_text: a string of characters that refers to a resource
lang: en"
echo ""
echo "---"
echo ""

# Test 2: Japanese Wikipedia
echo "[TEST 2] JA: Wikipedia 人工知能 - generate_text_fragment"
claude --print -t text-fragment "generate_text_fragment ツールを使って、以下の引数で呼び出してください。結果のJSONをそのまま返してください。

url: https://ja.wikipedia.org/wiki/%E4%BA%BA%E5%B7%A5%E7%9F%A5%E8%83%BD
cited_text: 人工知能
lang: ja"
echo ""
echo "---"
echo ""

# Test 3: Error case - invalid URL
echo "[TEST 3] ERR: Invalid URL (http)"
claude --print -t text-fragment "generate_text_fragment ツールを使って、以下の引数で呼び出してください。結果のJSONをそのまま返してください。

url: http://example.com
cited_text: some text"
echo ""
echo "---"
echo ""

# Test 4: check_fragment_url
echo "[TEST 4] check_fragment_url - validate a fragment"
claude --print -t text-fragment "check_fragment_url ツールを使って、以下の引数で呼び出してください。結果のJSONをそのまま返してください。

fragment_url: https://en.wikipedia.org/wiki/Text_fragment#:~:text=a%20string%20of%20characters%20that%20refers%20to%20a%20resource"
echo ""

echo "=== All E2E MCP tests completed ==="
