import type { MiddlewareHandler } from 'astro';
import { applyExternalLinkPolicy } from './external-links';

// Astro runs middleware during prerender as well as on-demand rendering:
// https://docs.astro.build/en/guides/middleware/
export const onRequest: MiddlewareHandler = async (context, next) => {
  const response = await next();
  if (/^\/api(?:\/|$)/.test(context.url.pathname) || context.request.method === 'HEAD'
    || !response.body || response.status >= 300 && response.status < 400
    || !/^text\/html(?:\s*;|$)/i.test(response.headers.get('Content-Type') ?? '')) return response;
  const html = await response.text();
  const updated = applyExternalLinkPolicy(html, context.site ?? context.url, context.url);
  const headers = new Headers(response.headers);
  if (updated !== html) {
    headers.delete('Content-Length');
    headers.delete('ETag');
  }
  return new Response(updated, { status: response.status, statusText: response.statusText, headers });
};
