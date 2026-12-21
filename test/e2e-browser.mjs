import assert from 'node:assert/strict';
import { checkFragmentUrl } from '../dist/tools/check.js';
import { generateTextFragment } from '../dist/tools/generate.js';

const url = 'https://fixture.invalid/article';
const text = 'quick brown fox';
const html =
  '<html><head></head><body><p>Intro</p><p style="margin-top:3000px">The quick brown fox jumps.</p><p>日本語の引用です。</p></body></html>';
globalThis.fetch = async (target) => new globalThis.Response(target === url ? html : '');
for (const [term, expected] of [
  [text, true],
  ['jumps. 日本語の引用です。', true],
  ['日本語の引用です', true],
  ['missing ending', false],
]) {
  const fragment_url = expected
    ? (await generateTextFragment({ url, cited_text: term })).fragment_url
    : url + '#:~:text=quick,missing%20ending';
  const result = await checkFragmentUrl({ fragment_url, browser: true });
  globalThis.console.log(term, result.browser_status);
  assert.equal(result.browser_status, expected ? 'highlighted' : 'not_highlighted');
  assert.equal(result.valid, expected);
}
