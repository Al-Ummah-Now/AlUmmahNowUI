/**
 * The brand's apps in public stores, as the admin API's /public/features names them (AlUmmahNow
 * packages/tenancy `brand.stores`). Nothing here says which app is in which store: an app switched on
 * there gets its badge here.
 */
import type { PublicDownloadApp } from './downloads';
import type { Locale } from './locale';

export type AppStoreId = 'googlePlay' | 'appStore';

export interface StoreListing {
  app: PublicDownloadApp;
  store: AppStoreId;
  url: Record<Locale, string>;
}

const APPS: readonly string[] = ['viewer', 'studio', 'tools'] satisfies PublicDownloadApp[];

const STORES: Record<AppStoreId, { host: string; platforms: readonly string[]; operatingSystem: string }> = {
  googlePlay: { host: 'play.google.com', platforms: ['android'], operatingSystem: 'Android' },
  appStore: { host: 'apps.apple.com', platforms: ['ios', 'ipados'], operatingSystem: 'iOS' },
};

const isStorePage = (value: unknown, host: string): value is string =>
  typeof value === 'string' && URL.canParse(value) && new URL(value).protocol === 'https:' && new URL(value).host === host;

/** The listings this build can show: an unknown app or store, or a link that isn't the store's own page, is left out. */
export function readStores(value: unknown): StoreListing[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item: Partial<StoreListing> | null) => {
    const { app, store, url } = item ?? {};
    if (!app || !APPS.includes(app) || !store || !Object.hasOwn(STORES, store)) return [];
    const { host } = STORES[store];
    return isStorePage(url?.en, host) && isStorePage(url?.ar, host) ? [{ app, store, url: { en: url.en, ar: url.ar } }] : [];
  });
}

export const storePlatforms = (listing: StoreListing): readonly string[] => STORES[listing.store].platforms;

/** The store has the app for a visitor on this system. */
export const isStoreFor = (listing: StoreListing, platform: string | null | undefined): boolean =>
  !!platform && storePlatforms(listing).includes(platform);

/** schema.org data of an app in a store. Only what the store page says too: no rating. */
export function storeAppLd(listing: StoreListing, locale: Locale, name: string, description: string): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'MobileApplication',
    name,
    description,
    operatingSystem: STORES[listing.store].operatingSystem,
    applicationCategory: 'MultimediaApplication',
    inLanguage: ['en', 'ar'],
    url: listing.url[locale],
    installUrl: listing.url[locale],
    isAccessibleForFree: true,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
  };
}
