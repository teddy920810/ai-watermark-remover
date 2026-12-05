import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

const source = readFileSync(new URL('./Analytics.astro', import.meta.url), 'utf8');
const inline = source.match(/<script is:inline define:vars=[^\n>]+>([\s\S]*?)<\/script>/)![1];
describe('shared Google tag initialization', () => {
  it.each(['/app?operation=background-removal', '/app?job=private-job'])('uses the visitor URL for prerendered workspace context: %s', path => {
    const target = { location: { href: `https://www.watermarkgemini.com${path}`, origin: 'https://www.watermarkgemini.com' }, dataLayer: [] as IArguments[] };
    runInNewContext(inline, { window: target, dataLayer: target.dataLayer, navigator: {}, document: { referrer: '' }, URL, URLSearchParams, analyticsId: 'G-TEST123', canonicalOrigin: 'https://www.watermarkgemini.com', context: { surface: 'app', page_type: 'app_overview' }, campaignKeys: ['utm_source'] });
    expect(Array.from(target.dataLayer[0])).toEqual(['set', expect.objectContaining({ surface: 'app', page_type: 'workspace', page_location: 'https://www.watermarkgemini.com/app' })]);
    expect(target).toHaveProperty('__watermarkAnalytics.page_type', 'workspace');
  });
  it.each([['/pricing', 'site', 'pricing'], ['/app/credits', 'app', 'checkout'], ['/app?view=tools', 'app', 'app_overview']])('keeps the page classification for %s', (path, surface, page_type) => {
    const target = { location: { href: `https://www.watermarkgemini.com${path}`, origin: 'https://www.watermarkgemini.com' }, dataLayer: [] as IArguments[] };
    runInNewContext(inline, { window: target, dataLayer: target.dataLayer, navigator: {}, document: { referrer: '' }, URL, URLSearchParams, analyticsId: 'G-TEST123', canonicalOrigin: 'https://www.watermarkgemini.com', context: { surface, page_type }, campaignKeys: [] });
    expect(Array.from(target.dataLayer[0])).toEqual(['set', expect.objectContaining({ surface, page_type })]);
  });
  it('preserves the vendor queue and initializes only after safe page context', () => {
    expect(source).toContain('function gtag(){dataLayer.push(arguments);}');
    expect(source).toContain("gtag('js', new Date());");
    expect(source).toContain("gtag('config', analyticsId, context);");
    const target = { location: { href: 'https://www.watermarkgemini.com/app/image?job=secret&handoff=secret#secret', origin: 'https://www.watermarkgemini.com' }, dataLayer: [] as IArguments[], navigator: {} };
    runInNewContext(inline, { window: target, dataLayer: target.dataLayer, navigator: target.navigator, document: { referrer: 'https://external.invalid/private?email=user@example.test' }, URL, URLSearchParams, analyticsId: 'G-TEST123', canonicalOrigin: 'https://www.watermarkgemini.com', context: { surface: 'app', page_type: 'workspace' }, campaignKeys: ['utm_source'] });
    const commands = target.dataLayer.map(command => Array.from(command));
    expect(commands[0]).toEqual(['set', expect.objectContaining({ page_location: 'https://www.watermarkgemini.com/app/image', page_referrer: 'https://external.invalid/' })]);
    expect(commands.map(command => command[0])).toEqual(['set', 'js', 'config']);
    // Target-scoped defaults must accompany the SDK's automatic page_view.
    // https://developers.google.com/tag-platform/gtagjs/reference#config
    expect(commands[2]).toEqual(['config', 'G-TEST123', { surface: 'app', page_type: 'workspace' }]);
    expect(JSON.stringify(commands)).not.toMatch(/secret|user@example/);
  });
  it('includes one shared initializer in every supported page boundary', () => {
    for (const path of ['../layouts/SiteLayout.astro', '../layouts/AppWorkspaceLayout.astro', '../pages/app/free/gemini.astro', '../pages/app/free/tiktok.astro', '../pages/pricing.astro', '../pages/app/credits.astro']) {
      const page = readFileSync(new URL(path, import.meta.url), 'utf8');
      expect(page, path).toContain('<Analytics');
      expect(page, path).not.toContain('googletagmanager.com/gtag/js');
    }
  });
});
