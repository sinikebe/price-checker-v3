// @ts-check
/* The basket split over the chosen stores, shown with their totals: what it comes to, what each store saves, and a
 * box to leave it out. */
import { boughtList, fill, missingList, price, storeName } from './basket-lines.js';
import { el } from './dom.js';
import { age } from './reference-item.js';
import { UNTICKED_KEY, parseUnticked, splitBasket } from './split.js';
import { storeId } from './stores.js';

/** @typedef {import('./split.js').Part} Part */
/** @typedef {import('./split.js').Split} Split */

/** @param {number} count */
const articles = count => `${count} ${count > 1 ? 'articles' : 'article'}`;
/** @param {number} cents @param {boolean} about */
const amount = (cents, about) => [about ? 'environ ' : '', el('strong', { textContent: price(cents) })];

/** The unticked stores, when the browser refuses to save them: they hold until the page is left. @type {Set<string> | null} */
let unsaved = null;
function untickedStores() {
  if (unsaved) return unsaved;
  try { return parseUnticked(localStorage.getItem(UNTICKED_KEY)); } catch { return new Set(); }
}
/** @param {Set<string>} unticked */
function keepUnticked(unticked) {
  try { localStorage.setItem(UNTICKED_KEY, JSON.stringify([...unticked])); unsaved = null; } catch { unsaved = unticked; }
}

/** What a store brings to the split, or would bring. @param {Part} part @returns {(Node | string)[]} */
function worth({ total, ticked, picks, saving, needed, about }) {
  if (!total.lines.length) return ['Aucun prix à compter.'];
  if (!picks.length || (!saving && !needed)) return [ticked ? 'Aucune économie\u00a0: rien n’y est moins cher.' : 'N’apporterait aucune économie.'];
  const only = `${ticked ? 'indispensable pour' : 'ajouterait'} ${articles(needed)}`;
  if (!saving) return [only[0]?.toUpperCase() + only.slice(1)];
  return [ticked ? 'Économie\u00a0: ' : 'Économie si coché\u00a0: ', ...amount(saving, about), needed ? ` · ${only}` : ''];
}

/** What the split is worth next to a single store. @param {Split} split @returns {(Node | string)[]} */
function compared({ parts, alone }) {
  if (!alone) return [];
  const { total: { store: { name }, lines }, saving, more, about } = alone;
  if (parts.filter(({ ticked, picks }) => ticked && picks.length).length === 1) return [`Un seul magasin retenu\u00a0: ${name}.`];
  const its = more ? `que chez ${name} pour les mêmes articles (${lines.length}), et ${more} de plus.` : `qu’en prenant tout chez ${name}.`;
  return saving ? [...amount(saving, about), ` de moins ${its}`] : [`Au même prix ${its}`];
}

/** One store. It stays the same element from one split to the next, so that it stays unfolded and keeps the focus.
 * @param {string} id @param {(id: string, ticked: boolean) => void} tick */
function entry(id, tick) {
  const box = el('input', { type: 'checkbox' }), name = el('span', {}), said = el('p', { className: 'split-worth' });
  const summary = el('summary', {}), more = el('div', { className: 'total-detail' }), details = el('details', {}, summary, more);
  const element = el('li', { className: 'total split-store' }, el('label', {}, box, name), said, details);
  /** @type {Part | null} */
  let shown = null;
  // Worked out when it is unfolded only, like the totals.
  const draw = () => {
    if (!shown || !details.open) return;
    const { picks } = shown;
    fill(more, boughtList(picks.map(({ line }) => line), (_, at) => {
      const next = picks[at]?.next;
      return el('span', { className: 'split-next' }, ...(next ? [`${price(next.line.cents)} chez ${next.total.store.name} `, age(next.line.seen.at)] : ['dans aucun autre magasin coché']));
    }));
  };
  details.addEventListener('toggle', draw);
  box.addEventListener('change', () => tick(id, box.checked));
  return {
    element,
    /** @param {Part} part */
    show(part) {
      shown = part;
      box.checked = part.ticked;
      fill(name, storeName(part.total));
      fill(said, ...worth(part));
      fill(summary, `${part.ticked ? '' : 'Y prendre '}${articles(part.picks.length)}\u00a0: `, el('span', {}, ...amount(part.cents, part.picks.some(({ line }) => !!line.content?.about))), ' ', part.oldest ? age(part.oldest) : '');
      details.hidden = !part.picks.length;
      element.dataset.covers = part.ticked && part.picks.length ? 'all' : 'none';
      element.toggleAttribute('data-off', !part.ticked);
      draw();
    },
  };
}

/** @param {(change: () => void) => void} keeping Makes a change and keeps the focus where it can. */
export function splitPanel(keeping) {
  const title = el('h3', { id: 'split-title', textContent: 'Panier réparti' }), sum = el('p', { className: 'split-sum' }), gain = el('p', { className: 'split-gain' });
  const hint = el('p', { className: 'hint', textContent: 'Chaque article est pris là où il coûte le moins. L’économie d’un magasin est ce que ses articles coûteraient de plus dans les autres magasins cochés. Frais et minimums de commande non déduits.' });
  const list = el('ol', { id: 'split-list' }), others = el('button', { type: 'button', className: 'secondary' });
  const lacking = el('summary', {}), its = el('div', {}), missing = el('details', { className: 'split-missing total-detail' }, lacking, its);
  sum.setAttribute('role', 'status');
  list.setAttribute('role', 'list');
  others.setAttribute('aria-controls', list.id);
  const element = el('section', { className: 'totals-side right', hidden: true }, el('div', { className: 'totals-head' }, title, sum, gain), el('div', { className: 'totals-scroll' }, hint, list, others, missing));
  element.setAttribute('aria-labelledby', title.id);

  /** Each store shown, by identity, in the order of the totals. @type {Map<string, ReturnType<typeof entry>>} */
  let entries = new Map();
  /** @type {readonly import('./basket.js').Article[]} */
  let basket = [];
  /** @type {readonly import('./totals.js').Total[]} */
  let totals = [];
  /** @type {readonly Part[]} */
  let parts = [];
  /** The stores ticked or unticked here: they do not go away under the finger. @type {Set<string>} */
  const touched = new Set();
  let beside = false, all = false;

  // Above the articles, the stores that bring nothing wait behind a button.
  const arrange = () => {
    const idle = beside ? [] : parts.filter(({ total, ticked, picks }) => ticked && !picks.length && !touched.has(storeId(total.store)));
    for (const [id, { element: one }] of entries) one.hidden = !all && idle.some(({ total }) => storeId(total.store) === id);
    others.hidden = !idle.length;
    others.textContent = all ? 'Masquer les magasins sans article' : idle.length > 1 ? `Voir les ${idle.length} magasins sans article` : 'Voir le magasin sans article';
    others.setAttribute('aria-expanded', String(all));
  };
  /** @param {string} id @param {boolean} ticked */
  const tick = (id, ticked) => {
    const unticked = new Set(untickedStores()), chosen = new Set(totals.map(({ store }) => storeId(store)));
    touched.add(id);
    if (ticked) unticked.delete(id); else unticked.add(id);
    keepUnticked(new Set([...unticked].filter(one => chosen.has(one))));
    draw();
  };
  const draw = () => {
    const split = splitBasket(basket, totals, untickedStores()), before = entries;
    parts = split.parts;
    entries = new Map(parts.map(part => {
      const id = storeId(part.total.store), one = before.get(id) ?? entry(id, tick);
      one.show(part);
      return [id, one];
    }));
    const items = [...entries.values()].map(({ element: one }) => one);
    if (list.children.length !== items.length || items.some((item, at) => item !== list.children[at])) list.replaceChildren(...items);
    const { count, cents, about, oldest } = split, partial = count < basket.length, none = !parts.some(({ ticked }) => ticked);
    fill(sum, ...(count ? [el('span', { className: 'total-price' }, ...amount(cents, about), partial ? ' partiel' : ''), ' ', el('span', {}, `${articles(count)} sur ${basket.length}`), ' ', age(oldest)]
      : [none ? 'Cochez au moins un magasin.' : 'Aucun prix à compter dans les magasins cochés.']));
    element.toggleAttribute('data-partial', partial);
    fill(gain, ...compared(split));
    gain.hidden = !gain.textContent;
    missing.hidden = none || !split.missing.length;
    lacking.textContent = `${articles(split.missing.length)} non ${split.missing.length > 1 ? 'comptés' : 'compté'}`;
    fill(its, missingList(split.missing));
    arrange();
  };
  others.addEventListener('click', () => {
    const [first] = [...entries.values()].filter(({ element: one }) => one.hidden);
    all = !all;
    keeping(arrange);
    // On to the first of those that appear, as with the totals.
    if (all) first?.element.querySelector('input')?.focus({ preventScroll: true });
  });

  return {
    element,
    /** Nothing to split with a single store. @param {readonly import('./basket.js').Article[]} all @param {readonly import('./totals.js').Total[]} next */
    show(all, next) {
      [basket, totals] = [all, next];
      element.hidden = !basket.length || totals.length < 2;
      if (!element.hidden) draw();
    },
    /** @param {boolean} enough Whether it stands beside the cart. */
    place(enough) { beside = enough; arrange(); },
  };
}
