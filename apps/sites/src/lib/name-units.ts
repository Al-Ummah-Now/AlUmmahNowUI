/**
 * The parts of a person's name that stay together, on one line and when the name is shortened: «عبد الرحمن»,
 * «بن عبد العزيز», "Abu Bakr", "Sh. Mustafa". «عبد» on its own, or "bin" at the end of a line, is never shown.
 */

/** Words that belong to the next one, in Arabic without diacritics, tatweel or the hamza of their alif. */
const JOINS_AR = /^[وبل]?(?:عبد|ابو|ابا|ابي|ام|ابن|بن|بنت)$/;
const TITLE_AR = /^(?:ا\.)?[اد]\.$/;
const JOINS_EN = /^(?:abd|abdul|abu|umm|ibn|bin|bint|al|el)$/i;
const TITLE_EN = /^(?:sh|dr|prof)\.?$/i;

export function joinsNext(word: string): boolean {
  const plain = word.normalize('NFC').replace(/[\p{M}\u0640]/gu, '').replace(/[أإآٱ]/g, 'ا');
  return JOINS_AR.test(plain) || TITLE_AR.test(plain) || JOINS_EN.test(plain) || TITLE_EN.test(plain);
}

/** The name in units and the spaces between them, one after the other: joined, they are the name unchanged. */
export function nameUnits(name: string): string[] {
  const out: string[] = [];
  let open = false; // the last unit still waits for its next word
  for (const part of name.trim().split(/(\s+)/)) {
    const space = /^\s/.test(part);
    if (open) out[out.length - 1] += part;
    else out.push(part);
    if (!space) open = joinsNext(part);
  }
  return out;
}
