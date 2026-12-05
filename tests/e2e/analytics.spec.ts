import { expect, test, type Page } from '@playwright/test';
import sharp from 'sharp';
import { openWorkspace } from '../helpers/workspace';

test.setTimeout(90_000); // Cold Astro compilation can precede the first workspace navigation.

type Captured = { name: string; payload: Record<string, unknown> };
async function capture(page: Page) {
  const events: Captured[] = [];
  await page.exposeFunction('captureAnalyticsTest', (command: unknown[]) => {
    if (command[0] === 'event') events.push({ name: String(command[1]), payload: command[2] as Record<string, unknown> });
  });
  await page.addInitScript(() => {
    const target = window as unknown as Window & { captureAnalyticsTest: (command: unknown[]) => void; __watermarkAnalytics: Record<string, unknown>; dataLayer: IArguments[] };
    target.__watermarkAnalytics = { enabled: true, measurementId: 'G-LOCALTEST', surface: location.pathname.startsWith('/app') ? 'app' : 'site', page_type: 'workspace' };
    const layer: IArguments[] = [];
    layer.push = (...commands) => {
      for (const command of commands) target.captureAnalyticsTest(Array.from(command));
      return Array.prototype.push.apply(layer, commands);
    };
    target.dataLayer = layer;
  });
  return events;
}
const names = (events: Captured[]) => events.map(event => event.name);

test('TikTok CSP permits official Analytics image transport and blocks unrelated images', async ({ page }) => {
  // Google's non-Ads Analytics CSP contract includes image transport as well as connect.
  // https://developers.google.com/tag-platform/security/guides/csp#google_analytics
  const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
  await page.route('https://www.google-analytics.com/g/collect?local_csp_test=1', route => route.fulfill({ contentType: 'image/png', body: pixel }));
  await page.route('https://unrelated.invalid/pixel.png', route => route.fulfill({ contentType: 'image/png', body: pixel }));
  await page.goto('/app/free/tiktok', { waitUntil: 'domcontentloaded' });
  const load = (url: string) => page.evaluate(value => new Promise<string>(resolve => {
    const image = new Image(); image.onload = () => resolve('loaded'); image.onerror = () => resolve('blocked'); image.src = value;
  }), url);
  expect(await load('https://www.google-analytics.com/g/collect?local_csp_test=1')).toBe('loaded');
  expect(await load('https://unrelated.invalid/pixel.png')).toBe('blocked');
});

test('a redirect marker without a confirmed server session cannot create a login event', async ({ page }) => {
  const events = await capture(page);
  await page.addInitScript(() => sessionStorage.setItem('watermarkgemini:analytics-login', String(Date.now())));
  await page.route('**/api/auth/get-session', route => route.fulfill({ json: null }));
  await openWorkspace(page, '/app?view=tools');
  expect(names(events)).not.toContain('login');
});

test('restoring a PRO history task opens only its resolved operation and does not create processing success', async ({ page }) => {
  const events = await capture(page);
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/auth/get-session', route => route.fulfill({ json: { user: { id: 'history-owner', name: 'Tester' }, session: { id: 'history-session' } } }));
  await page.route('**/api/v1/capabilities', route => route.fulfill({ json: { operations: [] } }));
  await page.route('**/api/v1/me', route => route.fulfill({ json: { freeUses: 0, processingCredits: 0 } }));
  await page.route('**/api/v1/jobs', route => route.fulfill({ json: { jobs: [] } }));
  await page.route('**/api/v1/jobs/history-pro', async route => {
    await pending;
    await route.fulfill({ json: { id: 'history-pro', operation: 'image-watermark-pro', status: 'READY', result: { id: 'history-result', metadata: { width: 80, height: 60, kind: 'image', contentType: 'image/jpeg', byteSize: 100 }, format: 'JPG', expiresAt: new Date(Date.now() + 86400000).toISOString(), expired: false }, charge: { status: 'settled', amount: 1, unit: 'processingCredits' }, createdAt: new Date().toISOString() } });
  });
  await openWorkspace(page, '/app/image?job=history-pro');
  await expect(page.getByRole('heading', { name: 'Choose a file', exact: true })).toBeVisible();
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  release();
  await expect.poll(() => names(events)).toContain('result_reopen');
  expect(events.filter(event => event.name === 'tool_open').map(event => event.payload.operation_id)).toEqual(['image-watermark-pro']);
  expect(names(events)).not.toContain('process_success');
});

test('cloud funnel observes accepted state once and preserves it across reload without leaking artifacts', async ({ page }) => {
  const events = await capture(page);
  const image = await sharp({ create: { width: 80, height: 60, channels: 3, background: '#c9b07b' } }).jpeg().toBuffer();
  const expiry = new Date(Date.now() + 86400000).toISOString();
  const artifact = { id: 'private-artifact', role: 'input', metadata: { kind: 'image', contentType: 'image/jpeg', byteSize: image.length, width: 80, height: 60 }, previewUrl: 'http://127.0.0.1:4379/fixture/analytics-image.jpg?token=private-token', expiresAt: expiry };
  const job = { id: 'private-task', operation: 'image-watermark', status: 'READY', input: artifact, result: { ...artifact, id: 'private-result', role: 'result' }, charge: { unit: 'freeUses', amount: 1, status: 'settled' }, createdAt: new Date().toISOString(), expiresAt: expiry };
  await page.route('**/api/auth/get-session', route => route.fulfill({ json: { user: { id: 'analytics-user', name: 'Tester' }, session: { id: 'test' } } }));
  await page.route('**/fixture/analytics-image.jpg?**', route => route.fulfill({ contentType: 'image/jpeg', body: image }));
  await page.route('**/fixture/analytics-upload', route => route.fulfill({ status: 200 }));
  await page.route('**/api/v1/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/capabilities')) return route.fulfill({ json: { operations: [{ operation: 'image-watermark', enabled: true, acceptedTypes: ['image/jpeg'], maxBytes: 10485760 }] } });
    if (path.endsWith('/me')) return route.fulfill({ json: { freeUses: 3, purchasedImageCredits: 0, processingCredits: 0 } });
    if (path.endsWith('/uploads')) return route.fulfill({ status: 201, json: { id: 'private-upload', uploadUrl: 'http://127.0.0.1:4379/fixture/analytics-upload' } });
    if (path.endsWith('/complete')) return route.fulfill({ status: 202, json: { status: 'validating' } });
    if (path.endsWith('/uploads/private-upload')) return route.fulfill({ json: { id: 'private-upload', status: 'ready', artifact } });
    if (path.endsWith('/quotes')) return route.fulfill({ status: 201, json: { id: 'private-quote', operation: 'image-watermark', amount: 1, unit: 'freeUses', expiresAt: new Date(Date.now() + 300000).toISOString(), expectedOutput: { format: 'JPG', contentType: 'image/jpeg', width: 80, height: 60 } } });
    if (path.endsWith('/jobs')) return route.fulfill({ json: route.request().method() === 'POST' ? job : { jobs: [job] } });
    if (path.endsWith('/jobs/private-task')) return route.fulfill({ json: job });
    return route.fulfill({ status: 404, json: { error: 'No real processing is allowed.' } });
  });
  await openWorkspace(page, '/app/image');
  await page.getByLabel('Upload file to workspace').setInputFiles({ name: 'private-user-file.jpg', mimeType: 'image/jpeg', buffer: image });
  const submit = page.getByRole('button', { name: 'Remove watermarks · 1 free image use', exact: true });
  await expect(submit).toBeEnabled();
  await submit.click();
  await expect.poll(() => names(events)).toContain('process_success');
  expect(names(events)).toEqual(expect.arrayContaining(['tool_open', 'media_selected', 'upload_start', 'upload_ready', 'quote_view', 'process_submit', 'process_start', 'process_success']));
  expect(names(events).indexOf('process_submit')).toBeLessThan(names(events).indexOf('process_start'));
  expect(names(events)).not.toContain('result_reopen');
  await page.reload();
  await expect(page.locator('.workspace-shell,.unified-workspace')).toBeVisible();
  await expect.poll(() => events.filter(event => event.name === 'result_reopen').length).toBe(1);
  await page.goto('/app/image?job=private-task');
  await expect.poll(() => events.filter(event => event.name === 'result_reopen').length).toBe(2);
  expect(events.filter(event => event.name === 'process_success')).toHaveLength(1);
  expect(events.filter(event => event.name === 'process_start')).toHaveLength(1);
  expect(JSON.stringify(events)).not.toMatch(/private-task|private-artifact|private-token|private-user-file|https?:|blob:/);
});

test('TikTok resolver and resource actions emit safe events and do not claim saved files', async ({ page, context }) => {
  const events = await capture(page);
  await page.route('**/api/auth/get-session', route => route.fulfill({ json: null }));
  await page.route('**/api/tools/tiktok/resolve', route => route.fulfill({ json: { videos: [{ url: 'http://127.0.0.1:4379/fixture/private-video.mp4?token=private-token' }], title: 'private-user-title' } }));
  await context.route('**/fixture/private-video.mp4?**', route => route.fulfill({ contentType: 'text/html', body: 'Local resource fixture' }));
  await page.goto('/app/free/tiktok');
  await page.getByRole('textbox', { name: 'TikTok URL', exact: true }).fill('https://www.tiktok.com/@private-user/video/123456789');
  await page.getByRole('button', { name: 'Save Video', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Download options' })).toBeVisible();
  await page.getByRole('link', { name: 'Open in new tab' }).click();
  await expect.poll(() => names(events)).toContain('download_started');
  expect(names(events)).toEqual(expect.arrayContaining(['tool_open', 'resolve_start', 'resolve_success']));
  expect(events.find(event => event.name === 'download_started')!.payload.download_action).toBe('open');
  expect(JSON.stringify(events)).not.toMatch(/private-user|private-token|private-video|https?:/);
});

test('purchase uses the fulfilled order amount and does not replay revenue from history or reload', async ({ page }) => {
  const events = await capture(page);
  const order = { id: 'analytics-order', paypalOrderId: 'PAYPAL-LOCAL', sku: 'starter', credits: 5, amountCents: 499, currency: 'USD', status: 'pending', createdAt: new Date().toISOString() };
  let fulfilled = false;
  await page.route('**/api/auth/get-session', route => route.fulfill({ json: { user: { id: 'analytics-buyer', name: 'Buyer' }, session: { id: 'buyer-session' } } }));
  await page.route('**/api/me/benefits', route => route.fulfill({ json: { balance: 0, paidBalance: 5, cap: 3, dailyReward: 1, checkedInToday: false } }));
  await page.route('**/api/payments/catalog', route => route.fulfill({ json: { enabled: true, clientId: 'local-sdk-only', environment: 'live', packages: [{ sku: 'starter', name: 'Starter', amountCents: 999, currency: 'USD', credits: 5 }] } }));
  await page.route('**/api/payments/orders', route => route.fulfill({ json: { orders: fulfilled ? [{ ...order, status: 'fulfilled' }] : [] } }));
  await page.route('**/api/payments/paypal/orders', route => route.fulfill({ status: 201, json: order }));
  await page.route('**/api/payments/paypal/orders/analytics-order/capture', route => { fulfilled = true; return route.fulfill({ json: { ...order, status: 'fulfilled' } }); });
  await page.route('https://www.paypal.com/sdk/js?**', route => route.fulfill({ contentType: 'application/javascript', body: `window.paypal={Buttons:function(options){let node;return{render:async function(container){node=document.createElement('button');node.textContent='Local PayPal fixture';node.onclick=async()=>{let id=await options.createOrder();await options.onApprove({orderID:id});};container.appendChild(node);},close:async()=>node?.remove()}}};` }));
  await page.goto('/app/credits?sku=starter');
  await page.getByRole('button', { name: 'Local PayPal fixture' }).click();
  await expect.poll(() => names(events)).toContain('purchase');
  expect(names(events)).toEqual(expect.arrayContaining(['begin_checkout', 'payment_start', 'purchase']));
  expect(events.find(event => event.name === 'purchase')!.payload).toMatchObject({ transaction_id: order.id, value: 4.99, currency: 'USD' });
  await page.reload();
  await expect(page.getByRole('region', { name: 'Review your purchase' })).toBeVisible();
  expect(events.filter(event => event.name === 'purchase')).toHaveLength(1);
});
