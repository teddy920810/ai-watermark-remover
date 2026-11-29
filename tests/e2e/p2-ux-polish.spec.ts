import { expect, test, type Page, type Route } from '@playwright/test';
import { geminiImage } from '../helpers/gemini-fixtures';
import sharp from 'sharp';

const onePixelPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const user = { id: 'p2-user-1', name: 'Taylor', email: 'taylor@example.com', image: null };
test.setTimeout(90_000);

function json(route: Route, body: unknown, status = 200) {
  return route.fulfill({ status, json: body });
}

function completedImageJob(operation: 'image-watermark' = 'image-watermark') {
  const createdAt = new Date().toISOString();
  const dataUrl = `data:image/png;base64,${onePixelPng.toString('base64')}`;
  return {
    id: 'p2-job-ready',
    status: 'READY',
    operation,
    input: {
      id: 'p2-in-1',
      role: 'input',
      filename: 'sample.png',
      mimeType: 'image/png',
      sizeBytes: onePixelPng.length,
      metadata: { kind: 'image', contentType: 'image/png', byteSize: onePixelPng.length, width: 640, height: 480 },
      previewUrl: dataUrl,
    },
    result: {
      id: 'p2-out-1',
      role: 'result',
      canRefine: true,
      filename: 'cleaned.png',
      mimeType: 'image/png',
      format: 'JPG',
      sizeBytes: onePixelPng.length,
      metadata: { kind: 'image', contentType: 'image/png', byteSize: onePixelPng.length, width: 640, height: 480 },
      previewUrl: dataUrl,
      downloadUrl: dataUrl,
    },
    charge: { status: 'settled', amount: 1, unit: 'freeUses' },
    createdAt,
  };
}

async function setupSignedInWorkspace(page: Page, jobOverride?: Record<string, unknown>) {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  const readyJob = jobOverride ?? completedImageJob();
  await page.route('https://fonts.googleapis.com/**', route => route.fulfill({ contentType: 'text/css', body: '' }));
  await page.route('**/api/auth/get-session', route => json(route, { session: { id: 'p2-sess' }, user }));
  await page.route('**/api/v1/capabilities', route => json(route, {
    operations: [
      { operation: 'image-watermark', enabled: true, maxBytes: 20_000_000, acceptedTypes: ['image/jpeg', 'image/png', 'image/webp'] },
      { operation: 'image-refine', enabled: true, maxBytes: 20_000_000, acceptedTypes: ['image/jpeg', 'image/png', 'image/webp'] },
    ],
  }));
  await page.route('**/api/v1/me', route => json(route, { walletMode: 'unified', credits: 12, admissionEnabled: true, freeUses: 2, purchasedImageCredits: 5, processingCredits: 0 }));
  await page.route('**/api/me/benefits', route => json(route, { walletMode: 'unified', credits: 12, admissionEnabled: true, checkedInToday: false, dailyRewardAvailable: 3, balance: 2, cap: 3 }));
  await page.route('**/api/v1/jobs', route => json(route, { jobs: [readyJob] }));
  await page.route('**/api/v1/jobs/*', route => json(route, readyJob));
  await page.goto(`/app/image?job=${encodeURIComponent(String(readyJob.id))}`);
}

test('portrait comparisons scale with image zoom in both layouts', async ({ page }) => {
  const image = await sharp({ create: { width: 400, height: 1200, channels: 3, background: '#95bbaa' } }).png().toBuffer();
  const previewUrl = `data:image/png;base64,${image.toString('base64')}`;
  const ready = completedImageJob();
  for (const artifact of [ready.input, ready.result]) {
    artifact.previewUrl = previewUrl;
    artifact.metadata = { ...artifact.metadata, width: 400, height: 1200, byteSize: image.length };
  }
  await setupSignedInWorkspace(page, ready);
  await page.getByRole('button', { name: 'Compare', exact: true }).click();
  const original = page.getByAltText('Original image', { exact: true });
  await expect.poll(() => original.evaluate((image: HTMLImageElement) => image.naturalHeight)).toBe(1200);
  for (const layout of ['Overlay slider', 'Side-by-side']) {
    await page.getByRole('button', { name: layout, exact: true }).click();
    await page.getByRole('button', { name: 'Fit', exact: true }).click();
    const fitted = (await original.boundingBox())!;
    await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
    await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
    await expect.poll(async () => (await original.boundingBox())!.height / fitted.height).toBeCloseTo(1.5, 1);
    expect(await page.locator('.workspace-image-scroll').evaluate(element => element.scrollHeight > element.clientHeight)).toBe(true);
  }
});

test('public header sign-in prefers a popup and updates session without leaving the page', async ({ page }) => {
  await page.route('https://fonts.googleapis.com/**', route => route.fulfill({ contentType: 'text/css', body: '' }));
  let signedIn = false;
  const socialRequests: Record<string, unknown>[] = [];
  await page.addInitScript(() => {
    const win = window as unknown as { __openedPopups?: unknown[] };
    win.__openedPopups = [];
    window.open = ((url, target, features) => {
      const record = { url, target, features, href: '', closed: false };
      win.__openedPopups?.push(record);
      return {
        location: { set href(v: string) { record.href = v; }, get href() { return record.href; } },
        close() { record.closed = true; },
        get closed() { return record.closed; },
      } as unknown as Window;
    }) as typeof window.open;
  });
  await page.route('**/api/auth/get-session', route => json(route, signedIn ? { session: { id: 'hdr-sess' }, user } : null));
  await page.route('**/api/me/benefits', route => json(route, { walletMode: 'unified', credits: 8, admissionEnabled: true, checkedInToday: false, dailyRewardAvailable: 3, balance: 2, cap: 3 }));
  await page.route('**/api/auth/sign-in/social', route => {
    socialRequests.push(route.request().postDataJSON() as Record<string, unknown>);
    signedIn = true;
    return json(route, { url: 'https://accounts.google.test/header-popup', redirect: false });
  });

  await page.goto('/');
  await page.getByRole('button', { name: 'Sign in with Google', exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  const lastPopupSpec = await page.evaluate(() => (window as unknown as { __openedPopups: unknown[] }).__openedPopups[0]);
  expect(lastPopupSpec).toMatchObject({
    features: expect.stringMatching(/width=520.*height=680/),
    href: 'https://accounts.google.test/header-popup',
  });
  expect(socialRequests[0]?.disableRedirect).toBe(true);
  expect(String(socialRequests[0]?.callbackURL)).toMatch(/\/auth\/popup$/);

  await page.evaluate(() => {
    const ch = new BroadcastChannel('clearmark-auth');
    ch.postMessage({ type: 'clearmark-auth-complete' });
    ch.close();
  });
  await expect(page.getByRole('button', { name: 'Account menu', exact: true })).toBeVisible();
});

test('checkout sign-in falls back to redirect only when popup is blocked', async ({ page }) => {
  await page.route('https://fonts.googleapis.com/**', route => route.fulfill({ contentType: 'text/css', body: '' }));
  const socialRequests: Record<string, unknown>[] = [];
  await page.addInitScript(() => {
    window.open = () => null;
  });
  await page.route('**/api/auth/get-session', route => json(route, null));
  await page.route('**/api/payments/catalog', route => json(route, {
    enabled: true,
    clientId: 'test',
    packages: [{ sku: 'pack_10', name: 'Starter Pack', credits: 10, amountCents: 499, currency: 'USD' }],
  }));
  await page.route('**/api/payments/orders**', route => json(route, { orders: [] }));
  await page.route('**/api/auth/sign-in/social', route => {
    socialRequests.push(route.request().postDataJSON() as Record<string, unknown>);
    return json(route, { url: `${new URL(route.request().url()).origin}/app/credits`, redirect: true });
  });

  await page.goto('/app/credits');
  await page.getByRole('button', { name: 'Sign in with Google to buy', exact: true }).click();
  await expect.poll(() => socialRequests.length).toBeGreaterThanOrEqual(1);
  expect(socialRequests[0]?.disableRedirect).not.toBe(true);
  expect(String(socialRequests[0]?.callbackURL)).toContain('/app/credits');
});

test('image workspace supports overlay slider + side-by-side compare, Replace file label, unified right-panel refinement tools, and lock feedback', async ({ page }) => {
  await setupSignedInWorkspace(page);

  await expect(page.getByRole('button', { name: 'Replace file', exact: true })).toBeVisible();
  await expect(page.locator('.workspace-replace')).toHaveText(/Replace file/);

  await page.getByRole('button', { name: 'Compare', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Overlay slider', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const slider = page.getByRole('slider', { name: 'Compare before and after', exact: true });
  await expect(slider).toHaveValue('50');
  await expect(page.getByAltText('Original image', { exact: true })).toBeVisible();
  await expect(page.getByAltText('Watermark removal result', { exact: true })).toBeVisible();
  await slider.fill('75');
  await expect(slider).toHaveValue('75');

  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  const sliderBox = (await slider.boundingBox())!;
  await page.mouse.click(sliderBox.x + sliderBox.width * 0.3, sliderBox.y + Math.min(40, sliderBox.height / 2));
  await expect(slider).not.toHaveValue('75');
  await page.getByRole('button', { name: 'Side-by-side', exact: true }).click();
  await expect(slider).toHaveCount(0);
  await expect(page.getByAltText('Original image', { exact: true })).toBeVisible();
  await expect(page.getByAltText('Watermark removal result', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Refine remaining marks', exact: true }).click();
  await expect(page.locator('.workspace-tools')).toHaveCount(0);
  const controls = page.locator('.workspace-controls');
  await expect(controls.getByRole('button', { name: 'Brush', exact: true })).toBeVisible();
  await expect(controls.getByRole('button', { name: 'Eraser', exact: true })).toBeVisible();
  await expect(controls.getByRole('button', { name: 'Undo', exact: true })).toBeVisible();
  await expect(controls.getByRole('button', { name: 'Clear', exact: true })).toBeVisible();

  const unknownJob = { ...completedImageJob(), id: 'p2-job-unknown', status: 'UNKNOWN', result: undefined };
  await setupSignedInWorkspace(page, unknownJob);
  const nav = page.locator('[data-workspace-navigation]');
  await expect(nav.getByRole('status')).toContainText('Navigation locks while processing or confirming a task.');
  await expect(nav.locator('a[aria-disabled="true"]').first()).toHaveAttribute('title', /Navigation is locked/i);
});

test('free gemini workspace offers overlay slider, side-by-side comparison, zoom controls, and clearer paid CTA on failure', async ({ page, context }) => {
  await context.route('https://fonts.googleapis.com/**', route => route.fulfill({ contentType: 'text/css', body: '' }));
  await context.route('**/api/auth/get-session', route => json(route, null));
  await context.route('**/api/v1/capabilities', route => json(route, {
    operations: [{ operation: 'image-watermark', enabled: true, acceptedTypes: ['image/png'], maxBytes: 10_485_760 }],
  }));
  await page.goto('/app/free/gemini');
  await expect(page.getByLabel('Choose a Gemini image or video')).toBeEnabled();

  await page.getByLabel('Choose a Gemini image or video').setInputFiles({
    name: 'gemini-marked.png',
    mimeType: 'image/png',
    buffer: await geminiImage(true),
  });
  await page.getByRole('button', { name: 'Remove watermark — Free' }).click();
  await expect(page.getByRole('link', { name: 'Download PNG — Free' })).toBeVisible({ timeout: 30_000 });

  await expect(page.getByRole('button', { name: 'Overlay slider', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('slider', { name: 'Compare before and after', exact: true })).toHaveValue('50');
  const freeOriginal = page.getByAltText('Original image', { exact: true });
  const fittedHeight = (await freeOriginal.boundingBox())!.height;
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await expect(page.locator('.gemini-zoom')).toContainText('125%');
  await expect.poll(async () => (await freeOriginal.boundingBox())!.height / fittedHeight).toBeCloseTo(1.25, 1);
  await page.getByRole('button', { name: 'Side-by-side', exact: true }).click();
  await expect(page.getByRole('slider', { name: 'Compare before and after', exact: true })).toHaveCount(0);

  await page.getByLabel('Choose a Gemini image or video').setInputFiles({
    name: 'unmarked.png',
    mimeType: 'image/png',
    buffer: await geminiImage(false),
  });
  await page.getByRole('button', { name: 'Remove watermark — Free' }).click();
  await expect(page.getByRole('alert')).toContainText('No supported Gemini watermark detected', { timeout: 30_000 });
  const paidButton = page.getByRole('button', { name: 'Try paid AI removal' });
  await expect(paidButton).toHaveClass(/gemini-paid-button/);
});

test('homepage shows View all guides link and 1280px blog keeps 3-column layout', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const guidesLink = page.locator('.guides-section a.outline-button');
  await guidesLink.scrollIntoViewIfNeeded();
  await expect(guidesLink).toBeVisible();
  await expect(guidesLink).toContainText('View all guides');

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/blog/how-to-remove-watermarks-responsibly');
  const toc = await page.getByRole('navigation', { name: 'On this page' }).boundingBox();
  const article = await page.locator('.article-main').boundingBox();
  const related = await page.getByRole('complementary', { name: 'Related guides' }).boundingBox();
  expect(toc && article && related).toBeTruthy();
  expect(toc!.x + toc!.width).toBeLessThan(article!.x);
  expect(related!.x).toBeGreaterThan(article!.x + article!.width);
});

test('TikTok launcher and downloader clarify short links and browser save behavior', async ({ page }) => {
  await page.route('https://fonts.googleapis.com/**', route => route.fulfill({ contentType: 'text/css', body: '' }));
  await page.route('**/api/auth/get-session', route => json(route, null));
  await page.route('**/api/tools/tiktok/resolve', route => json(route, {
    operation: 'tiktok-video-resolve',
    title: 'Sample clip',
    cover: null,
    videos: [{ url: 'https://d.rapidcdn.app/sample.mp4' }],
  }));
  await page.route('https://d.rapidcdn.app/**', route => route.fulfill({ path: 'tests/fixtures/workspace-24fps.mp4', contentType: 'video/mp4' }));

  await page.goto('/tiktok-watermark-remover');
  await expect(page.locator('#tool .launcher-link-help')).toContainText('vt.tiktok.com');

  await page.goto('/app/free/tiktok');
  await expect(page.locator('#tiktok-help')).toContainText('vt.tiktok.com');
  await page.getByLabel('TikTok URL', { exact: true }).fill('https://www.tiktok.com/@creator/video/7400000000000000001');
  await page.getByRole('button', { name: 'Save Video', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Download video MP4 file' })).toBeVisible();
  await expect(page.locator('.tiktok-expiry')).toContainText('Save video as');
});
