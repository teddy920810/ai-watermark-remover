import { localOperationCatalog, operationCatalog, resolverOperationCatalog } from '../contracts/operation-catalog';

export type AnalyticsEvent = 'tool_entry_click' | 'tool_open' | 'media_selected' | 'login_start' | 'login' | 'upload_start' | 'upload_ready' | 'quote_view' | 'process_submit' | 'process_start' | 'process_success' | 'process_failed' | 'process_not_detected' | 'process_cancelled' | 'download_started' | 'result_reopen' | 'upgrade_view' | 'upgrade_click' | 'handoff_ready' | 'resolve_start' | 'resolve_success' | 'resolve_failed' | 'view_item_list' | 'select_item' | 'begin_checkout' | 'payment_start' | 'purchase' | 'checkout_outcome' | 'flow_error';
export type AnalyticsPayload = Record<string, unknown>;
interface AnalyticsConfig { enabled: boolean; measurementId: string; surface: string; page_type: string }
declare global { interface Window { __watermarkAnalytics?: AnalyticsConfig; dataLayer?: IArguments[] } }
export const campaignKeys = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_id', 'utm_term', 'utm_content', 'gclid', 'dclid', 'gbraid', 'wbraid'];
const storageKey = 'watermarkgemini:analytics:v1';
const ttl = 7 * 24 * 60 * 60 * 1000;
const catalog = { ...operationCatalog, ...localOperationCatalog, ...resolverOperationCatalog };
const fields = new Set(['surface', 'page_type', 'tool_id', 'operation_id', 'media_kind', 'execution_mode', 'entry_point', 'stage', 'error_code', 'download_action', 'outcome', 'method', 'credit_unit', 'balance_state', 'payment_environment', 'item_list_id']);
const safeCode = /^[a-z][a-z0-9_-]{0,63}$/;

export function analyticsContext(value: string) {
  const url = new URL(value);
  const path = url.pathname;
  const app = path === '/app' || path.startsWith('/app/');
  const workspace = path !== '/app' || ['operation', 'job', 'handoff'].some(key => url.searchParams.has(key));
  const page_type = path === '/pricing' ? 'pricing' : path === '/app/credits' ? 'checkout' : app ? workspace ? 'workspace' : 'app_overview' : path === '/' ? 'home' : path === '/blog' || path.startsWith('/blog/page/') ? 'blog_list' : path.startsWith('/blog/') ? 'blog_article' : ['/privacy', '/terms'].includes(path) ? 'legal' : 'tool_landing';
  return { surface: app ? 'app' : 'site', page_type };
}

export function safeAnalyticsUrl(value: string, referrer = false): string {
  try {
    const url = new URL(value);
    if (!['https:', 'http:'].includes(url.protocol)) return '';
    if (referrer && typeof window !== 'undefined' && url.origin !== window.location.origin) return `${url.origin}/`;
    const query = new URLSearchParams();
    if (!referrer) {
      for (const key of campaignKeys) {
        const value = url.searchParams.get(key);
        if (value && /^[a-zA-Z0-9_.~-]{1,150}$/.test(value)) query.set(key, value);
      }
    }
    return `${url.origin}${url.pathname}${query.size ? `?${query}` : ''}`;
  } catch { return ''; }
}

function allowed() {
  try {
    const config = window.__watermarkAnalytics;
    return !!config?.enabled && (window as unknown as Record<string, unknown>)[`ga-disable-${config.measurementId}`] !== true;
  } catch { return false; }
}
function records(): Record<string, number> {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(storageKey) ?? '{}');
    return Object.fromEntries(Object.entries(parsed).filter((entry): entry is [string, number] => typeof entry[1] === 'number' && entry[1] > Date.now() - ttl).slice(-199));
  } catch { return {}; }
}
function seen(key: string) { return !!records()[key]; }
function remember(key: string) {
  try { window.localStorage.setItem(storageKey, JSON.stringify({ ...records(), [key]: Date.now() })); } catch { /* Storage must not interrupt business actions. */ }
}
function queue(_command: string, _name: string | AnalyticsPayload, _payload?: AnalyticsPayload) {
  // Preserve Google's Arguments queue, including when Astro scopes gtag to its initializer.
  // https://developers.google.com/tag-platform/tag-manager/datalayer
  // eslint-disable-next-line prefer-rest-params
  window.dataLayer?.push(arguments);
}
function cleanPayload(payload: AnalyticsPayload) {
  const clean: AnalyticsPayload = {};
  for (const [key, value] of Object.entries(payload)) {
    if (key === 'credit_unit' && typeof value === 'string' && ['freeUses', 'purchasedImageCredits', 'processingCredits', 'credits'].includes(value)) clean[key] = value;
    else if (fields.has(key) && typeof value === 'string' && safeCode.test(value)) {
      if (key === 'operation_id' && !Object.hasOwn(catalog, value)) continue;
      clean[key] = value;
    } else if (['elapsed_ms', 'credit_amount', 'value'].includes(key) && typeof value === 'number' && Number.isFinite(value) && value >= 0) clean[key] = key === 'elapsed_ms' ? Math.round(value) : value;
    else if (key === 'catalog_enabled' && typeof value === 'boolean') clean[key] = value;
    else if (key === 'currency' && typeof value === 'string' && /^[A-Z]{3}$/.test(value)) clean[key] = value;
    else if (key === 'transaction_id' && typeof value === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(value)) clean[key] = value;
    else if (key === 'source_page' && typeof value === 'string' && /^\/[a-zA-Z0-9/_-]*$/.test(value)) clean[key] = value;
    else if (key === 'items' && Array.isArray(value)) {
      clean.items = value.slice(0, 20).flatMap(item => {
        if (!item || typeof item.item_id !== 'string' || !safeCode.test(item.item_id) || !Number.isFinite(item.price) || item.price < 0) return [];
        // Names come only from the validated server catalog; never accept arbitrary item objects.
        const name = typeof item.item_name === 'string' && /^[a-zA-Z0-9 _-]{1,80}$/.test(item.item_name) ? item.item_name : item.item_id;
        return [{ item_id: item.item_id, item_name: name, price: item.price, quantity: 1 }];
      });
    }
  }
  return clean;
}

export function trackEvent(name: AnalyticsEvent, payload: AnalyticsPayload = {}): boolean {
  try {
    if (!allowed() || !window.dataLayer) return false;
    const config = window.__watermarkAnalytics!;
    queue('event', name, cleanPayload({ surface: config.surface, page_type: config.page_type, ...payload }));
    return true;
  } catch { return false; }
}
export function trackOnce(name: AnalyticsEvent, payload: AnalyticsPayload, identity: string) {
  try {
    if (!allowed() || seen(`${name}:${identity}`)) return false;
    if (!trackEvent(name, payload)) return false;
    remember(`${name}:${identity}`); return true;
  } catch { return false; }
}
export function operationAnalytics(operation: string): AnalyticsPayload {
  if (!Object.hasOwn(catalog, operation)) return {};
  const execution_mode = Object.hasOwn(localOperationCatalog, operation) ? 'local' : Object.hasOwn(resolverOperationCatalog, operation) ? 'resolver' : 'cloud';
  return { operation_id: operation, tool_id: execution_mode === 'local' ? 'gemini' : execution_mode === 'resolver' ? 'tiktok' : operation, media_kind: operation.includes('video') ? 'video' : 'image', execution_mode };
}
export function flowError(stage: string, error_code: string, identity?: string) { if (identity) trackOnce('flow_error', { stage, error_code }, `${stage}:${identity}:${error_code}`); else trackEvent('flow_error', { stage, error_code }); }
export function wasAnalyticsTracked(name: AnalyticsEvent, identity: string) { try { return allowed() && seen(`${name}:${identity}`); } catch { return false; } }
export function rememberAnalyticsSource(source: string, entry_point: string) {
  try { if (allowed()) window.sessionStorage.setItem('watermarkgemini:analytics-source', JSON.stringify(cleanPayload({ source_page: source.split(/[?#]/)[0], entry_point }))); } catch { /* Optional attribution. */ }
}
export function analyticsSource(): AnalyticsPayload {
  try { return allowed() ? cleanPayload(JSON.parse(window.sessionStorage.getItem('watermarkgemini:analytics-source') ?? '{}')) : {}; } catch { return {}; }
}
export function startAnalyticsLogin() {
  try {
    if (trackEvent('login_start', { method: 'google' })) window.sessionStorage.setItem('watermarkgemini:analytics-login', String(Date.now()));
  } catch { /* Login works when storage is blocked. */ }
}
export function hasPendingAnalyticsLogin() {
  try {
    if (!allowed()) return false;
    const started = Number(window.sessionStorage.getItem('watermarkgemini:analytics-login'));
    return started > 0 && Date.now() - started < 30 * 60 * 1000;
  } catch { return false; }
}
export function completeAnalyticsLogin() {
  try {
    if (!allowed()) return;
    const key = 'watermarkgemini:analytics-login';
    const started = Number(window.sessionStorage.getItem(key));
    window.sessionStorage.removeItem(key);
    if (started && Date.now() - started < 30 * 60 * 1000) trackOnce('login', { method: 'google' }, String(started));
  } catch { /* Never reject authentication because analytics failed. */ }
}
interface ObservedJob { id: string; operation: string; status: string; result?: unknown }
export function trackAcceptedJob(job: ObservedJob) {
  trackOnce('process_start', operationAnalytics(job.operation), job.id);
  observeAnalyticsJob(job);
}
export function observeAnalyticsJob(job: ObservedJob) {
  try {
    if (!allowed() || !seen(`process_start:${job.id}`) || seen(`terminal:${job.id}`)) return;
    const name = job.status === 'READY' && job.result ? 'process_success' : ['FAILED', 'REFUNDED'].includes(job.status) ? 'process_failed' : null;
    if (name && trackEvent(name, operationAnalytics(job.operation))) remember(`terminal:${job.id}`);
  } catch { /* Observation does not own the task lifecycle. */ }
}
export function isAnalyticsJobTracked(id: string) { try { return allowed() && seen(`process_start:${id}`); } catch { return false; } }
export function trackPurchase(order: { id: string; sku: string; amountCents: number; currency: string; status: string }, environment?: string, itemName = order.sku) {
  if (environment !== 'live' || order.status !== 'fulfilled' || !Number.isSafeInteger(order.amountCents) || order.amountCents <= 0) return;
  trackOnce('purchase', { transaction_id: order.id, currency: order.currency, value: order.amountCents / 100, payment_environment: 'live', items: [{ item_id: order.sku, item_name: itemName, price: order.amountCents / 100, quantity: 1 }] }, order.id);
}
