/**
 * The optional-features flag (src/lib/features.ts): one server-side source, GET
 * <ADMIN_API_URL>/public/features, cached per isolate like the site theme; anything but a clear
 * "on" reads as off (owner rule: off or unconfigured = invisible).
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  adminFeatures,
  FEATURES_FRESH_MS,
  FEATURES_HEADER,
  featuresFromRequest,
  featuresToken,
  resetFeaturesCache,
  resolveFeatures,
  withFeaturesHeader,
} from '../src/lib/features';
import { config, type WwwEnv } from '../src/lib/env';
import { htmlCacheKey } from '../src/lib/edge';
import { readStores, type StoreListing } from '../src/lib/stores';

afterEach(() => resetFeaturesCache());

const answer = (body: unknown, status = 200) => async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const noWait = () => undefined;
const PLAY: StoreListing = {
  app: 'viewer',
  store: 'googlePlay',
  url: { en: 'https://play.google.com/store/apps/details?id=net.alummahnow.app&hl=en', ar: 'https://play.google.com/store/apps/details?id=net.alummahnow.app&hl=ar' },
};
const ADMIN = 'https://admin.api.qa.alummahnow.net';

describe('adminFeatures', () => {
  it('on: the admin API says newsletter / appDownloads true', async () => {
    let asked = '';
    const f = await adminFeatures(ADMIN, noWait, async (url) => ((asked = url), new Response('{"newsletter":true,"appDownloads":true}')));
    expect(f).toEqual({ newsletter: true, appDownloads: true, stores: [] });
    expect(asked).toBe(`${ADMIN}/public/features`);
  });
  it('off: flags false, missing, or not booleans', async () => {
    for (const body of [{ newsletter: false, appDownloads: false }, {}, { newsletter: 'yes', appDownloads: 'yes' }, null]) {
      resetFeaturesCache();
      expect(await adminFeatures(ADMIN, noWait, answer(body))).toEqual({ newsletter: false, appDownloads: false, stores: [] });
    }
  });
  it('off: the admin API answers 404 (route missing or feature_off), 5xx, or nothing', async () => {
    expect(await adminFeatures(ADMIN, noWait, answer({ success: false, code: 'feature_off' }, 404))).toEqual({ newsletter: false, appDownloads: false, stores: [] });
    resetFeaturesCache();
    expect(await adminFeatures(ADMIN, noWait, answer({}, 503))).toEqual({ newsletter: false, appDownloads: false, stores: [] });
    resetFeaturesCache();
    expect(await adminFeatures(ADMIN, noWait, async () => { throw new Error('timeout'); })).toEqual({ newsletter: false, appDownloads: false, stores: [] });
  });
  it('off without ADMIN_API_URL, and the admin API is not asked', async () => {
    let calls = 0;
    expect(await adminFeatures('', noWait, async () => (calls++, new Response('{"newsletter":true,"appDownloads":true}')))).toEqual({ newsletter: false, appDownloads: false, stores: [] });
    expect(calls).toBe(0);
  });
  it('keeps a real answer per isolate, refreshes it in the background after FRESH, and keeps it when the refresh fails', async () => {
    let t = 0;
    let calls = 0;
    let body: unknown = { newsletter: true, appDownloads: false };
    let fail = false;
    const fetcher = async () => {
      calls++;
      if (fail) throw new Error('down');
      return new Response(JSON.stringify(body));
    };
    const pending: Promise<unknown>[] = [];
    const wait = (p: Promise<unknown>) => void pending.push(p);
    expect(await adminFeatures(ADMIN, wait, fetcher, () => t)).toEqual({ newsletter: true, appDownloads: false, stores: [] });
    expect(await adminFeatures(ADMIN, wait, fetcher, () => t)).toEqual({ newsletter: true, appDownloads: false, stores: [] });
    expect(calls).toBe(1);
    // stale: served at once, one refresh in the background
    t = FEATURES_FRESH_MS;
    body = { newsletter: false, appDownloads: true };
    expect(await adminFeatures(ADMIN, wait, fetcher, () => t)).toEqual({ newsletter: true, appDownloads: false, stores: [] });
    await Promise.all(pending);
    expect(await adminFeatures(ADMIN, wait, fetcher, () => t)).toEqual({ newsletter: false, appDownloads: true, stores: [] });
    // a failed refresh keeps the last real answer
    t += FEATURES_FRESH_MS;
    fail = true;
    await adminFeatures(ADMIN, wait, fetcher, () => t);
    await Promise.all(pending);
    expect(await adminFeatures(ADMIN, wait, fetcher, () => t)).toEqual({ newsletter: false, appDownloads: true, stores: [] });
  });
  it('a failure is not kept: the next request asks again', async () => {
    let calls = 0;
    const fetcher = async () => (calls++ === 0 ? new Response('', { status: 502 }) : new Response('{"newsletter":true,"appDownloads":true}'));
    expect(await adminFeatures(ADMIN, noWait, fetcher)).toEqual({ newsletter: false, appDownloads: false, stores: [] });
    expect(await adminFeatures(ADMIN, noWait, fetcher)).toEqual({ newsletter: true, appDownloads: true, stores: [] });
  });
});

describe('resolveFeatures (www env)', () => {
  const on = answer({ newsletter: true, appDownloads: true });
  it('off when ADMIN_API_URL is missing', async () => {
    const env: WwwEnv = { APP_ENV: 'qa', INTERNAL_API_KEY: 'k' };
    expect(await resolveFeatures(env, config(env), noWait, on)).toEqual({ newsletter: false, appDownloads: false, stores: [] });
  });
  it('off when INTERNAL_API_KEY is missing or its Secrets Store binding fails (deployed envs)', async () => {
    for (const key of [undefined, '', { get: async () => '' }, { get: async () => { throw new Error('store'); } }]) {
      resetFeaturesCache();
      const env: WwwEnv = { APP_ENV: 'production', ADMIN_API_URL: ADMIN, INTERNAL_API_KEY: key as WwwEnv['INTERNAL_API_KEY'] };
      expect(await resolveFeatures(env, config(env), noWait, on)).toEqual({ newsletter: false, appDownloads: false, stores: [] });
    }
  });
  it('on when both are set and the admin API says so (a Secrets Store binding too)', async () => {
    const env: WwwEnv = { APP_ENV: 'qa', ADMIN_API_URL: ADMIN, INTERNAL_API_KEY: { get: async () => 'k' } };
    expect(await resolveFeatures(env, config(env), noWait, on)).toEqual({ newsletter: true, appDownloads: true, stores: [] });
  });
  it('local dev needs no key (the stub admin API takes the fixed local key)', async () => {
    const env: WwwEnv = { ADMIN_API_URL: 'http://localhost:8585' };
    expect(await resolveFeatures(env, config(env), noWait, on)).toEqual({ newsletter: true, appDownloads: true, stores: [] });
  });
});

describe('the flags on the request and in the HTML cache key', () => {
  it('travel to Astro in one internal header; a missing or foreign value is off', () => {
    const req = withFeaturesHeader(new Request('https://w/en/'), { newsletter: true, appDownloads: true, stores: [] });
    expect(req.headers.get(FEATURES_HEADER)).toBe('n1d1');
    expect(featuresFromRequest(req)).toEqual({ newsletter: true, appDownloads: true, stores: [] });
    expect(featuresFromRequest(new Request('https://w/en/'))).toEqual({ newsletter: false, appDownloads: false, stores: [] });
    expect(featuresFromRequest(new Request('https://w/en/', { headers: { [FEATURES_HEADER]: 'yes' } }))).toEqual({ newsletter: false, appDownloads: false, stores: [] });
  });
  it('pages with different flags produce different cache entries', () => {
    const onKey = htmlCacheKey('https://w/en/', 'v1', 'zujaj', featuresToken({ newsletter: true, appDownloads: true, stores: [] }));
    const offKey = htmlCacheKey('https://w/en/', 'v1', 'zujaj', featuresToken({ newsletter: false, appDownloads: false, stores: [] }));
    expect(onKey).toBe('https://w/en/?__v=v1&__t=zujaj&__f=n1d1');
    expect(offKey).not.toBe(onKey);
    // keys without flags (assets, older callers) are unchanged
    expect(htmlCacheKey('https://w/en/', 'v1', 'lantern')).toBe('https://w/en/?__v=v1&__t=lantern');
  });
  it('carry the store pages, whatever the appDownloads switch says', () => {
    const f = { newsletter: true, appDownloads: false, stores: [PLAY] };
    expect(featuresFromRequest(withFeaturesHeader(new Request('https://w/ar/'), f))).toEqual(f);
    expect(featuresToken(f)).not.toBe(featuresToken({ ...f, stores: [] }));
    for (const broken of ['n1d0s%', 'n1d0s{}', 'n1d0sx']) {
      expect(featuresFromRequest(new Request('https://w/', { headers: { [FEATURES_HEADER]: broken } }))).toEqual({ newsletter: true, appDownloads: false, stores: [] });
    }
  });
});

describe('the apps in public stores', () => {
  it('are the ones the admin API names; none when it names none (QA, stage, an older admin API)', async () => {
    expect((await adminFeatures(ADMIN, noWait, answer({ appDownloads: false, stores: [PLAY] }))).stores).toEqual([PLAY]);
    resetFeaturesCache();
    expect((await adminFeatures(ADMIN, noWait, answer({ appDownloads: true }))).stores).toEqual([]);
  });
  it('leave out what this build does not know, and a link that is not the store’s own page', () => {
    const page = (en: string) => ({ ...PLAY, url: { ...PLAY.url, en } });
    for (const bad of [null, 'x', { ...PLAY, app: 'other' }, { ...PLAY, store: 'other' }, { ...PLAY, store: 'constructor' }, { ...PLAY, url: null }, page('javascript:alert(1)'), page('http://play.google.com/x'), page('https://play.google.com.example.test/x')]) {
      expect(readStores([bad, PLAY])).toEqual([PLAY]);
    }
    expect(readStores({})).toEqual([]);
  });
});
