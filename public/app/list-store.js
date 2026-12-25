// @ts-check
/* The shopping list on the device. Another tab may have changed it: every change starts from what is saved, never from
 * what this page remembers. */
import { LIST_KEY, readList, writeList } from './list.js';

/** @typedef {import('./list.js').List} List */

/** Where a list this version cannot read is set aside before a new one takes its place. */
const UNREADABLE_KEY = LIST_KEY + '.illisible';

/** @returns {List} */
export function savedList() {
  try { return readList(localStorage.getItem(LIST_KEY)) ?? []; } catch { return []; }
}

/**
 * Changes the saved list. `saved` is false when the browser refused: nothing has changed then.
 * @param {(list: List) => List} change Returns the same list to leave it alone.
 * @returns {{list: List, saved: boolean}}
 */
export function changeList(change) {
  try {
    const raw = localStorage.getItem(LIST_KEY), known = readList(raw), before = known ?? [], after = change(before);
    if (after === before) return { list: before, saved: true };
    if (raw !== null && !known) localStorage.setItem(UNREADABLE_KEY, raw);
    localStorage.setItem(LIST_KEY, writeList(after));
    return { list: after, saved: true };
  } catch { return { list: savedList(), saved: false }; }
}
