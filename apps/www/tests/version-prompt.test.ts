// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createVersionPrompt, DISMISS_DURATION_MS, hasUnsavedFormChanges, POLL_INTERVAL_MS } from '../src/scripts/version-prompt';
import { versionResponse } from '../src/lib/edge';

describe('www /version.json endpoint and Bunny-style reload prompt (AUN-RELEASE-NOTES §5)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    sessionStorage.clear();
    document.head.innerHTML = '<meta name="app-version" content="v2026.12.10" />';
    document.body.innerHTML = '';
    document.body.dataset.vpReady = 'A new version of Al Ummah Now is ready.';
    document.body.dataset.vpReload = 'Reload';
    document.body.dataset.vpLater = 'Later';
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('serves tiny edge-cached /version.json with ETag and 304 support', async () => {
    const req = new Request('https://www.alummahnow.net/version.json');
    const res = versionResponse(req, 'v2026.12.12');
    expect(res).not.toBeNull();
    expect(res!.status).toBe(200);
    expect(res!.headers.get('Cache-Control')).toBe('no-cache');
    expect(res!.headers.get('Cloudflare-CDN-Cache-Control')).toBe('public, max-age=60');
    expect(res!.headers.get('ETag')).toBe('"v2026.12.12"');
    expect(await res!.json()).toEqual({ version: 'v2026.12.12', app: 'www' });

    const cond = new Request('https://www.alummahnow.net/version.json', { headers: { 'If-None-Match': '"v2026.12.12"' } });
    const res304 = versionResponse(cond, 'v2026.12.12');
    expect(res304!.status).toBe(304);
  });

  it('shows the reload bar with Reload and Later only (no What’s new on public www), and respects Later dismissal', async () => {
    let now = 5_000_000;
    let remote = 'v2026.12.12';
    const reload = vi.fn();
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ version: remote }), { status: 200 }));

    const prompt = createVersionPrompt({
      fetchImpl: fetchImpl as unknown as typeof fetch,
      reload,
      now: () => now,
    });

    now += POLL_INTERVAL_MS;
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);

    const bar = document.querySelector<HTMLElement>('[data-version-bar]');
    expect(bar).not.toBeNull();
    expect(bar?.getAttribute('role')).toBe('status');
    expect(bar?.textContent).toContain('A new version of Al Ummah Now is ready.');
    expect(bar?.querySelector('[data-version-whats-new]')).toBeNull();
    expect(bar?.querySelector('a')).toBeNull();
    expect(reload).not.toHaveBeenCalled();

    // Later hides for 30 minutes
    bar?.querySelector<HTMLButtonElement>('[data-version-later]')?.click();
    expect(document.querySelector('[data-version-bar]')).toBeNull();

    now += 15 * 60_000;
    await prompt.check();
    expect(document.querySelector('[data-version-bar]')).toBeNull();

    // Newer version overrides dismissal
    remote = 'v2026.12.12.2';
    now += 60_000;
    await prompt.check();
    expect(document.querySelector('[data-version-bar]')?.getAttribute('data-version-bar')).toBe('v2026.12.12.2');

    // Dismiss again, wait 30 min -> reappears
    document.querySelector<HTMLButtonElement>('[data-version-later]')?.click();
    now += DISMISS_DURATION_MS + 1000;
    await prompt.check();
    expect(document.querySelector('[data-version-bar]')).not.toBeNull();

    prompt.destroy();
  });

  it('detects unsaved form changes and asks confirmation before reloading', async () => {
    document.body.innerHTML = '<form><input name="email" value="" /></form>';
    const input = document.querySelector<HTMLInputElement>('input[name="email"]')!;
    expect(hasUnsavedFormChanges()).toBe(false);
    input.value = 'visitor@example.com';
    expect(hasUnsavedFormChanges()).toBe(true);

    let confirmAnswer = false;
    const onBeforeReload = vi.fn(async () => confirmAnswer);
    const reload = vi.fn();
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ version: 'v2026.12.13' }), { status: 200 }));

    const prompt = createVersionPrompt({
      fetchImpl: fetchImpl as unknown as typeof fetch,
      onBeforeReload,
      reload,
      now: () => 9_000_000,
    });

    const script = document.createElement('script');
    document.head.append(script);
    script.dispatchEvent(new Event('error', { bubbles: false }));
    await vi.waitFor(() => expect(document.querySelector('[data-version-bar]')).not.toBeNull());

    const reloadBtn = document.querySelector<HTMLButtonElement>('[data-version-reload]')!;
    reloadBtn.click();
    await vi.waitFor(() => expect(onBeforeReload).toHaveBeenCalledTimes(1));
    expect(reload).not.toHaveBeenCalled();

    confirmAnswer = true;
    reloadBtn.click();
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    prompt.destroy();
  });
});
