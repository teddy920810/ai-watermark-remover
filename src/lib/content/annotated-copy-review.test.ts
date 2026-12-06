import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (file: string) => readFileSync(`src/content/${file}`, 'utf8');
const disclosure = 'Upload an eligible image, review the cost and inspect the processed result before downloading. Results vary by source.';

describe('user-approved page corrections', () => {
  it('keeps the existing homepage hero while correcting steps and FAQ', () => {
    const home = JSON.parse(read('homepage/home.json'));
    expect(home.hero.heading).toBe('Free Watermark Remover');
    expect(home.hero.highlightedHeading).toBe(' from Images');
    expect(home.hero.eyebrow).toBe('Free image uses · Online · Private');
    expect(home.hero.trustItems[0]).toBe('Free image uses available');
    expect(JSON.stringify(home.process) + JSON.stringify(home.faq)).not.toMatch(/administrator|older accounts|purchased image credits/i);
  });

  it.each(['how-to-remove-gamma-watermark', 'how-to-remove-samsung-watermark-from-photos', 'how-to-remove-gpt-image-2-5-grain-noise'])('uses the approved processing disclosure in %s', slug => {
    const text = read(`blog/${slug}.md`);
    expect(text).toContain(disclosure);
    expect(text).not.toMatch(/Mock Provider|demo processing|unchanged copy|unchanged image|does not currently remove watermarks|does not produce a cleaned image/i);
  });

  it('explains Gamma branding using the current workspace plan and fresh exports', () => {
    const text = read('blog/how-to-remove-gamma-watermark.md');
    expect(text).toContain('automatically');
    expect(text).toContain('current workspace plan');
    expect(text).toContain('Files exported before upgrading keep the badge');
    expect(text).not.toMatch(/Share > Advanced Settings|created under Free|remain tied to|Turn on the option that hides|hide-branding control is not part/i);
  });

  it('keeps a free Samsung trial while stating the shared Credits cost', () => {
    const text = read('blog/how-to-remove-samsung-watermark-from-photos.md');
    expect(text).toContain('100 Credits on first sign-in');
    expect(text).toContain('100 Credits per image');
    expect(text).toContain('Gifted and purchased Credits');
  });
});
