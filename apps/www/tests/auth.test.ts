import { SignJWT, exportJWK, generateKeyPair, createLocalJWKSet } from 'jose';
import { describe, expect, it } from 'vitest';
import {
  canEditContent,
  codeChallenge,
  needsRecheck,
  normalizeRole,
  parsePrompt,
  RECHECK_SEC,
  safeReturnPath,
  sessionFromAccessToken,
  LOGIN_COOKIE,
  SESSION_COOKIE,
  SESSION_VERSION,
  SIGNED_IN_HINT,
  type Session,
} from '../src/lib/auth';
import { callback, fetchProfile, login, logout, me, profileNames, resolveDisplayName } from '../src/lib/auth-routes';
import { config } from '../src/lib/env';
import { readCookie } from '../src/lib/locale';
import { seal, unseal } from '../src/lib/session';

const SECRET = 'a'.repeat(64);
// The owner's production profile, 2026-11-12: names only in firstName/lastName, displayName empty
const OWN_PROFILE = {
  id: 'u1',
  email: 'a@x',
  displayName: '',
  displayNameLocalized: { en: '', ar: '' },
  firstName: 'Mahmoud',
  firstNameLocalized: { en: 'Mahmoud', ar: '' },
  lastName: 'Darwish',
  lastNameLocalized: { en: 'Darwish', ar: '' },
  avatarUrl: 'https://images.alummahnow.net/u1_avatar.jpeg',
};
const PUBLIC_PROFILE = { id: 'u1', displayName: '', displayNameLocalized: { en: '', ar: '' }, avatarUrl: 'https://images.alummahnow.net/u1_avatar.jpeg' };
const cfg = config({ APP_ENV: 'qa', SITE_URL: 'https://www.qa.alummahnow.net', AUTH_URL: 'https://auth.qa.alummahnow.net', WWW_CLIENT_ID: 'ecda6f18-89cb-415c-b746-7e77184d75a2' });

describe('return-path guard', () => {
  it.each([
    ['/ar/articles/?page=2', '/ar/articles/?page=2'],
    ['/en/about/#team', '/en/about/#team'],
    ['https://evil.example/', '/'],
    ['//evil.example/', '/'],
    ['/\\evil.example', '/'],
    ['\\\\evil', '/'],
    ['javascript:alert(1)', '/'],
    ['/en/\nSet-Cookie:x', '/'],
    ['/auth/logout', '/'],
    ['', '/'],
    [null, '/'],
    ['/' + 'a'.repeat(600), '/'],
    ['/%2F%2Fevil.example', '/%2F%2Fevil.example'],
    ['/..//evil.example', '/'],
    ['/.//evil.example', '/'],
    ['/a/../..//evil.example/x', '/'],
    ['/en/../ar/articles/', '/ar/articles/'],
  ])('%s → %s', (input, expected) => {
    expect(safeReturnPath(input as string | null)).toBe(expected);
  });
});

describe('roles', () => {
  it('normalizes display names', () => {
    expect(normalizeRole(' Super Admin ')).toBe('super_admin');
    expect(normalizeRole('content-editor')).toBe('content_editor');
  });
  it('CMS link only for super_admin, admin, moderator, scholar', () => {
    expect(canEditContent(['Scholar', 'Member'])).toBe(true);
    expect(canEditContent(['Super Admin'])).toBe(true);
    expect(canEditContent(['Admin'])).toBe(true);
    expect(canEditContent(['moderator'])).toBe(true);
    expect(canEditContent(['Viewer', 'Creator'])).toBe(false);
    expect(canEditContent([])).toBe(false);
  });
});

describe('session crypto', () => {
  it('round-trips and rejects tampering, expiry and other keys', async () => {
    const exp = Math.floor(Date.now() / 1000) + 60;
    const token = await seal(SECRET, { sub: 'u1', exp });
    expect(await unseal(SECRET, token)).toEqual({ sub: 'u1', exp });
    const flipped = token.slice(0, -2) + (token.at(-2) === 'A' ? 'B' : 'A') + token.at(-1);
    expect(await unseal(SECRET, flipped)).toBeNull();
    expect(await unseal('b'.repeat(64), token)).toBeNull();
    expect(await unseal(SECRET, token, exp + 1)).toBeNull();
    expect(await unseal(SECRET, 'garbage')).toBeNull();
  });
  it('refuses a malformed secret', async () => {
    await expect(seal('short', { exp: 1 })).rejects.toThrow();
  });
  it('produces different ciphertexts for the same payload (random IV)', async () => {
    expect(await seal(SECRET, { exp: 1 })).not.toBe(await seal(SECRET, { exp: 1 }));
  });
});

describe('PKCE login', () => {
  it('redirects to /authorize with client_id, exact redirect_uri and an S256 challenge of the stored verifier', async () => {
    const res = await login(new Request('https://www.qa.alummahnow.net/auth/login?return=/ar/articles/'), { cfg, secret: SECRET });
    expect(res.status).toBe(302);
    const url = new URL(res.headers.get('Location')!);
    expect(url.origin + url.pathname).toBe('https://auth.qa.alummahnow.net/authorize');
    expect(url.searchParams.get('client_id')).toBe('ecda6f18-89cb-415c-b746-7e77184d75a2');
    expect(url.searchParams.get('redirect_uri')).toBe('https://www.qa.alummahnow.net/auth/callback');
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    const setCookie = res.headers.get('Set-Cookie')!;
    expect(setCookie).toMatch(/^__Host-aun_www_login=.+; Path=\/; Max-Age=600; HttpOnly; Secure; SameSite=Lax$/);
    const state = await unseal<{ state: string; verifier: string; returnTo: string; exp: number }>(SECRET, readCookie(setCookie, LOGIN_COOKIE));
    expect(state?.returnTo).toBe('/ar/articles/');
    expect(url.searchParams.get('state')).toBe(state?.state);
    expect(url.searchParams.get('code_challenge')).toBe(await codeChallenge(state!.verifier));
    // The sign-in page takes its language from ?lang= only: an Arabic page signs in in Arabic
    expect(url.searchParams.get('lang')).toBe('ar');
  });
  it('guards the return path', async () => {
    const res = await login(new Request('https://www.qa.alummahnow.net/auth/login?return=https://evil.example'), { cfg, secret: SECRET });
    const state = await unseal<{ returnTo: string; exp: number }>(SECRET, readCookie(res.headers.get('Set-Cookie'), LOGIN_COOKIE));
    expect(state?.returnTo).toBe('/');
  });
  it('never adds a prompt by default (auth decides: silent for the active account, else the form)', async () => {
    const res = await login(new Request('https://www.qa.alummahnow.net/auth/login?return=/en/'), { cfg, secret: SECRET });
    expect(new URL(res.headers.get('Location')!).searchParams.has('prompt')).toBe(false);
  });
  it.each([
    ['none', 'none', true],
    ['login', 'login', undefined],
    ['select_account', null, undefined],
    ['consent', null, undefined],
  ])('prompt=%s → authorize prompt %s', async (input, expected, silent) => {
    const res = await login(new Request(`https://www.qa.alummahnow.net/auth/login?prompt=${input}&return=/en/articles/`), { cfg, secret: SECRET });
    expect(new URL(res.headers.get('Location')!).searchParams.get('prompt')).toBe(expected);
    const state = await unseal<{ returnTo: string; silent?: boolean; exp: number }>(SECRET, readCookie(res.headers.get('Set-Cookie'), LOGIN_COOKIE));
    expect(state?.returnTo).toBe('/en/articles/');
    expect(state?.silent).toBe(silent);
  });
  it('parsePrompt accepts only none and login', () => {
    expect(parsePrompt('none')).toBe('none');
    expect(parsePrompt('login')).toBe('login');
    expect(parsePrompt('select_account')).toBeUndefined();
    expect(parsePrompt(null)).toBeUndefined();
  });
  it('is 404 without a valid SESSION_SECRET (sign-in off = no route, no "not configured" text)', async () => {
    for (const secret of [undefined, '', 'short']) {
      const res = await login(new Request('https://www.qa.alummahnow.net/auth/login'), { cfg, secret });
      expect(res.status).toBe(404);
      expect(await res.text()).not.toMatch(/configured|SESSION_SECRET/);
      expect((await callback(new Request('https://www.qa.alummahnow.net/auth/callback?code=c&state=s'), { cfg, secret })).status).toBe(404);
    }
  });
});

describe('callback, me, logout', () => {
  async function loginCookie(prompt = '') {
    const res = await login(new Request(`https://www.qa.alummahnow.net/auth/login?return=/en/articles/${prompt ? `&prompt=${prompt}` : ''}`), { cfg, secret: SECRET });
    const cookie = res.headers.get('Set-Cookie')!.split(';')[0]!;
    const state = new URL(res.headers.get('Location')!).searchParams.get('state')!;
    return { cookie, state };
  }

  it('exchanges the code with the verifier, sets an 8h session and returns', async () => {
    const { cookie, state } = await loginCookie();
    let body = '';
    let ownProfileAuth: string | null = null;
    const res = await callback(new Request(`https://www.qa.alummahnow.net/auth/callback?code=c1&state=${state}`, { headers: { Cookie: cookie } }), {
      cfg,
      secret: SECRET,
      fetchImpl: (async (url: string, init: RequestInit) => {
        if (url === `${cfg.videosApiUrl}/api/profile`) {
          ownProfileAuth = new Headers(init.headers).get('Authorization');
          return Response.json({ success: true, result: { profile: OWN_PROFILE } });
        }
        body = String(init.body);
        return new Response(JSON.stringify({ access_token: 'tok' }));
      }) as never,
      verify: async () => ({ sub: 'u1', name: 'Amina', email: 'a@x', roles: ['Admin'] }),
    });
    expect(res.status).toBe(302);
    // the user's own profile is read with their access token at sign-in
    expect(ownProfileAuth).toBe('Bearer tok');
    expect(res.headers.get('Location')).toBe('/en/articles/');
    const params = new URLSearchParams(body);
    expect(params.get('grant_type')).toBe('authorization_code');
    expect(params.get('redirect_uri')).toBe('https://www.qa.alummahnow.net/auth/callback');
    expect(params.get('client_id')).toBe(cfg.clientId);
    expect(params.get('code_verifier')).toBeTruthy();
    const cookies = res.headers.getSetCookie();
    expect(cookies.some((c) => c.startsWith(`${LOGIN_COOKIE}=;`))).toBe(true);
    const session = cookies.find((c) => c.startsWith(`${SESSION_COOKIE}=`))!;
    expect(session).toContain('Max-Age=28800');
    expect(session).not.toContain('tok');

    // the signed-in hint for the pre-paint head script: readable by scripts, same lifetime
    const hint = cookies.find((c) => c.startsWith(`${SIGNED_IN_HINT}=1`))!;
    expect(hint).toContain('Max-Age=28800');
    expect(hint).not.toContain('HttpOnly');

    // The public view (what /auth/me can read on every page) has no first/last name: production's
    // shape for the owner, 2026-11-12 (displayName "", names only in firstName/lastName)
    const profileUrls: string[] = [];
    const publicFetch = (async (url: string) => {
      profileUrls.push(url);
      return Response.json({ success: true, result: { profile: PUBLIC_PROFILE } });
    }) as never;
    const meRes = await me(new Request('https://www.qa.alummahnow.net/auth/me', { headers: { Cookie: session.split(';')[0]! } }), { cfg, secret: SECRET, fetchImpl: publicFetch });
    expect(meRes.headers.get('Cache-Control')).toBe('private, no-store');
    expect(profileUrls).toEqual([`${cfg.videosApiUrl}/api/profiles/u1`]);
    expect(await meRes.json()).toEqual({
      signedIn: true,
      sub: 'u1',
      name: 'Amina',
      email: 'a@x',
      roles: ['Admin'],
      canEditContent: true,
      // the owner's English-only first/last name resolves on Arabic pages too (another language's name before the email)
      profile: { displayName: 'Mahmoud Darwish', displayNameLocalized: { en: 'Mahmoud Darwish', ar: 'Mahmoud Darwish' }, avatarUrl: 'https://images.alummahnow.net/u1_avatar.jpeg' },
    });
  });

  it('a session sealed before profiles (no version) is no session: the header renews it silently', async () => {
    const old = await seal(SECRET, { sub: 'u1', name: null, email: 'a@x', roles: [], exp: Math.floor(Date.now() / 1000) + 600 });
    const res = await me(new Request('https://www.qa.alummahnow.net/auth/me', { headers: { Cookie: `${SESSION_COOKIE}=${old}` } }), { cfg, secret: SECRET });
    expect(await res.json()).toEqual({ signedIn: false });
    expect(res.headers.getSetCookie()).toContain(`${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`);
    expect(res.headers.getSetCookie()).toContain(`${SIGNED_IN_HINT}=; Path=/; Max-Age=0; Secure; SameSite=Lax`);
  });

  it('rejects a state mismatch by restarting sign-in', async () => {
    const { cookie } = await loginCookie();
    const res = await callback(new Request('https://www.qa.alummahnow.net/auth/callback?code=c1&state=wrong', { headers: { Cookie: cookie } }), { cfg, secret: SECRET });
    expect(res.headers.get('Location')).toMatch(/^\/auth\/login\?return=/);
  });

  it('silent sign-in: error=login_required returns to the page anonymously (no error page, no retry)', async () => {
    const { cookie, state } = await loginCookie('none');
    const res = await callback(new Request(`https://www.qa.alummahnow.net/auth/callback?error=login_required&state=${state}`, { headers: { Cookie: cookie } }), { cfg, secret: SECRET });
    expect(res.status).toBe(302);
    expect(res.headers.get('Location')).toBe('/en/articles/');
    const cookies = res.headers.getSetCookie();
    expect(cookies.some((c) => c.startsWith(`${LOGIN_COOKIE}=;`))).toBe(true);
    expect(cookies.some((c) => c.startsWith(`${SESSION_COOKIE}=`))).toBe(false);
  });

  it('silent sign-in: a state mismatch or failed token exchange also just returns', async () => {
    const { cookie, state } = await loginCookie('none');
    const mismatch = await callback(new Request('https://www.qa.alummahnow.net/auth/callback?code=c1&state=wrong', { headers: { Cookie: cookie } }), { cfg, secret: SECRET });
    expect(mismatch.headers.get('Location')).toBe('/en/articles/');
    const failed = await callback(new Request(`https://www.qa.alummahnow.net/auth/callback?code=c1&state=${state}`, { headers: { Cookie: cookie } }), {
      cfg,
      secret: SECRET,
      fetchImpl: (async () => new Response('nope', { status: 400 })) as never,
    });
    expect(failed.status).toBe(302);
    expect(failed.headers.get('Location')).toBe('/en/articles/');
    // a 4xx from the token endpoint is an answer (bad or used code): no retry mark
    expect(failed.headers.getSetCookie().some((c) => c.startsWith('aun_www_probe_retry='))).toBe(false);
  });

  it('silent sign-in that failed on auth\'s side (5xx, network, server_error) returns marked "ask again"', async () => {
    const retry = (res: Response) => res.headers.getSetCookie().find((c) => c.startsWith('aun_www_probe_retry='));
    const { cookie, state } = await loginCookie('none');
    const down = await callback(new Request(`https://www.qa.alummahnow.net/auth/callback?code=c1&state=${state}`, { headers: { Cookie: cookie } }), {
      cfg,
      secret: SECRET,
      fetchImpl: (async () => new Response('busy', { status: 503 })) as never,
    });
    expect(down.headers.get('Location')).toBe('/en/articles/');
    expect(retry(down)).toMatch(/Max-Age=120/);
    const offline = await callback(new Request(`https://www.qa.alummahnow.net/auth/callback?code=c1&state=${state}`, { headers: { Cookie: cookie } }), {
      cfg,
      secret: SECRET,
      fetchImpl: (async () => { throw new TypeError('fetch failed'); }) as never,
    });
    expect(retry(offline)).toBeTruthy();
    const authDown = await callback(new Request(`https://www.qa.alummahnow.net/auth/callback?error=temporarily_unavailable&state=${state}`, { headers: { Cookie: cookie } }), { cfg, secret: SECRET });
    expect(retry(authDown)).toBeTruthy();
    // "signed out" is an answer
    const signedOut = await callback(new Request(`https://www.qa.alummahnow.net/auth/callback?error=login_required&state=${state}`, { headers: { Cookie: cookie } }), { cfg, secret: SECRET });
    expect(retry(signedOut)).toBeUndefined();
  });

  it('silent sign-in with a code creates the session like a normal sign-in', async () => {
    const { cookie, state } = await loginCookie('none');
    const res = await callback(new Request(`https://www.qa.alummahnow.net/auth/callback?code=c1&state=${state}`, { headers: { Cookie: cookie } }), {
      cfg,
      secret: SECRET,
      fetchImpl: (async () => new Response(JSON.stringify({ access_token: 'tok' }))) as never,
      verify: async () => ({ sub: 'u1', name: null, email: 'a@x', roles: [] }),
    });
    expect(res.headers.get('Location')).toBe('/en/articles/');
    expect(res.headers.getSetCookie().some((c) => c.startsWith(`${SESSION_COOKIE}=`))).toBe(true);
  });

  it('interactive sign-in: a failed token exchange still shows the error', async () => {
    const { cookie, state } = await loginCookie();
    const res = await callback(new Request(`https://www.qa.alummahnow.net/auth/callback?code=c1&state=${state}`, { headers: { Cookie: cookie } }), {
      cfg,
      secret: SECRET,
      fetchImpl: (async () => new Response('nope', { status: 400 })) as never,
    });
    expect(res.status).toBe(502);
  });

  it('/auth/me is signed out without a cookie', async () => {
    const res = await me(new Request('https://www.qa.alummahnow.net/auth/me'), { cfg, secret: SECRET });
    expect(await res.json()).toEqual({ signedIn: false });
  });

  it('logout POST requires same origin and redirects to auth /logout with a return to www', async () => {
    const forged = await logout(new Request('https://www.qa.alummahnow.net/auth/logout', { method: 'POST', headers: { Origin: 'https://evil.example' } }), { cfg, secret: SECRET });
    expect(forged.status).toBe(403);
    const body = new URLSearchParams({ locale: 'ar' });
    const ok = await logout(new Request('https://www.qa.alummahnow.net/auth/logout', { method: 'POST', body, headers: { Origin: 'https://www.qa.alummahnow.net', 'Content-Type': 'application/x-www-form-urlencoded' } }), { cfg, secret: SECRET });
    expect(ok.status).toBe(303);
    expect(ok.headers.get('Location')).toBe('https://auth.qa.alummahnow.net/logout?return=https%3A%2F%2Fwww.qa.alummahnow.net%2Far%2F');
    expect(ok.headers.get('Set-Cookie')).toContain(`${SESSION_COOKIE}=; Path=/; Max-Age=0`);
    expect(ok.headers.getSetCookie()).toContain(`${SIGNED_IN_HINT}=; Path=/; Max-Age=0; Secure; SameSite=Lax`);
  });

  it('names follow the platform rule: localized display, plain display, first + last, other language; no handle', () => {
    expect(profileNames(OWN_PROFILE)).toEqual({ names: { en: 'Mahmoud Darwish', ar: 'Mahmoud Darwish' }, name: 'Mahmoud Darwish', avatarUrl: OWN_PROFILE.avatarUrl });
    // plain display name beats first + last; the localized display name beats both
    expect(resolveDisplayName({ displayName: 'Abu Bakr', displayNameLocalized: { ar: 'أبو بكر' }, firstName: 'A', lastName: 'B', userName: 'abubakr' }, 'en')).toBe('Abu Bakr');
    expect(resolveDisplayName({ displayName: 'Abu Bakr', displayNameLocalized: { ar: 'أبو بكر' } }, 'ar')).toBe('أبو بكر');
    // first + last in the page language before the plain ones
    expect(resolveDisplayName({ firstName: 'Mahmoud', lastName: 'Darwish', firstNameLocalized: { ar: 'محمود' }, lastNameLocalized: { ar: 'درويش' } }, 'ar')).toBe('محمود درويش');
    // Arabic-only profile on an English page
    expect(resolveDisplayName({ displayNameLocalized: { ar: 'أمينة' } }, 'en')).toBe('أمينة');
    // nothing: '' (the caller falls back to the email), never the handle
    expect(resolveDisplayName({ displayName: '', userName: 'meywd', email: 'x@y' }, 'en')).toBe('');
    expect(profileNames({ avatarUrl: '/avatar.png' })).toEqual({ names: {}, name: null, avatarUrl: null });
  });

  it('me: signed out never asks the videos API; a missing or failing profile is null', async () => {
    let calls = 0;
    const count = (async () => {
      calls++;
      return new Response('{}', { status: 404 });
    }) as never;
    const out = await me(new Request('https://www.qa.alummahnow.net/auth/me'), { cfg, secret: SECRET, fetchImpl: count });
    expect(await out.json()).toEqual({ signedIn: false });
    expect(calls).toBe(0);
    expect(await fetchProfile('u1', cfg, count)).toBeNull();
    expect(await fetchProfile('u1', cfg, (async () => { throw new Error('offline'); }) as never)).toBeNull();
    // blank names, the default relative avatar and a foreign host are dropped
    const blank = (async () => Response.json({ result: { profile: { displayName: ' ', displayNameLocalized: { en: '', ar: '' }, avatarUrl: '/avatar.png' } } })) as never;
    expect(await fetchProfile('u1', cfg, blank)).toEqual({ displayName: null, displayNameLocalized: {}, avatarUrl: null });
    const foreign = (async () => Response.json({ result: { profile: { avatarUrl: 'https://evil.example/a.png' } } })) as never;
    expect((await fetchProfile('u1', cfg, foreign))?.avatarUrl).toBeNull();
  });

  it('front-channel GET follows next only on the auth origin', async () => {
    const good = await logout(new Request('https://www.qa.alummahnow.net/auth/logout?next=https%3A%2F%2Fauth.qa.alummahnow.net%2Flogout%3Fstep%3D2'), { cfg, secret: SECRET });
    expect(good.headers.get('Location')).toBe('https://auth.qa.alummahnow.net/logout?step=2');
    const bad = await logout(new Request('https://www.qa.alummahnow.net/auth/logout?next=https%3A%2F%2Fevil.example'), { cfg, secret: SECRET });
    expect(bad.headers.get('Location')).toBe('https://auth.qa.alummahnow.net/logout?return=https%3A%2F%2Fwww.qa.alummahnow.net%2Fen%2F');
    const notLogout = await logout(new Request('https://www.qa.alummahnow.net/auth/logout?next=https%3A%2F%2Fauth.qa.alummahnow.net%2Fauthorize'), { cfg, secret: SECRET });
    expect(notLogout.headers.get('Location')).toBe('https://auth.qa.alummahnow.net/logout?return=https%3A%2F%2Fwww.qa.alummahnow.net%2Fen%2F');
  });

  it('a GET without next is single sign-out (not www alone), back to the page language', async () => {
    const res = await logout(new Request('https://www.qa.alummahnow.net/auth/logout?locale=ar'), { cfg, secret: SECRET });
    expect(res.status).toBe(302);
    expect(res.headers.get('Location')).toBe('https://auth.qa.alummahnow.net/logout?return=https%3A%2F%2Fwww.qa.alummahnow.net%2Far%2F');
    expect(res.headers.get('Set-Cookie')).toContain(`${SESSION_COOKIE}=; Path=/; Max-Age=0`);
  });
});

describe('access token verification', () => {
  it('accepts a valid token from the issuer and maps properties', async () => {
    const { publicKey, privateKey } = await generateKeyPair('ES256');
    const jwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), kid: 'k', alg: 'ES256' }] });
    const sign = (iss: string, exp = '1h', aud: string | null = cfg.clientId) => {
      const jwt = new SignJWT({ mode: 'access', type: 'user', properties: { id: 'u1', email: 'a@x', name: 'Amina', roles: ['Moderator'] } })
        .setProtectedHeader({ alg: 'ES256', kid: 'k' })
        .setSubject('user:u1').setIssuer(iss).setIssuedAt().setExpirationTime(exp);
      return (aud === null ? jwt : jwt.setAudience(aud)).sign(privateKey);
    };
    expect(await sessionFromAccessToken(await sign(cfg.authUrl), cfg, jwks)).toEqual({ sub: 'u1', name: 'Amina', email: 'a@x', roles: ['Moderator'] });
    await expect(sessionFromAccessToken(await sign('https://evil.example'), cfg, jwks)).rejects.toThrow();
    await expect(sessionFromAccessToken(await sign(cfg.authUrl, '-1m'), cfg, jwks)).rejects.toThrow();
  });

  it('refuses a token made for another app, for an API resource, or with no audience', async () => {
    const { publicKey, privateKey } = await generateKeyPair('ES256');
    const jwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), kid: 'k', alg: 'ES256' }] });
    const sign = (aud: string | null) => {
      const jwt = new SignJWT({ mode: 'access', type: 'user', properties: { id: 'u1' } })
        .setProtectedHeader({ alg: 'ES256', kid: 'k' })
        .setSubject('user:u1').setIssuer(cfg.authUrl).setIssuedAt().setExpirationTime('1h');
      return (aud === null ? jwt : jwt.setAudience(aud)).sign(privateKey);
    };
    for (const aud of ['videos-web', 'https://videos.api.qa.alummahnow.net', 'https://mcp.qa.alummahnow.net/mcp', null]) {
      await expect(sessionFromAccessToken(await sign(aud), cfg, jwks), String(aud)).rejects.toThrow();
    }
  });
});

describe('/auth/me periodic re-check (AlUmmahNow#722)', () => {
  const NOW = 1_800_000_000_000;
  const nowSec = NOW / 1000;
  const verify = async (t: string) => ({
    sub: t.startsWith('other') ? 'u2' : 'u1',
    name: t === 'acc2' ? 'Amina Updated' : 'Amina',
    email: 'a@x',
    roles: t === 'acc2' ? ['Viewer'] : ['Admin'],
  });

  async function makeSessionCookie(overrides: Partial<Session> = {}) {
    const s: Session = {
      sub: 'u1',
      name: 'Amina',
      email: 'a@x',
      roles: ['Admin'],
      exp: nowSec + 3600,
      v: SESSION_VERSION,
      checked: nowSec - RECHECK_SEC - 1,
      profile: null,
      tok: { access: 'acc1', accessExp: nowSec + 600, refresh: 'u1:r1' },
      ...overrides,
    };
    return `${SESSION_COOKIE}=${await seal(SECRET, { ...s })}`;
  }

  const meReq = (cookieHeader: string) => new Request('https://www.qa.alummahnow.net/auth/me', { headers: { Cookie: cookieHeader } });

  it('fresh session (< 5 min since last check): stays signed in with no Auth /token call and no Set-Cookie', async () => {
    const freshCookie = await makeSessionCookie({ checked: nowSec - RECHECK_SEC + 1 });
    expect(needsRecheck({ checked: nowSec - RECHECK_SEC + 1 }, nowSec)).toBe(false);
    expect(needsRecheck({ checked: nowSec - RECHECK_SEC }, nowSec)).toBe(true);
    expect(needsRecheck({ checked: undefined }, nowSec)).toBe(true);

    const urls: string[] = [];
    const fetchImpl = (async (url: string) => {
      urls.push(url);
      if (url.includes('/api/profiles/')) return new Response('', { status: 404 });
      return new Response('unexpected', { status: 500 });
    }) as typeof fetch;

    const res = await me(meReq(freshCookie), { cfg, secret: SECRET, fetchImpl, verify, now: () => NOW });
    expect(await res.json()).toEqual({
      signedIn: true,
      sub: 'u1',
      name: 'Amina',
      email: 'a@x',
      roles: ['Admin'],
      canEditContent: true,
      profile: null,
    });
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    expect(res.headers.get('Vary')).toBe('Cookie');
    expect(res.headers.getSetCookie()).toEqual([]);
    expect(urls.some((u) => u.endsWith('/token'))).toBe(false);
  });

  it('due re-check success: refreshes at Auth, rotates cookie preserving expiry, refreshes claims, and does not re-check again within 5 min', async () => {
    const staleCookie = await makeSessionCookie({ checked: nowSec - RECHECK_SEC });
    let tokenCalls = 0;
    let sentBody: URLSearchParams | undefined;
    const fetchImpl = (async (url: string, init: RequestInit = {}) => {
      if (url === `${cfg.authUrl}/token`) {
        tokenCalls++;
        sentBody = new URLSearchParams(String(init.body));
        return Response.json({ access_token: 'acc2', refresh_token: 'u1:r2', expires_in: 900 });
      }
      if (url.includes('/api/profiles/')) return new Response('', { status: 404 });
      return new Response('not found', { status: 404 });
    }) as typeof fetch;

    const res = await me(meReq(staleCookie), { cfg, secret: SECRET, fetchImpl, verify, now: () => NOW });
    expect(tokenCalls).toBe(1);
    expect(sentBody?.get('grant_type')).toBe('refresh_token');
    expect(sentBody?.get('refresh_token')).toBe('u1:r1');
    expect(sentBody?.get('client_id')).toBe(cfg.clientId);
    expect(await res.json()).toEqual({
      signedIn: true,
      sub: 'u1',
      name: 'Amina Updated',
      email: 'a@x',
      roles: ['Viewer'],
      canEditContent: false,
      profile: null,
    });

    const setCookie = res.headers.getSetCookie().find((c) => c.startsWith(`${SESSION_COOKIE}=`))!;
    expect(setCookie).toContain('Max-Age=3600');
    expect(setCookie).toContain('HttpOnly; Secure; SameSite=Lax');
    expect(setCookie.toLowerCase()).not.toContain('domain=');

    const rotated = await unseal<Session>(SECRET, readCookie(setCookie.split(';')[0]!, SESSION_COOKIE), nowSec);
    expect(rotated).toMatchObject({
      sub: 'u1',
      name: 'Amina Updated',
      roles: ['Viewer'],
      exp: nowSec + 3600,
      checked: nowSec,
      tok: { access: 'acc2', accessExp: nowSec + 900, refresh: 'u1:r2' },
    });

    // Next /auth/me within 5 minutes uses the rotated cookie without calling Auth /token again
    const res2 = await me(meReq(setCookie.split(';')[0]!), { cfg, secret: SECRET, fetchImpl, verify, now: () => NOW + 60_000 });
    expect(tokenCalls).toBe(1);
    expect(await res2.json()).toMatchObject({ signedIn: true, sub: 'u1', name: 'Amina Updated' });
    expect(res2.headers.getSetCookie()).toEqual([]);
  });

  it('revoked refresh token (HTTP 400 invalid_grant): signs user out and clears both session and hint cookies', async () => {
    const staleCookie = await makeSessionCookie();
    const urls: string[] = [];
    const fetchImpl = (async (url: string) => {
      urls.push(url);
      if (url === `${cfg.authUrl}/token`) {
        return Response.json({ error: 'invalid_grant', error_description: 'Refresh token has been used or expired' }, { status: 400 });
      }
      return new Response('unexpected', { status: 500 });
    }) as typeof fetch;

    const res = await me(meReq(staleCookie), { cfg, secret: SECRET, fetchImpl, verify, now: () => NOW });
    expect(await res.json()).toEqual({ signedIn: false });
    const cookies = res.headers.getSetCookie();
    expect(cookies).toContain(`${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`);
    expect(cookies).toContain(`${SIGNED_IN_HINT}=; Path=/; Max-Age=0; Secure; SameSite=Lax`);
    // Never fetches the videos profile once revoked
    expect(urls).toEqual([`${cfg.authUrl}/token`]);
  });

  it('network error, 5xx, 429, WAF/HTML 401-405, or non-invalid_grant 400: stays signed in without clearing cookie and retries later', async () => {
    const staleCookie = await makeSessionCookie();
    const outages: Array<() => Promise<Response>> = [
      async () => { throw new TypeError('fetch failed'); },
      async () => new Response('down', { status: 503 }),
      async () => new Response('slow down', { status: 429 }),
      async () => new Response('<html>blocked</html>', { status: 403 }),
      async () => new Response('unauthorized', { status: 401 }),
      async () => new Response('not found', { status: 404 }),
      async () => new Response('method not allowed', { status: 405 }),
      async () => new Response('', { status: 400 }),
      async () => Response.json({ error: 'invalid_client' }, { status: 400 }),
      async () => Response.json({ error: 'temporarily_unavailable' }, { status: 400 }),
    ];

    for (const failAuth of outages) {
      let tokenCalls = 0;
      let authUp = false;
      const fetchImpl = (async (url: string) => {
        if (url === `${cfg.authUrl}/token`) {
          tokenCalls++;
          if (!authUp) return failAuth();
          return Response.json({ access_token: 'acc2', refresh_token: 'u1:r2', expires_in: 900 });
        }
        return new Response('', { status: 404 });
      }) as typeof fetch;

      // During outage: stays signed in, cookie untouched
      const during = await me(meReq(staleCookie), { cfg, secret: SECRET, fetchImpl, verify, now: () => NOW });
      expect(await during.json()).toMatchObject({ signedIn: true, sub: 'u1', name: 'Amina', canEditContent: true });
      expect(during.headers.getSetCookie()).toEqual([]);
      expect(tokenCalls).toBe(1);

      // Once auth recovers, the next /auth/me retries (since `checked` was not updated) and rotates
      authUp = true;
      const after = await me(meReq(staleCookie), { cfg, secret: SECRET, fetchImpl, verify, now: () => NOW + 10_000 });
      expect(tokenCalls).toBe(2);
      expect(await after.json()).toMatchObject({ signedIn: true, sub: 'u1', name: 'Amina Updated' });
      expect(after.headers.getSetCookie().some((c) => c.startsWith(`${SESSION_COOKIE}=`))).toBe(true);
    }
  });

  it('legacy v3 session without `checked` re-checks immediately; missing refresh token or foreign sub clears session', async () => {
    // Legacy v3 cookie (has refresh token, no `checked`) triggers re-check immediately
    let tokenCalls = 0;
    const okFetch = (async (url: string) => {
      if (url === `${cfg.authUrl}/token`) {
        tokenCalls++;
        return Response.json({ access_token: 'acc2', refresh_token: 'u1:r2', expires_in: 900 });
      }
      return new Response('', { status: 404 });
    }) as typeof fetch;
    const legacy = await makeSessionCookie({ checked: undefined });
    const upgraded = await me(meReq(legacy), { cfg, secret: SECRET, fetchImpl: okFetch, verify, now: () => NOW });
    expect(tokenCalls).toBe(1);
    expect(await upgraded.json()).toMatchObject({ signedIn: true, sub: 'u1' });
    expect(upgraded.headers.getSetCookie().some((c) => c.startsWith(`${SESSION_COOKIE}=`))).toBe(true);

    // Due session without refresh token cannot be verified -> signed out + cookies cleared
    const noRt = await makeSessionCookie({ tok: { access: 'acc1', accessExp: nowSec + 600, refresh: null } });
    const clearedNoRt = await me(meReq(noRt), { cfg, secret: SECRET, fetchImpl: okFetch, verify, now: () => NOW });
    expect(await clearedNoRt.json()).toEqual({ signedIn: false });
    expect(clearedNoRt.headers.getSetCookie()).toContain(`${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`);

    // Refresh returning another user's token -> signed out + cookies cleared
    const foreignFetch = (async (url: string) => {
      if (url === `${cfg.authUrl}/token`) return Response.json({ access_token: 'other-tok', refresh_token: 'u2:r2' });
      return new Response('', { status: 404 });
    }) as typeof fetch;
    const foreign = await me(meReq(await makeSessionCookie()), { cfg, secret: SECRET, fetchImpl: foreignFetch, verify, now: () => NOW });
    expect(await foreign.json()).toEqual({ signedIn: false });
    expect(foreign.headers.getSetCookie()).toContain(`${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`);
  });

  it('JWKS/verify failure after Auth rotated the refresh token keeps session and persists the rotated refresh token', async () => {
    const staleCookie = await makeSessionCookie();
    const fetchImpl = (async (url: string) => {
      if (url === `${cfg.authUrl}/token`) return Response.json({ access_token: 'acc2', refresh_token: 'u1:r2', expires_in: 900 });
      return new Response('', { status: 404 });
    }) as typeof fetch;
    const failVerify = async () => { throw new Error('JWKS unreachable'); };

    const res = await me(meReq(staleCookie), { cfg, secret: SECRET, fetchImpl, verify: failVerify, now: () => NOW });
    expect(await res.json()).toMatchObject({ signedIn: true, sub: 'u1', name: 'Amina', roles: ['Admin'] });
    const setCookie = res.headers.getSetCookie().find((c) => c.startsWith(`${SESSION_COOKIE}=`))!;
    const saved = await unseal<Session>(SECRET, readCookie(setCookie.split(';')[0]!, SESSION_COOKIE), nowSec);
    // Saved the rotated refresh token so the next retry doesn't reuse the spent token, while keeping old claims and `checked` still due
    expect(saved?.tok?.refresh).toBe('u1:r2');
    expect(saved?.tok?.access).toBe('acc1');
    expect(saved?.checked).toBe(nowSec - RECHECK_SEC - 1);
  });
});
