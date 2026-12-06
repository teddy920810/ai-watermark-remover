import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const outdated = /older accounts|old accounts|new or upgraded|free[- ]image[- ](?:uses?|allowances?)|free[- ]use (?:balance|eligibility)|purchased image[- ]credits?|(?:administrator[- ](?:allocated|assigned)|separately allocated) (?:video )?(?:processing )?credits|processing credits|com(?:e|ing)\s+soon|(?:all )?six (?:image and video |processing )?operations|show actual|after a recorded test|annotate example|do not invent feature|do not promise (?:frame-tracked removal|free Shutterstock downloads)/i;
const files = ['src/content/homepage/home.json', 'src/content/legal/terms.md', 'src/content/settings/site.json', ...['landing-pages', 'blog'].flatMap(directory => readdirSync(`src/content/${directory}`).map(file => `src/content/${directory}/${file}`))];

describe('site-wide Credits and launched-tool copy', () => {
  it.each(files)('uses the current public product wording in %s', file => {
    const text = readFileSync(file, 'utf8');
    if (file.endsWith('.json') && JSON.parse(text).draft || /(?:^|\n)draft:\s*true\s*(?:\n|$)/.test(text)) return;
    // The content owner explicitly retained these two existing homepage hero labels.
    const reviewedText = file === 'src/content/homepage/home.json'
      ? text.replace('Free image uses · Online · Private', '').replace('Free image uses available', '')
      : text;
    expect(reviewedText.match(outdated), file).toBeNull();
  });
});
