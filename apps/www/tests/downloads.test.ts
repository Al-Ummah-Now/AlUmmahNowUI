import { describe, expect, it } from 'vitest';
import {
  detectDownloadOs,
  downloadChannelKey,
  downloadForLabel,
  formatDate,
  formatDownloadSize,
  groupDownloadArtifactsByPlatform,
  groupDownloadsByApp,
  metaSeparator,
  notAvailableForLabel,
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
  it('never infers preview from unsigned status and matches shared-types dot-delimited preview rule', () => {
    const cases: Array<[Partial<PublicDownloadFile>, 'preview' | 'beta' | null]> = [
      [{ platform: 'android', version: '2026.11.11', channel: 'stable', prerelease: false, osSigned: false, kind: 'apk' }, null],
      [{ version: '0.1.0-preview.1', channel: 'stable', prerelease: false }, 'preview'],
      [{ version: '0.1.0-foo.preview.2', channel: 'stable', prerelease: false }, 'preview'],
      [{ version: '1.2.3-preview1', channel: 'stable', prerelease: false }, 'beta'],
      [{ version: '1.2.3-preview1', channel: 'stable', prerelease: true }, 'beta'],
      [{ version: '1.0.0-rc.1', channel: 'stable', prerelease: false }, 'beta'],
      [{ app: 'studio', version: '2026.11.11', channel: 'stable', prerelease: true }, 'preview'],
      [{ version: '1.2.0', channel: 'beta', prerelease: true }, 'beta'],
    ];
    for (const [over, expected] of cases) {
      expect(downloadChannelKey(sample(over)), JSON.stringify(over)).toBe(expected);
    }
  });

  it('uses «،» separator and ٠–٩ digits for Arabic dates and sizes', () => {
    expect(metaSeparator('ar', '·')).toBe('، ');
    expect(formatDate('2026-12-01T10:00:00Z', 'ar')).toMatch(/[٠-٩]+/);
    expect(formatDownloadSize(512_000, 'ar')).toMatch(/[٠-٩]+/);
    expect(downloadForLabel('ar', 'windows', 'ويندوز', 'Download for', 'تنزيل على')).toBe('تنزيل لويندوز');
    expect(downloadForLabel('en', 'macos', 'Mac', 'Download for', 'تنزيل على')).toBe('Download for Mac');
  });

  it('orders apps canonically viewer -> studio -> tools and detects OS from User-Agent', () => {
    const groups = groupDownloadsByApp([
      sample({ app: 'tools' }),
      sample({ app: 'viewer' }),
      sample({ app: 'studio' }),
    ]);
    expect(groups.map((g) => g.app)).toEqual(['viewer', 'studio', 'tools']);

    expect(detectDownloadOs('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('windows');
    expect(detectDownloadOs('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)')).toBe('macos');
    expect(detectDownloadOs('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5)).toBe('ipados');
    expect(detectDownloadOs('Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36')).toBeNull();
    expect(detectDownloadOs('Mozilla/5.0 (Linux; Android 14; Pixel 8)')).toBe('android');
    expect(detectDownloadOs('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)')).toBe('ios');
    expect(detectDownloadOs('Mozilla/5.0 (X11; Linux x86_64)')).toBe('linux');
    expect(detectDownloadOs('CustomBrowser/1.0 (FreeBSD amd64)')).toBeNull();
    expect(notAvailableForLabel('en', 'ios', 'iPhone')).toBe('Not available for iPhone yet');
    expect(notAvailableForLabel('ar', 'ios', 'آيفون')).toBe('غير متاح لآيفون بعد');
    expect(notAvailableForLabel('en', 'ipados', 'iPad')).toBe('Not available for iPad yet');
    expect(notAvailableForLabel('ar', 'ipados', 'آيباد')).toBe('غير متاح لآيباد بعد');

    const byPlatform = groupDownloadArtifactsByPlatform([
      sample({ platform: 'android', kind: 'apk' }),
      sample({ platform: 'windows', kind: 'msi' }),
      sample({ platform: 'windows', kind: 'zip' }),
      sample({ platform: 'macos', kind: 'dmg' }),
    ]);
    expect(byPlatform.map((g) => g.platform)).toEqual(['windows', 'macos', 'android']);
    expect(byPlatform[0]!.files.map((f) => f.kind)).toEqual(['msi', 'zip']);
  });
});
