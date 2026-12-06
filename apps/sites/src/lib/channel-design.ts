/**
 * The channel's design on its scholar site (wiki AUN-CHANNEL-DESIGN §10; AlUmmahNow #2371). While the
 * owner's tier includes it, the channel's published design is the site's look:
 *
 * - Theme: the design's (a built-in this build renders), else the site's own.
 * - Mode: with Light only or Dark only, the page is that mode. data-mode is set on <html> and locked
 *   (MODE_SCRIPT leaves it alone, no mode toggle). With both modes, the viewer picks, as before.
 * - Colours: the design's tokens on <html>, per mode, normal and prefers-contrast: more. They show
 *   only on the theme they were checked against (derivedFor), and never under forced colours.
 *   The header's own colours (the theme's nav tokens) are never in the set: it stays platform-standard.
 * - Fonts: the design's family through --font and --font-ar (sites.css). The header has its own.
 *
 * The CSP allows no inline styles, so the colours come from a same-origin stylesheet the Worker
 * answers (DESIGN_CSS_PATH), linked in <head> before first paint.
 */
import { renderTheme, themeIdOf, type ThemeId } from './theme';
import type { PublicSite, SiteChannelDesign } from './site-types';

export const DESIGN_CSS_PATH = '/_aun/channel-design.css';
/** On <html> while the design's colours apply (the stylesheet's selectors need it) */
export const ACCENT_ATTR = 'data-channel-accent';
const ROOT = `html[${ACCENT_ATTR}][${ACCENT_ATTR}][${ACCENT_ATTR}]`;

type Mode = 'light' | 'dark';
type Vars = SiteChannelDesign['design']['vars'];

export interface SiteDesignRender {
  /** The theme the page shows (data-theme) */
  themeId: ThemeId;
  /** false: a theme this build can't render (the page renders the default and isn't cached) */
  exact: boolean;
  /** Light only / Dark only: the page's mode, locked; null = the viewer's choice */
  forcedMode: Mode | null;
  /** The design's font, or null for the theme's */
  font: 'kufi' | 'naskh' | null;
  /** The colours' stylesheet URL (versioned), or null when no colours apply */
  accentHref: string | null;
  /** Part of the HTML cache key: the design version and what applies */
  cacheTag: string;
}

/** The site's look without a design, and with one. */
export function siteDesign(site: PublicSite): SiteDesignRender {
  const own = renderTheme(site.site.themeRef);
  const design = site.channelDesign?.design;
  if (!design) return { themeId: own.id, exact: own.exact, forcedMode: null, font: null, accentHref: null, cacheTag: '' };
  // An installed theme (not in this build) leaves the site in its own theme
  const designTheme = themeIdOf(design.themeRef);
  const themeId = designTheme ?? own.id;
  const shownRef = designTheme ? design.themeRef : own.exact ? site.site.themeRef : null;
  const forcedMode = design.modes === 'both' ? null : design.modes;
  const colours = Boolean(design.accent) && shownRef !== null && design.derivedFor === shownRef && accentCss(design.modes, design.vars, design.varsMore) !== '';
  const font = design.font === 'kufi' || design.font === 'naskh' ? design.font : null;
  const cacheTag = `${design.version}.${themeId}.${forcedMode ?? 'both'}.${colours ? 1 : 0}`;
  return {
    themeId,
    exact: designTheme ? true : own.exact,
    forcedMode,
    font,
    accentHref: colours ? `${DESIGN_CSS_PATH}?v=${encodeURIComponent(cacheTag)}` : null,
    cacheTag,
  };
}

const decls = (vars: Record<string, string> | undefined) =>
  Object.entries(vars ?? {})
    .filter(([k, v]) => /^--[a-z0-9-]+$/.test(k) && typeof v === 'string' && !/[;{}<>\\]/.test(v))
    .map(([k, v]) => `${k}:${v}`)
    .join(';');

/**
 * One mode's block. With both modes the page is dark with data-mode="dark", or with no stored choice
 * on a dark device (sites.css); light likewise. With one mode, data-mode is locked to it.
 */
function modeBlocks(modes: SiteChannelDesign['design']['modes'], vars: Vars): string {
  if (modes !== 'both') {
    const body = decls(vars?.[modes]);
    return body ? `${ROOT}{${body}}` : '';
  }
  return (['light', 'dark'] as const)
    .map((mode) => {
      const body = decls(vars?.[mode]);
      if (!body) return '';
      const other = mode === 'dark' ? 'light' : 'dark';
      return `${ROOT}[data-mode='${mode}']{${body}}@media (prefers-color-scheme: ${mode}){${ROOT}:not([data-mode='${other}']){${body}}}`;
    })
    .join('');
}

/** The colours: normal and prefers-contrast: more; nothing under forced colours (the system's win). */
export function accentCss(modes: SiteChannelDesign['design']['modes'], vars: Vars, varsMore?: Vars): string {
  const main = modeBlocks(modes, vars);
  if (!main) return '';
  const more = varsMore ? modeBlocks(modes, varsMore) : '';
  const both = more ? `@media not (prefers-contrast: more){${main}}@media (prefers-contrast: more){${more}}` : main;
  return `@media not (forced-colors: active){${both}}`;
}

/** The Worker's answer at DESIGN_CSS_PATH: the site's colours now (the `v` in the link pins a long cache). */
export function designStylesheet(site: PublicSite, requested: string | null): Response {
  const render = siteDesign(site);
  const design = site.channelDesign?.design;
  const css = render.accentHref && design ? accentCss(design.modes, design.vars, design.varsMore) : '';
  const current = render.accentHref !== null && requested === render.cacheTag;
  return new Response(css, {
    headers: {
      'Content-Type': 'text/css; charset=utf-8',
      // The page links the version it was rendered with; an older or unknown one is short-lived
      'Cache-Control': current ? 'public, max-age=31536000, immutable' : 'public, max-age=60',
    },
  });
}
