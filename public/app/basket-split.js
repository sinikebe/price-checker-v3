// @ts-check
/* The basket split over the chosen stores, shown with their totals: what it comes to, what each store saves, and a
 * box to leave it out. */
import { boughtList, fill, missingList, price, storeName } from './basket-lines.js';
import { el } from './dom.js';
import { freshness } from './freshness.js';
import { age, modeName, shopLink } from './reference-item.js';
import { ignoreSecondTap } from './steps-view.js';
import { UNTICKED_KEY, parseUnticked, splitBasket } from './split.js';
import { areaOf, storeId } from './stores.js';

/** @typedef {import('./split.js').Part} Part */
/** @typedef {import('./split.js').Split} Split */

/** @param {number} count */
const articles = count => `${count} ${count > 1 ? 'articles' : 'article'}`;
/** @param {number} cents @param {boolean} about */
const amount = (cents, about) => [about ? 'environ ' : '', el('strong', { textContent: price(cents) })];

/** How a store is called in a sentence: with its mode when another one has the same name.
 * @param {import('./totals.js').Total} total @param {readonly import('./totals.js').Total[]} totals */
const called = ({ store }, totals) => totals.filter(({ store: { name } }) => name === store.name).length < 2 ? store.name
  : `${store.name} (${`${modeName[store.channel]} ${areaOf(store)}`.trim()})`;
/** How old a comparison is, when it rests on a price clearly older than those already dated next to it.
 * @param {string} since @param {string} oldest */
const older = (since, oldest) => since && Date.parse(since) < Date.parse(oldest) && freshness(since).level !== freshness(oldest).level ? [' ', age(since)] : [];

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
function worth({ total, ticked, picks, saving, needed, about, since, oldest }) {
  if (!total.lines.length) return ['Aucun prix à compter.'];
  if (!picks.length || (!saving && !needed)) return ['Aucune économie'];
  const only = `${ticked ? 'indispensable pour' : 'ajouterait'} ${articles(needed)}`;
  if (!saving) return [only[0]?.toUpperCase() + only.slice(1)];
  return [ticked ? 'Économie\u00a0: ' : 'Économie si coché\u00a0: ', ...amount(saving, about), ...older(since, oldest), needed ? ` · ${only}` : ''];
}

/** What the split is worth next to a single store. @param {Split} split @returns {(Node | string)[]} */
function compared({ parts, alone, missing, oldest }) {
  if (!alone) return [];
  const { total, saving, more, about, since } = alone, name = called(total, parts.map(part => part.total)), count = total.lines.length;
  if (parts.filter(({ ticked, picks }) => ticked && picks.length).length === 1) return [`Un seul magasin retenu\u00a0: ${name}.`];
  const its = more ? `que chez ${name} pour ${count > 1 ? `les ${count} mêmes articles` : 'le même article'}, et ${more} de plus.`
    : `qu’en prenant ${missing.length ? 'ces articles' : 'tout'} chez ${name}.`;
  return saving ? [...amount(saving, about), ` de moins ${its}`, ...older(since, oldest)] : [`Au même prix ${its}`];
}

let made = 0;
/** One store. It stays the same element from one split to the next, so that it stays unfolded and keeps the focus.
 * @param {string} id @param {(id: string, ticked: boolean) => void} tick */
function entry(id, tick) {
  const box = el('input', { type: 'checkbox' }), name = el('span', {}), said = el('p', { className: 'split-worth' });
  // Said with the box, by its position in the page: the identity of a store is not one of an element.
  said.id = `split-worth-${++made}`;
  box.setAttribute('aria-describedby', said.id);
  const summary = el('summary', {}), more = el('div', { className: 'total-detail' }), details = el('details', {}, summary, more);
  // In the place of the articles, so that the stores below do not move when there are none.
  const bare = el('p', { textContent: 'Rien n’y est moins cher.' }), element = el('li', { className: 'total split-store' }, el('label', {}, box, name), said, details, bare);
  /** @type {Part | null} */
  let shown = null;
  /** @type {readonly import('./totals.js').Total[]} */
  let totals = [];
  // Worked out when it is unfolded only, like the totals.
  const draw = () => {
    if (!shown || !details.open) return;
    const { picks } = shown;
    fill(more, boughtList(picks.map(({ line }) => line), (_, at) => {
      const next = picks[at]?.next;
      if (!next) return el('span', { className: 'split-next', textContent: 'dans aucun autre magasin coché' });
      const { cents, content, reference, seen } = next.line;
      // Another reference may be another size: it is named.
      const other = reference.id === picks[at]?.line.reference.id ? '' : `, pour ${[reference.name, reference.quantity].filter(Boolean).join(', ')}`;
      return el('span', { className: 'split-next' }, `${content?.about ? 'environ ' : ''}${price(cents)} chez `, shopLink(seen, reference.name, called(next.total, totals)), `${seen.catalogue ? ' (mode à confirmer)' : ''}${other} `, age(seen.at));
    }));
  };
  details.addEventListener('toggle', draw);
  box.addEventListener('change', () => tick(id, box.checked));
  // The list may have moved under a double click: its second one is for no other store.
  box.addEventListener('click', ignoreSecondTap);
  return {
    element,
    top: () => box.getBoundingClientRect().top,
    /** @param {Part} part @param {readonly import('./totals.js').Total[]} all */
    show(part, all) {
      [shown, totals] = [part, all];
      box.checked = part.ticked;
      fill(name, storeName(part.total));
      fill(said, ...worth(part));
      fill(summary, `${part.ticked ? '' : 'Y prendre '}${articles(part.picks.length)}\u00a0: `, el('span', {}, ...amount(part.cents, part.picks.some(({ line }) => !!line.content?.about))), ' ', part.oldest ? age(part.oldest) : '');
      details.hidden = !part.picks.length;
      bare.hidden = !details.hidden || !part.total.lines.length;
      element.dataset.covers = part.ticked && part.picks.length ? 'all' : 'none';
      element.toggleAttribute('data-off', !part.ticked);
      draw();
    },
  };
}

/** @param {(change: () => void) => void} keeping Makes a change and keeps the focus where it can. */
export function splitPanel(keeping) {
  const title = el('h3', { id: 'split-title', textContent: 'Panier réparti' }), sum = el('p', { className: 'split-sum' }), gain = el('p', { className: 'split-gain' });
  const hint = el('p', { className: 'hint' });
  const list = el('ol', { id: 'split-list' }), others = el('button', { type: 'button', className: 'secondary' });
  const lacking = el('summary', {}), its = el('div', {}), missing = el('details', { className: 'split-missing total-detail' }, lacking, its);
  sum.setAttribute('role', 'status');
  list.setAttribute('role', 'list');
  others.setAttribute('aria-controls', list.id);
  const scroll = el('div', { className: 'totals-scroll' }, hint, list, others, missing);
  const head = el('div', { className: 'totals-head' }, title, sum, gain), element = el('section', { className: 'totals-side right', hidden: true }, head, scroll);
  element.setAttribute('aria-labelledby', title.id);

  /** Each store shown, by identity, in the order of the totals. @type {Map<string, ReturnType<typeof entry>>} */
  let entries = new Map();
  /** @type {readonly import('./basket.js').Article[]} */
  let basket = [];
  /** @type {readonly import('./totals.js').Total[]} */
  let totals = [];
  /** @type {readonly Part[]} */
  let parts = [];
  /** Above the articles, the ticked stores that bring nothing wait behind a button, and come after the others. Ticking
   * only takes stores out of there, and changes no place: nothing slips under the finger. @type {Set<string>} */
  let waiting = new Set(), last = new Set();
  let beside = false, all = false;

  /** @param {Part} part */
  const idle = ({ ticked, picks }) => ticked && !picks.length;
  const wait = () => { last = new Set(beside ? [] : parts.filter(idle).map(({ total }) => storeId(total.store))); waiting = new Set(last); };
  const arrange = () => {
    for (const part of parts) if (!idle(part)) waiting.delete(storeId(part.total.store));
    const ordered = [...entries].sort(([a], [b]) => Number(last.has(a)) - Number(last.has(b))), items = ordered.map(([, { element: one }]) => one);
    if (list.children.length !== items.length || items.some((item, at) => item !== list.children[at])) list.replaceChildren(...items);
    for (const [id, { element: one }] of ordered) one.hidden = !all && waiting.has(id);
    others.hidden = !waiting.size;
    others.textContent = all ? 'Masquer les magasins sans article' : waiting.size > 1 ? `Voir les ${waiting.size} magasins sans article` : 'Voir le magasin sans article';
    others.setAttribute('aria-expanded', String(all));
  };
  /** @param {string} id @param {boolean} ticked */
  const tick = (id, ticked) => {
    const unticked = new Set(untickedStores()), one = entries.get(id), top = one?.top() ?? 0;
    if (ticked) unticked.delete(id); else unticked.add(id);
    keepUnticked(unticked);
    // What is above may change height: the box stays where it was pressed.
    head.style.minHeight = `${head.offsetHeight}px`;
    draw();
    const scroller = beside ? scroll : element.closest('.basket');
    if (scroller && one) scroller.scrollTop += one.top() - top;
  };
  const draw = () => {
    const split = splitBasket(basket, totals, untickedStores()), before = entries;
    parts = split.parts;
    entries = new Map(parts.map(part => {
      const id = storeId(part.total.store), one = before.get(id) ?? entry(id, tick);
      one.show(part, totals);
      return [id, one];
    }));
    const { count, cents, about, oldest } = split, partial = count < basket.length, none = !parts.some(({ ticked }) => ticked);
    fill(sum, ...(count ? [el('span', { className: 'total-price' }, ...amount(cents, about), partial ? ' partiel' : ''), ' ', el('span', {}, `${articles(count)} sur ${basket.length}`), ' ', age(oldest)]
      : [none ? 'Cochez au moins un magasin.' : 'Aucun prix à compter dans les magasins cochés.']));
    element.toggleAttribute('data-partial', partial);
    fill(gain, ...compared(split));
    missing.hidden = none || !split.missing.length;
    lacking.textContent = `${articles(split.missing.length)} non ${split.missing.length > 1 ? 'comptés' : 'compté'}`;
    fill(its, missingList(split.missing));
    arrange();
  };
  others.addEventListener('click', () => {
    const [first] = waiting;
    all = !all;
    keeping(arrange);
    // On to the first of those that appear, as with the totals.
    if (all && first) entries.get(first)?.element.querySelector('input')?.focus({ preventScroll: true });
  });

  return {
    element,
    /** Nothing to split with a single store. @param {readonly import('./basket.js').Article[]} all @param {readonly import('./totals.js').Total[]} next */
    show(all, next) {
      const same = all === basket && next.length === totals.length && next.every(({ store }) => entries.has(storeId(store)));
      [basket, totals] = [all, next];
      element.hidden = !basket.length || totals.length < 2;
      if (element.hidden) return;
      hint.textContent = `Chaque article au prix le plus bas. Économie d’un magasin\u00a0: ce que ses articles coûteraient de plus dans les autres cochés. Hors frais et minimums de commande.${basket.some(article => !article.need) ? ' Sans quantité voulue, les tailles peuvent différer.' : ''}`;
      head.style.minHeight = '';
      draw();
      // Only the ages or the ticks may have changed: every store stays where it is.
      if (same) return;
      wait();
      arrange();
    },
    /** @param {boolean} enough Whether it stands beside the cart. */
    place(enough) { beside = enough; head.style.minHeight = ''; wait(); arrange(); },
  };
}
