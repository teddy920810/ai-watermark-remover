import { parse, type DefaultTreeAdapterMap } from 'parse5';

type Node = DefaultTreeAdapterMap['node'];
type Edit = { start: number; end: number; value: string };
const hostname = (url: URL) => url.hostname.replace(/^www\./, '');
const escapeAttribute = (value: string) => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');

/** Patch only anchor attributes; never reserialize content, images or vendor scripts. */
export function applyExternalLinkPolicy(html: string, site: URL, pageUrl: URL = site): string {
  const document = parse(html, { sourceCodeLocationInfo: true });
  const edits: Edit[] = [];
  const visitedAnchors = new Set<number>();
  const internalHosts = new Set([hostname(site), hostname(pageUrl)]);
  function visit(node: Node): void {
    if ('tagName' in node && node.tagName === 'a' && node.sourceCodeLocation?.startTag) {
      const attrs = Object.fromEntries(node.attrs.map(attr => [attr.name, attr.value]));
      let url: URL | undefined;
      try { url = new URL(attrs.href, pageUrl); } catch { /* Invalid URLs are not navigable external links. */ }
      if (attrs.href && url && ['http:', 'https:'].includes(url.protocol) && !internalHosts.has(hostname(url))
        && !visitedAnchors.has(node.sourceCodeLocation.startTag.startOffset)) {
        const location = node.sourceCodeLocation;
        visitedAnchors.add(location.startOffset);
        const tokens = (attrs.rel ?? '').split(/\s+/).filter(Boolean);
        const rel = tokens.filter(token => token.toLowerCase() !== 'opener');
        for (const token of ['nofollow', 'noopener']) if (!rel.some(value => value.toLowerCase() === token)) rel.push(token);
        let additions = '';
        const desired = { target: '_blank', rel: rel.join(' ') };
        for (const name of ['target', 'rel'] as const) {
          // Keep an already compliant attribute's original casing, spacing and quotes.
          if (name === 'rel' ? rel.length === tokens.length && !tokens.some(token => token.toLowerCase() === 'opener') : attrs.target === '_blank') continue;
          const value = `${name}="${escapeAttribute(desired[name])}"`;
          const attribute = location.attrs?.[name];
          if (attribute) edits.push({ start: attribute.startOffset, end: attribute.endOffset, value });
          else additions += ` ${value}`;
        }
        if (additions) {
          let position = location.startTag!.endOffset - 1;
          const lastAttributeEnd = Math.max(0, ...Object.values(location.attrs ?? {}).map(attr => attr.endOffset));
          if (html[position - 1] === '/' && lastAttributeEnd <= position - 1) position--;
          edits.push({ start: position, end: position, value: additions });
        }
      }
    }
    if ('childNodes' in node) node.childNodes.forEach(visit);
    if ('content' in node) visit(node.content);
  }
  visit(document);
  for (const edit of edits.sort((a, b) => b.start - a.start)) html = html.slice(0, edit.start) + edit.value + html.slice(edit.end);
  return html;
}
