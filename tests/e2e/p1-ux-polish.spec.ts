import { expect, test, type Route } from '@playwright/test';
import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { openWorkspace } from '../helpers/workspace';

test.setTimeout(90_000);

const origin = 'http://127.0.0.1:4379';
const until = () => new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

test.beforeEach(async ({ page }) => {
  await page.route('https://fonts.googleapis.com/**', route => route.fulfill({ contentType: 'text/css', body: '' }));
});

test('object editor shows proportional brush cursor preview and supports zoomed panning without painting', async ({ page }) => {
  const image = await sharp({ create: { width: 400, height: 300, channels: 3, background: '#95bbaa' } }).png().toBuffer();
  const artifact = {
    id: 'pan-input',
    role: 'input',
    metadata: { kind: 'image', contentType: 'image/png', width: 400, height: 300, byteSize: image.length },
    previewUrl: `${origin}/fixture/pan.png`,
    expiresAt: until(),
  };
  await page.route('**/api/auth/get-session', route => json(route, { user: { id: 'pan-user', name: 'Pan User' }, session: { id: 's1' } }));
  await page.route('**/api/v1/capabilities', route => json(route, { operations: [{ operation: 'object-removal', enabled: true, acceptedTypes: ['image/png'], maxBytes: 10485760 }] }));
  await page.route('**/api/v1/me', route => json(route, { walletMode: 'unified', unit: 'credits', credits: 100, admissionEnabled: true }));
  await page.route('**/api/v1/jobs', route => json(route, { jobs: [] }));
  await page.route('**/fixture/pan.png', route => route.fulfill({ status: 200, contentType: 'image/png', body: image }));
  await page.route('**/api/v1/uploads', route => json(route, { id: 'pan-up', uploadUrl: `${origin}/fixture/pan-up` }, 201));
  await page.route('**/fixture/pan-up', route => route.fulfill({ status: 200 }));
  await page.route('**/api/v1/uploads/pan-up/complete', route => json(route, { status: 'validating' }, 202));
  await page.route('**/api/v1/uploads/pan-up', route => json(route, { id: 'pan-up', status: 'ready', artifact }));

  await openWorkspace(page, '/app?operation=object-removal');
  await page.getByLabel('Upload file to workspace').setInputFiles({ name: 'pan.png', mimeType: 'image/png', buffer: image });
  const canvas = page.getByLabel('Object removal mask canvas');
  await expect(canvas).toBeVisible();
  const box = (await canvas.boundingBox())!;

  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
  const cursor = page.locator('[data-brush-cursor]');
  await expect(cursor).toBeVisible();
  const initialSize = (await cursor.boundingBox())!.width;

  await page.getByLabel('Brush size').fill('120');
  await canvas.scrollIntoViewIfNeeded();
  const boxAfterResize = (await canvas.boundingBox())!;
  await page.mouse.move(boxAfterResize.x + boxAfterResize.width * 0.52, boxAfterResize.y + boxAfterResize.height * 0.52);
  await expect(cursor).toBeVisible();
  const largerSize = (await cursor.boundingBox())!.width;
  expect(largerSize).toBeGreaterThan(initialSize);

  await page.getByRole('button', { name: 'Lasso', exact: true }).click();
  await canvas.scrollIntoViewIfNeeded();
  const boxLasso = (await canvas.boundingBox())!;
  await page.mouse.move(boxLasso.x + boxLasso.width * 0.5, boxLasso.y + boxLasso.height * 0.5);
  await expect(cursor).toHaveCount(0);

  await page.getByRole('button', { name: 'Brush', exact: true }).click();
  const panButton = page.getByRole('button', { name: 'Pan zoomed image', exact: true });
  await expect(panButton).toBeDisabled();

  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await expect(panButton).toBeEnabled();
  await panButton.click();
  await expect(panButton).toHaveAttribute('aria-pressed', 'true');

  const scroll = page.locator('.workspace-image-scroll');
  const stageBox = (await scroll.boundingBox())!;
  await page.mouse.move(stageBox.x + stageBox.width * 0.7, stageBox.y + stageBox.height * 0.7);
  await page.mouse.down();
  await page.mouse.move(stageBox.x + stageBox.width * 0.3, stageBox.y + stageBox.height * 0.4, { steps: 4 });
  await page.mouse.up();

  const scrolled = await scroll.evaluate(el => ({ left: el.scrollLeft, top: el.scrollTop }));
  expect(scrolled.left + scrolled.top).toBeGreaterThan(0);

  const paintedPixels = await canvas.evaluate((el: HTMLCanvasElement) =>
    el.getContext('2d')!.getImageData(0, 0, el.width, el.height).data.filter((v, idx) => idx % 4 === 3 && v > 0).length
  );
  expect(paintedPixels).toBe(0);

  // Space activates the focused control even when image panning is available.
  const zoomIn = page.getByRole('button', { name: 'Zoom in', exact: true });
  await zoomIn.focus();
  await page.keyboard.press('Space');
  await expect(page.locator('.workspace-zoom')).toContainText('175%');
});

test('multi-stroke object painting within debounce window batches into a single mask upload and quote', async ({ page }) => {
  const image = await sharp({ create: { width: 160, height: 120, channels: 3, background: '#95bbaa' } }).png().toBuffer();
  const artifact = {
    id: 'batch-input',
    role: 'input',
    metadata: { kind: 'image', contentType: 'image/png', width: 160, height: 120, byteSize: image.length },
    previewUrl: `${origin}/fixture/batch.png`,
    expiresAt: until(),
  };
  let maskUploads = 0;
  let quoteCalls = 0;
  await page.route('**/api/auth/get-session', route => json(route, { user: { id: 'batch-user', name: 'Batch User' }, session: { id: 's2' } }));
  await page.route('**/api/v1/capabilities', route => json(route, { operations: [{ operation: 'object-removal', enabled: true, acceptedTypes: ['image/png'], maxBytes: 10485760 }] }));
  await page.route('**/api/v1/me', route => json(route, { walletMode: 'unified', unit: 'credits', credits: 100, admissionEnabled: true }));
  await page.route('**/api/v1/jobs', route => json(route, { jobs: [] }));
  await page.route('**/fixture/batch.png', route => route.fulfill({ status: 200, contentType: 'image/png', body: image }));
  await page.route('**/api/v1/uploads', route => {
    const body = route.request().postDataJSON() as { kind: string };
    if (body.kind === 'mask') maskUploads += 1;
    const id = body.kind === 'mask' ? `mask-${maskUploads}` : 'media-up';
    return json(route, { id, uploadUrl: `${origin}/fixture/${id}` }, 201);
  });
  await page.route('**/fixture/media-up', route => route.fulfill({ status: 200 }));
  await page.route('**/fixture/mask-*', route => route.fulfill({ status: 200 }));
  await page.route('**/api/v1/uploads/*/complete', route => json(route, { status: 'validating' }, 202));
  await page.route('**/api/v1/uploads/media-up', route => json(route, { id: 'media-up', status: 'ready', artifact }));
  await page.route('**/api/v1/uploads/mask-*', route => {
    const id = route.request().url().split('/').at(-1)!;
    return json(route, { id, status: 'ready', artifact: { id, role: 'mask', metadata: { kind: 'mask', contentType: 'image/png', width: 160, height: 120, byteSize: 100 }, expiresAt: until() } });
  });
  await page.route('**/api/v1/quotes', route => {
    quoteCalls += 1;
    return json(route, { id: `q-${quoteCalls}`, operation: 'object-removal', amount: 10, unit: 'credits', expiresAt: until(), expectedOutput: { contentType: 'image/png', format: 'PNG', width: 160, height: 120 } });
  });

  await openWorkspace(page, '/app?operation=object-removal');
  await page.getByLabel('Upload file to workspace').setInputFiles({ name: 'batch.png', mimeType: 'image/png', buffer: image });
  const canvas = page.getByLabel('Object removal mask canvas');
  await expect(canvas).toBeVisible();
  const box = (await canvas.boundingBox())!;

  // Control the debounce clock so host scheduling cannot turn 500 ms into a longer pause.
  await page.clock.install();
  await page.clock.pauseAt(new Date());
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.3);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.35, box.y + box.height * 0.3);
  await page.mouse.up();

  await page.clock.runFor(500);
  expect(maskUploads).toBe(0);

  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.6);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.65, box.y + box.height * 0.6);
  await page.mouse.up();

  await page.clock.resume();
  await expect(page.getByRole('button', { name: 'Remove object · 10 Credits', exact: true })).toBeEnabled();
  expect(maskUploads).toBe(1);
  expect(quoteCalls).toBe(1);
});

test('video fixed selection supports dragging to reposition and resizing via corner handles', async ({ page }) => {
  const video = readFileSync(new URL('../fixtures/workspace-24fps.mp4', import.meta.url));
  const metadata = { kind: 'video', contentType: 'video/mp4', byteSize: video.length, width: 160, height: 90, durationSeconds: 2, fps: 24, hasAudio: true };
  const artifact = { id: 'video-in', role: 'input', metadata, previewUrl: `${origin}/fixture/drag.mp4`, expiresAt: until() };
  await page.route('**/api/auth/get-session', route => json(route, { user: { id: 'vid-user', name: 'Vid User' }, session: { id: 's3' } }));
  await page.route('**/api/v1/capabilities', route => json(route, { operations: [{ operation: 'video-watermark', enabled: true, acceptedTypes: ['video/mp4'], maxBytes: 100 * 1024 * 1024, maxDurationSeconds: 540, requiredFps: 24 }] }));
  await page.route('**/api/v1/me', route => json(route, { walletMode: 'unified', unit: 'credits', credits: 500, admissionEnabled: true }));
  await page.route('**/api/v1/jobs', route => json(route, { jobs: [] }));
  await page.route('**/fixture/drag.mp4', route => route.fulfill({ status: 200, contentType: 'video/mp4', body: video }));
  await page.route('**/api/v1/uploads', route => {
    const body = route.request().postDataJSON() as { kind: string };
    const id = body.kind === 'mask' ? 'vmask-up' : 'vid-up';
    return json(route, { id, uploadUrl: `${origin}/fixture/${id}` }, 201);
  });
  await page.route('**/fixture/vid-up', route => route.fulfill({ status: 200 }));
  await page.route('**/fixture/vmask-up', route => route.fulfill({ status: 200 }));
  await page.route('**/api/v1/uploads/*/complete', route => json(route, { status: 'validating' }, 202));
  await page.route('**/api/v1/uploads/vid-up', route => json(route, { id: 'vid-up', status: 'ready', artifact }));
  await page.route('**/api/v1/uploads/vmask-up', route => json(route, { id: 'vmask-up', status: 'ready', artifact: { id: 'vmask', role: 'mask', metadata: { kind: 'mask', contentType: 'image/png', width: 160, height: 90, byteSize: 100 }, expiresAt: until() } }));
  await page.route('**/api/v1/quotes', route => json(route, { id: 'vq-1', operation: 'video-watermark', amount: 100, unit: 'credits', expiresAt: until(), expectedOutput: { contentType: 'video/mp4', format: 'MP4', width: 160, height: 90, durationSeconds: 2 } }));

  await openWorkspace(page, '/app/video');
  await page.getByLabel('Upload file to workspace').setInputFiles({ name: 'drag.mp4', mimeType: 'video/mp4', buffer: video });
  await page.getByLabel('Fixed area', { exact: false }).check();

  const stage = page.locator('.workspace-video-stage');
  const stageBox = (await stage.boundingBox())!;
  await page.mouse.move(stageBox.x + stageBox.width * 0.2, stageBox.y + stageBox.height * 0.2);
  await page.mouse.down();
  await page.mouse.move(stageBox.x + stageBox.width * 0.5, stageBox.y + stageBox.height * 0.5, { steps: 4 });
  await page.mouse.up();

  const selection = page.getByLabel('Fixed watermark area');
  await expect(selection).toBeVisible();
  const initialBox = (await selection.boundingBox())!;

  // Drag selection box to move it right & down
  await page.mouse.move(initialBox.x + initialBox.width * 0.5, initialBox.y + initialBox.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(initialBox.x + initialBox.width * 0.5 + 40, initialBox.y + initialBox.height * 0.5 + 20, { steps: 3 });
  await page.mouse.up();

  const movedBox = (await selection.boundingBox())!;
  expect(movedBox.x).toBeGreaterThan(initialBox.x + 20);
  expect(movedBox.y).toBeGreaterThan(initialBox.y + 10);
  expect(Math.abs(movedBox.width - initialBox.width)).toBeLessThan(3);

  // Resize via bottom-right handle
  const seHandle = page.getByRole('button', { name: 'Resize selection bottom right' });
  const handleBox = (await seHandle.boundingBox())!;
  await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(handleBox.x + handleBox.width / 2 + 30, handleBox.y + handleBox.height / 2 + 20, { steps: 3 });
  await page.mouse.up();

  const resizedBox = (await selection.boundingBox())!;
  expect(resizedBox.width).toBeGreaterThan(movedBox.width + 15);
  expect(resizedBox.height).toBeGreaterThan(movedBox.height + 10);
});

test('public pricing keeps workspace and order navigation accessible on mobile and tablet widths', async ({ page }) => {
  for (const width of [768, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/pricing');
    const mobileNav = page.getByRole('navigation', { name: 'Pricing quick links' });
    await expect(mobileNav).toBeVisible();
    await expect(mobileNav.getByRole('link', { name: 'Open app', exact: true })).toBeVisible();
    await expect(mobileNav.getByRole('link', { name: 'Your orders', exact: true })).toHaveAttribute('href', '/app/credits#orders');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
});

test('workspace account menu provides daily check-in and refreshes credits without breaking unmocked pages', async ({ page }) => {
  let checked = false;
  await page.route('**/api/auth/get-session', route => json(route, { user: { id: 'checkin-user', name: 'Checkin User', image: '/favicon.svg' }, session: { id: 's4' } }));
  await page.route('**/api/v1/capabilities', route => json(route, { operations: [] }));
  await page.route('**/api/v1/me', route => json(route, { walletMode: 'unified', unit: 'credits', credits: checked ? 1100 : 1000, admissionEnabled: true }));
  await page.route('**/api/me/benefits', route => json(route, {
    walletMode: 'unified', unit: 'credits', credits: checked ? 1100 : 1000, cap: 300, dailyReward: 100,
    rewardAvailable: checked ? 200 : 100, rewardReserved: 0, dailyRewardAvailable: checked ? 0 : 100, checkedInToday: checked, epoch: 1,
  }));
  await page.route('**/api/me/check-in', route => {
    expect(route.request().method()).toBe('POST');
    expect(route.request().headers()['x-credits-contract']).toBe('credits-v1');
    checked = true;
    return json(route, {
      walletMode: 'unified', unit: 'credits', credits: 1100, cap: 300, dailyReward: 100,
      rewardAvailable: 200, rewardReserved: 0, dailyRewardAvailable: 0, checkedInToday: true, epoch: 1,
      granted: true, balanceFull: false, rewardGranted: 100,
    });
  });

  await openWorkspace(page, '/app');
  await expect(page.locator('.unified-balance')).toContainText('1000 Credits');
  await page.getByRole('button', { name: 'Account menu', exact: true }).click();
  const checkIn = page.locator('.unified-account-panel').getByRole('button', { name: 'Daily check-in +100 Credits', exact: true });
  await expect(checkIn).toBeVisible();
  await checkIn.click();
  await expect(page.locator('.unified-balance')).toContainText('1100 Credits');
  await expect(page.locator('.unified-account-panel').getByRole('button', { name: 'Checked in today', exact: true })).toBeDisabled();
});
