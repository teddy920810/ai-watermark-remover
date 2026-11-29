import { expect, test, type Route } from '@playwright/test';
import { readFileSync } from 'node:fs';

test.setTimeout(90_000);

function json(route: Route, body: unknown, status = 200) {
  return route.fulfill({ status, json: body });
}

test('dead legacy header CSS is removed and compare styles use design tokens', () => {
  const freeGeminiCss = readFileSync(new URL('../../src/styles/free-gemini.css', import.meta.url), 'utf8');
  const tiktokCss = readFileSync(new URL('../../src/styles/tiktok.css', import.meta.url), 'utf8');
  const compareCss = readFileSync(new URL('../../src/components/workspace/ImageCompareView.css', import.meta.url), 'utf8');

  expect(freeGeminiCss).not.toMatch(/\.gemini-header\b|\.gemini-tool-label\b|\.gemini-account\b|\.gemini-avatar\b/);
  expect(tiktokCss).not.toMatch(/\.tiktok-site-header\b|\.tiktok-tool-label\b|\.tiktok-back\b/);
  expect(compareCss).toContain('var(--brand-blue-action');
  expect(compareCss).toContain('var(--line');
});

test('mobile workspace drawer sets inert on main content and sidebar subtitle contrast meets AA', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('https://fonts.googleapis.com/**', route => route.fulfill({ contentType: 'text/css', body: '' }));
  await page.route('**/api/auth/get-session', route => json(route, null));
  await page.route('**/api/v1/capabilities', route => json(route, { operations: [] }));

  await page.goto('/app/image');
  await expect(page.getByRole('button', { name: 'Upload file', exact: true })).toBeVisible();

  const subtitleContrast = await page.locator('.unified-nav-group > p small').first().evaluate(element => {
    const color = getComputedStyle(element).color;
    const match = color.match(/\d+/g)?.map(Number) ?? [0, 0, 0];
    const toLinear = (c: number) => {
      const v = c / 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    };
    const luminance = 0.2126 * toLinear(match[0]) + 0.7152 * toLinear(match[1]) + 0.0722 * toLinear(match[2]);
    return (1 + 0.05) / (luminance + 0.05);
  });
  expect(subtitleContrast).toBeGreaterThanOrEqual(4.5);

  await expect(page.locator('.unified-content')).not.toHaveAttribute('inert', '');
  await page.getByRole('button', { name: 'Open tool navigation', exact: true }).click();
  await expect(page.locator('.unified-content')).toHaveAttribute('inert', '');

  await page.setViewportSize({ width: 1024, height: 844 });
  await expect(page.locator('.unified-content')).not.toHaveAttribute('inert', '');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('.unified-content')).toHaveAttribute('inert', '');

  await page.keyboard.press('Escape');
  await expect(page.locator('.unified-content')).not.toHaveAttribute('inert', '');
});

test('orders table shows per-row checking state and resets cleanly when done', async ({ page }) => {
  let releaseRecovery: () => void = () => {};
  await page.route('https://fonts.googleapis.com/**', route => route.fulfill({ contentType: 'text/css', body: '' }));
  await page.route('**/api/auth/get-session', route => json(route, {
    user: { id: 'p3-buyer', name: 'Alex', email: 'alex@example.com' },
    session: { id: 'p3-sess' },
  }));
  await page.route('**/api/payments/catalog', route => json(route, {
    enabled: false,
    clientId: 'test',
    packages: [{ sku: 'pack_10', name: 'Starter Pack', credits: 10, amountCents: 499, currency: 'USD' }],
  }));
  await page.route('**/api/payments/orders', route => json(route, {
    orders: [
      { id: 'ord-alpha', sku: 'pack_10', credits: 10, amountCents: 499, currency: 'USD', status: 'pending', createdAt: new Date().toISOString() },
      { id: 'ord-beta', sku: 'pack_10', credits: 10, amountCents: 499, currency: 'USD', status: 'pending', createdAt: new Date().toISOString() },
    ],
  }));
  await page.route('**/api/payments/orders/ord-alpha', async route => {
    await new Promise<void>(resolve => { releaseRecovery = resolve; });
    await json(route, { id: 'ord-alpha', sku: 'pack_10', credits: 10, amountCents: 499, currency: 'USD', status: 'fulfilled', createdAt: new Date().toISOString() });
  });

  await page.goto('/app/credits');
  const alphaRow = page.locator('#orders tr').filter({ hasText: 'ord-alpha' });
  const betaRow = page.locator('#orders tr').filter({ hasText: 'ord-beta' });

  await alphaRow.getByRole('button', { name: 'Check order', exact: true }).click();
  await expect(alphaRow.getByRole('button', { name: 'Checking…', exact: true })).toBeDisabled();
  await expect(betaRow.getByRole('button', { name: 'Check order', exact: true })).toBeDisabled();

  releaseRecovery();
  await expect(page.getByRole('heading', { name: 'Your credits have arrived' })).toBeVisible();
  await expect(alphaRow.getByRole('button', { name: 'Check order', exact: true })).toBeVisible();
});

test('compare sliders render crisp SVG handles and homepage sample thumbs expose title tooltips', async ({ page }) => {
  await page.route('https://fonts.googleapis.com/**', route => route.fulfill({ contentType: 'text/css', body: '' }));
  await page.goto('/');
  const firstSample = page.locator('[data-hero-sample]').first();
  const sampleLabel = await firstSample.getAttribute('aria-label');
  expect(sampleLabel).toBeTruthy();
  await expect(firstSample).toHaveAttribute('title', sampleLabel!);
  await expect(page.locator('[data-hero-preview="0"] .image-display-divider svg')).toHaveCount(1);

  const onePixelPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const dataUrl = `data:image/png;base64,${onePixelPng.toString('base64')}`;
  await page.route('**/api/auth/get-session', route => json(route, { user: { id: 'p3-user', name: 'Taylor' }, session: { id: 's3' } }));
  await page.route('**/api/v1/capabilities', route => json(route, { operations: [{ operation: 'image-watermark', enabled: true, maxBytes: 20_000_000, acceptedTypes: ['image/png'] }] }));
  await page.route('**/api/v1/me', route => json(route, { walletMode: 'unified', credits: 10, admissionEnabled: true }));
  await page.route('**/api/me/benefits', route => json(route, { walletMode: 'unified', credits: 10, admissionEnabled: true, checkedInToday: false, dailyRewardAvailable: 3 }));
  await page.route('**/api/v1/jobs', route => json(route, { jobs: [] }));
  await page.route('**/api/v1/jobs/p3-job', route => json(route, {
    id: 'p3-job',
    status: 'READY',
    operation: 'image-watermark',
    input: { id: 'i1', role: 'input', metadata: { kind: 'image', contentType: 'image/png', byteSize: onePixelPng.length, width: 100, height: 100 }, previewUrl: dataUrl },
    result: { id: 'r1', role: 'result', metadata: { kind: 'image', contentType: 'image/png', byteSize: onePixelPng.length, width: 100, height: 100 }, previewUrl: dataUrl, downloadUrl: dataUrl },
    charge: { status: 'settled', amount: 1, unit: 'freeUses' },
    createdAt: new Date().toISOString(),
  }));

  await page.goto('/app/image?job=p3-job');
  await page.getByRole('button', { name: 'Compare', exact: true }).click();
  await expect(page.locator('.workspace-compare-divider svg')).toHaveCount(1);
});
