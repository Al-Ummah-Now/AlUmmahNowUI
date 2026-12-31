import { expect, test } from '@playwright/test';
import { ADMIN_API_URL, LOCALES } from './env';

for (const locale of LOCALES) {
  test(`${locale}: Apps footer and route follow public feature availability`, async ({ page, request }) => {
    const features = await request.get(`${ADMIN_API_URL}/public/features`);
    expect(features.ok(), 'public features API should respond successfully').toBe(true);
    const { appDownloads, stores = [] } = (await features.json()) as { appDownloads?: boolean; stores?: unknown[] };
    // Older admin API deployments omit appDownloads. The Worker treats an absent flag as off.
    expect([undefined, true, false]).toContain(appDownloads);

    const home = await page.goto(`/${locale}/`);
    expect(home?.status()).toBe(200);
    const footerLink = page.getByTestId('footer-apps');
    const appsPath = `/${locale}/apps/`;

    if (appDownloads === true || stores.length > 0) {
      await expect(footerLink).toBeVisible();
      await expect(footerLink).toHaveAttribute('href', appsPath);
      const apps = await page.goto(appsPath);
      expect(apps?.status()).toBe(200);
      await expect(page.getByTestId('apps-download-page')).toBeVisible();
    } else {
      await expect(footerLink).toHaveCount(0);
      const apps = await page.goto(appsPath);
      expect(apps?.status()).toBe(404);
    }
  });
}
