import { afterEach, describe, expect, it, vi } from 'vitest';
import { initializeAnalyticsPage, observeAnalyticsExposure } from './analytics-page';

afterEach(() => vi.unstubAllGlobals());
describe('analytics exposure timing', () => {
  it('excludes auxiliary link controls and invalid submissions from tool entry intent', () => {
    const queued: IArguments[] = [];
    vi.stubGlobal('window', { dataLayer: queued, __watermarkAnalytics: { enabled: true, measurementId: 'G-LOCAL', surface: 'site', page_type: 'tool_landing' }, sessionStorage: { setItem: vi.fn(), getItem: () => null } });
    const wrapper = {};
    class Control {
      dataset = {};
      valid = true;
      constructor(public type: string) {}
      hasAttribute() { return false; }
      getAttribute(name: string) { return name === 'type' ? this.type : null; }
      closest(selector: string): unknown { return selector === 'a,button' ? this : selector.includes('[data-link-tool-launcher]') ? wrapper : selector === 'form' ? { checkValidity: () => this.valid } : null; }
    }
    vi.stubGlobal('Element', Control); vi.stubGlobal('HTMLAnchorElement', class {});
    vi.stubGlobal('location', { pathname: '/tiktok-video-downloader', origin: 'https://www.watermarkgemini.com' });
    let click!: (event: { target: Control }) => void;
    vi.stubGlobal('document', { documentElement: { dataset: {} }, addEventListener: (_: string, callback: typeof click) => { click = callback; }, querySelector: () => null });
    initializeAnalyticsPage();
    click({ target: new Control('button') });
    const submit = new Control('submit'); submit.valid = false; click({ target: submit });
    expect(queued).toHaveLength(0);
    submit.valid = true; click({ target: submit });
    expect(queued.map(item => item[1])).toEqual(['tool_entry_click']);
  });
  it('waits for visible exposure, queues once and releases its observer', () => {
    const queued: IArguments[] = [];
    const values = new Map<string, string>();
    vi.stubGlobal('window', { dataLayer: queued, __watermarkAnalytics: { enabled: true, measurementId: 'G-LOCAL', surface: 'site', page_type: 'pricing' }, localStorage: { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value) } });
    let notify!: (entries: { isIntersecting: boolean }[]) => void;
    const observe = vi.fn(); const disconnect = vi.fn();
    vi.stubGlobal('IntersectionObserver', class {
      observe = observe; disconnect = disconnect;
      constructor(callback: typeof notify) { notify = callback; }
    });
    const node = {} as Element;
    const cleanup = observeAnalyticsExposure(node, 'view_item_list', { item_list_id: 'credits_packages' }, 'pricing-visit');
    expect(observe).toHaveBeenCalledWith(node);
    notify([{ isIntersecting: false }]); expect(queued).toHaveLength(0);
    notify([{ isIntersecting: true }]); notify([{ isIntersecting: true }]);
    expect(queued).toHaveLength(1);
    expect(Array.from(queued[0])).toEqual(['event', 'view_item_list', { surface: 'site', page_type: 'pricing', item_list_id: 'credits_packages' }]);
    cleanup(); expect(disconnect).toHaveBeenCalled();
  });
  it('does not invent an exposure for a missing node or unsupported observer', () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    expect(() => observeAnalyticsExposure(null, 'quote_view', {}, 'absent')()).not.toThrow();
    expect(() => observeAnalyticsExposure({} as Element, 'quote_view', {}, 'unsupported')()).not.toThrow();
  });
});
