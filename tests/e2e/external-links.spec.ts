import { expect, test } from '@playwright/test';
import { parse, type DefaultTreeAdapterMap } from 'parse5';

test('blog, legal and free tool HTML emit the mandatory external link attributes', async ({ request }) => {
  test.setTimeout(60_000);
  // All generated pages are checked by the mandatory build hook. These requests
  // cover each affected rendering path in dev without repeating the full build audit.
  const routes = ['/blog/add-watermark-to-facebook', '/privacy', '/app/free/gemini'];
  let externalLinks = 0;
  for (const route of new Set(routes)) {
    const response = await request.get(route);
    expect(response.status(), route).toBe(200);
    const violations: string[] = [];
    function visit(node: DefaultTreeAdapterMap['node']) {
      if ('tagName' in node && node.tagName === 'a') {
        const attrs = Object.fromEntries(node.attrs.map(attr => [attr.name, attr.value]));
        if (attrs.href) {
          const url = new URL(attrs.href, response.url());
          if (['http:', 'https:'].includes(url.protocol) && !['watermarkgemini.com', 'www.watermarkgemini.com', '127.0.0.1'].includes(url.hostname)) {
            externalLinks++;
            const rel = (attrs.rel ?? '').toLowerCase().split(/\s+/);
            if (attrs.target !== '_blank' || !rel.includes('nofollow') || !rel.includes('noopener')) violations.push(attrs.href);
          }
        }
      }
      if ('childNodes' in node) node.childNodes.forEach(visit);
    }
    visit(parse(await response.text()));
    expect(violations, route).toEqual([]);
  }
  expect(externalLinks).toBeGreaterThan(0);
});

test('an article citation opens a separate tab without an opener and keeps internal navigation unchanged', async ({ page, context }) => {
  const source = 'https://helpx.adobe.com/photoshop-express/using/add-watermark.html';
  await context.route(source, route => route.fulfill({ contentType: 'text/html', body: '<p>Source page fixture</p>' }));
  await page.goto('/blog/add-watermark-to-facebook', { waitUntil: 'domcontentloaded' });
  const citation = page.locator(`a[href="${source}"]`);
  // Immediate attribute assertions also verify the server HTML before a click.
  expect(await citation.getAttribute('target')).toBe('_blank');
  expect((await citation.getAttribute('rel'))?.split(/\s+/)).toEqual(expect.arrayContaining(['nofollow', 'noopener']));
  const popupPromise = page.waitForEvent('popup');
  await citation.click();
  const popup = await popupPromise;
  await popup.waitForLoadState('domcontentloaded');
  await expect(popup).toHaveURL(source);
  expect(await popup.evaluate(() => window.opener === null)).toBe(true);
  await expect(page).toHaveURL(/\/blog\/add-watermark-to-facebook$/);
  await popup.close();
  const internalLink = page.locator('a[href="/privacy"]').first();
  expect(await internalLink.getAttribute('target')).toBeNull();
  expect(await internalLink.getAttribute('rel')).toBeNull();
});
