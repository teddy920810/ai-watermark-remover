import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

const source = readFileSync(new URL('./Analytics.astro', import.meta.url), 'utf8');
describe('shared Google tag initialization', () => {
  it('preserves the vendor queue and initializes only after safe page context', () => {
    expect(source).toContain('function gtag(){dataLayer.push(arguments);}');
    expect(source).toContain("gtag('js', new Date());");
    expect(source).toContain("gtag('config', analyticsId);");
    const inline = source.match(/<script is:inline define:vars=\{\{ analyticsId, canonicalOrigin, context, campaignKeys \}\}>([\s\S]*?)<\/script>/)![1];
    const target = { location: { href: 'https://www.watermarkgemini.com/app/image?job=secret&handoff=secret#secret', origin: 'https://www.watermarkgemini.com' }, dataLayer: [] as IArguments[], navigator: {} };
    runInNewContext(inline, { window: target, dataLayer: target.dataLayer, navigator: target.navigator, document: { referrer: 'https://external.invalid/private?email=user@example.test' }, URL, URLSearchParams, analyticsId: 'G-TEST123', canonicalOrigin: 'https://www.watermarkgemini.com', context: { surface: 'app', page_type: 'workspace' }, campaignKeys: ['utm_source'] });
    const commands = target.dataLayer.map(command => Array.from(command));
    expect(commands[0]).toEqual(['set', expect.objectContaining({ page_location: 'https://www.watermarkgemini.com/app/image', page_referrer: 'https://external.invalid/' })]);
    expect(commands.map(command => command[0])).toEqual(['set', 'js', 'config']);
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
