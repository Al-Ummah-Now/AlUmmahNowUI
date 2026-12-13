import { describe, expect, it } from 'vitest';
import { isUiProductPath, validatePrReleaseNote } from '../scripts/release/check-pr-release-note.ts';
import {
  arabicChangeCount,
  buildUiReleaseNotes,
  classifyUiPath,
  highlightFromPull,
  isValidArabicSentence,
  markReleaseRolledBack,
  parseReleaseNoteLines,
  renderReleaseMarkdown,
} from '../scripts/release/release-notes.ts';

describe('AlUmmahNowUI release notes generator (AUN-RELEASE-NOTES §1)', () => {
  it('includes apps/www and packages changes and ignores apps/sites and apps/dev', () => {
    expect(classifyUiPath('apps/www/src/pages/[locale]/index.astro')).toEqual([{ product: 'www', area: 'www' }]);
    expect(classifyUiPath('packages/render/src/format.ts')).toEqual([{ product: 'www', area: 'packages/render' }]);
    expect(classifyUiPath('apps/sites/src/worker.ts')).toEqual([]);
    expect(classifyUiPath('apps/dev/src/pages/index.astro')).toEqual([]);
  });

  it('builds schema v1 notes for product www with EN and AR summaries, redacting security PRs', () => {
    const notes = buildUiReleaseNotes({
      tag: 'v2026.12.12',
      previousTag: 'v2026.12.10',
      publishedAt: '2026-12-12T20:00:00Z',
      pulls: [
        {
          number: 210,
          title: 'feat(www): add reload prompt for new versions (#210)',
          body: 'Release note (en): Visitors see a reload bar when a new site version is live.\nRelease note (ar): يظهر للزوار شريط إعادة تحميل عند نشر إصدار جديد للموقع.',
          files: ['apps/www/src/scripts/version-prompt.ts'],
        },
        {
          number: 211,
          title: 'feat(dev): tweak dev site footer',
          body: '',
          files: ['apps/dev/src/pages/index.astro'],
        },
        {
          number: 212,
          title: 'sec(www): tighten cookie check',
          body: 'Exploit details...',
          files: ['apps/www/src/lib/auth.ts'],
          labels: ['security'],
        },
      ],
      deployed: [{ worker: 'al-ummah-now-www', version: 'ver-www-12', app: 'www' }],
    });

    expect(notes.schema).toBe(1);
    expect(notes.repo).toBe('AlUmmahNowUI');
    expect(notes.products.length).toBe(1);
    const www = notes.products[0]!;
    expect(www.product).toBe('www');
    expect(www.technical.map((t) => t.pr)).toEqual([210, 212]);
    expect(www.highlights[0]).toEqual({
      en: 'Visitors see a reload bar when a new site version is live.',
      ar: 'يظهر للزوار شريط إعادة تحميل عند نشر إصدار جديد للموقع.',
      kind: 'new',
    });
    expect(www.highlights[1]).toEqual({ en: 'Security fix', ar: 'إصلاح أمني', kind: 'security' });
    expect(JSON.stringify(notes)).not.toContain('Exploit details');
    expect(JSON.stringify(notes)).not.toContain('cookie check');
  });

  it('enforces Arabic rules and proper Arabic plurals', () => {
    expect(isValidArabicSentence('تحديث عرض المرئيات في الصفحة الرئيسية.')).toBe(true);
    expect(isValidArabicSentence('تحديث www 2')).toBe(false);
    expect(isValidArabicSentence('تحديث فيديو')).toBe(false);
    expect(isValidArabicSentence('تحديث · إصلاح')).toBe(false);
    expect(arabicChangeCount(1)).toBe('تغيير واحد');
    expect(arabicChangeCount(2)).toBe('تغييران');
    expect(arabicChangeCount(4)).toBe('٤ تغييرات');
    expect(arabicChangeCount(12)).toBe('١٢ تغييرًا');
    expect(arabicChangeCount(100)).toBe('١٠٠ تغيير');
  });

  it('marks rollback and renders readable markdown', () => {
    const base = buildUiReleaseNotes({
      tag: 'v2026.12.12',
      previousTag: 'v2026.12.10',
      publishedAt: '2026-12-12T20:00:00Z',
      pulls: [{ number: 210, title: 'feat(www): reload bar', body: '', files: ['apps/www/src/worker.ts'] }],
      deployed: [{ worker: 'al-ummah-now-www', version: 'ver-1', app: 'www' }],
    });
    const rolled = markReleaseRolledBack(base, {
      at: '2026-12-12T20:45:00Z',
      reason: 'layout regression',
      runUrl: 'https://github.com/Al-Ummah-Now/AlUmmahNowUI/actions/runs/555',
    });
    expect(rolled.status).toBe('rolled-back');
    const md = renderReleaseMarkdown(rolled);
    expect(md).toContain('**Rolled back**');
    expect(md).toContain('layout regression');
    expect(md).toContain('[Rollback run](https://github.com/Al-Ummah-Now/AlUmmahNowUI/actions/runs/555)');
  });

  it('skips Release note: none and Dependabot PRs, prefers feat notes, and omits generic filler when real notes exist', () => {
    const notes = buildUiReleaseNotes({
      tag: 'v2026.12.14',
      previousTag: 'v2026.12.12',
      publishedAt: '2026-12-14T12:00:00Z',
      pulls: [
        {
          number: 220,
          title: 'chore(deps): bump astro',
          body: '',
          author: 'dependabot[bot]',
          files: ['package-lock.json'],
        },
        {
          number: 221,
          title: 'refactor(www): clean helper',
          body: 'Release note: none',
          files: ['apps/www/src/lib/edge.ts'],
        },
        {
          number: 222,
          title: 'fix(www): align footer links',
          body: 'Release note: Fixed footer link alignment on phones.\nRelease note (ar): إصلاح محاذاة روابط التذييل على الهواتف.',
          files: ['apps/www/src/styles/global.css'],
        },
        {
          number: 223,
          title: 'feat(www): add reload prompt',
          body: 'Release note: Visitors see a reload bar when a new version is live.\nRelease note (ar): يظهر للزوار شريط إعادة تحميل عند نشر إصدار جديد.',
          files: ['apps/www/src/scripts/version-prompt.ts'],
        },
        {
          number: 224,
          title: 'chore(www): uncurated tweak',
          body: '',
          files: ['apps/www/src/worker.ts'],
        },
      ],
      deployed: [],
    });

    const www = notes.products[0]!;
    expect(www.highlights).toEqual([
      {
        en: 'Visitors see a reload bar when a new version is live.',
        ar: 'يظهر للزوار شريط إعادة تحميل عند نشر إصدار جديد.',
        kind: 'new',
      },
      {
        en: 'Fixed footer link alignment on phones.',
        ar: 'إصلاح محاذاة روابط التذييل على الهواتف.',
        kind: 'fixed',
      },
    ]);
    expect(www.summary.en.startsWith('Visitors see a reload bar when a new version is live.')).toBe(true);
    expect(www.summary.ar.startsWith('يظهر للزوار شريط إعادة تحميل عند نشر إصدار جديد.')).toBe(true);
    expect(www.summary.ar).not.toContain('يتضمن هذا التحديث تحسينات.');
    expect(highlightFromPull({ number: 225, title: 'chore: internal', body: 'Release note: none', files: ['apps/www/src/worker.ts'] })).toBeNull();
    expect(parseReleaseNoteLines('<!-- Release note: none -->\nRelease note: Real note.\nRelease note (ar): ملاحظة حقيقية.')).toEqual({
      kind: 'note',
      en: 'Real note.',
      ar: 'ملاحظة حقيقية.',
    });
  });

  it('validates PR body release-note enforcement rules (AUN-928)', () => {
    expect(isUiProductPath('apps/www/src/worker.ts')).toBe(true);
    expect(isUiProductPath('packages/render/src/format.ts')).toBe(true);
    expect(isUiProductPath('docs/SECURITY.md')).toBe(false);
    expect(isUiProductPath('.github/workflows/ci.yml')).toBe(false);
    expect(isUiProductPath('apps/www/tests/release-notes.test.ts')).toBe(false);

    expect(validatePrReleaseNote({ author: 'dependabot[bot]', body: '', files: ['package-lock.json'] })).toEqual({
      ok: true,
      mode: 'dependabot',
      errors: [],
    });

    expect(validatePrReleaseNote({ author: 'meywd', body: 'Docs only', files: ['README.md'] })).toEqual({
      ok: true,
      mode: 'non-product',
      errors: [],
    });

    expect(validatePrReleaseNote({ author: 'meywd', body: 'Release note: none', files: ['apps/www/src/worker.ts'] })).toEqual({
      ok: true,
      mode: 'none',
      errors: [],
    });

    expect(
      validatePrReleaseNote({
        author: 'meywd',
        body: 'Release note: Improved mobile navigation speed.\nRelease note (ar): تحسين سرعة التنقل على الهواتف.',
        files: ['apps/www/src/styles/global.css'],
      }),
    ).toEqual({ ok: true, mode: 'note', errors: [] });

    expect(
      validatePrReleaseNote({
        author: 'meywd',
        body: '<!-- Release note: none -->\nChanged CSS',
        files: ['apps/www/src/styles/global.css'],
      }).ok,
    ).toBe(false);

    expect(
      validatePrReleaseNote({
        author: 'meywd',
        body: 'Release note: Improved videos.\nRelease note (ar): تحسين فيديو 2 في www.',
        files: ['apps/www/src/styles/global.css'],
      }).ok,
    ).toBe(false);
  });
});
