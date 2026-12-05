import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { pageRecommendation } from '../client/media-recommendation';
import { contentImages } from '../../../scripts/lib/content-baseline.mjs';
import baseline from '../../../tests/fixtures/seo-content-baseline.json';

const directory = new URL('../../content/landing-pages/', import.meta.url);
// Preserve the operations labels except for the subsequently authorized Facebook update.
const operatorLabels: Record<string, string> = {
  'kling-watermark-remover.json': 'KLING WATERMARK REMOVER · Coming Soon',
  'remove-subtitle-from-video.json': 'REMOVE SUBTITLE FROM VIDEO · COMING SOON',
  'sora-watermark-remover.json': 'SORA WATERMARK REMOVER · Coming Soon',
  'tiktok-watermark-remover.json': 'TIKTOK WATERMARK REMOVER · Coming Soon',
  'veo-watermark-remover.json': 'VEO WATERMARK REMOVER · Coming Soon',
};

describe('tool status copy requested by the content owner', () => {
  it('makes Facebook available through the existing video operation without changing editorial media', () => {
    const file = 'src/content/landing-pages/facebook-watermark-remover.json';
    const page = JSON.parse(readFileSync(file, 'utf8'));
    expect(pageRecommendation(page)).toEqual({ operation: 'video-watermark' });
    const copy = [page.title, page.description, page.eyebrow, page.intro, ...page.benefits, page.toolNote,
      page.process.heading, page.process.intro, ...page.process.steps.flatMap((step: { title: string; description: string }) => [step.title, step.description]),
      ...page.faq.items.flatMap((item: { question: string; answer: string }) => [item.question, item.answer]),
      page.features.heading, page.features.intro, ...page.features.items.flatMap((item: { heading: string; description: string }) => [item.heading, item.description]),
      page.cta.heading, page.cta.description, page.cta.buttonLabel].join(' ');
    expect(copy).not.toMatch(/coming\s+soon|planned|not (?:available|live|launched)|future|upcoming|in development|under development|when .*launch/i);
    expect(page.faq.items[0].answer).toMatch(/^Yes\./);
    expect(page.cta.buttonLabel).toBe('Upload video');
    expect(contentImages(page)).toEqual(baseline.files.find(record => record.file === file)?.images);
  });
  it.each(readdirSync(directory).filter(file => file.endsWith('.json')))('preserves the content-owner availability wording in %s', file => {
    const page = JSON.parse(readFileSync(new URL(file, directory), 'utf8'));
    if (operatorLabels[file]) {
      expect(page.eyebrow).toBe(operatorLabels[file]);
      expect(page.statusLabel).toBeUndefined();
    } else expect(JSON.stringify(page)).not.toMatch(/coming\s+soon/i);
  });

  it('removes Coming Soon from every header navigation link', () => {
    const site = JSON.parse(readFileSync(new URL('../../content/settings/site.json', import.meta.url), 'utf8'));
    expect(JSON.stringify(site.header.navigation)).not.toMatch(/coming\s+soon/i);
  });
});
