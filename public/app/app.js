// @ts-check
/* The shell of the page: which view the address asks for, where it stands and what takes the focus. One document holds them all, so
 * that a search goes on while the visitor moves. On a wide window the list, the article and the answer stand side by side. */
import { el, place } from './dom.js';
import { makeSession } from './session.js';
import { makeSharing } from './sharing.js';
import { ignoreSecondTap } from './steps-view.js';
import { make as makeArticle } from './view-article.js';
import { make as makeList } from './view-list.js';
import { make as makePrices } from './view-prices.js';
import { make as makeShare, makeJoin } from './view-share.js';
import { make as makeShopping } from './view-shopping.js';
import { make as makeStores } from './view-stores.js';
import { make as makeWhere } from './view-where.js';

/** `element` starts with its h1; `bar` holds the main actions. `open` is called when the view is shown, or shown for something else: it
 * may give what takes the focus; `from` is where the visitor was, null when the page has just been loaded. `update` is called after a change while the view is shown.
 * @typedef {{element: HTMLElement, bar: HTMLElement, title: () => string, open: (param: string, from: string | null) => HTMLElement | null | void, update: () => void}} View */
/** @typedef {(route: string) => void} Go */

const VIEWS = { '': makeList, article: makeArticle, prix: makePrices, 'ou-acheter': makeWhere, courses: makeShopping, magasins: makeStores, partage: makeShare, rejoindre: makeJoin };
/** @typedef {keyof typeof VIEWS} Name */
/** Which tab each view belongs to. @type {Record<Name, string>} */
const TAB = { '': '/', article: '/', prix: '/', 'ou-acheter': '/#ou-acheter', courses: '/#ou-acheter', magasins: '/#magasins', partage: '/', rejoindre: '/' };
/** The three columns of a wide window. @type {Name[][]} */
const COLUMNS = [[''], ['article', 'prix'], ['ou-acheter', 'courses']];
/** The views that stand alone, whatever the width. @type {readonly Name[]} */
const ALONE = ['magasins', 'partage', 'rejoindre'];

const main = /** @type {HTMLElement} */ (document.querySelector('main')), wide = matchMedia('(min-width: 70rem)');
const session = makeSession(), sharing = makeSharing(session);

/** @returns {{name: Name, param: string}} */
function route() {
  const [, name = '', param = ''] = location.hash.match(/^#([a-z-]*)=?(.*)$/) ?? [];
  // The basket of the former version.
  if (name === 'panier') return { name: 'ou-acheter', param: '' };
  let words = param;
  try { words = decodeURIComponent(param); } catch { /* As it is written. */ }
  return Object.hasOwn(VIEWS, name) ? { name: /** @type {Name} */ (name), param: words } : { name: '', param: '' };
}
/** @type {Go} */
const go = where => {
  if (where) { location.hash = where; return; }
  if (location.hash) history.pushState(null, '', location.pathname + location.search);
  show();
};

/** @typedef {{view: View, node: HTMLElement, param: string | null}} Made */
/** @type {Map<Name, Made>} */
const made = new Map();
/** @param {Name} name @returns {Made} */
function get(name) {
  const known = made.get(name);
  if (known) return known;
  const view = VIEWS[name](session, go, sharing);
  view.element.classList.add('view-body'); view.bar.classList.add('view-bar');
  const node = el('section', { className: 'view' }, view.element, view.bar);
  node.dataset.view = name || 'liste';
  new ResizeObserver(() => { node.style.setProperty('--bar-h', `${view.bar.offsetHeight}px`); }).observe(view.bar);
  const one = { view, node, param: null };
  made.set(name, one);
  return one;
}

/** What is shown now, the view that the address asks for first. @type {{name: Name, one: Made}[]} */
let shown = [];
/** Where the list was left, for the way back. */
let listTop = 0;
/** @type {string | null} */
let before = null;

/** What the middle column shows while the address does not say: the article last opened, otherwise the first one that waits for a choice. */
const middle = () => {
  const last = made.get('article')?.param, { items, found } = session;
  return items.find(({ id }) => id === last) ?? items.find(item => !item.references.length && found.get(item.id)?.doubt) ?? items[0];
};

/* A search goes on while the visitor is in another view: what a shop waits for stands in the list, and the view shown says so, above
 * its main actions. It goes from view to view, and is read out once from a place that stays, in the page while empty. */
const aloud = el('p', { className: 'unseen' }), call = el('p', {}), see = el('button', { type: 'button', className: 'secondary', textContent: 'Voir quoi faire', hidden: true }), note = el('div', { className: 'view-note' }, call, see);
aloud.setAttribute('role', 'alert'); document.body.append(aloud);
/** The store already announced, here or by the list. */
let heard = '';
see.addEventListener('click', () => { go(''); session.steps.seek(); });
new ResizeObserver(() => { document.documentElement.style.setProperty('--note-h', `${note.offsetHeight}px`); }).observe(note);
const notify = () => {
  const { waiting } = session.steps, here = shown.some(({ name }) => name === ''), says = waiting && !here ? `${waiting}\u00a0: à vous d’agir.` : '', { node, view } = shown[0].one;
  if (!says) aloud.textContent = ''; else if (heard !== waiting) aloud.textContent = says;
  heard = waiting;
  if (note.parentNode !== node) node.insertBefore(note, view.bar);
  if (see.hidden === !says && call.textContent === says) return;
  // The focus does not stay on what goes away.
  if (!says && note.contains(document.activeElement)) node.querySelector('h1')?.focus({ preventScroll: true });
  call.textContent = says; see.hidden = !says;
};

/** The last tap. When it opened a view, the second one of a double tap would fall on whatever comes under it, a link to another page
 * included. @type {MouseEvent | null} */
let tapped = null;
addEventListener('click', event => { tapped = event; }, true);

/** @param {boolean} [moved] Whether the visitor went somewhere: the focus follows. */
function show(moved = true) {
  if (moved && tapped && performance.now() - tapped.timeStamp < 500) ignoreSecondTap(tapped);

  const { name, param } = route(), columns = wide.matches && !ALONE.includes(name) && (session.items.length > 0 || name === 'prix');
  if (shown[0]?.name === '' && !main.hasAttribute('data-columns')) listTop = scrollY;
  /** @type {{name: Name, param: string}[]} */
  let wanted = [{ name, param }];
  if (columns) {
    const first = middle();
    wanted = COLUMNS.map(names => names.includes(name) ? { name, param } : names[0] === 'article' ? { name: 'article', param: first?.id ?? '' } : { name: names[0], param: '' });
  }
  main.toggleAttribute('data-columns', columns);
  const next = wanted.map(({ name: which, param: what }) => ({ name: which, param: what, one: get(which) }));
  place(main, next.map(({ one }) => one.node));
  /** @type {HTMLElement | null | void} */
  let focus = null;
  for (const { name: which, param: what, one } of next) {
    const entering = !shown.some(other => other.one === one) || one.param !== what;
    if (!entering) continue;
    one.param = what;
    const target = one.view.open(what, before);
    if (which === name) focus = target;
    one.node.scrollTop = 0;
  }
  shown = next.map(({ name: which, one }) => ({ name: which, one })).sort((a, b) => Number(b.name === name) - Number(a.name === name));
  // The whole list to tick belongs to the list, not to the answer.
  const tab = name === 'courses' && !param ? '/' : TAB[name];
  for (const link of document.querySelectorAll('.tabs a')) if (link.getAttribute('href') === tab) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current');
  document.title = `${shown[0].one.view.title()} — Price Checker`;
  if (moved) {
    if (!columns) scrollTo({ top: name === '' ? listTop : 0, behavior: 'instant' });
    (focus ?? /** @type {HTMLElement | null} */ (shown[0].one.node.querySelector('h1')))?.focus({ preventScroll: !focus });
  }
  before = location.hash.slice(1);
  // The list marks the article that stands beside it, and says what a former view did.
  main.dataset.article = columns ? next.find(({ name: which }) => which === 'article')?.param ?? '' : '';
  shown.forEach(({ one }, at) => { one.node.querySelector('h1')?.setAttribute('aria-level', at ? '2' : '1'); one.view.update(); });
  notify();
}

const told = () => {
  // The first article makes room for the columns, the last one takes them away.
  const columns = wide.matches && !ALONE.includes(route().name) && (session.items.length > 0 || route().name === 'prix');
  if (columns !== main.hasAttribute('data-columns')) show(false);
  for (const { one } of shown) one.view.update();
  notify();
  document.title = `${shown[0].one.view.title()} — Price Checker`;
};
session.on(told); sharing.on(told);
addEventListener('hashchange', () => show());
// Back to the list, whose address has no name.
addEventListener('popstate', () => { if (!location.hash) show(); });
wide.addEventListener('change', () => show(false));
// The address of the list is that of the page: following it would load the page again, and stop a search.
document.addEventListener('click', event => {
  const link = event.target instanceof Element ? event.target.closest('a') : null;
  if (link?.getAttribute('href') !== '/' || event.ctrlKey || event.metaKey || event.shiftKey || event.button) return;
  event.preventDefault(); go('');
});

const root = document.documentElement;
for (const [selector, name] of [['.site-header', '--header-h'], ['.tabs', '--tabs-h'], ['.site-footer', '--footer-h']]) {
  const node = /** @type {HTMLElement} */ (document.querySelector(selector));
  new ResizeObserver(() => { root.style.setProperty(name, name === '--tabs-h' && getComputedStyle(node).position !== 'fixed' ? '0px' : `${node.offsetHeight}px`); }).observe(node);
}
show(false);
