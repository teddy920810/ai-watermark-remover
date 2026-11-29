import { fileURLToPath, URL } from 'node:url';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { applyExternalLinkPolicy } from '../src/lib/external-links.ts';

/** Reject omissions in every generated HTML file, including future CMS pages. */
export function verifyExternalLinks(directory, site) {
  let count = 0;
  function walk(current) {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const filename = join(current, entry.name);
      if (entry.isDirectory()) walk(filename);
      else if (entry.isFile() && entry.name.endsWith('.html')) {
        const html = readFileSync(filename, 'utf8');
        if (applyExternalLinkPolicy(html, site) !== html) throw new Error(`External link attributes missing in ${relative(directory, filename)}`);
        count++;
      }
    }
  }
  walk(directory);
  if (!count) throw new Error('External link verification requires generated HTML pages.');
  return count;
}

/** One mandatory output policy for combined, Site and App builds, including dev. */
export function externalLinks() {
  let site;
  return {
    name: 'watermark-external-links',
    hooks: {
      'astro:config:setup': ({ addMiddleware }) => {
        addMiddleware({ entrypoint: fileURLToPath(new URL('../src/lib/external-link-middleware.ts', import.meta.url)), order: 'post' });
      },
      'astro:config:done': ({ config }) => { site = new URL(config.site); },
      'astro:build:generated': ({ dir, logger }) => {
        const count = verifyExternalLinks(fileURLToPath(dir), site);
        logger.info(`Verified external link attributes in ${count} HTML files.`);
      },
    },
  };
}
