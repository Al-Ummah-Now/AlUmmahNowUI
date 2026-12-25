/**
 * Post-deploy smoke of alummahnow.com → www.alummahnow.net (com-redirect/worker.ts), both names:
 *   node --experimental-strip-types scripts/release/com-smoke.ts
 *
 * The first deploy creates the DNS records and the certificates, which takes minutes: until a name
 * answers at all this waits up to PROVISION_MS. It asks the zone's own nameservers, because one early
 * "no such name" would stay in the runner's resolver. After that, wrong answers get SETTLE_MS.
 */
import { Resolver, resolve4, resolveNs } from 'node:dns/promises';
import { request } from 'node:https';

const ZONE = 'alummahnow.com';
const HOSTS = [ZONE, `www.${ZONE}`];
const TARGET = 'https://www.alummahnow.net';
const PROVISION_MS = 12 * 60_000;
const SETTLE_MS = 90_000;
const RETRY_MS = 10_000;

const CASES: [method: string, path: string][] = [
  ['GET', '/'],
  ['GET', '/en/articles/?utm_source=smoke&q=a%20b'],
  ['GET', `/ar/${encodeURIComponent('تواصل')}/`],
  ['HEAD', '/en/'],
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

/** One HTTPS request to `address` as `host` (SNI, certificate check and Host header), never following. */
function ask(address: string, host: string, method: string, path: string): Promise<{ status: number; location?: string }> {
  return new Promise((done, fail) => {
    const req = request(
      { host: address, servername: host, method, path, agent: false, headers: { Host: host, 'User-Agent': 'al-ummah-now-www-smoke' }, signal: AbortSignal.timeout(10_000) },
      (res) => {
        res.resume();
        done({ status: res.statusCode ?? 0, location: res.headers.location });
      },
    );
    req.on('error', fail);
    req.end();
  });
}

async function check(host: string): Promise<{ what: string; ok: boolean }[]> {
  const address = await addressOf(host);
  const out: { what: string; ok: boolean }[] = [];
  for (const [method, path] of CASES) {
    const { status, location } = await ask(address, host, method, path);
    // 52x and 530 come from the edge while it doesn't know the new host yet, not from the Worker
    if (status >= 520) throw new Error(`the edge answered ${status}`);
    out.push({ what: `${method} https://${host}${path} → 301 ${TARGET}${path} (got ${status} ${location})`, ok: status === 301 && location === `${TARGET}${path}` });
  }
  return out;
}

async function smoke(host: string): Promise<boolean> {
  const startedAt = Date.now();
  let answeredAt: number | null = null;
  for (;;) {
    let results: { what: string; ok: boolean }[] = [];
    let why = '';
    try {
      results = await check(host);
      answeredAt ??= Date.now();
    } catch (error) {
      why = error instanceof Error ? error.message : String(error);
    }
    const good = results.length > 0 && results.every((r) => r.ok);
    if (good || Date.now() >= (answeredAt ? answeredAt + SETTLE_MS : startedAt + PROVISION_MS)) {
      for (const r of results) process.stdout.write(`${r.ok ? 'PASS' : 'FAIL'}  ${r.what}\n`);
      if (!good) process.stderr.write(`::error::redirect smoke failed on https://${host}${why ? `: ${why}` : ''}\n`);
      return good;
    }
    process.stdout.write(`wait  ${host}: ${why || 'not every answer is right yet'}; asking again in ${RETRY_MS / 1000} s\n`);
    await sleep(RETRY_MS);
  }
}

const passed = await Promise.all(HOSTS.map(smoke));
process.exit(passed.every(Boolean) ? 0 : 1);
