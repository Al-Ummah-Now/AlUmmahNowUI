/**
 * The security headers of alummahnow.dev, in one place for the site's generated `_headers`
 * (scripts/env-files.ts) and the www → apex redirect Worker (www-redirect/worker.ts). Pure: the
 * Worker bundles this file, so nothing from Node may be imported here.
 *
 * Nothing on the site is inline or third-party: scripts, styles and fonts are files on this origin.
 * The one exception is Cloudflare Web Analytics, which Cloudflare injects at the edge: its beacon
 * script and the address it reports to are allowed exactly, as www allows them (apps/www/src/lib/edge.ts).
 * Forms post nowhere (Contact links to the videos site's form), so form-action is 'none'.
 */
export const CF_ANALYTICS_SCRIPT = 'https://static.cloudflareinsights.com';
export const CF_ANALYTICS_CONNECT = 'https://cloudflareinsights.com';
export const CSP = [
  "default-src 'none'",
  `script-src 'self' ${CF_ANALYTICS_SCRIPT}`,
  "style-src 'self'",
  "img-src 'self'",
  "font-src 'self'",
  `connect-src 'self' ${CF_ANALYTICS_CONNECT}`,
  "manifest-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

/** Every response's headers; off production (`indexable` false) search engines are told to skip it. */
export function securityHeaders(indexable: boolean): [name: string, value: string][] {
  const headers: [string, string][] = [
    ['Content-Security-Policy', CSP],
    ['X-Content-Type-Options', 'nosniff'],
    ['Referrer-Policy', 'strict-origin-when-cross-origin'],
    ['Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()'],
    ['Cross-Origin-Opener-Policy', 'same-origin'],
    ['Strict-Transport-Security', 'max-age=31536000'],
  ];
  if (!indexable) headers.push(['X-Robots-Tag', 'noindex, nofollow']);
  return headers;
}
