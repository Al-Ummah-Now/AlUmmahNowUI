import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { beforeAll, describe, expect, it } from 'vitest';
import Footer from '../src/components/Footer.astro';
import PageArticle from '../src/components/PageArticle.astro';
import { GET as privacyRedirect } from '../src/pages/privacy';
import { GET as termsRedirect } from '../src/pages/terms';
import { GET as deleteAccountRedirect } from '../src/pages/[locale]/delete-account';
import { deleteAccountUrl } from '../src/lib/delete-account';
import { builtinContent } from '../src/content/fallback';
import { renderMarkdown } from '../src/lib/markdown';
import { buildSitemap } from '../src/lib/sitemap';
import { config } from '../src/lib/env';
import { FEATURES_HEADER } from '../src/lib/features';

let container: AstroContainer;
beforeAll(async () => {
  container = await AstroContainer.create();
});

const cfg = config({ APP_ENV: 'qa', SITE_URL: 'https://www.qa.alummahnow.net' });

describe('Privacy Policy and Terms of Service pages (AlUmmahNow#1929)', () => {
  for (const locale of ['en', 'ar'] as const) {
    for (const slug of ['privacy', 'terms'] as const) {
      it(`${locale}/${slug}: renders as frosted-glass sections with one h1 and links to contact`, async () => {
        const page = builtinContent(locale).pages[slug];
        expect(page).toBeDefined();
        const html = renderMarkdown(page!.body, { renderVideo: () => '' });
        const rendered = await container.renderToString(PageArticle, {
          props: { page: page!, html, cmsOrigin: 'https://cms.qa.alummahnow.net', built: null, locale, cfg },
        });
        expect([...rendered.matchAll(/<h1\b[^>]*>(.*?)<\/h1>/g)].map((match) => match[1])).toEqual([page!.title]);
        expect(rendered).toContain('data-testid="page-sections"');
        expect(rendered).toContain('class="pb-glass-stack"');
        const sections = rendered.match(/class="pb-glass pb-glass-box prose"/g) ?? [];
        expect(sections.length).toBeGreaterThanOrEqual(5);
        expect(rendered).toContain(`href="/${locale}/contact/"`);
      });
    }
  }

  it.each([
    ['en', 'Desktop crash reports', 'Reports contain no account identifier', 'deletes pending crash reports', 'No remote crash logs'],
    ['ar', 'تقارير أعطال سطح المكتب', 'لا تتضمن التقارير معرّف حسابك', 'حذف تقارير الأعطال المعلّقة', 'لا إرسال لسجلات الأعطال'],
  ] as const)('%s built-in Privacy Policy discloses crash reporting and opt-out deletion', (locale, title, account, deletion, obsolete) => {
    const body = builtinContent(locale).pages.privacy!.body;
    expect(body).toContain(title);
    expect(body).toContain(account);
    expect(body).toContain(deletion);
    expect(body).not.toContain(obsolete);
  });

  it.each([
    ['en', '## Ads and sponsorships', ['Our own team reviews and places each one', 'says who the sponsor is'], ['we do not choose ads from your watch history, activity, or profile', 'no outside ad networks, advertising SDKs, advertising ID, or cross-app tracking', 'We share only these totals', 'we will update this policy first'], ['does not mean that we endorse the sponsor', 'The creator whose video it appears beside has not endorsed it either', 'Sponsors do not decide what we publish or how we moderate']],
    ['ar', '## الإعلانات والرعايات', ['يراجع فريقنا كل إعلان وينشره بنفسه', 'ونذكر الجهة الراعية'], ['لا نختار الإعلانات بناءً على سجل مشاهدتك ولا نشاطك ولا ملفك الشخصي', 'لا نستخدم شبكات إعلانية خارجية ولا حزم إعلانات ولا معرّف الإعلانات', 'إلا هذه الأعداد الإجمالية', 'فسنحدّث هذه السياسة أولًا'], ['لا يعني ظهور إعلان أننا نزكّي الجهة الراعية', 'ولا أن صانع المحتوى الذي يظهر الإعلان بجانب مرئياته يزكّيها', 'ولا تقرّر الجهات الراعية ما ننشره']],
  ] as const)('%s: Privacy and Terms say how ads and sponsorships work', (locale, heading, both, privacyOnly, termsOnly) => {
    const section = (slug: string) => builtinContent(locale).pages[slug]!.body.split(`${heading}\n`)[1]?.split('\n## ')[0];
    for (const text of [...both, ...privacyOnly]) expect(section('privacy')).toContain(text);
    for (const text of [...both, ...termsOnly]) expect(section('terms')).toContain(text);
  });

  // "Report this ad" (AlUmmahNow docs/features/ads.md): what a report keeps; no ads for our own other apps
  it.each([
    ['en', ['from the menu on the ad itself', 'sent without your account, even when you are signed in', 'which ad you reported, the reason, where the ad appeared, and any note you write'], 'we may stop the ad', '## Reporting content without an account'],
    ['ar', ['من قائمة الإعلان نفسه', 'دون حسابك، حتى إن كنت قد سجّلت الدخول', 'الإعلان الذي أبلغت عنه والسبب ومكان ظهور الإعلان وأي ملاحظة تكتبها'], 'وقد نوقف الإعلان', '## الإبلاغ عن محتوى دون حساب'],
  ] as const)('%s: Privacy and Terms say how to report an ad and what is kept', (locale, privacy, terms, named) => {
    const { privacy: p, terms: t } = builtinContent(locale).pages;
    for (const text of privacy) expect(p!.body).toContain(text);
    expect(p!.body).toContain(named);
    expect(t!.body).toContain(terms);
    for (const page of [p, t]) expect(page!.body).not.toMatch(/our own other apps|لتطبيقاتنا وخدماتنا الأخرى/);
  });

  // The periods of AlUmmahNow apps/api-videos/src/lib/privacy/retention.ts
  it.each([
    ['en', ['from your watch history 18 months after you last watched it', 'for 13 months, with user IDs replaced by codes', 'after 30 days']],
    ['ar', ['من سجل مشاهدتك بعد ١٨ شهرًا من آخر مشاهدة لها', 'لمدة ١٣ شهرًا، ونضع فيه رموزًا بدل معرّفات المستخدمين', 'بعد ٣٠ يومًا']],
  ] as const)('%s: Privacy says how long watch history and the activity archive are kept', (locale, periods) => {
    for (const text of periods) expect(builtinContent(locale).pages.privacy!.body).toContain(text);
  });

  it('Privacy does not say the viewer apps collect nothing, or that community activity is on the web only', () => {
    expect(builtinContent('en').pages.privacy!.body).not.toMatch(/do not collect personal data|Community activity \(on the web\)|No sensitive device permissions/);
    expect(builtinContent('ar').pages.privacy!.body).not.toMatch(/ولا تجمع بيانات شخصية|نشاط المجتمع \(على الويب\)|لا أذونات حسّاسة/);
  });

  it('Arabic legal copy uses Eastern Arabic digits, Arabic commas, and «مرئي/مرئيات»', () => {
    const ar = builtinContent('ar').pages;
    for (const slug of ['privacy', 'terms'] as const) {
      const text = [ar[slug]!.title, ar[slug]!.summary ?? '', ar[slug]!.body].join('\n');
      const visible = text.replace(/https?:\/\/\S+/g, '').replace(/\(\/[^)]+\)/g, '');
      expect(visible, `${slug}: no ASCII digits in Arabic copy`).not.toMatch(/[0-9]/);
      expect(visible, `${slug}: uses Eastern Arabic digits`).toMatch(/[٠-٩]/);
      expect(visible, `${slug}: no thousands separator «٬»`).not.toContain('٬');
      expect(visible, `${slug}: never «فيديو»`).not.toContain('فيديو');
      expect(visible, `${slug}: no English comma`).not.toContain(',');
    }
  });

  it('deleted accounts and videos are purged after 30 days, never "within" (the cleanup starts then)', () => {
    for (const [locale, after, within] of [['en', 'after 30 days', /within (30|thirty) days/i], ['ar', 'بعد ٣٠ يومًا', /خلال ٣٠/]] as const) {
      for (const slug of ['privacy', 'terms'] as const) {
        const body = builtinContent(locale).pages[slug]!.body;
        expect(body, `${locale}/${slug}`).toContain(after);
        expect(body, `${locale}/${slug}`).not.toMatch(within);
      }
    }
  });

  it('Privacy does not say that sessions end the moment an account is deleted', () => {
    expect(builtinContent('en').pages.privacy!.body).toContain('active sessions on other devices end shortly afterward');
    expect(builtinContent('ar').pages.privacy!.body).toContain('وتنتهي الجلسات النشطة على الأجهزة الأخرى بعد ذلك بوقت قصير');
    expect(builtinContent('en').pages.privacy!.body).not.toMatch(/signs you out of all active sessions immediately/);
    expect(builtinContent('ar').pages.privacy!.body).not.toContain('تسجيل الخروج من جميع الجلسات النشطة فورًا');
  });

  it.each([
    ['en', 'Reporting content without an account', 'daily keyed hashes (HMACs)', 'IPv6 network prefixes (/64 and /48)', 'do not store your raw IP address with the report', 'does not ask for your name or email address', 'counters within two days', 'at least one year, or longer while a case is open or when required by law'],
    ['ar', 'الإبلاغ عن محتوى دون حساب', 'قيم تجزئة بمفتاح (HMAC) تتغيّر يوميًا', 'بطولي ٦٤ و٤٨ بتًا', 'لا نحفظ عنوان IP بصورته الأصلية مع البلاغ', 'لا يطلب النموذج اسمك أو عنوان بريدك الإلكتروني', 'العدّادات خلال يومين', 'سنة واحدة على الأقل، أو لمدة أطول ما دامت القضية مفتوحة أو إذا اقتضى القانون ذلك'],
  ] as const)('%s Privacy explains guest network hashing and child-safety preservation', (locale, heading, hash, prefix, ip, contact, counters, retention) => {
    const body = builtinContent(locale).pages.privacy!.body;
    const guestSection = body.split(`## ${heading}\n`)[1]?.split('\n## ')[0];
    for (const text of [hash, prefix, ip, contact, counters]) expect(guestSection).toContain(text);
    expect(body).toContain(retention);
  });

  it('account deletion is self-service on the account page, with Contact us as the other way, and promises no time for stored files', () => {
    for (const [locale, link, contact, files, not] of [
      ['en', '](/en/delete-account/)', '](/en/contact/)', 'Stored copies of video and image files are not removed at the same moment and can remain afterward.', /for a time|process your request/i],
      ['ar', '](/ar/delete-account/)', '](/ar/contact/)', 'ولا تُزال النسخ المخزّنة من ملفات المرئيات والصور في اللحظة نفسها، وقد تبقى بعد ذلك.', /معالجة طلب|في التخزين مدة/],
    ] as const) {
      for (const slug of ['privacy', 'terms'] as const) {
        const body = builtinContent(locale).pages[slug]!.body;
        for (const text of [link, contact, files]) expect(body, `${locale}/${slug}`).toContain(text);
        expect(body, `${locale}/${slug}`).not.toMatch(not);
      }
    }
  });

  it('/{locale}/delete-account goes to this environment\'s account page in the same language', () => {
    const go = (locale: string) => deleteAccountRedirect({ params: { locale }, locals: {} } as never) as Response;
    for (const [locale, query] of [['en', ''], ['ar', '?lang=ar']] as const) {
      expect(deleteAccountUrl('https://profile.example', locale)).toBe(`https://profile.example/delete-account${query}`);
      const res = go(locale);
      expect(res.status).toBe(302);
      expect(res.headers.get('Location')).toBe(`${config({}).profileUrl}/delete-account${query}`);
    }
    expect(go('fr').status).toBe(404);
  });

  it('neither page mentions internal budget or cap figures', () => {
    for (const locale of ['en', 'ar'] as const) {
      const pages = builtinContent(locale).pages;
      for (const slug of ['privacy', 'terms'] as const) {
        const text = `${pages[slug]!.title}\n${pages[slug]!.summary}\n${pages[slug]!.body}`;
        expect(text).not.toMatch(/\$\d|\/month|budget|ميزانية/i);
      }
    }
  });

  it('bare /privacy and /terms redirect to the negotiated locale with Vary headers', () => {
    const enPriv = privacyRedirect({ request: new Request('https://www.alummahnow.net/privacy') } as never) as Response;
    expect(enPriv.status).toBe(302);
    expect(enPriv.headers.get('Location')).toBe('/en/privacy/');
    expect(enPriv.headers.get('Vary')).toBe('Cookie, Accept-Language');

    const arPriv = privacyRedirect({
      request: new Request('https://www.alummahnow.net/privacy?ref=app', { headers: { 'Accept-Language': 'ar-EG,ar;q=0.9' } }),
    } as never) as Response;
    expect(arPriv.status).toBe(302);
    expect(arPriv.headers.get('Location')).toBe('/ar/privacy/?ref=app');

    const arTerms = termsRedirect({
      request: new Request('https://www.alummahnow.net/terms', { headers: { Cookie: 'aun_locale=ar' } }),
    } as never) as Response;
    expect(arTerms.status).toBe(302);
    expect(arTerms.headers.get('Location')).toBe('/ar/terms/');
  });

  it('footer links to Privacy Policy and Terms of Service in both locales without duplicates', async () => {
    for (const locale of ['en', 'ar'] as const) {
      const req = new Request(`https://www.qa.alummahnow.net/${locale}/`, { headers: { [FEATURES_HEADER]: 'n0' } });
      const html = await container.renderToString(Footer, {
        props: { locale, nav: [], settings: null, videosWebUrl: 'https://videos.qa.alummahnow.net' },
        request: req,
      });
      expect(html).toContain(`href="/${locale}/privacy/"`);
      expect(html).toContain(`href="/${locale}/terms/"`);
      expect(html).toContain('data-testid="footer-privacy"');
      expect(html).toContain('data-testid="footer-terms"');

      // When CMS nav already supplies Privacy/Terms, do not emit duplicates
      const dedup = await container.renderToString(Footer, {
        props: {
          locale,
          nav: [
            { label: 'Privacy', url: '/privacy/' },
            { label: 'Terms', url: '/terms/' },
          ],
          settings: null,
          videosWebUrl: 'https://videos.qa.alummahnow.net',
        },
        request: req,
      });
      expect(dedup.match(new RegExp(`href="/${locale}/privacy/"`, 'g'))).toHaveLength(1);
      expect(dedup.match(new RegExp(`href="/${locale}/terms/"`, 'g'))).toHaveLength(1);
    }
  });

  it('sitemap lists /en/privacy/, /ar/privacy/, /en/terms/, /ar/terms/ once each', () => {
    const site = 'https://www.alummahnow.net';
    const xml = buildSitemap(site, [], []);
    expect(xml).toContain(`<loc>${site}/en/privacy/</loc>`);
    expect(xml).toContain(`<loc>${site}/ar/privacy/</loc>`);
    expect(xml).toContain(`<loc>${site}/en/terms/</loc>`);
    expect(xml).toContain(`<loc>${site}/ar/terms/</loc>`);

    const withCms = buildSitemap(
      site,
      [
        { type: 'page', locale: 'en', slug: 'privacy', updated_at: '2026-11-25T00:00:00Z', translation_key: 'k-priv' },
        { type: 'page', locale: 'ar', slug: 'privacy', updated_at: '2026-11-25T00:00:00Z', translation_key: 'k-priv' },
      ],
      [],
    );
    expect(withCms.match(/<loc>https:\/\/www\.alummahnow\.net\/en\/privacy\/<\/loc>/g)).toHaveLength(1);
    expect(withCms.match(/<loc>https:\/\/www\.alummahnow\.net\/ar\/privacy\/<\/loc>/g)).toHaveLength(1);
  });
});
