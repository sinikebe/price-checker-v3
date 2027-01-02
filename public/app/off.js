// @ts-check
/* What Open Food Facts says of a product, found from its barcode in an index that is served with the site (/off/) and kept
 * on the device. Nothing is asked of Open Food Facts itself, and no barcode leaves the device: only whole parts of the
 * index are downloaded. See docs/open-food-facts.md. No DOM here, so it can be tested on its own. */
import { HELD, MADE_OF, OFF_FORMAT, signGrams } from './off-format.js';
import { ownNumber } from './selection.js';
import { record } from './stores.js';

/** What a record says. What Open Food Facts does not know is null, empty or missing, never guessed.
 * @typedef {{nutriscore: 'a' | 'b' | 'c' | 'd' | 'e' | null, nova: 1 | 2 | 3 | 4 | null, ecoscore: 'a-plus' | 'a' | 'b' | 'c' | 'd' | 'e' | 'f' | null,
 *   categories: string[], labels: string[], sugar?: number, salt?: number, fat?: number, additives?: number, palm?: boolean,
 *   diet?: 'vegan' | 'maybe' | 'vegetarian' | 'neither'}} Facts `sugar`, `salt` and `fat` are grams in 100 g or 100 ml,
 * `maybe` is vegetarian and perhaps vegan. What is not there is not known. */
/** For one barcode: its record, `absent` when the index has none, `unusable` when the barcode cannot be looked up.
 * @typedef {Facts | 'absent' | 'unusable'} Answer */
/** For a whole lookup: `saver` when nothing is downloaded because the visitor saves data.
 * @typedef {'ready' | 'unavailable' | 'saver'} State */
/** @typedef {{built: string, files: {name: string, from: string}[]}} Manifest */
/** The part of a `Cache` that is used here.
 * @typedef {{match(url: string): Promise<Response | undefined>, put(url: string, response: Response): Promise<void>,
 *   keys(): Promise<readonly {url: string}[]>, delete(url: string): Promise<boolean>}} Kept */

/** The service worker only deletes the copies of the site, named after their version: this one stays from one version to the next. */
export const OFF_CACHE = 'price-checker-off';
const INDEX = '/off/index.json', PARTS = '/off/p/';
/** How long a lookup that failed is left alone, however often the page is drawn meanwhile. */
const PAUSE = 10_000;

/**
 * A barcode as the index writes it, or null when it cannot be in it: none, a number that a shop gives itself, or a code of
 * 12 or 14 digits, which the index does not hold as such.
 * @param {string | null | undefined} ean
 */
export function offCode(ean) {
  return ean && /^(?:\d{8}|\d{13})$/.test(ean) && !ownNumber(ean) ? ean.padStart(13, '0') : null;
}

/** The barcode that a product is looked up by: one that a shop is certain of, never one of several that it may have.
 * @param {{sales: readonly {offer: {ean?: string | null}}[]}} product */
export function eanOf(product) {
  return product.sales.find(({ offer }) => offCode(offer.ean))?.offer.ean ?? '';
}

/** @param {unknown} value @returns {Manifest | null} */
function readManifest(value) {
  if (!record(value) || value.v !== OFF_FORMAT || !Array.isArray(value.files) || !value.files.length || value.files.length > 1000) return null;
  const files = [];
  for (const file of value.files) {
    if (!record(file) || typeof file.name !== 'string' || !/^\d+-[0-9a-f]{12}\.json$/.test(file.name) || typeof file.from !== 'string' || !/^\d{13}$/.test(file.from)) return null;
    files.push({ name: file.name, from: file.from });
  }
  return { built: typeof value.built === 'string' ? value.built : '', files };
}

/** @param {Manifest} a @param {Manifest | null} b */
const same = (a, b) => !!b && a.files.length === b.files.length && a.files.every(({ name }, i) => name === b.files[i].name);
/** @param {string} url */
const path = url => new URL(url, 'https://site.invalid').pathname;

/** @param {unknown} data @param {number} at @returns {Facts} */
function factsAt(data, at) {
  const part = /** @type {{c: number[], l: number[], s: string, n: string, g: string, tags: unknown[], lists: unknown[]}} */ (data);
  /** @param {number} list */
  const names = list => { const tags = part.lists[list]; return Array.isArray(tags) ? tags.map(tag => part.tags[tag]).filter(tag => typeof tag === 'string') : []; };
  const s = part.s[at], n = part.n[at], g = part.g[at];
  /** The sign of a column that an older index has not. @param {string} column */
  const sign = column => { const text = /** @type {Record<string, unknown>} */ (data)[column]; return typeof text === 'string' ? text[at] : undefined; };
  const additives = sign(MADE_OF.additives), palm = sign(MADE_OF.palm), diet = { v: /** @type {const} */ ('vegan'), m: /** @type {const} */ ('maybe'), g: /** @type {const} */ ('vegetarian'), n: /** @type {const} */ ('neither') }[sign(MADE_OF.diet) ?? ''];
  const held = Object.fromEntries(Object.entries(HELD).flatMap(([name, { column, steps }]) => { const grams = signGrams(sign(column), steps); return grams === undefined ? [] : [[name, grams]]; }));
  return {
    nutriscore: /^[a-e]$/.test(s) ? /** @type {Facts['nutriscore']} */ (s) : null,
    nova: /^[1-4]$/.test(n) ? /** @type {Facts['nova']} */ (Number(n)) : null,
    ecoscore: g === 'A' ? 'a-plus' : /^[a-f]$/.test(g) ? /** @type {Facts['ecoscore']} */ (g) : null,
    categories: names(part.c[at]), labels: names(part.l[at]), ...held,
    ...(additives && /^\d$/.test(additives) && { additives: Number(additives) }), ...((palm === 'y' || palm === 'n') && { palm: palm === 'y' }), ...(diet && { diet }),
  };
}

/** A part of the index, as far as it is cheap to check. @param {unknown} data @returns {number[]} Its barcodes, each as what it adds to the one before. */
function codesOf(data) {
  if (!record(data) || data.v !== OFF_FORMAT || !Array.isArray(data.e) || !Array.isArray(data.c) || !Array.isArray(data.l) || !Array.isArray(data.tags) || !Array.isArray(data.lists) ||
      [data.s, data.n, data.g].some(text => typeof text !== 'string' || text.length !== /** @type {unknown[]} */ (data.e).length)) throw new Error('unreadable part');
  return data.e;
}

/** @returns {Promise<Kept | null>} */
async function ownCache() { try { return /** @type {Kept} */ (/** @type {unknown} */ (await caches.open(OFF_CACHE))); } catch { return null; } }
function savesData() { return !!(/** @type {{connection?: {saveData?: boolean}}} */ (navigator).connection?.saveData); }

/**
 * @param {{request?: (url: string, init: RequestInit) => Promise<Response>, storage?: () => Promise<Kept | null>, saver?: () => boolean,
 *   downloading?: () => void, breath?: () => Promise<unknown>, clock?: () => number}} [device]
 * `storage` gives where the index is kept, or null where nothing can be (a private window): it is then read from the network
 * each time. `downloading` is told when parts are about to be downloaded to be kept. `breath` lets the page live between two parts.
 */
export function offReader({ request = (url, init) => fetch(url, init), storage = ownCache, saver = savesData, downloading = () => {}, breath = () => new Promise(done => setTimeout(done)), clock = Date.now } = {}) {
  /** What was looked up since the page is open. A lookup that failed leaves nothing here. @type {Map<string, Facts | 'absent'>} */
  const known = new Map();
  /** Until when each barcode is not to be asked for again: it is being looked up, or its lookup failed a moment ago. @type {Map<string, number>} */
  const resting = new Map();
  /** The index that the network last gave, once it is whole on the device or cannot be kept. @type {{manifest: Manifest, cache: Kept | null} | null} */
  let settled = null;
  /** The lookup being made, and the one that follows it with everything asked meanwhile.
   * @type {Promise<State> | null} */
  let running = null;
  /** @type {{codes: Set<string>, done: Promise<State>} | null} */
  let next = null;

  /** @param {string} url @param {number} ms @returns {Promise<Response | null>} */
  const get = async (url, ms) => {
    // The index is asked of the site each time, whatever the browser has of it; a part never changes under its name.
    // Not AbortSignal.timeout, which Safari has only since its version 16.
    const stop = new AbortController(); setTimeout(() => stop.abort(), ms);
    try { const response = await request(url, { signal: stop.signal, ...(url === INDEX && { cache: 'no-cache' }) }); return response.ok && !response.redirected ? response : null; } catch { return null; }
  };
  /** @param {Response | null | undefined} response @returns {Promise<Manifest | null>} */
  const manifestOf = async response => { try { return response ? readManifest(await response.json()) : null; } catch { return null; } };

  /** Downloads what the device has not of an index, then makes it the one that is kept and removes the parts of the former.
   * An interrupted download leaves the former as it was, and goes on from where it stopped the next time.
   * @param {Kept} cache @param {Manifest} manifest @returns {Promise<'whole' | 'cut' | 'full'>} Whether it is whole on the device, or why not:
   * the network did not give it all, or there is no room for it. */
  const keep = async (cache, manifest) => {
    try {
      const wanted = new Set(manifest.files.map(({ name }) => PARTS + name)), have = new Set((await cache.keys()).map(({ url }) => path(url)));
      const missing = [...wanted].filter(url => !have.has(url));
      if (missing.length) downloading();
      for (const url of missing) {
        const response = await get(url, 60_000);
        if (!response) return 'cut';
        await cache.put(url, response);
      }
      await cache.put(INDEX, new Response(JSON.stringify({ v: OFF_FORMAT, ...manifest }), { headers: { 'Content-Type': 'application/json' } }));
      for (const { url } of await cache.keys()) if (path(url) !== INDEX && !wanted.has(path(url))) await cache.delete(url);
      return 'whole';
    } catch { return 'full'; }
  };

  /** Which index to read: the one of the network once it is kept whole, otherwise the one that was kept before.
   * @returns {Promise<{manifest: Manifest, cache: Kept | null} | Exclude<State, 'ready'>>} */
  const settle = async () => {
    if (settled) return settled;
    const cache = await storage().catch(() => null);
    const former = cache && await manifestOf(await cache.match(INDEX).catch(() => undefined));
    // Who saves data downloads nothing new, but goes on with what the device has.
    if (saver()) return former && cache ? { manifest: former, cache } : 'saver';
    let fresh = await manifestOf(await get(INDEX, 10_000));
    if (!cache) return fresh ? (settled = { manifest: fresh, cache }) : 'unavailable';
    for (let again = false; fresh; again = true) {
      const kept = same(fresh, former) ? 'whole' : await keep(cache, fresh);
      if (kept === 'whole') return (settled = { manifest: fresh, cache });
      // No room for all of it: what the device has, or else the network for the parts that are needed.
      if (kept === 'full') return (settled = { manifest: former ?? fresh, cache });
      // A part is gone when the site was deployed meanwhile: its new index names the parts that are there now.
      const newer = again ? null : await manifestOf(await get(INDEX, 10_000));
      fresh = newer && !same(newer, fresh) ? newer : null;
    }
    return former ? { manifest: former, cache } : 'unavailable';
  };

  /** @param {Kept | null} cache @param {string} name @returns {Promise<unknown>} A part, from the device when it is there. */
  const part = async (cache, name) => {
    const url = PARTS + name, kept = await cache?.match(url).catch(() => undefined), response = kept ?? (saver() ? null : await get(url, 60_000));
    if (!response) throw new Error('missing part');
    if (cache && !kept) await cache.put(url, response.clone()).catch(() => { /* No room: read from the network this time. */ });
    try { const data = await response.json(); codesOf(data); return data; }
    // What cannot be read is not kept: the next lookup asks for it again.
    catch (error) { await cache?.delete(url).catch(() => false); throw error; }
  };

  /** @param {readonly string[]} codes @param {boolean} [again] @returns {Promise<State>} */
  const read = async (codes, again = true) => {
    const using = await settle();
    if (typeof using === 'string') return using;
    const { manifest: { files }, cache } = using;
    /** The barcodes of each part: a part starts at `from`. @type {Map<string, string[]>} */
    const byPart = new Map();
    for (const code of codes) {
      const file = files.findLast(({ from }) => from <= code);
      if (!file) known.set(code, 'absent'); else byPart.set(file.name, [...(byPart.get(file.name) ?? []), code]);
    }
    let failed = false;
    for (const [name, wanted] of byPart) {
      // Reading a part takes some tens of milliseconds on a slow phone: one at a time, and the page first.
      await breath();
      try {
        const data = await part(cache, name), steps = codesOf(data), left = new Map(wanted.map(code => [Number(code), code]));
        for (let at = 0, ean = 0; at < steps.length && left.size; at++) {
          ean += steps[at];
          const code = left.get(ean);
          if (code === undefined) continue;
          known.set(code, factsAt(data, at)); left.delete(ean);
        }
        for (const code of left.values()) known.set(code, 'absent');
      } catch { failed = true; }
    }
    if (!failed) return 'ready';
    if (!again) return saver() ? 'saver' : 'unavailable';
    // The index may have changed since it was read: once more, from the network.
    settled = null;
    return read(codes.filter(code => !known.has(code)), false);
  };

  /** @param {readonly string[]} eans @returns {Promise<State>} */
  const queue = eans => {
    const codes = [...new Set(eans.map(offCode).filter(code => code !== null))].filter(code => !known.has(code)).sort();
    if (!codes.length) return Promise.resolve('ready');
    if (!running) {
      const run = read(codes).catch(() => /** @type {State} */ ('unavailable')).finally(() => { if (running === run) running = null; });
      return (running = run);
    }
    if (next) { for (const code of codes) next.codes.add(code); return next.done; }
    const later = new Set(codes), after = running;
    next = { codes: later, done: after.then(/** @returns {Promise<State>} */ () => { next = null; return queue([...later]); }) };
    return next.done;
  };

  /** Lets what failed be asked again at once: the network is back. */
  const wake = () => { for (const [code, until] of resting) if (until !== Infinity) resting.delete(code); };

  /** @param {readonly string[]} eans @returns {Promise<State>} */
  const lookup = async eans => {
    const codes = eans.map(offCode).filter(code => code !== null);
    for (const code of codes) resting.set(code, Infinity);
    const state = await queue(codes);
    for (const code of codes) resting.set(code, clock() + PAUSE);
    if (state === 'ready') wake();
    return state;
  };

  return {
    /** Those of the barcodes to look up now: usable, not known, and neither being looked up nor among those of a lookup that failed a moment ago.
     * @param {readonly string[]} eans */
    wanting(eans) { return [...new Set(eans)].filter(ean => { const code = offCode(ean); return code && !known.has(code) && (resting.get(code) ?? 0) <= clock(); }); },
    wake,
    /** What is known of a barcode without asking: undefined as long as it was not looked up. @param {string} ean @returns {Answer | undefined} */
    peek(ean) { const code = offCode(ean); return code ? known.get(code) : 'unusable'; },
    /**
     * Looks up barcodes, one lookup at a time: what is asked meanwhile is looked up together, after it. Never rejects.
     * `peek` then answers for each barcode, unless the lookup failed for it. One that succeeds wakes those that failed before. Nothing is asked of the network when no
     * barcode is both usable and new.
     */
    lookup,
  };
}

/** How many of the products on screen have a record, cannot have one, or are not looked up yet.
 * @param {readonly (Answer | undefined)[]} answers One for each product. */
export function offCounts(answers) {
  return { total: answers.length, found: answers.filter(answer => typeof answer === 'object').length,
    unusable: answers.filter(answer => answer === 'unusable').length, waiting: answers.filter(answer => answer === undefined).length };
}

/** What is said of the products on screen, once all of them were looked up: short, to hold in one line on a phone. @param {{total: number, found: number, unusable: number}} counts */
export function offSummary({ total, found, unusable }) {
  if (!total) return '';
  return `${found || 'Aucune'} fiche${found > 1 ? 's' : ''} sur ${total} produit${total > 1 ? 's' : ''}${unusable ? `, ${unusable} sans code-barres` : ''}.`;
}

/** What a record adds to the line of a product: nothing when the score is not known. @param {Answer | undefined} answer */
export function nutriScore(answer) {
  return typeof answer === 'object' && answer.nutriscore ? `Nutri-Score\u00a0${answer.nutriscore.toUpperCase()}` : '';
}
