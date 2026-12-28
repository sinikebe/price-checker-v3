// @ts-check
/* The list on the device. Another tab may have changed it: every change starts from what is saved, never from what this
 * page remembers. */
import { ITEMS_KEY, migrate, readItems, writeItems } from './items.js';

/** @typedef {import('./items.js').Item} Item */

/** Where a list this version cannot read is set aside before a new one takes its place. */
const UNREADABLE_KEY = ITEMS_KEY + '.illisible';
/** Where the former versions kept the list and the basket. They are read while there is no list of this version, and never
 * written nor removed: going back to a former version loses nothing. */
const FORMER_LIST = 'price-checker.list', FORMER_BASKET = 'price-checker.basket';

/** The storage of the browser, named this way so that this module is read the same where the types of a page are not known.
 * It throws where the browser has none, or forbids it. @returns {{getItem(key: string): string | null, setItem(key: string, value: string): void}} */
const storage = () => /** @type {any} */ (globalThis).localStorage;

/** What is saved, and the list it makes: the one of the former versions until this one saves its own. `known` is null when
 * there is one that this version cannot read. @returns {{raw: string | null, known: readonly Item[] | null}} */
function read() {
  const kept = storage(), raw = kept.getItem(ITEMS_KEY);
  return { raw, known: raw === null ? migrate(kept.getItem(FORMER_LIST), kept.getItem(FORMER_BASKET)) : readItems(raw) };
}

/** The list, when the browser refuses to save it: it holds until the page is left. `base` is what was saved then.
 * @type {{base: readonly Item[], items: readonly Item[]} | null} */
let unsaved = null;

/** What another tab saved since, with what this page changed and could not save. @param {readonly Item[]} base What both started from.
 * @param {readonly Item[]} mine @param {readonly Item[]} theirs @returns {readonly Item[]} */
export function merged(base, mine, theirs) {
  const same = (/** @type {Item | undefined} */ a, /** @type {Item | undefined} */ b) => JSON.stringify(a) === JSON.stringify(b);
  if (same(/** @type {any} */ (base), /** @type {any} */ (theirs))) return mine;
  const before = new Map(base.map(item => [item.id, item])), own = new Map(mine.map(item => [item.id, item])), there = new Set(theirs.map(({ id }) => id));
  return [...theirs.flatMap(item => { const mineNow = own.get(item.id); return mineNow ? [same(mineNow, before.get(item.id)) ? item : mineNow] : before.has(item.id) ? [] : [item]; }),
    ...mine.filter(item => !there.has(item.id) && !same(item, before.get(item.id)))];
}

/** @returns {readonly Item[]} */
export function savedItems() {
  /** @type {readonly Item[]} */
  let saved = [];
  try { saved = read().known ?? []; } catch { /* Nothing can be read either. */ return unsaved?.items ?? []; }
  return unsaved ? merged(unsaved.base, unsaved.items, saved) : saved;
}

/**
 * Changes the saved list. `saved` is false when the browser refused: the change only lasts as long as the page then.
 * @param {(items: readonly Item[]) => readonly Item[]} change Returns the same list to leave it alone.
 * @returns {{items: readonly Item[], saved: boolean}}
 */
export function changeItems(change) {
  /** @type {string | null} */
  let unreadable = null;
  /** @type {readonly Item[]} */
  let base = [];
  try {
    const { raw, known } = read();
    if (!known) unreadable = raw;
    base = known ?? [];
  } catch { base = unsaved?.base ?? []; }
  const before = unsaved ? merged(unsaved.base, unsaved.items, base) : base, after = change(before);
  if (after === before && !unsaved) return { items: before, saved: true };
  try {
    if (unreadable !== null) storage().setItem(UNREADABLE_KEY, unreadable);
    storage().setItem(ITEMS_KEY, writeItems(after));
    unsaved = null;
    return { items: after, saved: true };
  } catch { unsaved = { base, items: after }; return { items: after, saved: false }; }
}
