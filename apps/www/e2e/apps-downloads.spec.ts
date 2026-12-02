import { expect, test } from '@playwright/test';

test.describe('www Apps downloads page', () => {
  test('footer links to Apps and renders desktop/mobile releases without conflating unsigned with Preview', async ({ page }) => {
    await page.goto('/en/');
    const footerLink = page.getByTestId('footer-apps');
    await expect(footerLink).toBeVisible();
    await footerLink.click();
    await expect(page).toHaveURL(/\/en\/apps\/$/);

    await expect(page.getByTestId('apps-card-desktop-studio')).toHaveAttribute('id', 'desktop-studio');
    await expect(page.getByTestId('download-channel-viewer-windows-msi')).toHaveText('Preview');
    await expect(page.getByTestId('download-unsigned-viewer-windows-msi')).toContainText('unknown publisher');
    await expect(page.getByTestId('download-channel-studio-linux-deb')).toHaveText('Preview');
    await expect(page.getByTestId('download-unsigned-studio-linux-deb')).toHaveCount(0);
    await expect(page.getByTestId('download-channel-viewer-android-apk')).toHaveCount(0);
    await expect(page.getByTestId('download-unsigned-viewer-android-apk')).toHaveCount(0);

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow).toBe(false);
  });

  test('keeps Arabic version strings verbatim (0-9) inside <bdi dir="ltr">, translates universal, and uses ٠–٩ for dates/sizes', async ({ page }) => {
    await page.goto('/ar/apps/');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    const row = page.getByTestId('download-row-viewer-windows-msi');
    await expect(row).toContainText('0.1.0-preview.1');
    const text = await row.innerText();
    expect(text).not.toContain('٠.١.٠-preview.١');
    expect(text).toContain('، ');
    expect(text).toMatch(/[٠-٩]+/);
    const metaText = await page.getByTestId('download-meta-viewer-windows-msi').innerText();
    expect(metaText).not.toContain(', ');
    expect(metaText).toContain('0.1.0-preview.1، ');
    await expect(page.getByTestId('download-unsigned-viewer-windows-msi')).toContainText('ناشر غير معروف');

    const apkRow = page.getByTestId('download-row-viewer-android-apk');
    await expect(apkRow).toContainText('2026.11.11');
    await expect(apkRow).toContainText('شامل');
    expect((await apkRow.innerText()).toLowerCase()).not.toContain('universal');

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow).toBe(false);
  });
});
