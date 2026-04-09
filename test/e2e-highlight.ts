import { highlightPdfTool } from '../src/tools/highlight.js';

async function run() {
  console.log('=== PDF Highlight E2E Test ===\n');

  process.stdout.write('[TEST] Highlight 創作的寄与 in 文化庁 PDF ... ');
  const result = await highlightPdfTool({
    url: 'https://www.bunka.go.jp/seisaku/bunkashingikai/chosakuken/pdf/94037901_01.pdf',
    cited_text: '創作的寄与',
    lang: 'ja',
    output_dir: '/workspaces/mcp-cite-fragment/test/output',
  });

  if ('file_path' in result) {
    console.log('PASS');
    console.log(`  file: ${result.file_path}`);
    console.log(`  page=${result.page_number} matches=${result.match_count} lang=${result.detected_lang}`);

    // Check file size
    const { statSync } = await import('fs');
    const stat = statSync(result.file_path);
    console.log(`  size: ${(stat.size / 1024).toFixed(0)} KB`);
  } else {
    console.log(`FAIL: ${result.error} - ${result.message}`);
    process.exit(1);
  }
}

run().catch((e) => {
  console.error('FAIL (exception):', e);
  process.exit(1);
});
