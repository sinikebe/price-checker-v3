// @ts-check
/* « Personnaliser »: a window over the page with everything that can be asked of the products of one article: the words that are
 * searched, those that the products must not have, their order and what they are made of. Each change counts at once: there is nothing to
 * save, and what is still in a field when the window closes is taken too. */
import { el, place } from './dom.js';
import { MAX_WORDS, addWord, itemWord, removeWord, setRules } from './items.js';
import { searchKey } from './price-cache.js';
import { found, write } from './product-list.js';
import { MADES, MADE_NAME, MAX_BANNED, MAX_BANNED_LENGTH, MOSTS, MOST_NAME, SCORES, SORT_NAME, bannedWord, bannedWords, sortLabel } from './rules.js';
import { ignoreSecondTap } from './steps-view.js';
import { banning } from './words-of.js';
import { some } from './words.js';

/** @typedef {import('./items.js').Item} Item */
/** @typedef {import('./rules.js').Rules} Rules */
/** @typedef {import('./rules.js').Sort} Sort */
/** `search` asks the stores for the article: without it, the window only closes. @typedef {{search?: (item: Item) => void}} Options */

/** One window for the page. @type {ReturnType<typeof make> | null} */
let only = null;
/** Opens it for an article. @param {import('./session.js').Session} session @param {string} id @param {Options} [options] */
export function tune(session, id, options) { (only ??= make(session)).open(id, options); }

/** Several words typed at once. @param {string} text */
const split = text => text.split(/[,;\n]+/).map(word => word.trim()).filter(Boolean);

/** @param {readonly string[]} words */
const quoted = words => words.map(word => `«\u00a0${word}\u00a0»`).join(', ');
/** What is said of the words that were not taken. Those that cannot be used are given back to be written again, while there is room for one.
 * @param {string[]} left Those that cannot be used. @param {readonly string[]} over Those that did not fit. @param {string} how @param {number} max
 * @param {string} what @param {number} count How many there are now. */
const refusal = (left, over, how, max, what, count) => ({ left: count < max ? left : [], why: [
  left.length ? `${quoted(left)} ne ${left.length > 1 ? 'peuvent' : 'peut'} pas servir\u00a0: ${how}.` : '',
  over.length ? `${max} ${what} au plus\u00a0: ${quoted(over)} ${over.length > 1 ? 'ne sont pas ajoutés' : 'n’est pas ajouté'}.` : ''].filter(Boolean).join(' ') });

/** @param {import('./session.js').Session} session */
function make(session) {
  let id = '', enriched = '';
  /** @type {Options} */
  let options = {};
  const current = () => session.items.find(item => item.id === id);
  /** @param {Partial<Rules>} more What changes, the rest stays. */
  const rule = more => { const item = current(); if (item) session.change(items => setRules(items, id, { ...item.rules, ...more }, session.facts)); };

  /** @param {string} title @param {...HTMLElement} parts */
  const section = (title, ...parts) => { const head = el('h3', { textContent: title }), node = el('section', {}, head, ...parts); head.id = `tune-${++heads}`; node.setAttribute('aria-labelledby', head.id); return node; };
  let heads = 0;
  /** @param {string} [label] */
  const chips = label => { const node = el('div', { className: 'tune-chips' }); node.setAttribute('role', 'group'); if (label) node.setAttribute('aria-label', label); return node; };
  /** A choice that one tap turns on or off. @param {string} text @param {() => void} press */
  const toggle = (text, press) => {
    const node = el('button', { type: 'button', className: 'chip', textContent: text });
    node.setAttribute('aria-pressed', 'false');
    node.addEventListener('click', press);
    return node;
  };
  /** @param {HTMLElement} node @param {boolean} on */
  const press = (node, on) => node.setAttribute('aria-pressed', String(on));

  /**
   * Words as chips, each with its way out, and a field for more.
   * @param {{id: string, label: string, max: number, length: number, placeholder: string, words: (item: Item) => readonly string[], add: (words: string[]) => {left: string[], why: string},
   *   remove: (word: string) => void}} what `add` takes those it can, and gives back those to write again with the reason why some were not taken.
   */
  const wordField = what => {
    const list = chips(what.label), input = el('input', { id: what.id, type: 'text', maxLength: what.length, autocomplete: 'off', enterKeyHint: 'done', placeholder: what.placeholder });
    const ok = el('button', { type: 'submit', className: 'secondary', textContent: 'Ajouter' }), said = el('p', { className: 'hint', id: `${what.id}-said` });
    const form = el('form', { className: 'field' }, el('div', {}, input, ok));
    input.setAttribute('aria-label', what.label); input.setAttribute('aria-describedby', said.id); said.setAttribute('role', 'status');
    /** @type {Map<string, HTMLElement>} */
    let shown = new Map();
    /** Takes what is in the field. @returns {boolean} Whether nothing was refused. */
    const take = () => {
      const words = split(input.value);
      if (!words.length) { write(said, ''); input.removeAttribute('aria-invalid'); return true; }
      const { left, why } = what.add(words);
      write(said, why); input.value = left.join(', ');
      if (left.length) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
      return !why;
    };
    /** Once the window is drawn again: with as many words as it takes, the field is not there. @param {boolean} [removed] A finger that removes a
     * word does not ask for the keyboard. */
    const refocus = removed => queueMicrotask(() => {
      const last = /** @type {HTMLElement | null} */ (list.lastElementChild), typing = !form.hidden && !(removed && !matchMedia('(pointer: fine)').matches);
      (typing ? input : last ?? title).focus({ preventScroll: true });
    });
    form.addEventListener('submit', event => { event.preventDefault(); take(); refocus(); });
    input.addEventListener('input', () => draw());
    return {
      element: el('div', { className: 'tune-words' }, list, form, said), input, said, take,
      clear() { input.value = ''; input.removeAttribute('aria-invalid'); write(said, ''); },
      /** @param {Item} item */
      show(item) {
        const words = what.words(item);
        shown = new Map(words.map(word => {
          const known = shown.get(word);
          if (known) return [word, known];
          const node = el('button', { type: 'button', className: 'chip tune-word' }, word, el('span', { textContent: '×', ariaHidden: 'true' }));
          node.setAttribute('aria-label', `Retirer «\u00a0${word}\u00a0»`);
          node.addEventListener('click', () => { what.remove(word); write(said, ''); refocus(true); });
          return [word, node];
        }));
        place(list, [...shown.values()]);
        list.hidden = !words.length; form.hidden = words.length >= what.max;
      },
    };
  };

  const searched = wordField({ id: 'tune-words', label: 'Mots cherchés', max: MAX_WORDS, length: 100, placeholder: 'Par exemple\u00a0: œuf', words: item => item.words,
    add(words) {
      const left = words.filter(word => !itemWord(word)), fine = words.filter(word => itemWord(word)), before = current()?.words.length ?? 0;
      const list = session.change(items => fine.reduce((all, word) => addWord(all, id, word), items)), now = list.find(other => other.id === id);
      if (!now) return { left, why: '' };
      const searched = new Set([now.name, ...now.words].map(searchKey)), over = fine.filter(word => !searched.has(searchKey(word)));
      if (left.length || over.length) return refusal(left, over, 'écrivez un mot de 2 à 100 caractères', MAX_WORDS, 'autres mots', now.words.length);
      return { left, why: now.words.length === before ? 'Déjà cherché pour cet article.' : '' };
    },
    remove: word => { session.change(items => removeWord(items, id, word)); } });
  const named = el('input', { type: 'checkbox' }), nameSaid = el('span', {}), nameLine = el('label', { className: 'tune-name' }, named, nameSaid);
  named.addEventListener('change', () => rule({ unnamed: named.checked ? undefined : true }));
  const nameHint = el('p', { className: 'hint', id: 'tune-name-hint' });
  named.setAttribute('aria-describedby', nameHint.id);

  const banned = wordField({ id: 'tune-banned', label: 'Ne pas montrer', max: MAX_BANNED, length: MAX_BANNED_LENGTH * 3, placeholder: 'Par exemple\u00a0: caille', words: item => item.rules?.banned ?? [],
    add(words) {
      const before = current()?.rules?.banned ?? [], left = words.filter(word => !bannedWord(word)), after = bannedWords([...before, ...words]), bans = banning(after);
      if (after.length > before.length) rule({ banned: after });
      return refusal(left, words.filter(word => !left.includes(word) && !bans?.(word)), `écrivez un mot, ${MAX_BANNED_LENGTH} caractères au plus`, MAX_BANNED, 'mots', after.length);
    },
    remove: word => rule({ banned: (current()?.rules?.banned ?? []).filter(other => other !== word) }) });

  const sorts = chips('Trier par'), sortHint = el('p', { className: 'hint' });
  /** @type {Map<Sort, HTMLElement>} */
  const sortChips = new Map();
  /** @param {Sort} by */
  const sortChip = by => {
    const known = sortChips.get(by);
    if (known) return known;
    const node = toggle('', () => { const sort = current()?.rules?.sort ?? []; rule({ sort: sort.includes(by) ? sort.filter(other => other !== by) : [...sort, by] }); });
    sortChips.set(by, node);
    return node;
  };

  const made = MADES.map(one => /** @type {const} */ ([one, toggle(MADE_NAME[one], () => { const now = current()?.rules?.made ?? []; rule({ made: now.includes(one) ? now.filter(other => other !== one) : [...now, one] }); })]));
  const scores = SCORES.map(score => /** @type {const} */ ([score, toggle(score === 'a' ? 'A' : `${score.toUpperCase()} ou mieux`, () => rule({ score: current()?.rules?.score === score ? undefined : score }))]));
  const mosts = MOSTS.map(key => /** @type {const} */ ([key, el('input', { id: `tune-${key}`, type: 'text', inputMode: 'decimal', autocomplete: 'off', enterKeyHint: 'done', maxLength: 6 })]));
  const mostSaid = el('p', { className: 'hint' }), mostForm = el('form', { className: 'tune-most' }, ...mosts.map(([key, input]) => el('div', { className: 'field' }, el('label', { htmlFor: input.id, textContent: MOST_NAME[key] }), input)),
    // Enter in a field without any button sends nothing.
    el('button', { type: 'submit', className: 'unseen', tabIndex: -1, textContent: 'OK' }));
  mostSaid.setAttribute('role', 'status');
  /** Takes the limits as they are typed. @returns {boolean} Whether all of them can be read. */
  const takeMost = () => {
    /** @type {Record<string, number>} */
    const most = {};
    let fine = true;
    for (const [key, input] of mosts) {
      const raw = input.value.replace(/\s*g?\s*$/i, '').trim().replace(',', '.'), grams = /^\d+(?:\.\d+)?$/.test(raw) ? Math.round(Number(raw) * 100) / 100 : NaN;
      const good = !raw || grams <= 100;
      if (good) input.removeAttribute('aria-invalid'); else input.setAttribute('aria-invalid', 'true');
      fine &&= good;
      if (raw && good) most[key] = grams;
    }
    write(mostSaid, fine ? '' : 'Écrivez un nombre de 0 à 100, par exemple 5 ou 1,5.');
    if (fine && JSON.stringify(most) !== JSON.stringify(current()?.rules?.most ?? {})) rule({ most });
    return fine;
  };
  for (const [, input] of mosts) input.addEventListener('change', takeMost);
  mostForm.addEventListener('submit', event => { event.preventDefault(); takeMost(); });
  const scoreGroup = chips('Nutri-Score'), madeGroup = chips('Composition');
  madeGroup.append(...made.map(([, node]) => node)); scoreGroup.append(...scores.map(([, node]) => node));

  const title = el('h2', { id: 'tune-title', tabIndex: -1 }), shut = el('button', { type: 'button', className: 'tune-shut', textContent: '×', ariaLabel: 'Fermer' });
  const count = el('p', { className: 'hint' }), clear = el('button', { type: 'button', className: 'plain', textContent: 'Tout effacer' }), done = el('button', { type: 'button', className: 'primary' });
  count.setAttribute('role', 'status');
  const dialog = el('dialog', { className: 'tune' }, el('div', { className: 'tune-head' }, title, shut),
    el('div', { className: 'tune-body' },
      section('Mots cherchés', searched.element, nameLine, nameHint),
      section('Ne pas montrer', banned.element),
      section('Trier par', sorts, sortHint),
      section('Composition', madeGroup, el('h4', { textContent: 'Nutri-Score' }), scoreGroup, el('h4', { textContent: 'Au plus, en grammes pour 100 g ou 100 ml' }), mostForm, mostSaid,
        el('p', { className: 'hint', textContent: 'D’après Open Food Facts, ou le nom du produit. Un produit dont la composition n’est pas connue passe après les autres, et n’est jamais proposé.' }))),
    el('div', { className: 'tune-foot' }, count, el('div', {}, clear, done)));
  dialog.setAttribute('aria-labelledby', title.id);
  document.body.append(dialog);

  /** Takes what was typed and not added yet. @returns {boolean} Whether nothing was refused. */
  const takeAll = () => [searched.take(), banned.take(), takeMost()].every(Boolean);
  /** Whether the stores have something to be asked for this article, with what is typed. @param {Item} item */
  const asks = item => !!options.search && session.stores.length > 0 && !session.running && (session.todo([item]) > 0 || split(searched.input.value).some(word => !!itemWord(word)));
  const close = () => { if (dialog.open) dialog.close(); };
  shut.addEventListener('click', event => { ignoreSecondTap(event); close(); });
  done.addEventListener('click', event => {
    const before = current(), search = !!before && asks(before);
    if (!takeAll()) { [searched.said, banned.said, mostSaid].find(said => said.textContent)?.scrollIntoView({ block: 'center' }); return; }
    ignoreSecondTap(event); close();
    const item = current();
    if (search && item) options.search?.(item);
  });
  clear.addEventListener('click', () => { searched.clear(); banned.clear(); for (const [, input] of mosts) { input.value = ''; input.removeAttribute('aria-invalid'); } write(mostSaid, ''); session.change(items => setRules(items, id, {})); title.focus({ preventScroll: true }); });
  // On the page behind: as anywhere, it closes. What is typed counts, whichever way the window goes.
  // Not at the end of a selection that began in a field.
  let outside = false;
  dialog.addEventListener('pointerdown', event => { outside = event.target === dialog; });
  dialog.addEventListener('click', event => { if (event.target === dialog && outside) close(); });
  dialog.addEventListener('close', () => { if (current()) takeAll(); });

  const draw = () => {
    const item = current();
    // Somebody who shares the list took it out.
    if (!item) { close(); return; }
    const { rules = {}, name } = item, { shown, unit, units, keys, unknown } = found(session, item), sort = rules.sort ?? [];
    const seen = JSON.stringify(shown.map(({ store, result }) => [store.key, result.observedAt, result.items.length]));
    if (seen !== enriched) { enriched = seen; session.enrich(shown); }
    write(title, `Personnaliser «\u00a0${name}\u00a0»`);
    searched.show(item); banned.show(item);
    named.checked = !rules.unnamed;
    write(nameSaid, `Chercher aussi le nom «\u00a0${name}\u00a0»`);
    write(nameHint, rules.unnamed && !item.words.length ? 'Ajoutez un mot à chercher à sa place\u00a0: d’ici là, le nom est cherché.' : '');
    // A unit for each that the prices have: one tap chooses it. Before any price, nobody knows which.
    const per = /** @type {Sort[]} */ (units.length ? units.map(one => `unit:${one}`) : ['unit']), all = [...per, .../** @type {Sort[]} */ (['price', 'score', 'sugar'])];
    place(sorts, [...all, ...sort.filter(by => !all.includes(by))].map(by => {
      const node = sortChip(by), at = sort.indexOf(by);
      write(node, `${at < 0 ? '' : `${at + 1}. `}${SORT_NAME[by]}`); press(node, at >= 0);
      return node;
    }));
    write(sortHint, sort.length ? `${sortLabel(sort).replace(/^./, first => first.toUpperCase())}. ${sort.length > 1 ? 'Le suivant départage les égalités.' : 'Touchez-en un autre pour départager les égalités.'}` : `Touchez-les dans l’ordre voulu. Sans choix\u00a0: ${unit ? SORT_NAME[`unit:${unit}`].toLowerCase() : 'prix au kilo, au litre ou à la pièce'}.`);
    for (const [one, node] of made) press(node, !!rules.made?.includes(one));
    for (const [score, node] of scores) press(node, rules.score === score);
    for (const [key, input] of mosts) if (document.activeElement !== input && !input.hasAttribute('aria-invalid')) input.value = rules.most?.[key]?.toLocaleString('fr-FR') ?? '';
    const kept = keys.main.length + keys.more.length, out = keys.out.length;
    write(count, !shown.length ? 'Compte dès la prochaine recherche de prix.'
      : [`${some(kept, 'produit')}`, out ? `${out} écarté${out > 1 ? 's' : ''}` : '', unknown ? `${unknown} de composition inconnue` : ''].filter(Boolean).join(' · '));
    clear.hidden = !item.rules;
    write(done, asks(item) ? 'Chercher les prix' : 'Terminé');
  };
  session.on(() => { if (dialog.open) draw(); });

  return {
    /** @param {string} which @param {Options} [how] */
    open(which, how = {}) {
      id = which; options = how; enriched = '';
      searched.clear(); banned.clear(); write(mostSaid, '');
      for (const [, input] of mosts) input.removeAttribute('aria-invalid');
      if (!current()) return;
      draw(); dialog.showModal();
      /** @type {HTMLElement} */ (dialog.querySelector('.tune-body')).scrollTop = 0;
      // With a keyboard at hand, ready to type; on a phone, its keyboard would cover the window.
      (matchMedia('(pointer: fine)').matches ? banned.input : title).focus({ preventScroll: true });
    },
  };
}
