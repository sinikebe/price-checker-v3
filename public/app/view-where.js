// @ts-check
/* « Où acheter »: the answer first, in big: the store where the whole list costs the least. Under it and on demand, the other
 * ways to buy it, each with what is bought where. Nothing is asked of a store here: the totals rest on the prices of the list. */
import { el, place } from './dom.js';
import { notes, outcomes } from './outcomes.js';
import { amountLabel } from './quantity.js';
import { age } from './price-age.js';
import { coursesRoute } from './shopping.js';
import { UNTICKED_KEY, parseUnticked } from './split.js';
import { ignoreSecondTap } from './steps-view.js';
import { areaOf, storeId } from './stores.js';
import { coverageLabel, unseen } from './totals.js';
import { pricesGiven } from './view-share.js';
import { modeName, price as euros, some } from './words.js';

/** @typedef {import('./totals.js').Line} Line */
/** @typedef {import('./totals.js').Total} Total */
/** @typedef {import('./stores.js').Store} Store */
/** @typedef {import('./split.js').Left} Left */
/** @typedef {import('./outcomes.js').Versus} Versus */
/** What is bought in one store. @typedef {{store: Store, lines: readonly Line[], cents: number, about: boolean}} Trip */

/** How many ways to buy show under the answer before the visitor asks for the other stores: three answers in all, not more. */
const FIRST = 2;
/** Why an article is not counted. */
export const REASONS = { unseen: 'pas encore de prix', area: 'prix d’une autre adresse de livraison', unavailable: 'indisponible',
  unit: 'vendu dans une autre unité que votre quantité', content: 'contenu du paquet à préciser', unticked: 'prix dans un magasin décoché' };

/** @param {number} cents @param {boolean} [about] */
export const price = (cents, about = false) => `${about ? 'environ ' : ''}${euros(cents)}`;
/** Writes a text, unless it is there already: what did not change is not touched. @param {Node} node @param {string} text */
export const put = (node, text) => { if (node.textContent !== text) node.textContent = text; };
/** @param {string} text */
const capital = text => text.charAt(0).toUpperCase() + text.slice(1);

/** How to call each store: by its name, with its mode when another one has the same.
 * @param {readonly Store[]} stores @returns {(store: Store) => string} */
export function naming(stores) {
  return store => stores.filter(({ name }) => name === store.name).length < 2 ? store.name : `${store.name} (${`${modeName[store.channel]} ${areaOf(store)}`.trim()})`;
}

/** What is bought for an article: the product and how many packages, unless it is one that nobody asked to count. @param {Line} line */
export function productLabel({ article, reference, content, count }) {
  const packs = !article.need && count === 1 ? '' : `${some(count, 'paquet')}${content?.milli && (count > 1 || article.need?.unit !== 'pack') ? ` (${content.about ? 'environ ' : ''}${amountLabel(count * content.milli, content.unit)})` : ''}`;
  return { product: [reference.name, reference.quantity].filter(Boolean).join(', '), packs };
}

/** What an article costs in a store: a link to the page of its product there, when the store gave one.
 * @param {Line} line @param {string} store How the store is called. */
export function priceLink({ cents, content, reference, seen }, store) {
  const link = el('a', { className: 'where-price', target: '_blank', rel: 'noopener noreferrer' }, price(cents, !!content?.about));
  if (!seen.url) return link;
  link.href = seen.url; link.title = `Voir «\u00a0${reference.name}\u00a0» chez ${store}`;
  link.append(el('span', { className: 'unseen', textContent: `, chez ${store}` }), el('span', { ariaHidden: 'true', textContent: '\u00a0↗' }));
  return link;
}

/** What one way to buy is made of, and the way to the shopping. It is written again only when what it says changed; the
 * focus then stays on the same link. */
function waySheet() {
  const way = el('a', { className: 'secondary' }), body = el('div', { className: 'where-trips' }), element = el('div', { className: 'where-detail' }, body, way);
  let said = '';
  return {
    element,
    /** @param {readonly Trip[]} trips @param {readonly Left[]} missing @param {(store: Store) => string} name @param {string} action Empty when the view has it elsewhere. */
    show(trips, missing, name, action) {
      put(way, action); way.hidden = !trips.length || !action;
      if (trips.length) way.href = coursesRoute(trips.map(({ store }) => store));
      const now = JSON.stringify([trips.map(({ store, lines, cents, about }) => [name(store), cents, about, lines.map(line => [line.article.id, line.article.name, productLabel(line), line.cents, line.seen.url, age(line.seen.at).textContent])]),
        missing.map(({ article, why, seen }) => [article.id, article.name, why, seen?.at])]);
      if (now === said) return;
      said = now;
      const held = body.contains(document.activeElement) ? /** @type {HTMLElement} */ (document.activeElement).dataset.key : undefined;
      body.replaceChildren(...trips.flatMap(({ store, lines, cents, about }) => [
        ...(trips.length > 1 ? [el('p', { className: 'where-store' }, el('strong', { textContent: name(store) }), el('span', { textContent: price(cents, about) }))] : []),
        el('ul', { className: 'where-lines' }, ...lines.map(line => {
          const { product, packs } = productLabel(line), link = priceLink(line, name(store));
          link.dataset.key = `${line.article.id} ${storeId(store)}`;
          return el('li', { className: 'where-line' }, el('span', { className: 'where-what' }, el('strong', { textContent: line.article.name }),
            el('span', { className: 'hint', textContent: [product, packs].filter(Boolean).join(' · ') })), el('span', { className: 'where-seen' }, link, age(line.seen.at)));
        })),
      ]), ...(missing.length ? [el('p', { className: 'where-store' }, el('strong', { textContent: trips.length ? 'Sans prix ici' : 'Aucun prix ici' })),
        el('ul', { className: 'where-lines' }, ...missing.map(({ article, why }) => {
          const link = el('a', { className: 'where-fix', href: `#article=${encodeURIComponent(article.id)}`, textContent: article.name });
          link.dataset.key = article.id;
          return el('li', { className: 'where-line' }, link, el('span', { className: 'hint', textContent: capital(REASONS[why]) }));
        }))] : []));
      if (held !== undefined) /** @type {HTMLElement | null} */ ([...body.querySelectorAll('a')].find(link => link.dataset.key === held) ?? element.closest('details')?.querySelector('summary'))?.focus({ preventScroll: true });
    },
  };
}

/** One way to buy, folded: what it is, what it comes to. It is the same element from one update to the next: it stays unfolded,
 * and keeps the focus. Its articles are worked out when it is unfolded only.
 * @param {HTMLElement} [first] What comes before its articles. */
function wayRow(first) {
  const name = el('span', { className: 'row-name' }), note = el('span', { className: 'row-note' }), cost = el('span', { className: 'row-price' });
  const summary = el('summary', { className: 'row' }, el('span', { className: 'row-main' }, name, note), cost), sheet = waySheet();
  if (first) sheet.element.prepend(first);
  const details = el('details', { className: 'where-row' }, summary, sheet.element), element = el('li', {}, details);
  /** @type {(() => void) | null} */
  let draw = null;
  details.addEventListener('toggle', () => { if (details.open) draw?.(); });
  return {
    element, summary,
    words: () => [name, cost, note].map(part => part.textContent).filter(Boolean).join(', '),
    /** @param {{title: string, note: string, cost: string, warn: boolean, trips: readonly Trip[], missing: readonly Left[], name: (store: Store) => string, action: string}} way */
    show({ title, note: words, cost: sum, warn, trips, missing, name: call, action }) {
      put(name, title); put(note, words); put(cost, sum);
      summary.classList.toggle('warn', warn);
      draw = () => sheet.show(trips, missing, call, action);
      if (details.open) draw();
    },
  };
}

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

/** What a store brings to the split, or would bring. @param {import('./split.js').Part} part */
function worth({ ticked, picks, saving, needed, about }) {
  if (!picks.length || (!saving && !needed)) return 'Aucune économie';
  const only = `${ticked ? 'indispensable pour' : 'ajouterait'} ${some(needed, 'article')}`;
  if (!saving) return capital(only);
  return `${ticked ? 'Économie' : 'Économie si coché'}\u00a0: ${price(saving, about)}${needed ? ` · ${only}` : ''}`;
}

/** What a way saves next to the best store, on the articles they share. @param {Versus} versus */
function versusLabel({ saving, more, fewer, about }) {
  const same = more || fewer ? ' sur les mêmes articles' : '';
  return [saving > 0 ? `${price(saving, about)} de moins${same}` : saving < 0 ? `${price(-saving, about)} de plus sur les mêmes articles` : '', more ? `${some(more, 'article')} de plus` : ''].filter(Boolean).join(', ');
}

/** @param {readonly string[]} names « A », « A et B », « A, B et C ». */
const listed = names => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} et ${names.at(-1)}`;

/** @param {import('./session.js').Session} session @param {import('./app.js').Go} go @param {import('./view-share.js').Sharing} sharing
 * @returns {import('./app.js').View} */
export function make(session, go, sharing) {
  const title = el('h1', { tabIndex: -1, textContent: 'Où acheter' });
  // Said once when it changes; the card says the rest.
  const said = el('p', { className: 'where-said' });
  said.setAttribute('role', 'status');
  const where = el('span', {}), total = el('strong', {}), cover = el('span', {}), fresh = el('span', {});
  const card = el('div', { className: 'answer where-answer', hidden: true }, where, total, el('span', { className: 'where-cover' }, cover, fresh));
  const own = waySheet(), ownSummary = el('summary', { textContent: 'Voir les articles' }), ownDetails = el('details', { className: 'where-own', hidden: true }, ownSummary, own.element);
  const rows = el('ul', { className: 'stack where-rows' });
  rows.setAttribute('role', 'list');
  const others = el('button', { type: 'button', className: 'plain', hidden: true });
  const proposed = el('span', {}), check = el('a', { className: 'where-check' }), packages = el('span', {}), need = el('a', { className: 'where-check' });
  const hints = { proposed: el('p', { className: 'hint' }, proposed, check), packages: el('p', { className: 'hint' }, packages, need), about: el('p', { className: 'hint', textContent: '«\u00a0Environ\u00a0»\u00a0: le poids d’un paquet est approximatif.' }),
    catalogue: el('p', { className: 'hint', textContent: 'Prix «\u00a0à vérifier\u00a0»\u00a0: il peut changer une fois le retrait ou la livraison choisi.' }), costs: el('p', { className: 'hint', textContent: 'Hors livraison, minimum de commande et cartes de fidélité.' }) };
  const foot = el('div', { className: 'where-notes', hidden: true }, ...Object.values(hints));
  const element = el('div', {}, title, said, card, ownDetails, rows, others, foot);

  const courses = el('a', { className: 'primary', textContent: 'Faire mes courses ici' }), write = el('a', { className: 'primary', href: '/', textContent: 'Écrire ma liste' });
  const choose = el('a', { className: 'primary', href: '#magasins', textContent: 'Choisir mes magasins' }), search = el('button', { type: 'button', className: 'primary', textContent: 'Chercher les prix' });
  const bar = el('div', {}, courses, write, choose, search);
  search.addEventListener('click', event => { ignoreSecondTap(event); go(''); void session.search(); });

  /** The stores to tick, behind their own fold: above what is bought where, so that they stay in place when it changes. */
  const boxes = el('ul', { className: 'where-boxes' }), choosing = el('details', { className: 'where-choose' }, el('summary', { textContent: 'Choisir les magasins' }), boxes);
  const pairRow = wayRow(), splitRow = wayRow(choosing);
  /** @type {Map<string, {element: HTMLElement, box: HTMLInputElement, name: HTMLElement, worth: HTMLElement}>} */
  let ticks = new Map();
  /** The rows of the stores alone, of the stores that did not answer and of the articles without a price, each by what it is about.
   * @type {Map<string, ReturnType<typeof wayRow>>} */
  let alone = new Map();
  /** @type {Map<string, {element: HTMLElement, name: HTMLElement, note: HTMLElement}>} */
  let bare = new Map();
  let all = false, made = 0;

  /** What unticking a store comes to is far from the box: it is read out. */
  const sum = el('p', { className: 'unseen' });
  sum.setAttribute('role', 'status');
  element.append(sum);
  /** @param {string} id @param {boolean} on */
  const tick = (id, on) => {
    const unticked = new Set(untickedStores()), box = ticks.get(id)?.box, top = box?.getBoundingClientRect().top ?? 0;
    if (on) unticked.delete(id); else unticked.add(id);
    keepUnticked(unticked);
    update();
    put(sum, splitRow.words());
    // What is above may have changed height: the box stays where it was pressed.
    const moved = (box?.getBoundingClientRect().top ?? 0) - top, column = element.closest('main[data-columns] .view');
    if (moved && column) column.scrollTop += moved; else if (moved) scrollBy({ top: moved, behavior: 'instant' });
  };
  /** @param {string} id */
  const tickOf = id => {
    const known = ticks.get(id);
    if (known) return known;
    const box = el('input', { type: 'checkbox' }), name = el('strong', {}), its = el('span', { className: 'hint' });
    its.id = `where-worth-${++made}`; box.setAttribute('aria-describedby', its.id);
    box.addEventListener('change', () => tick(id, box.checked));
    box.addEventListener('click', ignoreSecondTap);
    return { element: el('li', {}, el('label', { className: 'where-box' }, box, el('span', { className: 'row-main' }, name, its))), box, name, worth: its };
  };
  /** A line that does not unfold: a link, or a few words with a button. @param {string} key @param {() => HTMLElement} draw */
  const bareOf = (key, draw) => {
    const known = bare.get(key);
    if (known) return known;
    const name = el('span', { className: 'row-name' }), note = el('span', { className: 'row-note' }), row = draw();
    row.prepend(el('span', { className: 'row-main' }, name, note));
    return { element: el('li', {}, row), name, note };
  };
  others.addEventListener('click', () => {
    const before = new Set([...rows.children]);
    all = !all; update();
    // On to the first of those that appear: the button is now after the last one.
    if (all) /** @type {HTMLElement | null | undefined} */ ([...rows.children].find(row => !before.has(row))?.querySelector('summary, a, button'))?.focus({ preventScroll: true });
  });

  const update = () => {
    const { items, stores, running } = session, result = outcomes(items, stores, untickedStores()), { best, pair, split, count } = result, name = naming(stores);
    const state = !items.length ? 'Votre liste est vide.' : !stores.length ? 'Choisissez d’abord vos magasins.' : best ? (running ? 'Réponse provisoire\u00a0: la recherche continue.' : '')
      : running ? 'Recherche en cours. La réponse arrive ici.' : 'Cherchez les prix de votre liste.';
    put(said, state);
    said.classList.toggle('unseen', !!best);
    write.hidden = !!items.length; choose.hidden = !items.length || !!stores.length; search.hidden = !items.length || !stores.length || !!best || !!running;
    for (const node of [card, ownDetails, foot]) node.hidden = !best;
    courses.hidden = !best;

    /** @type {HTMLElement[]} */
    const lines = [], nextAlone = new Map(), nextBare = new Map(), nextTicks = new Map();
    if (best) {
      const lacking = best.missing.map(({ article }) => `«\u00a0${article.name}\u00a0»`);
      put(where, `Tout chez ${name(best.store)}`); put(total, price(best.cents, best.about));
      const bare = best.lines.filter(({ article }) => !article.need).length;
      put(cover, `${coverageLabel(best)}${bare ? `, dont ${bare} sans quantité` : ''}${lacking.length ? `, sans ${lacking.length > 2 ? `${lacking[0]} ni ${lacking.length - 1} autres` : lacking.join(' ni ')}` : ''} · `);
      const old = running ? 'provisoire' : age(best.oldest);
      if (fresh.textContent !== (typeof old === 'string' ? old : old.textContent)) fresh.replaceChildren(old);
      courses.href = coursesRoute([best.store]);
      own.show([best], best.missing, name, '');

      // What the answer lacks comes first: a missing price is never a detail.
      const without = best.missing.length > 3 ? [] : best.missing;
      for (const { article, why } of without) {
        const key = `article ${article.id}`, row = bareOf(key, () => el('a', { className: 'row warn' }));
        /** @type {HTMLAnchorElement} */ (row.element.firstElementChild).href = `#article=${encodeURIComponent(article.id)}`;
        const known = why === 'unseen' ? session.found.get(article.id) : undefined;
        put(row.name, article.name); put(row.note, known ? (known.products ? 'Produit à choisir' : 'Rien trouvé') : why === 'unseen' && pricesGiven(session, sharing) ? 'Aucun prix reçu' : capital(REASONS[why]));
        nextBare.set(key, row); lines.push(row.element);
      }
      if (best.missing.length > 3) {
        const row = bareOf('articles', () => el('a', { className: 'row warn', href: '/' }));
        put(row.name, `${best.missing.length} articles sans prix`); put(row.note, 'Voir ma liste');
        nextBare.set('articles', row); lines.push(row.element);
      }
    }
    if (items.length) for (const store of stores) {
      const id = storeId(store);
      if (!session.reasons.has(id)) continue;
      const key = `store ${id}`, row = bareOf(key, () => {
        const again = el('button', { type: 'button', className: 'plain', textContent: 'Réessayer' });
        again.addEventListener('click', event => { ignoreSecondTap(event); go(''); void session.search({ stores: [store] }); });
        return el('div', { className: 'row warn' }, again);
      });
      put(row.name, name(store)); put(row.note, 'Pas de réponse aujourd’hui');
      row.element.querySelector('button')?.setAttribute('aria-label', `Réessayer ${name(store)}`);
      nextBare.set(key, row); lines.push(row.element);
    }
    // The card says how many articles the best store has: a way says it again only when it has another number of them.
    if (best && pair) {
      const { split: { cents, about, count: has, missing, parts }, stores: used, versus } = pair;
      pairRow.show({ title: 'En deux magasins', note: [listed(used.map(({ store }) => name(store))), versusLabel(versus), has !== best.lines.length ? `${some(has, 'article')} sur ${count}` : ''].filter(Boolean).join(' · '),
        cost: price(cents, about), warn: has < best.lines.length, missing, name, action: 'Faire mes courses ainsi',
        trips: parts.filter(({ picks }) => picks.length).map(part => ({ store: part.total.store, lines: part.picks.map(({ line }) => line), cents: part.cents, about: part.picks.some(({ line }) => !!line.content?.about) })) });
      lines.push(pairRow.element);
    }
    if (best && split) {
      const { split: { cents, about, count: has, missing, parts }, stores: used, versus } = split;
      splitRow.show({ title: used.length > 1 ? `En ${used.length} magasins` : used.length ? 'Dans un seul magasin' : 'Aucun magasin coché',
        note: has ? [versusLabel(versus) || 'Au même prix', has !== best.lines.length ? `${some(has, 'article')} sur ${count}` : ''].filter(Boolean).join(' · ') : 'Cochez au moins un magasin.',
        cost: has ? price(cents, about) : '', warn: has < best.lines.length, missing: has ? missing : [], name, action: 'Faire mes courses ainsi',
        trips: parts.filter(({ ticked, picks }) => ticked && picks.length).map(part => ({ store: part.total.store, lines: part.picks.map(({ line }) => line), cents: part.cents, about: part.picks.some(({ line }) => !!line.content?.about) })) });
      for (const part of parts) {
        if (!part.total.lines.length) continue;
        const id = storeId(part.total.store), one = tickOf(id);
        one.box.checked = part.ticked; put(one.name, name(part.total.store)); put(one.worth, worth(part));
        nextTicks.set(id, one);
      }
      place(boxes, [...nextTicks.values()].map(one => one.element));
      lines.push(splitRow.element);
    }
    // A store that did not answer and has nothing is told above already.
    const single = result.others.filter(one => !(unseen(one) && session.reasons.has(storeId(one.store)))), first = Math.max(0, FIRST - Number(!!pair) - Number(!!split)), folds = single.length > first;
    for (const one of folds && !all ? single.slice(0, first) : single) {
      const id = storeId(one.store), has = one.lines.length;
      if (unseen(one)) {
        const key = `unseen ${id}`, row = bareOf(key, () => el('div', { className: 'row' }));
        put(row.name, name(one.store)); put(row.note, 'Pas encore de prix');
        nextBare.set(key, row); lines.push(row.element);
        continue;
      }
      const row = alone.get(id) ?? wayRow();
      row.show({ title: `${has ? 'Tout chez' : 'Chez'} ${name(one.store)}`, note: has ? coverageLabel(one) : 'Aucun article à compter', cost: has ? price(one.cents, one.about) : '', warn: has < count,
        trips: has ? [one] : [], missing: one.missing, name, action: 'Faire mes courses ici' });
      nextAlone.set(id, row); lines.push(row.element);
    }
    alone = nextAlone; bare = nextBare; ticks = nextTicks;
    place(rows, lines);
    rows.hidden = !lines.length;
    others.hidden = !folds;
    const hidden = single.length - first;
    put(others, all ? 'Voir moins de magasins' : hidden > 1 ? `Voir les ${hidden} autres magasins` : 'Voir l’autre magasin');
    others.setAttribute('aria-expanded', String(all));

    const told = notes(items, result);
    put(proposed, told.proposed > 1 ? `${told.proposed} produits sont proposés par le site. ` : 'Un produit est proposé par le site. ');
    put(check, told.proposed > 1 ? 'Vérifiez-les.' : 'Vérifiez-le.'); check.href = `#article=${encodeURIComponent(told.first)}`;
    put(packages, told.packages > 1 ? `${told.packages} articles sans quantité\u00a0: comptés pour un paquet, ou l’équivalent. ` : 'Un article sans quantité\u00a0: compté pour un paquet, ou l’équivalent. ');
    put(need, told.packages > 1 ? 'Indiquer les quantités' : 'Indiquer la quantité'); need.href = `#article=${encodeURIComponent(told.bare)}`;
    hints.proposed.hidden = !told.proposed; hints.packages.hidden = !told.packages; hints.about.hidden = !told.about; hints.catalogue.hidden = !told.catalogue;
  };
  return { element, bar, title: () => 'Où acheter', open() { update(); }, update };
}
