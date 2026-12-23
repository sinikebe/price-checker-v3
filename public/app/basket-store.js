// @ts-check
/* The basket on the device. Another tab may have changed it: every change starts from what is saved, never
 * from what this page remembers. */
import { BASKET_KEY, readBasket, writeBasket } from './basket.js';

/** @typedef {import('./basket.js').Basket} Basket */

/** Where a basket this version cannot read is set aside before a new one takes its place. */
const UNREADABLE_KEY = BASKET_KEY + '.illisible';

/** @returns {Basket} */
export function savedBasket() {
  try { return readBasket(localStorage.getItem(BASKET_KEY)) ?? []; } catch { return []; }
}

/** Whether there is nothing on the device that this version fails to read. */
export function basketReadable() {
  try { return readBasket(localStorage.getItem(BASKET_KEY)) !== null; } catch { return false; }
}

/**
 * Changes the saved basket. `saved` is false when the browser refused: nothing has changed then.
 * @param {(basket: Basket) => Basket} change Returns the same basket to leave it alone.
 * @returns {{basket: Basket, saved: boolean}}
 */
export function changeBasket(change) {
  try {
    const raw = localStorage.getItem(BASKET_KEY), known = readBasket(raw), before = known ?? [], after = change(before);
    if (after === before) return { basket: before, saved: true };
    if (raw !== null && !known) localStorage.setItem(UNREADABLE_KEY, raw);
    localStorage.setItem(BASKET_KEY, writeBasket(after));
    return { basket: after, saved: true };
  } catch { return { basket: savedBasket(), saved: false }; }
}
