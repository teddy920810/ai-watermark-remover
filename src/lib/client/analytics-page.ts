import { analyticsSource, completeAnalyticsLogin, hasPendingAnalyticsLogin, rememberAnalyticsSource, trackEvent, trackOnce, type AnalyticsEvent, type AnalyticsPayload } from './analytics';

export function observeAnalyticsExposure(element: Element | null, event: AnalyticsEvent, payload: AnalyticsPayload, identity: string) {
  if (!element || typeof IntersectionObserver === 'undefined') return () => {};
  const observer = new IntersectionObserver(entries => {
    if (!entries.some(entry => entry.isIntersecting)) return;
    trackOnce(event, payload, identity); observer.disconnect();
  });
  observer.observe(element);
  return () => observer.disconnect();
}
function packagePayload(element: HTMLElement) {
  try {
    const item = JSON.parse(element.dataset.analyticsPackage ?? '{}');
    return { item_list_id: 'credits_packages', currency: item.currency, value: item.amountCents / 100, items: [{ item_id: item.sku, item_name: item.name, price: item.amountCents / 100, quantity: 1 }] };
  } catch { return {}; }
}
export function initializeAnalyticsPage() {
  if (document.documentElement.dataset.analyticsBound) return;
  document.documentElement.dataset.analyticsBound = 'true';
  if (hasPendingAnalyticsLogin()) {
    // Redirect completion must use the same server-session authority as popup completion.
    void import('../../components/auth/auth-client').then(async ({ authClient }) => {
      if ((await authClient.getSession()).data?.user) completeAnalyticsLogin();
    }).catch(() => { /* Authentication errors remain owned by the existing UI. */ });
  }
  document.addEventListener('click', event => {
    const element = event.target instanceof Element ? event.target.closest<HTMLElement>('a,button') : null;
    if (!element || element.getAttribute('aria-disabled') === 'true' || element.hasAttribute('disabled')) return;
    if (element.dataset.analyticsPackage) {
      trackEvent('select_item', { ...packagePayload(element), ...analyticsSource() }); return;
    }
    const linkSubmit = element.closest('[data-link-tool-launcher]') && element.getAttribute('type') === 'submit' && element.closest('form')?.checkValidity();
    let isTool = element.hasAttribute('data-analytics-entry') || !!element.closest('[data-media-launcher]') || !!linkSubmit;
    if (element instanceof HTMLAnchorElement) {
      try {
        const url = new URL(element.href);
        if (url.origin === location.origin && url.pathname === '/pricing' && location.pathname.startsWith('/app')) rememberAnalyticsSource(location.pathname, 'workspace');
        isTool = url.origin === location.origin && (url.pathname === '/app' || url.pathname.startsWith('/app/')) && url.pathname !== '/app/credits' && url.searchParams.get('view') !== 'recent' && !url.searchParams.has('job');
      } catch { return; }
    }
    if (!isTool) return;
    const entry_point = element.closest('header') ? 'header' : element.closest('footer') ? 'footer' : element.closest('.unified-sidebar') ? 'app_sidebar' : element.closest('.unified-tool-grid') ? 'app_overview' : element.closest('.hero,.landing-hero') ? 'hero' : 'body';
    rememberAnalyticsSource(location.pathname, entry_point);
    trackEvent('tool_entry_click', { entry_point });
  }, { capture: true });
  const packages = document.querySelector<HTMLElement>('[data-analytics-catalog]');
  if (packages) {
    try {
      const catalog = JSON.parse(packages.dataset.analyticsCatalog ?? '{}');
      const items = [...packages.querySelectorAll<HTMLElement>('[data-analytics-package]')].flatMap(element => (packagePayload(element).items ?? []) as unknown[]);
      observeAnalyticsExposure(packages, 'view_item_list', { item_list_id: 'credits_packages', items, payment_environment: catalog.environment, catalog_enabled: catalog.enabled }, `catalog:${performance.timeOrigin}`);
    } catch { /* Invalid analytics metadata cannot affect pricing. */ }
  }
}
