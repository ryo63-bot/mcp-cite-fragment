import { generateTextFragment } from '../src/tools/generate.js';
import { checkFragmentUrl } from '../src/tools/check.js';

interface TestCase {
  name: string;
  url: string;
  cited_text: string;
  lang?: 'ja' | 'en';
  expectSuccess: boolean;
}

const testCases: TestCase[] = [
  // English: Wikipedia
  {
    name: 'EN: Wikipedia static page',
    url: 'https://en.wikipedia.org/wiki/Text_fragment',
    cited_text: 'a string of characters that refers to a resource',
    lang: 'en',
    expectSuccess: true,
  },
  // English: MDN
  {
    name: 'EN: MDN Web Docs',
    url: 'https://developer.mozilla.org/en-US/docs/Web/URI/Reference/Fragment/Text_fragments',
    cited_text: 'they allow the link author to have full control',
    lang: 'en',
    expectSuccess: true,
  },
  // Japanese: Wikipedia
  {
    name: 'JA: Wikipedia Japanese',
    url: 'https://ja.wikipedia.org/wiki/%E4%BA%BA%E5%B7%A5%E7%9F%A5%E8%83%BD',
    cited_text: '人工知能',
    lang: 'ja',
    expectSuccess: true,
  },
  // English: long text → start,end format
  {
    name: 'EN: Long cited text (start,end format)',
    url: 'https://en.wikipedia.org/wiki/Text_fragment',
    cited_text: 'a string of characters that refers to a resource that is subordinate to another, primary resource',
    lang: 'en',
    expectSuccess: true,
  },
  // Japanese: Wikipedia article with long text
  {
    name: 'JA: Japanese Wikipedia (long text, start,end)',
    url: 'https://ja.wikipedia.org/wiki/%E6%97%A5%E6%9C%AC%E8%AA%9E',
    cited_text: '日本国内や、かつての日本領だった国、そして国外移民や移住者を含む日本人同士の間で使用されている言語',
    lang: 'ja',
    expectSuccess: true,
  },
  // Error: Invalid URL
  {
    name: 'ERR: Invalid URL (http)',
    url: 'http://example.com',
    cited_text: 'test text here',
    expectSuccess: false,
  },
  // Error: Text not found
  {
    name: 'ERR: Text not found',
    url: 'https://en.wikipedia.org/wiki/Text_fragment',
    cited_text: 'this exact phrase definitely does not exist on this page xyzzy',
    lang: 'en',
    expectSuccess: false,
  },
];

async function run() {
  console.log('=== E2E Test: generate_text_fragment ===\n');
  let passed = 0;
  let failed = 0;

  for (const tc of testCases) {
    process.stdout.write(`[TEST] ${tc.name} ... `);
    try {
      const result = await generateTextFragment({
        url: tc.url,
        cited_text: tc.cited_text,
        lang: tc.lang,
      });

      const isSuccess = 'fragment_url' in result;

      if (isSuccess === tc.expectSuccess) {
        if (isSuccess) {
          const r = result as { fragment_url: string; detected_lang: string; is_unique: boolean; context_used: boolean; match_count: number };
          console.log('PASS');
          console.log(`  URL: ${r.fragment_url.slice(0, 120)}...`);
          console.log(`  lang=${r.detected_lang} unique=${r.is_unique} context=${r.context_used} matches=${r.match_count}`);

          // Verify with check tool
          process.stdout.write(`  [CHECK] Verifying fragment ... `);
          const check = await checkFragmentUrl({ fragment_url: r.fragment_url });
          if (check.valid) {
            console.log(`PASS (${check.match_count} matches)`);
          } else {
            console.log(`WARN: check returned invalid - ${check.message}`);
          }
        } else {
          const r = result as { error: string; message: string; suggestion?: string };
          console.log(`PASS (expected error: ${r.error})`);
          console.log(`  message: ${r.message}`);
        }
        passed++;
      } else {
        console.log('FAIL');
        console.log(`  Expected ${tc.expectSuccess ? 'success' : 'error'}, got:`, JSON.stringify(result, null, 2));
        failed++;
      }
    } catch (e) {
      console.log('FAIL (exception)');
      console.log(`  ${e}`);
      failed++;
    }
    console.log();
  }

  console.log(`=== Results: ${passed} passed, ${failed} failed out of ${testCases.length} ===`);
  process.exit(failed > 0 ? 1 : 0);
}

run();
