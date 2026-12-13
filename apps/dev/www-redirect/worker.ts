/**
 * www.alummahnow.dev → https://alummahnow.dev (and www.qa / www.stage → their own host): every
 * request, whatever its method, gets a 301 to the same path and query on the apex.
 *
 * A Worker of its own, so the dev site stays static assets only: a visit to the apex runs no code,
 * and only a visit to a www host runs this. No bindings, no vars, no state.
 */
import { ENVIRONMENTS } from '../scripts/environments.ts';
import { securityHeaders } from '../scripts/security-headers.ts';

export function redirect(request: Request): Response {
  const url = new URL(request.url);
  // Only our own hosts are ever a target; an unknown one (`wrangler dev` on localhost) gets production
  const env = Object.values(ENVIRONMENTS).find((e) => e.www.host === url.hostname) ?? ENVIRONMENTS.production;
  const headers = new Headers(securityHeaders(env.indexable));
  // URL already percent-encoded the path and query, so Arabic ones are safe in a header
  headers.set('Location', `https://${env.host}${url.pathname}${url.search}`);
  // Without this, browsers may keep a 301 for good; a day keeps a mistake here fixable
  headers.set('Cache-Control', 'public, max-age=86400');
  return new Response(null, { status: 301, headers });
}

export default { fetch: redirect };
