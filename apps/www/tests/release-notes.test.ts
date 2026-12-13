import { describe, expect, it } from 'vitest';
import {
  arabicChangeCount,
  buildUiReleaseNotes,
  classifyUiPath,
  isValidArabicSentence,
  markReleaseRolledBack,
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
});
