import { describe, expect, it } from 'vitest';
import {
  downloadChannelKey,
  formatDate,
  formatDownloadSize,
  groupDownloadsByApp,
  metaSeparator,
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
