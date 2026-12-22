/**
 * Draft preview (CMS issue #9; CMS docs/PUBLIC_API.md "Preview API").
 *
 *   /preview?token=…        from the CMS editor: keep the token in an HttpOnly cookie for that one
 *                           row, 303 to a token-free URL (the token never stays in the address bar,
 *                           history, analytics, the sign-in `return`, or a Referer)
 *   /preview/{kind}/{id}    render the row with the cookie's token (CMS checks it on every render);
 *                           a curated page comes with its list, drafts included
 *   /preview/home/{locale}  the home page with its timeline, drafts included, the same way
 *   /preview/invalid|expired  friendly pages for a broken or old link
 *
 * www never trusts the token: it only reads `k`, `id` and `exp` to name the cookie and set its
 * lifetime. Preview responses are `private, no-store, no-transform`, noindex, no Referer, and the
 * edge HTML cache never sees them (src/lib/edge.ts).
 */
import type { Page, Post } from './cms-types';
import { validate } from './cms-types';
import type { Config, WwwEnv } from './env';
import { validItem, type FeedItem } from './feed';
import type { ListView } from './list-page';
import { isLocale, type Locale } from './locale';
import { safeHttpUrl } from '../../../../packages/render/src/urls';

export type PreviewKind = 'pages' | 'posts';
/** What one link opens: a row, or the home page in one language. */
export type PreviewTarget = { k: PreviewKind; id: number } | { k: 'home'; id: Locale };
export type PreviewClaims = PreviewTarget & { exp: number };

export const PREVIEW_PREFIX = '/preview';
export const PREVIEW_TIMEOUT_MS = 5_000;
/** How long the CMS keeps a preview link working (the expired page quotes it). */
export const PREVIEW_LINK_MINUTES = 30;
const MAX_TOKEN = 512;

export const isPreviewPath = (pathname: string) => pathname === PREVIEW_PREFIX || pathname.startsWith(`${PREVIEW_PREFIX}/`);
export const isPreviewKind = (k: unknown): k is PreviewKind => k === 'pages' || k === 'posts';

/** The token's claims if it is well formed (signature NOT checked: that is the CMS's job). */
export function readClaims(token: string | null | undefined): PreviewClaims | null {
  if (!token || token.length > MAX_TOKEN) return null;
  const m = /^v1\.([A-Za-z0-9_-]+)\.[A-Za-z0-9_-]+$/.exec(token);
  if (!m) return null;
  try {
    const part = m[1] ?? '';
    const json = atob(part.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (part.length % 4)) % 4));
    const c = JSON.parse(json) as { k?: unknown; id?: unknown; exp?: unknown };
    if (typeof c.exp !== 'number') return null;
    if (c.k === 'home') return typeof c.id === 'string' && isLocale(c.id) ? { k: 'home', id: c.id, exp: c.exp } : null;
    if (!isPreviewKind(c.k) || !Number.isSafeInteger(c.id) || (c.id as number) <= 0) return null;
    return { k: c.k, id: c.id as number, exp: c.exp };
  } catch {
    return null;
  }
}

/** One cookie per target, so two previews in two tabs never collide. */
export const previewCookieName = (kind: PreviewTarget['k'], id: PreviewTarget['id']) => `__Host-aun_preview_${kind}_${id}`;

const NO_STORE = {
  'Cache-Control': 'private, no-store, no-transform',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow',
};

const see = (location: string, cookie?: string) => {
  const h = new Headers({ Location: location, ...NO_STORE });
  if (cookie) h.append('Set-Cookie', cookie);
  return new Response(null, { status: 303, headers: h });
};

/** GET /preview?token=… → cookie + 303 /preview/{kind}/{id}; a broken or old link → its friendly page. */
export function enterPreview(url: URL, nowSec = Math.floor(Date.now() / 1000)): Response {
  const token = url.searchParams.get('token');
  const claims = readClaims(token);
  if (!claims) return see(`${PREVIEW_PREFIX}/invalid`);
  const left = Math.min(claims.exp - nowSec, 60 * 60);
  if (left <= 0) return see(`${PREVIEW_PREFIX}/expired`);
  const cookie = `${previewCookieName(claims.k, claims.id)}=${token}; Path=/; Max-Age=${left}; HttpOnly; Secure; SameSite=Lax`;
  return see(`${PREVIEW_PREFIX}/${claims.k}/${claims.id}`, cookie);
}

/** A curated page's list with its drafts in place (FeedItem `draft`). */
export type PreviewList = Pick<ListView, 'pinned' | 'items' | 'page' | 'pages' | 'total'>;

export type PreviewData =
  /** `list`: only a curated page, and only from a CMS that sends it (an older one: the page alone) */
  | { kind: 'page'; status: PreviewStatus; expiresAt: string; editUrl: string; content: Page; list?: PreviewList }
  | { kind: 'post'; status: PreviewStatus; expiresAt: string; editUrl: string; content: Post };

/** `scheduled`: published in the CMS with a go-live time still ahead, so not on the site yet. */
export type PreviewStatus = 'draft' | 'scheduled' | 'published';
const STATUSES: readonly unknown[] = ['draft', 'scheduled', 'published'];

export interface HomePreview {
  expiresAt: string;
  editUrl: string;
  timeline: { pinned: FeedItem[]; items: FeedItem[]; nextHref: string | null };
}

export type PreviewResult<T = PreviewData> =
  | { state: 'ok'; data: T }
  /** no cookie (the link ran out, or was opened in another browser) or the CMS says expired */
  | { state: 'expired' }
  | { state: 'invalid' }
  /** the row was deleted */
  | { state: 'gone' }
  | { state: 'unavailable' };

export function parsePreview(kind: PreviewKind, body: unknown): PreviewData | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as Record<string, unknown>;
  const want = kind === 'pages' ? 'page' : 'post';
  const editUrl = typeof b.edit_url === 'string' ? safeHttpUrl(b.edit_url) : null;
  if (b.kind !== want || !STATUSES.includes(b.status) || typeof b.expires_at !== 'string' || !editUrl) return null;
  const ok = kind === 'pages' ? validate.page(b.content) : validate.post(b.content);
  if (!ok) return null;
  const list = kind === 'pages' ? parseList(b.list) : undefined;
  if (list === null) return null;
  return { kind: want, status: b.status, expiresAt: b.expires_at, editUrl, content: b.content, ...(list ? { list } : {}) } as PreviewData;
}

const isItems = (v: unknown): v is FeedItem[] => Array.isArray(v) && v.every(validItem);
const isCount = (v: unknown, min: number): v is number => Number.isSafeInteger(v) && (v as number) >= min;

/** `undefined`: no list was sent; `null`: one was, and it is malformed. */
function parseList(v: unknown): PreviewList | null | undefined {
  if (v === undefined || v === null) return undefined;
  const l = v as Record<string, unknown>;
  if (!isItems(l.pinned) || !isItems(l.items) || !isCount(l.page_number, 1) || !isCount(l.pages, 1) || !isCount(l.total, 0)) return null;
  return { pinned: l.pinned, items: l.items, page: l.page_number, pages: l.pages, total: l.total };
}

/** The home preview's path; `before` is a "Load more" cursor. */
export const homePreviewPath = (locale: Locale, before?: string | null) => `${PREVIEW_PREFIX}/home/${locale}${before ? `?before=${encodeURIComponent(before)}` : ''}`;

export function parseHomePreview(locale: Locale, body: unknown): HomePreview | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as Record<string, unknown>;
  const editUrl = typeof b.edit_url === 'string' ? safeHttpUrl(b.edit_url) : null;
  const tl = b.timeline as Record<string, unknown> | null | undefined;
  if (b.kind !== 'home' || b.locale !== locale || typeof b.expires_at !== 'string' || !editUrl || !tl || !isItems(tl.pinned) || !isItems(tl.items)) return null;
  return {
    expiresAt: b.expires_at,
    editUrl,
    timeline: { pinned: tl.pinned, items: tl.items, nextHref: typeof tl.next === 'string' ? homePreviewPath(locale, tl.next) : null },
  };
}

export type FetchPreview = (path: string, token: string, signal: AbortSignal) => Promise<Response>;

/** The CMS preview API through the service binding (local dev: CMS_PUBLIC_URL). Never cached: subrequests
 * with an Authorization header bypass Cloudflare's cache, and the API answers private, no-store. */
export function previewFetcher(env: WwwEnv, cfg: Config): FetchPreview {
  const binding = cfg.appEnv === 'local' ? undefined : env.CMS;
  return (path, token, signal) => {
    const init = { signal, headers: { Accept: 'application/json', Authorization: `Bearer ${token}` } };
    return binding
      ? binding.fetch(new Request(`https://cms.internal/api/preview/v1${path}`, init))
      : fetch(`${cfg.cmsPublicUrl}/api/preview/v1${path}`, init);
  };
}

/** `page`: a curated page's list page (?page=N). */
export function loadPreview(fetchPreview: FetchPreview, kind: PreviewKind, id: number, token: string | null, opts: { page?: number; timeoutMs?: number } = {}): Promise<PreviewResult> {
  const query = opts.page && opts.page > 1 ? `?page=${opts.page}` : '';
  return load(fetchPreview, `/${kind}/${id}${query}`, token, (body) => parsePreview(kind, body), opts.timeoutMs);
}

/** `before`: a "Load more" cursor from the page before. */
export function loadHomePreview(fetchPreview: FetchPreview, locale: Locale, token: string | null, before: string | null = null): Promise<PreviewResult<HomePreview>> {
  return load(fetchPreview, `/home/${locale}${before ? `?before=${encodeURIComponent(before)}` : ''}`, token, (body) => parseHomePreview(locale, body));
}

async function load<T>(fetchPreview: FetchPreview, path: string, token: string | null, parse: (body: unknown) => T | null, timeoutMs = PREVIEW_TIMEOUT_MS): Promise<PreviewResult<T>> {
  if (!token) return { state: 'expired' };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchPreview(path, token, controller.signal);
    if (res.status === 401) {
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      return { state: body?.error === 'expired_token' ? 'expired' : 'invalid' };
    }
    if (res.status === 404) return { state: 'gone' };
    if (!res.ok) return { state: 'unavailable' };
    const data = parse(await res.json().catch(() => null));
    return data ? { state: 'ok', data } : { state: 'unavailable' };
  } catch {
    return { state: 'unavailable' };
  } finally {
    clearTimeout(timer);
  }
}

/** Whole minutes left (at least 1 while the link still works). */
export function minutesLeft(expiresAt: string, nowMs = Date.now()): number {
  const ms = Date.parse(expiresAt) - nowMs;
  return Number.isFinite(ms) ? Math.max(1, Math.ceil(ms / 60_000)) : 1;
}
