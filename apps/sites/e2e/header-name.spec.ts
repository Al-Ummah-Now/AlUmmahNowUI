/**
 * A scholar site's own name comes first in its header (src/scripts/header-fit.ts): on every phone from 320px it is shown
 * whole, on up to three lines; light/dark and language make room for it and are then in the menu. Only a name that doesn't
 * fit at the smallest size is shortened, after a whole word. A compound name («عبد الرحمن», "bin Abdulaziz") is one word. Every built-in theme, en and ar, signed in and out, at the
 * normal text size and at 200% (Chrome: the reader's text size; Safari: page zoom).
 * Pictures: e2e-artifacts/header-name/.
 */
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { HEADER_NAMES, HOSTS, SITES_PORT, THEMES, headerHost } from './stub-data.ts';

const WIDTHS = [320, 344, 360, 375, 390, 412, 430];
const PICTURES = [320, 360, 412];
const at = (host: string, path: string) => `http://${host}:${SITES_PORT}${path}`;

/** A phone context at a text size; in Safari's engine zoom halves the page's own pixels. */
async function phone(context: BrowserContext, text: number, safari: boolean): Promise<{ page: Page; width: (w: number) => Promise<void>; close: () => Promise<unknown> }> {
  const zoom = safari ? text / 100 : 1;
  const type = context.browser()!.browserType();
  const browser = text === 100 || safari ? context.browser()! : await type.launch({ args: [`--blink-settings=defaultFontSize=${(16 * text) / 100}`] });
  const own = await browser.newContext({ viewport: { width: 412 / zoom, height: 844 / zoom }, deviceScaleFactor: 2 * zoom, isMobile: true, hasTouch: true, reducedMotion: 'reduce', colorScheme: 'dark' });
  const page = await own.newPage();
  return {
    page,
    width: async (w) => {
      await page.setViewportSize({ width: Math.round(w / zoom), height: Math.round(844 / zoom) });
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done)))));
    },
    close: async () => {
      await own.close();
      if (browser !== context.browser()) await browser.close();
    },
  };
}

async function signIn(page: Page): Promise<void> {
  await page.route((u) => u.pathname === '/auth/me', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ signedIn: true, sub: 'u1', name: 'Test Viewer', email: 'viewer@example.com', profile: { displayName: 'Test Viewer', displayNameLocalized: { ar: 'مشاهد التجربة' } } }) }));
}

/** What the bar shows. */
const bar = (page: Page) =>
  page.evaluate(() => {
    const header = document.querySelector<HTMLElement>('.site-header')!;
    const name = header.querySelector<HTMLElement>('.aun-brand-name')!;
    const visible = name.querySelector('[aria-hidden]') ?? name;
    const box = name.getBoundingClientRect();
    const problems: string[] = [];
    // the last word of each line, by the line's top
    const ends = new Map<number, string>();
    const texts = document.createTreeWalker(visible, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    for (let node = texts.nextNode(); node; node = texts.nextNode()) {
      for (const word of node.textContent!.matchAll(/\S+/g)) {
        if (word[0] === '…') continue;
        range.setStart(node, word.index);
        range.setEnd(node, word.index + word[0].length);
        const rects = [...range.getClientRects()].filter((r) => r.width > 0);
        if (!rects.length) problems.push(`«${word[0]}» not shown`);
        if (rects.some((r) => Math.abs(r.top - rects[0]!.top) > r.height / 2)) problems.push(`«${word[0]}» broken`);
        const r = range.getBoundingClientRect();
        if (r.left < box.left - 1 || r.right > box.right + 1) problems.push(`«${word[0]}» cut`);
        // glyphs of another font may stand a little higher on the same line
        const line = [...ends.keys()].find((top) => Math.abs(top - r.top) < r.height / 3) ?? r.top;
        ends.set(line, word[0]);
      }
    }
    const shown = (sel: string) => !!header.querySelector(sel)?.getClientRects().length;
    const boxes = [...header.querySelectorAll('.aun-menu-btn, .aun-brand, .aun-header-tools > *')].filter((e) => e.getClientRects().length).map((e) => ({ what: e.className.split(' ').slice(0, 2).join('.'), r: e.getBoundingClientRect() })).sort((a, b) => a.r.left - b.r.left);
    boxes.forEach((b, i) => {
      if (b.r.left < 0 || b.r.right > innerWidth + 0.5) problems.push(`${b.what} runs off the screen`);
      if (i && b.r.left < boxes[i - 1]!.r.right - 0.5) problems.push(`${b.what} on ${boxes[i - 1]!.what}`);
    });
    if (document.documentElement.scrollWidth > innerWidth) problems.push('the page scrolls sideways');
    // on several lines nothing clips the dots under the last one
    if ('nameWrap' in header.dataset) for (let e: HTMLElement | null = name; e && e !== header.parentElement; e = e.parentElement) if (getComputedStyle(e).overflowY !== 'visible') problems.push(`${e.className} clips the name`);
    const h = header.getBoundingClientRect();
    const pad = parseFloat(getComputedStyle(name).paddingTop);
    if (box.top + pad < h.top || box.bottom - pad > h.bottom) problems.push('the name is taller than the bar');
    return {
      problems,
      name: visible.textContent!,
      full: name.querySelector('.aun-visually-hidden')?.textContent ?? name.textContent!,
      whole: visible === name,
      ends: [...ends.values()],
      lines: ends.size,
      logo: shown('.aun-brand-mark'),
      size: parseFloat(getComputedStyle(name).fontSize),
      height: h.height / parseFloat(getComputedStyle(document.documentElement).fontSize),
      inBar: { mode: shown('.aun-mode'), lang: shown('.aun-lang'), signIn: shown('.aun-signin') },
    };
  });

const LABELS = { en: { signIn: 'Sign in', lang: 'Switch to Arabic: العربية' }, ar: { signIn: 'تسجيل الدخول', lang: 'التبديل إلى الإنجليزية: English' } };

for (const theme of THEMES) for (const text of [100, 200]) for (const signedIn of [false, true]) {
  test(`${theme}, ${text}%, signed ${signedIn ? 'in' : 'out'}: the site's name comes first`, async ({ context }, info) => {
    test.skip(info.project.name === 'desktop', 'phones');
    test.setTimeout(180_000);
    const safari = info.project.name === 'iphone';
    const { page, width, close } = await phone(context, text, safari);
    if (signedIn) await signIn(page);
    const problems: string[] = [];
    try {
      for (const l of ['en', 'ar'] as const) for (const [length, names] of Object.entries(HEADER_NAMES)) {
        await width(412);
        await page.goto(at(headerHost(theme, length), `/${l}/videos/`));
        await expect(page.locator('.site-header .aun-brand')).toHaveAccessibleName(names[l]);
        if (signedIn) await expect(page.getByTestId('site-account-button')).toBeVisible();
        await page.evaluate(() => document.fonts.ready.then(() => undefined));
        for (const w of WIDTHS) {
          await width(w);
          const b = await bar(page);
          const where = `${l} ${length} ${w}`;
          problems.push(...b.problems.map((p) => `${where}: ${p}`));
          if (b.height !== 3.5) problems.push(`${where}: the bar is ${b.height}rem`);
          if (b.lines > 3) problems.push(`${where}: ${b.lines} lines`);
          const whole = b.whole && b.name === names[l];
          if (b.full !== names[l]) problems.push(`${where}: the full name reads ${b.full}`);
          for (const end of b.ends) if (/^(عبد|بن|bin|Sh\.)…?$/.test(end)) problems.push(`${where}: a line ends with ${end}: ${b.name}`);
          if (!whole && !(b.name.endsWith('…') && `${names[l]} `.startsWith(`${b.name.slice(0, -1)} `))) problems.push(`${where}: shortened inside a word: ${b.name}`);
          if (!whole && length !== 'long') problems.push(`${where}: shortened to ${b.name}`);
          // at the normal text size Sign in is never in the menu
          if (text === 100 && !signedIn && !b.inBar.signIn) problems.push(`${where}: no Sign in in the bar`);
          if (text === 100 && !b.logo) problems.push(`${where}: no logo`);
          const picture = `e2e-artifacts/header-name/${safari ? 'safari' : 'chrome'}-${theme}-${text}-${signedIn ? 'in' : 'out'}-${l}-${length}-${w}`;
          if (PICTURES.includes(w)) await page.screenshot({ path: `${picture}.png`, clip: { x: 0, y: 0, width: page.viewportSize()!.width, height: (await page.locator('.site-header').boundingBox())!.height } });
          // what left the bar is in the menu, once
          if (w !== 320 && w !== 412) continue;
          await page.locator('.aun-menu-btn').click();
          const panel = page.locator('#site-menu');
          await expect(panel).toBeVisible();
          const rows = { mode: await panel.locator('.aun-more-mode').isVisible(), lang: await panel.locator('.aun-more-lang').isVisible(), signIn: await panel.locator('.site-more-signin').isVisible() };
          for (const k of ['mode', 'lang', 'signIn'] as const) {
            const wanted = !(k === 'signIn' && signedIn);
            if (Number(rows[k]) + Number(b.inBar[k]) !== Number(wanted)) problems.push(`${where}: ${k} in the bar ${b.inBar[k]}, in the menu ${rows[k]}`);
          }
          if (rows.lang) await expect(panel.locator('.aun-more-lang')).toHaveText(LABELS[l].lang);
          if (rows.signIn) await expect(panel.locator('.site-more-signin')).toHaveText(LABELS[l].signIn);
          const fonts = await panel.locator('.aun-more:visible, .panel-nav a').evaluateAll((all) => new Set(all.map((e) => getComputedStyle(e).fontFamily)).size);
          if (fonts !== 1) problems.push(`${where}: ${fonts} typefaces in the menu`);
          if (length === 'short') await page.screenshot({ path: `${picture}-menu.png` });
          await page.keyboard.press('Escape');
          await expect(panel).toBeHidden();
        }
      }
      expect(problems).toEqual([]);
    } finally {
      await close();
    }
  });
}

test('the menu\'s light/dark row does what the button does, and a site without links gets the menu only for these rows', async ({ page }, info) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto(at(HOSTS.noLinks, '/en/videos/'));
  const menu = page.locator('.aun-menu-btn');
  await expect(menu).toBeHidden();
  await expect(page.locator('.aun-mode')).toBeVisible();
  await page.setViewportSize({ width: 360, height: 780 });
  await expect(menu).toBeVisible();
  await expect(page.locator('.aun-mode')).toBeHidden();
  await menu.click();
  const row = page.locator('#site-menu [data-aun-mode]');
  await expect(row).toHaveText('Switch to dark mode');
  await expect(row.locator('svg:visible')).toHaveCount(1);
  await row.click();
  await expect(page.locator('html')).toHaveAttribute('data-mode', 'dark');
  await expect(row).toHaveText('Switch to light mode');
  await page.screenshot({ path: `e2e-artifacts/header-name/${info.project.name}-no-links-menu.png` });
  await page.locator('#site-menu .aun-more-lang').click();
  await expect(page).toHaveURL(at(HOSTS.noLinks, '/ar/videos/'));
});

test('the QA badge stands on the logo, not on the name', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 780 });
  for (const l of ['en', 'ar'] as const) {
    await page.goto(at(HOSTS.both, `/${l}/videos/`));
    // a local run has no badge: the shared one, where the header puts it
    await page.locator('.site-header .aun-brand').evaluate((e) => e.insertAdjacentHTML('afterend', '<span class="aun-env" role="note">QA</span>'));
    await page.setViewportSize({ width: 391, height: 780 });
    const box = async (sel: string) => (await page.locator(`.site-header ${sel}`).boundingBox())!;
    await expect(page.locator('.site-header .aun-brand-name')).toBeVisible();
    const [badge, logo, name] = [await box('.aun-env'), await box('.aun-brand-mark'), await box('.aun-brand-name')];
    expect(Math.abs(badge.x + badge.width / 2 - (logo.x + logo.width / 2)), l).toBeLessThan(4);
    expect(l === 'en' ? badge.x + badge.width <= name.x : badge.x >= name.x + name.width, l).toBe(true);
    await page.screenshot({ path: `e2e-artifacts/header-name/${info.project.name}-qa-${l}.png`, clip: { x: 0, y: 0, width: 391, height: 60 } });
    await page.setViewportSize({ width: 390, height: 780 });
  }
});
