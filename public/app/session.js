// @ts-check
/* What all the views share: the list, the chosen stores, what was read for them, and the search under way. A search goes on
 * while the visitor moves from one view to another. Nothing is asked of a store before the visitor asks for prices. */
import { probe } from './extension-probe.js';
import { itemSearches, listSearches, observeItems, propose, ITEMS_KEY } from './items.js';
import { changeItems, savedItems } from './items-store.js';
import { forgetSearches, keepResults, keptSearches } from './kept-results.js';
import { itemResults, searchCount, toSearch } from './list-results.js';
import { leftToRead, readLabel, searchList, stepText } from './list-search.js';
import { proposal } from './match.js';
import { offCounts, offReader, offSummary } from './off.js';
import { searchKey, shopKey } from './price-cache.js';
import { stopLabel } from './steps.js';
import { guidanceMode, stepsView } from './steps-view.js';
import { STORAGE_KEY, parseSelection, storeId } from './stores.js';

/** @typedef {import('./items.js').Item} Item */
/** @typedef {import('./stores.js').Store} Store */
/** @typedef {import('./selection.js').Shown} Shown */
/** @typedef {import('./item-row.js').Running} Running */
/** @typedef {import('./item-row.js').Found} Found */
/** Why a search did not start: a view says it in its own words. `nothing`: all was read today already.
 * @typedef {'' | 'busy' | 'empty' | 'stores' | 'many' | 'offline' | 'extension' | 'extensions' | 'nothing' | 'failed'} Refusal */
/** How the last search ended: the stores that did not answer everything, and whether the visitor stopped it.
 * @typedef {{failed: Store[], stopped: boolean, read: number}} Ended */
/** @typedef {{state: 'unknown' | 'checking' | 'ready' | 'absent' | 'several' | 'incompatible', info: import('./extension-probe.js').ExtensionInfo | null}} Extension */
/** @typedef {ReturnType<typeof makeSession>} Session */

/** One search of the whole list takes this many stores at most. */
export const MAX_STORES = 20;
/** What a look at the prices of something stands for: it is in no list. @param {string} query @returns {Item} */
export const lookItem = query => ({ id: 'look', name: query, words: [], references: [], chosen: false });

/** @returns {Store[]} */
function savedStores() { try { return parseSelection(localStorage.getItem(STORAGE_KEY)); } catch { return []; } }

export function makeSession() {
  let items = savedItems(), stores = savedStores();
  /** What was read for each search. It is all there is when the browser keeps nothing. @type {Map<string, Shown[]>} */
  const kept = new Map();
  /** @type {Map<string, Found>} */
  const found = new Map();
  /** Why a store did not answer everything at the last search. @type {Map<string, string>} */
  const reasons = new Map();
  /** @type {Running | null} */
  let running = null;
  /** @type {Ended | null} */
  let ended = null;
  /** Why the last search asked for did not start. @type {Refusal} */
  let refusal = '';
  /** @type {Extension} */
  let extension = { state: 'unknown', info: null };
  /** @type {import('./off.js').State | 'downloading'} */
  let records = 'ready';
  /** @type {AbortController | null} */
  let controller = null;
  /** Whether a price could not be saved, and whether what is kept was read once. */
  let refused = false, recalled = false, asked = 0;

  /** @type {Set<() => void>} */
  const listeners = new Set();
  let telling = false;
  /** Several changes in a row are told once. */
  const tell = () => {
    if (telling) return;
    telling = true;
    queueMicrotask(() => { telling = false; for (const listener of [...listeners]) listener(); });
  };

  const reader = offReader({ downloading: () => { records = 'downloading'; steps.note('Open Food Facts\u00a0: téléchargement des fiches, environ 5\u00a0Mo.'); tell(); } });
  /** @param {string} ean */
  const facts = ean => reader.peek(ean);
  /** Looks up what Open Food Facts says of these products, once they are on screen. @param {readonly Shown[]} shown */
  const enrich = shown => {
    const wanting = reader.wanting(shown.flatMap(({ result }) => result.items.map(offer => offer.ean)));
    if (!wanting.length) return;
    void reader.lookup(wanting).then(answer => { records = answer; settle(); count(); tell(); });
  };
  addEventListener('online', () => { reader.wake(); for (const shown of kept.values()) enrich(shown); });

  /** The barcodes that the last search showed, until the detail of the search says how many have a record. @type {Set<string> | null} */
  let codes = null;
  const count = () => {
    const tally = codes && !running ? offCounts([...codes].map(facts)) : null;
    if (!tally || (tally.waiting && records !== 'saver' && records !== 'unavailable')) return;
    codes = null;
    if (tally.total) steps.note(`Open Food Facts\u00a0: ${!tally.waiting ? offSummary(tally) : records === 'saver' ? 'fiches non téléchargées, économiseur de données.' : 'fiches indisponibles pour le moment.'}`);
  };

  /** Works out again what the site proposes for these articles, or for all. An article for which nothing was read keeps what it has.
   * @param {ReadonlySet<string>} [queries] Only the articles that make one of these searches. */
  const settle = queries => {
    /** @type {[string, import('./selection.js').Reference[]][]} */
    const proposed = [];
    for (const item of items) {
      if (queries && !itemSearches(item).some(query => queries.has(searchKey(query)))) continue;
      const { searches, shown } = itemResults(item, stores, kept);
      if (!shown.length) { found.delete(item.id); continue; }
      const { references, doubt, count } = proposal(item, shown, facts);
      found.set(item.id, { count, doubt, products: shown.reduce((sum, { result }) => sum + result.items.length, 0), answered: shown.filter(({ read }) => read === searches).length });
      if (!item.chosen) proposed.push([item.id, references]);
    }
    if (proposed.length) save(all => proposed.reduce((list, [id, references]) => propose(list, id, references), all));
  };
  /** @param {(items: readonly Item[]) => readonly Item[]} change */
  const save = change => { const done = changeItems(change); items = done.items; if (!done.saved) refused = true; return done.saved; };

  /** What the device keeps now. What this page read and could not keep stays. */
  const recall = async () => {
    const turn = ++asked, saved = await keptSearches([...listSearches(items).values()], stores);
    if (turn !== asked) return;
    for (const [key, fresh] of saved ?? []) {
      const known = kept.get(key) ?? [];
      kept.set(key, [...known.filter(shown => !fresh.some(other => shopKey(other.store) === shopKey(shown.store) && other.result.observedAt >= shown.result.observedAt)),
        ...fresh.filter(shown => !known.some(other => shopKey(other.store) === shopKey(shown.store) && other.result.observedAt > shown.result.observedAt))]);
    }
    recalled = true;
    settle(); tell();
  };
  /** @param {string} query @param {Shown} shown */
  const got = (query, shown) => {
    const key = searchKey(query);
    kept.set(key, [...(kept.get(key) ?? []).filter(other => shopKey(other.store) !== shopKey(shown.store)), shown]);
    save(all => observeItems(all, shown.store, shown.result));
    void keepResults(query, [shown], items);
    for (const { ean, name } of shown.result.items) codes?.add(ean || ` ${name}`);
    settle(new Set([key])); enrich([shown]); tell();
  };

  const steps = stepsView(() => { /** @type {HTMLElement | null} */ (document.querySelector('main h1:not([hidden])'))?.focus({ preventScroll: true }); });

  /** Asks which extension answers. @returns {Promise<Extension>} */
  const check = async () => {
    extension = { ...extension, state: 'checking' }; tell();
    try {
      const { replies, invalid } = await probe(window), [info] = replies;
      extension = replies.length > 1 || (invalid && info) ? { state: 'several', info: null } : invalid ? { state: 'incompatible', info: null } : info ? { state: 'ready', info } : { state: 'absent', info: null };
    } catch { extension = { state: 'absent', info: null }; }
    tell();
    return extension;
  };

  /** @param {readonly Item[]} list @param {readonly Store[]} where @returns {Promise<Refusal>} */
  const search = async (list, where) => {
    if (running) return 'busy';
    if (!list.length) return 'empty';
    if (!where.length) return 'stores';
    if (where.length > MAX_STORES) return 'many';
    if (!navigator.onLine) return 'offline';
    const { signal } = controller = new AbortController();
    ended = null; steps.log.hidden = true;
    running = { shop: 0, shops: where.length, store: null, query: '', search: 0, searches: 0, queries: new Set(listSearches(list).keys()), now: '' };
    tell();
    try {
      /** @type {Promise<null>} */
      const stopped = new Promise(resolve => signal.addEventListener('abort', () => resolve(null), { once: true }));
      // Another page may have read some of it since this one last looked.
      const ready = await Promise.race([Promise.all([check(), recall()]), stopped]);
      if (!ready) { ended = { failed: [], stopped: true, read: 0 }; return ''; }
      const { state, info } = extension;
      if (!info) return state === 'several' ? 'extensions' : 'extension';
      const plan = toSearch(list, where, kept, info.batch ?? 1);
      if (!plan.length) return 'nothing';
      steps.start(info); codes = new Set();
      for (const { store } of plan) reasons.delete(storeId(store));
      const queries = new Set(plan.flatMap(({ groups }) => groups.flat().map(searchKey)));
      const outcomes = await searchList(window, info, plan, signal, {
        progress: at => { running = { ...at, queries, now: searchKey(at.query) }; tell(); },
        result: (store, query, result) => got(query, { store, result }),
        guide: store => {
          if (!info.guidance) return undefined;
          const mode = guidanceMode();
          steps.shop(store.brand, store.channel, mode, store.name);
          return { mode, onStep: (told, actions) => {
            const step = { ...told, text: stepText(told.text) };
            if (!step.text) return;
            if (plan.length > 1) steps.show(step, actions, 'Continuer sans ce magasin'); else steps.show(step, { ...actions, leave: stop }, 'Arrêter');
            tell();
          } };
        },
        end: ({ read, asked: wanted, reason }) => { steps.end(reason ? stopLabel(reason) : readLabel(read, wanted)); tell(); },
      });
      // A store that is not chosen any more is not missing; one that the visitor left is only still to ask.
      const mine = outcomes.filter(({ store }) => stores.some(other => storeId(other) === storeId(store))), failed = mine.filter(({ reason }) => reason && !leftToRead(reason));
      for (const { store, reason } of failed) reasons.set(storeId(store), reason);
      ended = { failed: failed.map(({ store }) => store), stopped: mine.some(({ reason }) => leftToRead(reason)), read: mine.reduce((sum, { read }) => sum + read, 0) };
      return '';
    } catch {
      return 'failed';
    } finally {
      running = null; controller = null;
      count(); tell();
      // The list or the stores may have changed while it ran.
      void recall();
    }
  };
  const stop = () => controller?.abort();

  /** @param {Store[]} next Those of another tab, or of this one. */
  const chosen = next => {
    if (JSON.stringify(next) === JSON.stringify(stores)) return;
    stop(); stores = next; reasons.clear(); ended = null; refusal = '';
    settle(); tell(); void recall();
  };
  const reload = () => {
    const now = savedItems();
    if (JSON.stringify(now) !== JSON.stringify(items)) { items = now; settle(); void recall(); }
    chosen(savedStores()); tell();
  };
  addEventListener('storage', ({ key }) => { if (key === ITEMS_KEY || key === STORAGE_KEY || key === null) reload(); });
  // Back to a page that the browser kept as it was, or that stayed open until the next day.
  addEventListener('pageshow', event => { if (event.persisted) reload(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !running) { tell(); void recall(); } });
  addEventListener('pagehide', stop);
  void recall(); void forgetSearches(items);

  return {
    get items() { return items; }, get stores() { return stores; }, get running() { return running; }, get ended() { return ended; },
    get refusal() { return refusal; }, get extension() { return extension; }, get records() { return records; },
    /** Whether the browser refused to save something since the page is open. */
    get refused() { return refused; },
    /** Whether what the device keeps was read: before that, nothing says that an article has no price. */
    get recalled() { return recalled; },
    kept: /** @type {ReadonlyMap<string, readonly Shown[]>} */ (kept), found: /** @type {ReadonlyMap<string, Found>} */ (found), reasons: /** @type {ReadonlyMap<string, string>} */ (reasons),
    facts, enrich, steps, check, stop,
    /** The last article taken out of the list, and its place: the list offers to put it back. @type {{item: Item, at: number} | null} */
    removed: null,
    /** Called after each change. @param {() => void} listener @returns {() => void} Stops it. */
    on(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    /** Changes the saved list. @param {(items: readonly Item[]) => readonly Item[]} change @returns {readonly Item[] | null} Null when the browser refused. */
    change(change) {
      const before = listSearches(items), saved = save(change), now = listSearches(items);
      refusal = '';
      // What was looked at before it was in the list is kept from now on.
      for (const [key, query] of now) { const shown = before.has(key) ? undefined : kept.get(key); if (shown) void keepResults(query, shown, items); }
      settle(); tell();
      if ([...now.keys()].some(key => !before.has(key))) void recall();
      return saved ? items : null;
    },
    /** @param {Store[]} next @returns {boolean} Whether the browser saved them. */
    setStores(next) {
      let saved = true;
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { saved = false; }
      chosen(next);
      return saved;
    },
    /** What the stores showed for an article, or for a look at some words. @param {Item} item */
    results: item => itemResults(item, stores, kept),
    /** How many searches are still to make today. @param {readonly Item[]} [list] */
    todo: (list = items) => searchCount(toSearch(list, stores, kept, 10)),
    /** Asks the stores for the prices of these articles, all by default. Nothing is asked twice in a day.
     * @param {{items?: readonly Item[], stores?: readonly Store[]}} [what] */
    async search({ items: list = items, stores: where = stores } = {}) {
      refusal = '';
      const why = await search(list, where);
      refusal = why; tell();
      return why;
    },
  };
}
