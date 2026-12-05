import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildHomeSchemas } from '../lib/content/seo-schema';
import site from '../content/settings/site.json';

const analyticsSource = readFileSync(new URL('../components/Analytics.astro', import.meta.url), 'utf8');
const layoutSource = readFileSync(new URL('./SiteLayout.astro', import.meta.url), 'utf8');
const globalCss = readFileSync(new URL('../styles/design-system.css', import.meta.url), 'utf8') + readFileSync(new URL('../styles/global.css', import.meta.url), 'utf8');
const launcherSource = readFileSync(new URL('../components/launcher/MediaLauncher.tsx', import.meta.url), 'utf8');
const workspaceSource = readFileSync(new URL('../components/workspace/WatermarkWorkspace.tsx', import.meta.url), 'utf8');
const popupSource = readFileSync(new URL('../pages/auth/popup.astro', import.meta.url), 'utf8');
const authControlsSource = readFileSync(new URL('../components/auth/AuthControls.tsx', import.meta.url), 'utf8');
const notFoundSource = readFileSync(new URL('../pages/404.astro', import.meta.url), 'utf8');

describe('SiteLayout Google Analytics integration', () => {
  it('loads GA4 from site settings and supports disabling it', () => {
    expect(layoutSource).toContain('<Analytics />');
    expect(analyticsSource).toContain('site.analytics.googleMeasurementId');
    expect(analyticsSource).toContain('analyticsId &&');
    expect(analyticsSource).toContain('googletagmanager.com/gtag/js?id=${analyticsId}');
    expect(analyticsSource).toContain("gtag('config', analyticsId, context)");
    expect(layoutSource).not.toContain('G-52ZWCGEZ7R');
  });

  it('uses CMS-managed locale, theme color, and structured-data defaults', () => {
    expect(layoutSource).toContain('<html lang={site.locale}>');
    expect(layoutSource).toContain('<meta name="theme-color" content={site.themeColor} />');
    expect(layoutSource).toContain('--theme-color-fallback: ${site.themeColorFallback};');
    expect(globalCss).toContain('--green: color-mix(in srgb, var(--theme-color, var(--theme-color-fallback)) 68%, black);');
    expect(globalCss).not.toContain('--green: #1d6b56;');
    expect(globalCss).toContain('--font-body: "DM Sans", system-ui, sans-serif;');
    expect(globalCss).toContain('--font-display: "Plus Jakarta Sans"');
    expect(globalCss).toContain('font-size: clamp(3rem, 4.8vw, 4.35rem);');
    expect(globalCss).toContain('font-size: clamp(2.125rem, 3.2vw, 3rem);');
    const application = buildHomeSchemas(site, { name: site.name, description: site.defaultDescription }).find(schema => schema['@type'] === 'WebApplication');
    expect(application).toMatchObject({ applicationCategory: site.structuredData.applicationCategory, operatingSystem: site.structuredData.operatingSystem });
    expect(application).not.toHaveProperty('offers');
  });

  it('queues commands with the official Google tag arguments object', () => {
    expect(analyticsSource).toContain('function gtag(){dataLayer.push(arguments);}');
    expect(analyticsSource).not.toContain('function gtag(...args)');
  });

  it('renders CMS navigation children as a hover and keyboard dropdown', () => {
    expect(layoutSource).toContain('(item.children?.length ?? 0) > 0');
    expect(layoutSource).toContain('class="nav-dropdown"');
    expect(layoutSource).toContain('class="nav-dropdown-trigger"');
    expect(layoutSource).toContain('(item.children ?? []).map');
    expect(layoutSource).toContain('child.badge && <span class="nav-status-badge">');
    expect(globalCss).not.toContain('.nav-badge {');
    expect(globalCss).toContain('.nav-dropdown:hover .nav-dropdown-panel');
    expect(globalCss).toContain('.nav-dropdown:has(:where(.nav-dropdown-panel) :focus-visible) .nav-dropdown-panel');
    expect(globalCss).toContain('pointer-events: none');
    expect(globalCss).toContain('.site-header nav > a, .nav-dropdown-trigger { font-weight: 750; }');
    expect(globalCss).not.toMatch(/\.nav-dropdown-trigger\s*\{[^}]*font:\s*inherit/);
  });

  it('renders every brand mark as the CMS-managed logo image', () => {
    const brandSources = [layoutSource, workspaceSource, popupSource].join('\n');
    expect(brandSources).not.toContain('brand-mark');
    expect(layoutSource.match(/<img class="brand-logo"/g)).toHaveLength(2);
    expect(readFileSync(new URL('../components/workspace/WorkspaceShell.tsx', import.meta.url), 'utf8')).toContain('<img className="brand-logo" src={logo}');
    expect(popupSource).toContain('<img class="brand-logo"');
  });

  it('provides an accessible mobile navigation toggle and dropdown state', () => {
    expect(layoutSource).toContain('data-mobile-menu-toggle');
    expect(layoutSource).toContain('aria-controls="site-navigation"');
    expect(layoutSource).toContain('aria-expanded="false"');
    expect(layoutSource).toContain('data-nav-dropdown-trigger');
    expect(layoutSource).toContain("event.key === 'Escape'");
    expect(globalCss).toContain('.site-header:where(:not(.workspace-header)).is-menu-open nav');
    expect(globalCss).toContain('.nav-dropdown.is-open .nav-dropdown-panel');
  });

  it('lets the browser infer the CMS favicon media type', () => {
    expect(layoutSource).toContain('const favicon = resolvePublicImageSource(site.favicon)');
    expect(layoutSource).toContain('<link rel="icon" href={favicon} />');
    expect(layoutSource).not.toContain('type="image/svg+xml"');
  });

  it('keeps upload purpose and accepted media outside CMS copy overrides', () => {
    expect(launcherSource).toContain("'Upload file'");
    expect(launcherSource).toContain('aria-label="Choose an image or MP4 video"');
    expect(launcherSource).toContain('identifyLauncherMedia(file,');
    expect(launcherSource).not.toContain('copy?.dropzone');
  });

  it('keeps utility and error pages out of search results', () => {
    expect(layoutSource).toContain('<meta name="robots" content="noindex, follow" />');
    expect(notFoundSource).toContain('noindex={true}');
    expect(popupSource).toContain('<meta name="robots" content="noindex, nofollow" />');
  });

  it('completes Google sign-in when the OAuth provider severs window.opener', () => {
    expect(workspaceSource).toContain("new BroadcastChannel('clearmark-auth')");
    expect(workspaceSource).toContain('listenForAuthCompletion({');
    expect(workspaceSource).toContain('once: false');
    const authCompletion = readFileSync(new URL('../lib/client/auth-completion.ts', import.meta.url), 'utf8');
    expect(authCompletion).toContain("channel?.addEventListener('message', channelMessage)");
    expect(authCompletion).toContain('event.origin === target.location.origin');
    expect(workspaceSource).toContain('await authClient.getSession()');
    expect(popupSource).toContain("new BroadcastChannel('clearmark-auth')");
    expect(popupSource).toContain("channel.postMessage({ type: 'clearmark-auth-complete' })");
    expect(popupSource).toContain("window.location.replace('/#tool')");
  });

  it('renders the CMS-managed conversion banner and grouped footer', () => {
    expect(layoutSource).toContain('class="site-cta"');
    expect(layoutSource).toContain('cta = site.cta');
    expect(layoutSource).toContain('{cta.heading}');
    expect(layoutSource).toContain('site.footer.groups.map');
    expect(layoutSource).toContain('class="footer-group"');
  });

  it('shows signed-in users their free-use balance and daily check-in action', () => {
    expect(layoutSource).toContain('<AuthControls client:only="react" />');
    expect(authControlsSource).toContain("'/api/me/benefits'");
    expect(authControlsSource).toContain("'/api/me/check-in'");
    expect(authControlsSource).toContain('Free uses');
    expect(authControlsSource).toContain('Daily check-in +1');
    expect(globalCss).toContain('.header-benefits');
  });
});

