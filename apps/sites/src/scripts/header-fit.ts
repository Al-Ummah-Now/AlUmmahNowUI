/**
 * The bar of a scholar site: the site's own name comes first. When the whole name doesn't fit beside the
 * controls, in this order and only as far as needed:
 *   1. light/dark and language leave the bar for their rows in the menu (nav/header.js moreRowsHtml);
 *   2. the name takes two lines and gets smaller, down to 13px (on a page zoomed under 320px, as much smaller);
 *   3. with larger text only (under 20rem, where the bar's buttons are that much bigger), Sign in goes to
 *      the menu too, then the logo gives way; at the normal size both always stay (NAV.md);
 *   4. it takes a third line;
 *   5. it is shortened after a whole word; the full name stays the link's accessible name.
 * A compound name («عبد الرحمن», "Sh. Mustafa": lib/name-units.ts) is one word in all of this: spans that don't
 * wrap keep it together, so the text itself is unchanged. Only one wider than the line at the smallest size may break.
 * From 1024px there is no menu panel: the controls stay. The styles are in sites.css (`data-fold`,
 * `data-name-wrap`, `data-no-logo`). Checked again when the bar or its tools change size and once the
 * fonts are in.
 */
import { nameUnits } from '../lib/name-units';

const SMALLEST = 13;

export function fitHeader(header = document.querySelector<HTMLElement>('.site-header')): void {
  const brand = header?.querySelector<HTMLElement>('.aun-brand');
  const name = brand?.querySelector<HTMLElement>('.aun-brand-name');
  if (!header || !brand || !name) return;
  const full = name.textContent ?? '';
  const parts = nameUnits(full);
  const write = (to: HTMLElement, some: string[], loose: Set<string>, end = '') => {
    to.replaceChildren(...some.map((part) => {
      if (loose.has(part) || !/\S[\s\u2010-]+\S/.test(part)) return part;
      const unit = document.createElement('span');
      unit.className = 'site-name-unit';
      unit.textContent = part;
      return unit;
    }), end);
  };
  const canFold = !!header.querySelector('.aun-header-panel .aun-more');
  const canFoldSignIn = !!header.querySelector('.site-more-signin');

  // measured to a part of a pixel: scrollWidth is rounded, and a zoomed page has fractions
  const text = document.createRange();
  const oneLine = () => {
    text.selectNodeContents(name.querySelector('[aria-hidden]') ?? name);
    return text.getBoundingClientRect().width <= name.getBoundingClientRect().width + 0.25;
  };
  const fits = (lines: number) => {
    const style = getComputedStyle(name);
    const height = name.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
    return oneLine() && height <= parseFloat(style.lineHeight) * lines + 1 && height < header.clientHeight - 4;
  };
  /** The largest size at which the name fits on so many lines; false at the smallest. */
  const shrink = (lines: number): boolean => {
    header.dataset.nameWrap = '';
    name.style.fontSize = '';
    const smallest = Math.min(SMALLEST, header.clientWidth * (SMALLEST / 320));
    for (let size = parseFloat(getComputedStyle(name).fontSize); ; size = Math.max(smallest, size - 0.5)) {
      name.style.fontSize = `${size}px`;
      if (fits(lines)) return true;
      if (size <= smallest) return false;
    }
  };
  const fit = () => {
    const loose = new Set<string>();
    write(name, parts, loose);
    for (const state of ['fold', 'nameWrap', 'noLogo']) delete header.dataset[state];
    name.style.fontSize = '';
    if (oneLine()) return;
    const panel = !matchMedia('(min-width: 64rem)').matches;
    const larger = !matchMedia('(min-width: 20rem)').matches;
    if (panel && canFold) {
      header.dataset.fold = 'tools';
      if (oneLine()) return;
    }
    if (shrink(2)) return;
    if (larger && canFoldSignIn) {
      header.dataset.fold = 'signin';
      if (shrink(2)) return;
    }
    if (larger) {
      header.dataset.noLogo = '';
      if (shrink(2)) return;
    }
    if (shrink(3)) return;
    const room = name.getBoundingClientRect().width + 0.25;
    for (const unit of name.querySelectorAll('.site-name-unit')) if (unit.getBoundingClientRect().width > room) loose.add(unit.textContent ?? '');
    if (loose.size) {
      write(name, parts, loose);
      if (shrink(3)) return;
    }
    if (parts.length < 3) return; // one unit: nothing to leave out
    const shown = document.createElement('span');
    shown.className = 'site-name-short';
    shown.setAttribute('aria-hidden', 'true');
    const whole = document.createElement('span');
    whole.className = 'aun-visually-hidden';
    whole.textContent = full;
    name.replaceChildren(shown, whole);
    // every other part is the space between two units
    for (let n = parts.length - 2; n > 0; n -= 2) {
      const some = parts.slice(0, n);
      some.push(some.pop()!.replace(/[,،;؛:–—-]+$/, ''));
      write(shown, some, loose, '…');
      if (fits(3)) return;
    }
  };
  fit();
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(fit);
    for (const el of header.querySelectorAll<HTMLElement>('.aun-header-row, .aun-header-tools')) ro.observe(el);
  }
  void document.fonts?.ready.then(fit);
}
