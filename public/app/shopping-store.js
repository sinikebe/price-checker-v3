// @ts-check
/* What was ticked as taken, on the device. */
import { BOUGHT_KEY, readBought, writeBought } from './shopping.js';

/** @typedef {import('./shopping.js').Bought} Bought */

/** The ticks, when the browser refuses to save them: they hold until the page is left. @type {Bought[] | null} */
let unsaved = null;
/** @returns {Bought[]} */
export function savedBought() {
  if (unsaved) return unsaved;
  try { return readBought(localStorage.getItem(BOUGHT_KEY)); } catch { return []; }
}
/** @param {Bought[]} bought */
export function saveBought(bought) {
  try {
    if (bought.length) localStorage.setItem(BOUGHT_KEY, writeBought(bought)); else localStorage.removeItem(BOUGHT_KEY);
    unsaved = null;
  } catch { unsaved = bought; }
}
