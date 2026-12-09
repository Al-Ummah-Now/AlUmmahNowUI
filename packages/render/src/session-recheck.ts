/**
 * Periodic session re-check shared by apps/www and apps/sites: every RECHECK_SEC a sealed session
 * refreshes its token at auth `/token`. Single sign-out revokes refresh tokens at auth, so even a
 * copied cookie ends within 5 minutes; a network blip or auth outage keeps the session and retries
 * on the next request instead of signing users out.
 */

/** How often a sealed session is re-checked against auth (5 minutes). */
export const RECHECK_SEC = 5 * 60;

/** True when the session has not been checked within RECHECK_SEC (or carries no check timestamp). */
export function needsRecheck(checked: number | undefined, nowSec = Math.floor(Date.now() / 1000)): boolean {
  return typeof checked !== 'number' || nowSec - checked >= RECHECK_SEC;
}

export interface RefreshAuthConfig {
  authUrl: string;
  clientId: string;
}

export type RefreshFetcher = (url: string, init: RequestInit) => Promise<Response>;

export type RecheckResult =
  | { status: 'ok'; accessToken: string; refreshToken: string; expiresIn?: number }
  /** Auth explicitly refused the refresh token (revoked, expired, or invalid grant). */
  | { status: 'revoked' }
  /** Auth was unreachable or gave a transient error (network, timeout, 408, 429, 5xx): retry later. */
  | { status: 'unreachable'; error: unknown };

export function refreshRequestBody(cfg: RefreshAuthConfig, refreshToken: string): URLSearchParams {
  return new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken, client_id: cfg.clientId });
}

/**
 * Refreshes a session's token at `${cfg.authUrl}/token`.
 * Distinguishes an explicit auth refusal (`revoked`) from a transient/network failure (`unreachable`)
 * so callers clear the session on revocation but keep it signed in during an auth hiccup.
 */
export async function refreshWithAuth(
  cfg: RefreshAuthConfig,
  refreshToken: string,
  fetcher: RefreshFetcher = fetch,
  timeoutMs = 5_000,
): Promise<RecheckResult> {
  let res: Response;
  try {
    res = await fetcher(`${cfg.authUrl}/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: refreshRequestBody(cfg, refreshToken).toString(),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    return { status: 'unreachable', error };
  }

  if (res.status === 408 || res.status === 429 || res.status >= 500) {
    return { status: 'unreachable', error: new Error(`auth answered ${res.status}`) };
  }

  const json = (await res.json().catch(() => null)) as {
    access_token?: unknown;
    refresh_token?: unknown;
    expires_in?: unknown;
    error?: unknown;
  } | null;

  if (!res.ok) {
    if (json?.error === 'temporarily_unavailable' || json?.error === 'server_error') {
      return { status: 'unreachable', error: new Error(`auth answered ${res.status} ${json.error}`) };
    }
    return { status: 'revoked' };
  }

  if (!json || typeof json.access_token !== 'string' || !json.access_token) {
    return { status: 'unreachable', error: new Error('token response missing access_token') };
  }

  const rotated = typeof json.refresh_token === 'string' && json.refresh_token ? json.refresh_token : refreshToken;
  const expiresIn = typeof json.expires_in === 'number' && Number.isFinite(json.expires_in) && json.expires_in > 0 ? json.expires_in : undefined;
  return { status: 'ok', accessToken: json.access_token, refreshToken: rotated, ...(expiresIn !== undefined ? { expiresIn } : {}) };
}
