import { generateTextFragment } from '../src/tools/generate.js';

async function run() {
  console.log('=== PDF E2E Test ===\n');
  let passed = 0;
  let failed = 0;

  // Test 1: 文化庁 PDF - 「創作的寄与」
  process.stdout.write('[TEST 1] JA PDF: 文化庁「AIと著作権に関する考え方」- 創作的寄与 ... ');
  try {
    const result = await generateTextFragment({
      url: 'https://www.bunka.go.jp/seisaku/bunkashingikai/chosakuken/pdf/94037901_01.pdf',
      cited_text: '創作的寄与があると評価される可能性を高める',
      lang: 'ja',
    });
    if ('fragment_url' in result) {
      console.log('PASS');
      console.log(`  URL: ${result.fragment_url}`);
      console.log(`  page=${result.page_number} lang=${result.detected_lang} unique=${result.is_unique} matches=${result.match_count}`);
      passed++;
    } else {
      console.log(`FAIL: ${result.error} - ${result.message}`);
      failed++;
    }
  } catch (e) {
    console.log(`FAIL (exception): ${e}`);
    failed++;
  }
  console.log();

  // Test 1b: 文化庁 PDF - 短い引用（複数マッチ）
  process.stdout.write('[TEST 1b] JA PDF: 文化庁 - 創作的寄与（複数マッチ） ... ');
  try {
    const result = await generateTextFragment({
      url: 'https://www.bunka.go.jp/seisaku/bunkashingikai/chosakuken/pdf/94037901_01.pdf',
      cited_text: '創作的寄与',
      lang: 'ja',
    });
    if ('fragment_url' in result) {
      console.log('PASS');
      console.log(`  URL: ${result.fragment_url}`);
      console.log(`  page=${result.page_number} lang=${result.detected_lang} unique=${result.is_unique} matches=${result.match_count}`);
      passed++;
    } else {
      console.log(`FAIL: ${result.error} - ${result.message}`);
      failed++;
    }
  } catch (e) {
    console.log(`FAIL (exception): ${e}`);
    failed++;
  }
  console.log();

  // Test 2: HTML still works (regression check)
  process.stdout.write('[TEST 2] HTML: Existing functionality preserved ... ');
  try {
    const result = await generateTextFragment({
      url: 'https://en.wikipedia.org/wiki/Text_fragment',
      cited_text: 'a string of characters that refers to a resource',
      lang: 'en',
    });
    if ('fragment_url' in result && result.fragment_url.includes('#:~:text=')) {
      console.log('PASS');
      console.log(`  URL: ${result.fragment_url.slice(0, 100)}...`);
      passed++;
    } else {
      console.log('FAIL: HTML fragment not generated');
      console.log(`  Result: ${JSON.stringify(result)}`);
      failed++;
    }
  } catch (e) {
    console.log(`FAIL (exception): ${e}`);
    failed++;
  }
  console.log();

  console.log(`=== Results: ${passed} passed, ${failed} failed out of 3 ===`);
  process.exit(failed > 0 ? 1 : 0);
}

run();
