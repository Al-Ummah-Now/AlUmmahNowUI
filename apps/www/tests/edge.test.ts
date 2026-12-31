import { describe, expect, it } from 'vitest';
import { systemVariant, activateRedirect, apexRedirect, applySecurityHeaders, legacyArticlesRedirect, contentSecurityPolicy, formActionSources, HTML_FRESH_SEC, HTML_LEASE_SEC, HTML_SWR_SEC, htmlCacheKey, isCacheableRequest, withHtmlCache } from '../src/lib/edge';
import { config } from '../src/lib/env';
import { normalizeImageUrl } from '../src/lib/images';
import { robotsTxt } from '../src/lib/seo';
import { MemoryCache, waiter } from './helpers';

const prod = config({ APP_ENV: 'production', SITE_URL: 'https://www.alummahnow.net', AUTH_URL: 'https://auth.alummahnow.net', VIDEOS_WEB_URL: 'https://videos.alummahnow.net', VIDEOS_API_URL: 'https://videos.api.alummahnow.net', CMS_PUBLIC_URL: 'https://cms.alummahnow.net' });
const qa = config({ APP_ENV: 'qa', SITE_URL: 'https://www.qa.alummahnow.net' });

describe('News → Articles', () => {
  it('301s every old /{l}/news url to /{l}/articles, query kept', () => {
    const cases: [string, string][] = [
      ['https://w/en/news/', '/en/articles/'],
      ['https://w/en/news', '/en/articles/'],
      ['https://w/ar/news/?page=2', '/ar/articles/?page=2'],
      ['https://w/ar/news?page=2&x=%20y', '/ar/articles/?page=2&x=%20y'],
      ['https://w/en/news/a-post/', '/en/articles/a-post/'],
      ['https://w/en/news/a-post', '/en/articles/a-post'],
    ];
    for (const [from, to] of cases) {
      const res = legacyArticlesRedirect(from)!;
      expect(res.status, from).toBe(301);
      expect(res.headers.get('Location'), from).toBe(to);
    }
  });

  it('leaves everything else alone', () => {
    for (const url of ['https://w/en/articles/', 'https://w/en/newsletter/', 'https://w/en/a/news/', 'https://w/fr/news/', 'https://w/news/', 'https://w/en/']) {
      expect(legacyArticlesRedirect(url), url).toBeNull();
    }
  });
});

describe('apex → www', () => {
  it('301s the apex keeping path and query', () => {
    const res = apexRedirect('https://alummahnow.net/ar/articles/?page=2&x=%20y', prod.siteUrl)!;
    expect(res.status).toBe(301);
    expect(res.headers.get('Location')).toBe('https://www.alummahnow.net/ar/articles/?page=2&x=%20y');
  });
  it('301s the bare apex root', () => {
    expect(apexRedirect('https://alummahnow.net/', prod.siteUrl)!.headers.get('Location')).toBe('https://www.alummahnow.net/');
  });
  it('leaves www and other hosts alone', () => {
    expect(apexRedirect('https://www.alummahnow.net/en/', prod.siteUrl)).toBeNull();
    expect(apexRedirect('https://www.qa.alummahnow.net/en/', qa.siteUrl)).toBeNull();
  });
});

describe('/activate, the address a TV shows', () => {
  it('302s to the sign-in site on the apex and www, code kept', () => {
    for (const url of ['https://alummahnow.net/activate?user_code=BCDF-GHJK', 'https://www.alummahnow.net/activate/?user_code=BCDF-GHJK']) {
      const res = activateRedirect(url, prod.authUrl)!;
      expect(res.status, url).toBe(302);
      expect(res.headers.get('Location'), url).toBe('https://auth.alummahnow.net/activate?user_code=BCDF-GHJK');
      expect(res.headers.get('Cache-Control'), url).toBe('no-store');
    }
    expect(activateRedirect('https://alummahnow.net/activate', prod.authUrl)!.headers.get('Location')).toBe('https://auth.alummahnow.net/activate');
  });
  it('leaves other paths alone', () => {
    for (const url of ['https://alummahnow.net/', 'https://www.alummahnow.net/en/activate/', 'https://www.alummahnow.net/activated']) expect(activateRedirect(url, prod.authUrl), url).toBeNull();
  });
});

describe('security headers', () => {
  it('CSP: frames only from the videos site, images from self, CMS and video CDNs, no inline script', () => {
    const csp = contentSecurityPolicy(prod);
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toContain('unsafe-inline');
    expect(csp).toContain('frame-src https://videos.alummahnow.net https://challenges.cloudflare.com;');
    // Turnstile for the newsletter sign-up (loaded only when the admin API asks for a check)
    expect(csp).toContain('https://static.cloudflareinsights.com https://challenges.cloudflare.com;');
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("img-src 'self' data: https://cms.alummahnow.net https://videos.alummahnow.net https://images.alummahnow.net https://*.b-cdn.net https://media.alummahnow.net https://media.stage.alummahnow.net https://media.qa.alummahnow.net;");
    expect(csp).toContain("form-action 'self' https://auth.alummahnow.net https://*.alummahnow.net;");
    expect(csp).toContain("connect-src 'self' https://auth.alummahnow.net https://cms.alummahnow.net https://videos.api.alummahnow.net https://cloudflareinsights.com");
  });
  it('CSP: video files (timeline previews, Shorts viewer) only from the platform media hosts', () => {
    const csp = contentSecurityPolicy(prod);
    expect(csp).toContain('media-src https://media.alummahnow.net https://media.stage.alummahnow.net https://media.qa.alummahnow.net https://*.b-cdn.net;');
  });
  it("form-action covers auth's front-channel logout chain (every app's logout, then back to www)", () => {
    expect(formActionSources('https://auth.alummahnow.net')).toEqual(["'self'", 'https://auth.alummahnow.net', 'https://*.alummahnow.net']);
    expect(formActionSources('https://auth.qa.alummahnow.net')).toEqual(["'self'", 'https://auth.qa.alummahnow.net', 'https://*.qa.alummahnow.net']);
    // no wildcard for local dev hosts
    expect(formActionSources('http://localhost:8787')).toEqual(["'self'", 'http://localhost:8787']);
    expect(formActionSources('http://127.0.0.1:8787')).toEqual(["'self'", 'http://127.0.0.1:8787']);
  });
  it('adds HSTS and friends; noindex off production only', () => {
    const html = () => new Response('<p>', { headers: { 'Content-Type': 'text/html' } });
    const p = applySecurityHeaders(html(), prod).headers;
    expect(p.get('Strict-Transport-Security')).toContain('max-age=31536000');
    expect(p.get('X-Content-Type-Options')).toBe('nosniff');
    expect(p.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
    expect(p.get('Permissions-Policy')).toContain('camera=()');
    expect(p.get('X-Robots-Tag')).toBeNull();
    expect(applySecurityHeaders(html(), qa).headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
  });
  it('robots.txt disallows everything off production', () => {
    expect(robotsTxt(false, qa.siteUrl)).toBe('User-agent: *\nDisallow: /\n');
    expect(robotsTxt(true, prod.siteUrl)).toContain('Sitemap: https://www.alummahnow.net/sitemap.xml');
  });
});

describe('image URLs', () => {
  it('normalizes scheme-less CDN values and drops unknown hosts', () => {
    expect(normalizeImageUrl('images.alummahnow.net/a b.jpg')).toBe('https://images.alummahnow.net/a%20b.jpg');
    expect(normalizeImageUrl('https://vz-1.b-cdn.net/x/thumbnail.jpg?token=1')).toBe('https://vz-1.b-cdn.net/x/thumbnail.jpg?token=1');
    expect(normalizeImageUrl('https://evil.example/x.jpg')).toBeNull();
    expect(normalizeImageUrl('http://images.alummahnow.net/x.jpg')).toBeNull();
    expect(normalizeImageUrl('javascript:alert(1)')).toBeNull();
    expect(normalizeImageUrl('https://b-cdn.net.evil.example/x.jpg')).toBeNull();
    expect(normalizeImageUrl(null)).toBeNull();
  });
});

describe('HTML edge cache', () => {
  const html = (source = 'cms') => new Response('<h1>hi</h1>', { headers: { 'Content-Type': 'text/html', 'X-Content-Source': source } });

  it('only caches anonymous-identical locale pages', () => {
    expect(isCacheableRequest(new Request('https://w/en/articles/?page=2'))).toBe(true);
    expect(isCacheableRequest(new Request('https://w/en/?utm_source=x'))).toBe(false);
    // card posts and card grids: bounded ?slide= and ?tag=
    expect(isCacheableRequest(new Request('https://w/ar/news/x/?slide=3'))).toBe(true);
    expect(isCacheableRequest(new Request('https://w/en/stories/?tag=hajj&page=2'))).toBe(true);
    expect(isCacheableRequest(new Request('https://w/en/news/x/?slide=0'))).toBe(false);
    expect(isCacheableRequest(new Request('https://w/en/news/x/?slide=1234'))).toBe(false);
    expect(isCacheableRequest(new Request('https://w/en/news/x/?slide=abc'))).toBe(false);
    expect(isCacheableRequest(new Request(`https://w/en/stories/?tag=${'x'.repeat(61)}`))).toBe(false);
    expect(isCacheableRequest(new Request('https://w/auth/me'))).toBe(false);
    expect(isCacheableRequest(new Request('https://w/en/', { method: 'POST' }))).toBe(false);
  });

  it('a new deploy never serves pages cached by the previous one (their /_astro assets are gone)', async () => {
    const cache = new MemoryCache();
    const w = waiter();
    const page = (v: string) => async () =>
      new Response(`<link rel="stylesheet" href="/_astro/site.${v}.css">`, { headers: { 'Content-Type': 'text/html', 'X-Content-Source': 'cms' } });
    const go = (v: string) => withHtmlCache(new Request('https://w/en/'), cache as unknown as Cache, w.waitUntil, page(v), () => 1_000, new Map(), v);
    expect((await go('aaa')).headers.get('X-Edge-Cache')).toBe('MISS');
    await w.flush();
    const next = await go('bbb');
    expect(next.headers.get('X-Edge-Cache')).toBe('MISS');
    expect(await next.text()).toContain('site.bbb.css');
    await w.flush();
    // During a gradual rollout the old version still gets its own copy
    const old = await go('aaa');
    expect(old.headers.get('X-Edge-Cache')).toBe('HIT');
    expect(await old.text()).toContain('site.aaa.css');
  });

  it('the cache key is the URL plus the version (none in local dev)', () => {
    expect(htmlCacheKey('https://w/en/articles?page=2', 'v1')).toBe('https://w/en/articles?page=2&__v=v1');
    expect(htmlCacheKey('https://w/en/', '')).toBe('https://w/en/');
  });

  it('MISS → HIT → STALE (revalidates in the background) → MISS', async () => {
    const cache = new MemoryCache();
    const w = waiter();
    let now = 0;
    let renders = 0;
    const render = async () => (renders++, html());
    const go = () => withHtmlCache(new Request('https://w/en/'), cache as unknown as Cache, w.waitUntil, render, () => now);
    expect((await go()).headers.get('X-Edge-Cache')).toBe('MISS');
    await w.flush();
    now = 30_000;
    const hit = await go();
    expect(hit.headers.get('X-Edge-Cache')).toBe('HIT');
    expect(hit.headers.get('Cache-Control')).toBe('public, max-age=0, s-maxage=60, stale-while-revalidate=600');
    expect(await hit.text()).toBe('<h1>hi</h1>');
    now = 120_000;
    expect((await go()).headers.get('X-Edge-Cache')).toBe('STALE');
    await w.flush();
    expect(renders).toBe(2);
    now = 120_000 + 700_000;
    expect((await go()).headers.get('X-Edge-Cache')).toBe('MISS');
  });

  it('never stores built-in fallback pages or responses with cookies', async () => {
    const cache = new MemoryCache();
    const w = waiter();
    await withHtmlCache(new Request('https://w/en/'), cache as unknown as Cache, w.waitUntil, async () => html('builtin'));
    await withHtmlCache(new Request('https://w/ar/'), cache as unknown as Cache, w.waitUntil, async () => {
      const r = html();
      r.headers.set('Set-Cookie', 'x=1');
      return r;
    });
    await w.flush();
    expect(cache.store.size).toBe(0);
  });
});

describe('stale-while-revalidate single flight (audit UI-2)', () => {
  const html = (body: string) => new Response(body, { headers: { 'Content-Type': 'text/html', 'X-Content-Source': 'cms' } });
  const url = 'https://w/ar/';

  /** A render that stays in flight until released, so revalidations overlap. */
  function gate() {
    let renders = 0;
    const waiting: (() => void)[] = [];
    const render = () => {
      renders++;
      return new Promise<Response>((resolve) => waiting.push(() => resolve(html(`v${renders}`))));
    };
    return { render, count: () => renders, release: () => waiting.splice(0).forEach((f) => f()) };
  }

  async function seeded(cache: MemoryCache, at: number) {
    const w = waiter();
    await withHtmlCache(new Request(url), cache as unknown as Cache, w.waitUntil, async () => html('v0'), () => at, new Map());
    await w.flush();
  }

  it('500 concurrent stale hits in one isolate start one render', async () => {
    const cache = new MemoryCache();
    await seeded(cache, 0);
    const g = gate();
    const w = waiter();
    const inflight = new Map<string, Promise<unknown>>();
    const out = await Promise.all(Array.from({ length: 500 }, () => withHtmlCache(new Request(url), cache as unknown as Cache, w.waitUntil, g.render, () => 120_000, inflight)));
    expect(out.every((r) => r.headers.get('X-Edge-Cache') === 'STALE')).toBe(true);
    await new Promise((r) => setTimeout(r, 0));
    expect(g.count()).toBe(1);
    g.release();
    await w.flush();
    expect(inflight.size).toBe(0);
    expect(await (await cache.match(url))!.text()).toBe('v1');
  });

  it('stale hits across 200 isolates after the first one: one render, the rest see the lease as a HIT', async () => {
    const cache = new MemoryCache();
    await seeded(cache, 0);
    const g = gate();
    const w = waiter();
    const isolates = Array.from({ length: 200 }, () => new Map<string, Promise<unknown>>());
    const first = await withHtmlCache(new Request(url), cache as unknown as Cache, w.waitUntil, g.render, () => 120_000, isolates[0]);
    expect(first.headers.get('X-Edge-Cache')).toBe('STALE');
    await new Promise((r) => setTimeout(r, 0)); // the lease put lands
    const rest = await Promise.all(isolates.slice(1).map((m, i) => withHtmlCache(new Request(url), cache as unknown as Cache, w.waitUntil, g.render, () => 120_000 + i * 50, m)));
    expect(rest.every((r) => r.headers.get('X-Edge-Cache') === 'HIT')).toBe(true);
    expect(await rest[0]!.text()).toBe('v0');
    expect(g.count()).toBe(1);
    g.release();
    await w.flush();
    expect(await (await cache.match(url))!.text()).toBe('v1');
  });

  it('a failed revalidation lets the lease lapse, then the next stale hit retries', async () => {
    const cache = new MemoryCache();
    await seeded(cache, 0);
    const w = waiter();
    let renders = 0;
    const failing = async () => (renders++, new Response('down', { status: 503 }));
    const at = (t: number) => withHtmlCache(new Request(url), cache as unknown as Cache, w.waitUntil, failing, () => t, new Map());
    expect((await at(120_000)).headers.get('X-Edge-Cache')).toBe('STALE');
    await w.flush();
    expect((await at(120_000 + 10_000)).headers.get('X-Edge-Cache')).toBe('HIT'); // inside the lease
    expect((await at(120_000 + (HTML_LEASE_SEC + 1) * 1000)).headers.get('X-Edge-Cache')).toBe('STALE');
    await w.flush();
    expect(renders).toBe(2);
  });

  it('leases never extend staleness past the SWR window: then it is a MISS with a blocking render', async () => {
    const cache = new MemoryCache();
    await seeded(cache, 0);
    const w = waiter();
    const failing = async () => new Response('down', { status: 503 });
    for (let t = 61_000; t < (HTML_FRESH_SEC + HTML_SWR_SEC) * 1000; t += (HTML_LEASE_SEC + 1) * 1000) {
      await withHtmlCache(new Request(url), cache as unknown as Cache, w.waitUntil, failing, () => t, new Map());
      await w.flush();
    }
    const late = await withHtmlCache(new Request(url), cache as unknown as Cache, w.waitUntil, async () => html('v9'), () => (HTML_FRESH_SEC + HTML_SWR_SEC) * 1000 + 1, new Map());
    expect(late.headers.get('X-Edge-Cache')).toBe('MISS');
    expect(await late.text()).toBe('v9');
  });
});

describe('systemVariant', () => {
  const variant = (path: string, userAgent = '') => systemVariant(new Request(`https://www.alummahnow.net${path}`, { headers: { 'user-agent': userAgent } }));
  it('keeps the Apps page of each system apart in the cache, and no other page', () => {
    const systems = ['Mozilla/5.0 (Linux; Android 15; Pixel 9)', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', ''];
    for (const path of ['/en/apps/', '/ar/apps/', '/ar/apps']) expect(systems.map((ua) => variant(path, ua))).toEqual(['-android', '-ios', '-windows', '-other']);
    for (const path of ['/en/', '/en/apps/x', '/en/articles/apps/']) expect(systems.map((ua) => variant(path, ua))).toEqual(['', '', '', '']);
  });
});
