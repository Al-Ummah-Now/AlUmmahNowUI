/**
 * Unified Bunny-style "New version" reload prompt for www.alummahnow.net (AUN-RELEASE-NOTES §5).
 *
 * - Reads loaded build version from `<meta name="app-version">`.
 * - Polls `/version.json` (edge-cached 60 s at Cloudflare CDN) every 5 minutes while visible,
 *   on window focus / visibilitychange, and immediately when a script or stylesheet fails to load.
 * - Shows a non-blocking `role="status"` bar with "Reload" and "Later" (NO "What's new" button on
 *   public pages). Never auto-reloads.
 * - If any visible form field on the page has unsaved user edits, Reload asks first using the
 *   in-app confirm dialog (`./confirm.ts`, no browser prompt).
 */
import { confirmDialog } from './confirm';

export const POLL_INTERVAL_MS = 5 * 60 * 1000;
export const DISMISS_DURATION_MS = 30 * 60 * 1000;
export const PASSIVE_THROTTLE_MS = 15 * 1000;
const DISMISS_STORAGE_KEY = 'aun_www_version_dismissed';

export interface VersionPromptStrings {
  ready: string;
  reload: string;
  later: string;
  unsavedTitle: string;
  unsavedBody: string;
}

export interface DismissState {
  version: string;
  until: number;
}

export function readDismissed(): DismissState | null {
  try {
    const raw = sessionStorage.getItem(DISMISS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<DismissState>;
    if (typeof parsed.version === 'string' && typeof parsed.until === 'number') {
      return { version: parsed.version, until: parsed.until };
    }
  } catch {
    /* storage unavailable */
  }
  return null;
}

export function writeDismissed(state: DismissState): void {
  try {
    sessionStorage.setItem(DISMISS_STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* storage unavailable */
  }
}

export function isDismissedFor(version: string, now: number, state: DismissState | null): boolean {
  if (!state) return false;
  return state.version === version && now < state.until;
}

export function isChunkOrAssetError(event: Event | PromiseRejectionEvent): boolean {
  if ('reason' in event) {
    const msg = String((event as PromiseRejectionEvent).reason ?? '');
    return /ChunkLoadError|Loading chunk|Failed to fetch dynamically imported module|Importing a module script failed/i.test(msg);
  }
  const target = event.target as HTMLElement | null;
  if (!target || typeof target.tagName !== 'string') return false;
  const tag = target.tagName.toUpperCase();
  if (tag === 'SCRIPT') return true;
  if (tag === 'LINK' && (target as HTMLLinkElement).rel === 'stylesheet') return true;
  return false;
}

/** True when the visitor has typed unsaved input into a non-search form on the page. */
export function hasUnsavedFormChanges(root: ParentNode = document): boolean {
  const fields = root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('form:not([role="search"]) input:not([type="hidden"]):not([type="search"]):not([type="submit"]):not([type="button"]), form:not([role="search"]) textarea');
  for (const field of fields) {
    if (field.disabled) continue;
    if (field instanceof HTMLInputElement && (field.type === 'checkbox' || field.type === 'radio')) {
      if (field.checked !== field.defaultChecked) return true;
    } else if (field.value !== field.defaultValue) {
      return true;
    }
  }
  return false;
}

export interface VersionPromptOptions {
  endpoint?: string;
  loadedVersion?: string;
  strings?: VersionPromptStrings;
  onBeforeReload?: () => Promise<boolean>;
  reload?: () => void;
  fetchImpl?: typeof fetch;
  now?: () => number;
}

export function createVersionPrompt(opts: VersionPromptOptions = {}): {
  check: (force?: boolean) => Promise<void>;
  destroy: () => void;
} {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="app-version"]');
  const loaded = (opts.loadedVersion ?? meta?.content ?? '').trim();
  const endpoint = opts.endpoint ?? '/version.json';
  const fetchImpl = opts.fetchImpl ?? fetch;
  const nowFn = opts.now ?? Date.now;
  const reload = opts.reload ?? (() => location.reload());
  const d = document.body.dataset;
  const T: VersionPromptStrings = opts.strings ?? {
    ready: d.vpReady || 'A new version of Al Ummah Now is ready.',
    reload: d.vpReload || 'Reload',
    later: d.vpLater || 'Later',
    unsavedTitle: d.vpUnsavedTitle || 'Reload this page?',
    unsavedBody: d.vpUnsavedBody || 'You have unsaved changes on this page. Reloading will clear them.',
  };
  const onBeforeReload =
    opts.onBeforeReload ??
    (async () => {
      if (!hasUnsavedFormChanges()) return true;
      return confirmDialog({ title: T.unsavedTitle, body: T.unsavedBody, confirmLabel: T.reload });
    });

  let memoryDismissed: DismissState | null = null;
  let bar: HTMLElement | null = null;
  let shownVersion: string | null = null;
  let inFlight = false;
  let lastCheckedAt = 0;

  const currentDismissed = () => readDismissed() ?? memoryDismissed;

  const hideBar = () => {
    bar?.remove();
    bar = null;
    shownVersion = null;
  };

  const showBar = (newVersion: string) => {
    if (bar && shownVersion === newVersion) return;
    hideBar();
    shownVersion = newVersion;

    const root = document.createElement('div');
    root.className = 'aun-version-bar';
    root.setAttribute('role', 'status');
    root.setAttribute('aria-live', 'polite');
    root.dataset.versionBar = newVersion;

    const msgWrap = document.createElement('div');
    msgWrap.className = 'aun-version-bar-msg';

    const ic = document.createElement('span');
    ic.className = 'aun-version-bar-ic';
    ic.setAttribute('aria-hidden', 'true');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('width', '16');
    svg.setAttribute('height', '16');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', 'M21 12a9 9 0 1 1-2.6-6.4L21 8M21 3v5h-5');
    svg.append(path);
    ic.append(svg);

    const text = document.createElement('span');
    text.textContent = T.ready;
    msgWrap.append(ic, text);

    const actions = document.createElement('div');
    actions.className = 'aun-version-bar-actions';

    const reloadBtn = document.createElement('button');
    reloadBtn.type = 'button';
    reloadBtn.className = 'aun-vp-btn aun-vp-btn--primary';
    reloadBtn.dataset.versionReload = '1';
    reloadBtn.textContent = T.reload;
    reloadBtn.addEventListener('click', () => {
      reloadBtn.disabled = true;
      void onBeforeReload()
        .then((ok) => {
          if (ok) reload();
          else reloadBtn.disabled = false;
        })
        .catch(() => {
          reloadBtn.disabled = false;
        });
    });
    actions.append(reloadBtn);

    // Public www site intentionally omits "What's new" for visitors (AUN-RELEASE-NOTES §5)
    const laterBtn = document.createElement('button');
    laterBtn.type = 'button';
    laterBtn.className = 'aun-vp-btn aun-vp-btn--ghost';
    laterBtn.dataset.versionLater = '1';
    laterBtn.textContent = T.later;
    laterBtn.addEventListener('click', () => {
      const state: DismissState = { version: newVersion, until: nowFn() + DISMISS_DURATION_MS };
      memoryDismissed = state;
      writeDismissed(state);
      hideBar();
    });
    actions.append(laterBtn);

    root.append(msgWrap, actions);
    document.body.append(root);
    bar = root;
  };

  const check = async (force = false): Promise<void> => {
    if (!loaded || inFlight) return;
    const now = nowFn();
    if (!force && lastCheckedAt && now - lastCheckedAt < PASSIVE_THROTTLE_MS) return;
    inFlight = true;
    lastCheckedAt = now;
    try {
      const res = await fetchImpl(endpoint, { headers: { Accept: 'application/json' } });
      if (!res.ok) return;
      const data = (await res.json().catch(() => null)) as { version?: unknown } | null;
      const remote = typeof data?.version === 'string' ? data.version.trim() : '';
      if (!remote || remote === loaded) return;
      if (!force && isDismissedFor(remote, nowFn(), currentDismissed())) return;
      showBar(remote);
    } catch {
      /* offline or transient failure: try again on the next trigger */
    } finally {
      inFlight = false;
    }
  };

  const onFocus = () => {
    if (document.visibilityState === 'visible') void check(false);
  };
  const onVisibility = () => {
    if (document.visibilityState === 'visible') void check(false);
  };
  const onAssetError = (e: Event) => {
    if (isChunkOrAssetError(e)) void check(true);
  };
  const onRejection = (e: PromiseRejectionEvent) => {
    if (isChunkOrAssetError(e)) void check(true);
  };

  const timer = setInterval(() => {
    if (document.visibilityState === 'visible') void check(false);
  }, POLL_INTERVAL_MS);

  addEventListener('focus', onFocus);
  document.addEventListener('visibilitychange', onVisibility);
  addEventListener('error', onAssetError, true);
  addEventListener('unhandledrejection', onRejection);

  return {
    check,
    destroy() {
      clearInterval(timer);
      removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
      removeEventListener('error', onAssetError, true);
      removeEventListener('unhandledrejection', onRejection);
      hideBar();
    },
  };
}

export function initVersionPrompt(): void {
  createVersionPrompt();
}
