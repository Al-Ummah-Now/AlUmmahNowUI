/**
 * The bar of a scholar site: the site's own name comes first. When the whole name doesn't fit beside the
 * controls, in this order and only as far as needed:
 *   1. light/dark and language leave the bar for their rows in the menu (nav/header.js moreRowsHtml);
 *   2. the name takes two lines;
 *   3. it gets smaller, down to 13px (on a page zoomed under 320px, as much smaller);
 *   4. with larger text only (under 20rem, where the bar's buttons are that much bigger), Sign in goes to
 *      the menu too; at the normal size it always stays in the bar (NAV.md);
 *   5. it is shortened after a whole word; the full name stays the link's accessible name.
 * From 1024px there is no menu panel, so only 2, 3 and 5. The styles are in sites.css (`data-fold`,
 * `data-name-lines`). Checked again when the bar or its tools change size and once
 * the fonts are in.
 */
const SMALLEST = 13;

export function fitHeader(header = document.querySelector<HTMLElement>('.site-header')): void {
  const brand = header?.querySelector<HTMLElement>('.aun-brand');
  const name = brand?.querySelector<HTMLElement>('.aun-brand-name');
  if (!header || !brand || !name) return;
  const full = name.textContent ?? '';
  const words = full.trim().split(/\s+/);
  const canFold = !!header.querySelector('.aun-header-panel .aun-more');
  const canFoldSignIn = !!header.querySelector('.site-more-signin');

  const oneLine = () => name.scrollWidth <= name.clientWidth + 1;
  const twoLines = () => oneLine() && name.getBoundingClientRect().height <= parseFloat(getComputedStyle(name).lineHeight) * 2 + 1;
  const shrink = (): boolean => {
    header.dataset.nameLines = '2';
    name.style.fontSize = '';
    const smallest = Math.min(SMALLEST, innerWidth * (SMALLEST / 320));
    for (let size = parseFloat(getComputedStyle(name).fontSize); ; size = Math.max(smallest, size - 0.5)) {
      name.style.fontSize = `${size}px`;
      if (twoLines()) return true;
      if (size <= smallest) return false;
    }
  };
  const fit = () => {
    name.textContent = full;
    delete header.dataset.fold;
    delete header.dataset.nameLines;
    name.style.fontSize = '';
    if (oneLine()) return;
    const panel = !matchMedia('(min-width: 64rem)').matches;
    if (panel && canFold) {
      header.dataset.fold = 'tools';
      if (oneLine()) return;
    }
    if (shrink()) return;
    if (panel && canFoldSignIn && !matchMedia('(min-width: 20rem)').matches) {
      header.dataset.fold = 'signin';
      if (shrink()) return;
    }
    const shown = document.createElement('span');
    shown.setAttribute('aria-hidden', 'true');
    const whole = document.createElement('span');
    whole.className = 'aun-visually-hidden';
    whole.textContent = full;
    name.replaceChildren(shown, whole);
    for (let n = words.length - 1; n > 0; n--) {
      shown.textContent = `${words.slice(0, n).join(' ').replace(/[\p{P}\s]+$/u, '')}…`;
      if (twoLines()) return;
    }
  };
  fit();
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(fit);
    for (const el of header.querySelectorAll<HTMLElement>('.aun-header-row, .aun-header-tools')) ro.observe(el);
  }
  void document.fonts?.ready.then(fit);
}
