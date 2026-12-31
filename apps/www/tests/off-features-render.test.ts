/**
 * Owner rule: a feature that is off or unconfigured is invisible. Rendered through Astro's container:
 * the footer's newsletter section and the header's Sign in (with the account probe's #account box)
 * appear only when the feature works; the newsletter pages are 404 when it doesn't.
 */
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { Window } from 'happy-dom';
import { beforeAll, describe, expect, it } from 'vitest';
import Footer from '../src/components/Footer.astro';
import Header from '../src/components/Header.astro';
import NewsletterPage from '../src/pages/[locale]/newsletter/index.astro';
import ConfirmPage from '../src/pages/[locale]/newsletter/confirm.astro';
import UnsubscribePage from '../src/pages/[locale]/newsletter/unsubscribe.astro';
import AppsPage from '../src/pages/[locale]/apps/index.astro';
import { config, type WwwEnv } from '../src/lib/env';
import { FEATURES_HEADER, featuresToken } from '../src/lib/features';
import type { StoreListing } from '../src/lib/stores';
import { en } from '../src/i18n/en';
import { ar } from '../src/i18n/ar';

const SECRET = 'a'.repeat(64);
let container: AstroContainer;
beforeAll(async () => {
  container = await AstroContainer.create();
});

const req = (path: string, newsletter: boolean, init: RequestInit = {}) =>
  new Request(`https://www.qa.alummahnow.net${path}`, { ...init, headers: { ...(init.headers as Record<string, string>), [FEATURES_HEADER]: newsletter ? 'n1' : 'n0' } });

describe('footer newsletter section', () => {
  for (const locale of ['en', 'ar'] as const) {
    const props = { locale, nav: [], settings: null, videosWebUrl: 'https://videos.qa.alummahnow.net' };
    const t = locale === 'en' ? en : ar;
    it(`${locale}: shown with its form when the newsletter is on`, async () => {
      const html = await container.renderToString(Footer, { props, request: req(`/${locale}/`, true) });
      expect(html).toContain('data-testid="footer-newsletter"');
      expect(html).toContain(`action="/${locale}/newsletter/"`);
      expect(html).toContain(t.newsletter.title);
    });
    it(`${locale}: left out entirely when it is off (no section, no form, no "not working" text)`, async () => {
      const html = await container.renderToString(Footer, { props, request: req(`/${locale}/`, false) });
      expect(html).not.toContain('footer-newsletter');
      expect(html).not.toContain('/newsletter/');
      expect(html).not.toContain(t.newsletter.title);
      expect(html).not.toContain(t.newsletter.unavailable);
      // the rest of the footer is still there
      expect(html).toContain('data-testid="footer-help"');
    });
  }
  it('ar: the copyright year is in Eastern Arabic (Hindi) numerals ٠–٩', async () => {
    const props = { locale: 'ar' as const, nav: [], settings: null, videosWebUrl: 'https://videos.qa.alummahnow.net' };
    const html = await container.renderToString(Footer, { props, request: req('/ar/', true) });
    const rights = /<div class="footer-base"[^>]*>\s*<p[^>]*>([^<]*)<\/p>/.exec(html)?.[1] ?? '';
    expect(rights).toMatch(/^© [٠-٩]{4} الأمة الآن$/);
  });
  it('en: the copyright year is in 0–9', async () => {
    const props = { locale: 'en' as const, nav: [], settings: null, videosWebUrl: 'https://videos.qa.alummahnow.net' };
    const html = await container.renderToString(Footer, { props, request: req('/en/', true) });
    expect(html).toMatch(/© \d{4} Al Ummah Now/);
  });
});

describe('the off-state copy promises nothing a visitor cannot reach', () => {
  for (const t of [en, ar]) {
    it(`${t === en ? 'en' : 'ar'}: no uploading, going live on a channel or posting`, () => {
      for (const s of [t.home.heroBodyWatch, t.meta.watchDescription]) {
        expect(s).not.toMatch(/upload|go live|post to|ارفع|ابدأ البث|انشر/i);
      }
    });
  }
});

describe('header Sign in', () => {
  for (const locale of ['en', 'ar'] as const) {
    const render = (secret: string | undefined) =>
      container.renderToString(Header, { props: { cfg: config({ APP_ENV: 'qa', SESSION_SECRET: secret }), locale, nav: [], switchHref: '/' }, request: req(`/${locale}/`, true) });
    it(`${locale}: Sign in and the account box (the /auth/me probe) with a valid SESSION_SECRET`, async () => {
      const html = await render(SECRET);
      expect(html).toContain('/auth/login?return=');
      expect(html).toContain('id="account"');
      expect(html).toContain('data-me="/auth/me"');
    });
    for (const secret of [undefined, '', 'not-hex']) {
      it(`${locale}: neither when SESSION_SECRET is ${JSON.stringify(secret)}`, async () => {
        const html = await render(secret);
        expect(html).not.toContain('/auth/login');
        expect(html).not.toContain('id="account"');
        expect(html).not.toContain('data-me=');
        expect(html).not.toMatch(/not configured|SESSION_SECRET/i);
        // the rest of the header is still there
        expect(html).toContain('id="mode-toggle"');
      });
    }
  }
});

describe('newsletter pages when off', () => {
  const env: WwwEnv = { ADMIN_API_URL: 'http://127.0.0.1:9', SESSION_SECRET: SECRET };
  const locals = { runtime: { env, ctx: { waitUntil: () => undefined } } } as never;
  const render = (page: Parameters<AstroContainer['renderToResponse']>[0], path: string, init?: RequestInit) =>
    container.renderToResponse(page, { params: { locale: 'en' }, locals, request: req(path, false, init) });

  it('/newsletter/ GET and POST are 404', async () => {
    expect((await render(NewsletterPage, '/en/newsletter/')).status).toBe(404);
    const post = await render(NewsletterPage, '/en/newsletter/', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: '{"email":"a@b.org"}' });
    expect(post.status).toBe(404);
  });
  it('/newsletter/confirm is 404', async () => {
    expect((await render(ConfirmPage, '/en/newsletter/confirm?token=confirm-ok-aaaaaaaaaaaaaaaaaaaa')).status).toBe(404);
  });
  it('/newsletter/unsubscribe is 404 only when www cannot reach the admin API at all', async () => {
    const res = await container.renderToResponse(UnsubscribePage, {
      params: { locale: 'en' },
      locals: { runtime: { env: { APP_ENV: 'qa', ADMIN_API_URL: 'https://admin' } as WwwEnv, ctx: { waitUntil: () => undefined } } } as never,
      request: req('/en/newsletter/unsubscribe?token=unsub-ok-aaaaaaaaaaaaaaaaaaaaaa', false),
    });
    expect(res.status).toBe(404);
  });
});

describe('/apps/ page when off or empty', () => {
  const renderApps = (headerValue: string, fetchImpl?: typeof fetch) => {
    const env: WwwEnv = {
      APP_ENV: 'qa',
      ADMIN_API_URL: 'http://127.0.0.1:9',
      VIDEOS_API_URL: 'http://127.0.0.1:9',
      SESSION_SECRET: SECRET,
    };
    const origFetch = globalThis.fetch;
    if (fetchImpl) globalThis.fetch = fetchImpl;
    const run = container.renderToResponse(AppsPage, {
      params: { locale: 'en' },
      locals: { runtime: { env, ctx: { waitUntil: () => undefined } } } as never,
      request: new Request('https://www.qa.alummahnow.net/en/apps/', {
        headers: { [FEATURES_HEADER]: headerValue },
      }),
    });
    return run.finally(() => {
      if (fetchImpl) globalThis.fetch = origFetch;
    });
  };

  it('answers 404 when appDownloads flag is off', async () => {
    expect((await renderApps('n0d0')).status).toBe(404);
  });

  it('answers 404 when downloads API returns empty catalogue or 404 or error (never renders hollow page)', async () => {
    const emptyFetch = (async () =>
      new Response(JSON.stringify({ updatedAt: null, files: [] }), { status: 200 })) as typeof fetch;
    expect((await renderApps('n1d1', emptyFetch)).status).toBe(404);

    const offFetch = (async () =>
      new Response(JSON.stringify({ success: false, code: 'feature_off' }), { status: 404 })) as typeof fetch;
    expect((await renderApps('n1d1', offFetch)).status).toBe(404);

    const errFetch = (async () => new Response('down', { status: 503 })) as typeof fetch;
    expect((await renderApps('n1d1', errFetch)).status).toBe(404);
  });

  it('ar renders Arabic comma «،» outside <bdi> in meta line and detects macos/windows User-Agent', async () => {
    const env: WwwEnv = {
      APP_ENV: 'qa',
      ADMIN_API_URL: 'http://127.0.0.1:9',
      VIDEOS_API_URL: 'http://127.0.0.1:9',
      SESSION_SECRET: SECRET,
    };
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          updatedAt: '2026-12-01T10:00:00Z',
          files: [
            {
              app: 'viewer',
              platform: 'windows',
              arch: 'x64',
              version: '0.1.0-preview.1',
              date: '2026-12-01T10:00:00Z',
              size: 42_500_000,
              kind: 'msi',
              sha256: 'e'.repeat(64),
              url: 'https://github.com/Al-Ummah-Now/AlUmmahNowDesktop/releases/download/v0.1.0-preview.1/viewer.msi',
              channel: 'stable',
              prerelease: true,
              osSigned: false,
            },
            {
              app: 'viewer',
              platform: 'macos',
              arch: 'universal',
              version: '0.1.0-preview.1',
              date: '2026-12-01T10:00:00Z',
              size: 46_000_000,
              kind: 'dmg',
              sha256: 'f'.repeat(64),
              url: 'https://github.com/Al-Ummah-Now/AlUmmahNowDesktop/releases/download/v0.1.0-preview.1/viewer.dmg',
              channel: 'stable',
              prerelease: true,
              osSigned: false,
            },
          ],
        }),
        { status: 200 },
      )) as typeof fetch;
    try {
      const arRes = await container.renderToResponse(AppsPage, {
        params: { locale: 'ar' },
        locals: { runtime: { env, ctx: { waitUntil: () => undefined } } } as never,
        request: new Request('https://www.qa.alummahnow.net/ar/apps/', {
          headers: {
            [FEATURES_HEADER]: 'n1d1',
            'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
          },
        }),
      });
      expect(arRes.status).toBe(200);
      const html = await arRes.text();
      const doc = new new Window().DOMParser().parseFromString(html, 'text/html');
      const winSpotlight = doc.querySelector('[data-testid="desktop-spotlight-viewer-windows"]');
      expect(winSpotlight).not.toBeNull();
      expect(winSpotlight?.hasAttribute('hidden')).toBe(false);
      const macSpotlight = doc.querySelector('[data-testid="desktop-spotlight-viewer-macos"]');
      expect(macSpotlight?.hasAttribute('hidden')).toBe(true);
      const metaEl = doc.querySelector('[data-testid="desktop-meta-viewer-windows"]');
      expect(metaEl).not.toBeNull();
      expect((metaEl?.innerHTML ?? '').trim()).toContain('<bdi dir="ltr" class="apps-version">0.1.0-preview.1</bdi>، ');
      expect(metaEl?.textContent ?? '').not.toContain(', ');

      // macOS User-Agent should render Mac spotlight visible and Windows spotlight hidden
      const macRes = await container.renderToResponse(AppsPage, {
        params: { locale: 'en' },
        locals: { runtime: { env, ctx: { waitUntil: () => undefined } } } as never,
        request: new Request('https://www.qa.alummahnow.net/en/apps/', {
          headers: {
            [FEATURES_HEADER]: 'n1d1',
            'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
          },
        }),
      });
      const macDoc = new new Window().DOMParser().parseFromString(await macRes.text(), 'text/html');
      expect(
        macDoc.querySelector('[data-testid="desktop-spotlight-viewer-macos"]')?.hasAttribute('hidden'),
      ).toBe(false);
      expect(
        macDoc.querySelector('[data-testid="desktop-spotlight-viewer-windows"]')?.hasAttribute('hidden'),
      ).toBe(true);

      // iPhone UA with no iOS build: NO Android primary CTA; quiet unavailable line shown instead
      const iphoneEnRes = await container.renderToResponse(AppsPage, {
        params: { locale: 'en' },
        locals: { runtime: { env, ctx: { waitUntil: () => undefined } } } as never,
        request: new Request('https://www.qa.alummahnow.net/en/apps/', {
          headers: {
            [FEATURES_HEADER]: 'n1d1',
            'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)',
          },
        }),
      });
      const iphoneEnDoc = new new Window().DOMParser().parseFromString(await iphoneEnRes.text(), 'text/html');
      const mobileUnavailEn = iphoneEnDoc.querySelector('[data-testid="mobile-unavailable-viewer"]');
      expect(mobileUnavailEn?.hasAttribute('hidden')).toBe(false);
      expect(mobileUnavailEn?.textContent?.trim()).toBe('Not available for iPhone yet');
      expect(
        iphoneEnDoc.querySelector('[data-testid="apps-mobile-view-viewer"] [data-mobile-spotlight]:not([hidden])'),
      ).toBeNull();

      const iphoneArRes = await container.renderToResponse(AppsPage, {
        params: { locale: 'ar' },
        locals: { runtime: { env, ctx: { waitUntil: () => undefined } } } as never,
        request: new Request('https://www.qa.alummahnow.net/ar/apps/', {
          headers: {
            [FEATURES_HEADER]: 'n1d1',
            'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)',
          },
        }),
      });
      const iphoneArDoc = new new Window().DOMParser().parseFromString(await iphoneArRes.text(), 'text/html');
      expect(
        iphoneArDoc.querySelector('[data-testid="mobile-unavailable-viewer"]')?.textContent?.trim(),
      ).toBe('غير متاح لآيفون بعد');

      // ChromeOS UA: treated as unknown (fallback to Windows first build, never misidentified as Linux)
      const crosRes = await container.renderToResponse(AppsPage, {
        params: { locale: 'en' },
        locals: { runtime: { env, ctx: { waitUntil: () => undefined } } } as never,
        request: new Request('https://www.qa.alummahnow.net/en/apps/', {
          headers: {
            [FEATURES_HEADER]: 'n1d1',
            'user-agent': 'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36',
          },
        }),
      });
      const crosDoc = new new Window().DOMParser().parseFromString(await crosRes.text(), 'text/html');
      expect(
        crosDoc.querySelector('[data-testid="desktop-spotlight-viewer-windows"]')?.hasAttribute('hidden'),
      ).toBe(false);
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});

describe('/apps/ page of an app in a public store, with no files here', () => {
  const PLAY: StoreListing = { app: 'viewer', store: 'googlePlay', url: { en: 'https://play.google.com/store/apps/details?id=x&hl=en', ar: 'https://play.google.com/store/apps/details?id=x&hl=ar' } };
  const APPLE: StoreListing = { app: 'studio', store: 'appStore', url: { en: 'https://apps.apple.com/app/id1?l=en', ar: 'https://apps.apple.com/app/id1?l=ar' } };
  const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 9)';
  const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)';
  const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)';
  const env: WwwEnv = { APP_ENV: 'production', ADMIN_API_URL: 'http://127.0.0.1:9', VIDEOS_API_URL: 'http://127.0.0.1:9', SESSION_SECRET: SECRET };
  const flags = (stores: StoreListing[]) => featuresToken({ newsletter: false, appDownloads: false, stores });
  const open = async (locale: 'en' | 'ar', stores: StoreListing[], userAgent: string) => {
    const res = await container.renderToResponse(AppsPage, {
      params: { locale },
      locals: { runtime: { env, ctx: { waitUntil: () => undefined } } } as never,
      request: new Request(`https://www.alummahnow.net/${locale}/apps/`, { headers: { [FEATURES_HEADER]: flags(stores), 'user-agent': userAgent } }),
    });
    expect(res.status).toBe(200);
    return new new Window().DOMParser().parseFromString(await res.text(), 'text/html');
  };
  const shown = (doc: Awaited<ReturnType<typeof open>>, selector: string) => [...doc.querySelectorAll(selector)].filter((el) => !el.closest('[hidden]'));

  it('Android: the badge leads, once per view, to the page in the visitor’s language', async () => {
    for (const locale of ['en', 'ar'] as const) {
      const doc = await open(locale, [PLAY], ANDROID);
      expect(shown(doc, '.apps-store-badge').map((a) => a.getAttribute('href'))).toEqual([PLAY.url[locale], PLAY.url[locale]]);
      expect(doc.querySelector('[data-more-stores]')).toBeNull();
    }
  });
  it('others: the badge under "Mobile apps", and nothing is said to be missing or coming', async () => {
    for (const userAgent of [IPHONE, WINDOWS]) {
      const doc = await open('en', [PLAY], userAgent);
      expect(shown(doc, '[data-more-stores] .apps-store-badge')).toHaveLength(2);
      expect(shown(doc, '[data-more-stores] p')[0]?.textContent).toBe(en.appDownloads.mobileSection);
      const page = doc.querySelector('[data-testid="apps-download-page"]');
      expect(page?.textContent).not.toMatch(/\byet\b|soon|App Store/i);
      expect(page?.textContent).toContain(en.appDownloads.introMobile);
    }
  });
  it('another app in another store needs nothing but its listing', async () => {
    const doc = await open('en', [PLAY, APPLE], IPHONE);
    expect(shown(doc, '[data-app-section="studio"] .apps-store-badge').map((a) => a.getAttribute('aria-label'))).toEqual(Array(2).fill('Download on the App Store: Al Ummah Now Studio'));
    expect(shown(doc, '[data-app-section="studio"] [data-more-stores]')).toHaveLength(0);
  });
  it('the footer links to the page', async () => {
    const props = { locale: 'en' as const, nav: [], settings: null, videosWebUrl: 'https://videos.alummahnow.net' };
    const footer = (stores: StoreListing[]) => container.renderToString(Footer, { props, request: new Request('https://www.alummahnow.net/en/', { headers: { [FEATURES_HEADER]: flags(stores) } }) });
    expect(await footer([PLAY])).toContain('footer-apps');
    expect(await footer([])).not.toContain('footer-apps');
  });
});
