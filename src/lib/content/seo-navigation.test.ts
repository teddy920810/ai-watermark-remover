import { describe, expect, it } from 'vitest';
import { buildBreadcrumbSchema, buildHomeSchemas, buildPricingSchema, buildToolPageSchema, representativeArticleImage } from './seo-schema';
import { resolveBlogArchiveMetadata } from './blog-metadata';
import site from '../../content/settings/site.json';

describe('page identity and visible navigation contracts', () => {
  it('defines one application and the website/publisher on the home page without inventing a free offer', () => {
    const schemas = buildHomeSchemas(site, { name: 'Home', description: 'Home page' });
    expect(schemas.map(item => item['@type'])).toEqual(['Organization', 'WebSite', 'WebApplication', 'WebPage']);
    expect(schemas.find(item => item['@type'] === 'WebApplication')).toMatchObject({ '@id': `${site.canonicalOrigin}/#application`, url: `${site.canonicalOrigin}/app` });
    expect(schemas.find(item => item['@type'] === 'WebApplication')).not.toHaveProperty('offers');
  });
  it('uses the same order, names and URLs supplied by the visible breadcrumbs', () => {
    expect(buildBreadcrumbSchema(site.canonicalOrigin, [{ name: 'Home', path: '/' }, { name: 'Guides', path: '/blog' }, { name: 'Guide', path: '/blog/guide' }]).itemListElement).toEqual([
      { '@type': 'ListItem', position: 1, name: 'Home', item: `${site.canonicalOrigin}/` },
      { '@type': 'ListItem', position: 2, name: 'Guides', item: `${site.canonicalOrigin}/blog` },
      { '@type': 'ListItem', position: 3, name: 'Guide', item: `${site.canonicalOrigin}/blog/guide` },
    ]);
  });
  it('does not describe guide-only or unavailable landings as available applications', () => {
    for (const slug of ['facebook-watermark-remover', 'sora-watermark-remover', 'veo-watermark-remover', 'remove-subtitle-from-video', 'pdf-watermark-remover', 'batch-watermark-remover']) {
      expect(buildToolPageSchema({ canonicalOrigin: site.canonicalOrigin, slug, heading: 'Guide', description: 'Description' })).not.toHaveProperty('about');
    }
    expect(buildToolPageSchema({ canonicalOrigin: site.canonicalOrigin, slug: 'future-tool', heading: 'Guide', description: 'Description', statusLabel: 'Unavailable' })).not.toHaveProperty('about');
    expect(buildToolPageSchema({ canonicalOrigin: site.canonicalOrigin, slug: 'gemini-watermark-remover', heading: 'Gemini', description: 'Description' })).toHaveProperty('about.@id', `${site.canonicalOrigin}/#application`);
    expect(buildToolPageSchema({ canonicalOrigin: site.canonicalOrigin, slug: 'tiktok-watermark-remover', heading: 'TikTok link tool', description: 'Download an eligible link' })).toHaveProperty('about.@id', `${site.canonicalOrigin}/#application`);
  });
  it('only exposes offers from the same live enabled catalog used on the pricing page', () => {
    const packages = [{ name: 'Reviewed package', amountCents: 1250, currency: 'USD' }];
    expect(buildPricingSchema(site.canonicalOrigin, { enabled: true, environment: 'live', packages }).offers).toMatchObject([{ name: 'Reviewed package', price: '12.50', priceCurrency: 'USD' }]);
    expect(buildPricingSchema(site.canonicalOrigin, { enabled: false, environment: 'live', packages })).not.toHaveProperty('offers');
    expect(buildPricingSchema(site.canonicalOrigin, { enabled: true, environment: 'sandbox', packages })).not.toHaveProperty('offers');
  });
  it('selects an existing editorial cover or first article image, never a synthetic representative', () => {
    expect(representativeArticleImage('/uploads/cover.png', '![a](/uploads/body.jpg)')).toBe('/uploads/cover.png');
    expect(representativeArticleImage(undefined, 'Text\n\n![a](/uploads/body.jpg)')).toBe('/uploads/body.jpg');
    expect(representativeArticleImage(undefined, 'Text only')).toBeUndefined();
  });
  it('keeps pagination headings and descriptions current as the displayed articles change', () => {
    const settings = { title: 'Guides', heading: 'Image Cleanup Guides', description: 'Browse guides.' };
    const second = resolveBlogArchiveMetadata(settings, 2, [{ title: 'First topic' }, { title: 'Second topic' }]);
    expect(second.heading).toBe('Image Cleanup Guides — Page 2');
    expect(second.description).toContain('First topic');
    expect(second.description).not.toBe(resolveBlogArchiveMetadata(settings, 3, [{ title: 'Other topic' }]).description);
    expect(second.description.length).toBeLessThanOrEqual(180);
  });
});
