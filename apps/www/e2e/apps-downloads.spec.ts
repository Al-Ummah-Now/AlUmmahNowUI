import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { PLAY_VIEWER } from './stub-newsletter';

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

    // Studio only has Linux + Android -> Windows visitor gets quiet unavailable line until switching tab
    await expect(page.getByTestId('desktop-unavailable-studio')).toBeVisible();
    await expect(page.getByTestId('desktop-unavailable-studio')).toHaveText('Not available for Windows yet');
    await page.getByTestId('desktop-tab-studio-linux').click();
    await expect(page.getByTestId('desktop-channel-studio-linux')).toHaveText('Preview');
    await expect(page.getByTestId('desktop-unsigned-studio-linux')).toHaveCount(0);

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow).toBe(false);
  });

  test('detects iPadOS after hydration on Macintosh UA with touch and treats CrOS as unknown', async ({ browser }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'Desktop context override test');

    // iPadOS Safari desktop-mode UA + touch points -> overrides SSR macos to ipados
    const ipadCtx = await browser.newContext({
      viewport: { width: 1024, height: 768 },
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15',
      hasTouch: true,
    });
    await ipadCtx.addInitScript(() => {
      Object.defineProperty(navigator, 'maxTouchPoints', { value: 5 });
    });
    const ipadPage = await ipadCtx.newPage();
    await ipadPage.goto('/en/apps/');
    await expect(ipadPage.getByTestId('desktop-unavailable-viewer')).toBeVisible();
    await expect(ipadPage.getByTestId('desktop-unavailable-viewer')).toHaveText('Not available for iPad yet');
    await expect(ipadPage.getByTestId('desktop-cta-viewer-macos')).toBeHidden();
    await expect(ipadPage.getByTestId('desktop-tab-viewer-macos')).toBeVisible();
    await ipadCtx.close();

    // ChromeOS CrOS UA -> treated as unknown (fallback to Windows first build, not Linux)
    const crosCtx = await browser.newContext({
      viewport: { width: 1366, height: 900 },
      userAgent: 'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
    });
    const crosPage = await crosCtx.newPage();
    await crosPage.goto('/en/apps/');
    await expect(crosPage.getByTestId('desktop-cta-viewer-windows')).toBeVisible();
    await expect(crosPage.getByTestId('desktop-cta-viewer-linux')).toBeHidden();
    await crosCtx.close();
  });

  test('keeps Arabic version strings verbatim (0-9) inside <bdi dir="ltr">, translates universal, and uses ٠–٩ for dates/sizes', async ({ page }, testInfo) => {
    const project = testInfo.project.name;
    await page.goto('/ar/apps/');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');

    if (project === 'desktop') {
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
    } else if (project === 'iphone') {
      await expect(page.getByTestId('mobile-unavailable-viewer')).toBeVisible();
      await expect(page.getByTestId('mobile-unavailable-viewer')).toHaveText('غير متاح لآيفون بعد');
      await expect(page.getByTestId('apps-mobile-view-viewer').getByTestId('mobile-cta-viewer')).toBeHidden();
    } else {
      await expect(page.getByTestId('mobile-store-viewer-googlePlay').filter({ visible: true })).toContainText('احصل عليه من');
      const mobileMore = page.getByTestId('mobile-more-viewer');
      await mobileMore.locator('summary').click();
      const apkItem = page.getByTestId('mobile-file-viewer-android-apk');
      await expect(apkItem).toContainText('شامل');
      expect((await apkItem.innerText()).toLowerCase()).not.toContain('universal');
    }

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow).toBe(false);
  });

  test('phone viewport puts mobile-capable app first with the store on Android or the iPhone unavailable line on iPhone', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/en/apps/');
    const mobileView = page.getByTestId('apps-mobile-view-viewer');

    if (testInfo.project.name === 'iphone') {
      await expect(mobileView.getByTestId('mobile-unavailable-viewer')).toBeVisible();
      await expect(mobileView.getByTestId('mobile-unavailable-viewer')).toHaveText('Not available for iPhone yet');
      await expect(mobileView.getByTestId('mobile-cta-viewer')).toBeHidden();
    } else {
      await expect(mobileView.getByTestId('mobile-store-viewer-googlePlay').filter({ visible: true })).toHaveCount(1);
      // The file stays, under More options
      await expect(mobileView.getByTestId('mobile-cta-viewer')).toHaveCount(0);
      await expect(mobileView.getByTestId('mobile-more-viewer')).toBeVisible();
    }

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow).toBe(false);
  });

  for (const [locale, name] of [['en', 'Get it on Google Play: Al Ummah Now'], ['ar', 'احصل عليه من Google Play: الأمة الآن']] as const) {
    test(`${locale}: the store badge leads to the app's store page, by its name and by keyboard`, async ({ page }, testInfo) => {
      const project = testInfo.project.name;
      await page.goto(`/${locale}/apps/`);
      const link = page.getByRole('link', { name, exact: true });
      await expect(link).toHaveCount(1);
      await expect(link).toHaveAttribute('href', PLAY_VIEWER.url[locale]);

      // Google's rules: the picture as it is, at least 28px high (the file has the badge inside its clear space)
      const picture = await link.locator('img').evaluate(async (img: HTMLImageElement) => {
        await img.decode();
        return { shape: img.width / img.height / (img.naturalWidth / img.naturalHeight), height: img.height * (168 / 250) };
      });
      expect(picture.shape).toBeCloseTo(1, 1);
      expect(picture.height).toBeGreaterThanOrEqual(28);

      // Safari's Tab goes to links only with Option
      const tab = project === 'iphone' ? 'Alt+Tab' : 'Tab';
      await link.focus();
      await page.keyboard.press(`Shift+${tab}`);
      await expect(link).not.toBeFocused();
      await page.keyboard.press(tab);
      await expect(link).toBeFocused();
      await page.locator('h1').click();

      for (const mode of ['light', 'dark'] as const) {
        // Colours are measured once the change has finished fading in
        await page.evaluate(async (m) => {
          document.documentElement.dataset.mode = m;
          await Promise.allSettled(document.getAnimations().filter((a) => a instanceof CSSTransition).map((a) => a.finished));
        }, mode);
        const { violations } = await new AxeBuilder({ page }).include('[data-testid="apps-download-page"]').analyze();
        expect(violations.map((v) => v.id), mode).toEqual([]);
        if (process.env.STORE_SHOTS) await page.screenshot({ path: `${process.env.STORE_SHOTS}/www-apps-${locale}-${mode}-${project}.png` });
      }
      expect((await page.locator('script[type="application/ld+json"]').allTextContents()).join()).toContain('MobileApplication');
    });
  }

  test('a system tab with the store in it does not show the badge twice', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'Desktop spotlight view test');
    await page.goto('/en/apps/');
    const badge = page.getByTestId('desktop-store-viewer-googlePlay').filter({ visible: true });
    await expect(badge).toHaveCount(1);
    await page.getByTestId('desktop-tab-viewer-android').click();
    await expect(page.getByTestId('desktop-spotlight-viewer-android').getByRole('link', { name: /Google Play/ })).toBeVisible();
    await expect(badge).toHaveCount(1);
    await page.getByTestId('desktop-tab-viewer-windows').click();
    await expect(badge).toHaveCount(1);
  });
});
