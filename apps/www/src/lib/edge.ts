/**
 * Edge behaviour around Astro (src/worker.ts): apex → www, `/` → locale, security
 * headers, HTML edge cache. Pure functions where possible (tests/edge.test.ts).
 */
import { embedOrigin } from './embeds';
import type { Config } from './env';
import { detectDownloadOs } from './downloads';
import { imgSrcSources, VIDEO_MEDIA_HOSTS } from './images';
import { articlesPath, isLocale, negotiateLocale } from './locale';
import { isPreviewPath } from './preview';
import { THEME_SOURCE_HEADER } from './site-theme';
import { MODE_SCRIPT_HASH } from './theme-mode';
import { cacheKeyUrl, cachedHtml } from '../../../../packages/render/src/html-cache';

/**
 * /activate → the sign-in site's page where a person types the code their TV shows, on the apex and www:
 * a short address to type on a phone. 302, so a browser never keeps it if that page moves.
 */
export function activateRedirect(requestUrl: string, authUrl: string): Response | null {
  const url = new URL(requestUrl);
  if (url.pathname !== '/activate' && url.pathname !== '/activate/') return null;
  return new Response(null, { status: 302, headers: { Location: `${authUrl}/activate${url.search}`, 'Cache-Control': 'no-store' } });
}

/** alummahnow.net/x?y → 301 https://www.alummahnow.net/x?y (only when SITE_URL is a www host). */
export function apexRedirect(requestUrl: string, siteUrl: string): Response | null {
  const site = new URL(siteUrl);
  if (!site.hostname.startsWith('www.')) return null;
  const url = new URL(requestUrl);
  if (url.hostname !== site.hostname.slice(4)) return null;
  const target = `${site.origin}${url.pathname}${url.search}`;
  return new Response(null, {
    status: 301,
    headers: { Location: target, 'Cache-Control': 'public, max-age=3600' },
  });
}

/**
 * Tiny edge-cached version response for the "New version" reload bar (AUN-RELEASE-NOTES §5).
 * Served directly by the edge worker with zero KV/CMS I/O, cached 60 s at Cloudflare CDN so
 * periodic client polls stay virtually free while deployments propagate within a minute.
 */
export function versionResponse(request: Request, appVersion: string): Response | null {
  const url = new URL(request.url);
  if (url.pathname !== '/version.json' || (request.method !== 'GET' && request.method !== 'HEAD')) return null;
  const etag = `"${appVersion.replace(/"/g, '')}"`;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-cache',
    'Cloudflare-CDN-Cache-Control': 'public, max-age=60',
    ETag: etag,
    'X-Content-Type-Options': 'nosniff',
  };
  if (request.headers.get('If-None-Match') === etag) {
    return new Response(null, { status: 304, headers });
  }
  const body = request.method === 'HEAD' ? null : JSON.stringify({ version: appVersion, app: 'www' });
  return new Response(body, { status: 200, headers });
}

/**
 * The News section is now Articles: `/{l}/news/…` → 301 `/{l}/articles/…`, query kept. Runs
 * before Astro and the HTML cache, so old links, bookmarks and search results keep working.
 */
export function legacyArticlesRedirect(requestUrl: string): Response | null {
  const url = new URL(requestUrl);
  if (!isLocale(url.pathname.split('/')[1])) return null;
  const path = articlesPath(url.pathname);
  if (!path) return null;
  return new Response(null, {
    status: 301,
    headers: { Location: `${path}${url.search}`, 'Cache-Control': 'public, max-age=86400' },
  });
}

/**
 * `/` is served in the visitor's language (cookie, then Accept-Language, default en) without a
 * redirect: the request is rewritten to `/en/` or `/ar/` and goes through the same theme, HTML cache
 * and render as that page, so a cached home page answers `/` straight from the edge. The page keeps
 * its own canonical and hreflang (`/en/`, `/ar/`, x-default `/en/`), so search engines index the
 * language URLs, never `/`. Field RUM: the 302 hop cost ~330 ms at p75.
 */
export function rootRewrite(request: Request): Request | null {
  const url = new URL(request.url);
  if (url.pathname !== '/' || (request.method !== 'GET' && request.method !== 'HEAD')) return null;
  const locale = negotiateLocale(request.headers.get('Cookie'), request.headers.get('Accept-Language'));
  return new Request(new URL(`/${locale}/${url.search}`, url), request);
}

/**
 * The response for `/`: it depends on the cookie and Accept-Language, so no shared cache may keep it
 * (the edge copy is the `/en/` or `/ar/` entry it came from). Content-Language names what was served.
 */
export function rootResponse(response: Response, locale: string): Response {
  const out = new Response(response.body, response);
  out.headers.set('Cache-Control', 'private, no-cache');
  out.headers.set('Vary', 'Cookie, Accept-Language');
  out.headers.set('Content-Language', locale);
  return out;
}

/**
 * form-action for the sign-out form. It posts to /auth/logout, which 303s to auth's
 * /logout, and auth then walks a front-channel redirect chain through every app's logout
 * (profile.auth, admin.auth, admin, cms, videos, back to www). Browsers apply form-action
 * to every redirect in that chain, so allow auth's origin and its parent site's
 * subdomains: https://auth.alummahnow.net → https://*.alummahnow.net;
 * https://auth.qa.alummahnow.net → https://*.qa.alummahnow.net. No wildcard for
 * single-label hosts (localhost) or IPs.
 */
export function formActionSources(authUrl: string): string[] {
  const auth = new URL(authUrl);
  const sources = ["'self'", auth.origin];
  const labels = auth.hostname.split('.');
  const isIp = /^[\d.]+$/.test(auth.hostname) || auth.hostname.includes(':');
  if (!isIp && labels.length >= 3) sources.push(`${auth.protocol}//*.${labels.slice(1).join('.')}`);
  return sources;
}

/** Cloudflare Turnstile: its script and widget frame (the newsletter form, src/scripts/newsletter-form.ts). */
export const TURNSTILE_ORIGIN = 'https://challenges.cloudflare.com';

export function contentSecurityPolicy(cfg: Config, opts: { analytics?: boolean } = {}): string {
  const https = cfg.siteUrl.startsWith('https://');
  const analytics = opts.analytics ?? true;
  const directives = [
    "default-src 'self'",
    // Cloudflare Web Analytics: the zone injects its beacon into HTML responses (not on previews).
    // The one inline script is the light/dark head script, allowed by its hash (theme-mode.ts).
    // Turnstile (challenges.cloudflare.com) loads only when the newsletter sign-up is asked for a check
    analytics
      ? `script-src 'self' ${MODE_SCRIPT_HASH} https://static.cloudflareinsights.com ${TURNSTILE_ORIGIN}`
      : `script-src 'self' ${MODE_SCRIPT_HASH} ${TURNSTILE_ORIGIN}`,
    "style-src 'self'",
    `img-src ${imgSrcSources(cfg.cmsPublicUrl, cfg.videosWebUrl).join(' ')}`,
    "font-src 'self'",
    // the header asks auth which accounts this browser is signed in to (/session/accounts), and
    // search boxes ask the CMS for suggestions (/api/public/v1/search/suggest)
    // and the timeline asks the videos platform for a video's preview file and the next Shorts
    `connect-src 'self' ${new URL(cfg.authUrl).origin} ${new URL(cfg.cmsPublicUrl).origin} ${new URL(cfg.videosApiUrl).origin}${analytics ? ' https://cloudflareinsights.com' : ''}`,
    // the timeline's hover previews and the Shorts viewer play the platform's MP4s
    `media-src ${VIDEO_MEDIA_HOSTS.map((h) => `https://${h}`).join(' ')}`,
    `frame-src ${embedOrigin(cfg.videosWebUrl)} ${TURNSTILE_ORIGIN}`,
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    // the sign-out form posts here and is redirected through auth's logout chain
    `form-action ${formActionSources(cfg.authUrl).join(' ')}`,
    "manifest-src 'self'",
  ];
  if (https) directives.push('upgrade-insecure-requests');
  return directives.join('; ');
}

/**
 * Draft previews (src/lib/preview.ts): never stored by any cache (no-store), never rewritten by
 * the zone (no-transform: Cloudflare injects no analytics beacon), never indexed, no Referer, and
 * a CSP that would block the beacon anyway. Applied to every /preview response, errors included.
 */
export function applyPreviewHeaders(h: Headers): void {
  h.set('Cache-Control', 'private, no-store, no-transform');
  h.set('X-Robots-Tag', 'noindex, nofollow');
  h.delete('X-Edge-Cache');
}

export function applySecurityHeaders(response: Response, cfg: Config, pathname = ''): Response {
  const res = new Response(response.body, response);
  const h = res.headers;
  const type = h.get('Content-Type') ?? '';
  const preview = isPreviewPath(pathname);
  if (type.includes('text/html')) h.set('Content-Security-Policy', contentSecurityPolicy(cfg, { analytics: !preview }));
  if (cfg.siteUrl.startsWith('https://')) h.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  h.set('X-Content-Type-Options', 'nosniff');
  h.set('Referrer-Policy', preview ? 'no-referrer' : 'strict-origin-when-cross-origin');
  h.set('X-Frame-Options', 'DENY');
  h.set('Cross-Origin-Opener-Policy', 'same-origin');
  h.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()');
  if (!cfg.isProduction) h.set('X-Robots-Tag', 'noindex, nofollow');
  if (preview) applyPreviewHeaders(h);
  return res;
}

/** A home timeline cursor (src/lib/feed.ts CURSOR: position, then the week version to read next). */
const FEED_CURSOR = /^\d{1,15}-[pv]\d{1,12}(?:\.\d{4}-W\d{2}\.[a-z0-9]{1,32})?$/;

// ---- HTML edge cache (SPEC §5): anonymous-identical HTML, keyed by URL --------------

// The cache itself is shared with the sites Worker (packages/render/src/html-cache.ts)
export { HTML_CACHE_CONTROL, HTML_FRESH_SEC, HTML_LEASE_SEC, HTML_SWR_SEC } from '../../../../packages/render/src/html-cache';

/** Locale pages only (not /auth, /healthz, feeds are fine to cache too). */
export function isCacheableRequest(request: Request): boolean {
  if (request.method !== 'GET') return false;
  const url = new URL(request.url);
  if (isPreviewPath(url.pathname) || !/^\/(en|ar)(\/|$)/.test(url.pathname)) return false;
  // Only ?page=, the home timeline's ?before=<cursor>, a card post's ?slide=N and a card grid's ?tag=
  // vary a page, each bounded so junk values can't fill the cache; other query strings bypass it.
  for (const [k, v] of url.searchParams) {
    if (k === 'page') continue;
    if (k === 'before' && FEED_CURSOR.test(v)) continue;
    if (k === 'slide' && /^[1-9]\d{0,2}$/.test(v)) continue;
    if (k === 'tag' && v.length > 0 && v.length <= 60) continue;
    return false;
  }
  return true;
}

/** Store only complete, CMS-backed (not built-in fallback) 200 HTML/XML. */
export function isCacheableResponse(response: Response): boolean {
  if (response.status !== 200) return false;
  if (response.headers.has('Set-Cookie')) return false;
  if (response.headers.get('X-Content-Source') === 'builtin') return false;
  // Rendered without the admin's theme (admin API down or slow): don't keep it for everyone
  const theme = response.headers.get(THEME_SOURCE_HEADER);
  if (theme && theme !== 'admin') return false;
  const type = response.headers.get('Content-Type') ?? '';
  return type.includes('text/html') || type.includes('xml');
}

/**
 * The edge-cache key for a page: its URL plus the Worker version that rendered it. Pages link
 * hashed assets (/_astro/*.css) that only exist in the version that built them, so a page cached
 * by the previous deploy would load without its stylesheet (404) for up to FRESH+SWR after every
 * deploy. Keying by version starts each deploy on its own cache; during a gradual rollout each
 * version serves only pages that match its own assets.
 *
 * The site theme is in the key too: the page's <html data-theme> is rendered by the server, so when
 * the admin switches the theme every page starts afresh (a MISS) instead of serving the old theme
 * until its entry expires. So are the optional features (src/lib/features.ts): a page rendered with
 * the newsletter footer and one without it are different entries.
 */
export function htmlCacheKey(url: string, version: string, theme = '', features = ''): string {
  if (!version && !theme && !features) return url;
  return cacheKeyUrl(url, features ? { __v: version, __t: theme, __f: features } : { __v: version, __t: theme });
}

/** The visitor's system on the page that is rendered for it (/{locale}/apps/): '' on every other page. */
export function systemVariant(request: Request): string {
  if (!/^\/[a-z]{2}\/apps\/?$/.test(new URL(request.url).pathname)) return '';
  return `-${detectDownloadOs(request.headers.get('user-agent') ?? '') ?? 'other'}`;
}

export async function withHtmlCache(
  request: Request,
  cache: Cache | null,
  waitUntil: (p: Promise<unknown>) => void,
  render: () => Promise<Response>,
  now: () => number = Date.now,
  inflight?: Map<string, Promise<unknown>>,
  version = '',
  theme = '',
  features = '',
): Promise<Response> {
  return cachedHtml(request, cache, waitUntil, render, {
    key: htmlCacheKey(request.url, version, theme, features),
    cacheableRequest: isCacheableRequest,
    cacheableResponse: isCacheableResponse,
    now,
    inflight,
  });
}
