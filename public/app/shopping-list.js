// @ts-check
/* The page of the shopping list. It has two faces: the items as the visitor writes them, and what was read for each of them,
 * with the search of the whole list in the chosen stores under both. Nothing is asked of a shop before the visitor presses the button. */
import { el, place } from './dom.js';
import './header.js';
import { undoLine } from './basket-article.js';
import { BASKET_KEY, MAX_NAME, observeBasket } from './basket.js';
import { changeBasket, savedBasket } from './basket-store.js';
import { probe } from './extension-probe.js';
import { forgetSearches, keepResults, keptSearches } from './kept-results.js';
import { LIST_KEY, MAX_ITEMS, MAX_WORDS, addItem, addWord, itemName, itemWord, listSearches, pastedLines, putBackItem, removeItem, removeWord, renameItem } from './list.js';
import { FROM_KEY, articleOf } from './list-case.js';
import { listCases } from './list-cases.js';
import { searchCount, toSearch } from './list-results.js';
import { endNote, failures, listEnd, readLabel, searchList, stepText, leftToRead } from './list-search.js';
import { changeList, savedList } from './list-store.js';
import { searchKey, shopKey } from './price-cache.js';
import { searchError, shopsLabel } from './product-search.js';
import { modeName } from './reference-item.js';
import { stopLabel } from './steps.js';
import { guidanceMode, ignoreSecondTap, stepsView } from './steps-view.js';
import { STORAGE_KEY, parseSelection, storeId } from './stores.js';

/** @typedef {import('./stores.js').Store} Store */
/** @typedef {import('./list.js').Item} Item */
/** What is on screen for a store, until what it says changes.
 * @typedef {{said: string, node: HTMLElement}} Drawn */

/** As many stores as one press on the search of the products page takes. */
const MAX_STORES = 20;
const REFUSED = 'Enregistrement refusé par le navigateur. La liste n’a pas changé.';
const TOO_SHORT = 'Écrivez au moins deux caractères.';

/** @returns {Store[]} */
function saved() { try { return parseSelection(localStorage.getItem(STORAGE_KEY)); } catch { return []; } }
/** @param {number} count @param {string} one @param {string} [many] */
const some = (count, one, many = one + 's') => `${count} ${count > 1 ? many : one}`;
let ids = 0;

class ShoppingList extends HTMLElement {
  #list = savedList();
  #stores = saved();
  /** What is kept of the searches of the list. It is only a copy of what the device keeps, and all there is when the browser
   * keeps nothing. @type {Map<string, import('./selection.js').Shown[]>} */
  #kept = new Map();
  /** Which reading of what is kept is the last one asked. */
  #asked = 0;
  /** @type {AbortController | null} */
  #running = null;
  #lifecycle = new AbortController();
  /** Why the last search of a store did not read everything. @type {Map<string, string>} */
  #reasons = new Map();
  /** The store being searched, and the search being read there as a cache names it. */
  #at = '';
  #now = '';
  /** Which face is shown: the list being written, or its results. Not known before what is kept was read once. @type {'writing' | 'results' | ''} */
  #face = '';
  /** What the message above the list asks the visitor for, so that it goes away once it is done. @type {'' | 'item' | 'store'} */
  #needs = '';
  /** What the last search ended on, in a few words for the bar: the top of the page may be far. */
  #ended = '';
  /** The last item taken out, and its place, until something else changes. @type {{item: Item, at: number} | null} */
  #gone = null;
  /** The items that the last paste added, until something else changes: they go away together. @type {Item[] | null} */
  #pasted = null;
  /** The items whose words are unfolded. @type {Set<string>} */
  #open = new Set();
  /** @type {Map<string, {node: HTMLElement, name: HTMLInputElement, word: HTMLInputElement, update: (item: Item) => void}>} */
  #entries = new Map();
  /** @type {Map<string, Drawn>} */
  #shops = new Map();

  #input = el('input', { type: 'text', id: 'list-new', maxLength: MAX_NAME, autocomplete: 'off', enterKeyHint: 'done', placeholder: 'Mayonnaise…' });
  #undo = undoLine('list-said', () => this.#putBack());
  #items = el('ul', { className: 'entries' });
  /** Everything that changes the list: out of reach while it is searched, so that what is searched is what is on screen. */
  #fields = el('fieldset', { className: 'list-fields' });
  #status = el('p', { className: 'shelves-status' });
  #steps = stepsView(() => this.#bar.focus({ preventScroll: true }));
  #title = el('h1', { tabIndex: -1, textContent: 'Liste de courses' });
  #turn = el('button', { type: 'button', className: 'plain' });
  #writing = el('div', {}, el('p', { className: 'shelves-note', textContent: 'Ajoutez vos articles un par un, ou collez votre liste. Rien n’est recherché avant que vous le demandiez.' }), this.#fields);
  /** The stores, one line each, folded; those whose search failed stay out of it. */
  #shopCount = el('summary', {});
  #folded = el('ul', { className: 'shops' });
  #aside = el('ul', { className: 'shops' });
  #empty = el('div', { hidden: true }, el('p', { textContent: 'Aucun magasin sélectionné.' }));
  #cases = listCases(id => this.#edit(id));
  #fold = el('details', { className: 'shops-fold' }, this.#shopCount, this.#folded);
  #results = el('div', { hidden: true }, this.#fold, this.#aside,
    el('p', { className: 'shelves-status', textContent: 'Touchez un article pour voir et cocher ses produits. Son prix est celui du moins cher\u00a0: il ouvre sa fiche sur le site du magasin.' }), this.#cases.element);
  #basket = el('a', { className: 'secondary', href: '/#panier', textContent: 'Voir le panier', hidden: true });
  #count = el('strong', {});
  #todo = el('small', {});
  /** How the last search ended, and the way to the stores where something failed. */
  #outcome = el('span', {});
  #why = el('button', { type: 'button', className: 'plain', textContent: 'Voir pourquoi', hidden: true });
  /** Where a running search is. It stays in the page while empty, so that its first words are read out too. */
  #where = el('p', {});
  #which = el('p', {});
  #progress = el('div', { className: 'progress' }, this.#where, this.#which, this.#steps.doing);
  #submit = el('button', { type: 'button', className: 'primary', textContent: 'Rechercher la liste dans mes magasins' });
  #cancel = el('button', { type: 'button', className: 'secondary', textContent: 'Arrêter la recherche', hidden: true });
  #bar = el('section', { className: 'list-go', tabIndex: -1, ariaLabel: 'Recherche de la liste' });

  connectedCallback() {
    if (this.firstChild) return;
    for (const status of [this.#status, this.#where]) status.setAttribute('role', 'status');
    for (const list of [this.#items, this.#folded, this.#aside]) list.setAttribute('role', 'list');
    const add = el('form', { className: 'list-add' }, el('label', { htmlFor: this.#input.id, textContent: 'Ajouter un article' }), this.#input,
      el('button', { type: 'submit', className: 'secondary', textContent: 'Ajouter' }));
    add.addEventListener('submit', event => { event.preventDefault(); this.#add(); });
    // Several lines pasted at once are as many items.
    this.#input.addEventListener('paste', event => {
      const pasted = event.clipboardData?.getData('text') ?? '';
      if (!/[\r\n]/.test(pasted.trim())) return;
      event.preventDefault(); this.#add(pasted);
    });
    // The field stays under the header while the list grows under it, with what was just done.
    const top = el('div', { className: 'list-top' }, add, this.#undo.element);
    this.#fields.append(top, this.#items);
    const choose = el('button', { type: 'button', className: 'primary', textContent: 'Choisir mes magasins' });
    choose.dataset.openSettings = '';
    this.#empty.append(choose);
    this.#why.addEventListener('click', () => {
      this.#face = 'results'; this.#render();
      const failed = /** @type {HTMLElement | null} */ (this.#aside.querySelector('button') ?? this.#aside.firstElementChild);
      failed?.scrollIntoView({ block: 'center' }); failed?.focus({ preventScroll: true });
    });
    this.#bar.append(el('p', {}, this.#count, this.#todo), el('p', { className: 'list-end' }, this.#outcome, this.#why), this.#progress, el('div', { className: 'actions' }, this.#submit, this.#cancel, this.#basket));
    this.#turn.addEventListener('click', () => {
      this.#face = this.#face === 'writing' ? 'results' : 'writing';
      this.#render();
      // The button stays where it is, with its other name.
      scrollTo({ top: 0, behavior: 'instant' });
    });
    this.#submit.addEventListener('click', event => { ignoreSecondTap(event); void this.#search(this.#stores, true); });
    this.#cancel.addEventListener('click', event => { ignoreSecondTap(event); this.#running?.abort(); });
    // What takes the focus is brought clear of what stays at the top and at the bottom of the window.
    new ResizeObserver(() => this.style.setProperty('--bar-h', `${this.#bar.offsetHeight}px`)).observe(this.#bar);
    new ResizeObserver(() => this.style.setProperty('--top-h', `${top.offsetHeight}px`)).observe(top);
    // Left for an item: its case comes back into view on the way back, and only then.
    this.#cases.element.addEventListener('click', event => {
      const node = event.target instanceof Element ? event.target.closest('.cart-item') : null, id = node?.closest('li')?.dataset.item;
      if (id !== undefined) try { history.replaceState({ ...history.state, from: id }, ''); } catch { /* It opens at its top. */ }
    });
    this.append(el('div', { className: 'list-head' }, this.#title, this.#turn), this.#status, this.#steps.step, this.#steps.log, this.#writing, this.#empty, this.#results, this.#bar);
    // Sent from the screen of an item to change its words.
    const address = new URL(location.href), wanted = address.searchParams.get('modifier');
    if (wanted !== null) {
      queueMicrotask(() => this.#edit(wanted));
      // Used once: the address says where the list is, not what was asked of it.
      address.searchParams.delete('modifier');
      try { history.replaceState(history.state, '', address); } catch { /* It only stays in the address. */ }
    }

    const { signal } = this.#lifecycle;
    /** @param {Store[]} stores */
    const chosen = stores => {
      if (JSON.stringify(stores) === JSON.stringify(this.#stores)) return;
      this.#running?.abort(); this.#stores = stores; this.#reasons.clear(); this.#status.textContent = this.#ended = this.#needs = '';
      this.#render(); void this.#recall();
    };
    window.addEventListener('stores-changed', event => { if (event instanceof CustomEvent) chosen(parseSelection(JSON.stringify(event.detail))); }, { signal });
    window.addEventListener('storage', event => {
      if (event.key === STORAGE_KEY || event.key === null) chosen(saved());
      if (event.key === LIST_KEY || event.key === null) this.#show(savedList());
      if (event.key === BASKET_KEY || event.key === null) this.#render();
    }, { signal });
    window.addEventListener('pagehide', () => this.#running?.abort(), { signal });
    // Back to a page the browser kept as it was: another page of this tab may have changed what is saved since.
    window.addEventListener('pageshow', event => { if (event.persisted) { chosen(saved()); this.#show(savedList()); this.#render(); this.#back(); } }, { signal });
    // The page may have stayed open until the next day, and another one may have searched in the meantime.
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { this.#render(); void this.#recall(); } }, { signal });
    this.#render(); void this.#recall(); void forgetSearches(savedBasket());
  }
  disconnectedCallback() { this.#running?.abort(); this.#lifecycle.abort(); }

  /** What was just done to the list. @param {string} message @param {boolean} [undoable] */
  #say(message, undoable = false) {
    if (!undoable) this.#gone = this.#pasted = null;
    this.#undo.button.textContent = this.#pasted ? 'Annuler l’ajout' : 'Rétablir';
    this.#undo.say(message, undoable);
  }
  /** The list as it is saved now. */
  #show(/** @type {import('./list.js').List} */ list) {
    if (JSON.stringify(list) === JSON.stringify(this.#list)) return;
    if (this.#needs === 'item' && list.length) this.#status.textContent = this.#needs = '';
    this.#list = list; this.#ended = ''; this.#render(); void this.#recall();
  }
  /** Changes the saved list. @param {(list: import('./list.js').List) => import('./list.js').List} change @returns {import('./list.js').List | null}
   * The list, or null when the browser refused to save it. */
  #change(change) {
    const { list, saved } = changeList(change);
    if (!saved) this.#say(REFUSED);
    this.#show(list);
    return saved ? list : null;
  }

  /** The list being written, on the words of one item. @param {string} id */
  #edit(id) {
    const entry = this.#entries.get(id);
    this.#face = 'writing';
    if (entry) this.#open.add(id);
    this.#render();
    (entry && !this.#running ? entry.word : this.#title).focus();
  }

  /** Back from the screen of an item: its case comes into view, with the focus. */
  #back() {
    // By the browser's Back, this page remembers which case it was left by; by a link of the item, the item said so.
    let from = history.state?.from ?? null;
    try {
      if (from !== null) history.replaceState({ ...history.state, from: undefined }, '');
      from ??= sessionStorage.getItem(FROM_KEY); sessionStorage.removeItem(FROM_KEY);
    } catch { /* It opens at its top. */ }
    if (typeof from === 'string' && this.#face === 'results') this.#cases.focus(from);
  }

  /** @param {string} [raw] What was pasted, when it is several lines. */
  #add(raw = this.#input.value) {
    const lines = /[\r\n]/.test(raw.trim()) ? pastedLines(raw) : [];
    if (lines.length > 1) {
      const known = new Set(this.#list.map(item => item.id)), list = this.#change(all => lines.reduce((next, line) => addItem(next, crypto.randomUUID(), line), all));
      this.#input.focus();
      if (!list) return;
      const added = list.filter(item => !known.has(item.id)), left = lines.length - added.length;
      this.#gone = null; this.#pasted = added.length ? added : null;
      this.#say([added.length ? `${some(added.length, 'article ajouté', 'articles ajoutés')} à la liste.` : 'Aucun article ajouté.',
        left ? `${left === 1 ? 'Une ligne laissée' : `${left} lignes laissées`} de côté\u00a0: déjà dans la liste, trop courte, ou liste pleine.` : ''].filter(Boolean).join(' '), !!added.length);
      return;
    }
    const name = itemName(raw), id = crypto.randomUUID(), list = this.#change(all => addItem(all, id, raw));
    this.#input.focus();
    if (!list) return;
    if (!list.some(item => item.id === id)) {
      this.#say(!name ? TOO_SHORT : list.length >= MAX_ITEMS ? `La liste est limitée à ${MAX_ITEMS} articles.` : `«\u00a0${name}\u00a0» est déjà dans la liste.`);
      return;
    }
    this.#input.value = '';
    // The page stays where it is: the field is in view, and says what was added.
    this.#say(`«\u00a0${name}\u00a0» ajouté à la liste.`);
  }
  /** @param {string} id */
  #remove(id) {
    const at = this.#list.findIndex(item => item.id === id), item = this.#list[at];
    if (!item || !this.#change(all => removeItem(all, id))) return;
    this.#gone = { item, at }; this.#pasted = null;
    this.#say(`«\u00a0${item.name}\u00a0» retiré de la liste.`, true);
    // The button that was used went away with its line.
    this.#undo.button.focus();
  }
  #putBack() {
    const gone = this.#gone, pasted = this.#pasted;
    if (pasted) {
      // The whole paste goes away at once, but not what was changed since, here or in another tab.
      const same = (/** @type {Item} */ item) => pasted.some(({ id, name }) => id === item.id && name === item.name) && !item.words.length;
      const list = this.#change(all => all.filter(item => !same(item)));
      if (list) this.#say(list.some(item => pasted.some(({ id }) => id === item.id)) ? 'Ajout annulé, sauf ce qui a été modifié depuis.' : 'Ajout annulé.');
      this.#input.focus();
      return;
    }
    if (!gone) return;
    const list = this.#change(all => putBackItem(all, gone.item, gone.at));
    if (!list) return;
    const back = list.some(item => item.id === gone.item.id);
    this.#say(back ? `«\u00a0${gone.item.name}\u00a0» rétabli.` : `«\u00a0${gone.item.name}\u00a0» n’a pas pu être rétabli\u00a0: la liste est pleine, ou un article porte ce nom.`);
    (this.#entries.get(gone.item.id)?.name ?? this.#input).focus();
  }

  /** One line of the list. It stays in the page while its item changes: a press that began on it is not lost.
   * @param {Item} first */
  #entry(first) {
    const { id } = first, words = `list-words-${++ids}`;
    let item = first;
    const name = el('input', { type: 'text', className: 'entry-name', maxLength: MAX_NAME, autocomplete: 'off', enterKeyHint: 'done', ariaLabel: 'Nom de l’article' });
    const toggle = el('button', { type: 'button', className: 'plain' });
    toggle.setAttribute('aria-controls', words);
    const gone = el('button', { type: 'button', className: 'plain gone', textContent: '×' });
    const chips = el('ul', { className: 'chips' });
    chips.setAttribute('role', 'list');
    const word = el('input', { type: 'text', maxLength: 100, autocomplete: 'off', enterKeyHint: 'done', placeholder: 'Autre mot à essayer…' });
    const said = el('p', { className: 'hint' });
    said.setAttribute('role', 'status');
    const form = el('form', { className: 'kw-add' }, word, el('button', { type: 'submit', className: 'secondary', textContent: 'Ajouter' }));
    const fold = el('div', { className: 'kw', id: words, hidden: true }, el('p', { textContent: 'Aussi essayés pendant la recherche de cet article\u00a0:' }), chips, form, said);
    const node = el('li', {}, el('div', { className: 'entry-row' }, name, toggle, gone), fold);

    /** @param {boolean} leaving Whether the field is left: what was refused does not stay in it. */
    const rename = leaving => {
      const wanted = itemName(name.value);
      if (wanted !== item.name) {
        const list = this.#change(all => renameItem(all, id, name.value)), now = list?.find(other => other.id === id);
        if (now?.name === wanted) this.#say('Nom enregistré.');
        else if (list) this.#say(!wanted ? TOO_SHORT : now ? `«\u00a0${wanted}\u00a0» est déjà dans la liste.` : 'Cet article n’est plus dans la liste.');
      }
      if (leaving || wanted === item.name) name.value = item.name;
    };
    name.addEventListener('change', () => rename(true));
    name.addEventListener('keydown', event => {
      if (event.key === 'Enter') rename(false);
      // The name as it was.
      else if (event.key === 'Escape') name.value = item.name;
    });
    toggle.addEventListener('click', () => {
      if (this.#open.has(id)) this.#open.delete(id); else this.#open.add(id);
      draw();
      if (!fold.hidden) word.focus();
    });
    gone.addEventListener('click', event => { ignoreSecondTap(event); this.#remove(id); });
    form.addEventListener('submit', event => {
      event.preventDefault();
      const wanted = itemWord(word.value), before = item.words.length, list = this.#change(all => addWord(all, id, word.value));
      word.focus();
      if (!list) { said.textContent = REFUSED; return; }
      // The chip may have pushed the field under the bar of the search.
      if (item.words.length > before) { word.value = ''; said.textContent = `«\u00a0${wanted}\u00a0» sera aussi essayé.`; form.scrollIntoView({ block: 'nearest' }); return; }
      said.textContent = !wanted ? TOO_SHORT : before >= MAX_WORDS ? `Un article a ${MAX_WORDS} mots-clés au plus.` : `«\u00a0${wanted}\u00a0» est déjà recherché pour cet article.`;
    });
    const draw = () => {
      const count = item.words.length, open = this.#open.has(id);
      if (document.activeElement !== name) name.value = item.name;
      toggle.textContent = count ? some(count, 'mot-clé', 'mots-clés') : '+ mots-clés';
      toggle.setAttribute('aria-expanded', String(open));
      toggle.ariaLabel = `${count ? some(count, 'mot-clé', 'mots-clés') : 'Ajouter des mots-clés'} pour ${item.name}`;
      gone.ariaLabel = `Retirer ${item.name}`;
      word.ariaLabel = `Mot-clé à ajouter pour ${item.name}`;
      fold.hidden = !open;
      if (chips.dataset.words === JSON.stringify(item.words)) return;
      chips.dataset.words = JSON.stringify(item.words);
      chips.replaceChildren(...item.words.map(text => {
        const out = el('button', { type: 'button', textContent: '×', ariaLabel: `Retirer le mot-clé ${text}` });
        out.addEventListener('click', event => {
          ignoreSecondTap(event);
          if (!this.#change(all => removeWord(all, id, text))) return;
          said.textContent = `«\u00a0${text}\u00a0» ne sera plus essayé.`;
          // The chip went away with its button.
          word.focus();
        });
        return el('li', {}, text, out);
      }));
    };
    draw();
    return { node, name, word, update: (/** @type {Item} */ next) => { item = next; draw(); } };
  }

  /** Reads again what the device keeps of the searches of the list, without asking a store for anything. */
  async #recall() {
    const asked = ++this.#asked, first = !this.#face;
    await this.#reread(this.#list, this.#stores);
    // The visitor may have gone on in the meantime.
    if (asked !== this.#asked || this.#running || this.#lifecycle.signal.aborted) return;
    // When the page opens: the results if something was read for the list, otherwise the list to write.
    this.#face ||= [...this.#kept.values()].some(shown => shown.length) ? 'results' : 'writing';
    this.#render();
    if (first) this.#back();
  }

  /** @param {readonly Store[]} stores @param {boolean} all Whether it is the search of every store. */
  async #search(stores, all) {
    if (this.#running) return;
    const list = this.#list = savedList();
    /** @param {string} text @param {boolean} [extension] Whether the way to the extension goes with it. */
    const say = (text, extension = false) => {
      this.#needs = '';
      this.#status.replaceChildren(text, ...(extension ? [' ', el('a', { href: '/tester-extension', textContent: 'Installer ou vérifier l’extension' })] : []));
    };
    if (!list.length) { say('Ajoutez d’abord un article à la liste.'); this.#needs = 'item'; this.#input.focus(); return; }
    if (!stores.length) { say('Choisissez un magasin dans les réglages.'); this.#needs = 'store'; return; }
    if (all && stores.length > MAX_STORES) {
      // The buttons it speaks of come into view.
      this.#face = 'results'; this.#fold.open = true; this.#render();
      say(`Une recherche de toute la liste prend ${MAX_STORES} magasins au plus. Gardez-en moins, ou recherchez magasin par magasin avec les boutons «\u00a0Rechercher ici\u00a0» de la liste des magasins, dépliée ci-dessous.`);
      return;
    }
    if (!navigator.onLine) { say('Une connexion Internet est nécessaire pour consulter les magasins.'); return; }
    const controller = new AbortController(), { signal } = controller, pressed = document.activeElement;
    // « Relancer » gets the focus back at the end, if it is still there.
    const inside = pressed instanceof HTMLElement && this.contains(pressed), retried = !all && inside ? storeId(stores[0]) : '';
    this.#running = controller; this.#at = this.#now = this.#ended = ''; this.#face = 'results';
    /** @type {ReturnType<typeof probe>} */
    const stopped = new Promise(resolve => signal.addEventListener('abort', () => resolve({ replies: [], invalid: false }), { once: true }));
    say(''); this.#where.textContent = 'Connexion à l’extension…'; this.#steps.log.hidden = true; this.#render();
    // The button that was pressed is out of reach until the end.
    if (inside) this.#bar.focus({ preventScroll: true });
    let refused = false;
    try {
      // Another page may have read some of it since this one last looked.
      const [{ replies, invalid }] = await Promise.all([Promise.race([probe(window), stopped]), this.#reread(list, stores)]);
      if (signal.aborted) { say('Recherche arrêtée avant de commencer.'); return; }
      if (invalid || replies.length !== 1) {
        say(replies.length > 1 ? 'Plusieurs extensions répondent. Gardez une seule installation active.' : 'Extension absente ou incompatible. Vérifiez son installation et, sur une prévisualisation, l’autorisation de cette adresse.', true);
        return;
      }
      const [extension] = replies, plan = toSearch(list, stores, this.#kept, extension.batch ?? 1);
      if (!plan.length) { say('Tout a déjà été lu aujourd’hui dans ces magasins\u00a0: rien n’est recherché deux fois.'); return; }
      this.#steps.start(extension);
      for (const { store } of plan) this.#reasons.delete(storeId(store));
      const outcomes = await searchList(window, extension, plan, signal, {
        progress: ({ shop, shops, store, search, searches, query }) => {
          this.#at = storeId(store); this.#now = searchKey(query);
          const where = `Magasin ${shop} sur ${shops} · ${store.name}`;
          if (this.#where.textContent !== where) this.#where.textContent = where;
          this.#which.textContent = `«\u00a0${query}\u00a0» · recherche ${search} sur ${searches} dans ce magasin`;
          this.#render();
        },
        result: (store, query, result) => {
          const key = searchKey(query), shown = { store, result };
          this.#kept.set(key, [...(this.#kept.get(key) ?? []).filter(other => shopKey(other.store) !== shopKey(store)), shown]);
          // The basket gets its new prices as it does from a search of the products page.
          const { basket, saved } = changeBasket(basket => observeBasket(basket, store, result));
          if (!saved) refused = true;
          void keepResults(query, [shown], basket);
        },
        guide: store => {
          if (!extension.guidance) return undefined;
          const mode = guidanceMode();
          this.#steps.shop(store.brand, store.channel, mode, store.name);
          return { mode, onStep: (told, actions) => {
            // The bar counts the searches of the whole store: the count of the extension, of one group, would be another.
            const step = { ...told, text: stepText(told.text) };
            if (!step.text) return;
            if (plan.length > 1) this.#steps.show(step, actions, 'Passer ce magasin');
            else this.#steps.show(step, { ...actions, leave: () => this.#cancel.click() }, 'Arrêter la recherche');
          } };
        },
        end: ({ read, asked, reason }) => this.#steps.end(reason ? stopLabel(reason) : readLabel(read, asked)),
      });
      // A store that is not chosen any more is not missing; one that the visitor left is only still to read.
      const mine = outcomes.filter(({ store }) => this.#stores.some(other => storeId(other) === storeId(store))), failed = failures(mine);
      for (const { store, reason } of mine) if (reason && !leftToRead(reason)) this.#reasons.set(storeId(store), reason);
      this.#ended = failed ? `${endNote(failed)}.` : mine.some(({ reason }) => leftToRead(reason)) ? 'Recherche arrêtée\u00a0: ce qui a été lu est gardé.' : 'Recherche terminée.';
      say(listEnd(mine) + (refused ? ' Les prix du panier n’ont pas pu être mis à jour\u00a0: enregistrement refusé par le navigateur.' : ''));
    } catch {
      say('Connexion à l’extension interrompue. Réessayez.');
    } finally {
      const stopping = this.#cancel.contains(document.activeElement);
      this.#running = null; this.#at = this.#now = ''; this.#where.textContent = this.#which.textContent = '';
      this.#render();
      // The focus does not go away with the button that stops the search, nor to one that starts another.
      if (stopping) this.#bar.focus({ preventScroll: true });
      else if (retried && (document.activeElement === this.#bar || document.activeElement === document.body)) {
        const again = this.#shops.get(retried)?.node.querySelector('button');
        (again && this.contains(again) ? again : this.#bar).focus({ preventScroll: true });
      }
      // The stores may have changed while it ran: what is kept for those of now was not read then.
      void this.#recall();
    }
  }
  /** What the device keeps now, before a search decides what is left to read. What this page read and could not keep stays.
   * @param {import('./list.js').List} list @param {readonly Store[]} stores */
  async #reread(list, stores) {
    const saved = await keptSearches([...listSearches(list).values()], stores);
    for (const [key, fresh] of saved ?? []) {
      const known = this.#kept.get(key) ?? [];
      this.#kept.set(key, [...known.filter(shown => !fresh.some(other => shopKey(other.store) === shopKey(shown.store) && other.result.observedAt >= shown.result.observedAt)),
        ...fresh.filter(shown => !known.some(other => shopKey(other.store) === shopKey(shown.store) && other.result.observedAt > shown.result.observedAt))]);
    }
  }

  /** @param {Map<string, Drawn>} drawn @param {string} key @param {string} said @param {() => HTMLElement} make */
  #drawn(drawn, key, said, make) {
    const known = drawn.get(key);
    if (known?.said === said) return known.node;
    const node = make();
    // What had the focus is still there, redrawn.
    if (known?.node.contains(document.activeElement)) queueMicrotask(() => /** @type {HTMLElement | null} */ (node.querySelector('a, button'))?.focus({ preventScroll: true }));
    drawn.set(key, { said, node });
    return node;
  }

  /** Changes what is on screen without moving what the visitor has before them: the case that has the focus, otherwise the
   * first one in view. @param {() => void} change */
  #still(change) {
    const top = document.querySelector('.site-header')?.getBoundingClientRect().bottom ?? 0, active = document.activeElement;
    const mark = active instanceof HTMLElement && this.#cases.element.contains(active) ? active
      : [...this.#cases.element.children].find(node => node.getBoundingClientRect().top >= top);
    const before = mark?.getBoundingClientRect().top;
    change();
    const after = mark?.isConnected ? mark.getBoundingClientRect().top : undefined;
    if (before !== undefined && after !== undefined && Math.abs(after - before) >= 1 && scrollY) scrollBy({ top: after - before, behavior: 'instant' });
  }

  #render() { this.#still(() => this.#draw()); }

  #draw() {
    const list = this.#list, stores = this.#stores, running = !!this.#running, total = listSearches(list).size, basket = savedBasket();
    // Nothing to show of an empty list, and nothing decided before what is kept was read.
    const face = !list.length ? 'writing' : this.#face;
    this.#writing.hidden = face !== 'writing'; this.#results.hidden = face !== 'results';
    const anything = [...this.#kept.values()].some(shown => shown.length);
    this.#turn.hidden = !list.length || !face || (face === 'writing' && !anything && !running);
    this.#turn.textContent = face === 'writing' ? 'Voir les résultats' : 'Modifier la liste';
    this.#fields.disabled = running;
    for (const id of [...this.#entries.keys()]) if (!list.some(item => item.id === id)) { this.#entries.delete(id); this.#open.delete(id); }
    place(this.#items, list.map(item => {
      const known = this.#entries.get(item.id);
      if (known) { known.update(item); return known.node; }
      const entry = this.#entry(item);
      this.#entries.set(item.id, entry);
      return entry.node;
    }));

    const plan = toSearch(list, stores, this.#kept, total || 1), todo = searchCount(plan);
    const left = new Map(plan.map(({ store, groups }) => [storeId(store), searchCount([{ store, groups }])]));
    const inBasket = list.filter(item => articleOf(basket, item)).length;
    this.#count.textContent = `${list.length ? some(list.length, 'article') : 'Aucun article'} · ${stores.length ? some(stores.length, 'magasin') : 'aucun magasin'}`;
    this.#todo.textContent = [inBasket ? `${inBasket} sur ${list.length} dans le panier.` : '',
      !list.length || !stores.length || running ? '' : todo ? `${some(todo, 'recherche')} à lancer${plan.length > 1 ? ', un magasin après l’autre' : ''}.` : 'Tout a été lu aujourd’hui.'].filter(Boolean).join(' ');
    // Nothing is searched twice: the button is not what the bar puts forward once all is read.
    this.#submit.className = todo || !list.length || !stores.length ? 'primary' : 'secondary';
    const ended = running ? '' : this.#ended;
    if (this.#outcome.textContent !== ended) this.#outcome.textContent = ended;
    this.#why.hidden = !ended || !this.#reasons.size;
    this.#submit.hidden = this.#submit.disabled = running; this.#cancel.hidden = !running;
    this.#basket.hidden = !inBasket || running;
    this.#bar.toggleAttribute('data-running', running);

    this.#empty.hidden = !!stores.length;
    /** @type {HTMLElement[]} */
    const folded = [];
    /** @type {HTMLElement[]} */
    const aside = [];
    let failed = 0;
    for (const store of stores) {
      const id = storeId(store), missing = left.get(id) ?? 0, reason = missing ? this.#reasons.get(id) ?? '' : '', read = total - missing;
      const state = running && this.#at === id ? 'Recherche en cours dans un onglet marchand…'
        : [missing ? `${readLabel(read, total).replace(/^a/, 'A')} aujourd’hui.` : `Tout est lu aujourd’hui\u00a0: ${some(total, 'recherche')}.`,
          reason ? searchError(reason) : ''].filter(Boolean).join(' ');
      const label = !missing ? '' : reason ? 'Relancer' : 'Rechercher ici';
      if (reason) failed++;
      (reason ? aside : folded).push(this.#drawn(this.#shops, id, JSON.stringify([store, state, label, running]), () => {
        const status = el('p', { textContent: state });
        const about = el('div', {}, el('strong', { textContent: store.name }),
          el('p', { className: 'hint' }, el('span', { className: `mode-badge mode-${store.channel}`, textContent: modeName[store.channel] }), ` ${store.address}`), status);
        if (reason) about.classList.add('failed');
        if (!label) return el('li', {}, about);
        const retry = el('button', { type: 'button', className: 'secondary', textContent: label, ariaLabel: `${label} : ${store.name}`, disabled: running });
        retry.addEventListener('click', event => { ignoreSecondTap(event); void this.#search([store], false); });
        return el('li', {}, about, retry);
      }));
    }
    for (const id of [...this.#shops.keys()]) if (!stores.some(store => storeId(store) === id)) this.#shops.delete(id);
    place(this.#folded, folded); place(this.#aside, aside);
    const done = stores.length - left.size, waiting = left.size - failed;
    const note = [failed && some(failed, 'échec'), waiting && `${waiting} à lire`].filter(Boolean).join(' · ');
    this.#shopCount.replaceChildren(done ? `${done === stores.length ? (done === 1 ? 'Votre magasin' : `Vos ${done} magasins`) : `${some(done, 'magasin')} sur ${stores.length}`}\u00a0: tout est lu aujourd’hui` : shopsLabel(stores.length, 0),
      ...(note ? [' ', el('small', { textContent: note })] : []));
    /** @type {HTMLElement} */ (this.#shopCount.parentElement).hidden = !stores.length;

    this.#cases.show(list, stores, this.#kept, basket, this.#now, running);
  }
}
customElements.define('pc-list', ShoppingList);
