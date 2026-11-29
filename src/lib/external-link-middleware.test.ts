import type { APIContext } from 'astro';
import { describe, expect, it } from 'vitest';
import { onRequest } from './external-link-middleware';
import combinedConfig from '../../astro.config.mjs';
import appConfig from '../../apps/app/astro.config.mjs';

async function run(response: Response, path = '/privacy', method = 'GET') {
  const url = new URL(path, 'http://localhost:4321');
  const context = { site: new URL('https://www.watermarkgemini.com'), url, request: new Request(url, { method }) } as APIContext;
  const result = await onRequest(context, async () => response);
  if (!(result instanceof Response)) throw new Error('HTML middleware must return a Response.');
  return result;
}

describe('external link HTML response boundary', () => {
  it.each([['combined/Site', combinedConfig], ['independent App', appConfig]] as const)('%s keeps mandatory normalization and generated HTML verification registered', (_name, config) => {
    expect(config.integrations).toEqual(expect.arrayContaining([expect.objectContaining({
      name: 'watermark-external-links',
      hooks: expect.objectContaining({ 'astro:config:setup': expect.any(Function), 'astro:build:generated': expect.any(Function) }),
    })]));
  });

  it('normalizes HTML and preserves status, cookies, cache and security headers', async () => {
    const response = new Response('<a href="https://example.com">Source</a>', { status: 404, headers: {
      'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store',
      'Set-Cookie': 'first=1; HttpOnly', 'Content-Security-Policy': "default-src 'self'", 'Content-Length': '45', ETag: '"old"',
    } });
    response.headers.append('Set-Cookie', 'second=2; HttpOnly');
    const result = await run(response);
    expect(await result.text()).toContain('target="_blank" rel="nofollow noopener"');
    expect(result.status).toBe(404);
    expect(result.headers.getSetCookie()).toEqual(['first=1; HttpOnly', 'second=2; HttpOnly']);
    expect(result.headers.get('Cache-Control')).toBe('private, no-store');
    expect(result.headers.get('Content-Security-Policy')).toBe("default-src 'self'");
    expect(result.headers.has('Content-Length')).toBe(false);
    expect(result.headers.has('ETag')).toBe(false);
  });

  it('retains unmodified HTML and validators', async () => {
    const response = new Response('<a href="/privacy">Policy</a>', { headers: { 'Content-Type': 'text/html', ETag: '"retained"' } });
    const result = await run(response);
    expect(await result.text()).toBe('<a href="/privacy">Policy</a>');
    expect(result.headers.get('ETag')).toBe('"retained"');
  });

  it.each([
    ['application/json', '/api/example', 'GET'],
    ['text/html', '/api/auth/callback/google', 'GET'],
    ['application/xml', '/sitemap.xml', 'GET'],
    ['video/mp4', '/download', 'GET'],
    ['text/html', '/privacy', 'HEAD'],
  ])('does not consume or wrap %s at %s (%s)', async (type, path, method) => {
    const response = new Response('original bytes', { headers: { 'Content-Type': type } });
    expect(await run(response, path, method)).toBe(response);
    expect(response.bodyUsed).toBe(false);
  });

  it('preserves empty and redirect responses', async () => {
    const empty = new Response(null, { status: 204 });
    const redirect = new Response('<a href="https://example.com">Continue</a>', { status: 302, headers: { Location: '/app', 'Content-Type': 'text/html' } });
    expect(await run(empty)).toBe(empty);
    expect(await run(redirect)).toBe(redirect);
  });
});
