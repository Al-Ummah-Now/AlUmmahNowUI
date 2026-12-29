/**
 * Local E2E stand-in for api-videos (the site registry, videos, community posts) and the auth
 * server (authorize, token, jwks, logout) on one port, and the viewer's profile (own and public view). It behaves like the real ones where the
 * tests look: /authorize only returns to an exact /auth/callback of a site it knows (as auth's
 * registry check does), refresh tokens are revoked by /logout.
 *   node --experimental-strip-types e2e/stub-api.ts
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { STUB_PORT, stubSites, CREDITED_VIDEO, VIDEOS, SHORTS, POSTS, QAF_POSTS, CHANNEL_ID, HOSTS, SITE_PAGE } from './stub-data.ts';

const ORIGIN = `http://localhost:${STUB_PORT}`;
const { privateKey, publicKey } = await generateKeyPair('ES256');
const jwk = { ...(await exportJWK(publicKey)), kid: 'stub', alg: 'ES256', use: 'sig' };
const codes = new Map<string, string>();
const liveRefresh = new Set<string>();
let counter = 0;

const send = (res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) => {
  res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
  res.end(body === null ? '' : JSON.stringify(body));
};
const redirect = (res: ServerResponse, location: string) => {
  res.writeHead(302, { Location: location });
  res.end();
};
const readBody = (req: IncomingMessage) => new Promise<string>((ok) => {
  let data = '';
  req.on('data', (c) => (data += c));
  req.on('end', () => ok(data));
});

/** Like Auth: the token's audience is the app that asked for it (the sites check it, AlUmmahNowUI#172). */
async function accessToken(clientId: string): Promise<string> {
  return new SignJWT({ mode: 'access', type: 'user', properties: { id: 'usr_viewer', name: 'Test Viewer', email: 'viewer@example.com' } })
    .setProtectedHeader({ alg: 'ES256', kid: 'stub' })
    .setIssuer(ORIGIN)
    .setAudience(clientId)
    .setSubject('user:usr_viewer')
    .setExpirationTime('15m')
    .sign(privateKey);
}

createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', ORIGIN);
  const p = url.pathname;
  try {
    // ---- api-videos ----
    let m = /^\/api\/sites\/by-host\/([^/]+)\/pages\/([^/]+)$/.exec(p);
    if (m) {
      const ok = decodeURIComponent(m[1] as string).startsWith(HOSTS.both.split(':')[0] as string) && m[2] === SITE_PAGE.slug;
      return ok ? send(res, 200, { page: SITE_PAGE }, { 'Cache-Control': 'no-store' }) : send(res, 404, { error: 'page_not_found' });
    }
    m = /^\/api\/sites\/by-host\/([^/]+)$/.exec(p);
    if (m) {
      const host = decodeURIComponent(m[1] as string);
      const entry = stubSites()[host];
      if (!entry) return send(res, 404, { error: 'site_not_found' });
      return send(res, 200, entry, { 'Cache-Control': 'no-store' });
    }
    m = /^\/api\/channels\/([^/]+)\/videos$/.exec(p);
    if (m) return send(res, 200, { data: m[1] !== CHANNEL_ID ? [] : url.searchParams.get('collaborations') === 'false' ? VIDEOS : [CREDITED_VIDEO, ...VIDEOS], cursor: '' });
    m = /^\/api\/channels\/([^/]+)\/shorts$/.exec(p);
    if (m) return send(res, 200, { data: m[1] === CHANNEL_ID ? SHORTS : [], cursor: '' });
    m = /^\/api\/videos\/([^/]+)$/.exec(p);
    if (m) {
      const v = [CREDITED_VIDEO, ...VIDEOS].find((x) => x.id === m?.[1]);
      return v ? send(res, 200, v) : send(res, 404, { error: 'not_found' });
    }
    m = /^\/api\/community\/channels\/([^/]+)\/posts(?:\/([^/]+))?$/.exec(p);
    if (m) {
      if (m[1] !== CHANNEL_ID) return send(res, 200, { posts: [], pagination: { hasNext: false } });
      if (m[2]) {
        const post = POSTS.find((x) => x.id === m?.[2]) ?? QAF_POSTS.find((x) => x.id === m?.[2]);
        return post ? send(res, 200, post) : send(res, 404, { error: 'Post not found' });
      }
      // Paged like api-videos (newest first, `total` and `hasNext`)
      const page = Math.max(Number(url.searchParams.get('page')) || 1, 1);
      const limit = Math.min(Math.max(Number(url.searchParams.get('limit')) || 20, 1), 50);
      const rows = POSTS.slice((page - 1) * limit, page * limit);
      return send(res, 200, { posts: rows, pagination: { page, limit, total: POSTS.length, hasNext: page * limit < POSTS.length } });
    }
    // The viewer's videos profile, as api-videos answers it: the own view (bearer, first/last name per
    // language) and the public view. Auth's token names them in Latin only ('Test Viewer').
    if (p === '/api/profile') {
      if (!/^Bearer \S+/.test(req.headers.authorization ?? '')) return send(res, 401, { error: 'unauthorized' });
      return send(res, 200, { result: { profile: { id: 'usr_viewer', displayName: 'Test Viewer', displayNameLocalized: { en: 'Test Viewer', ar: 'مشاهد التجربة' }, firstName: 'Test', lastName: 'Viewer' } } });
    }
    if (p === '/api/profiles/usr_viewer') return send(res, 200, { result: { profile: { id: 'usr_viewer', displayName: 'Test Viewer', displayNameLocalized: { en: 'Test Viewer', ar: 'مشاهد التجربة' } } } });
    // ---- auth ----
    if (p === '/.well-known/jwks.json') return send(res, 200, { keys: [jwk] });
    if (p === '/authorize') {
      const redirectUri = url.searchParams.get('redirect_uri') ?? '';
      const callback = /^https?:\/\/([^/]+)\/auth\/callback$/.exec(redirectUri);
      const host = callback?.[1]?.replace(/:\d+$/, '');
      // As auth: only the exact callback of a known, live site (never a pattern)
      if (!host || stubSites()[host]?.site?.status !== 'live' || stubSites()[host]?.site?.primaryHost !== callback?.[1]) return send(res, 400, { error: 'invalid_redirect_uri' });
      if (url.searchParams.get('code_challenge_method') !== 'S256') return send(res, 400, { error: 'pkce_required' });
      const code = `code-${++counter}`;
      codes.set(code, redirectUri);
      return redirect(res, `http://${stubSites()[host]?.site?.primaryHost}/auth/callback?code=${code}&state=${encodeURIComponent(url.searchParams.get('state') ?? '')}`);
    }
    if (p === '/token' && req.method === 'POST') {
      const form = new URLSearchParams(await readBody(req));
      if (form.get('grant_type') === 'authorization_code') {
        const code = form.get('code') ?? '';
        if (codes.get(code) !== form.get('redirect_uri') || !form.get('code_verifier')) return send(res, 400, { error: 'invalid_grant' });
        codes.delete(code);
        const rt = `rt-${++counter}`;
        liveRefresh.add(rt);
        return send(res, 200, { access_token: await accessToken(form.get('client_id') ?? ''), refresh_token: rt });
      }
      if (form.get('grant_type') === 'refresh_token') {
        const rt = form.get('refresh_token') ?? '';
        if (!liveRefresh.has(rt)) return send(res, 400, { error: 'invalid_grant' });
        liveRefresh.delete(rt);
        const next = `rt-${++counter}`;
        liveRefresh.add(next);
        return send(res, 200, { access_token: await accessToken(form.get('client_id') ?? ''), refresh_token: next });
      }
      return send(res, 400, { error: 'unsupported_grant_type' });
    }
    if (p === '/logout') {
      liveRefresh.clear();
      // As auth: only back to a site this stub knows
      const back = new URL(url.searchParams.get('return') ?? '/', ORIGIN);
      const site = stubSites()[back.hostname]?.site;
      return site?.primaryHost ? redirect(res, `http://${site.primaryHost}${back.pathname.replace(/[^\w/-]/g, '')}`) : send(res, 400, { error: 'invalid_return' });
    }
    if (p === '/healthz') return send(res, 200, { ok: true });
    return send(res, 404, { error: 'not_found' });
  } catch (error) {
    console.error(error);
    return send(res, 500, { error: 'internal_error' });
  }
}).listen(STUB_PORT, () => console.log(`stub api + auth on ${ORIGIN}`));
