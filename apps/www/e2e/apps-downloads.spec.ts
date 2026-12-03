import { expect, test } from '@playwright/test';

test.describe('www Apps downloads page', () => {
  test('footer links to Apps, renders OS spotlight with inline SVG icon, switches Other platforms, and expands More options', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'Desktop spotlight view test');
    await page.goto('/en/');
    const footerLink = page.getByTestId('footer-apps');
    await expect(footerLink).toBeVisible();
    await footerLink.click();
    await expect(page).toHaveURL(/\/en\/apps\/$/);

    await expect(page.getByTestId('apps-desktop-view-studio')).toHaveAttribute('id', 'desktop-studio');

    // Primary spotlight on desktop defaults cleanly and carries an inline OS icon
    const winCta = page.getByTestId('desktop-cta-viewer-windows');
    await expect(winCta).toBeVisible();
    await expect(winCta).toContainText('Download for Windows');
    await expect(winCta.locator('svg')).toHaveCount(1);

    await expect(page.getByTestId('desktop-channel-viewer-windows')).toHaveText('Preview');
    await expect(page.getByTestId('desktop-unsigned-viewer-windows')).toContainText('unknown publisher');

    // More options disclosure keeps MSI before ZIP + truncated SHA-256 with Copy action inside spotlight width
    const spotlight = page.getByTestId('apps-desktop-view-viewer').locator('.apps-spotlight');
    const box = await spotlight.boundingBox();
    expect(box?.width ?? 999).toBeLessThanOrEqual(450);

    const more = page.getByTestId('desktop-more-viewer-windows');
    await more.locator('summary').click();
    const msiItem = page.getByTestId('desktop-file-viewer-windows-msi');
    await expect(msiItem).toBeVisible();
    await expect(msiItem).toContainText('MSI installer');
    await expect(page.getByTestId('desktop-file-viewer-windows-zip')).toContainText('ZIP archive');

    const copyBtn = page.getByTestId('desktop-copy-viewer-windows-msi');
    await expect(copyBtn).toHaveText('Copy');
    await copyBtn.click();
    await expect(copyBtn).toHaveText('Copied');
    const expandedBox = await spotlight.boundingBox();
    expect(expandedBox?.width ?? 999).toBeLessThanOrEqual(450);

    // Switch Other platforms tab -> Mac
    const macTab = page.getByTestId('desktop-tab-viewer-macos');
    await expect(macTab).toBeVisible();
    await macTab.click();
    await expect(page.getByTestId('desktop-cta-viewer-macos')).toBeVisible();
    await expect(page.getByTestId('desktop-cta-viewer-macos')).toContainText('Download for Mac');
    await expect(page.getByTestId('desktop-cta-viewer-windows')).toBeHidden();

    // Linux deb signed -> Preview pill without unsigned note
    await expect(page.getByTestId('desktop-channel-studio-linux')).toHaveText('Preview');
    await expect(page.getByTestId('desktop-unsigned-studio-linux')).toHaveCount(0);

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow).toBe(false);
  });

  test('keeps Arabic version strings verbatim (0-9) inside <bdi dir="ltr">, translates universal, and uses ٠–٩ for dates/sizes', async ({ page }, testInfo) => {
    const isDesktop = testInfo.project.name === 'desktop';
    await page.goto('/ar/apps/');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');

    if (isDesktop) {
      await expect(page.getByTestId('desktop-cta-viewer-windows')).toContainText('تنزيل لويندوز');
      const meta = page.getByTestId('desktop-meta-viewer-windows');
      await expect(meta).toContainText('0.1.0-preview.1');
      const metaText = await meta.innerText();
      expect(metaText).not.toContain('٠.١.٠-preview.١');
      expect(metaText).not.toContain(', ');
      expect(metaText).toContain('0.1.0-preview.1، ');
      expect(metaText).toMatch(/[٠-٩]+/);
      await expect(page.getByTestId('desktop-unsigned-viewer-windows')).toContainText('ناشر غير معروف');

      // Expand Android in Other platforms on desktop to inspect Arabic APK item ('شامل')
      await page.getByTestId('desktop-tab-viewer-android').click();
      const androidMore = page.getByTestId('desktop-more-viewer-android');
      await androidMore.locator('summary').click();
      const apkItem = page.getByTestId('desktop-file-viewer-android-apk');
      await expect(apkItem).toContainText('شامل');
      expect((await apkItem.innerText()).toLowerCase()).not.toContain('universal');
    } else {
      await expect(page.getByTestId('mobile-cta-viewer')).toContainText('تنزيل لأندرويد');
      const mobileMore = page.getByTestId('mobile-more-viewer');
      await mobileMore.locator('summary').click();
      const apkItem = page.getByTestId('mobile-file-viewer-android-apk');
      await expect(apkItem).toContainText('شامل');
      expect((await apkItem.innerText()).toLowerCase()).not.toContain('universal');
    }

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow).toBe(false);
  });

  test('phone viewport puts mobile-capable app first with single Android CTA and compact desktop installers list', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/en/apps/');
    await expect(page.getByTestId('mobile-cta-viewer')).toBeVisible();
    await expect(page.getByTestId('mobile-cta-viewer')).toContainText('Download for Android');
    await expect(page.getByTestId('mobile-channel-viewer')).toHaveCount(0);
    await expect(page.getByTestId('mobile-unsigned-viewer')).toHaveCount(0);

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow).toBe(false);
  });
});
