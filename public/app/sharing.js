// @ts-check
/* The connection of a shared list. The local list stays what the screens show and change: this sends what changed in it and
 * puts in it what the others changed, beside it. What the server last said (`base`) and what was sent and not answered (`sent`)
 * are kept on the device, so that nothing changed here is forgotten before the server answered it, whatever closes meanwhile.
 * One page writes for the whole browser, and it is always one that is seen: the one that holds the lock has the socket, merges and
 * saves. A page takes the lock from whoever has it each time it is seen, so that one the browser put to sleep holds nothing back.
 * A page that searches prices is the one exception: it goes on writing while it is hidden, since nobody looks at the computer that searches.
 * The key of the list never goes in an address, a log or an error: the address of the socket holds its SHA-256. */
import { MAX_ITEMS, named, readItems, writeItems } from './items.js';
import { applied, changesOf, localStores, readChanges, readShared, readSharedStores, received, receivedStores, shareItems, shareStores } from './shared.js';
import { parseSelection, record } from './stores.js';

/** @typedef {import('./items.js').Item} Item */
/** @typedef {import('./shared.js').SharedItem} SharedItem */
/** @typedef {import('./shared.js').Change} Change */
/** @typedef {import('./shared.js').SharedStore} SharedStore */
/** @typedef {import('./stores.js').Store} Store */
/** What is needed of the session: the list and the stores, a way to change the list from what is saved, another for what the others changed
 * (`take`: no proposal is worked out for what comes with products; `stores` replaces those of the device when given), whether this page
 * searches prices, whether the device keeps the list, and a word after each change.
 * @typedef {{readonly items: readonly Item[], readonly stores: readonly Store[], readonly running?: unknown, readonly saved?: boolean,
 *   change(change: (items: readonly Item[]) => readonly Item[]): readonly Item[],
 *   take(change: (items: readonly Item[]) => readonly Item[], stores?: readonly Store[]): readonly Item[], on(listener: () => void): () => void}} Lists */
/** `off`: not shared. `sending`: something changed here that the server did not answer yet. `offline`: no connection for now, it
 * comes back by itself. `full`: the budget of the day is used up, changes wait. `many`: more than 100 articles, some have to go.
 * `ended`: stopped or expired, the list stays here as a copy.
 * @typedef {'off' | 'connecting' | 'synced' | 'sending' | 'offline' | 'full' | 'many' | 'ended'} State */
/** @typedef {{send(data: string): void, close(code?: number): void, onopen: (() => void) | null, onmessage: ((event: {data: unknown}) => void) | null,
 *   onclose: ((event: {code: number}) => void) | null, onerror: (() => void) | null}} Socket */
/** @typedef {{request(name: string, options: {steal?: boolean, signal?: AbortSignal}, callback: (lock: unknown) => unknown): Promise<unknown>}} Locks */
/** What the page tells: it is seen again or hidden, the network is back or gone, the browser brought it back as it was left (`restored`),
 * another tab saved something about sharing. `touched`: when the visitor last pressed or typed something on this page.
 * @typedef {{online(): boolean, hidden(): boolean, touched?(): number, origin: string, listen(listener: (what: 'visible' | 'hidden' | 'online' | 'offline' | 'restored' | 'storage') => void): void}} Page */
/** Everything that reaches outside, replaceable in tests. `locks: null` is a browser without any; `random` spreads the delays,
 * `bytes` makes the owners, `key` a key from an owner, `id` the SHA-256 of a key.
 * @typedef {{WebSocket?: new (url: string) => Socket, fetch?: (url: string, init: {method: string, headers: Record<string, string>, body: string}) => Promise<{status: number}>,
 *   storage?: {getItem(key: string): string | null, setItem(key: string, value: string): void, removeItem(key: string): void}, locks?: Locks | null,
 *   setTimeout?: (run: () => void, ms: number) => unknown, clearTimeout?: (timer: any) => void, now?: () => number, random?: () => number,
 *   bytes?: (count: number) => Uint8Array, key?: (owner: string) => Promise<string>, id?: (key: string) => Promise<string>, page?: Page}} Deps */
/** What is kept of a share. `owner` is only known by the device that created it. `base` and `stores`: what the server last said.
 * `sent`: the changes on their way when it was saved.
 * @typedef {{v: 1, key: string, owner: string | null, base: SharedItem[], stores: SharedStore[], sent?: Change[]}} Kept */
/** How many articles and stores wait, or would. @typedef {{articles: number, stores: number}} Waiting */
/** @typedef {ReturnType<typeof makeSharing>} Sharing */

/** Where the share is kept, the list that was there before joining one, and the articles of the copy that a share left here. */
export const SHARE_KEY = 'price-checker.partage', FORMER_KEY = SHARE_KEY + '.avant', COPY_KEY = SHARE_KEY + '.copie';
/** Where the page that writes says how the share goes, for the other pages of the browser; and what that page holds. */
export const STATE_KEY = SHARE_KEY + '.etat', LOCK = 'price-checker-partage';
/** Where a page that does not write says when the visitor last changed something on it. */
export const TOUCH_KEY = SHARE_KEY + '.geste';
const KEY = /^[A-Za-z0-9_-]{32}$/;
/** Quick changes go together, and those of a search of prices, which makes dozens, every few seconds; a ping while the page is seen, and how long its answer, a hello's or a change's may take. */
const GROUP_MS = 300, SEARCH_MS = 5000, PING_MS = 120_000, PONG_MS = 10_000, ANSWER_MS = 20_000;
/** The breaker: more changes than this in a minute that nobody pressed anything for, and the page stops sending for a minute, then twice
 * as long each time, up to an hour. A change counts as asked for when the visitor touched the page a little before. */
const MOST_UNASKED = 30, MINUTE = 60_000, LONGEST_STOP = 3_600_000, ASKED_MS = 3000;
/** The page that writes says that it is alive this often at most. One that is seen and waits looks every `WATCH_MS`, and takes its place when
 * it said nothing for `DEAD_MS`, or when what waits to be sent has not moved for `STUCK_MS` without a reason: it may sleep, and nothing says so. */
const ALIVE_MS = 30_000, WATCH_MS = 10_000, DEAD_MS = 300_000, STUCK_MS = 30_000;
/** A lost connection is tried again after one second, then twice as long each time, up to this. */
const FIRST_WAIT = 1000, MAX_WAIT = 180_000;
/** What one message holds at most, under what the server accepts. */
const MAX_CHANGES = 200, MAX_TEXT = 180_000;
const DAY = 86_400_000;

/** The key that a link holds after its `#`, or nothing. @param {string} hash */
export const linkKey = hash => /^#rejoindre=([A-Za-z0-9_-]{32})$/.exec(hash)?.[1] ?? '';

/** What names a list for the server: the SHA-256 of its key, in lowercase hex. @param {string} key */
export async function shareId(key) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

/** The key of a list, which its owner makes: who only has the link cannot create the list again once it was stopped. @param {string} owner */
export async function ownerKey(owner) {
  return base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(owner)))).slice(0, 32);
}

/** @param {Uint8Array} bytes */
const base64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** As many of them as one message may hold, one at least. @template T @param {readonly T[]} all @returns {T[]} */
function fitting(all) {
  let size = 0, count = 0;
  for (const one of all) {
    size += JSON.stringify(one).length + 1;
    if (count && (count >= MAX_CHANGES || size > MAX_TEXT)) break;
    count++;
  }
  return all.slice(0, count);
}

/** @param {string | null} raw @param {number} now @returns {Kept | null} */
function readKept(raw, now) {
  let value;
  try { value = JSON.parse(raw ?? ''); } catch { return null; }
  if (!record(value) || value.v !== 1 || typeof value.key !== 'string' || !KEY.test(value.key)) return null;
  const sent = readChanges(value.sent, now);
  return { v: 1, key: value.key, owner: typeof value.owner === 'string' && KEY.test(value.owner) ? value.owner : null, base: readShared(value.base, now), stores: readSharedStores(value.stores), ...(sent.length && { sent }) };
}

/** The page and its browser, named this way so that this module is read the same where the types of a page are not known. */
const web = /** @type {any} */ (globalThis);

/** @returns {Page} */
function browserPage() {
  let touched = 0;
  return {
    online: () => web.navigator.onLine !== false, hidden: () => web.document.hidden, touched: () => touched, origin: web.location.origin,
    listen(listener) {
      for (const input of ['pointerdown', 'keydown', 'input']) web.addEventListener(input, () => { touched = Date.now(); }, { capture: true, passive: true });
      web.addEventListener('online', () => listener('online'));
      web.addEventListener('offline', () => listener('offline'));
      web.document.addEventListener('visibilitychange', () => listener(web.document.hidden ? 'hidden' : 'visible'));
      web.addEventListener('storage', (/** @type {{key: string | null}} */ { key }) => { if (key === null || (key.startsWith(SHARE_KEY) && key !== TOUCH_KEY)) listener('storage'); });
      // Back to a page that the browser kept as it was: its socket is gone, and anything may have been saved since.
      web.addEventListener('pageshow', (/** @type {{persisted: boolean}} */ event) => { if (event.persisted) listener('restored'); });
    },
  };
}

/** @param {Lists} session @param {Deps} [deps] */
export function makeSharing(session, deps = {}) {
  const Socket = deps.WebSocket ?? web.WebSocket;
  const ask = deps.fetch ?? ((url, init) => web.fetch(url, init));
  // It throws where the browser has none, or forbids it: the share then lasts as long as the page.
  const storage = deps.storage ?? { getItem: key => web.localStorage.getItem(key), setItem: (key, value) => web.localStorage.setItem(key, value), removeItem: key => web.localStorage.removeItem(key) };
  const locks = deps.locks === undefined ? /** @type {Locks | undefined} */ (web.navigator?.locks) ?? null : deps.locks;
  const later = deps.setTimeout ?? ((run, ms) => setTimeout(run, ms)), cancel = deps.clearTimeout ?? (timer => clearTimeout(timer));
  const now = deps.now ?? Date.now, random = deps.random ?? Math.random;
  const bytes = deps.bytes ?? (count => crypto.getRandomValues(new Uint8Array(count))), idOf = deps.id ?? shareId, keyOf = deps.key ?? ownerKey;
  const page = deps.page ?? browserPage();
  /** @param {string} key */
  const address = async key => `${page.origin.replace(/^http/, 'ws')}/api/listes/${await idOf(key)}/direct`;

  /** @returns {Kept | null} */
  const saved = () => { try { return readKept(storage.getItem(SHARE_KEY), now()); } catch { return null; } };
  /** What this page knows of the share. Only the page that writes changes `base` and `sent`. */
  let kept = saved();
  /** The key of the share that the browser had saved when this page last looked, or wrote it. */
  let known = kept?.key ?? null;
  /** Never ahead of the list: what `base` has and the saved list has not would be taken for removed here, and removed for everybody. When the
   * browser refuses the list, the share lasts as long as the page too, or goes on from what was saved before. */
  const keep = () => {
    try {
      if (kept && session.saved === false) return;
      if (kept) storage.setItem(SHARE_KEY, JSON.stringify(kept)); else storage.removeItem(SHARE_KEY);
      known = kept?.key ?? null;
      pulse();
    } catch { /* It lasts as long as the page. */ }
  };
  /** Whether what is saved is still what this page left or found there. Another tab may have joined, left or brought back a list: the
   * saved list is then another one, and nothing of it may be taken for removed here, or it would be removed for everybody. */
  const follows = () => {
    try { const value = JSON.parse(storage.getItem(SHARE_KEY) ?? 'null'); return (record(value) && typeof value.key === 'string' ? value.key : null) === known; } catch { return true; }
  };
  /** What the page that writes says of the share to the other pages of the browser: how it goes, when it last said so (`alive`), and
   * whether it knows why what waits does not leave (`held`). @returns {{state: string, unsent: number, alive: number, held: boolean}} */
  const told = () => {
    try {
      const value = JSON.parse(storage.getItem(STATE_KEY) ?? 'null');
      if (record(value)) return { state: String(value.state), unsent: Number(value.unsent) || 0, alive: Number(value.alive) || 0, held: value.held === true };
    } catch { /* As if nothing was said. */ }
    return { state: '', unsent: 0, alive: 0, held: false };
  };
  /** What this page last said there, and when; `forget` when another page may have said something else since. */
  let saying = '', alive = 0;
  /** @param {string} [how] Nothing: nothing to say any more. @param {number} [unsent] @param {boolean} [held] */
  const say = (how, unsent = 0, held = false) => {
    const text = how ? JSON.stringify({ state: how, unsent, held }) : '';
    if (text === saying) return;
    saying = text; alive = now();
    try { if (text) storage.setItem(STATE_KEY, JSON.stringify({ state: how, unsent, held, alive })); else storage.removeItem(STATE_KEY); } catch { /* The other pages then take it for up to date. */ }
  };
  /** Says again that this page is alive: when the server answers a ping, when something is saved, when it tries to connect. */
  function pulse() {
    if (!holding || !saying || now() - alive < ALIVE_MS) return;
    alive = now();
    try { storage.setItem(STATE_KEY, JSON.stringify({ ...JSON.parse(saying), alive })); } catch { /* As above. */ }
  }
  const forget = () => { saying = '?'; say(); };
  /** Whether this page may not write: nobody sees it, and it does not search prices either. */
  const away = () => page.hidden() && !session.running;
  /** Whether the share was stopped or expired since the page is open. */
  let over = false;
  /** Whether this page is the one that writes for the browser, and what gives the lock back. */
  let holding = false;
  /** @type {(() => void) | null} */
  let release = null;
  /** The request that waits for the page that writes to be hidden or closed. @type {AbortController | null} */
  let waiting = null;
  /** Grows each time this page stops writing, or asks to: what was started before is then of no use. */
  let turn = 0;
  /** @type {Socket | null} */
  let socket = null;
  /** Whether an address is being worked out, and whether the server said what the list is since the socket opened. */
  let dialing = false, ready = false;
  /** The change on its way on this socket: one at a time. @type {number | null} */
  let flying = null;
  let count = 0, attempt = 0;
  /** Why the server refused the last change: nothing is sent again before something changes. @type {'' | 'full' | 'many'} */
  let blocked = '';
  /** Whether changes go one by one, to find the one that the server refuses, and those it refused alone, by article: they are left
   * out until that article changes again. @type {Map<string, string>} */
  const refused = new Map();
  let single = false;
  /** The breaker: when the last changes left that nobody asked for, until when nothing is sent, how many times it stopped, and when last. */
  let unasked = /** @type {number[]} */ ([]), stopped = 0, stops = 0, lastStop = 0;
  /** For a page that waits: what was saved of the share when it last moved or had nothing to send, when that was, and when this page last
   * took the place of the one that writes. @type {{raw: string | null, at: number, stole: number}} */
  const watched = { raw: null, at: 0, stole: -Infinity };
  /** Timers: the next try, the changes that wait to go together, the next ping, its answer or a hello's, the answer to a change, the next day,
   * the end of a stop, the last moment for a hidden page whose search ended to let go.
   * @type {Record<'again' | 'group' | 'beat' | 'pong' | 'answer' | 'day' | 'stop' | 'watch' | 'leave', unknown>} */
  const timers = { again: undefined, group: undefined, beat: undefined, pong: undefined, answer: undefined, day: undefined, stop: undefined, watch: undefined, leave: undefined };
  /** @param {keyof typeof timers} name */
  const halt = name => { if (timers[name] !== undefined) cancel(timers[name]); timers[name] = undefined; };
  /** @param {keyof typeof timers} name @param {number} ms @param {() => void} run */
  const start = (name, ms, run) => { halt(name); timers[name] = later(() => { timers[name] = undefined; run(); }, ms); };
  /** The list and the stores as this module last saw them, and whether this page searched prices then. */
  let seen = session.items, seenStores = session.stores, searching = !!session.running;
  /** Whether the changes that wait do so for a search. */
  let slow = false;

  /** @type {State} */
  let state = 'off';
  /** @type {Set<() => void>} */
  const listeners = new Set();
  let telling = false;
  const tell = () => {
    if (telling) return;
    telling = true;
    queueMicrotask(() => {
      telling = false;
      for (const listener of [...listeners]) try { listener(); } catch (error) { reportError(error); }
    });
  };

  /** @param {Change} change The article it is about. */
  const about = change => (change.op === 'put' ? change.item.id : change.op === 'stores' ? '' : change.id);
  /** Everything that differs from what the server said: the stores first, whose prices follow. @returns {Change[]} */
  const differing = () => {
    if (!kept) return [];
    const changes = changesOf(kept.base, shareItems(session.items, kept.base, session.stores, now())), stores = shareStores(session.stores);
    return JSON.stringify(stores) === JSON.stringify(kept.stores) ? changes : [{ op: 'stores', stores }, ...changes];
  };
  /** What is still to send: not what the server refused alone, as long as it is the same. @returns {Change[]} */
  const pending = () => differing().filter(change => refused.get(about(change)) !== JSON.stringify(change));
  /** How many articles have a change that the server refuses. */
  const unsent = () => (kept && refused.size ? differing().length - pending().length : 0);

  /** Says where things are, when that changed. A page that does not write says what the one that does saved for it. */
  const show = () => {
    /** @type {State} */
    let next = !kept ? (over ? 'ended' : 'off') : 'synced';
    if (kept && holding) {
      next = !ready ? (socket || dialing ? 'connecting' : 'offline') : blocked ? blocked : flying !== null || timers.group !== undefined || timers.stop !== undefined ? 'sending' : 'synced';
      // Not every step: the other pages only need to know what lasts.
      say(next === 'offline' || next === 'full' || next === 'many' ? next : 'synced', unsent(), !ready || !!blocked || now() < stopped);
    } else if (kept) {
      const { state: how } = told();
      next = how === 'offline' || how === 'full' || how === 'many' ? how : locks ? 'synced' : 'offline';
    }
    if (next !== state) { state = next; tell(); }
  };

  /** Puts in the local list and stores what the server said, then remembers it: in this order, so that a page closed between the two only
   * sends again what the server already has. @param {SharedItem[]} remote The whole list. @param {SharedStore[]} shared Its stores.
   * @param {boolean} mine @param {boolean} [answered] */
  const take = (remote, shared, mine, answered = mine) => {
    if (!kept) return;
    const { base, sent = [] } = kept, today = now();
    const stores = receivedStores(session.stores, { base: kept.stores, sent, remote: shared, mine });
    session.take(items => received(items, { base, sent, remote, mine, stores, now: today }), stores === session.stores ? undefined : stores);
    seen = session.items; seenStores = session.stores;
    const { sent: _, ...rest } = kept;
    kept = { ...rest, base: remote, stores: shared, ...(!answered && sent.length && { sent }) };
    keep();
  };
  /** Lets what changed wait a little, so that it goes together: longer while this page searches prices. */
  const group = () => {
    if (flying !== null || (timers.group !== undefined && !(slow && !session.running)) || !pending().length) return;
    slow = !!session.running;
    start('group', slow ? SEARCH_MS : GROUP_MS, flush);
  };

  /** Sends what changed here, unless a change is on its way already: its answer sends the rest. */
  const flush = () => {
    halt('group');
    if (!kept || !holding || !socket || !ready || flying !== null || blocked) return show();
    if (!follows()) return look();
    const today = now();
    if (today < stopped) { start('stop', stopped - today, flush); return show(); }
    const all = pending(), changes = single ? all.slice(0, 1) : fitting(all);
    if (!changes.length) { single = false; return show(); }
    flying = ++count;
    // Remembered before it leaves: after a reload, a field that went back to its former value meanwhile is still known as changed.
    kept = { ...kept, sent: changes }; keep();
    const ws = socket;
    try { ws.send(JSON.stringify({ type: 'change', n: flying, changes })); } catch { return lost(ws, 0); }
    start('answer', ANSWER_MS, () => lost(ws, 0));
    // The breaker. Whatever makes a page send without end, it stops by itself: a person who ticks, or a search, never sends this much
    // without anybody touching the page.
    let touched = page.touched?.() ?? 0;
    // Somebody may have typed it in a page that does not write.
    try { touched = Math.max(touched, Number(storage.getItem(TOUCH_KEY)) || 0); } catch { /* Only this page then. */ }
    if (today - touched > ASKED_MS) {
      unasked = [...unasked.filter(at => at > today - MINUTE), today];
      if (unasked.length > MOST_UNASKED) {
        if (today - lastStop > 2 * LONGEST_STOP) stops = 0;
        stopped = today + Math.min(LONGEST_STOP, MINUTE * 2 ** stops++); lastStop = today; unasked = [];
      }
    }
    return show();
  };

  /** Asks the server whether the socket still lives. */
  const ping = () => {
    halt('beat');
    const ws = socket;
    if (!ws || !ready) return;
    try { ws.send('ping'); } catch { lost(ws, 0); return; }
    start('pong', PONG_MS, () => lost(ws, 0));
    start('beat', PING_MS, ping);
  };

  /** @param {Socket} ws */
  const silence = ws => { ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null; try { ws.close(); } catch { /* Closed already. */ } };
  /** Lets go of the socket, if there is one. What was on its way stays in `sent`: the next list is its answer. */
  const cut = () => {
    if (socket) silence(socket);
    socket = null; ready = false; flying = null;
    for (const name of /** @type {const} */ (['group', 'beat', 'pong', 'answer', 'day', 'stop'])) halt(name);
    if (blocked !== 'full') blocked = '';
  };
  /** Stops writing for the browser, without forgetting the share: the socket is closed and the lock given back. */
  const quit = () => {
    cut();
    halt('again'); halt('watch'); halt('leave');
    blocked = ''; attempt = 0; single = false; holding = false; turn++;
    refused.clear();
    release?.(); release = null;
    waiting?.abort(); waiting = null;
  };
  /** What was set aside before a list was joined: the articles, and the stores when there were some. Null when nothing waits.
   * @returns {{items: readonly Item[], stores: Store[] | null} | null} */
  const apart = () => {
    try {
      const raw = storage.getItem(FORMER_KEY), items = raw === null ? null : readItems(raw, now());
      if (raw === null || !items) return null;
      const { stores } = JSON.parse(raw);
      return { items, stores: Array.isArray(stores) ? parseSelection(JSON.stringify(stores)) : null };
    } catch { return null; }
  };
  /** The stores that joining a list would set aside: those of this device, when none wait already. @returns {readonly Store[]} */
  const ownStores = () => (apart()?.stores?.length ? [] : session.stores);
  /** What the visitor has of their own, to set aside when another list is joined: nothing is lost. A copy that a share left here is not
   * theirs as long as they added nothing to it; what they added, or could not send to the list they follow, goes with the list that
   * waits already. @returns {readonly Item[]} */
  const own = () => {
    /** @type {readonly Item[]} */
    let waiting = [];
    /** @type {unknown} */
    let copy = null;
    try { waiting = apart()?.items ?? []; copy = JSON.parse(storage.getItem(COPY_KEY) ?? 'null'); } catch { /* None can be read. */ }
    if (!waiting.length) return session.items;
    const others = new Set(kept ? kept.base.map(({ id }) => id) : Array.isArray(copy) ? copy : []);
    const added = session.items.filter(item => !others.has(item.id) && !named(waiting, item.name) && !waiting.some(({ id }) => id === item.id));
    return added.length ? [...waiting, ...added].slice(0, MAX_ITEMS) : waiting;
  };
  /** The list stays here: a copy, or the visitor's own. @param {boolean} copy */
  const mark = copy => { try { if (copy) storage.setItem(COPY_KEY, JSON.stringify(session.items.map(({ id }) => id))); else storage.removeItem(COPY_KEY); } catch { /* It is then taken for the visitor's own. */ } };
  /** The share is over for everybody: the list stays here, a copy unless this device shared it. */
  const end = () => { quit(); if (kept) mark(!kept.owner); kept = null; say('ended'); keep(); over = true; show(); tell(); };

  /** The socket closed, or does not answer. @param {Socket} ws @param {number} code */
  function lost(ws, code) {
    if (socket !== ws) return;
    cut();
    // No such list any more, or it was stopped. Too many devices (4429) or anything else: later.
    if (code === 4404 || code === 4410) return end();
    start('again', Math.min(MAX_WAIT, FIRST_WAIT * 2 ** attempt++) * (0.5 + random() / 2), () => { void connect(); });
    return show();
  }

  /** @param {Socket} ws @param {unknown} data */
  const hear = (ws, data) => {
    if (socket !== ws || !kept || !holding || typeof data !== 'string') return;
    if (data === 'pong') { pulse(); return halt('pong'); }
    let message;
    try { message = JSON.parse(data); } catch { return; }
    if (!record(message)) return;
    if (!follows()) return look();
    if (message.type === 'list') {
      // Nothing says whether the server got what was on its way when the last socket closed: what it says now is the answer.
      halt('pong');
      take(readShared(message.items, now()), readSharedStores(message.stores), false, true);
      ready = true; attempt = 0; blocked = '';
      start('beat', PING_MS, ping); flush();
    } else if (!ready) {
      return;
    } else if (message.type === 'changed') {
      const gone = Array.isArray(message.gone) ? message.gone.filter(id => typeof id === 'string') : [];
      const remote = applied(kept.base, [...gone.map(id => /** @type {const} */ ({ op: 'del', id })), ...readShared(message.items, now()).map(item => /** @type {const} */ ({ op: 'put', item }))]);
      const mine = flying !== null && message.n === flying;
      if (mine) { flying = null; halt('answer'); }
      take(remote, message.stores === undefined ? kept.stores : readSharedStores(message.stores), mine);
      // There may be room again, or a change of ours just went through.
      if (blocked !== 'full' || mine) blocked = '';
      // A search goes on: what it found since waits with what it finds next.
      if (session.running && !blocked) { group(); show(); } else flush();
      letGo();
    } else if (message.type === 'refused' && flying !== null && message.n === flying) {
      // Nothing of it was applied: it is still what differs from `base`, to send again when it can be.
      flying = null; halt('answer');
      const { sent = [], ...rest } = kept;
      kept = rest; keep();
      if (message.reason === 'full') {
        // The budget is one of a UTC day. Not all the devices at midnight sharp.
        blocked = 'full';
        start('day', DAY - now() % DAY + random() * 300_000, () => { if (blocked === 'full') { blocked = ''; flush(); } });
      } else if (message.reason === 'many') {
        // What the others said while it was on its way may have changed what there is to send: that is asked once more.
        if (JSON.stringify(fitting(pending())) === JSON.stringify(sent)) blocked = 'many';
      } else if (sent.length > 1) {
        // One bad article must not hold the others back: one by one, the server says which it is.
        single = true;
      } else {
        for (const change of sent) refused.set(about(change), JSON.stringify(change));
        tell();
      }
      flush();
      letGo();
    }
  };

  async function connect() {
    halt('again');
    if (!kept || !holding || socket || dialing) return;
    pulse();
    // Without network, the browser says when it is back.
    if (!page.online()) return show();
    if (!follows()) return look();
    const { key } = kept, mine = turn;
    dialing = true; show();
    /** @type {Socket | null} */
    let ws = null;
    try { ws = new Socket(await address(key)); } catch { /* Tried again later. */ }
    dialing = false;
    if (mine !== turn || kept?.key !== key || socket) { if (ws) silence(ws); void connect(); return; }
    if (!ws) { start('again', Math.min(MAX_WAIT, FIRST_WAIT * 2 ** attempt++) * (0.5 + random() / 2), () => { void connect(); }); show(); return; }
    const opened = socket = ws;
    opened.onopen = () => {
      try { opened.send(JSON.stringify({ type: 'hello', key })); } catch { lost(opened, 0); return; }
      start('pong', PONG_MS, () => lost(opened, 0));
    };
    // Whatever goes wrong while a message is worked out, the page does not stay as it is: it starts again from a new socket.
    opened.onmessage = ({ data }) => { try { hear(opened, data); } catch (error) { lost(opened, 0); reportError(error); } };
    opened.onclose = ({ code }) => lost(opened, code);
    // A socket that never opened closes without a word in some browsers.
    start('pong', PONG_MS + ANSWER_MS, () => lost(opened, 0));
    show();
  }

  /** This page is the one that writes for the browser. @returns {Promise<void>} Settles when it is not any more. */
  const hold = () => {
    holding = true;
    // What the page that wrote before last saved goes with the saved list; what this page remembers may be older.
    const last = session.saved === false ? null : saved();
    if (last && kept && last.key === kept.key) kept = last;
    seen = session.items; seenStores = session.stores; saying = '';
    void connect(); show();
    return new Promise(resolve => { release = resolve; });
  };
  /** Waits for the page that writes to be hidden or closed. Never more: two windows side by side would take it from each other. A hidden
   * page that searches waits too: it writes again if the page that was looked at goes away before the search ends. */
  function queue() {
    if (!kept || holding || away()) return;
    // Without locks, each page that may write does.
    if (!locks) { void hold(); return; }
    const mine = ++turn, { signal } = waiting = new AbortController();
    try { watched.raw = storage.getItem(SHARE_KEY); } catch { /* Looked at later. */ }
    watched.at = now(); start('watch', WATCH_MS, watch);
    locks.request(LOCK, { signal }, () => { if (mine !== turn || !kept || away()) return undefined; waiting = null; return hold(); })
      // Taken by a page that was seen after this one.
      .catch(() => { if (mine === turn && holding) { quit(); queue(); show(); } });
  }
  /** A page that is seen and waits looks whether the one that writes still does. A page may be put to sleep without being told hidden:
   * it then says nothing any more, or leaves what waits where it is. One that says why nothing leaves (no connection, no budget, the
   * breaker) is alive, and keeps its place. Not more than once in two minutes: two windows side by side never fight for it. */
  function watch() {
    if (!kept || holding || !waiting || page.hidden()) return;
    start('watch', WATCH_MS, watch);
    const today = now(), said = told();
    let raw = null;
    try { raw = storage.getItem(SHARE_KEY); } catch { return; }
    if (raw !== watched.raw) { kept = saved() ?? kept; watched.raw = raw; watched.at = today; }
    if (said.held || differing().length <= said.unsent) watched.at = today;
    const silent = said.state !== 'offline' && today - said.alive > DEAD_MS;
    if ((silent || today - watched.at > STUCK_MS) && today - watched.stole > 2 * MINUTE) { watched.stole = today; claim(); }
  }
  /** This page is seen: it takes the lock from whoever has it, since that one may be asleep and nothing would say so. */
  const claim = () => {
    if (!kept || holding || page.hidden()) return;
    if (!locks) { void hold(); return; }
    waiting?.abort(); waiting = null;
    const mine = ++turn;
    let had = false;
    locks.request(LOCK, { steal: true }, () => {
      if (mine !== turn || !kept || page.hidden()) return undefined;
      had = true;
      return hold();
    }).catch(error => {
      if (mine !== turn) return;
      // Taken in turn by a page seen later, perhaps before this one even had it: it waits. Any other error is locks that are forbidden
      // here, and each page that is seen connects.
      if (had) quit();
      if (had || error?.name === 'AbortError') queue(); else void hold();
      show();
    });
  };

  /** Another tab saved something about sharing: this one follows when the share is another, or none. */
  function look() {
    if (!follows()) {
      const was = kept;
      quit();
      // A page whose list could not be saved does not have the list that the other tab joined: it follows nothing any more.
      kept = session.saved === false ? null : saved();
      try { known = readKept(storage.getItem(SHARE_KEY), now())?.key ?? null; } catch { /* As it was. */ }
      over = !!was && !kept && told().state === 'ended';
      // The tab that joined or created it is the one that writes; this one waits for its turn.
      queue();
    }
    show(); tell();
  }

  /** One socket for one question. `then` is told the list once the key is accepted, and ends it or lets the server close.
   * @template T @param {string} key @param {(items: SharedItem[], ws: Socket, end: (answer: T) => void, stores: SharedStore[]) => void} then
   * @returns {Promise<T | 'gone' | 'offline' | 'full' | 'failed'>} `gone`: no such list, or it was stopped. */
  const once = (key, then) => new Promise(resolve => {
    if (!page.online()) { resolve('offline'); return; }
    void (async () => {
      /** @type {Socket} */
      let ws;
      try { ws = new Socket(await address(key)); } catch { resolve('failed'); return; }
      /** @param {T | 'gone' | 'offline' | 'full' | 'failed'} answer */
      const done = answer => { cancel(timer); silence(ws); resolve(answer); };
      const failed = () => done(page.online() ? 'failed' : 'offline');
      const timer = later(failed, PONG_MS);
      ws.onopen = () => { try { ws.send(JSON.stringify({ type: 'hello', key })); } catch { failed(); } };
      ws.onmessage = ({ data }) => {
        let message;
        try { message = JSON.parse(String(data)); } catch { return; }
        if (record(message) && message.type === 'refused') return done('full');
        if (record(message) && message.type === 'list') { try { then(readShared(message.items, now()), ws, done, readSharedStores(message.stores)); } catch { failed(); } }
      };
      ws.onclose = ({ code }) => (code === 4404 || code === 4410 ? done('gone') : failed());
    })();
  });

  /** The search of a hidden page ended: it lets go as any hidden page does, once what it found was sent and answered, or a little later. */
  const letGo = () => {
    if (!kept || !away()) return;
    if (holding) flush();
    if (!holding || flying === null) { quit(); show(); return; }
    if (timers.leave === undefined) start('leave', ANSWER_MS, () => { if (away()) { quit(); show(); } });
  };
  session.on(() => {
    const ended = searching && !session.running, begun = !searching && !!session.running;
    searching = !!session.running;
    // A search that starts on a hidden page: it writes when no page that is seen does.
    if (begun && kept && !holding && !waiting && page.hidden()) queue();
    if (ended && page.hidden()) { seen = session.items; seenStores = session.stores; letGo(); return; }
    if (session.items === seen && session.stores === seenStores && !ended) return;
    seen = session.items; seenStores = session.stores;
    // A page that does not write changes the saved list and stores: the one that writes sends them, and has to know that somebody asked.
    if (kept && !holding && now() - (page.touched?.() ?? 0) <= ASKED_MS) try { storage.setItem(TOUCH_KEY, String(now())); } catch { /* It counts as asked by nobody. */ }
    if (!kept || !holding) return;
    // The visitor may have made room.
    if (blocked === 'many') blocked = '';
    group();
    show();
  });
  page.listen(what => {
    if (what === 'storage') return look();
    if (!kept) return undefined;
    if (what === 'hidden') {
      // The computer that searches prices is often covered by another window, or left: it goes on as if it were seen until the search
      // ends. Otherwise the browser may put the page to sleep at any moment, and a page that sleeps must hold nothing: what waits leaves
      // now, the socket closes without waiting for the answer, which the next connection settles, and another page may write.
      if (session.running) { if (!holding && !waiting) queue(); return undefined; }
      if (holding) flush();
      quit(); show();
    } else if (what === 'offline') {
      // The browser says the network is gone: no answer will come on this socket, and the state says so at once.
      if (socket) lost(socket, 0);
    } else if (what === 'online') {
      if (holding && !socket) { attempt = 0; void connect(); }
    } else if (!page.hidden()) {
      // Seen again, or brought back as it was left: nothing says that the socket outlived it, nor that another page does not sleep on the lock.
      if (what === 'restored') { look(); quit(); }
      halt('leave');
      if (holding) { if (!socket) { attempt = 0; void connect(); } } else claim();
    }
    return undefined;
  });
  claim();
  show();

  return {
    get state() { return state; },
    /** Whether this device created the share: it is the only one that can stop it. */
    get mine() { return !!kept?.owner; },
    /** The address to send, or ''. Whoever has it reads and changes the list. */
    get link() { return kept ? `${page.origin}/#rejoindre=${kept.key}` : ''; },
    /** How many articles and stores were set aside before joining; null when nothing waits. @returns {Waiting | null} */
    get former() {
      const waits = apart();
      return waits && (waits.items.length || waits.stores?.length) ? { articles: waits.items.length, stores: waits.stores?.length ?? 0 } : null;
    },
    /** How many articles have a change that the server refuses: it is not sent again until that article changes. */
    get unsent() { return kept && !holding ? told().unsent : unsent(); },
    /** Called when one of the above changed. @param {() => void} listener @returns {() => void} Stops it. */
    on(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    /** Shares the present list: makes its key and its owner, and sends it. Nothing changes when a list is shared here already.
     * `unsaved`: this device keeps nothing, and could not stop the share later. @returns {Promise<'' | 'offline' | 'full' | 'failed' | 'unsaved'>} */
    async create() {
      if (kept) return '';
      try { if (session.saved === false) return 'unsaved'; storage.setItem(SHARE_KEY, ''); storage.removeItem(SHARE_KEY); } catch { return 'unsaved'; }
      if (!page.online()) return 'offline';
      const owner = base64url(bytes(24)), key = await keyOf(owner);
      // A list too long for one request: the rest goes as changes.
      const stores = shareStores(session.stores), items = fitting(shareItems(session.items, [], session.stores, now()));
      let status = 0;
      try { ({ status } = await ask(`${page.origin}/api/listes`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ owner, items, stores }) })); }
      catch { return page.online() ? 'failed' : 'offline'; }
      if (status !== 201) return status === 429 ? 'full' : 'failed';
      // Another tab joined or created one meanwhile: that one counts, this one expires by itself.
      if (kept || saved()) { look(); return ''; }
      over = false; kept = { v: 1, key, owner, base: items, stores }; keep();
      forget(); claim(); show(); tell();
      return '';
    },
    /** Whether a list exists, how many articles it has and the names of its stores, without joining it. @param {string} key
     * @returns {Promise<{articles: number, stores: string[]} | 'gone' | 'offline' | 'failed'>} */
    async peek(key) {
      if (!KEY.test(key)) return 'gone';
      const answer = await once(key, /** @type {(items: SharedItem[], ws: Socket, end: (answer: {articles: number, stores: string[]}) => void, stores: SharedStore[]) => void} */ (
        (items, _, end, stores) => end({ articles: items.length, stores: stores.map(({ name }) => name) })));
      return answer === 'full' ? 'failed' : answer;
    },
    /** Joins a list: the present one is set aside when it has articles, and the stores of this device when it has some, then both are
     * replaced by the shared ones. A list that has no stores takes those of this device. Nothing changes when the list is not there, or
     * is the one shared here already. @param {string} key @returns {Promise<'' | 'gone' | 'offline' | 'failed'>} */
    async join(key) {
      if (!KEY.test(key)) return 'gone';
      if (kept?.key === key) return '';
      const found = await once(key, /** @type {(items: SharedItem[], ws: Socket, end: (answer: {items: SharedItem[], stores: SharedStore[]}) => void, stores: SharedStore[]) => void} */ (
        (items, _, end, stores) => end({ items, stores })));
      if (typeof found === 'string') return found === 'full' ? 'failed' : found;
      if (kept?.key === key) return '';
      const mine = own(), waits = apart(), aside = waits?.stores?.length ? waits.stores : session.stores;
      try { if (mine.length || aside.length) storage.setItem(FORMER_KEY, JSON.stringify({ ...JSON.parse(writeItems(mine)), ...(aside.length && { stores: aside }) })); }
      catch { return 'failed'; }
      quit(); kept = null; keep();
      const stores = found.stores.length ? localStores(found.stores, session.stores) : session.stores, today = now();
      session.take(() => received([], { base: [], sent: [], remote: found.items, mine: false, stores, now: today }), stores === session.stores ? undefined : stores);
      mark(false);
      seen = session.items; seenStores = session.stores;
      over = false; kept = { v: 1, key, owner: null, base: found.items, stores: found.stores }; keep();
      forget(); claim(); show(); tell();
      return '';
    },
    /** How many articles and stores joining another list would set aside; null when none. @returns {Waiting | null} */
    get aside() {
      const articles = own().length, stores = ownStores().length;
      return articles || stores ? { articles, stores } : null;
    },
    /** Stops here only: the list stays as a copy, the others go on. */
    leave() {
      if (kept) mark(!kept.owner);
      quit(); kept = null; keep(); over = false; forget();
      show(); tell();
    },
    /** Stops for everybody. Only the device that created the share can. `full`: not today. @returns {Promise<'' | 'offline' | 'full' | 'failed'>} */
    async stop() {
      if (!kept?.owner) return 'failed';
      const { key, owner } = kept;
      const answer = await once(key, /** @type {(items: SharedItem[], ws: Socket, end: (answer: never) => void) => void} */ ((_, ws) => ws.send(JSON.stringify({ type: 'stop', owner }))));
      if (answer !== 'gone') return answer === 'offline' || answer === 'full' ? answer : 'failed';
      // The tab that holds the connection may have been told first, and have forgotten the share for all the tabs.
      if (!kept || kept.key === key) end();
      return '';
    },
    /** Brings back the list and the stores that were set aside, and forgets them. A share that goes on is left first, so that the
     * others keep theirs. Without stores set aside, those that are here stay. @returns {boolean} Whether something waited. */
    restore() {
      const waits = apart();
      if (!waits) return false;
      quit(); kept = null; keep(); over = false; forget();
      session.take(() => waits.items, waits.stores ?? undefined);
      mark(false);
      seen = session.items; seenStores = session.stores;
      try { storage.removeItem(FORMER_KEY); } catch { /* It stays, and can be brought back again. */ }
      show(); tell();
      return true;
    },
  };
}
