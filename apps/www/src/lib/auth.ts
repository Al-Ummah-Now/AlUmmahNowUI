/**
 * Sign-in as a public OAuth client with PKCE S256 (SPEC §7). No client secret is used; the
 * sealed, host-only `__Host-aun_www` cookie (8 h) holds { sub, name, email, roles, exp, profile,
 * tok, checked }.
 *
 * Session lifetime & re-check: `/auth/me` re-checks the session with auth `/token` every
 * RECHECK_SEC (5 min) using the refresh token (rotated and re-sealed into the cookie). Single
 * sign-out revokes refresh tokens at auth, so even a copied cookie ends within 5 minutes; if auth
 * is temporarily unreachable, the user stays signed in and retries on a later request. When the
 * 8 h session ends while auth still has the browser signed in, the header's client probe signs in
 * again silently (prompt=none), so a live auth session never shows "Sign in" on www.
 */
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import type { SessionProfile } from '../../../../packages/render/src/profile-name';
import {
  RECHECK_SEC,
  needsRecheck as needsSessionRecheck,
  refreshRequestBody,
} from '../../../../packages/render/src/session-recheck';
import type { Config } from './env';
import { b64url } from './session';

/** The user's own videos profile, read once at sign-in with their access token (packages/render/src/profile-name.ts). */
export type { SessionProfile };
export { RECHECK_SEC, refreshRequestBody };

export const SESSION_COOKIE = '__Host-aun_www';
export const LOGIN_COOKIE = '__Host-aun_www_login';
export const SESSION_TTL_SEC = 8 * 60 * 60;
export const LOGIN_TTL_SEC = 10 * 60;

/**
 * Sessions sealed by older code lack fields the page needs (v2: `profile`, v3: `tok` for Continue
 * watching). readSession treats any other version as no session; the header's silent sign-in then
 * renews it without a click.
 */
export const SESSION_VERSION = 3;

/**
 * The user's tokens, kept only inside the sealed (AES-GCM, HttpOnly, `__Host-`) session cookie so
 * the Worker can read their own data from the videos API (Continue watching, src/lib/continue-watching.ts).
 * Never sent to the browser in readable form, never logged. The access token lives 15 minutes; the
 * Worker refreshes it with the refresh token (rotated each time) and re-seals the cookie. Sign-out
 * revokes the refresh token at auth.
 */
export interface SessionTokens {
  access: string;
  /** Unix seconds. */
  accessExp: number;
  refresh: string | null;
}

export interface Session {
  sub: string;
  name: string | null;
  email: string | null;
  roles: string[];
  exp: number;
  v?: number;
  /** Unix seconds of the last successful check with auth (sign-in or token refresh). */
  checked?: number;
  profile?: SessionProfile | null;
  tok?: SessionTokens | null;
}

export const needsRecheck = (session: Pick<Session, 'checked'>, nowSec = Math.floor(Date.now() / 1000)) => needsSessionRecheck(session.checked, nowSec);

export interface LoginState {
  state: string;
  verifier: string;
  returnTo: string;
  exp: number;
  /** prompt=none: any failure returns to `returnTo` anonymously (no error page, no retry). */
  silent?: boolean;
}

/**
 * OIDC prompt values www forwards to /authorize. `none` = silent sign-in (client probe,
 * account switch), `login` = "Add another account". Anything else (including
 * select_account) is dropped: the normal sign-in path never forces a chooser.
 */
export type Prompt = 'none' | 'login';
export function parsePrompt(raw: string | null | undefined): Prompt | undefined {
  return raw === 'none' || raw === 'login' ? raw : undefined;
}

/**
 * Open-redirect guard: only a same-site relative path survives ("/ar/articles/?page=2").
 * Anything absolute, protocol-relative, backslashed or with control characters → fallback.
 */
export function safeReturnPath(raw: string | null | undefined, fallback = '/'): string {
  if (!raw || raw.length > 512) return fallback;
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\')) return fallback;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(raw)) return fallback;
  try {
    const base = 'https://return.invalid';
    const url = new URL(raw, base);
    if (url.origin !== base) return fallback;
    if (url.pathname.startsWith('/auth/')) return fallback;
    // Check the normalised result too: '/..//evil.example' normalises to '//evil.example'
    const out = `${url.pathname}${url.search}${url.hash}`;
    if (!out.startsWith('/') || out.startsWith('//') || out.includes('\\')) return fallback;
    return out;
  } catch {
    return fallback;
  }
}

/** "Super Admin" → "super_admin", "content-editor" → "content_editor" */
export function normalizeRole(role: string): string {
  return role.trim().toLowerCase().replace(/[\s-]+/g, '_');
}

// Scholar: writes their own articles in the CMS (AlUmmahNowCMS docs/SCHOLARS.md).
const EDITOR_ROLES = new Set(['super_admin', 'admin', 'moderator', 'scholar']);
export function canEditContent(roles: readonly string[]): boolean {
  return roles.some((r) => EDITOR_ROLES.has(normalizeRole(r)));
}

export function randomToken(bytes = 32): string {
  return b64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

export async function codeChallenge(verifier: string): Promise<string> {
  return b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
}

export const redirectUri = (cfg: Config) => `${cfg.siteUrl}/auth/callback`;

export function authorizeUrl(cfg: Config, state: string, challenge: string, locale?: string, prompt?: Prompt): string {
  const url = new URL(`${cfg.authUrl}/authorize`);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', cfg.clientId);
  url.searchParams.set('redirect_uri', redirectUri(cfg));
  url.searchParams.set('state', state);
  url.searchParams.set('code_challenge', challenge);
  url.searchParams.set('code_challenge_method', 'S256');
  if (locale) {
    // The sign-in pages take their language only from ?lang= (ui_locales is the OIDC name)
    url.searchParams.set('lang', locale);
    url.searchParams.set('ui_locales', locale);
  }
  if (prompt) url.searchParams.set('prompt', prompt);
  return url.toString();
}

export function tokenRequestBody(cfg: Config, code: string, verifier: string): URLSearchParams {
  return new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectUri(cfg),
    client_id: cfg.clientId,
    code_verifier: verifier,
  });
}

/** An access token's lifetime from the token answer: `expires_in`, else the JWT's own `exp`, else 15 minutes. */
export function accessExpiry(access: string, expiresIn: unknown, nowSec: number): number {
  if (typeof expiresIn === 'number' && Number.isFinite(expiresIn) && expiresIn > 0) return nowSec + Math.floor(expiresIn);
  try {
    const part = access.split('.')[1] ?? '';
    const json = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/'))) as { exp?: unknown };
    if (typeof json.exp === 'number') return json.exp;
  } catch {
    // not a JWT
  }
  return nowSec + 900;
}

export function logoutUrl(cfg: Config, returnTo: string): string {
  const url = new URL(`${cfg.authUrl}/logout`);
  url.searchParams.set('return', returnTo);
  return url.toString();
}

const jwks = new Map<string, JWTVerifyGetKey>();
function remoteJwks(authUrl: string): JWTVerifyGetKey {
  let set = jwks.get(authUrl);
  if (!set) {
    set = createRemoteJWKSet(new URL(`${authUrl}/.well-known/jwks.json`), { cooldownDuration: 30_000, cacheMaxAge: 10 * 60_000 });
    jwks.set(authUrl, set);
  }
  return set;
}

interface AccessClaims {
  mode?: string;
  type?: string;
  sub?: string;
  properties?: { id?: string; email?: string; name?: string; roles?: unknown };
}

/**
 * Verifies an access token (signature via JWKS, iss, aud, exp) and extracts the session fields.
 * `aud` must be www's own client id: a token issued to another app, or to an API resource (an
 * agent's token, wiki AUN-AGENTS), is not a www sign-in.
 */
export async function sessionFromAccessToken(
  token: string,
  cfg: Config,
  getKey: JWTVerifyGetKey = remoteJwks(cfg.authUrl),
): Promise<Omit<Session, 'exp'>> {
  const { payload } = await jwtVerify<AccessClaims>(token, getKey, { issuer: cfg.authUrl, audience: cfg.clientId, requiredClaims: ['exp', 'sub', 'aud'] });
  if (payload.mode && payload.mode !== 'access') throw new Error('not an access token');
  const p = payload.properties ?? {};
  const roles = Array.isArray(p.roles) ? p.roles.filter((r): r is string => typeof r === 'string').slice(0, 20) : [];
  return {
    sub: String(p.id ?? payload.sub),
    name: typeof p.name === 'string' && p.name.trim() ? p.name.trim().slice(0, 120) : null,
    email: typeof p.email === 'string' ? p.email.slice(0, 200) : null,
    roles,
  };
}

export function cookie(name: string, value: string, maxAge: number, path = '/'): string {
  // __Host-: Secure, Path=/, no Domain (browsers allow Secure cookies on http://localhost)
  return `${name}=${value}; Path=${path}; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
}
export const clearCookie = (name: string) => cookie(name, '', 0);

/**
 * Not a secret, readable by scripts: "this browser has a www session". The pre-paint head
 * script (theme-mode.ts) turns it into <html data-signed-in>, so the edge-cached HTML (the
 * same for every visitor) shows the signed-in hero and header from the first paint. Set with
 * the session, cleared on sign-out; site.ts corrects it from /auth/me on every page.
 */
export const SIGNED_IN_HINT = 'aun_www_si';
export const hintCookie = (on: boolean) => `${SIGNED_IN_HINT}=${on ? '1' : ''}; Path=/; Max-Age=${on ? SESSION_TTL_SEC : 0}; Secure; SameSite=Lax`;
