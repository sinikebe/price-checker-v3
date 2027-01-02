// @ts-check
/* « Ma liste »: what the visitor buys, one line each, with the price found for it. The search of the whole list starts here, and its
 * prices come in their lines. */
import { el, place } from './dom.js';
import { rowOf } from './item-row.js';
import { MAX_ITEMS, MAX_NAME, addItem, itemName, pastedLines, putBackItem } from './items.js';
import { searchError } from './product-search.js';
import { age } from './price-age.js';
import { freshness } from './freshness.js';
import { shopNames } from './by-product.js';
import { MAX_STORES } from './session.js';
import { ignoreSecondTap } from './steps-view.js';
import { storeId } from './stores.js';
import { undoLine } from './undo-line.js';
import { isShared, shareAlert, shareState, whatWaits } from './view-share.js';
import { tune } from './view-tune.js';
import { price as euros, some } from './words.js';

/** @typedef {import('./items.js').Item} Item */
/** @typedef {import('./item-row.js').Row} Row */

/** Why nothing was asked of the stores. @type {Partial<Record<import('./session.js').Refusal, string>>} */
const WHY = {
  busy: 'Une recherche est déjà en cours.', elsewhere: 'Une recherche est en cours dans un autre onglet. Ses prix arriveront ici aussi.', offline: 'Pas de connexion Internet\u00a0: les magasins ne peuvent pas répondre.',
  many: `Une recherche prend ${MAX_STORES} magasins au plus. Gardez-en moins dans «\u00a0Magasins\u00a0».`,
  nothing: 'Tous les prix sont déjà ceux d’aujourd’hui.', failed: 'L’extension n’a pas répondu. Réessayez.',
  extension: 'L’extension ne répond pas. Ajoutez-la, ou rechargez cette page.', extensions: 'Plusieurs extensions répondent. Gardez-en une seule.', stores: 'Choisissez d’abord un magasin.',
};
/** Where that is put right. @type {Partial<Record<import('./session.js').Refusal, [string, string]>>} */
const THERE = { extension: ['/tester-extension', 'Ajouter l’extension'], stores: ['#magasins', 'Choisir mes magasins'], many: ['#magasins', 'Voir mes magasins'] };

/** What a line says under the name of its article. @param {Row} row */
function noteOf({ state, need, product, proposed, packs, count }) {
  if (state === 'priced') return `${proposed ? 'Proposé\u00a0: ' : ''}${packs > 1 && !need ? `${packs} paquets de ` : ''}${product}`;
  if (state === 'choose') return count ? `${some(count, 'produit')} possible${count > 1 ? 's' : ''}` : 'Rien de sûr\u00a0: à vérifier';
  return { searching: 'Recherche en cours…', waiting: 'En attente', elsewhere: 'Pas de prix dans vos magasins', content: 'Contenu du paquet à préciser', unit: 'Vendu dans une autre unité', unavailable: 'Indisponible en ce moment', none: 'Rien trouvé', new: 'Pas encore de prix' }[state];
}

/** @param {import('./session.js').Session} session @param {import('./app.js').Go} go @param {import('./view-share.js').Sharing} sharing
 * @returns {import('./app.js').View} */
export function make(session, go, sharing) {
  const title = el('h1', { tabIndex: -1 }), lead = el('p', { className: 'lead' });
  const input = el('input', { id: 'list-new', type: 'text', maxLength: MAX_NAME, autocomplete: 'off', enterKeyHint: 'done' });
  const name = el('label', { htmlFor: input.id }), add = el('button', { type: 'submit', className: 'secondary', textContent: 'Ajouter' });
  const look = el('a', { className: 'plain list-look', hidden: true });
  const form = el('form', { id: 'list-form', className: 'field' }, name, el('div', {}, input, add), look);
  const undo = undoLine('list-said', () => putBack());
  /** For the article that was just added. */
  const tuning = el('button', { type: 'button', className: 'plain', textContent: 'Personnaliser', hidden: true });
  let latest = '';
  tuning.setAttribute('aria-haspopup', 'dialog');
  undo.element.append(tuning);
  tuning.addEventListener('click', () => tune(session, latest));
  const rows = el('ul', { className: 'stack list-rows' }), aside = el('ul', { className: 'stack' });
  const where = el('p', {}), track = el('div', { className: 'list-track', ariaHidden: 'true' });
  const progress = el('div', { className: 'list-progress', tabIndex: -1, hidden: true }, where, track, session.steps.doing);
  const said = el('span', {}), there = el('a', { className: 'plain', hidden: true }), notice = el('p', { className: 'hint' }, said, ' ', there);
  const example = el('div', { className: 'card list-example', hidden: true });
  where.setAttribute('role', 'status'); notice.setAttribute('role', 'status');
  for (const list of [rows, aside]) list.setAttribute('role', 'list');
  const sharedName = el('span', { className: 'row-name' }), shared = el('span', { className: 'row-note' }), share = el('a', { className: 'row list-share', href: '#partage' }, el('span', { className: 'row-main' }, sharedName, shared));
  const alert = el('p', { className: 'unseen' });
  alert.setAttribute('role', 'status');
  /** What can be done with the whole list, whatever is known of its prices. */
  const more = el('div', { className: 'list-more' }, el('a', { className: 'plain', href: '#courses', textContent: 'Cocher mes courses' }), el('a', { className: 'plain', href: '#partage', textContent: 'Partager la liste' }));
  const element = el('div', {}, title, lead, share, alert, form, undo.element, session.steps.step, notice, aside, rows, more, example, session.steps.log);

  const search = el('button', { type: 'button', className: 'primary' }), stop = el('button', { type: 'button', className: 'secondary', textContent: 'Arrêter', hidden: true });
  const answer = el('a', { className: 'primary list-answer', href: '#ou-acheter', textContent: 'Voir où acheter' });
  const start = el('button', { type: 'submit', className: 'primary', textContent: 'Commencer ma liste' }), show = el('button', { type: 'button', className: 'secondary', textContent: 'Voir un exemple' });
  start.setAttribute('form', form.id);
  // Where a search is stands with the button that stops it: the lines of the list stay in place.
  const tick = el('a', { className: 'primary', href: '#courses', textContent: 'Cocher mes courses', hidden: true });
  const bar = el('div', {}, progress, tick, search, answer, stop, start, show);
  // A line that is pressed is not drawn again under the finger: somebody else may be changing the list.
  let pressed = false;
  rows.addEventListener('pointerdown', () => { pressed = true; });
  for (const end of ['pointerup', 'pointercancel']) addEventListener(end, () => { if (pressed) setTimeout(() => { pressed = false; if (element.isConnected) update(); }); }, true);

  /** The articles that the last paste added: they go away together. @type {readonly Item[] | null} */
  let pasted = null;
  /** @type {Map<string, {said: string, node: HTMLElement}>} */
  let drawn = new Map();

  /** The article taken out that was told already. @type {typeof session.removed} */
  let gone = null;
  /** An article was taken out in its own view: it is said here, with the way back. */
  const tellGone = () => {
    if (!session.removed || session.removed === gone) return;
    gone = session.removed; pasted = null;
    say(`«\u00a0${gone.item.name}\u00a0» retiré de la liste.`, true);
    // Once the shell has given the focus: the button that took it out is gone.
    queueMicrotask(() => undo.button.focus());
  };
  /** @param {string} message @param {boolean} [undoable] */
  const say = (message, undoable = false) => {
    tuning.hidden = true;
    if (!undoable) { session.removed = null; pasted = null; }
    undo.button.textContent = pasted ? 'Annuler l’ajout' : 'Rétablir';
    undo.say(message, undoable);
  };
  const typing = () => {
    const words = itemName(input.value);
    look.hidden = !words || !session.stores.length;
    look.textContent = `Voir seulement les prix de «\u00a0${words}\u00a0»`;
    look.href = `#prix=${encodeURIComponent(words)}`;
  };
  /** @param {string} [raw] What was pasted, when it is several lines. */
  const added = (raw = input.value) => {
    const lines = /[\r\n]/.test(raw.trim()) ? pastedLines(raw) : [], many = lines.length > 1, known = new Set(session.items.map(({ id }) => id));
    const list = session.change(all => (many ? lines : [raw]).reduce((next, line) => addItem(next, crypto.randomUUID(), line), all));
    input.focus();
    const news = list.filter(({ id }) => !known.has(id)), words = itemName(raw);
    if (many) {
      session.removed = null; pasted = news.length ? news : null;
      const left = lines.length - news.length;
      say([news.length ? `${some(news.length, 'article')} ajouté${news.length > 1 ? 's' : ''}.` : 'Aucun article ajouté.', left ? `${some(left, 'ligne')} laissée${left > 1 ? 's' : ''} de côté\u00a0: déjà dans la liste, ou trop courte${left > 1 ? 's' : ''}.` : ''].filter(Boolean).join(' '), !!news.length);
      return;
    }
    if (!news.length) { say(!words ? 'Écrivez au moins deux caractères.' : list.length >= MAX_ITEMS ? `La liste est limitée à ${MAX_ITEMS} articles.` : `«\u00a0${words}\u00a0» est déjà dans la liste.`); return; }
    input.value = ''; typing(); say(`«\u00a0${words}\u00a0» ajouté.`);
    latest = news[0]?.id ?? ''; tuning.hidden = !latest;
  };
  const putBack = () => {
    const gone = session.removed, paste = pasted;
    if (paste) {
      // Not what was changed since, here or in another tab.
      session.change(all => all.filter(item => !paste.some(({ id, name }) => id === item.id && name === item.name && !item.words.length && !item.rules && !item.chosen)));
      say('Ajout annulé.'); input.focus();
    } else if (gone) {
      const list = session.change(all => putBackItem(all, gone.item, gone.at)), back = list.some(({ id }) => id === gone.item.id);
      say(back ? `«\u00a0${gone.item.name}\u00a0» rétabli.` : `«\u00a0${gone.item.name}\u00a0» n’a pas pu être rétabli\u00a0: la liste est pleine, ou un article porte ce nom.`);
      (back ? link(gone.item.id) ?? input : input).focus();
    }
  };
  /** @param {string} id @returns {HTMLElement | null} */
  const link = id => drawn.get(id)?.node.querySelector('a') ?? null;

  form.addEventListener('submit', event => { event.preventDefault(); added(); });
  input.addEventListener('input', typing);
  input.addEventListener('paste', event => {
    const text = event.clipboardData?.getData('text') ?? '';
    if (/[\r\n]/.test(text.trim())) { event.preventDefault(); added(text); }
  });
  /** @param {{items?: readonly Item[], stores?: readonly import('./stores.js').Store[]}} [what] */
  const ask = async what => {
    // What is missing is asked for where it is given, and the list waits.
    if (!session.stores.length) go('magasins'); else await session.search(what);
  };
  search.addEventListener('click', event => { ignoreSecondTap(event); void ask(); });
  stop.addEventListener('click', event => { ignoreSecondTap(event); session.stop(); });
  show.addEventListener('click', () => {
    if (!example.children.length) example.append(el('p', { className: 'hint', textContent: 'Exemple, avec des prix inventés.' }),
      el('div', { className: 'answer' }, el('span', { textContent: 'Tout chez Magasin A' }), el('strong', { textContent: '12,27\u00a0€' }), el('span', { textContent: '4 articles sur 4' })),
      ...[['Œufs plein air', 'x12', '3,30\u00a0€'], ['Lait demi-écrémé', '6 bouteilles', '5,88\u00a0€'], ['Pâtes', '2 paquets', '1,90\u00a0€'], ['Mayonnaise', '1 pot', '1,19\u00a0€']].map(([what, size, price]) =>
        el('div', { className: 'row' }, el('span', { className: 'row-main' }, el('span', { className: 'row-name', textContent: what }), el('span', { className: 'row-note', textContent: size })), el('span', { className: 'row-price', textContent: price }))));
    example.hidden = !example.hidden;
    show.textContent = example.hidden ? 'Voir un exemple' : 'Masquer l’exemple';
    show.setAttribute('aria-expanded', String(!example.hidden));
    if (!example.hidden) example.scrollIntoView({ block: 'nearest' });
  });
  show.setAttribute('aria-expanded', 'false');

  /** @param {Map<string, {said: string, node: HTMLElement}>} known @param {string} key @param {string} said @param {() => HTMLElement} draw */
  const keep = (known, key, said, draw) => {
    const old = known.get(key);
    if (old && (old.said === said || pressed)) return old;
    const node = old?.node ?? el('li', {}), held = node.contains(document.activeElement);
    // The line stays: a press that began on it is not lost.
    node.replaceChildren(draw());
    if (held) /** @type {HTMLElement | null} */ (node.querySelector('a, button'))?.focus({ preventScroll: true });
    return { said, node };
  };

  /** @type {Map<string, {said: string, node: HTMLElement}>} */
  let failed = new Map();
  const update = () => {
    const { items, stores, running, ended, reasons } = session, empty = !items.length, held = bar.contains(document.activeElement) ? document.activeElement : null;
    const names = shopNames(stores), seen = new Map(items.map(item => [item.id, rowOf(item, session)])), all = [...seen.values()];
    title.textContent = empty ? 'Où vos courses coûtent-elles le moins cher\u00a0?' : 'Ma liste';
    // How old the prices are, once for all of them: the oldest one tells.
    const oldest = all.map(({ at }) => at).filter(Boolean).sort()[0];
    lead.textContent = empty ? 'Écrivez votre liste. Les prix viennent de vos magasins.' : `${some(items.length, 'article')} · ${stores.length ? some(stores.length, 'magasin') : 'aucun magasin choisi'}${oldest && freshness(oldest).level !== 'today' ? ` · prix d${/^[aeiouh]/.test(freshness(oldest).label) ? '’' : 'e '}${freshness(oldest).label}` : ''}`;
    name.textContent = empty ? 'Premier article' : 'Ajouter un article';
    input.placeholder = empty ? 'Par exemple\u00a0: œufs' : 'Lait, pâtes…';
    // Without a share any more, the list set aside before joining is still to be found from here.
    const state = shareState(sharing), left = !state && sharing.former ? `${whatWaits(sharing.former)}, toujours sur cet appareil` : '', aloud = shareAlert(sharing);
    share.hidden = !state && !left; sharedName.textContent = left ? 'Votre liste d’avant le partage' : 'Liste partagée';
    if (shared.textContent !== (state || left)) shared.textContent = state || left;
    if (alert.textContent !== aloud) alert.textContent = aloud;
    more.hidden = empty; /** @type {HTMLElement} */ (more.lastElementChild).hidden = !!state || !!left;
    add.hidden = empty; start.hidden = show.hidden = !empty; if (!empty) example.hidden = true;

    const lines = new Map(items.map(item => {
      const row = /** @type {Row} */ (seen.get(item.id)), store = row.store ? names.get(storeId(row.store))?.name ?? row.store.name : '';
      // Chosen, here or by somebody who shares the list, and without a price here: which product it is says more.
      const chosen = item.chosen && row.state === 'elsewhere' ? item.references.map(reference => reference.name) : [];
      const note = chosen.length ? `${chosen[0]}${chosen.length > 1 ? `, ou ${some(chosen.length - 1, 'autre produit', 'autres produits')}` : ''}` : session.recalled || row.state !== 'new' ? noteOf(row) : '';
      const price = row.cents !== null ? euros(row.cents) : row.state === 'choose' ? 'Choisir' : row.state === 'content' ? 'Préciser' : ['none', 'unit', 'unavailable'].includes(row.state) ? 'Changer' : '';
      const said = JSON.stringify([item.name, row.need, note, price, store, row.at.slice(0, 10), new Date().toDateString(), !!item.taken]);
      return [item.id, keep(drawn, item.id, said, () => {
        const line = el('a', { className: 'row', href: `#article=${encodeURIComponent(item.id)}` },
          el('span', { className: 'row-main' }, el('span', { className: 'row-name' }, item.name, ...(row.need ? [' ', el('small', { textContent: row.need })] : [])),
            el('span', { className: 'row-note' }, ...(item.taken ? [`Pris${note && (chosen.length || row.state === 'priced') ? ` · ${note}` : ''}`] : [...(row.at && age(row.at).dataset.level !== 'today' ? [age(row.at), ' · '] : []), note]))),
          el('span', { className: 'row-price' }, price, ...(store ? [' ', el('small', { textContent: store })] : [])));
        line.toggleAttribute('data-done', !!item.taken);
        return line;
      })];
    }));
    drawn = lines;
    place(rows, [...lines.values()].map(({ node }) => node));
    for (const [id, { node }] of lines) {
      // The article that stands beside the list, on a wide window.
      if (element.closest('main')?.dataset.article === id) node.firstElementChild?.setAttribute('aria-current', 'true'); else node.firstElementChild?.removeAttribute('aria-current');
    }

    // The search: which store, out of how many, and what waits for the visitor.
    progress.hidden = !running; stop.hidden = !running;
    const at = !running ? '' : running.store ? `Magasin ${running.shop} sur ${running.shops}\u00a0: ${names.get(storeId(running.store))?.name ?? running.store.name}` : 'Connexion à l’extension…';
    if (where.textContent !== at) where.textContent = at;
    if (running && track.children.length !== running.shops) track.replaceChildren(...Array.from({ length: running.shops }, () => el('span', {})));
    [...track.children].forEach((part, at) => part.toggleAttribute('data-done', !!running && at < running.shop - 1));
    const missing = running ? [] : stores.filter(store => reasons.has(storeId(store)));
    failed = new Map(missing.map(store => [storeId(store), keep(failed, storeId(store), JSON.stringify([store.name, reasons.get(storeId(store))]), () => {
      const again = el('button', { type: 'button', className: 'secondary', textContent: 'Réessayer', ariaLabel: `Réessayer ${store.name}` });
      again.addEventListener('click', event => { ignoreSecondTap(event); void ask({ stores: [store] }); });
      return el('div', { className: 'card warn' }, el('div', {}, el('strong', { textContent: `${store.name}\u00a0: prix manquants` }), el('p', { className: 'hint', textContent: searchError(reasons.get(storeId(store)) ?? '') })), again);
    })]));
    place(aside, [...failed.values()].map(({ node }) => node));
    aside.hidden = !missing.length;
    const refused = running ? '' : WHY[session.refusal] ?? '';
    const summary = ended?.stopped ? 'Recherche arrêtée. Les prix déjà trouvés sont gardés.' : ended && !missing.length ? 'Recherche terminée.' : '';
    const reused = ended?.reused ? `${some(ended.reused, 'recherche')} reprise${ended.reused > 1 ? 's' : ''} depuis les sites marchands.` : '';
    const done = running ? '' : refused || (session.refused ? 'Votre navigateur n’enregistre rien ici\u00a0: votre liste partira avec cette page.' : '') || [summary, reused].filter(Boolean).join(' ');
    if (said.textContent !== done) said.textContent = done;
    const way = refused ? THERE[session.refusal] : undefined;
    there.hidden = !way; if (way) [there.href, there.textContent] = way;
    notice.hidden = !done; notice.className = way || refused ? 'card warn' : 'hint';

    // One main action: ask for the prices that are missing, otherwise see the answer.
    const priced = all.filter(({ state }) => state === 'priced').length, todo = !stores.length || session.todo() > 0;
    search.hidden = empty || !!running || !todo;
    search.textContent = priced ? 'Mettre à jour les prix' : 'Chercher les prix';
    // Who received a list, without any store here, comes to tick it.
    tick.hidden = empty || !!stores.length || !isShared(sharing); /** @type {HTMLElement} */ (more.firstElementChild).hidden = !tick.hidden;
    search.className = tick.hidden && !(isShared(sharing) && priced) ? 'primary' : 'secondary';
    answer.hidden = empty || !!running || !priced;
    // The prices of a shared list may come from somebody else: they are to be used, not searched again.
    const given = isShared(sharing) && priced > 0;
    answer.className = `${todo && !given ? 'secondary' : 'primary'} list-answer`;
    typing(); tellGone();
    if (!items.some(({ id }) => id === latest)) tuning.hidden = true;
    // The button that was pressed may have gone: the focus goes to where the search is, then to what comes next.
    if (held instanceof HTMLElement && !held.getClientRects().length) (running ? progress : answer.getClientRects().length ? answer : title).focus({ preventScroll: true });
  };

  return {
    element, bar, update,
    title: () => (session.items.length ? 'Ma liste' : 'Où acheter sa liste de courses'),
    open(_, from) {
      // What was said of another list is of no use any more.
      if (from?.startsWith('rejoindre') || from?.startsWith('partage')) say('');
      update();
      // Back from an article: on its line.
      return from?.startsWith('article=') ? [...drawn.keys()].filter(id => from.slice(8) === encodeURIComponent(id)).map(link)[0] : null;
    },
  };
}
