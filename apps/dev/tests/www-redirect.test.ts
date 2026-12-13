import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseJsonc } from '../../www/scripts/jsonc';
import { checkWwwConfig } from '../scripts/check-wrangler-config';
import { headersFile } from '../scripts/env-files';
import worker from '../www-redirect/worker';

const ask = (url: string, init?: RequestInit) => worker.fetch(new Request(url, init));
const location = (url: string, init?: RequestInit) => ask(url, init).headers.get('location');

describe('www → apex redirect', () => {
  it('is a 301 to the apex with the same path and query', () => {
    const res = ask('https://www.alummahnow.dev/en/contact/?topic=general&q=a%20b&q=');
    expect(res.status).toBe(301);
    expect(res.headers.get('location')).toBe('https://alummahnow.dev/en/contact/?topic=general&q=a%20b&q=');
    expect(location('https://www.alummahnow.dev')).toBe('https://alummahnow.dev/');
    expect(location('https://www.alummahnow.dev/en')).toBe('https://alummahnow.dev/en');
  });

  it('keeps each environment on its own host', () => {
    expect(location('https://www.qa.alummahnow.dev/ar/?x=1')).toBe('https://qa.alummahnow.dev/ar/?x=1');
    expect(location('https://www.stage.alummahnow.dev/ar/?x=1')).toBe('https://stage.alummahnow.dev/ar/?x=1');
  });

  it('goes straight to https', () => {
    expect(location('http://www.alummahnow.dev/en/')).toBe('https://alummahnow.dev/en/');
  });

  it.each(['HEAD', 'POST', 'PUT', 'DELETE', 'OPTIONS'])('redirects %s too, with no body', async (method) => {
    const res = ask('https://www.alummahnow.dev/en/?a=1', { method });
    expect(res.status).toBe(301);
    expect(res.headers.get('location')).toBe('https://alummahnow.dev/en/?a=1');
    expect(await res.text()).toBe('');
  });

  it('percent-encodes Arabic paths and queries, once', () => {
    const encoded = `/ar/${encodeURIComponent('تواصل')}/?q=${encodeURIComponent('مرئي')}`;
    expect(location('https://www.alummahnow.dev/ar/تواصل/?q=مرئي')).toBe(`https://alummahnow.dev${encoded}`);
    expect(location(`https://www.alummahnow.dev${encoded}`)).toBe(`https://alummahnow.dev${encoded}`);
  });

  it('never leaves our hosts', () => {
    for (const path of ['//evil.example/', '/@evil.example', '/%2F%2Fevil.example', '/\\evil.example']) {
      expect(new URL(location(`https://www.alummahnow.dev${path}`)!).host, path).toBe('alummahnow.dev');
    }
    expect(location('https://www.evil.example/en/')).toBe('https://alummahnow.dev/en/');
  });

  it("sends exactly the site's security headers, noindex only off production", () => {
    for (const [env, host] of [['production', 'www.alummahnow.dev'], ['stage', 'www.stage.alummahnow.dev'], ['qa', 'www.qa.alummahnow.dev']] as const) {
      const headers = ask(`https://${host}/`).headers;
      const site = headersFile(env).split('\n\n')[0]!.split('\n').filter((l) => l.startsWith('  ')).map((l) => l.trim());
      expect(site.some((l) => l.startsWith('Strict-Transport-Security: '))).toBe(true);
      for (const line of site) {
        const at = line.indexOf(': ');
        expect(headers.get(line.slice(0, at)), `${env} ${line}`).toBe(line.slice(at + 2));
      }
      expect(headers.has('x-robots-tag')).toBe(env !== 'production');
    }
  });
});

describe('www redirect wrangler config', () => {
  const config = () => parseJsonc(readFileSync(new URL('../www-redirect/wrangler.jsonc', import.meta.url), 'utf8')) as Record<string, never>;

  it('passes the check', () => {
    expect(checkWwwConfig(config())).toEqual([]);
  });
  it('refuses the apex as a host, a binding or a missing env', () => {
    expect(checkWwwConfig({ ...config(), routes: [{ pattern: 'alummahnow.dev', custom_domain: true }] })).toEqual([
      'production: routes must be exactly one custom domain www.alummahnow.dev',
    ]);
    expect(checkWwwConfig({ ...config(), vars: { A: 'b' } })).toEqual(['production: vars must not be set (no data, no secrets)']);
    expect(checkWwwConfig({ ...config(), env: {} })).toEqual(['qa: missing', 'stage: missing']);
  });
});
