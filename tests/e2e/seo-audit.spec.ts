import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';

for (const width of [1440, 390]) test(`SEO page identity and breadcrumbs match visible content at ${width}px`, async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width, height: 900 });
  for (const path of ['/', '/gemini-watermark-remover', '/tiktok-watermark-remover', '/facebook-watermark-remover', '/pdf-watermark-remover', '/blog/page/2', '/blog/how-to-remove-powerdirector-watermark', '/pricing', '/privacy']) {
    const response = await page.goto(path, { waitUntil: 'load' });
    expect(response?.status(), path).toBe(200);
    const schemas = await page.locator('script[type="application/ld+json"]').evaluateAll(nodes => nodes.map(node => JSON.parse(node.textContent ?? '{}')));
    if (path === '/') {
      expect(schemas.map(schema => schema['@type'])).toEqual(expect.arrayContaining(['WebSite', 'Organization', 'WebPage', 'FAQPage']));
      expect(schemas.map(schema => schema['@type'])).not.toEqual(expect.arrayContaining(['WebApplication']));
      expect(schemas.map(schema => schema['@type'])).not.toEqual(expect.arrayContaining(['SoftwareApplication']));
      await expect(page.getByRole('navigation', { name: 'Breadcrumb', exact: true })).toHaveCount(0);
    } else if (path !== '/privacy') {
      const breadcrumb = schemas.find(schema => schema['@type'] === 'BreadcrumbList');
      expect(breadcrumb, path).toBeTruthy();
      const visible = await page.getByRole('navigation', { name: 'Breadcrumb', exact: true }).getByRole('link').evaluateAll(links => links.map(link => ({ name: link.textContent, path: new URL((link as HTMLAnchorElement).href).pathname })));
      expect(breadcrumb.itemListElement.map((item: { name: string; item: string }) => ({ name: item.name, path: new URL(item.item).pathname }))).toEqual(visible);
      await expect(page.locator('.breadcrumbs [aria-current="page"]')).toHaveCount(1);
    }
    if (path === '/pdf-watermark-remover') expect(schemas.find(schema => schema['@type'] === 'WebPage')).not.toHaveProperty('about');
    expect(JSON.stringify(schemas), path).not.toContain('https://www.watermarkgemini.com/#application');
    if (path === '/tiktok-watermark-remover') expect(schemas.find(schema => schema['@type'] === 'WebPage')).toHaveProperty('about.@id', 'https://www.watermarkgemini.com/app');
    if (path === '/facebook-watermark-remover') {
      expect(schemas.find(schema => schema['@type'] === 'WebPage')).toHaveProperty('about.@id', 'https://www.watermarkgemini.com/app');
      await expect(page.getByText(/coming\s+soon/i)).toHaveCount(0);
      await expect(page.locator('.hero-tool .launcher-workspace-link')).toHaveAttribute('href', '/app/video');
    }
    if (path === '/pricing') {
      const response = await page.request.get('/api/payments/catalog');
      expect(response.ok()).toBe(true);
      const catalog = await response.json();
      const pricing = schemas.find(schema => schema['@type'] === 'WebPage');
      expect(pricing).toHaveProperty('about.@id', 'https://www.watermarkgemini.com/app');
      if (catalog.enabled && catalog.environment === 'live') expect(pricing.offers.map((offer: { name: string; price: string; priceCurrency: string }) => ({ name: offer.name, price: offer.price, currency: offer.priceCurrency }))).toEqual(catalog.packages.map((item: { name: string; amountCents: number; currency: string }) => ({ name: item.name, price: (item.amountCents / 100).toFixed(2), currency: item.currency })));
      else expect(pricing).not.toHaveProperty('offers');
    }
    if (path === '/gemini-watermark-remover') {
      const firstFaq = page.locator('.faq-list details').first();
      await firstFaq.locator('summary').click();
      await expect(firstFaq.locator('p')).toBeVisible();
      await expect(firstFaq.locator('p')).toContainText('without sign-in');
      await expect(firstFaq.locator('p')).toContainText('PNG');
      mkdirSync('output/playwright/seo-20261129', { recursive: true });
      await firstFaq.screenshot({ path: `output/playwright/seo-20261129/gemini-faq-${width}.png` });
    }
    if (path === '/blog/page/2') {
      await expect(page.locator('h1')).toHaveText('Image Cleanup Guides — Page 2');
      const titles = await page.locator('.blog-list h2 a').allTextContents();
      expect(schemas.find(schema => schema['@type'] === 'ItemList').itemListElement.map((item: { name: string }) => item.name)).toEqual(titles);
    }
    if (path.startsWith('/blog/how-to-remove')) {
      const article = schemas.find(schema => schema['@type'] === 'Article');
      expect(article.image).toContain('/uploads/seo-20261129/powerdirector-quick-edit.webp');
      const image = page.locator('.article-body img[src*="powerdirector-quick-edit"]');
      await image.scrollIntoViewIfNeeded();
      await expect.poll(() => image.evaluate(node => (node as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(width);
    if (['/','/gemini-watermark-remover','/blog/page/2','/blog/how-to-remove-powerdirector-watermark','/pricing'].includes(path)) {
      const heroImage = page.locator('.hero-workbench img').first();
      if (await heroImage.count()) await expect.poll(() => heroImage.evaluate(node => (node as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
      mkdirSync('output/playwright/seo-20261129', { recursive: true });
      await page.evaluate(() => window.scrollTo(0,0));
      await page.screenshot({ path: `output/playwright/seo-20261129/${path.replaceAll('/','_') || 'home'}-${width}.png` });
    }
  }
});
