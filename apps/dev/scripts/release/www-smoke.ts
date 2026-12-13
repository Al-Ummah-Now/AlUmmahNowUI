/**
 * Post-deploy smoke of the www → apex redirect (www-redirect/worker.ts):
 *   node --experimental-strip-types scripts/release/www-smoke.ts --env qa|stage|production
 *
 * Path and query kept, Arabic paths encoded, HEAD and POST redirected too, security headers on.
 *
 * The first deploy to an environment creates the DNS record and the certificate, which takes
 * minutes: until the host answers at all, this waits up to PROVISION_MS. It asks the zone's own
 * nameservers, because one early "no such name" would stay in the runner's resolver for half an
 * hour. Once the host answers, wrong answers get SETTLE_MS (an older version still on the edge).
 */
import { Resolver, resolve4, resolveNs } from 'node:dns/promises';
import { request } from 'node:https';
import type { IncomingHttpHeaders } from 'node:http';
import { ENVIRONMENTS, ZONE, parseEnvArg, type EnvName } from '../environments.ts';
import { securityHeaders } from '../security-headers.ts';

const { host: apex, www, indexable } = ENVIRONMENTS[parseEnvArg(process.argv.slice(2)) as EnvName];
const PROVISION_MS = 12 * 60_000;
const SETTLE_MS = 90_000;
const RETRY_MS = 10_000;

const CASES: [method: string, path: string][] = [
  ['GET', '/'],
  ['GET', '/en/contact/?utm_source=smoke&q=a%20b'],
  ['GET', `/ar/${encodeURIComponent('تواصل')}/?q=${encodeURIComponent('مرئي')}`],
  ['HEAD', '/en/?head=1'],
  ['POST', '/en/?post=1'],
];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function addressOf(host: string): Promise<string> {
  const nameservers = (await Promise.all((await resolveNs(ZONE)).map((ns) => resolve4(ns)))).flat();
  const resolver = new Resolver({ timeout: 5_000, tries: 2 });
  resolver.setServers(nameservers);
  const [address] = await resolver.resolve4(host);
  if (!address) throw new Error(`${host} has no address`);
  return address;
}

/** One HTTPS request to `address` as www.host (SNI, certificate check and Host header), never following. */
function ask(address: string, method: string, path: string): Promise<{ status: number; headers: IncomingHttpHeaders }> {
  return new Promise((done, fail) => {
    const req = request(
      { host: address, servername: www.host, method, path, agent: false, headers: { Host: www.host, 'User-Agent': 'al-ummah-now-dev-smoke' }, signal: AbortSignal.timeout(10_000) },
      (res) => {
        res.resume();
        done({ status: res.statusCode ?? 0, headers: res.headers });
      },
    );
    req.on('error', fail);
    req.end();
  });
}

async function check(address: string): Promise<{ what: string; ok: boolean }[]> {
  const out: { what: string; ok: boolean }[] = [];
  for (const [method, path] of CASES) {
    const { status, headers } = await ask(address, method, path);
    // 52x and 530 come from the edge while it doesn't know the new host yet, not from the Worker
    if (status >= 520) throw new Error(`the edge answered ${status}`);
    const want = `https://${apex}${path}`;
    out.push({ what: `${method} ${path} → 301 ${want} (got ${status} ${headers.location})`, ok: status === 301 && headers.location === want });
    const wrong = securityHeaders(indexable).filter(([name, value]) => headers[name.toLowerCase()] !== value);
    out.push({ what: `${method} ${path} security headers${wrong.length ? ` (wrong: ${wrong.map(([n]) => n).join(', ')})` : ''}`, ok: wrong.length === 0 });
    if (indexable) out.push({ what: `${method} ${path} has no X-Robots-Tag`, ok: !headers['x-robots-tag'] });
  }
  return out;
}

const startedAt = Date.now();
let answeredAt: number | null = null;
for (;;) {
  let results: { what: string; ok: boolean }[] | null = null;
  let why = '';
  try {
    results = await check(await addressOf(www.host));
    answeredAt ??= Date.now();
  } catch (error) {
    why = error instanceof Error ? error.message : String(error);
  }
  const good = results?.every((r) => r.ok) ?? false;
  const deadline = answeredAt ? answeredAt + SETTLE_MS : startedAt + PROVISION_MS;
  if (good || Date.now() >= deadline) {
    for (const r of results ?? []) process.stdout.write(`${r.ok ? 'PASS' : 'FAIL'}  ${r.what}\n`);
    if (good) break;
    process.stderr.write(`::error::www redirect smoke failed on https://${www.host}${why ? `: ${why}` : ''}\n`);
    process.exit(1);
  }
  process.stdout.write(`wait  ${why || 'not every answer is right yet'}; asking again in ${RETRY_MS / 1000} s\n`);
  await sleep(RETRY_MS);
}
process.stdout.write(`smoke passed on https://${www.host}\n`);
