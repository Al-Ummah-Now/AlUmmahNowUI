/**
 * The header with larger text on a phone (AlUmmahNow docs/design/NAV.md "Larger text"): the bar keeps its size and
 * holds fewer things. Nothing scrolls sideways, nothing touches, the logo is whole, and Search, light/dark and
 * language are each in the bar or in the menu, never in both. At the normal size nothing leaves the bar.
 *
 * Chrome takes the reader's text size as its own setting, which also moves the rem breakpoints; WebKit has none here,
 * so it gets page zoom, which narrows the page by as much. Pictures: e2e-artifacts/header-text/.
 */
import { devices, expect, test, type Page } from '@playwright/test';
import { LOCALES, WWW_URL } from './env';

const WIDTHS = [320, 344, 360, 390, 430, 600];
const WORDS = {
  en: { search: 'Search', mode: /^Switch to (light|dark) mode$/, lang: 'Switch to Arabic: العربية' },
  ar: { search: 'بحث', mode: /^التبديل إلى الوضع/, lang: 'التبديل إلى الإنجليزية: English' },
};

async function signedIn(page: Page) {
  await page.route((u) => u.origin === WWW_URL && u.pathname === '/auth/me', (r) =>
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ signedIn: true, sub: 'u1', name: 'Noor', email: 'noor@example.com', roles: [], canEditContent: false, profile: { displayName: 'Noor', handle: 'noor' } }) }));
}

const measure = (page: Page) => page.evaluate(async () => {
  await document.fonts.ready;
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  const header = document.querySelector<HTMLElement>('.site-header')!;
  const shown = (e: Element | null | undefined): e is HTMLElement => !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
  const controls = { menu: '.aun-menu-collapse', logo: '.aun-brand', search: '.aun-search-open', lang: '.aun-lang', mode: '.aun-mode', account: '.aun-acct-btn', signIn: '.aun-signin' };
  const bar = Object.entries(controls).flatMap(([name, selector]) => {
    const el = [...header.querySelectorAll(selector)].find(shown);
    if (!el) return [];
    const r = el.getBoundingClientRect();
    return [{ name, left: r.left, right: r.right, height: r.height, cut: name !== 'logo' && el.scrollWidth > el.clientWidth + 1 }];
  }).sort((a, b) => a.left - b.left);
  // The panel is closed: a row is in the menu when its own display is not none
  const menu = ['search', 'mode', 'lang'].filter((name) => getComputedStyle(header.querySelector(`.aun-more-${name}`)!).display !== 'none');
  return {
    bar, menu, link: getComputedStyle(header.querySelector('.panel-search')!).display !== 'none', width: document.documentElement.clientWidth, height: header.getBoundingClientRect().height,
    mark: header.querySelector('.aun-brand-mark')!.getBoundingClientRect().width, headerWide: header.scrollWidth - header.clientWidth, rem: parseFloat(getComputedStyle(document.documentElement).fontSize),
  };
});

for (const text of [100, 130, 150, 200]) for (const l of LOCALES) for (const inside of [false, true]) {
  test(`${l}: the header with text at ${text}%, signed ${inside ? 'in' : 'out'}`, async ({ playwright }, info) => {
    test.skip(info.project.name === 'pixel-7', 'the desktop run already uses the Pixel 7 in Chrome');
    test.setTimeout(120_000);
    const zoom = info.project.name === 'iphone';
    const { defaultBrowserType: _type, ...device } = devices[zoom ? 'iPhone 14' : 'Pixel 7'];
    const browser = await playwright[zoom ? 'webkit' : 'chromium'].launch({ args: zoom || text === 100 ? [] : [`--blink-settings=defaultFontSize=${Math.round((16 * text) / 100)}`] });
    try {
      const context = await browser.newContext({ ...device, deviceScaleFactor: zoom ? text / 100 : 1, reducedMotion: 'reduce', colorScheme: 'dark', baseURL: WWW_URL });
      const page = await context.newPage();
      if (inside) await signedIn(page);
      const size = (width: number) => ({ width: Math.round(zoom ? (width * 100) / text : width), height: Math.round(zoom ? (740 * 100) / text : 740) });
      await page.setViewportSize(size(WIDTHS[0]!));
      await page.goto(`/${l}/articles/`);
      if (inside) await expect(page.locator('.site-header .aun-acct-btn')).toBeVisible();
      const problems = new Set<string>();
      for (const theme of ['fawanees', 'lantern', 'zujaj', 'nahas']) {
        await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
        for (const width of WIDTHS) {
          await page.setViewportSize(size(width));
          // Just after a resize Chrome still lays the page out as wide as before: wait until it fits the screen. One
          // that stays too wide scrolls sideways
          const fits = await page.waitForFunction((w) => window.innerWidth <= w && document.documentElement.scrollWidth <= document.documentElement.clientWidth, size(width).width, { timeout: 3_000 }).catch(() => null);
          if (!fits) problems.add(`${width}px ${theme}: the page is ${await page.evaluate(() => document.documentElement.scrollWidth)}px wide`);
          const s = await measure(page);
          const say = (what: string) => problems.add(`${width}px ${theme}: ${what}`);
          const inBar = s.bar.map((b) => b.name);
          const rem = zoom ? 16 : Math.round((16 * text) / 100);
          expect(s.rem, 'the text size is the one under test').toBe(rem);
          if (s.headerWide > 0) say(`the bar is ${s.headerWide}px too wide`);
          if (Math.abs(s.mark - 2 * rem) > 0.5) say(`the logo is ${s.mark.toFixed(0)}px of ${2 * rem}`);
          if (Math.abs(s.height - (s.width >= 40 * rem ? 4 : 3.5) * rem) > 0.5) say(`the bar is ${s.height}px high`);
          for (const need of ['menu', 'logo', inside ? 'account' : 'signIn']) if (!inBar.includes(need)) say(`no ${need}`);
          for (const name of ['search', 'mode', 'lang']) {
            // From 320 to 359px in Arabic, signed out, the menu has a link to the search page instead
            const places = Number(inBar.includes(name)) + Number(s.menu.includes(name)) + Number(name === 'search' && s.link);
            if (places !== 1) say(`${name} is in ${places} places`);
          }
          if (text === 100 && s.menu.length) say(`left the bar at the normal size: ${s.menu.join(', ')}`);
          // at the normal size the contract sets the logo's link against the menu button; its own 4px padding is the space seen
          const menuGap = s.width >= 20 * rem ? -0.5 : 3;
          s.bar.forEach((b, i) => {
            if (b.left < -0.5 || b.right > s.width + 0.5) say(`${b.name} leaves the screen`);
            if (b.cut) say(`${b.name} is cut`);
            if (b.height < 40 || b.right - b.left < (s.width >= 20 * rem ? 36 : 40)) say(`${b.name} is ${(b.right - b.left).toFixed(0)}x${b.height.toFixed(0)}`);
            const next = s.bar[i + 1];
            if (next && next.left - b.right < (b.name === "menu" || next.name === "menu" ? menuGap : 3)) say(`${b.name} and ${next.name} are ${(next.left - b.right).toFixed(1)}px apart`);
          });
          if (theme === 'fawanees') await page.screenshot({ path: `e2e-artifacts/header-text/${zoom ? 'webkit-' : ''}${inside ? 'in' : 'out'}-${l}-${width}-text${text}.png` });
        }
      }
      expect([...problems]).toEqual([]);

      // The menu, at the narrowest: every row with its words, and each does what the control did
      await page.evaluate(() => { document.documentElement.dataset.theme = 'fawanees'; });
      await page.setViewportSize(size(WIDTHS[0]!));
      const { menu } = await measure(page);
      if (!menu.length) return;
      const opener = page.locator('.site-header .aun-menu-collapse');
      await opener.click();
      for (const name of menu as (keyof (typeof WORDS)['en'])[]) {
        const row = page.locator(`#site-menu .aun-more-${name}`);
        await expect(row).toBeVisible();
        await expect(row).toHaveText(WORDS[l][name]);
        await expect(row.locator('svg:visible')).toHaveCount(1);
        expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(40);
        // two lines of words stay in their own row
        expect(await row.evaluate((el) => { const words = document.createRange(); words.selectNodeContents(el); return words.getBoundingClientRect().height - el.getBoundingClientRect().height; }), 'words outside the row').toBeLessThanOrEqual(1);
      }
      await page.screenshot({ path: `e2e-artifacts/header-text/${zoom ? 'webkit-' : ''}${inside ? 'in' : 'out'}-${l}-320-text${text}-menu.png` });
      if (menu.includes('mode')) {
        const before = await page.locator('#site-menu .aun-more-mode').innerText();
        await page.locator('#site-menu .aun-more-mode').click();
        await expect(page.locator('html')).toHaveAttribute('data-mode', 'light');
        await expect(page.locator('#site-menu .aun-more-mode')).not.toHaveText(before);
      }
      await page.locator('#site-menu .aun-more-search').click();
      await expect(page.getByTestId('header-search-sheet')).toBeVisible();
      await expect(page.locator('#site-search-input')).toBeFocused();
    } finally {
      await Promise.race([browser.close(), new Promise((done) => { setTimeout(done, 5_000); })]);
    }
  });
}

test.describe('the marks of Arabic letters', () => {
  // The check paints the field black and white with its own style element, which the site's CSP refuses
  test.use({ bypassCSP: true });
  // A low window with the street held still: Safari's engine draws 72 pictures at 3x here, beside another worker
  test.use({ deviceScaleFactor: 3, viewport: { width: 1280, height: 200 }, isMobile: false, colorScheme: 'dark', contextOptions: { reducedMotion: 'reduce' } });
  test('the header search cuts no hamza, in the hint or typed', async ({ page, context }, info) => {
    test.setTimeout(300_000);
    await page.goto('/ar/articles/');
    const decoder = await context.newPage();
    const input = page.locator('#site-search-input');
    // Only the paint is made plain, so the letters can be measured: white on black, in the font of the input
    await page.addStyleTag({ content: `.measure,.measure *{background:#000!important;border-color:#000!important;box-shadow:none!important;outline:0!important}
      .measure :not(input){visibility:hidden}.measure input#site-search-input{visibility:visible;color:#fff!important;caret-color:transparent}.measure input#site-search-input::placeholder{color:#fff!important;opacity:1!important}
      #whole{position:fixed;inset:0 0 auto;height:140px;padding:24px;background:#000;color:#fff;z-index:99999}` });
    const letters = async (sel: string) => decoder.evaluate(async (data) => {
      const img = new Image();
      img.src = `data:image/png;base64,${data}`;
      await img.decode();
      const canvas = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height });
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      const { data: px, width, height } = ctx.getImageData(0, 0, img.width, img.height);
      let top = -1, bottom = -1;
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (px[(y * width + x) * 4]! > 110) { if (top < 0) top = y; bottom = y; break; }
      return top < 0 ? 0 : bottom - top + 1;
    }, (await page.locator(sel).screenshot({ animations: 'disabled', caret: 'hide' })).toString('base64'));
    const faults: string[] = [];
    for (const theme of ['fawanees', 'lantern', 'zujaj', 'nahas']) {
      await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
      for (const text of ['أضف وسمًا', 'أُصول', 'إِيمان', 'إِلى آخِرِ حُجَّة']) for (const how of ['hint', 'typed']) {
        await input.evaluate((el: HTMLInputElement, [t, h]) => { el.value = h === 'typed' ? t! : ''; el.placeholder = h === 'hint' ? t! : ''; }, [text, how]);
        await page.evaluate(() => document.fonts.ready);
        if (text === 'أُصول') await page.locator('.site-header .aun-search').screenshot({ path: `e2e-artifacts/header-text/${info.project.name}-marks-${theme}-${how}.png` });
        await page.evaluate(() => document.querySelector('.site-header .aun-search')!.classList.add('measure'));
        const drawn = await letters('#site-search-input');
        await page.evaluate((t) => {
          const { fontFamily, fontSize, fontWeight } = getComputedStyle(document.getElementById('site-search-input')!);
          const line = Object.assign(document.createElement('div'), { id: 'whole', textContent: t });
          Object.assign(line.style, { fontFamily, fontSize, fontWeight, lineHeight: '70px' });
          document.querySelector('.site-header')!.append(line);
        }, text);
        const whole = await letters('#whole');
        await page.evaluate(() => { document.getElementById('whole')!.remove(); document.querySelector('.measure')!.classList.remove('measure'); });
        expect(whole, 'the text is drawn').toBeGreaterThan(10);
        // One device pixel is rounding
        if (drawn < whole - 1) faults.push(`${theme} ${how} «${text}»: ${drawn} of ${whole} pixels`);
      }
    }
    expect(faults).toEqual([]);
  });
});
