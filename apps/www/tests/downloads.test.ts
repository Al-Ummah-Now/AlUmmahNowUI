import { describe, expect, it } from 'vitest';
import {
  downloadChannelKey,
  formatDownloadMetaLine,
  formatDownloadSize,
  groupDownloadsByApp,
  type PublicDownloadFile,
} from '../src/lib/downloads';

const SHA = 'd'.repeat(64);
const sample = (over: Partial<PublicDownloadFile>): PublicDownloadFile => ({
  app: 'viewer',
  platform: 'windows',
  arch: 'x64',
  version: '0.1.0-preview.1',
  date: '2026-12-01T10:00:00Z',
  size: 42_000_000,
  kind: 'msi',
  sha256: SHA,
  url: 'https://github.com/Al-Ummah-Now/AlUmmahNowDesktop/releases/download/v0.1.0-preview.1/viewer.msi',
  channel: 'stable',
  prerelease: false,
  osSigned: false,
  ...over,
});

describe('www downloads helpers', () => {
  it('never infers preview from unsigned status', () => {
    const androidUnsigned = sample({
      platform: 'android',
      version: '2026.11.11',
      channel: 'stable',
      prerelease: false,
      osSigned: false,
      kind: 'apk',
    });
    expect(downloadChannelKey(androidUnsigned)).toBeNull();

    const winPreview = sample({ version: '0.1.0-preview.1', prerelease: true });
    expect(downloadChannelKey(winPreview)).toBe('preview');

    const studio2026Pre = sample({ app: 'studio', version: '2026.11.11', channel: 'stable', prerelease: true });
    expect(downloadChannelKey(studio2026Pre)).toBe('preview');

    const betaRelease = sample({ version: '1.2.0', channel: 'beta', prerelease: true });
    expect(downloadChannelKey(betaRelease)).toBe('beta');
  });

  it('keeps Arabic version strings verbatim (0-9) while dates and sizes use ٠–٩ and «،» separator', () => {
    const meta = formatDownloadMetaLine(sample({}), 'ar', {
      version: 'الإصدار',
      released: 'تاريخ النشر',
      size: 'الحجم',
    });
    expect(meta).toContain('0.1.0-preview.1');
    expect(meta).not.toContain('٠.١.٠-preview.١');
    expect(meta).not.toContain(', ');
    expect(meta).toContain('، ');
    expect(meta).toMatch(/[٠-٩]+/);
    expect(formatDownloadSize(512_000, 'ar')).toMatch(/[٠-٩]+/);
  });

  it('orders apps canonically viewer -> studio -> tools', () => {
    const groups = groupDownloadsByApp([
      sample({ app: 'tools' }),
      sample({ app: 'viewer' }),
      sample({ app: 'studio' }),
    ]);
    expect(groups.map((g) => g.app)).toEqual(['viewer', 'studio', 'tools']);
  });
});
