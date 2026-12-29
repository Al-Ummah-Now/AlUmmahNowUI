/**
 * The channel's design on its scholar site (lib/channel-design.ts; wiki AUN-CHANNEL-DESIGN §10): its
 * theme prevails over the site's; Light only / Dark only lock the mode (no toggle, the viewer's stored
 * choice not applied, no flash); both modes keep the viewer's choice; the colours follow the mode,
 * give way to forced colours and use the stronger set under prefers-contrast: more; the header stays
 * platform-standard. SHOTS_DIR=<dir> also saves review frames (signed in, en and ar).
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { HOSTS, SITES_PORT } from './stub-data.ts';
import { DESIGN_FAWANEES, DESIGN_NAHAS, DESIGN_ZUJAJ } from './stub-design.ts';

const at = (host: string, path = '/') => `http://${host}:${SITES_PORT}${path}`;
const SHOTS = process.env.SHOTS_DIR;
const rootVar = (page: Page, name: string) => page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim().toLowerCase(), name);
const PRIMARY = '--fanous-color-primary';
const signedIn = (page: Page) =>
  page.route(
    (u) => u.pathname === '/auth/me',
    (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ signedIn: true, sub: 'u1', name: 'Test Viewer', email: 'viewer@example.com', profile: { displayName: 'Test Viewer', displayNameLocalized: { ar: 'مشاهد التجربة' } } }) }),
  );

async function noSideways(page: Page) {
  const { sw, iw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  expect(sw, 'no sideways scroll').toBeLessThanOrEqual(iw);
}

test('both modes: the channel’s theme over the site’s, its colours per mode, the viewer’s toggle', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto(at(HOSTS.designed, '/en/'));
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-theme', 'fawanees');
  await expect(html).toHaveAttribute('data-channel-accent', '');
  await expect(html).toHaveAttribute('data-channel-font', 'kufi');
  await expect(html).not.toHaveAttribute('data-mode-lock', /.*/);
  expect(await rootVar(page, PRIMARY)).toBe(DESIGN_FAWANEES.design.vars.light![PRIMARY]);
  // The viewer switches to dark: the dark set
  if (!(await page.getByTestId('theme-toggle').isVisible())) await page.locator('.aun-menu-btn').click();
  await page.locator('.site-header :is([data-mode-toggle], [data-aun-mode]):visible').click();
  await expect(html).toHaveAttribute('data-mode', 'dark');
  expect(await rootVar(page, PRIMARY)).toBe(DESIGN_FAWANEES.design.vars.dark![PRIMARY]);
  // A dark device with no stored choice: the dark set too
  await page.evaluate(() => localStorage.removeItem('aun_mode'));
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.reload();
  expect(await rootVar(page, PRIMARY)).toBe(DESIGN_FAWANEES.design.vars.dark![PRIMARY]);
  // The body text takes the channel's font; the header keeps the platform's
  const fonts = await page.evaluate(() => ({ body: getComputedStyle(document.body).fontFamily, header: getComputedStyle(document.querySelector('.site-header')!).fontFamily }));
  expect(fonts.body).toMatch(/^Inter/);
  expect(fonts.header).not.toMatch(/^Inter/);
});

test('Dark only: locked, whatever the device or the stored choice; no toggle', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto(at(HOSTS.darkOnly, '/ar/'));
  await page.evaluate(() => localStorage.setItem('aun_mode', 'light'));
  await page.reload();
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-mode', 'dark');
  await expect(html).toHaveAttribute('data-mode-lock', '');
  await expect(html).toHaveAttribute('data-theme', 'nahas');
  await expect(page.getByTestId('theme-toggle')).toHaveCount(0);
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe('dark');
  expect(await rootVar(page, PRIMARY)).toBe(DESIGN_NAHAS.design.vars.dark![PRIMARY]);
  // The viewer's own choice is kept for other sites
  expect(await page.evaluate(() => localStorage.getItem('aun_mode'))).toBe('light');
});

test('Light only on a dark device: light, no toggle', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto(at(HOSTS.lightOnly, '/en/'));
  await expect(page.locator('html')).toHaveAttribute('data-mode', 'light');
  await expect(page.getByTestId('theme-toggle')).toHaveCount(0);
  expect(await rootVar(page, PRIMARY)).toBe(DESIGN_ZUJAJ.design.vars.light![PRIMARY]);
});

test('forced colours drop the channel’s colours; prefers-contrast: more takes the stronger set', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light', forcedColors: 'active' });
  await page.goto(at(HOSTS.designed, '/en/'));
  const own = await rootVar(page, PRIMARY);
  expect(own).not.toBe(DESIGN_FAWANEES.design.vars.light![PRIMARY]);
  await page.emulateMedia({ colorScheme: 'light', forcedColors: 'none', contrast: 'more' });
  expect(await rootVar(page, PRIMARY)).toBe(DESIGN_FAWANEES.design.varsMore.light![PRIMARY]);
});

test('the colours come from a same-origin stylesheet, cached by version', async ({ page, request }) => {
  await page.goto(at(HOSTS.designed, '/en/'));
  const href = await page.locator('link[data-testid="channel-design-css"]').getAttribute('href');
  expect(href).toMatch(/^\/_aun\/channel-design\.css\?v=/);
  const res = await request.get(at(HOSTS.designed, href!));
  expect(res.headers()['content-type']).toContain('text/css');
  expect(res.headers()['cache-control']).toContain('immutable');
  expect(await res.text()).toContain('forced-colors');
});

for (const lang of ['en', 'ar'] as const) {
  test(`${lang}: designed pages pass axe and don’t scroll sideways`, async ({ page }) => {
    await signedIn(page);
    for (const host of [HOSTS.designed, HOSTS.darkOnly, HOSTS.lightOnly]) {
      for (const path of ['', 'videos/', 'about/']) {
        await page.goto(at(host, `/${lang}/${path}`));
        await expect(page.getByTestId('site-account-button')).toBeVisible();
        await noSideways(page);
        const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
        expect(axe.violations.map((v) => `${host}/${path}: ${v.id} ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`)).toEqual([]);
      }
    }
  });
}

test('review frames', async ({ page }, info) => {
  test.skip(!SHOTS, 'SHOTS_DIR not set');
  const dir = `${SHOTS}/sites`;
  mkdirSync(dir, { recursive: true });
  await signedIn(page);
  const frames: [string, string, 'light' | 'dark'][] = [
    ['designed', HOSTS.designed, 'dark'],
    ['designed', HOSTS.designed, 'light'],
    ['dark-only-long', HOSTS.darkOnly, 'light'],
    ['light-only', HOSTS.lightOnly, 'dark'],
    ['own-theme', HOSTS.both, 'dark'],
  ];
  for (const lang of ['en', 'ar'] as const) {
    for (const [name, host, device] of frames) {
      await page.emulateMedia({ colorScheme: device });
      for (const path of ['', 'videos/']) {
        await page.goto(at(host, `/${lang}/${path}`));
        await expect(page.getByTestId('site-account-button')).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        await noSideways(page);
        const label = `site-${name}-${path ? 'videos' : 'home'}-${lang}-${info.project.name}-device-${device}`;
        await page.screenshot({ path: `${dir}/${label}.png` });
      }
    }
  }
});
