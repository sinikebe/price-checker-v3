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

/** @returns {readonly Item[]} */
export function savedItems() {
  try { return read().known ?? []; } catch { return []; }
}

/**
 * Changes the saved list. `saved` is false when the browser refused: nothing has changed then.
 * @param {(items: readonly Item[]) => readonly Item[]} change Returns the same list to leave it alone.
 * @returns {{items: readonly Item[], saved: boolean}}
 */
export function changeItems(change) {
  try {
    const { raw, known } = read(), before = known ?? [], after = change(before);
    if (after === before) return { items: before, saved: true };
    if (raw !== null && !known) storage().setItem(UNREADABLE_KEY, raw);
    storage().setItem(ITEMS_KEY, writeItems(after));
    return { items: after, saved: true };
  } catch { return { items: savedItems(), saved: false }; }
}
