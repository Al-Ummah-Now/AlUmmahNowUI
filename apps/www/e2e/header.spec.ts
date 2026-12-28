/**
 * The header is the Al Ummah Now header contract (AlUmmahNow docs/design/NAV.md "Header"; owner
 * 2026-11-14: "UNIFY"): the markup of the vendored builders (packages/render/src/nav/header.js),
 * their order (menu · brand · env · links + search · language · light/dark · account; no links to
 * other sites: owner, 2026-11-15), the
 * sizes (40px controls, a 64px bar, 56px on phones: one line on every screen, full width, one typeface),
 * sticky, the menu panel below 1024px, and WCAG 2.2 AA
 * scoped to the header, signed out and signed in with the account menu open.
 */
import AxeBuilder from '@axe-core/playwright';

// Off by default even with the WCAG tags (experimental in axe): the language button's name must contain
// its visible label (WCAG 2.5.3), the bug the status page had in Arabic.
// Set before withTags(): AxeBuilder.options() replaces the whole options object, tags included.
const LABEL_IN_NAME = { rules: { 'label-content-name-mismatch': { enabled: true } } };
import { expect, test, type Page } from '@playwright/test';
import { AUTH_URL, LOCALES, WWW_URL } from './env';
import { brandHtml, envBadgeHtml, HEADER_LABELS, langButtonHtml, menuButtonHtml, signInHtml } from '../../../packages/render/src/nav/header.js';

const box = async (page: Page, sel: string) => (await page.locator(sel).first().boundingBox())!;

async function signedIn(page: Page) {
  await page.route((u) => u.origin === WWW_URL && u.pathname === '/auth/me', (r) =>
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ signedIn: true, sub: 'u1', name: 'Mahmoud', email: 'm@example.com', roles: [], canEditContent: false, profile: { displayName: 'Mahmoud', handle: 'meywd' } }) }),
  );
  const cors = { 'access-control-allow-origin': WWW_URL, 'access-control-allow-credentials': 'true', 'content-type': 'application/json' };
  await page.route(`${AUTH_URL}/session/accounts`, (r) => r.fulfill({ status: 200, headers: cors, body: JSON.stringify({ accounts: [{ userId: 'u1', isActive: true, email: 'm@example.com', name: 'Mahmoud' }] }) }));
}


/** The bar's visible controls never overlap: each starts at least 4px after the one before it. */
async function controlsApart(page: Page, label: string) {
  const boxes = await page.locator('.site-header :is(.aun-menu-collapse, .aun-brand-mark, .aun-brand-name, .aun-search-open, .aun-lang, .aun-mode, .aun-signin, .aun-acct-btn)').evaluateAll((els) =>
    els.filter((e) => (e as HTMLElement).offsetParent && e.getBoundingClientRect().width > 2).map((e) => { const r = e.getBoundingClientRect(); return { c: e.className, l: r.left, r: r.right }; }).sort((a, b) => a.l - b.l));
  boxes.slice(1).forEach((b, i) => { const a = boxes[i]!; expect(b.l - a.r, `${label}: ${a.c} | ${b.c}`).toBeGreaterThanOrEqual(4); });
}

/** On a phone the QA / STAGE badge (never in production) stands on the logo: it touches no control and moves none. */
async function badgeOnLogo(page: Page, l: 'en' | 'ar', label: string) {
  for (const env of ['qa', 'stage']) {
    await page.locator('.site-header .aun-brand').evaluate((brand, html) => {
      document.querySelectorAll('.site-header .aun-env').forEach((e) => e.remove());
      brand.insertAdjacentHTML('afterend', html);
    }, envBadgeHtml(env, l));
    await controlsApart(page, `${label} ${env}`);
    const [badge, mark] = [await box(page, '.site-header .aun-env'), await box(page, '.site-header .aun-brand-mark')];
    expect(Math.min(badge.x + badge.width, mark.x + mark.width) - Math.max(badge.x, mark.x), `${label} ${env}: on the logo`).toBeGreaterThan(20);
    const touched = await page.locator('.site-header :is(.aun-menu-collapse, .aun-search-open, .aun-lang, .aun-mode, .aun-signin, .aun-acct-btn)').evaluateAll((els, b) =>
      els.filter((e) => (e as HTMLElement).offsetParent && e.getBoundingClientRect().width > 2).filter((e) => { const r = e.getBoundingClientRect(); return Math.min(r.right, b.x + b.width) - Math.max(r.left, b.x) > 0.5; }).map((e) => e.className), badge);
    expect(touched, `${label} ${env}: the badge lies on a control`).toEqual([]);
  }
  await page.locator('.site-header .aun-env').evaluateAll((els) => els.forEach((e) => e.remove()));
}

for (const l of LOCALES) {
  const other = l === 'en' ? 'ar' : 'en';

  test(`${l}: the header is the contract's markup (nav/header.js), in the contract's order`, async ({ page }) => {
    const html = await (await page.request.get(`/${l}/articles/`)).text();
    expect(html).toContain(brandHtml({ lang: l, href: `/${l}/`, logoSrc: '/brand/logo-192.webp' }));
    // no links to other sites in the header (owner, 2026-11-15)
    expect(html).not.toMatch(/class="aun-apps?[" ]/);
    expect(html).toContain(langButtonHtml({ lang: l, href: `/${other}/articles/` }));
    expect(html).toContain(signInHtml({ lang: l, href: `/auth/login?return=${encodeURIComponent(`/${l}/articles/`)}` }));
    expect(html).toContain(menuButtonHtml({ lang: l, panel: 'site-menu' }));

    await page.goto(`/${l}/articles/`);
    const row = await page.locator('.site-header .aun-header-row > *').evaluateAll((els) => els.map((e) => e.className.split(' ')[0]));
    // the environment badge shows only on QA and stage
    // the menu button first (slot 1; shown below 1024px only), then the brand
    expect(row.filter((c) => c !== 'aun-env')).toEqual(['aun-icon-btn', 'aun-brand', 'aun-header-primary', 'aun-header-tools']);
    const tools = await page.locator('.aun-header-tools > *').evaluateAll((els) => els.map((e) => e.id || e.className.split(' ')[0]));
    // language first, then light/dark (settled 2026-11-14), then the account
    expect(tools).toEqual(['aun-lang', 'mode-toggle', 'account']);
  });

  test(`${l}: one line on every screen, full width, one typeface; below 1024px the menu panel holds the links and search`, async ({ page }) => {
    // 15 widths, each opening the sheet and the panel: a minute is not enough on WebKit
    test.slow();
    const rtl = l === 'ar';
    for (const [w, bar] of [[1440, 64], [1280, 64], [1024, 64], [1023, 64], [800, 64], [640, 64], [639, 56], [480, 56], [430, 56], [412, 56], [400, 56], [390, 56], [375, 56], [360, 56], [320, 56]] as const) {
      await page.setViewportSize({ width: w, height: 844 });
      await page.goto(`/${l}/articles/`);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${w} no sideways scroll`).toBe(true);
      expect((await box(page, '.site-header')).height, `${w}`).toBe(bar);
      const mark = await box(page, '.aun-brand-mark');
      expect(mark.width, `${w}: the logo is whole`).toBeGreaterThanOrEqual(32);
      const menu = page.getByRole('button', { name: HEADER_LABELS[l].menu });
      if (w >= 1024) {
        // full width: the brand 16px from the edge, mirrored in Arabic
        expect(rtl ? w - (mark.x + mark.width) : mark.x, `${w}`).toBe(16);
        await expect(menu).toBeHidden();
        await expect(page.locator('.site-header .primary-nav')).toBeVisible();
        await expect(page.locator('#site-search-input')).toBeVisible();
        await expect(page.getByTestId('header-search-open')).toBeHidden();
        continue;
      }
      await expect(page.locator('.site-header .primary-nav')).toBeHidden();
      await expect(page.locator('#site-search-input')).toBeHidden();
      await controlsApart(page, `${w}`);
      if (w < 640) await badgeOnLogo(page, l, `${w}`);
      // the search keeps its icon: it opens the sheet over the bar (same top and height), Escape closes it.
      // Under 360px in Arabic, signed out, there is no room for it: the menu panel links to the search page.
      const open = page.getByTestId('header-search-open');
      const noRoom = rtl && w < 360;
      if (noRoom) {
        await expect(open).toBeHidden();
      } else {
        expect((await box(page, '[data-testid=header-search-open]')).height).toBe(40);
        await open.click();
        const sheet = await box(page, '[data-testid=header-search-sheet]');
        expect([sheet.y, sheet.height, sheet.width], `${w} sheet`).toEqual([0, bar, w]);
        await expect(page.locator('#site-search-input')).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(page.locator('#site-search-input')).toBeHidden();
      }
      await expect(menu).toBeVisible();
      const mb = await box(page, '.aun-menu-collapse');
      // signed out below 360px (in Arabic below 375px) the icon buttons are 36px wide (still 40px tall), so nothing overlaps
      expect([mb.width, mb.height], `${w}`).toEqual([w < (rtl ? 375 : 360) ? 36 : 40, 40]);
      expect(rtl ? w - (mb.x + mb.width) : mb.x, `${w}`).toBe(w < 640 ? 12 : 16);
      // the panel opens without script, right under the bar: the same links (aria-current kept)
      await menu.click();
      const panel = page.locator('#site-menu');
      await expect(panel).toBeVisible();
      expect((await panel.boundingBox())!.y).toBe(bar);
      await expect(panel.locator('.panel-nav').getByRole('link')).toHaveText(await page.locator('.primary-nav a').allTextContents());
      await expect(panel.locator('a[aria-current="page"]')).toHaveCount(await page.locator('.primary-nav a[aria-current="page"]').count());
      await expect(panel.getByRole('combobox')).toHaveCount(0);
      if (noRoom) await expect(panel.getByTestId('panel-search-link')).toHaveAttribute('href', `/${l}/search`);
      else await expect(panel.getByTestId('panel-search-link')).toBeHidden();
      await page.keyboard.press('Escape');
      await expect(panel).toBeHidden();
    }
    // one typeface: every text in the bar uses the header's font
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/${l}/articles/`);
    const fonts = await page.locator('.site-header :is(.aun-brand-name, .primary-nav a, .aun-lang, .aun-signin)').evaluateAll((els) => [...new Set(els.map((e) => getComputedStyle(e).fontFamily))]);
    expect(fonts).toHaveLength(1);
    expect(fonts[0]).toContain(rtl ? 'Noto Naskh Arabic' : 'system-ui');
    // Latin inside the Arabic header falls to system-ui, as in English
    if (rtl) expect(fonts[0]).toMatch(/"?Geeza Pro"?, system-ui/);
  });

  test(`${l}: signed in, still one line from 320px to 1440px`, async ({ page }) => {
    test.slow();
    await signedIn(page);
    for (const [w, bar] of [[1440, 64], [1280, 64], [1024, 64], [1023, 64], [800, 64], [640, 64], [639, 56], [480, 56], [430, 56], [412, 56], [400, 56], [390, 56], [375, 56], [360, 56], [320, 56]] as const) {
      await page.setViewportSize({ width: w, height: 844 });
      await page.goto(`/${l}/articles/`);
      await expect(page.locator('#account .aun-acct-btn')).toBeVisible();
      expect((await box(page, '.site-header')).height, `${w}`).toBe(bar);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${w} no sideways scroll`).toBe(true);
      await controlsApart(page, `${w} signed in`);
      if (w < 640) await badgeOnLogo(page, l, `${w} signed in`);
    }
  });

  test(`${l}: one language button, named for its action, keeping the page`, async ({ page }) => {
    await page.goto(`/${l}/articles/`);
    const lang = page.locator('.site-header .aun-lang');
    await expect(lang).toHaveCount(1);
    await expect(lang).toBeVisible();
    await expect(lang).toHaveAccessibleName(`${HEADER_LABELS[l].switchLang}: ${HEADER_LABELS[l].otherLang}`);
    await expect(lang).toHaveAttribute('hreflang', other);
    await expect(lang.locator(`span[lang="${other}"]`)).toHaveText(HEADER_LABELS[l].otherLang);
    await expect(page.locator('.site-header select')).toHaveCount(0);
  });
}

test('sizes: 40px controls, the bar 64px (56px on phones), sticky; Sign in is the solid pill', async ({ page }, info) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/en/articles/');
  const phone = (page.viewportSize()?.width ?? 1366) < 640;
  expect((await box(page, '.site-header')).height).toBe(phone ? 56 : 64);
  const wide = (page.viewportSize()?.width ?? 1366) >= 1024;
  for (const sel of ['.aun-lang', '.aun-mode', '.aun-signin', wide ? '.site-header form.aun-search' : '.aun-menu-collapse']) expect((await box(page, sel)).height, sel).toBe(40);
  expect((await box(page, '.aun-mode')).width).toBe(40);
  expect((await box(page, '.aun-brand-mark')).width).toBe(phone ? 32 : 36);
  const signin = page.locator('.aun-signin');
  await expect(signin).toHaveText('Sign in');
  expect(await signin.evaluate((e) => getComputedStyle(e).borderRadius)).toBe('999px');
  await expect(page.locator('.site-header :is(.aun-apps, .aun-app)')).toHaveCount(0);
  // sticky: the bar stays at the top while the page scrolls
  await page.evaluate(() => (document.body.style.minHeight = '300vh'));
  await page.evaluate(() => scrollTo(0, 900));
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(200);
  expect((await box(page, '.site-header')).y, info.project.name).toBe(0);
});

test('signed in: the account button (name hidden below 768px) opens the menu', async ({ page }) => {
  await signedIn(page);
  await page.goto('/en/');
  const button = page.locator('#account .aun-acct-btn');
  await expect(button).toBeVisible();
  expect((await box(page, '#account .aun-acct-btn')).height).toBe(40);
  const wide = (page.viewportSize()?.width ?? 1366) >= 768;
  expect(await button.locator('.aun-acct-name').evaluate((e) => e.getBoundingClientRect().width > 1)).toBe(wide);
  await expect(button).toHaveAccessibleName(/Mahmoud/);
  await button.click();
  await expect(page.locator('#account-menu')).toBeVisible();
});

test('signed in: a long Arabic name on an English page is cut to fit, 8px from the avatar in every theme', async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 1366) < 768, 'the name is hidden below 768px');
  const name = 'استوديو النور للبث والمرئيات الإسلامية';
  await page.route((u) => u.origin === WWW_URL && u.pathname === '/auth/me', (r) =>
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ signedIn: true, sub: 'u1', name, email: 'n@example.com', roles: [], canEditContent: false, profile: { displayName: name } }) }),
  );
  const cors = { 'access-control-allow-origin': WWW_URL, 'access-control-allow-credentials': 'true', 'content-type': 'application/json' };
  await page.route(`${AUTH_URL}/session/accounts`, (r) => r.fulfill({ status: 200, headers: cors, body: JSON.stringify({ accounts: [{ userId: 'u1', isActive: true, email: 'n@example.com', name }] }) }));
  await page.goto('/en/');
  const button = page.locator('#account .aun-acct-btn');
  await expect(button).toHaveAccessibleName(new RegExp(name));
  for (const theme of ['fawanees', 'lantern', 'nahas', 'zujaj']) {
    await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
    await page.evaluate(() => document.fonts.ready);
    // our cut, not the ellipsis: nothing overflows, so no slack collects beside the avatar
    await expect.poll(() => button.locator('.aun-acct-name').evaluate((e) => e.scrollWidth - e.clientWidth), theme).toBeLessThanOrEqual(1);
    const gap = await button.evaluate((b) => b.querySelector('.aun-acct-name')!.getBoundingClientRect().left - b.querySelector('.aun-avatar')!.getBoundingClientRect().right);
    expect(gap, theme).toBeCloseTo(8, 0);
    await expect(button.locator('.aun-acct-name [aria-hidden="true"]')).toHaveText(/…$/);
  }
});

for (const scheme of ['light', 'dark'] as const) {
  for (const l of LOCALES) {
    test(`axe (WCAG 2.2 AA), header only: ${l} ${scheme}, signed out and signed in with the menu open`, async ({ page }) => {
      const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto(`/${l}/`);
      await page.evaluate(() => document.fonts.ready);
      const out = await new AxeBuilder({ page }).include('.site-header').options(LABEL_IN_NAME).withTags(tags).analyze();
      expect(out.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
      // below 1024px: the menu panel open
      if ((page.viewportSize()?.width ?? 1366) < 1024) {
        await page.locator('.aun-menu-collapse').click();
        await expect(page.locator('#site-menu')).toBeVisible();
        const panel = await new AxeBuilder({ page }).include('.site-header').options(LABEL_IN_NAME).withTags(tags).analyze();
        expect(panel.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`), 'menu panel').toEqual([]);
        await page.keyboard.press('Escape');
        // and the search sheet
        await page.getByTestId('header-search-open').click();
        await expect(page.getByTestId('header-search-sheet')).toBeVisible();
        const sheet = await new AxeBuilder({ page }).include('.site-header').options(LABEL_IN_NAME).withTags(tags).analyze();
        expect(sheet.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`), 'search sheet').toEqual([]);
        await page.keyboard.press('Escape');
      }

      await signedIn(page);
      await page.reload();
      await page.locator('#account .aun-acct-btn').click();
      await expect(page.locator('#account-menu')).toBeVisible();
      const open = await new AxeBuilder({ page }).include('.site-header').options(LABEL_IN_NAME).withTags(tags).analyze();
      expect(open.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
    });
  }
}

// Owner rule: no truncated words. Beside Sign in on a phone the wordmark doesn't fit whole: the bar
// shows the logo alone (packages/render/src/brand-fit.ts) rather than «الأمة…»; where it fits it's whole.
for (const l of LOCALES) {
  test(`${l}: the wordmark in the bar is whole or not shown, never cut`, async ({ page }) => {
    const name = HEADER_LABELS[l].siteName;
    for (const w of [1366, 800, 412, 390, 360]) {
      await page.setViewportSize({ width: w, height: 844 });
      await page.goto(`${WWW_URL}/${l}/`);
      await expect(page.locator('.site-header .aun-brand')).toHaveAccessibleName(name);
      const state = () =>
        page.locator('.site-header .aun-brand-name').evaluate((e) => {
          const r = e.getBoundingClientRect();
          return r.width <= 1 ? 'hidden' : e.scrollWidth <= e.clientWidth + 1 ? 'whole' : 'cut';
        });
      await expect.poll(state, `${l} ${w}`).not.toBe('cut');
      if (w >= 800) expect(await state(), `${l} ${w} room for the name`).toBe('whole');
    }
  });
}
