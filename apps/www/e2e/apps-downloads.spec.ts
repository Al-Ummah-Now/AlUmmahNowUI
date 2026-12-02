import { expect, test } from '@playwright/test';

test.describe('www Apps downloads page', () => {
  test('footer links to Apps and renders desktop/mobile releases without conflating unsigned with Preview', async ({ page }) => {
    await page.goto('/en/');
    const footerLink = page.getByTestId('footer-apps');
    await expect(footerLink).toBeVisible();
    await footerLink.click();
    await expect(page).toHaveURL(/\/en\/apps\/$/);

    await expect(page.getByTestId('download-channel-viewer-windows-msi')).toHaveText('Preview');
    await expect(page.getByTestId('download-unsigned-viewer-windows-msi')).toContainText('unknown publisher');
    await expect(page.getByTestId('download-channel-viewer-android-apk')).toHaveCount(0);
    await expect(page.getByTestId('download-unsigned-viewer-android-apk')).toHaveCount(0);

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow).toBe(false);
  });

  test('renders Arabic digits ٠–٩ and Arabic comma separator without horizontal overflow', async ({ page }) => {
    await page.goto('/ar/apps/');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    const row = page.getByTestId('download-row-viewer-windows-msi');
    await expect(row).toContainText('٠.١.٠-preview.١');
    await expect(row).toContainText('، ');
    await expect(page.getByTestId('download-unsigned-viewer-windows-msi')).toContainText('ناشر غير معروف');

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow).toBe(false);
  });
});
