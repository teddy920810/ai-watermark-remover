import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { pageRecommendation } from '../client/media-recommendation';
import { contentImages } from '../../../scripts/lib/content-baseline.mjs';
import baseline from '../../../tests/fixtures/seo-content-baseline.json';

const directory = new URL('../../content/landing-pages/', import.meta.url);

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
  it.each(readdirSync(directory).filter(file => file.endsWith('.json')))('does not advertise an upcoming feature in %s', file => {
    const page = JSON.parse(readFileSync(new URL(file, directory), 'utf8'));
    expect(JSON.stringify(page)).not.toMatch(/com(?:e|ing)\s+soon/i);
  });

  it.each(['sora-watermark-remover', 'veo-watermark-remover', 'kling-watermark-remover', 'capcut-watermark-remover', 'instagram-watermark-remover', 'remove-subtitle-from-video'])('routes %s to the existing video operation', slug => {
    const page = JSON.parse(readFileSync(new URL(`${slug}.json`, directory), 'utf8'));
    expect(pageRecommendation(page)).toEqual({ operation: 'video-watermark' });
    const descriptions = [page.intro, page.features.intro, ...page.features.items.map((item: { description: string }) => item.description)];
    expect(descriptions.join('\n')).not.toMatch(/future[^\n]{0,50}workflow|will publish supported export|capabilities still need verification|upcoming/i);
  });

  it('removes Coming Soon from every header navigation link', () => {
    const site = JSON.parse(readFileSync(new URL('../../content/settings/site.json', import.meta.url), 'utf8'));
    expect(JSON.stringify(site.header.navigation)).not.toMatch(/coming\s+soon/i);
  });
});
