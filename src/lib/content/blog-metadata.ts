interface BlogMetadataInput {
  title: string;
  seoTitle?: string;
  author?: string;
  category?: string;
}

interface BlogMetadataDefaults {
  author: string;
  category: string;
}

export function resolveBlogMetadata(
  post: BlogMetadataInput,
  defaults: BlogMetadataDefaults,
  siteName: string,
) {
  return {
    title: post.seoTitle ?? `${post.title} | ${siteName}`,
    author: post.author ?? defaults.author,
    category: post.category ?? defaults.category,
  };
}

/** Describe the actual current slice so new publications cannot leave stale topic summaries. */
export function resolveBlogArchiveMetadata(settings: { title: string; heading: string; description: string }, pageNumber: number, posts: readonly { title: string }[]) {
  const suffix = pageNumber === 1 ? '' : ` — Page ${pageNumber}`;
  const prefix = `Browse WatermarkGemini guides, page ${pageNumber}`;
  const topics = posts.slice(0, 2).map(post => post.title).join('; ');
  const description = pageNumber === 1 ? settings.description : `${prefix}${topics ? `: ${topics}` : '.'}`;
  return { title: settings.title + suffix, heading: settings.heading + suffix, description: description.length > 180 ? description.slice(0, 176).trimEnd() + '…' : description };
}
