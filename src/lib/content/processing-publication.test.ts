import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { creditPolicy } from '../credits/credit-policy';

const video = JSON.parse(readFileSync('src/content/landing-pages/video-watermark-remover.json', 'utf8'));
const home = JSON.parse(readFileSync('src/content/homepage/home.json', 'utf8'));
const settings = JSON.parse(readFileSync('src/content/settings/site.json', 'utf8'));

describe('published processing scope', () => {
  it('publishes video requirements and shared Credits without promising unlimited processing', () => {
    expect(video.statusLabel ?? '').not.toMatch(/coming soon/i);
    expect(video.title).not.toMatch(/free/i);
    const requirements = video.process.steps.map((step: { description: string }) => step.description).join(' ');
    expect(requirements).toMatch(/24\s?fps/i);
    expect(requirements).toMatch(/100\s?MB/i);
    expect(requirements).toMatch(/9\s?min/i);
    expect(JSON.stringify(video.faq)).not.toMatch(/administrator|free uses/i);
    expect(JSON.stringify(video.faq)).toContain(`${creditPolicy.videoBlockCredits} Credits per started ${creditPolicy.videoBlockSeconds} seconds`);
    expect(JSON.stringify(video.faq)).toMatch(/moving-watermark tracking is not supported/i);
    expect(video.uploader.dropzone.dropLabel).not.toMatch(/coming soon/i);
    expect(video.uploader.dropzone.fileInputLabel).toMatch(/MP4 video/i);
  });

  it('shows customer requirements and honest illustrative hero comparisons instead of editorial instructions', () => {
    expect(video.intro).toMatch(/MP4.*24 fps.*9 minutes.*100 MB/);
    expect(video.intro).toContain(`${creditPolicy.videoBlockCredits} Credits per started ${creditPolicy.videoBlockSeconds} seconds`);
    expect(video.intro).toMatch(/fixed area.*throughout the clip/i);
    expect(video.intro).toMatch(/moving marks.*artifacts/i);
    expect(video.intro).toContain('Comparisons are illustrative, not tested outputs.');
    for (const sample of video.heroSamples) {
      expect(sample.label).toMatch(/illustration/i);
      expect(sample.imageAlt).toMatch(/^Illustrative video frame/i);
      expect(sample.afterImageAlt).toMatch(/^Illustrative video frame/i);
    }
    expect(JSON.stringify([video.intro, video.heroSamples])).not.toMatch(/show actual|recorded test|actual verified output|planned\/illustrative|authorized source image before cleanup or/i);
  });

  it('links the launched video workspace from the homepage FAQ and removes its stale navigation badge', () => {
    const questions = JSON.stringify(home);
    expect(questions).toMatch(/dedicated video workspace/i);
    expect(questions).not.toMatch(/video watermark removal is planned/i);
    const items: Array<{ href?: string; badge?: string }> = [];
    function walk(value: unknown) {
      if (!value || typeof value !== 'object') return;
      if ('href' in value) items.push(value as { href?: string; badge?: string });
      for (const child of Object.values(value)) walk(child);
    }
    walk(settings);
    const links = items.filter(item => item.href === '/video-watermark-remover');
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) expect(link.badge ?? '').not.toMatch(/coming soon/i);
  });
});
