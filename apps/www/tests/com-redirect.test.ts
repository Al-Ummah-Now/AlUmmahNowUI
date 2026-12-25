import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import worker from '../com-redirect/worker';
import { parseJsonc } from '../scripts/jsonc';

describe('alummahnow.com → www.alummahnow.net', () => {
  const location = (url: string, init?: RequestInit) => {
    const res = worker.fetch(new Request(url, init));
    expect(res.status).toBe(301);
    return res.headers.get('Location');
  };

  it('keeps the path and query, on both names and for every method', () => {
    expect(location('https://alummahnow.com/')).toBe('https://www.alummahnow.net/');
    expect(location('https://www.alummahnow.com/en/articles/?page=2&x=%20y')).toBe('https://www.alummahnow.net/en/articles/?page=2&x=%20y');
    expect(location('https://alummahnow.com/ar/تواصل/')).toBe(`https://www.alummahnow.net/ar/${encodeURIComponent('تواصل')}/`);
    expect(location('https://alummahnow.com/en/', { method: 'POST', body: 'x' })).toBe('https://www.alummahnow.net/en/');
  });

  it('never leaves our site, whatever the path looks like', () => {
    for (const path of ['//example.com/', '/\\example.com', '/@example.com', '/.example.com']) {
      expect(new URL(location(`https://alummahnow.com${path}`)!).origin).toBe('https://www.alummahnow.net');
    }
  });

  it('can be corrected: browsers keep it for a day', () => {
    expect(worker.fetch(new Request('https://alummahnow.com/')).headers.get('Cache-Control')).toBe('public, max-age=86400');
  });

  it('is deployed on the two .com names only, with nothing bound', () => {
    const config = parseJsonc<Record<string, unknown>>(readFileSync(new URL('../com-redirect/wrangler.jsonc', import.meta.url), 'utf8'));
    expect(config.routes).toEqual([
      { pattern: 'alummahnow.com', custom_domain: true },
      { pattern: 'www.alummahnow.com', custom_domain: true },
    ]);
    expect(config.workers_dev).toBe(false);
    expect(Object.keys(config).sort()).toEqual(['$schema', 'compatibility_date', 'main', 'name', 'preview_urls', 'routes', 'workers_dev']);
  });
});
