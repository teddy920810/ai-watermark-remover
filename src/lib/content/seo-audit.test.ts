import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import YAML from 'yaml';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import audit from '../../../tests/fixtures/seo-audit-20261129.json';

function blog(slug: string) {
  const source = readFileSync(`src/content/blog/${slug}.md`, 'utf8').replaceAll('\r\n', '\n');
  const [, frontmatter, body] = source.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/)!;
  return { data: YAML.parse(frontmatter), body };
}

describe('authorized November 29 SEO audit', () => {
  it('repairs the four reviewed external references without changing retained documentation', () => {
    const director = blog('how-to-remove-powerdirector-watermark').body;
    expect(director).toContain('https://learning.cyberlink.com/powerdirector/how-to-edit-title-text');
    expect(director).not.toContain('https://jp.cyberlink.com/blog/videoeditor/1296/best-video-software-to-add-title');
    expect(blog('remove-objects-from-photos-on-iphone').body).toContain('[Apple — Clean up, extend, and reframe photos on iPhone]');
    expect(blog('remove-objects-from-photos-on-iphone').body).not.toContain('https://support.apple.com/en-mide/guide/iphone/iphf7de217f0/ios');
    expect(blog('how-to-remove-timestamp-from-video').body).not.toContain('https://support.apple.com/en-us/guide/imovie/mova56757e7e/mac');
    expect(blog('how-to-remove-watermark-tiktok').body).toContain('[Apple’s guide to cropping videos on iPhone](https://support.apple.com/en-za/guide/iphone/iph0f3ebb1dd/ios)');
  });
  it('keeps the revised homepage on shared Credits and preserves other reviewed allowance copy', () => {
    for (const file of ['src/content/homepage/home.json', 'src/content/landing-pages/gemini-watermark-remover.json', 'src/content/landing-pages/chatgpt-watermark-remover.json']) {
      const faq = JSON.parse(readFileSync(file, 'utf8')).faq.items.map((item: { answer: string }) => item.answer).join(' ');
      expect(faq).toContain('100 Credits');
      expect(faq).not.toContain('Older accounts');
      expect(faq).not.toContain('new purchases are paused');
    }
    const gemini = JSON.parse(readFileSync('src/content/landing-pages/gemini-watermark-remover.json', 'utf8')).faq.items;
    expect(gemini[0].answer).toContain('without sign-in');
    expect(gemini[0].answer).toContain('PNG');
    expect(gemini[7].answer).toContain('as PNG');
  });
  it.each(audit.titles)('sets the reviewed SEO title for $slug', entry => {
    const data = entry.kind === 'blog' ? blog(entry.slug).data : JSON.parse(readFileSync(`src/content/landing-pages/${entry.slug}.json`, 'utf8'));
    expect(entry.kind === 'blog' ? data.seoTitle : data.title).toBe(entry.title);
  });

  it.each([...new Set(audit.links.map(link => link.slug))])('keeps the planned links inside the body of %s', slug => {
    const tree = unified().use(remarkParse).parse(blog(slug).body);
    const links: Array<{ url: string; text: string }> = [];
    const text = (node: { value?: string; children?: unknown[] }): string => node.value ?? (node.children ?? []).map(child => text(child as typeof node)).join('');
    const visit = (node: { type?: string; url?: string; children?: unknown[] }) => {
      if (node.type === 'link' && node.url) links.push({ url: new URL(node.url, 'https://www.watermarkgemini.com').pathname, text: text(node) });
      for (const child of node.children ?? []) visit(child as typeof node);
    };
    visit(tree);
    for (const link of audit.links.filter(link => link.slug === slug)) {
      expect(links.some(actual => actual.url === link.href && (link.retain || actual.text === link.anchor)), `${slug}: ${link.href}`).toBe(true);
    }
  });
});
