// Render only the fetched response. No cookies, site scripts or subrequests.
export async function highlighted(fragment: string, html: string) {
  const { chromium } = await import('playwright-core');
  const { PNG } = await import('pngjs');
  const browser = await chromium.launch({
    ...(process.env.CITE_CHROME_PATH
      ? { executablePath: process.env.CITE_CHROME_PATH }
      : { channel: 'chrome' }),
    chromiumSandbox: true,
    timeout: 10000,
  });
  const deadline = setTimeout(() => void browser.close(), 15000);
  try {
    const page = await browser.newPage({ javaScriptEnabled: false, serviceWorkers: 'block' });
    page.setDefaultTimeout(5000);
    const target = 'https://document.invalid/source';
    await page.route('**/*', (route) => {
      const url = route.request().url().split('#')[0];
      if (url === 'https://start.invalid/') {
        return route.fulfill({
          contentType: 'text/html',
          body:
            '<a href="' +
            target +
            fragment.replaceAll('&', '&amp;').replaceAll('"', '&quot;') +
            '">open</a>',
        });
      }
      if (url !== target || route.request().frame() !== page.mainFrame()) return route.abort();
      return route.fulfill({
        contentType: 'text/html; charset=utf-8',
        body: html,
        headers: {
          'Content-Security-Policy':
            "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'",
        },
      });
    });
    await page.goto('https://start.invalid/');
    await Promise.all([
      page.waitForURL((url) => url.origin === 'https://document.invalid'),
      page.click('a'),
    ]);
    // Changing only ::target-text avoids counting a pre-existing background.
    async function render(color: string) {
      const style = '::target-text { background-color: ' + color + ' !important }';
      return PNG.sync.read(await page.screenshot({ style, animations: 'disabled' })).data;
    }
    const a = await render('#11ee44');
    const b = await render('#ee1133');
    let hits = 0;
    for (let i = 0; i < a.length; i += 4) {
      if (
        a[i] === 17 &&
        a[i + 1] === 238 &&
        a[i + 2] === 68 &&
        b[i] === 238 &&
        b[i + 1] === 17 &&
        b[i + 2] === 51 &&
        ++hits >= 8
      )
        return true;
    }
    return false;
  } finally {
    clearTimeout(deadline);
    await browser.close();
  }
}
