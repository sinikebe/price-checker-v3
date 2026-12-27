// @ts-check
/* The results on screen. What several stores sell is compared, on shelves or in a table; what only one of them
 * shows is listed under its name. Sorted by the price of a kilogram, a litre or a piece, they all follow one another. */
import { byProduct, byUnitPrice, compare, columnNames, shopNames } from './by-product.js';
import { el, place } from './dom.js';
import { freshness } from './freshness.js';
import { nutriScore, offCode, offCounts, offReader, offSummary } from './off.js';
import { unitPrice } from './quantity.js';
import { age, euros, modeName } from './reference-item.js';
import { BRANDS } from './retailers.js';
import { areaOf, storeId } from './stores.js';

/** @typedef {import('./stores.js').Store} Store */
/** @typedef {import('./by-product.js').Product} Product */
/** @typedef {import('./by-product.js').Compared} Compared */
/** @typedef {'shelves' | 'table'} View */
/** @typedef {'shops' | 'unit'} Order */

export const VIEW_KEY = 'price-checker.results-view', ORDER_KEY = 'price-checker.results-order';
/** @returns {View} */
function savedView() { try { return localStorage.getItem(VIEW_KEY) === 'table' ? 'table' : 'shelves'; } catch { return 'shelves'; } }
/** The order chosen on this device, otherwise the one of the page. @param {Order} first @returns {Order} */
function savedOrder(first) { try { const saved = localStorage.getItem(ORDER_KEY); return saved === 'unit' || saved === 'shops' ? saved : first; } catch { return first; } }
/** @type {Record<import('./quantity.js').Unit, string>} */
const PER = { g: 'au kilo', ml: 'au litre', piece: 'à la pièce' };

/** @param {Store} store */
const fullName = store => [store.name, `${modeName[store.channel]} ${areaOf(store)}`.trim(), store.address].join(' · ');
/** The barcode that Open Food Facts may know a product by: one that is certain, or none. @param {Product} product */
const eanOf = product => product.sales.find(({ offer }) => offCode(offer.ean))?.offer.ean ?? '';
/** What is said while records are missing. */
const OFF_STATE = { ready: '', downloading: 'Téléchargement des fiches des produits, environ 5\u00a0Mo la première fois…',
  unavailable: 'Les fiches des produits sont indisponibles pour le moment.', saver: 'Fiches des produits non téléchargées\u00a0: l’économiseur de données est activé.' };
/** @param {string} words Only read out. */
const unseen = words => el('span', { className: 'unseen', textContent: words });

/** What it costs, as a link to its page on the site of the store.
 * @param {import('./by-product.js').Sale} sale @param {string} className @param {...(Node | string)} more */
const priceLink = ({ store, offer }, className, ...more) => el('a', { className, href: offer.url, target: '_blank', rel: 'noopener noreferrer', title: fullName(store) }, ...more);
/** For one kilogram, litre or piece, as the shop writes it. @param {string} label */
const forOne = label => {
  const text = el('small', { textContent: label });
  text.dataset.unit = unitPrice(label)?.unit ?? '';
  return text;
};
/** The price, and how old it is unless it was read today. @param {import('./by-product.js').Sale} sale @returns {(HTMLElement | string)[]} */
const price = ({ offer, at }) => [...(offer.available && offer.price !== null
  ? [el('strong', { textContent: euros.format(offer.price) }), ' ', forOne(offer.unit_price_label)]
  : [el('strong', { className: 'away', textContent: 'Indisponible' }), ' ', el('small', {})]), ...(freshness(at).level === 'today' ? [] : [' ', age(at)])];

/**
 * @param {{box: (product: Product) => HTMLInputElement, all: HTMLElement, limit: HTMLElement, view: () => {top: number, bottom: number}, rest: () => void, order?: Order}} page
 * `box` makes the box that ticks a product, `all` and `limit` go above the results, `view` is the part of the window that
 * nothing covers, and `rest` takes the focus when what had it goes away. `order` is how they are sorted as long as the visitor
 * chose nothing.
 */
export function resultsView({ box, all, limit, view: free, rest, order: first = 'shops' }) {
  let view = savedView(), order = savedOrder(first), changing = false;
  /** Draws the results again after the visitor pressed a button above them. @type {(pressed: HTMLElement) => void} */
  let again = () => {};
  /** What is on screen for each product, kept as long as the same stores show it. @type {Map<string, {sales: Product['sales'], node: HTMLElement}>} */
  let nodes = new Map();
  /** The day they were drawn: the page may stay open for longer, and the prices get older. */
  let day = '';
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
      again(button);
    });
    return button;
  };
  const choices = el('div', { className: 'view-choice', ariaLabel: 'Affichage des résultats' });
  choices.setAttribute('role', 'group');
  choices.append(choice('Rayons', 'shelves'), choice('Tableau', 'table'));

  const sort = el('select', { id: 'results-order' }, el('option', { value: 'shops', textContent: 'Ordre des magasins' }), el('option', { value: 'unit', textContent: 'Prix au kilo, litre ou pièce' }));
  sort.value = order;
  sort.addEventListener('change', () => {
    order = sort.value === 'unit' ? 'unit' : 'shops';
    try { localStorage.setItem(ORDER_KEY, order); } catch { /* It lasts as long as the page. */ }
    again(sort);
  });
  const sorting = el('div', { className: 'results-order' }, el('label', { htmlFor: sort.id, textContent: 'Trier' }), sort);

  const notes = el('div', { className: 'results-notes' });
  // What Open Food Facts says of the products is looked up once they are on screen, and written next to them where they are.
  /** @type {keyof typeof OFF_STATE} */
  let offState = 'ready';
  /** The products that the line under the notes counts. @type {readonly Product[]} */
  let counted = [];
  /** The barcodes that were asked for: a lookup that failed is made again when others come, not each time the page is drawn. @type {Set<string>} */
  const asked = new Set();
  /** Changes what is on screen without moving what the visitor reads. @type {(change: () => void) => void} */
  let settle = change => change();
  const reader = offReader({ downloading: () => { offState = 'downloading'; settle(count); } });
  /** @param {string} textContent @param {string} href */
  const source = (textContent, href) => el('a', { textContent, href, target: '_blank', rel: 'noopener noreferrer' });
  // Only what is said of a download is read out by itself, and once: the counts change with each store that answers.
  const counts = el('span', {}), state = el('span', {}), credit = el('span', { hidden: true }, 'Fiches et Nutri-Score\u00a0: ',
    source('Open Food Facts', 'https://fr.openfoodfacts.org'), ', ', source('licence ODbL', 'https://opendatacommons.org/licenses/odbl/1-0/'), '.');
  state.setAttribute('role', 'status');
  const records = el('p', { className: 'off-note' }, counts, ' ', state, ' ', credit);
  /** @param {HTMLElement} node @param {string} text */
  const write = (node, text) => { if (node.textContent !== text) node.textContent = text; };
  /** How many products have a record, or why they have none yet. */
  const count = () => {
    const tally = offCounts(counted.map(product => reader.peek(eanOf(product))));
    write(counts, tally.waiting ? '' : offSummary(tally));
    write(state, tally.waiting ? OFF_STATE[offState] : '');
    credit.hidden = tally.unusable === tally.total;
  };
  /** The Nutri-Score of a product, after what its line says already. @param {HTMLElement} score */
  const grade = score => {
    const text = nutriScore(reader.peek(score.dataset.ean ?? '')), before = text && score.previousSibling?.textContent ? ' · ' : '';
    if (score.textContent !== before + text) score.replaceChildren(before, el('span', { textContent: text }));
  };
  /** @param {readonly Product[]} products Those on screen. @param {(change: () => void) => void} still */
  const enrich = (products, still) => {
    counted = products; settle = still; count();
    const waiting = [...new Set(products.map(eanOf).filter(ean => reader.peek(ean) === undefined))];
    if (waiting.every(ean => asked.has(ean))) return;
    for (const ean of waiting) asked.add(ean);
    void reader.lookup(waiting).then(answer => {
      offState = answer;
      settle(() => { for (const score of /** @type {NodeListOf<HTMLElement>} */ (element.querySelectorAll('[data-ean]'))) grade(score); count(); });
    });
  };
  const shelves = el('ul', { className: 'shelves' });
  // The names of the stores stay in view while the rows go by, which a header cannot do in a frame that scrolls
  // sideways: a copy of it, laid over it, follows that frame.
  const copy = el('thead', {}), head = el('thead', {}), rows = el('tbody', {});
  const over = el('div', { className: 'prices-over', ariaHidden: 'true' }, el('table', {}, copy));
  const frame = el('div', { className: 'prices-frame', ariaLabel: 'Tableau des prix' }, el('table', {}, head, rows));
  frame.setAttribute('role', 'group');
  frame.addEventListener('scroll', () => { over.scrollLeft = frame.scrollLeft; });
  const table = el('div', { className: 'prices' }, over, frame);
  new ResizeObserver(() => table.style.setProperty('--names-h', `${over.offsetHeight}px`)).observe(over);
  const legend = el('p', { className: 'results-notes', textContent: 'Fond vert : le prix le plus bas. – : absent des résultats de ce magasin.' });
  const heading = el('h2', {}), several = el('section', {}, heading, shelves, table, legend);
  const title = el('h2', {}), lists = el('div', { className: 'alone' }), single = el('section', {}, title, lists);
  const none = el('p', { className: 'nothing' });
  shelves.setAttribute('role', 'list');
  const element = el('div', { className: 'results' }, el('div', { className: 'results-tools' }, choices, all, sorting), limit, notes, several, single, none);

  /** @param {Element} node */
  const area = node => node.getBoundingClientRect();
  /** From where a product is in view: in the table, the names of the stores cover it too. @param {Element} node @param {number} top */
  const from = (node, top) => table.contains(node) ? Math.max(top, area(over).bottom) : top;
  // From the keyboard, what takes the focus comes out from behind what covers it, whatever the browser does of it.
  element.addEventListener('focusin', ({ target }) => {
    if (changing || !(target instanceof HTMLElement) || !target.matches(':focus-visible')) return;
    const { top, bottom, left, right } = area(target), window = free(), first = from(target, window.top);
    if (top < first) scrollBy({ top: top - first, behavior: 'instant' });
    else if (bottom > window.bottom) scrollBy({ top: Math.min(bottom - window.bottom, top - first), behavior: 'instant' });
    const names = target.closest('tr')?.cells[0];
    if (!names || names.contains(target)) return;
    if (right > area(frame).right) frame.scrollLeft += right - area(frame).right; else if (left < area(names).right) frame.scrollLeft += left - area(names).right;
  });

  /** @param {Product} product */
  const label = product => {
    const { offer } = product.sales[0], input = boxes.get(product.key) ?? box(product), score = el('span', {});
    boxes.set(product.key, input);
    const small = el('small', { title: offer.ean ? `EAN ${offer.ean}` : [`Référence ${offer.reference}`, offer.ean_options.length ? `EAN possibles : ${offer.ean_options.join(', ')}` : ''].filter(Boolean).join(' · ') },
      [offer.brand, offer.quantity.length > 12 ? offer.quantity : offer.quantity.replaceAll(' ', '\u00a0')].filter(Boolean).join(' · '), score);
    score.dataset.ean = eanOf(product); grade(score);
    return el('label', {}, input, el('span', {}, el('strong', { textContent: offer.name }), ' ', small));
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

  /** @param {readonly Store[]} columns @param {ReturnType<typeof columnNames>} names */
  const header = (columns, names) => el('tr', {}, el('th', { scope: 'col', textContent: 'Produit' }), ...columns.map(store =>
    el('th', { scope: 'col', title: fullName(store) }, names.get(storeId(store)) ?? store.name, ' ', el('small', { textContent: modeName[store.channel] }))));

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

  /** What shows a product, in the order of the page. */
  const shown = () => [.../** @type {NodeListOf<HTMLElement>} */ (element.querySelectorAll('[data-product]'))];
  /** The products that the visitor has before them, to keep in place: the one that has the focus if most of it is in view, or
   * else all those entirely in view, or else the one most in view. None as long as what is above the results is in view: they
   * may grow under it.
   * @param {HTMLElement | null | undefined} on */
  const inView = on => {
    const { top, bottom } = free();
    /** @param {Element} node */
    const visible = node => Math.min(area(node).bottom, bottom) - Math.max(area(node).top, from(node, top));
    if (on && visible(on) * 2 > Math.min(area(on).height, bottom - from(on, top))) return [on];
    if (area(element).top > top + 48) return [];
    const near = shown().filter(node => visible(node) > 0), whole = near.filter(node => visible(node) > area(node).height - 2);
    return whole.length ? whole : near.sort((a, b) => visible(b) - visible(a)).slice(0, 1);
  };

  let frames = 0;
  /** The browser keeps the page in place by itself, but around what it chose, which may be what moves. It leaves the change being
   * made to this page, and takes over again once that is laid out. */
  const takeOver = () => {
    document.body.style.overflowAnchor = 'none';
    cancelAnimationFrame(frames);
    frames = requestAnimationFrame(() => { frames = requestAnimationFrame(() => { document.body.style.overflowAnchor = ''; }); });
  };

  return {
    element,
    takeOver,
    /** The products in the order of the page. @type {readonly Product[]} */
    products: [],
    /**
     * @param {readonly import('./selection.js').Shown[]} answers @param {readonly Store[]} stores All of them, for their names.
     * @param {string} nothing What to say when no store found anything.
     */
    show(answers, stores, nothing) {
      again = pressed => this.still(() => this.show(answers, stores, nothing), pressed);
      let { shared, alone } = byProduct(answers);
      const names = shopNames(stores), sorted = order === 'unit' ? byUnitPrice([...shared, ...alone.flatMap(({ products }) => products)]) : null;
      // One list, whatever sells them: what is cheapest would otherwise be anywhere on the page.
      if (sorted) { if (stores.length > 1) { shared = sorted.products; alone = []; } else alone = alone.map(({ store }) => ({ store, products: sorted.products })); }
      const today = new Date().toDateString();
      if (day !== today) { day = today; nodes = new Map(); }
      this.products = [...shared, ...alone.flatMap(({ products }) => products)];
      /** @type {typeof nodes} */
      const next = new Map();
      /** @param {string} kind @param {(product: Product) => HTMLElement} make @returns {(product: Product) => HTMLElement} */
      const keep = (kind, make) => product => {
        const key = `${kind} ${product.key}`, old = nodes.get(key);
        const same = old && old.sales.length === product.sales.length && old.sales.every(({ offer }, i) => offer === product.sales[i].offer);
        const node = same ? old.node : make(product);
        node.dataset.product = product.key;
        node.dataset.by = sorted?.by.get(product.key) ?? 'none';
        next.set(key, { sales: product.sales, node });
        return node;
      };

      const by = sorted?.units.map(unit => PER[unit]).join(', puis ');
      choices.hidden = several.hidden = !shared.length;
      sorting.hidden = !this.products.length;
      heading.textContent = !sorted ? 'Dans plusieurs magasins' : by ? `Du moins cher au plus cher ${by}` : 'Tous les produits';
      const inTable = view === 'table', columns = answers.map(s => s.store).filter(store => shared.some(p => p.sales.some(s => s.store === store)));
      shelves.hidden = inTable; table.hidden = legend.hidden = !inTable;
      place(shelves, inTable ? [] : shared.map(keep('shelf', product => shelf(product, names))));
      table.style.setProperty('--shops', String(columns.length));
      const short = columnNames(stores);
      copy.replaceChildren(header(columns, short)); head.replaceChildren(header(columns, short));
      place(rows, inTable ? shared.map(keep(`row ${columns.map(storeId)}`, product => row(product, columns))) : []);

      single.hidden = !alone.length;
      title.textContent = answers.length > 1 ? 'Dans un seul magasin' : by ? `Du moins cher au plus cher ${by}` : 'Résultats';
      place(lists, alone.map(({ store, products }) => {
        const { node, title, list } = fold(store);
        title.textContent = `${names.get(storeId(store))?.name ?? store.name} · ${modeName[store.channel]} (${products.length})`;
        title.title = fullName(store);
        place(list, products.map(keep('line', line)));
        return node;
      }));
      nodes = next;
      const keys = new Set(this.products.map(p => p.key));
      for (const key of [...boxes.keys()]) if (!keys.has(key)) boxes.delete(key);

      /** @param {string} id */
      const retailer = id => BRANDS.find(b => b.id === id)?.name ?? id;
      const numbered = new Set(answers.length > 1 ? answers.filter(s => s.result.items.some(offer => offer.reference)).map(s => retailer(s.store.brand)) : []);
      const loose = new Set(answers.filter(s => s.result.catalogue && s.result.items.length).map(s => retailer(s.store.brand)));
      // The line of the records stays as it is: what it says of a download is read out once.
      place(notes, [...(this.products.length ? [
        'Touchez un prix pour voir le produit sur le site du magasin.',
        ...(sorted?.without ? [`${sorted.without === 1 ? 'Un produit' : `${sorted.without} produits`} à la fin\u00a0: indisponible${sorted.without === 1 ? '' : 's'}, ou sans prix au kilo, au litre ou à la pièce.`] : []),
        ...[...loose].map(name => `${name} : prix du catalogue, mode de commande et créneau à confirmer.`),
        ...[...numbered].map(name => `${name} a ses propres numéros de produits : ils ne sont rapprochés qu’entre magasins ${name}.`),
      ] : []).map(textContent => el('p', { textContent })), records]);
      enrich(this.products, change => this.still(change));
      none.textContent = this.products.length ? '' : nothing;
    },
    /**
     * Makes a change without moving what the visitor has before them nor taking the focus from it: a product may go up the
     * page when another store has it too. When they do not all move together, most of them stay.
     * @param {() => void} change @param {HTMLElement} [fixed] What stays in any case, whatever the products do.
     */
    still(change, fixed) {
      if (changing) { change(); return; }
      changing = true;
      try {
        const held = document.activeElement, inside = held instanceof HTMLElement && element.contains(held) ? held : null;
        const on = /** @type {HTMLElement | null | undefined} */ (inside?.closest('[data-product]')), key = on?.dataset.product;
        const before = (fixed ? [fixed] : inView(on)).map(node => ({ node, id: node.dataset.product, top: area(node).top }));
        if (before.length) takeOver();
        change();
        const now = new Map(shown().map(node => [node.dataset.product, node]));
        const moves = before.flatMap(({ node, id, top }) => { const there = id ? now.get(id) : node; return there?.getClientRects().length ? [Math.round(area(there).top - top)] : []; });
        /** @param {number} move */
        const like = move => moves.filter(m => m === move).length;
        const move = moves.reduce((most, m) => like(m) > like(most) ? m : most, moves[0] ?? 0);
        if (move) scrollBy({ top: move, behavior: 'instant' });
        if (!inside || (document.activeElement === inside && inside.getClientRects().length)) return;
        const target = inside.getClientRects().length ? inside : now.get(key)?.querySelector('input');
        if (target) target.focus({ preventScroll: true }); else rest();
      } finally { changing = false; }
    },
  };
}
