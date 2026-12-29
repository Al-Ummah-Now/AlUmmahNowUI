/**
 * Helpers for scholar posts of community kinds (AlUmmahNowCMS docs/SCHOLARS.md §7): www renders their
 * text as text (never HTML) and opens outside links safely.
 */

/** Text that is plain already, as paragraphs: what looks like a tag or an entity is what the person typed. */
export function paragraphs(text: string): string[] {
  return text
    .split(/\n{2,}/)
    .map((p) => p.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean);
}

/** One line of a post as it is stored (a poll's question, an option), as plain text. */
export function plainText(stored: string): string {
  return stored
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

/** A post's content as it is stored (escaped, with a little sanitised HTML in older posts), as plain paragraphs. */
export function plainLines(content: string): string[] {
  let text = '';
  let inTag = false;
  for (const ch of content.replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n\n')) {
    if (ch === '<') inTag = true;
    else if (ch === '>' && inTag) inTag = false;
    else if (!inTag) text += ch;
  }
  return paragraphs(plainText(text));
}

/** An outside link's URL when it is http(s) without control chars, else null (javascript:, data: and the like are dropped). */
export function safeOutsideUrl(raw: string | null | undefined): string | null {
  // eslint-disable-next-line no-control-regex
  if (!raw || /[\u0000-\u001f\u007f]/.test(raw)) return null;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null;
  } catch {
    return null;
  }
}

export function linkHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

/** Kinds PostArticle renders (markdown body or cards); the rest render with PostKindBody. */
export const isArticleKind = (kind: string | undefined) => !kind || kind === 'article' || kind === 'cards';
