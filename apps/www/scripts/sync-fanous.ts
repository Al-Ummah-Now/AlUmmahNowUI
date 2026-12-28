/**
 * Vendors the site themes of the videos app (AlUmmahNow `apps/web/src/theme/site-themes.css`,
 * generated there from the built-in Fanous theme packages) into www at a pinned commit, so www
 * uses the same design tokens as the videos app and never hand-copies a colour.
 *
 *   node --experimental-strip-types scripts/sync-fanous.ts --ref <40-char sha>   (fetch, rewrite)
 *   node --experimental-strip-types scripts/sync-fanous.ts                       (re-fetch the locked ref)
 *   node --experimental-strip-types scripts/sync-fanous.ts --check               (offline: outputs == lock)
 *
 * The monorepo is public: files come from raw.githubusercontent.com with no token.
 *
 * The videos app marks dark with `html.dark`; www follows the system setting with no JS and
 * forces a choice with `html[data-mode]` (src/lib/theme-mode.ts). So for each theme:
 *   - the base and light blocks become `html[data-theme='<id>']`
 *   - the dark block becomes `html[data-theme='<id>'][data-mode='dark']` and, inside
 *     `@media (prefers-color-scheme: dark)`, `html[data-theme='<id>']:not([data-mode='light'])`
 * (both one attribute more specific than the light block, so order does not matter).
 * The lantern street's tokens (--fanous-street-*) are always kept, and the shared street module
 * (packages/fanous-tokens/street) can be pinned separately with --street-ref, and the header contract
 * (packages/fanous-tokens/nav) with --nav-ref: a header fix then brings no theme change with it.
 * Only the tokens www uses are kept: those named in USED_IN (src/styles/global.css) and in the shared
 * nav stylesheet, plus the header colour for meta theme-color. Colours and the per-theme scales
 * (radius, spacing, elevation, duration) are kept; type and brand scales are not.
 *
 * The shared nav contract (AlUmmahNow docs/design/NAV.md, `packages/fanous-tokens/nav/aun-nav.css`)
 * is vendored as is, at the same commit, into NAV_OUT: the header account button and menus look
 * the same in every Al Ummah Now app. tests/site-theme.test.ts fails when global.css uses a token
 * the generated file lacks (run the sync again).
 *
 * The header's markup builders (`nav/header.js`, which imports `nav/mode-toggle.js`, and their .d.ts)
 * are vendored byte for byte into NAV_JS_OUT (packages/render/src/nav), so www, the scholar sites and
 * the developer site render the exact markup of AlUmmahNow docs/design/NAV.md "Header". The scholar
 * sites also serve the app icons their account menu shows (SITES_ICON_OUT), and both serve the header
 * controls' fonts (NAV_FONTS_OUT, NAV_FONT_OUT, SITES_FONT_OUT). `--check` fails when any
 * vendored file differs from the lock, and when a byte-for-byte copy differs from its upstream hash.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const REPO = 'Al-Ummah-Now/AlUmmahNow';
const SOURCE = 'apps/web/src/theme/site-themes.css';
const LOCK = 'fanous.lock.json';
export const CSS_OUT = '../../packages/render/src/styles/fanous-themes.generated.css';
export const TS_OUT = '../../packages/render/src/themes/site-themes.generated.ts';
export const USED_IN = 'src/styles/global.css';
/** The header's www parts (shared with apps/dev): its tokens are kept too. */
export const HEADER_CSS = 'src/styles/header.css';
const NAV_SOURCE = 'packages/fanous-tokens/nav/aun-nav.css';
export const NAV_OUT = 'src/styles/aun-nav.generated.css';
/** The shared surfaces (frosted-glass cards and panels, flat Material buttons and menus; AlUmmahNow
 *  packages/fanous-tokens/surfaces), vendored as is like the nav stylesheet; www and the sites import it. */
const SURFACES_SOURCE = 'packages/fanous-tokens/surfaces/aun-surfaces.css';
export const SURFACES_OUT = '../../packages/render/src/styles/aun-surfaces.generated.css';
/** The account menu's app icons (each app's own favicon, 96 px lossless WebP): separate files, served as is. */
export const NAV_ICON_IDS = ['www', 'videos', 'profile', 'cms', 'admin', 'auth-admin'] as const;
const NAV_ICON_SOURCE = 'packages/fanous-tokens/nav/icons';
export const NAV_ICON_OUT = 'public/aun-nav/icons';
/** The header controls' fonts (the themes' body fonts, docs/design/NAV.md "Theme"): the face sheet and
 *  its woff2 files, served same-origin at /aun-nav/fonts/ by www and by the scholar sites. */
const NAV_FONTS_SOURCE = 'packages/fanous-tokens/nav/aun-nav-fonts.css';
export const NAV_FONTS_OUT = 'src/styles/aun-nav-fonts.generated.css';
const NAV_FONT_SOURCE = 'packages/fanous-tokens/nav/fonts';
export const NAV_FONT_OUT = 'public/aun-nav/fonts';
export const SITES_FONT_OUT = '../sites/public/aun-nav/fonts';
/** The scholar sites' account menu apps (Website, Videos, Your profile): their icons, same-origin. */
export const SITES_ICON_IDS = ['www', 'videos', 'profile'] as const;
export const SITES_ICON_OUT = '../sites/public/aun-nav/icons';
/** The header builders, vendored byte for byte (header.js imports ./mode-toggle.js, so they sit together). */
export const NAV_JS_SOURCES = ['header.js', 'header.d.ts', 'mode-toggle.js', 'mode-toggle.d.ts'].map((f) => `packages/fanous-tokens/nav/${f}`);
export const NAV_JS_OUT = '../../packages/render/src/nav';
export const navJsOut = (source: string) => `${NAV_JS_OUT}/${source.slice(source.lastIndexOf('/') + 1)}`;
/** The videos app's default (shared-types DEFAULT_SITE_THEME): rendered when the admin's answer cannot be used. */
const DEFAULT_THEME = 'fawanees';

interface Lock {
  repo: string;
  ref: string;
  /** Separate ref when the street module and the header contract land in different commits. */
  streetRef?: string;
  /** Separate ref when the header contract moves without the themes. */
  navRef?: string;
  source: string;
  sourceSha256: string;
  /** The street module's source files, by path. */
  street?: Record<string, string>;
  /** The header builders' source files at navRef (or ref), by path; each output (navJsOut) is byte-identical. */
  nav?: Record<string, string>;
  outputs: Record<string, string>;
}

/** A vendored street module file: the source as is, under a generated-file header. */
export function vendorStreetFile(source: string, path: string, ref: string, kind: 'js' | 'dts' | 'css'): string {
  const header = `Generated by scripts/sync-fanous.ts from ${REPO}@${ref}:${path}. Do not edit.`;
  return `${kind === 'css' ? `/* ${header} */` : `// ${header}`}\n${source}`;
}

const sha256 = (s: string | Uint8Array) => createHash('sha256').update(s).digest('hex');

type Part = 'base' | 'light' | 'dark';
export interface ThemeBlocks {
  base: string[];
  light: string[];
  dark: string[];
}

const KEEP = /^--fanous-(brand|color|c|radius|spacing|elevation|duration|street)-[a-z0-9-]+$/;
/** The lantern street's tokens: always kept (the vendored street module reads them, not global.css). */
const STREET = /^--fanous-street-[a-z0-9-]+$/;
/** The street's lights are the one value that may hold a URL: an inline SVG (data:), never a fetch. */
const LIGHTS = /^url\("data:image\/svg\+xml,[A-Za-z0-9%._~!*'()-]+"\)$/;
/** The shared street module, vendored at the same commit (packages/fanous-tokens/street). */
export const STREET_SOURCES = { js: 'packages/fanous-tokens/street/fanous-street.js', dts: 'packages/fanous-tokens/street/fanous-street.d.ts', css: 'packages/fanous-tokens/street/fanous-street.css' } as const;
export const STREET_JS_OUT = '../../packages/render/src/themes/fanous-street.generated.js';
export const STREET_CSS_OUT = '../../packages/render/src/styles/fanous-street.generated.css';
export const STREET_DTS_OUT = '../../packages/render/src/themes/fanous-street.generated.d.ts';
const THEMED = /^html\[data-theme='([a-z][a-z0-9-]*)'\](\.dark|:not\(\.dark\))?$/;
/** Selectors for an unthemed page (the videos app's fallback); www always sets data-theme. */
const UNTHEMED = new Set([':root', '.dark', 'html:not(.dark)']);

/** The --fanous-* tokens a stylesheet reads. */
export function usedTokens(css: string): Set<string> {
  return new Set([...css.matchAll(/var\((--fanous-[a-z0-9-]+)/g)].map((m) => m[1]!));
}

/** Top-level rules of a stylesheet, comments removed; at-rules (reduced motion) are skipped. */
function rules(css: string): { selector: string; body: string }[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const out: { selector: string; body: string }[] = [];
  let i = 0;
  while (i < text.length) {
    const open = text.indexOf('{', i);
    if (open < 0) break;
    const selector = text.slice(i, open).trim();
    let depth = 1;
    let j = open + 1;
    for (; j < text.length && depth > 0; j++) {
      if (text[j] === '{') depth++;
      else if (text[j] === '}') depth--;
    }
    if (depth !== 0) throw new Error(`unbalanced braces after "${selector}"`);
    if (!selector.startsWith('@')) out.push({ selector, body: text.slice(open + 1, j - 1) });
    i = j;
  }
  return out;
}

/** The colour declarations of each theme, by part. Throws on any selector it does not understand. */
export function parseThemes(css: string): Map<string, ThemeBlocks> {
  const themes = new Map<string, ThemeBlocks>();
  for (const { selector, body } of rules(css)) {
    const decls = body
      .split(';')
      .map((d) => d.trim())
      .filter(Boolean)
      .map((d) => {
        const colon = d.indexOf(':');
        if (colon < 0) throw new Error(`bad declaration in "${selector}": ${d}`);
        return [d.slice(0, colon).trim(), d.slice(colon + 1).trim()] as const;
      })
      .filter(([name]) => KEEP.test(name))
      .map(([name, value]) => {
        const lights = name === '--fanous-street-lights' && LIGHTS.test(value);
        // The street tile: only our own WebP files under /fanous/street/ (copied into public/)
        const band = /^--fanous-street-tile(-[1-4])?$/.test(name) && /^image-set\(url\("\/fanous\/street\/[a-z0-9-]+\.webp"\) 2x\)$/.test(value);
        if (!lights && !band && /[<>{}]|url\(|expression/i.test(value)) throw new Error(`unexpected value for ${name}: ${value}`);
        return `${name}:${value}`;
      });
    for (const sel of selector.split(',').map((s) => s.trim())) {
      if (UNTHEMED.has(sel)) continue;
      const m = THEMED.exec(sel);
      if (!m) throw new Error(`unexpected selector in ${SOURCE}: ${sel}`);
      const id = m[1]!;
      const part: Part = m[2] === '.dark' ? 'dark' : m[2] ? 'light' : 'base';
      const blocks = themes.get(id) ?? { base: [], light: [], dark: [] };
      blocks[part].push(...decls);
      themes.set(id, blocks);
    }
  }
  for (const [id, b] of themes) {
    for (const part of ['base', 'light', 'dark'] as const) {
      if (!b[part].length) throw new Error(`theme ${id} has no ${part} colours`);
    }
  }
  return themes;
}

/** The last value a block gives a token (blocks are emitted in order, so the last wins). */
function value(decls: string[], name: string): string {
  const hit = decls.filter((d) => d.startsWith(`${name}:`)).pop();
  if (!hit) throw new Error(`missing ${name}`);
  return hit.slice(name.length + 1);
}

export function buildOutputs(css: string, ref: string, used: Set<string>): { css: string; ts: string } {
  const all = parseThemes(css);
  const keep = (decls: string[]) => decls.filter((d) => { const name = d.slice(0, d.indexOf(':')); return used.has(name) || STREET.test(name); });
  const themes = new Map([...all].map(([id, b]) => [id, { base: keep(b.base), light: keep(b.light), dark: keep(b.dark) }]));
  for (const name of used) {
    for (const [id, b] of all) {
      if (![...b.base, ...b.light].some((d) => d.startsWith(`${name}:`))) throw new Error(`${USED_IN} or ${NAV_OUT} uses ${name}, which theme ${id} does not define`);
    }
  }
  const ids = [...themes.keys()];
  if (!ids.includes(DEFAULT_THEME)) throw new Error(`default theme ${DEFAULT_THEME} is not in ${SOURCE}`);
  const header = `Generated by scripts/sync-fanous.ts from ${REPO}@${ref}:${SOURCE}. Do not edit.`;
  let outCss = `/* ${header} */\n`;
  let dark = '';
  for (const [id, b] of themes) {
    const sel = `html[data-theme='${id}']`;
    outCss += `${sel}{${[...b.base, ...b.light].join(';')}}\n`;
    outCss += `${sel}[data-mode='dark']{${b.dark.join(';')}}\n`;
    dark += `${sel}:not([data-mode='light']){${b.dark.join(';')}}\n`;
  }
  outCss += `@media (prefers-color-scheme: dark){\n${dark}}\n`;
  // Browser chrome (meta theme-color): the header's colour, which is dark in every theme
  const chrome = Object.fromEntries(
    [...all].map(([id, b]) => [id, { light: value(b.light, '--fanous-c-nav-bg'), dark: value(b.dark, '--fanous-c-nav-bg') }]),
  );
  const ts =
    `// ${header}\n` +
    `export const THEME_IDS = ${JSON.stringify(ids)} as const;\n` +
    `export type ThemeId = (typeof THEME_IDS)[number];\n` +
    `export const DEFAULT_THEME: ThemeId = ${JSON.stringify(DEFAULT_THEME)};\n` +
    `/** meta theme-color per theme and scheme (the header colour, --fanous-c-nav-bg). */\n` +
    `export const THEME_CHROME: Record<ThemeId, { light: string; dark: string }> = ${JSON.stringify(chrome, null, 2)};\n`;
  return { css: outCss, ts };
}

/** The shared nav stylesheet as is, under a generated-file header. */
export function navOutput(css: string, ref: string): string {
  // Nothing is fetched or inlined from the stylesheet: the app icons are separate files (NAV_ICON_OUT)
  if (/@import|url\(|expression/i.test(css)) throw new Error(`${NAV_SOURCE}: unexpected @import, url() or expression`);
  return `/* Generated by scripts/sync-fanous.ts from ${REPO}@${ref}:${NAV_SOURCE}. Do not edit. */\n${css}`;
}

/** The shared surfaces stylesheet as is, under a generated-file header. */
export function surfacesOutput(css: string, ref: string): string {
  if (/@import|url\(|expression/i.test(css)) throw new Error(`${SURFACES_SOURCE}: unexpected @import, url() or expression`);
  return `/* Generated by scripts/sync-fanous.ts from ${REPO}@${ref}:${SURFACES_SOURCE}. Do not edit. */\n${css}`;
}

/** The face sheet as is, under a generated-file header, and the font files it names. Only same-origin
 *  /aun-nav/fonts/<file>.woff2 sources: no other host (CSP font-src 'self'). */
export function navFontsOutput(css: string, ref: string): { css: string; files: string[] } {
  if (/@import|expression/i.test(css)) throw new Error(`${NAV_FONTS_SOURCE}: unexpected @import or expression`);
  const urls = [...css.matchAll(/url\(([^)]*)\)/g)].map((m) => m[1]!.replace(/^['"]|['"]$/g, ''));
  const files = urls.map((u) => {
    const m = /^\/aun-nav\/fonts\/([a-z0-9-]+\.woff2)$/.exec(u);
    if (!m) throw new Error(`${NAV_FONTS_SOURCE}: ${u} is not a /aun-nav/fonts/*.woff2 file`);
    return m[1]!;
  });
  return { css: `/* Generated by scripts/sync-fanous.ts from ${REPO}@${ref}:${NAV_FONTS_SOURCE}. Do not edit. */\n${css}`, files: [...new Set(files)] };
}

async function main() {
  const args = process.argv.slice(2);
  const arg = (name: string) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
  };
  let lock: Lock | undefined;
  try {
    lock = JSON.parse(readFileSync(LOCK, 'utf8')) as Lock;
  } catch {
    lock = undefined;
  }
  if (args.includes('--check')) {
    if (!lock) throw new Error(`${LOCK} is missing`);
    for (const [file, hash] of Object.entries(lock.outputs)) {
      if (sha256(readFileSync(file)) !== hash) {
        console.error(`${file} does not match ${LOCK} (hand edit?). Run: npm run sync:fanous`);
        process.exit(1);
      }
    }
    // The header builders are copies, not transforms: each must equal its upstream file at the locked nav ref
    for (const source of NAV_JS_SOURCES) {
      const want = lock.nav?.[source];
      const file = navJsOut(source);
      if (!want || lock.outputs[file] !== want) {
        console.error(`${LOCK} does not pin ${source} as a byte-for-byte copy in ${file}. Run: npm run sync:fanous`);
        process.exit(1);
      }
    }
    console.log(`fanous: generated files match the lock (${REPO}@${lock.ref.slice(0, 8)})`);
    return;
  }
  const ref = arg('--ref') ?? lock?.ref;
  if (!ref || !/^[0-9a-f]{40}$/.test(ref)) throw new Error('pin a full commit SHA: --ref <sha>');
  const streetRef = arg('--street-ref') ?? lock?.streetRef ?? ref;
  if (!/^[0-9a-f]{40}$/.test(streetRef)) throw new Error('pin a full commit SHA: --street-ref <sha>');
  const navRef = arg('--nav-ref') ?? lock?.navRef ?? ref;
  if (!/^[0-9a-f]{40}$/.test(navRef)) throw new Error('pin a full commit SHA: --nav-ref <sha>');
  const url = `https://raw.githubusercontent.com/${REPO}/${ref}/${SOURCE}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  const source = await res.text();
  const navUrl = `https://raw.githubusercontent.com/${REPO}/${navRef}/${NAV_SOURCE}`;
  const navRes = await fetch(navUrl);
  if (!navRes.ok) throw new Error(`${navUrl}: ${navRes.status}`);
  const nav = navOutput(await navRes.text(), navRef);
  const surfacesUrl = `https://raw.githubusercontent.com/${REPO}/${ref}/${SURFACES_SOURCE}`;
  const surfacesRes = await fetch(surfacesUrl);
  if (!surfacesRes.ok) throw new Error(`${surfacesUrl}: ${surfacesRes.status}`);
  const surfaces = surfacesOutput(await surfacesRes.text(), ref);
  const fontsUrl = `https://raw.githubusercontent.com/${REPO}/${navRef}/${NAV_FONTS_SOURCE}`;
  const fontsRes = await fetch(fontsUrl);
  if (!fontsRes.ok) throw new Error(`${fontsUrl}: ${fontsRes.status}`);
  const navFonts = navFontsOutput(await fontsRes.text(), navRef);
  const used = new Set([...usedTokens(readFileSync(USED_IN, 'utf8')), ...usedTokens(readFileSync(HEADER_CSS, 'utf8')), ...usedTokens(nav), ...usedTokens(surfaces)]);
  const out = buildOutputs(source, ref, used);
  writeFileSync(CSS_OUT, out.css);
  writeFileSync(TS_OUT, out.ts);
  writeFileSync(NAV_OUT, nav);
  writeFileSync(SURFACES_OUT, surfaces);
  writeFileSync(NAV_FONTS_OUT, navFonts.css);
  const fonts: Record<string, string> = { [NAV_FONTS_OUT]: sha256(navFonts.css) };
  mkdirSync(NAV_FONT_OUT, { recursive: true });
  mkdirSync(SITES_FONT_OUT, { recursive: true });
  for (const name of navFonts.files) {
    const fontUrl = `https://raw.githubusercontent.com/${REPO}/${navRef}/${NAV_FONT_SOURCE}/${name}`;
    const fontRes = await fetch(fontUrl);
    if (!fontRes.ok) throw new Error(`${fontUrl}: ${fontRes.status}`);
    const body = Buffer.from(await fontRes.arrayBuffer());
    if (body.subarray(0, 4).toString() !== 'wOF2') throw new Error(`${fontUrl}: not a woff2`);
    for (const dir of [NAV_FONT_OUT, SITES_FONT_OUT]) {
      writeFileSync(`${dir}/${name}`, body);
      fonts[`${dir}/${name}`] = sha256(body);
    }
  }
  const icons: Record<string, string> = {};
  mkdirSync(NAV_ICON_OUT, { recursive: true });
  for (const id of NAV_ICON_IDS) {
    const iconUrl = `https://raw.githubusercontent.com/${REPO}/${navRef}/${NAV_ICON_SOURCE}/${id}.webp`;
    const iconRes = await fetch(iconUrl);
    if (!iconRes.ok) throw new Error(`${iconUrl}: ${iconRes.status}`);
    const body = Buffer.from(await iconRes.arrayBuffer());
    if (body.subarray(0, 4).toString() !== 'RIFF' || body.subarray(8, 12).toString() !== 'WEBP') throw new Error(`${iconUrl}: not a WebP`);
    const file = `${NAV_ICON_OUT}/${id}.webp`;
    writeFileSync(file, body);
    icons[file] = sha256(body);
  }
  mkdirSync(SITES_ICON_OUT, { recursive: true });
  for (const id of SITES_ICON_IDS) {
    const file = `${SITES_ICON_OUT}/${id}.webp`;
    const body = readFileSync(`${NAV_ICON_OUT}/${id}.webp`);
    writeFileSync(file, body);
    icons[file] = sha256(body);
  }
  const navJs: Record<string, string> = {};
  const navJsOutputs: Record<string, string> = {};
  mkdirSync(NAV_JS_OUT, { recursive: true });
  for (const source of NAV_JS_SOURCES) {
    const r = await fetch(`https://raw.githubusercontent.com/${REPO}/${navRef}/${source}`);
    if (!r.ok) throw new Error(`${source}@${navRef}: ${r.status}`);
    const body = Buffer.from(await r.arrayBuffer());
    writeFileSync(navJsOut(source), body);
    navJs[source] = sha256(body);
    navJsOutputs[navJsOut(source)] = sha256(body);
  }
  const street: Record<string, string> = {};
  const streetOut: Record<string, string> = {};
  for (const [kind, path] of Object.entries(STREET_SOURCES) as ['js' | 'dts' | 'css', string][]) {
    const r = await fetch(`https://raw.githubusercontent.com/${REPO}/${streetRef}/${path}`);
    if (!r.ok) throw new Error(`${path}@${streetRef}: ${r.status}`);
    const text = await r.text();
    const file = { js: STREET_JS_OUT, dts: STREET_DTS_OUT, css: STREET_CSS_OUT }[kind];
    const vendored = vendorStreetFile(text, path, streetRef, kind);
    writeFileSync(file, vendored);
    street[path] = sha256(text);
    streetOut[file] = sha256(vendored);
  }
  const next: Lock = {
    repo: REPO,
    ref,
    ...(streetRef === ref ? {} : { streetRef }),
    ...(navRef === ref ? {} : { navRef }),
    source: SOURCE,
    sourceSha256: sha256(source),
    street,
    nav: navJs,
    outputs: { [CSS_OUT]: sha256(out.css), [TS_OUT]: sha256(out.ts), [NAV_OUT]: sha256(nav), [SURFACES_OUT]: sha256(surfaces), ...icons, ...fonts, ...streetOut, ...navJsOutputs },
  };
  writeFileSync(LOCK, JSON.stringify(next, null, 2) + '\n');
  console.log(`wrote ${CSS_OUT} (${out.css.length} bytes), ${TS_OUT}, ${NAV_OUT}, ${SURFACES_OUT}, ${NAV_FONTS_OUT} and its fonts, the street module, the header builders (${NAV_JS_OUT}) and ${LOCK}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
