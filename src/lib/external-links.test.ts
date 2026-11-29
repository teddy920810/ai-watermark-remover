import { parse, type DefaultTreeAdapterMap } from 'parse5';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyExternalLinkPolicy } from './external-links';
import { verifyExternalLinks } from '../../scripts/external-links.mjs';

const site = new URL('https://www.watermarkgemini.com');
function anchors(html: string) {
  const result: Record<string, string>[] = [];
  function visit(node: DefaultTreeAdapterMap['node']) {
    if ('tagName' in node && node.tagName === 'a') result.push(Object.fromEntries(node.attrs.map(attr => [attr.name, attr.value])));
    if ('childNodes' in node) node.childNodes.forEach(visit);
  }
  parse(html).childNodes.forEach(visit);
  return result;
}

describe('mandatory external link policy', () => {
  it.each(['https://example.com/article', 'http://example.com/article', '//example.com/article'])('opens %s in a new tab with nofollow and noopener', href => {
    const html = `<a href="${href}">Source</a>`;
    expect(anchors(applyExternalLinkPolicy(html, site))[0]).toEqual({ href, target: '_blank', rel: 'nofollow noopener' });
  });

  it('preserves existing relationship tokens and replaces an explicit same-tab target', () => {
    const html = '<a href="https://example.com" target="_self" rel="sponsored noreferrer opener">Source</a>';
    expect(anchors(applyExternalLinkPolicy(html, site))[0]).toEqual({ href: 'https://example.com', target: '_blank', rel: 'sponsored noreferrer nofollow noopener' });
  });

  it('does not alter internal links, email, fragments, local downloads or unsupported protocols', () => {
    const urls = ['/blog/source', '../source', '#sources', '?page=2', '', 'https://www.watermarkgemini.com/privacy', 'https://watermarkgemini.com/privacy', 'mailto:help@example.com', 'tel:123', 'blob:https://example.com/id', 'data:text/plain,source', 'javascript:void(0)', 'http://localhost:4321/blog'];
    const html = urls.map(href => `<a href="${href}" title="Original">Text</a>`).join('');
    expect(applyExternalLinkPolicy(html, site, new URL('http://localhost:4321/blog/current'))).toBe(html);
  });

  it('preserves every byte outside the changed link attributes, including scripts, images and escaped examples', () => {
    const before = '<!DOCTYPE html>\n<script>const sample = \'<a href="https://example.com">\';</script><!-- <a href="https://example.com"> -->\n<pre>&lt;a href="https://example.com"&gt;</pre><img src="/uploads/original.png" alt="Original &amp; unmodified">\n<A class=source HREF=\'https://example.com/?a=1&amp;b=2\' title="A > B">Original <em>citation</em></A>';
    const expected = before.replace('title="A > B">', 'title="A > B" target="_blank" rel="nofollow noopener">');
    expect(applyExternalLinkPolicy(before, site)).toBe(expected);
  });

  it('is idempotent and retains existing compliant markup verbatim', () => {
    const html = '<a href="https://example.com" REL="NOFOLLOW noopener sponsored" target=\'_blank\'>Source</a>';
    expect(applyExternalLinkPolicy(html, site)).toBe(html);
    const changed = applyExternalLinkPolicy('<a href="https://example.com">Source</a>', site);
    expect(applyExternalLinkPolicy(changed, site)).toBe(changed);
  });

  it('preserves unquoted URLs ending in a slash and handles quoted self-closing markup', () => {
    for (const html of ['<a href=https://example.com/>Source</a>', '<a href="https://example.com/"/>Source</a>']) {
      const updated = applyExternalLinkPolicy(html, site);
      expect(anchors(updated)[0]).toEqual({ href: 'https://example.com/', target: '_blank', rel: 'nofollow noopener' });
    }
  });

  it('handles incomplete markup without changing text or accumulating attributes', () => {
    const html = '<a href="https://example.com"><b>One<p>Two</b>Three</a><a href="http://[invalid">Invalid</a>';
    const updated = applyExternalLinkPolicy(html, site);
    expect(anchors(updated).filter(anchor => anchor.href === 'https://example.com').every(anchor => anchor.target === '_blank' && anchor.rel === 'nofollow noopener')).toBe(true);
    expect(applyExternalLinkPolicy(updated, site)).toBe(updated);
    expect(updated).toContain('<a href="http://[invalid">Invalid</a>');
  });
});

it('blocks a generated page with missing external attributes and accepts the normalized artifact', () => {
  const root = mkdtempSync(join(tmpdir(), 'watermark-link-artifact-'));
  try {
    mkdirSync(join(root, 'blog'));
    const path = join(root, 'blog', 'future-page.html');
    const html = '<a href="https://example.com/new-source">New citation</a><a href="/privacy">Privacy</a>';
    writeFileSync(path, html);
    expect(() => verifyExternalLinks(root, site)).toThrow(/future-page\.html/);
    writeFileSync(path, applyExternalLinkPolicy(html, site));
    expect(verifyExternalLinks(root, site)).toBe(1);
  } finally { rmSync(root, { recursive: true }); }
});
