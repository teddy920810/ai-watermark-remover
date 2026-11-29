import { guideOnlyLandingSlugs } from '../contracts/route-policy.mjs';

interface PageSchemaInput {
  canonicalOrigin: string;
  path: string;
  name: string;
  description: string;
}

interface ArticleSchemaInput {
  canonicalOrigin: string;
  path: string;
  title: string;
  description: string;
  publishedAt: string;
  updatedAt?: string;
  author: string;
  publisherName: string;
  logo: string;
  image?: string;
}

export interface Breadcrumb { name: string; path: string }

function absoluteUrl(origin: string, path: string) {
  return new URL(path, origin).toString();
}

/** JSON is embedded in an HTML script raw-text context, even for application/ld+json.
 * https://html.spec.whatwg.org/multipage/scripting.html#restrictions-for-contents-of-script-elements
 */
export function serializeJsonLd(value: Record<string, unknown>): string {
  return JSON.stringify(value).replaceAll('<', '\\u003c');
}

export function buildCollectionPageSchema(input: PageSchemaInput) {
  return {
    ...buildWebPageSchema(input),
    '@type': 'CollectionPage',
  };
}

export function buildWebPageSchema(input: PageSchemaInput) {
  return {
    '@type': 'WebPage',
    '@id': absoluteUrl(input.canonicalOrigin, input.path) + '#webpage',
    name: input.name,
    description: input.description,
    url: absoluteUrl(input.canonicalOrigin, input.path),
    isPartOf: { '@id': absoluteUrl(input.canonicalOrigin, '/#website') },
  };
}

export function buildArticleSchema(input: ArticleSchemaInput) {
  const url = absoluteUrl(input.canonicalOrigin, input.path);
  return {
    '@type': 'Article',
    '@id': url + '#article',
    headline: input.title,
    description: input.description,
    url,
    mainEntityOfPage: { '@type': 'WebPage', '@id': url },
    isPartOf: { '@id': absoluteUrl(input.canonicalOrigin, '/#website') },
    datePublished: input.publishedAt,
    dateModified: input.updatedAt ?? input.publishedAt,
    ...(input.image ? { image: absoluteUrl(input.canonicalOrigin, input.image) } : {}),
    author: { '@type': 'Organization', name: input.author },
    publisher: {
      '@type': 'Organization',
      '@id': absoluteUrl(input.canonicalOrigin, '/#organization'),
      name: input.publisherName,
      url: input.canonicalOrigin,
      logo: { '@type': 'ImageObject', url: absoluteUrl(input.canonicalOrigin, input.logo) },
    },
  };
}

/** https://developers.google.com/search/docs/appearance/structured-data/breadcrumb */
export function buildBreadcrumbSchema(origin: string, items: readonly Breadcrumb[]) {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem', position: index + 1, name: item.name, item: absoluteUrl(origin, item.path),
    })),
  };
}

export function buildHomeSchemas(site: { name: string; canonicalOrigin: string; logo: string; structuredData: { applicationCategory: string; operatingSystem: string } }, page: { name: string; description: string }): Array<Record<string, unknown>> {
  const origin = site.canonicalOrigin;
  return [
    { '@type': 'Organization', '@id': absoluteUrl(origin, '/#organization'), name: site.name, url: absoluteUrl(origin, '/'), logo: absoluteUrl(origin, site.logo) },
    { '@type': 'WebSite', '@id': absoluteUrl(origin, '/#website'), name: site.name, url: absoluteUrl(origin, '/'), publisher: { '@id': absoluteUrl(origin, '/#organization') } },
    { '@type': 'WebApplication', '@id': absoluteUrl(origin, '/#application'), name: site.name, url: absoluteUrl(origin, '/app'), applicationCategory: site.structuredData.applicationCategory, operatingSystem: site.structuredData.operatingSystem, publisher: { '@id': absoluteUrl(origin, '/#organization') } },
    { ...buildWebPageSchema({ canonicalOrigin: origin, path: '/', ...page }), about: { '@id': absoluteUrl(origin, '/#application') } },
  ];
}

// These pages describe an unavailable dedicated processor or an alternative workflow.
// A generic upload button does not make the advertised PDF/batch/moving-mark operation available.
export function buildToolPageSchema(page: { canonicalOrigin: string; slug: string; heading: string; description: string; statusLabel?: string }) {
  return {
    ...buildWebPageSchema({ canonicalOrigin: page.canonicalOrigin, path: '/' + page.slug, name: page.heading, description: page.description }),
    ...(!page.statusLabel && !guideOnlyLandingSlugs.has(page.slug) ? { about: { '@id': absoluteUrl(page.canonicalOrigin, '/#application') } } : {}),
  };
}

/** Offer data comes only from the request's public payment catalog, never CMS prices. */
export function buildPricingSchema(origin: string, catalog: { enabled: boolean; environment: string; packages: readonly { name: string; amountCents: number; currency: string }[] }) {
  return {
    ...buildWebPageSchema({ canonicalOrigin: origin, path: '/pricing', name: 'Pricing', description: 'Compare image credit packages and operation costs. One-time purchases, no automatic renewal.' }),
    about: { '@id': absoluteUrl(origin, '/#application') },
    ...(catalog.enabled && catalog.environment === 'live' ? { offers: catalog.packages.map(item => ({ '@type': 'Offer', name: item.name, price: (item.amountCents / 100).toFixed(2), priceCurrency: item.currency, url: absoluteUrl(origin, '/pricing'), itemOffered: { '@id': absoluteUrl(origin, '/#application') } })) } : {}),
  };
}

export function representativeArticleImage(cover: string | undefined, body: string): string | undefined {
  return cover ?? body.match(/!\[[^\]]*\]\((\/uploads\/[^\s)]+)\)/)?.[1];
}
