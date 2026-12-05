import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { analyticsContext, safeAnalyticsUrl, trackEvent, trackOnce, trackAcceptedJob, observeAnalyticsJob, trackPurchase, startAnalyticsLogin, completeAnalyticsLogin } from './analytics';

function memoryStorage() {
  const values = new Map<string, string>();
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key) };
}
let commands: IArguments[];
beforeEach(() => {
  commands = [];
  vi.stubGlobal('window', {
    dataLayer: commands, localStorage: memoryStorage(), sessionStorage: memoryStorage(),
    location: { href: 'https://www.watermarkgemini.com/app/image?job=private-job', pathname: '/app/image', origin: 'https://www.watermarkgemini.com' },
    __watermarkAnalytics: { enabled: true, measurementId: 'G-TEST123', surface: 'app', page_type: 'workspace' },
  });
});
afterEach(() => vi.unstubAllGlobals());
const events = () => commands.map(command => Array.from(command));

describe('GA4 business analytics boundary', () => {
  it('queues real Arguments and filters filenames, URLs, invalid fields and raw error messages', () => {
    trackEvent('process_success', { operation_id: 'video-watermark', media_kind: 'video', elapsed_ms: 210.5, filename: 'private.mp4', url: 'https://private.invalid', error_code: 'https://private.invalid', message: 'user@example.test' } as never);
    expect(Object.prototype.toString.call(commands[0])).toBe('[object Arguments]');
    expect(events()).toEqual([['event', 'process_success', { surface: 'app', page_type: 'workspace', operation_id: 'video-watermark', media_kind: 'video', elapsed_ms: 211 }]]);
  });
  it('does not queue or persist when collection is disabled, even with a gtag stub', () => {
    window.__watermarkAnalytics!.enabled = false;
    trackOnce('process_submit', {}, 'disabled-submit');
    expect(commands).toHaveLength(0);
    window.__watermarkAnalytics!.enabled = true;
    trackOnce('process_submit', {}, 'disabled-submit');
    expect(commands).toHaveLength(1);
    (window as unknown as Record<string, unknown>)['ga-disable-G-TEST123'] = true;
    trackEvent('login', { method: 'google' });
    expect(commands).toHaveLength(1);
  });
  it('keeps once markers across module reload and lets real download actions repeat', async () => {
    trackOnce('process_start', { operation_id: 'image-watermark' }, 'job-one');
    vi.resetModules();
    const reloaded = await import('./analytics');
    reloaded.trackOnce('process_start', { operation_id: 'image-watermark' }, 'job-one');
    reloaded.trackEvent('download_started', { download_action: 'save' });
    reloaded.trackEvent('download_started', { download_action: 'save' });
    expect(events().map(event => event[1])).toEqual(['process_start', 'download_started', 'download_started']);
  });
  it('observes accepted jobs once, keeps UNKNOWN pending and never turns old READY history into success', () => {
    observeAnalyticsJob({ id: 'historical', operation: 'image-watermark', status: 'READY', result: {} });
    trackAcceptedJob({ id: 'new-job', operation: 'image-watermark', status: 'UNKNOWN' });
    observeAnalyticsJob({ id: 'new-job', operation: 'image-watermark', status: 'UNKNOWN' });
    observeAnalyticsJob({ id: 'new-job', operation: 'image-watermark', status: 'READY', result: {} });
    observeAnalyticsJob({ id: 'new-job', operation: 'image-watermark', status: 'READY', result: {} });
    expect(events().map(event => event[1])).toEqual(['process_start', 'process_success']);
    trackAcceptedJob({ id: 'failed-job', operation: 'image-watermark', status: 'FAILED' });
    observeAnalyticsJob({ id: 'failed-job', operation: 'image-watermark', status: 'REFUNDED' });
    expect(events().filter(event => event[1] === 'process_failed')).toHaveLength(1);
  });
  it('records only fulfilled live orders and derives currency values from accepted orders', () => {
    const order = { id: 'order-one', sku: 'starter', amountCents: 1299, currency: 'USD', status: 'pending' };
    trackPurchase(order, 'live');
    trackPurchase({ ...order, status: 'fulfilled' }, 'sandbox');
    expect(commands).toHaveLength(0);
    trackPurchase({ ...order, status: 'fulfilled' }, 'live');
    trackPurchase({ ...order, status: 'fulfilled' }, 'live');
    expect(events()).toEqual([['event', 'purchase', expect.objectContaining({ transaction_id: 'order-one', currency: 'USD', value: 12.99, items: [{ item_id: 'starter', item_name: 'starter', price: 12.99, quantity: 1 }] })]]);
  });
  it('confirms only initiated logins and consumes completion once', () => {
    completeAnalyticsLogin();
    startAnalyticsLogin();
    completeAnalyticsLogin();
    completeAnalyticsLogin();
    expect(events().map(event => event[1])).toEqual(['login_start', 'login']);
  });
  it('normalizes private page URLs while retaining validated acquisition parameters', () => {
    expect(safeAnalyticsUrl('https://www.watermarkgemini.com/app?job=secret&handoff=secret&returnTo=secret#private')).toBe('https://www.watermarkgemini.com/app');
    expect(safeAnalyticsUrl('https://www.watermarkgemini.com/blog/example?utm_source=google&utm_medium=cpc&email=user@example.test')).toBe('https://www.watermarkgemini.com/blog/example?utm_source=google&utm_medium=cpc');
    expect(safeAnalyticsUrl('https://outside.invalid/path?token=secret', true)).toBe('https://outside.invalid/');
    expect(analyticsContext('https://www.watermarkgemini.com/pricing')).toEqual({ surface: 'site', page_type: 'pricing' });
    expect(analyticsContext('https://www.watermarkgemini.com/app/credits')).toEqual({ surface: 'app', page_type: 'checkout' });
    expect(analyticsContext('https://www.watermarkgemini.com/app?operation=image-watermark')).toEqual({ surface: 'app', page_type: 'workspace' });
    expect(safeAnalyticsUrl('https://www.watermarkgemini.com/app?utm_source=google&job=private')).toBe('https://www.watermarkgemini.com/app?utm_source=google');
  });
  it('keeps analytics failures outside the business flow', () => {
    vi.stubGlobal('window', { get localStorage() { throw new Error('storage blocked'); }, get dataLayer() { throw new Error('queue blocked'); }, __watermarkAnalytics: { enabled: true } });
    expect(() => trackOnce('process_submit', {}, 'no-storage')).not.toThrow();
  });
});
