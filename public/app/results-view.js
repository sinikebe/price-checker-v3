// @ts-check
/* The results on screen. What several stores sell is compared, on shelves or in a table; what only one of them
 * shows is listed under its name. */
import { byProduct, compare, shopNames } from './by-product.js';
import { el, place } from './dom.js';
import { euros, modeName } from './reference-item.js';
import { BRANDS } from './retailers.js';
import { areaOf, storeId } from './stores.js';

/** @typedef {import('./stores.js').Store} Store */
/** @typedef {import('./by-product.js').Product} Product */
/** @typedef {import('./by-product.js').Compared} Compared */
/** @typedef {'shelves' | 'table'} View */

export const VIEW_KEY = 'price-checker.results-view';
/** @returns {View} */
function savedView() { try { return localStorage.getItem(VIEW_KEY) === 'table' ? 'table' : 'shelves'; } catch { return 'shelves'; } }

/** @param {Store} store */
const fullName = store => [store.name, `${modeName[store.channel]} ${areaOf(store)}`.trim(), store.address].join(' · ');
/** @param {string} words Only read out. */
const unseen = words => el('span', { className: 'unseen', textContent: words });

/** What it costs, as a link to its page on the site of the store.
 * @param {import('./by-product.js').Sale} sale @param {string} className @param {...(Node | string)} more */
const priceLink = ({ store, offer }, className, ...more) => el('a', { className, href: offer.url, target: '_blank', rel: 'noopener noreferrer', title: fullName(store) }, ...more);
/** @param {import('./by-product.js').Sale} sale @returns {[HTMLElement, string, HTMLElement]} */
const price = ({ offer }) => offer.available && offer.price !== null
  ? [el('strong', { textContent: euros.format(offer.price) }), ' ', el('small', { textContent: offer.unit_price_label })]
  : [el('strong', { className: 'away', textContent: 'Indisponible' }), ' ', el('small', {})];

/**
 * @param {{box: (product: Product) => HTMLInputElement, all: HTMLElement, limit: HTMLElement, covered: () => number, rest: () => void}} page
 * `box` makes the box that ticks a product, `all` and `limit` go above the results, `covered` is how far down the window
 * is covered, and `rest` takes the focus when what had it goes away.
 */
export function resultsView({ box, all, limit, covered, rest }) {
  let view = savedView();
  /** @type {() => void} */
  let again = () => {};
  /** What is on screen for each product, kept as long as the same stores show it. @type {Map<string, {sales: Product['sales'], node: HTMLElement}>} */
  let nodes = new Map();
  /** The box of each product. It goes with it to another place of the page, with the focus and with what was said on it.
   * @type {Map<string, HTMLInputElement>} */
  const boxes = new Map();
  /** The list of each store, that the visitor may have folded. @type {Map<string, {node: HTMLElement, title: HTMLElement, list: HTMLElement}>} */
  const folds = new Map();

  /** @param {string} label @param {View} chosen */
  const choice = (label, chosen) => {
    const button = el('button', { type: 'button', textContent: label, ariaPressed: String(view === chosen) });
    button.addEventListener('click', () => {
      view = chosen;
      for (const other of choices.children) other.setAttribute('aria-pressed', String(other === button));
      try { localStorage.setItem(VIEW_KEY, view); } catch { /* It lasts as long as the page. */ }
      again();
    });
    return button;
  };
  const choices = el('div', { className: 'view-choice', ariaLabel: 'Affichage des résultats' });
  choices.setAttribute('role', 'group');
  choices.append(choice('Rayons', 'shelves'), choice('Tableau', 'table'));

  const notes = el('div', { className: 'results-notes' });
  const shelves = el('ul', { className: 'shelves' });
  // The names of the stores stay in view while the rows go by, which a header cannot do in a frame that scrolls
  // sideways: a copy of it, laid over it, follows that frame.
  const copy = el('thead', {}), head = el('thead', {}), rows = el('tbody', {});
  const over = el('div', { className: 'prices-over', ariaHidden: 'true' }, el('table', {}, copy));
  const frame = el('div', { className: 'prices-frame' }, el('table', {}, head, rows));
  frame.addEventListener('scroll', () => { over.scrollLeft = frame.scrollLeft; });
  // From the keyboard, a price comes out from behind the names of the products or from beyond the edge.
  frame.addEventListener('focusin', ({ target }) => {
    if (!(target instanceof HTMLAnchorElement) || !target.matches(':focus-visible')) return;
    const { left, right } = target.getBoundingClientRect(), from = target.closest('tr')?.cells[0].getBoundingClientRect().right ?? 0, to = frame.getBoundingClientRect().right;
    if (right > to) frame.scrollLeft += right - to; else if (left < from) frame.scrollLeft += left - from;
  });
  const table = el('div', { className: 'prices' }, over, frame);
  new ResizeObserver(() => table.style.setProperty('--names-h', `${over.offsetHeight}px`)).observe(over);
  const legend = el('p', { className: 'results-notes', textContent: 'Fond vert : le prix le plus bas. – : absent des résultats de ce magasin.' });
  const several = el('section', {}, el('h2', { textContent: 'Dans plusieurs magasins' }), shelves, table, legend);
  const title = el('h2', {}), lists = el('div', { className: 'alone' }), single = el('section', {}, title, lists);
  const none = el('p', { className: 'nothing' });
  shelves.setAttribute('role', 'list');
  const element = el('div', { className: 'results' }, el('div', { className: 'results-tools' }, choices, all), limit, notes, several, single, none);

  /** @param {Product} product */
  const label = product => {
    const { offer } = product.sales[0], input = boxes.get(product.id) ?? box(product);
    boxes.set(product.id, input);
    return el('label', {}, input, el('span', {}, el('strong', { textContent: offer.name }), ' ',
      el('small', { textContent: [offer.brand, offer.quantity.replaceAll(' ', '\u00a0')].filter(Boolean).join(' · '), title: offer.ean ? `EAN ${offer.ean}` : `Référence ${offer.reference}` })));
  };

  /** @param {Product} product @param {ReturnType<typeof shopNames>} names */
  const shelf = (product, names) => {
    const signs = compare(product).map(sale => {
      const { name, mode } = names.get(storeId(sale.store)) ?? { name: sale.store.name, mode: true };
      const sign = priceLink(sale, 'price-sign', el('span', { textContent: mode ? `${name} ${modeName[sale.store.channel]}` : name }), ' ', ...price(sale), ' ',
        el('span', { className: 'rank', textContent: { '': '', same: 'Même prix', best: 'Le moins cher', more: `+\u00a0${euros.format(sale.more / 100)}` }[sale.rank] }));
      sign.dataset.rank = sale.rank;
      return el('li', {}, sign);
    });
    const list = el('ul', {}, ...signs);
    list.setAttribute('role', 'list');
    return el('li', { className: 'shelf' }, label(product), list);
  };

  /** @param {readonly Store[]} columns @param {ReturnType<typeof shopNames>} names */
  const header = (columns, names) => el('tr', {}, el('th', { scope: 'col', textContent: 'Produit' }), ...columns.map(store =>
    el('th', { scope: 'col', title: fullName(store) }, names.get(storeId(store))?.name ?? store.name, ' ', el('small', { textContent: modeName[store.channel] }))));

  /** @param {Product} product @param {readonly Store[]} columns */
  const row = (product, columns) => {
    const sales = compare(product);
    return el('tr', {}, el('th', { scope: 'row' }, label(product)), ...columns.map(store => {
      const sale = sales.find(s => s.store === store);
      if (!sale) return el('td', {}, el('span', { ariaHidden: 'true', textContent: '–' }), unseen('Absent des résultats'));
      const cell = el('td', {}, priceLink(sale, 'price', ...price(sale), sale.rank === 'best' ? unseen(' Le moins cher') : ''));
      cell.dataset.rank = sale.rank;
      return cell;
    }));
  };

  /** @param {Product} product */
  const line = product => el('li', {}, label(product), priceLink(product.sales[0], 'price', ...price(product.sales[0])));

  /** @param {Store} store */
  const fold = store => {
    const id = storeId(store), known = folds.get(id);
    if (known) return known;
    const summary = el('summary', {}), list = el('ul', {}), made = { node: el('details', { open: true }, summary, list), title: summary, list };
    list.setAttribute('role', 'list');
    folds.set(id, made);
    return made;
  };

  /** @param {string} id */
  const find = id => [.../** @type {NodeListOf<HTMLElement>} */ (element.querySelectorAll('[data-product]'))].find(node => node.dataset.product === id);

  return {
    element,
    /** The products in the order of the page. @type {readonly Product[]} */
    products: [],
    /**
     * @param {readonly import('./selection.js').Shown[]} shown @param {readonly Store[]} stores All of them, for their names.
     * @param {string} nothing What to say when no store found anything.
     */
    show(shown, stores, nothing) {
      again = () => this.still(() => this.show(shown, stores, nothing));
      const { shared, alone } = byProduct(shown), names = shopNames(stores);
      this.products = [...shared, ...alone.flatMap(({ products }) => products)];
      /** @type {typeof nodes} */
      const next = new Map();
      /** @param {string} kind @param {(product: Product) => HTMLElement} make @returns {(product: Product) => HTMLElement} */
      const keep = (kind, make) => product => {
        const key = `${kind} ${product.id}`, old = nodes.get(key);
        const same = old && old.sales.length === product.sales.length && old.sales.every(({ offer }, i) => offer === product.sales[i].offer);
        const node = same ? old.node : make(product);
        node.dataset.product = product.id;
        next.set(key, { sales: product.sales, node });
        return node;
      };

      choices.hidden = several.hidden = !shared.length;
      const inTable = view === 'table', columns = shown.map(s => s.store).filter(store => shared.some(p => p.sales.some(s => s.store === store)));
      shelves.hidden = inTable; table.hidden = legend.hidden = !inTable;
      place(shelves, inTable ? [] : shared.map(keep('shelf', product => shelf(product, names))));
      table.style.setProperty('--shops', String(columns.length));
      copy.replaceChildren(header(columns, names)); head.replaceChildren(header(columns, names));
      place(rows, inTable ? shared.map(keep(`row ${columns.map(storeId)}`, product => row(product, columns))) : []);

      single.hidden = !alone.length;
      title.textContent = shown.length > 1 ? 'Dans un seul magasin' : 'Résultats';
      place(lists, alone.map(({ store, products }) => {
        const { node, title, list } = fold(store);
        title.textContent = `${names.get(storeId(store))?.name ?? store.name} · ${modeName[store.channel]} (${products.length})`;
        title.title = fullName(store);
        place(list, products.map(keep('line', line)));
        return node;
      }));
      nodes = next;
      const ids = new Set(this.products.map(p => p.id));
      for (const id of [...boxes.keys()]) if (!ids.has(id)) boxes.delete(id);

      /** @param {string} id */
      const retailer = id => BRANDS.find(b => b.id === id)?.name ?? id;
      const numbered = new Set(shown.length > 1 ? shown.filter(s => s.result.items.some(offer => !offer.ean)).map(s => retailer(s.store.brand)) : []);
      const loose = new Set(shown.filter(s => s.result.catalogue && s.result.items.length).map(s => retailer(s.store.brand)));
      notes.replaceChildren(...(this.products.length ? [
        'Touchez un prix pour voir le produit sur le site du magasin.',
        ...[...loose].map(name => `${name} : prix du catalogue, mode de commande et créneau à confirmer.`),
        ...[...numbered].map(name => `${name} ne donne pas le code-barres : ses produits ne sont rapprochés qu’entre magasins ${name}.`),
      ] : []).map(textContent => el('p', { textContent })));
      none.textContent = this.products.length ? '' : nothing;
    },
    /**
     * Makes a change without moving what the visitor is looking at nor taking the focus from it: a product may go up the
     * page when another store has it too.
     * @param {() => void} change
     */
    still(change) {
      const line = covered(), held = document.activeElement, inside = held instanceof HTMLElement && element.contains(held) ? held : null;
      const on = /** @type {HTMLElement | null | undefined} */ (inside?.closest('[data-product]'))?.dataset.product ?? '';
      // As long as the top of the results is in view, they may grow under it.
      const seen = element.getBoundingClientRect().top >= line ? undefined
        : [.../** @type {NodeListOf<HTMLElement>} */ (element.querySelectorAll('[data-product]'))].find(node => node.getBoundingClientRect().bottom > line);
      const id = seen?.dataset.product, top = seen?.getBoundingClientRect().top ?? 0;
      change();
      const now = id === undefined ? undefined : find(id);
      if (now) scrollBy({ top: now.getBoundingClientRect().top - top, behavior: 'instant' });
      if (inside && (!inside.isConnected || document.activeElement !== inside)) {
        const target = inside.isConnected ? inside : find(on)?.querySelector('input');
        if (target) target.focus({ preventScroll: true }); else rest();
      }
    },
  };
}
