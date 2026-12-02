import { formatDate, formatNumber, joinMeta, localizeDigits, metaSeparator } from '../../../../packages/render/src/format';
export { formatDate, localizeDigits, metaSeparator };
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

export const isDesktopPlatform = (platform: string) => DESKTOP_PLATFORMS.has(platform);
export const isMobilePlatform = (platform: string) => MOBILE_PLATFORMS.has(platform);

export function groupDownloadsByApp(files: PublicDownloadFile[]): Array<{ app: PublicDownloadApp; files: PublicDownloadFile[] }> {
  const out: Array<{ app: PublicDownloadApp; files: PublicDownloadFile[] }> = [];
  for (const app of APP_ORDER) {
    const appFiles = files.filter((f) => f.app === app);
    if (appFiles.length > 0) out.push({ app, files: appFiles });
  }
  return out;
}

/**
 * Release channel badge comes ONLY from version pre-release tag, channel, or prerelease flag —
 * never from OS code-signing status ("NOT SIGNED DOESNT MEAN PREVIEW").
 */
export function downloadChannelKey(file: PublicDownloadFile): 'preview' | 'beta' | null {
  const ver = file.version.toLowerCase();
  if (/^\d+\.\d+\.\d+(?:\.\d+)?-[^+]*(?:preview)/.test(ver)) return 'preview';
  if (file.channel === 'beta') return 'beta';
  if (/^\d+\.\d+\.\d+(?:\.\d+)?-/.test(ver)) return 'beta';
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

export function formatDownloadMetaLine(
  file: PublicDownloadFile,
  locale: Locale,
  labels: { version: string; released: string; size: string },
): string {
  const dateText = formatDate(file.date, locale);
  const sizeText = formatDownloadSize(file.size, locale);
  return joinMeta(
    [
      `${labels.version}: ${file.version}`,
      dateText ? `${labels.released}: ${dateText}` : '',
      `${labels.size}: ${sizeText}`,
    ],
    locale,
  );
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
