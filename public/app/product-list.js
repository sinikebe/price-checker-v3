// @ts-check
/* The products that the stores show for some words, as the views of an article and of a look at prices both list them: one
 * line each, with what every store asks for it as a link to its page there. With several stores and room for them, a table with one
 * column for each. A line is kept as long as its product is on screen: results that come change what it says, never the
 * node that the visitor reads or presses. */
import { columnNames } from './by-product.js';
import { el, place } from './dom.js';
import { freshness } from './freshness.js';
import { searchPlace } from './item-row.js';
import { itemSearches } from './items.js';
import { sorted } from './match.js';
import { searchKey } from './price-cache.js';
import { age } from './price-age.js';
import { productLine, storeNames } from './product-line.js';
import { MAX_STORES } from './session.js';
import { ignoreSecondTap } from './steps-view.js';
import { storeId } from './stores.js';
import { modeName, price as euros, some } from './words.js';

/** @typedef {import('./product-line.js').Line} Line */
/** @typedef {import('./product-line.js').Price} Price */
/** @typedef {import('./product-line.js').Placed} Placed */
/** @typedef {import('./by-product.js').Product} Product */
/** @typedef {import('./session.js').Session} Session */
/** A store that has a column in the table. @typedef {{id: string, name: string, mode: string}} Column */
/**
 * What a list shows. `ticked` holds the `id` of the lines that count for the article; `proposed` says that the site proposes them: their
 * box is still to tick, `name`
 * is the article, `under` what stands under some lines, by key.
 * @typedef {{lines: ReadonlyMap<string, Line>, placed: Placed, columns: readonly Column[], table: boolean, ticked?: ReadonlySet<string>, proposed?: boolean,
 *   name: string, under?: ReadonlyMap<string, HTMLElement>}} Showing
 */

/** Why nothing was asked of the stores. @type {Partial<Record<import('./session.js').Refusal, string>>} */
export const WHY = {
  busy: 'Une recherche est déjà en cours.', elsewhere: 'Une recherche est en cours dans un autre onglet. Ses prix arriveront ici aussi.', offline: 'Pas de connexion Internet\u00a0: les magasins ne peuvent pas répondre.',
  many: `Une recherche prend ${MAX_STORES} magasins au plus. Gardez-en moins dans «\u00a0Magasins\u00a0».`,
  nothing: 'Ces prix sont déjà ceux d’aujourd’hui.', extension: 'L’extension ne répond pas\u00a0: ajoutez-la depuis le bas de la page, ou rechargez.', extensions: 'Plusieurs extensions répondent. Gardez-en une seule.', failed: 'L’extension n’a pas répondu. Réessayez.',
};

/** @param {HTMLElement} node @param {string} text */
export const write = (node, text) => { if (node.textContent !== text) node.textContent = text; };
/** Seen and not read out. @param {string} text */
const quiet = text => { const node = el('span', { textContent: text }); node.setAttribute('aria-hidden', 'true'); return node; };

/** Whether a search under way still has something to ask for these words. @param {Session} session @param {import('./items.js').Item} item */
export function searching(session, item) {
  const { running } = session;
  return !!running && itemSearches(item).some(query => running.queries.has(searchKey(query))) && session.todo([item]) > 0;
}

/** Where the search is, in one sentence. @param {Session} session */
export function progress(session) {
  const { running, stores } = session;
  const place = running ? searchPlace(running, store => storeNames(stores).get(storeId(store)) ?? store.name) : '';
  return place ? `Recherche en cours. ${place}.` : 'Recherche en cours…';
}

/** The stores that did not give all their prices at the last search, in one sentence. @param {Session} session */
export function unanswered(session) {
  const names = storeNames(session.stores), failed = session.running ? [] : session.stores.filter(store => session.reasons.has(storeId(store))).map(store => names.get(storeId(store)) ?? store.name);
  return !failed.length ? '' : failed.length > 3 ? `${failed.length} magasins n’ont pas donné tous leurs prix.`
    : `${new Intl.ListFormat('fr', { type: 'conjunction' }).format(failed)} ${failed.length > 1 ? 'n’ont pas donné tous leurs' : 'n’a pas donné tous ses'} prix.`;
}

/**
 * What the stores show for an article or for some words, sorted, each product as its line.
 * @param {Session} session @param {import('./items.js').Item} item
 */
export function found(session, item) {
  const { shown, searches } = session.results(item), { main, more, away, out, unit, units, unknown } = sorted(item, shown, session.facts);
  const names = storeNames(session.stores), loose = new Set(shown.filter(({ result }) => result.catalogue).map(({ store }) => storeId(store)));
  /** @type {Map<string, Line>} */
  const lines = new Map();
  /** @type {Map<string, Product>} */
  const products = new Map();
  for (const product of [...main, ...more, ...away, ...out]) { products.set(product.key, product); lines.set(product.key, productLine(product, names, loose, unit, session.facts, item.rules, unknown.has(product))); }
  /** @param {readonly Product[]} group */
  const keys = group => group.map(({ key }) => key);
  return { shown, searches, unit, units, names, lines, products, unknown: more.filter(product => unknown.has(product)).length, keys: { main: keys(main), more: keys(more), away: keys(away), out: keys(out) } };
}

/** The columns of the table: the stores that showed something, and those of the prices that are only kept.
 * @param {Session} session @param {readonly import('./selection.js').Shown[]} shown @param {readonly Line[]} [kept] @returns {Column[]} */
export function columnsOf(session, shown, kept = []) {
  const with_ = new Set([...shown.map(({ store }) => storeId(store)), ...kept.flatMap(({ prices }) => prices.map(({ store }) => store))]), names = columnNames(session.stores);
  const several = new Set(session.stores.map(({ channel }) => channel)).size > 1;
  return session.stores.filter(store => with_.has(storeId(store))).map(store => ({ id: storeId(store), name: names.get(storeId(store)) ?? store.name, mode: several ? modeName[store.channel] : '' }));
}

/** Whether a table has room for these stores in a view: 11rem for the products, 5.5rem for each store, and never on a phone.
 * @param {HTMLElement} view @param {readonly Column[]} columns */
export function roomy(view, columns) {
  const width = view.clientWidth / parseFloat(getComputedStyle(document.documentElement).fontSize);
  return columns.length > 1 && width >= 30 && width - 2 >= 11 + 5.5 * columns.length;
}
/** Calls back when a view gets another width, once it is shown. @param {HTMLElement} view @param {() => void} change */
export function onWidth(view, change) {
  let width = 0;
  new ResizeObserver(() => { if (view.clientWidth && view.clientWidth !== width) { width = view.clientWidth; change(); } }).observe(view);
}

/** The line of the credit, due wherever a record is shown. */
export function credit() {
  /** @param {string} textContent @param {string} href */
  const source = (textContent, href) => el('a', { textContent, href, target: '_blank', rel: 'noopener noreferrer' });
  return el('p', { className: 'hint article-credit', hidden: true }, 'Nutri-Score\u00a0: ', source('Open Food Facts', 'https://fr.openfoodfacts.org'), ', ',
    source('licence ODbL', 'https://opendatacommons.org/licenses/odbl/1-0/'));
}

/**
 * Makes changes to a view without moving what the visitor has under the finger or the pointer, what has the focus, or else what
 * stands at the top of what they see: the page is scrolled by what that moved. The browser is told to keep out of it (CSS).
 * @param {HTMLElement} root @returns {(change: () => void) => void}
 */
export function steady(root) {
  /** What the pointer is on, until a moment after it left. @type {{node: Element, until: number} | null} */
  let held = null;
  /** @param {PointerEvent} event */
  const hold = event => { if (event.target instanceof Element) held = { node: event.target, until: Infinity }; };
  // The click comes a moment after the finger is lifted.
  const release = () => { if (held) held.until = performance.now() + 500; };
  root.addEventListener('pointerdown', hold, true);
  root.addEventListener('pointermove', event => { if (event.pointerType === 'mouse') hold(event); }, true);
  root.addEventListener('pointerleave', release);
  addEventListener('pointerup', release, true);
  addEventListener('pointercancel', release, true);
  /** @param {Element | null} node */
  const there = node => (node && root.contains(node) && node.getClientRects().length ? node : null);
  return change => {
    const view = root.closest('.view'), scroller = view && /auto|scroll/.test(getComputedStyle(view).overflowY) ? view : null;
    let anchor = there(held && performance.now() < held.until ? held.node : null) ?? there(document.activeElement);
    if (!anchor) {
      // Nothing is held: what is read is under what covers the top of the page.
      const { left, width, top } = root.getBoundingClientRect(), from = scroller ? scroller.getBoundingClientRect().top : document.querySelector('.site-header')?.getBoundingClientRect().bottom ?? 0;
      if (top < from - 1) { const at = document.elementFromPoint(left + width / 2, from + 12); anchor = there(at?.closest('[data-key]') ?? at ?? null); }
    }
    const was = anchor?.getBoundingClientRect().top ?? 0;
    change();
    if (!anchor?.getClientRects().length) return;
    const move = Math.round(anchor.getBoundingClientRect().top - was);
    if (move) (scroller ?? window).scrollBy({ top: move, behavior: 'instant' });
  };
}

/** How old a price is, when it is not of today. @param {string} at */
const old = at => (freshness(at).level === 'today' ? [] : [age(at)]);

/** What a store asks, as a link to the page of the product there. @param {Price} price @param {boolean} named Whether the name of the store is seen, or only read out. */
function priceLink(price, named) {
  const words = [el('span', { className: named ? 'article-store' : 'unseen', textContent: price.name }), ' ',
    price.cents === null ? el('span', { className: 'article-none', textContent: 'indisponible' }) : el('strong', { textContent: euros(price.cents) })];
  return price.url ? el('a', { className: 'article-price', href: price.url, target: '_blank', rel: 'noopener noreferrer' }, ...words, ' ', quiet('↗'))
    : el('span', { className: 'article-price' }, ...words);
}
/** What is said beside a price. @param {Price} price */
const beside = price => [...(price.low ? [el('span', { className: 'article-low', textContent: 'le moins cher' })] : []), ...old(price.at),
  ...(price.catalogue ? [el('span', { textContent: 'à vérifier', title: 'Prix du catalogue\u00a0: il peut changer une fois le retrait ou la livraison choisi.' })] : [])];

/** One line on screen: what changes in it, and what it showed last.
 * @typedef {{node: HTMLElement, head: HTMLElement, name: HTMLElement, tag: HTMLElement, note: HTMLElement, prices: HTMLElement | null, cells: Map<string, {said: string, node: HTMLElement}>}} Row */

/**
 * @param {{tick?: (line: Line, box: HTMLInputElement) => void}} [options] `tick` is told when the visitor ticks or unticks a product; without
 * it the lines have no box.
 */
export function productList({ tick } = {}) {
  /** Whether the visitor asked for the products that wait behind the button. */
  let expanded = false;
  /** @type {Showing | null} */
  let last = null;
  /** The box of each product: it goes with it from the list to the table, with the focus. @type {Map<string, HTMLInputElement>} */
  const boxes = new Map();
  /** @type {Map<string, Row>} */
  let rows = new Map();
  let headed = '';

  /** @param {string} className */
  const group = className => {
    const list = el('ul', { className: 'article-lines' }), head = el('thead', {}), body = el('tbody', {}), frame = el('div', { className: 'article-frame', hidden: true }, el('table', { className: 'article-table' }, head, body));
    list.setAttribute('role', 'list');
    return { list, head, body, frame, element: el('div', { className }, list, frame) };
  };
  const first = group('article-group'), far = group('article-group'), refused = group('article-group');
  const more = el('button', { type: 'button', className: 'row article-more', hidden: true }, el('span', { className: 'row-main row-name' }));
  const farTitle = el('summary', {}), away = el('details', { className: 'article-away', hidden: true }, farTitle, far.element);
  const outTitle = el('summary', {}), out = el('details', { className: 'article-away', hidden: true }, outTitle, refused.element);
  const element = el('div', { className: 'article-products' }, first.element, more, out, away);

  /** @param {string} key */
  const boxOf = key => {
    if (!tick) return null;
    const known = boxes.get(key);
    if (known) return known;
    const box = el('input', { type: 'checkbox' });
    box.addEventListener('change', () => { const line = last?.lines.get(key); if (line) tick(line, box); });
    boxes.set(key, box);
    return box;
  };
  /** The name of a product and what tells it from the others, with its box when there is one. @param {string} key */
  const what = key => {
    const name = el('span', { className: 'row-name' }), tag = el('span', { className: 'article-tag' }), note = el('span', { className: 'row-note' }), box = boxOf(key);
    const words = el('span', { className: 'article-what' }, el('span', {}, name, tag), note);
    return { name, tag, note, head: box ? el('label', { className: 'article-pick' }, box, words) : el('div', { className: 'article-pick' }, words) };
  };
  /** @param {string} key @returns {Row} */
  const listRow = key => {
    const parts = what(key), prices = el('ul', { className: 'article-prices' });
    prices.setAttribute('role', 'list');
    return { ...parts, prices, cells: new Map(), node: el('li', { className: 'article-line' }, parts.head, prices) };
  };
  /** @param {string} key @returns {Row} */
  const tableRow = key => {
    const parts = what(key);
    return { ...parts, prices: null, cells: new Map(), node: el('tr', {}, el('th', { scope: 'row' }, parts.head)) };
  };

  /** @param {Row} row @param {Line} line @param {Showing} showing @param {string} day */
  const fill = (row, line, showing, day) => {
    const on = !!showing.ticked?.has(line.id), box = boxes.get(line.key), extra = showing.under?.get(line.key);
    write(row.name, line.name);
    write(row.tag, on && showing.proposed ? 'proposé' : '');
    write(row.note, [line.note, line.score].filter(Boolean).join(' · '));
    const ticked = on && !showing.proposed;
    if (box && box.checked !== ticked) box.checked = ticked;
    row.node.toggleAttribute('data-on', on);
    row.node.dataset.key = line.key;
    /** @param {string} id @param {string} said @param {() => HTMLElement} make */
    const cell = (id, said, make) => { const known = row.cells.get(id), kept = known?.said === said ? known : { said, node: make() }; row.cells.set(id, kept); return kept.node; };
    if (row.prices) {
      place(row.prices, line.prices.map(price => cell(price.store, JSON.stringify([price, day]), () => el('li', {}, priceLink(price, true), ...beside(price)))));
      place(row.node, [row.head, row.prices, ...(extra ? [extra] : [])]);
      return;
    }
    const lead = /** @type {HTMLElement} */ (row.node.firstElementChild);
    place(lead, [row.head, ...(extra ? [extra] : [])]);
    place(row.node, [lead, ...showing.columns.map(({ id }) => {
      const price = line.prices.find(({ store }) => store === id);
      return cell(id, JSON.stringify([price, day]), () => {
        if (!price) return el('td', {}, quiet('–'), el('span', { className: 'unseen', textContent: 'Absent' }));
        const made = el('td', {}, priceLink(price, false), ...beside(price));
        made.toggleAttribute('data-low', price.low);
        return made;
      });
    })]);
  };

  /** @param {Showing} showing */
  const show = showing => {
    last = showing;
    const { lines, placed, columns } = showing, table = showing.table && columns.length > 1, day = new Date().toLocaleDateString('fr-FR');
    const mode = table ? `table ${columns.map(({ id }) => id).join()}` : 'list', held = document.activeElement, inside = held instanceof HTMLElement && element.contains(held) ? held : null;
    /** @type {typeof rows} */
    const next = new Map();
    /** @param {string} key */
    const node = key => {
      const line = lines.get(key), id = `${mode} ${key}`;
      if (!line) return [];
      const row = rows.get(id) ?? (table ? tableRow(key) : listRow(key));
      fill(row, line, showing, day);
      next.set(id, row);
      return [row.node];
    };
    const heading = JSON.stringify(table ? columns : []);
    if (heading !== headed) {
      headed = heading;
      for (const { head } of [first, far, refused]) head.replaceChildren(el('tr', {}, el('th', { scope: 'col', textContent: 'Produit' }),
        ...columns.map(({ name, mode: how }) => el('th', { scope: 'col' }, name, ...(how ? [' ', el('small', { textContent: how })] : [])))));
    }
    for (const [{ list, body, frame }, keys] of /** @type {const} */ ([[first, [...placed.top, ...(expanded ? placed.rest : [])]], [far, placed.away], [refused, placed.out]])) {
      const nodes = keys.flatMap(node);
      list.hidden = table; frame.hidden = !table || !nodes.length;
      place(list, table ? [] : nodes); place(body, table ? nodes : []);
    }
    rows = next;
    for (const key of [...boxes.keys()]) if (!lines.has(key)) boxes.delete(key);
    const waiting = expanded ? 0 : placed.rest.length;
    more.hidden = !waiting;
    write(/** @type {HTMLElement} */ (more.firstElementChild), waiting === 1 ? 'Voir 1 autre produit' : `Voir ${waiting} autres produits`);
    away.hidden = !placed.away.length;
    write(farTitle, `${placed.away.length === 1 ? '1 produit qui ne ressemble' : `${placed.away.length} produits qui ne ressemblent`} pas à «\u00a0${showing.name}\u00a0»`);
    out.hidden = !placed.out.length;
    write(outTitle, `${some(placed.out.length, 'produit')} écarté${placed.out.length > 1 ? 's' : ''} par vos réglages`);
    // From the list to the table, a line is another node: the focus goes with its product.
    if (inside && !inside.isConnected) take(inside.closest('[data-key]')?.getAttribute('data-key') ?? '');
  };
  /** Gives the focus to a line. @param {string} key */
  const take = key => {
    const row = [...rows.values()].find(({ node }) => node.dataset.key === key);
    /** @type {HTMLElement | null | undefined} */ (row?.node.querySelector('input, a') ?? element.querySelector('input, a'))?.focus({ preventScroll: true });
  };
  more.addEventListener('click', event => {
    if (!last) return;
    // What comes takes the place of the button: a second tap is not for it.
    ignoreSecondTap(event);
    const [key = ''] = last.placed.rest;
    expanded = true;
    show(last);
    take(key);
  });

  return {
    element, show,
    /** Back to the first products, for another article. */
    fold() { expanded = away.open = out.open = false; },
  };
}
