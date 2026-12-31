import { formatDate, formatNumber, metaSeparator } from '../../../../packages/render/src/format';
export { formatDate, metaSeparator };
import type { Config } from './env';
import type { Locale } from './locale';

export type PublicDownloadApp = 'viewer' | 'studio' | 'tools';

export interface PublicDownloadFile {
  app: PublicDownloadApp;
  platform: string;
  arch: string;
  version: string;
  date: string;
  size: number;
  kind: string;
  sha256: string;
  url: string;
  channel: 'stable' | 'beta';
  prerelease: boolean;
  osSigned: boolean;
}

export interface PublicDownloadsData {
  status: 'ok' | 'off' | 'error';
  files: PublicDownloadFile[];
  updatedAt: string | null;
}

const DESKTOP_PLATFORMS = new Set(['windows', 'macos', 'linux']);
const MOBILE_PLATFORMS = new Set(['android', 'ios', 'ipados']);
const APP_ORDER: readonly PublicDownloadApp[] = ['viewer', 'studio', 'tools'];
const PLATFORM_DISPLAY_ORDER = [
  'windows',
  'linux',
  'macos',
  'android',
  'ios',
  'ipados',
  'tvos',
  'androidtv',
  'firetv',
  'tizen',
  'webos',
] as const;

export const isDesktopPlatform = (platform: string) => DESKTOP_PLATFORMS.has(platform);
export const isMobilePlatform = (platform: string) => MOBILE_PLATFORMS.has(platform);

/**
 * Detect visitor OS from User-Agent header or `navigator.userAgent` (with `maxTouchPoints` to
 * distinguish iPadOS Safari desktop-mode UAs reporting "Macintosh").
 * ChromeOS ("CrOS") UAs also contain "X11", so return null before matching Linux/X11 rather than
 * offering a Linux `.deb` package; visitors still see Android/desktop builds under Other platforms.
 */
export function detectDownloadOs(userAgent: string, maxTouchPoints = 0): string | null {
  const ua = userAgent.toLowerCase();
  if (!ua) return null;
  if (/\bcros\b/.test(ua)) return null;
  if (/\bandroid\b/.test(ua)) return 'android';
  if (/\biphone\b|\bipod\b/.test(ua)) return 'ios';
  if (/\bipad\b/.test(ua)) return 'ipados';
  if (/macintosh|mac os x/.test(ua)) return maxTouchPoints > 1 ? 'ipados' : 'macos';
  if (/windows nt|win32|win64/.test(ua)) return 'windows';
  if (/\blinux\b|\bx11\b/.test(ua)) return 'linux';
  return null;
}

/** Quiet unavailable line when visitor's detected OS has no build for an app. */
export function notAvailableForLabel(
  locale: Locale,
  platform: string,
  platformText: string,
): string {
  if (locale === 'ar') {
    switch (platform) {
      case 'windows': return 'غير متاح لويندوز بعد';
      case 'macos': return 'غير متاح لماك بعد';
      case 'linux': return 'غير متاح للينكس بعد';
      case 'android': return 'غير متاح لأندرويد بعد';
      case 'ios': return 'غير متاح لآيفون بعد';
      case 'ipados': return 'غير متاح لآيباد بعد';
      default: return `غير متاح على ${platformText} بعد`;
    }
  }
  return `Not available for ${platformText} yet`;
}

/** Natural CTA label per locale + OS (Arabic uses preposition «لـ» for core OS names). */
export function downloadForLabel(
  locale: Locale,
  platform: string,
  platformText: string,
  enPrefix: string,
  arPrefix: string,
): string {
  if (locale === 'ar') {
    switch (platform) {
      case 'windows': return 'تنزيل لويندوز';
      case 'macos': return 'تنزيل لماك';
      case 'linux': return 'تنزيل للينكس';
      case 'android': return 'تنزيل لأندرويد';
      case 'ios': return 'تنزيل لآيفون';
      case 'ipados': return 'تنزيل لآيباد';
      default: return `${arPrefix} ${platformText}`;
    }
  }
  return `${enPrefix} ${platformText}`;
}

export function groupDownloadArtifactsByPlatform(
  files: readonly PublicDownloadFile[],
): Array<{ platform: string; files: PublicDownloadFile[] }> {
  const groups = new Map<string, PublicDownloadFile[]>();
  for (const file of files) {
    const existing = groups.get(file.platform);
    if (existing) existing.push(file);
    else groups.set(file.platform, [file]);
  }
  const ordered: Array<{ platform: string; files: PublicDownloadFile[] }> = [];
  for (const platform of PLATFORM_DISPLAY_ORDER) {
    const list = groups.get(platform);
    if (list && list.length > 0) ordered.push({ platform, files: list });
  }
  for (const [platform, list] of groups.entries()) {
    if (!(PLATFORM_DISPLAY_ORDER as readonly string[]).includes(platform)) {
      ordered.push({ platform, files: list });
    }
  }
  return ordered;
}

/** Apps in their order, each with its files; an app in `also` is kept without any. */
export function groupDownloadsByApp(files: PublicDownloadFile[], also: readonly PublicDownloadApp[] = []): Array<{ app: PublicDownloadApp; files: PublicDownloadFile[] }> {
  const out: Array<{ app: PublicDownloadApp; files: PublicDownloadFile[] }> = [];
  for (const app of APP_ORDER) {
    const appFiles = files.filter((f) => f.app === app);
    if (appFiles.length > 0 || also.includes(app)) out.push({ app, files: appFiles });
  }
  return out;
}

/**
 * Release channel badge comes ONLY from version pre-release tag, channel, or prerelease flag —
 * never from OS code-signing status ("NOT SIGNED DOESNT MEAN PREVIEW").
 * Mirrors @al-ummah/shared-types resolveDownloadChannel dot-delimited `preview` segment rule.
 */
const PRERELEASE_SUFFIX_RE = /^\d+\.\d+\.\d+(?:\.\d+)?-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)(?:\+[0-9A-Za-z.-]+)?$/;

export function downloadChannelKey(file: PublicDownloadFile): 'preview' | 'beta' | null {
  const suffix = PRERELEASE_SUFFIX_RE.exec(file.version.trim())?.[1]?.toLowerCase() ?? '';
  if (/(?:^|\.)preview(?:\.|$)/.test(suffix)) return 'preview';
  if (file.channel === 'beta' || Boolean(suffix)) return 'beta';
  if (file.prerelease) return 'preview';
  return null;
}

export function formatDownloadSize(bytes: number, locale: Locale): string {
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) {
    const num = formatNumber(mb, locale, { maximumFractionDigits: 1 });
    return locale === 'ar' ? `${num}\u00a0م.ب` : `${num} MB`;
  }
  const kb = Math.max(1, Math.round(bytes / 1024));
  const num = formatNumber(kb, locale, { maximumFractionDigits: 0 });
  return locale === 'ar' ? `${num}\u00a0ك.ب` : `${num} KB`;
}

export async function fetchPublicDownloads(cfg: Config, fetcher: typeof fetch = fetch): Promise<PublicDownloadsData> {
  if (!cfg.videosApiUrl) return { status: 'error', files: [], updatedAt: null };
  try {
    const base = cfg.videosApiUrl.replace(/\/$/, '');
    const res = await fetcher(`${base}/api/v1/app-config/downloads`, {
      signal: AbortSignal.timeout(4000),
      headers: { accept: 'application/json' },
    });
    if (res.status === 404) return { status: 'off', files: [], updatedAt: null };
    if (!res.ok) return { status: 'error', files: [], updatedAt: null };
    const body = (await res.json()) as { files?: unknown; updatedAt?: unknown } | null;
    if (!body || !Array.isArray(body.files)) return { status: 'error', files: [], updatedAt: null };
    if (body.files.length === 0) return { status: 'off', files: [], updatedAt: null };
    return {
      status: 'ok',
      files: body.files as PublicDownloadFile[],
      updatedAt: typeof body.updatedAt === 'string' ? body.updatedAt : null,
    };
  } catch {
    return { status: 'error', files: [], updatedAt: null };
  }
}
