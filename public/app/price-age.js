// @ts-check
import { el } from './dom.js';
import { freshness } from './freshness.js';

/** How old a price is: a colour, and the same thing in words. @param {string} at */
export function age(at) {
  const { level, label } = freshness(at);
  const mark = el('span', { className: 'fresh', textContent: label, title: `Prix du ${new Date(at).toLocaleString('fr-FR')}` });
  mark.dataset.level = level;
  return mark;
}
