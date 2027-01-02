// @ts-check
/* What all the views share: the list, the chosen stores, what was read for them, and the search under way. A search goes on
 * while the visitor moves from one view to another. Nothing is asked of a store before the visitor asks for prices. */
import { probe } from './extension-probe.js';
import { itemSearches, listSearches, correctItems, observeItems, propose, recodeItems, withoutUnfit, ITEMS_KEY } from './items.js';
import { changeItems, savedItems } from './items-store.js';
import { forgetSearches, keepResults, keptSearches } from './kept-results.js';
import { itemResults, searchCount, toSearch, touchedBy } from './list-results.js';
import { leftToRead, readLabel, searchList, stepText } from './list-search.js';
import { proposal } from './match.js';
import { offCounts, offReader, offSummary } from './off.js';
import { searchKey, shopKey } from './price-cache.js';
import { judge } from './rules.js';
import { codeLinks, eanOfId, superseded } from './selection.js';
import { stopLabel } from './steps.js';
import { guidanceMode, stepsView } from './steps-view.js';
import { STORAGE_KEY, parseSelection, storeId } from './stores.js';

/** @typedef {import('./items.js').Item} Item */
/** @typedef {import('./stores.js').Store} Store */
/** @typedef {import('./selection.js').Shown} Shown */
/** @typedef {import('./item-row.js').Running} Running */
/** @typedef {import('./item-row.js').Found} Found */
/** Why a search did not start: a view says it in its own words. `nothing`: all was read today already.
 * @typedef {'' | 'busy' | 'elsewhere' | 'empty' | 'stores' | 'many' | 'offline' | 'extension' | 'extensions' | 'nothing' | 'failed'} Refusal */
/** How the last search ended: the stores that did not answer everything, and whether the visitor stopped it.
 * @typedef {{failed: Store[], stopped: boolean, read: number, reused: number}} Ended */
/** @typedef {{state: 'unknown' | 'checking' | 'ready' | 'absent' | 'several' | 'incompatible', info: import('./extension-probe.js').ExtensionInfo | null}} Extension */
/** @typedef {ReturnType<typeof makeSession>} Session */

/** One search of the whole list takes this many stores at most. */
export const MAX_STORES = 20;
/** What a tab holds while it searches. */
const LOCK = 'price-checker-search';
/** What a look at the prices of something stands for: it is in no list. @param {string} query @returns {Item} */
export const lookItem = query => ({ id: 'look', name: query, words: [], references: [], chosen: false });

/** @returns {Store[]} */
function savedStores() { try { return parseSelection(localStorage.getItem(STORAGE_KEY)); } catch { return []; } }

export function makeSession() {
  let items = savedItems(), stores = savedStores();
  /** What was read for each search. It is all there is when the browser keeps nothing. @type {Map<string, Shown[]>} */
  const kept = new Map();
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
  /** Whether this page is finding out if another tab searches. */
  let claiming = false;
  /** Settles once the lock of the last search is given back, a moment after that search ended. @type {Promise<unknown>} */
  let released = Promise.resolve();
  /** Whether a price could not be saved, and whether what is kept was read once. */
  let refused = false, recalled = false;
  /** Whether the list on screen is the one the device keeps. */
  let saved = true;

  /** @type {Set<() => void>} */
  const listeners = new Set();
  let telling = false;
  /** Several changes in a row are told once. */
  const tell = () => {
    if (telling) return;
    telling = true;
    queueMicrotask(() => {
      telling = false;
      // A view that fails does not stop the others.
      for (const listener of [...listeners]) try { listener(); } catch (error) { reportError(error); }
    });
  };

  const reader = offReader({ downloading: () => { records = 'downloading'; steps.note('Open Food Facts\u00a0: téléchargement des fiches, environ 7\u00a0Mo.'); tell(); } });
  /** @param {string} ean */
  const facts = ean => reader.peek(ean);
  /** Grows with each answer kept for a search, and with each lookup of records: what was worked out from them is then out of date.
   * @type {Map<string, number>} */
  const turns = new Map();
  let lookups = 0;
  /** @param {string} key */
  const answered = key => { turns.set(key, (turns.get(key) ?? 0) + 1); linked = null; past = null; };
  /** What is known of the EANs, by all that is kept: the one table that everything here uses. @type {{items: readonly Item[], links: Map<string, string>} | null} */
  let linked = null;
  const links = () => {
    if (linked?.items !== items) linked = { items, links: codeLinks(everything(), items.flatMap(item => item.references)) };
    return linked.links;
  };
  /** Everything that is kept. @returns {Shown[]} */
  const everything = () => [...kept.values()].flat();
  /** The prices that a later answer of any search took the number of. `goneTurn` grows when they change. @type {Set<import('./products.js').Offer> | null} */
  let past = null;
  let gone = new Set(), goneTurn = 0;
  const pastPrices = () => {
    if (past) return past;
    past = superseded(everything());
    if (past.size !== gone.size || [...past].some(offer => !gone.has(offer))) goneTurn++;
    return gone = past;
  };
  /** @param {Item} item */
  const resultsOf = item => itemResults(item, stores, kept, links(), pastPrices());
  /** What was found for each article, worked out when a view asks for it. @type {Map<string, {stamp: string, found: Found | undefined}>} */
  const known = new Map();
  /** @param {string} id @returns {Found | undefined} Nothing when no store answered for this article. */
  const foundOf = id => {
    const item = items.find(other => other.id === id);
    if (!item) return undefined;
    pastPrices();
    const stamp = JSON.stringify([goneTurn, item.name, item.words, item.rules, stores.map(storeId), itemSearches(item).map(query => turns.get(searchKey(query))), item.references.map(({ numbers }) => numbers), lookups]), before = known.get(id);
    if (before?.stamp === stamp) return before.found;
    const { searches, shown } = resultsOf(item), { doubt, count } = proposal(item, shown, facts);
    const found = shown.length ? { count, doubt, products: shown.reduce((sum, { result }) => sum + result.items.length, 0), answered: shown.filter(({ read }) => read === searches).length } : undefined;
    known.set(id, { stamp, found });
    return found;
  };

  /** Changes the saved list. @param {(items: readonly Item[]) => readonly Item[]} change */
  const save = change => { const done = changeItems(change); items = done.items; saved = done.saved; if (!saved) refused = true; };
  /** The list where these articles follow all that is kept, as they do when the page opens: what was remembered of a product, or what
   * the searches of one article say, may be older. @param {readonly Item[]} list @param {ReadonlySet<string>} ids @returns {readonly Item[]} */
  const followed = (list, ids) => {
    if (!ids.size) return list;
    const done = new Map(correctItems(list.filter(({ id }) => ids.has(id)), everything()).map(item => [item.id, item]));
    return list.some(item => (done.get(item.id) ?? item) !== item) ? list.map(item => done.get(item.id) ?? item) : list;
  };
  /**
   * What the site proposes for these articles, put in the list. Only after something that this page did itself: an answer it got, records
   * it looked up, a change the visitor made here. What another tab saved is never worked out again, or two tabs that do not know
   * the same things would write over each other without end.
   * @param {(item: Item) => boolean} which @param {(items: readonly Item[]) => readonly Item[]} [first] A change to save with it.
   */
  const settle = (which, first = all => all) => {
    const proposed = items.filter(item => !item.chosen && which(item)).flatMap(item => {
      const { shown } = resultsOf(item);
      return shown.length ? [/** @type {const} */ ([item.id, proposal(item, shown, facts).references])] : [];
    });
    const ids = new Set(proposed.filter(([, references]) => references.length).map(([id]) => id));
    save(all => followed(proposed.reduce((list, [id, references]) => propose(list, id, references), first(all)), ids));
  };
  /** Whether one of these products is not what the visitor asks for, by what is known here.
   * @param {Item['rules']} rules @param {Item['references']} references */
  const unfit = (rules, references) => { const says = judge(rules); return references.some(one => says([one], facts(eanOfId(one.id))) === 'out'); };
  /** Whether what the stores showed here for an article is as recent as the prices of these products. @param {Item} item @param {Item['references']} references */
  const upToDate = (item, references) => {
    const read = new Map(resultsOf(item).shown.map(({ store, result }) => [storeId(store), Date.parse(result.observedAt)]));
    return references.every(({ prices }) => prices.every(({ store, at }) => (read.get(store) ?? 0) >= Date.parse(at)));
  };
  /** @param {string} key @returns {(item: Item) => boolean} Whether an article makes this search. */
  const making = key => item => itemSearches(item).some(query => searchKey(query) === key);

  /** How many lookups of records are under way, and the searches whose articles wait for them. @type {Set<string>} */
  const awaited = new Set();
  let looking = 0;
  /** Looks up what Open Food Facts says of these products. @param {readonly Shown[]} shown @param {string} [key] The search whose
   * articles are then proposed something again: this page got its answer, or needs it now. */
  const enrich = (shown, key) => {
    const wanting = reader.wanting(shown.flatMap(({ result }) => result.items.map(offer => offer.ean)));
    // Records already asked for, by a view that proposes nothing: this search waits for them too.
    if (!wanting.length) { if (key !== undefined && looking) awaited.add(key); return; }
    looking++;
    void reader.lookup(wanting).then(answer => {
      records = answer; lookups++; looking--;
      // Those that wait are proposed something once, when nothing is asked for any more: a long search has many lookups.
      const keys = [...(key === undefined ? [] : [key]), ...(looking ? [] : awaited)];
      if (!looking) awaited.clear();
      if (keys.length && answer === 'ready') settle(item => keys.some(key => making(key)(item)));
      count(); tell();
    });
  };
  /** The searches whose answers came, or were needed, since the page is open: their records are asked for again once online. @type {Set<string>} */
  const fresh = new Set();
  addEventListener('online', () => { reader.wake(); for (const key of fresh) enrich(kept.get(key) ?? [], key); });

  /** The barcodes that the last search showed, until the detail of the search says how many have a record. @type {Set<string> | null} */
  let codes = null;
  const count = () => {
    const tally = codes && !running ? offCounts([...codes].map(facts)) : null;
    if (!tally || (tally.waiting && records !== 'saver' && records !== 'unavailable')) return;
    codes = null;
    if (tally.total) steps.note(`Open Food Facts\u00a0: ${!tally.waiting ? offSummary(tally) : records === 'saver' ? 'fiches non téléchargées, économiseur de données.' : 'fiches indisponibles pour le moment.'}`);
  };

  /** Reads what the device keeps for these articles. What this page read and could not keep stays, and the later of two answers counts:
   * several readings at once do no harm. @param {readonly Item[]} [list] @param {readonly Store[]} [where] */
  const recall = async (list = items, where = stores) => {
    const saved = await keptSearches([...listSearches(list).values()], where);
    let late = false;
    for (const [key, read] of saved ?? []) {
      const known = kept.get(key) ?? [];
      /** @param {Shown} one @param {readonly Shown[]} others Whether another answer of the same store is later, or as late. */
      const older = (one, others) => others.some(other => shopKey(other.store) === shopKey(one.store) && other.result.observedAt >= one.result.observedAt);
      const news = read.filter(shown => !older(shown, known));
      if (!news.length && kept.has(key)) continue;
      kept.set(key, [...known.filter(shown => !older(shown, news)), ...news]);
      late ||= news.length > 0;
      answered(key);
    }
    // An answer can name by its EAN a product that was kept under the number of its retailer. It only ever goes that way: two tabs
    // that do not know the same things do not undo each other's change.
    const now = links();
    if (recodeItems(items, now) !== items) save(all => recodeItems(all, now));
    // So does a price: the later one stays.
    const all = late ? everything() : [];
    if (correctItems(items, all) !== items) save(list => correctItems(list, all));
  };
  /** After a reading, proposes something for these articles, then again with what the records say. @param {(item: Item) => boolean} which */
  const offer = which => {
    const those = items.filter(item => !item.chosen && which(item)), ids = new Set(those.map(({ id }) => id));
    if (!those.length) return;
    settle(item => ids.has(item.id));
    for (const key of listSearches(those).keys()) { fresh.add(key); enrich(kept.get(key) ?? [], key); }
  };
  /** @param {string} query @param {Shown} shown */
  const got = (query, shown) => {
    const key = searchKey(query);
    const before = kept.get(key) ?? [], former = before.find(other => shopKey(other.store) === shopKey(shown.store));
    kept.set(key, [...before.filter(other => other !== former), shown]);
    answered(key); fresh.add(key);
    void keepResults(query, [shown]);
    for (const { ean, name } of shown.result.items) codes?.add(ean || ` ${name}`);
    const now = links();
    const searched = making(key), turn = goneTurn;
    pastPrices();
    const touched = touchedBy(kept, [former, shown], goneTurn !== turn);
    settle(item => searched(item) || touched(item), all => observeItems(all, shown.store, shown.result, undefined, now)); enrich([shown], key); tell();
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

  /** One search at a time for the whole browser: two tabs would ask the stores the same things. The other tab gets what is found.
   * @param {readonly Item[]} list @param {readonly Store[]} where @returns {Promise<Refusal>} */
  const search = async (list, where) => {
    if (running || claiming) return 'busy';
    const locks = globalThis.navigator?.locks;
    if (!locks) return begin(list, where);
    claiming = true;
    try {
      await released;
      const asked = locks.request(LOCK, { ifAvailable: true }, lock => {
        claiming = false;
        if (lock) return begin(list, where);
        // Said until the other tab is done.
        void locks.request(LOCK, { mode: 'shared' }, () => { if (refusal === 'elsewhere') { refusal = ''; tell(); } }).catch(() => {});
        return 'elsewhere';
      });
      released = asked.catch(() => {});
      return await asked;
    } catch { return claiming ? begin(list, where) : 'failed'; } finally { claiming = false; }
  };
  /** @param {readonly Item[]} list @param {readonly Store[]} where @returns {Promise<Refusal>} */
  const begin = async (list, where) => {
    if (!list.length) return 'empty';
    if (!where.length) return 'stores';
    if (where.length > MAX_STORES) return 'many';
    if (!navigator.onLine) return 'offline';
    const { signal } = controller = new AbortController(), before = stores;
    ended = null; steps.log.hidden = true;
    running = { shops: where.length, done: 0, active: [], queries: new Set(listSearches(list).keys()), now: new Set() };
    tell();
    try {
      /** @type {Promise<null>} */
      const stopped = new Promise(resolve => signal.addEventListener('abort', () => resolve(null), { once: true }));
      // Another page may have read some of it since this one last looked.
      const ready = await Promise.race([Promise.all([check(), recall(list, where)]), stopped]);
      if (!ready) { ended = { failed: [], stopped: true, read: 0, reused: 0 }; return ''; }
      const { state, info } = extension;
      if (!info) return state === 'several' ? 'extensions' : 'extension';
      const plan = toSearch(list, where, kept, info.batch ?? 1);
      if (!plan.length) return 'nothing';
      // A visitor who acts in the tabs of the shops has one of them at a time.
      const together = !!info.parallel && guidanceMode() !== 'manual' && new Set(plan.map(({ store }) => store.brand)).size > 1;
      steps.start(info, together); codes = new Set();
      for (const { store } of plan) reasons.delete(storeId(store));
      const queries = new Set(plan.flatMap(({ groups }) => groups.flat().map(searchKey)));
      /** The stores being searched, with what is read there, and what the steps say of them. @type {Map<Store, {now: string, steps?: ReturnType<typeof steps.shop>}>} */
      const active = new Map();
      let done = 0;
      const place = () => { if (controller?.signal !== signal) return; running = { shops: plan.length, done, active: [...active.keys()], queries, now: new Set([...active.values()].map(({ now }) => now)) }; tell(); };
      const outcomes = await searchList(window, info, plan, signal, {
        progress: ({ store, query }) => { active.set(store, { ...active.get(store), now: searchKey(query) }); place(); },
        result: (store, query, result) => got(query, { store, result }),
        guide: store => {
          if (!info.guidance) return undefined;
          // Chosen meanwhile, acting alone is for the next search: several shops would wait for the visitor at once.
          const mode = together ? 'auto' : guidanceMode();
          const at = steps.shop(store.brand, store.channel, mode, store.name);
          active.set(store, { now: '', steps: at });
          return { mode, onStep: (told, actions) => {
            const step = { ...told, text: stepText(told.text) };
            if (!step.text) return;
            const waited = steps.waiting;
            if (plan.length > 1) at.show(step, actions, 'Continuer sans ce magasin'); else at.show(step, { ...actions, leave: stop }, 'Arrêter');
            // The steps draw themselves: the views only say which shop waits.
            if (steps.waiting !== waited) tell();
          } };
        },
        end: ({ store, read, asked: wanted, reason }) => {
          const said = reason ? stopLabel(reason) : readLabel(read, wanted), at = active.get(store)?.steps;
          if (at) at.end(said); else steps.note(said);
          active.delete(store); done++; place();
        },
      }, undefined, together);
      // A store that is not chosen any more is not missing; one that the visitor left is only still to ask.
      const mine = outcomes.filter(({ store }) => stores.some(other => storeId(other) === storeId(store))), failed = mine.filter(({ reason }) => reason && !leftToRead(reason));
      for (const { store, reason } of failed) reasons.set(storeId(store), reason);
      // The stores changed: what is said of the former ones is of no use.
      ended = stores !== before ? null : { failed: failed.map(({ store }) => store), stopped: mine.some(({ reason }) => leftToRead(reason)),
        read: mine.reduce((sum, { read }) => sum + read, 0), reused: mine.reduce((sum, { reused }) => sum + (reused ?? 0), 0) };
      return '';
    } catch {
      return 'failed';
    } finally {
      running = null; controller = null;
      count(); tell();
      // The list or the stores may have changed while it ran.
      void recall().then(tell);
    }
  };
  const stop = () => controller?.abort();

  /** @param {Store[]} next Those of another tab, or of this one. @returns {boolean} Whether they are others. */
  const chosen = next => {
    if (JSON.stringify(next) === JSON.stringify(stores)) return false;
    stop(); stores = next; reasons.clear(); ended = null; refusal = '';
    return true;
  };
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let later;
  /** What another tab, or another page of the site, saved. It is taken as it is. */
  const reload = () => {
    const now = savedItems();
    if (JSON.stringify(now) !== JSON.stringify(items)) items = now;
    chosen(savedStores()); tell();
    // The answers that another tab gets come one after the other: they are read together.
    clearTimeout(later); later = setTimeout(() => { void recall().then(tell); }, 300);
  };
  addEventListener('storage', ({ key }) => { if (key === ITEMS_KEY || key === STORAGE_KEY || key === null) reload(); });
  // Back to a page that the browser kept as it was, or that stayed open until the next day.
  addEventListener('pageshow', event => { if (event.persisted) reload(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !running) { tell(); void recall().then(tell); } });
  addEventListener('pagehide', stop);
  // Answers may be kept for articles that have nothing yet: those of the former version of the site.
  void recall().then(() => { recalled = true; offer(item => !item.references.length); tell(); });
  void forgetSearches(items);

  return {
    get items() { return items; }, get stores() { return stores; }, get running() { return running; }, get ended() { return ended; },
    get refusal() { return refusal; }, get extension() { return extension; }, get records() { return records; },
    /** Whether the browser refused to save something since the page is open. */
    get refused() { return refused; },
    get saved() { return saved; },
    /** Whether what the device keeps was read: before that, nothing says that an article has no price. */
    get recalled() { return recalled; },
    kept: /** @type {ReadonlyMap<string, readonly Shown[]>} */ (kept), found: { get: foundOf }, reasons: /** @type {ReadonlyMap<string, string>} */ (reasons),
    facts, steps, check, stop,
    /** Looks up the records of products that are on screen. @param {readonly Shown[]} shown */
    enrich(shown) { enrich(shown); },
    /** Reads what the device keeps for something that is not in the list. @param {Item} item */
    async read(item) { await recall([item]); },
    /** The last article taken out of the list, and its place: the list offers to put it back. @type {{item: Item, at: number} | null} */
    removed: null,
    /** Called after each change. @param {() => void} listener @returns {() => void} Stops it. */
    on(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    /** Changes the list. It is saved, unless the browser refuses (`refused`): it then lasts as long as the page.
     * @param {(items: readonly Item[]) => readonly Item[]} change @returns {readonly Item[]} */
    change(change) {
      const before = new Map(items.map(item => [item.id, item]));
      save(change);
      // The list is read again from the device each time: products are compared by what they say.
      const touched = new Set(items.filter(({ id, references }) => references.length && JSON.stringify(references) !== JSON.stringify(before.get(id)?.references)).map(({ id }) => id));
      if (followed(items, touched) !== items) save(list => followed(list, touched));
      refusal = '';
      // What is searched for an article, or asked of its products, changed, or the visitor has no choice of their own any more: it is proposed something.
      const ids = new Set(items.filter(item => { const old = before.get(item.id); return !old || JSON.stringify([old.name, old.words, old.rules]) !== JSON.stringify([item.name, item.words, item.rules]) || (old.chosen && !item.chosen); }).map(({ id }) => id));
      tell();
      if (ids.size) { offer(item => ids.has(item.id)); void recall().then(() => { offer(item => ids.has(item.id) && !item.references.length); tell(); }); }
      return items;
    },
    /** What the others changed in a shared list: products and prices that come with an article are kept as they are, since they are what
     * another device found. `next` are the stores of the list, when they changed too.
     * @param {(items: readonly Item[]) => readonly Item[]} change @param {readonly Store[]} [next] @returns {readonly Item[]} */
    take(change, next) {
      const before = new Map(items.map(item => [item.id, item]));
      save(change); refusal = '';
      // A store that this device has already stays as it is here, with how far it is.
      const known = next?.map(store => stores.find(other => storeId(other) === storeId(store)) ?? store);
      if (known && chosen(known)) try { localStorage.setItem(STORAGE_KEY, JSON.stringify(known)); } catch { refused = true; }
      tell();
      // Who asked for something else of the products may not know that one does not suit: this page then finds another, if it knows more. Never
      // from prices older than those that came. With the same rules, only a page of before them proposes what is banned. What the records
      // say is not asked then: two pages that do not have the same ones would answer each other without end.
      const asked = new Set(items.filter(item => {
        const { id, chosen, rules, references } = item, old = before.get(id);
        return !!old && !chosen && (JSON.stringify(rules) !== JSON.stringify(old.rules) ? !references.length || unfit(rules, references) : unfit({ banned: rules?.banned ?? [] }, references))
          && upToDate(item, [...references, ...old.references]);
      }).map(({ id }) => id));
      if (asked.size) offer(item => asked.has(item.id));
      // Otherwise what does not suit only goes: a product less never brings an answer.
      if (withoutUnfit(items, before, facts) !== items) { save(list => withoutUnfit(list, before, facts)); tell(); }
      const bare = new Set(items.filter(item => !before.has(item.id) && !item.references.length).map(({ id }) => id));
      if (bare.size) void recall().then(() => { offer(item => bare.has(item.id) && !item.references.length); tell(); });
      return items;
    },
    /** @param {Store[]} next @returns {boolean} Whether the browser saved them. */
    setStores(next) {
      let saved = true;
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { saved = false; refused = true; }
      const former = new Set(stores.map(storeId));
      if (chosen(next)) {
        tell();
        // A store that was read before counts at once.
        void recall().then(() => {
          offer(item => resultsOf(item).shown.some(({ store }) => !former.has(storeId(store))));
          tell();
        });
      }
      return saved;
    },
    /** What the stores showed for an article, or for a look at some words. @param {Item} item */
    results: item => resultsOf(item),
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
