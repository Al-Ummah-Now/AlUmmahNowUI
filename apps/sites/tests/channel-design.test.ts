/**
 * The channel's design on its scholar site (lib/channel-design.ts; wiki AUN-CHANNEL-DESIGN §10): it
 * prevails over the site's theme; one mode is locked (no toggle, the stored choice not applied); the
 * colours show only on the theme they were checked against, per mode, never under forced colours,
 * with the prefers-contrast: more set; they come from a same-origin stylesheet (no inline styles).
 */
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { beforeAll, describe, expect, it } from 'vitest';
import SiteHeader from '../src/components/SiteHeader.astro';
import SiteLayout from '../src/layouts/SiteLayout.astro';
import { accentCss, designStylesheet, DESIGN_CSS_PATH, siteDesign } from '../src/lib/channel-design';
import { siteCacheKey } from '../src/lib/edge';
import { config } from '../src/lib/env';
import { strings } from '../src/lib/i18n';
import type { SiteChannelDesign } from '../src/lib/site-types';
import { MODE_SCRIPT } from '../src/lib/theme-mode';
import { fixtureSite } from './fixtures';

const design = (over: Partial<SiteChannelDesign['design']> = {}): SiteChannelDesign => ({
  design: {
    version: 4,
    themeRef: 'fawanees@1.2.0',
    modes: 'both',
    accent: '#1d6b4f',
    font: 'kufi',
    derivedFor: 'fawanees@1.2.0',
    vars: { light: { '--fanous-color-primary': '#1d6b4f' }, dark: { '--fanous-color-primary': '#7fd1ae' } },
    varsMore: { light: { '--fanous-color-primary': '#0f4030' }, dark: { '--fanous-color-primary': '#b5ecd4' } },
    ...over,
  },
  themeCss: null,
});
const withDesign = (d: SiteChannelDesign | null) => ({ ...fixtureSite(), channelDesign: d });

describe('siteDesign', () => {
  it('without a design: the site’s own theme, the viewer’s mode, nothing else', () => {
    expect(siteDesign(fixtureSite())).toEqual({ themeId: 'nahas', exact: true, forcedMode: null, font: null, accentHref: null, cacheTag: '' });
    expect(siteDesign(withDesign(null)).cacheTag).toBe('');
  });

  it('the design’s theme prevails, with its colours and font', () => {
    const r = siteDesign(withDesign(design()));
    expect(r).toMatchObject({ themeId: 'fawanees', exact: true, forcedMode: null, font: 'kufi' });
    expect(r.accentHref).toBe(`${DESIGN_CSS_PATH}?v=${encodeURIComponent(r.cacheTag)}`);
  });

  it('one mode is forced', () => {
    expect(siteDesign(withDesign(design({ modes: 'dark' }))).forcedMode).toBe('dark');
    expect(siteDesign(withDesign(design({ modes: 'light' }))).forcedMode).toBe('light');
  });

  it('colours only on the theme they were checked against', () => {
    // No theme of its own: the site's theme shows, and the colours were derived against another
    expect(siteDesign(withDesign(design({ themeRef: null, derivedFor: 'fawanees@1.2.0' }))).accentHref).toBeNull();
    expect(siteDesign(withDesign(design({ themeRef: null, derivedFor: 'nahas@1.0.0' }))).accentHref).not.toBeNull();
    // An installed theme this build can't render: the site's own theme, no colours
    const installed = siteDesign(withDesign(design({ themeRef: 'mishkat@2.0.0', derivedFor: 'mishkat@2.0.0' })));
    expect(installed).toMatchObject({ themeId: 'nahas', accentHref: null });
    // No accent: the theme's own colours
    expect(siteDesign(withDesign(design({ accent: null }))).accentHref).toBeNull();
  });

  it('the HTML cache key changes with the design', () => {
    const url = 'https://mustafa-elbadry.alummahnow.org/en/';
    const none = siteCacheKey(url, 'b1', fixtureSite());
    expect(none).not.toContain('__d=');
    const v4 = siteCacheKey(url, 'b1', withDesign(design()));
    const v5 = siteCacheKey(url, 'b1', withDesign(design({ version: 5 })));
    expect(new Set([none, v4, v5]).size).toBe(3);
  });
});

describe('accentCss', () => {
  it('both modes: per data-mode and per device when the viewer chose none; contrast more; not forced colours', () => {
    const d = design().design;
    const css = accentCss(d.modes, d.vars, d.varsMore);
    expect(css.startsWith('@media not (forced-colors: active){')).toBe(true);
    expect(css).toContain("[data-mode='dark']{--fanous-color-primary:#7fd1ae}");
    expect(css).toContain("@media (prefers-color-scheme: dark){html[data-channel-accent][data-channel-accent][data-channel-accent]:not([data-mode='light']){--fanous-color-primary:#7fd1ae}}");
    expect(css).toContain("[data-mode='light']{--fanous-color-primary:#1d6b4f}");
    expect(css).toContain('@media (prefers-contrast: more){');
    expect(css).toContain('#b5ecd4');
  });

  it('one mode: that mode’s colours on the page, no other', () => {
    const d = design({ modes: 'dark', vars: { dark: { '--fanous-color-link': '#9fe' } }, varsMore: {} }).design;
    expect(accentCss(d.modes, d.vars, d.varsMore)).toBe('@media not (forced-colors: active){html[data-channel-accent][data-channel-accent][data-channel-accent]{--fanous-color-link:#9fe}}');
  });

  it('drops anything that could leave the declaration', () => {
    const css = accentCss('light', { light: { '--ok': 'red', '--bad': 'red}body{color:red', 'color': 'red', '--x': 'url(\\61)' } });
    expect(css).toContain('--ok:red');
    expect(css).not.toMatch(/body|color:red|\\61/);
  });
});

describe(`the Worker’s ${DESIGN_CSS_PATH}`, () => {
  it('answers the colours; the linked version is cached long, any other briefly', async () => {
    const site = withDesign(design());
    const tag = siteDesign(site).cacheTag;
    const res = designStylesheet(site, tag);
    expect(res.headers.get('content-type')).toBe('text/css; charset=utf-8');
    expect(res.headers.get('cache-control')).toContain('immutable');
    expect(await res.text()).toContain('--fanous-color-primary');
    expect(designStylesheet(site, '3.old').headers.get('cache-control')).toBe('public, max-age=60');
    const off = designStylesheet(fixtureSite(), tag);
    expect(await off.text()).toBe('');
    expect(off.headers.get('cache-control')).toBe('public, max-age=60');
  });
});

describe('MODE_SCRIPT', () => {
  const run = (attrs: Record<string, string>, stored: string | null) => {
    const set: Record<string, string> = { ...attrs };
    const document = {
      documentElement: { setAttribute: (k: string, v: string) => void (set[k] = v), hasAttribute: (k: string) => k in set },
      cookie: '',
    };
    const localStorage = { getItem: () => stored };
    new Function('document', 'localStorage', MODE_SCRIPT)(document, localStorage);
    return set['data-mode'];
  };
  it('applies the viewer’s stored mode, except when the channel locks one', () => {
    expect(run({}, 'dark')).toBe('dark');
    expect(run({ 'data-mode': 'light', 'data-mode-lock': '' }, 'dark')).toBe('light');
  });
});

let container: AstroContainer;
beforeAll(async () => {
  container = await AstroContainer.create();
});

const ctxFor = (site: ReturnType<typeof fixtureSite>, locale: 'en' | 'ar') => ({
  cfg: config({ APP_ENV: 'qa', SESSION_SECRET: 'a'.repeat(64) }), site, locale, t: strings(locale), data: {} as never, scheme: 'https', channelHref: 'https://videos',
});

describe('rendered', () => {
  for (const locale of ['en', 'ar'] as const) {
    const request = new Request(`https://mustafa-elbadry.qa.alummahnow.org/${locale}/`);
    it(`${locale}: one mode locks <html> and drops the toggle; the colours’ stylesheet is linked`, async () => {
      const site = withDesign(design({ modes: 'dark' }));
      const html = await container.renderToString(SiteLayout, { props: { ctx: ctxFor(site, locale), title: 'Home', alternates: { en: '/en/', ar: '/ar/' }, canonical: `https://x/${locale}/` }, request });
      expect(html).toMatch(/<html[^>]*data-theme="fawanees"/);
      expect(html).toMatch(/<html[^>]*data-mode="dark"/);
      expect(html).toMatch(/<html[^>]*data-mode-lock/);
      expect(html).toMatch(/<html[^>]*data-channel-accent/);
      expect(html).toMatch(/<html[^>]*data-channel-font="kufi"/);
      expect(html).toContain(`href="${DESIGN_CSS_PATH}?v=`);
      expect(html).toContain('<meta name="color-scheme" content="dark"');
      expect(html).not.toContain('id="mode-toggle"');
      expect(html).not.toMatch(/<style/);
    });
    it(`${locale}: both modes keep the toggle and the viewer’s choice`, async () => {
      const site = withDesign(design());
      const html = await container.renderToString(SiteHeader, { props: { ctx: ctxFor(site, locale), alternates: { en: '/en/', ar: '/ar/' } }, request });
      expect(html).toContain('id="mode-toggle"');
      const page = await container.renderToString(SiteLayout, { props: { ctx: ctxFor(site, locale), title: 'Home', alternates: { en: '/en/', ar: '/ar/' }, canonical: `https://x/${locale}/` }, request });
      expect(page).not.toMatch(/<html[^>]*data-mode=/);
    });
  }
});
