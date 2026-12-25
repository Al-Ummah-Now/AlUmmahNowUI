/**
 * alummahnow.com and www.alummahnow.com → https://www.alummahnow.net: every request, whatever its
 * method, gets a 301 to the same path and query. The .com name is only held for the brand.
 *
 * A Worker of its own, so www's own release never depends on another zone. No bindings, vars or state.
 */
export const TARGET = 'https://www.alummahnow.net';

export function redirect(request: Request): Response {
  const url = new URL(request.url);
  return new Response(null, {
    status: 301,
    headers: {
      // URL already percent-encoded the path and query, so Arabic ones are safe in a header
      Location: `${TARGET}${url.pathname}${url.search}`,
      // Without this, browsers may keep a 301 for good; a day keeps a mistake here fixable
      'Cache-Control': 'public, max-age=86400',
      'Strict-Transport-Security': 'max-age=31536000',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export default { fetch: redirect };
