// @ts-check
/* The connection of a shared list. The local list stays what the screens show and change: this sends what changed in it and
 * puts in it what the others changed, beside it. What the server last said (`base`) and what was sent and not answered (`sent`)
 * are kept on the device, so that nothing changed here is forgotten before the server answered it, whatever closes meanwhile.
 * Every page that is seen has its own socket and depends on no other tab: one that the browser put to sleep holds nothing back.
 * The key of the list never goes in an address, a log or an error: the address of the socket holds its SHA-256. */
import { MAX_ITEMS, named, readItems, writeItems } from './items.js';
import { applied, changesOf, readChanges, readShared, received, shareItems } from './shared.js';
import { record } from './stores.js';

/** @typedef {import('./items.js').Item} Item */
/** @typedef {import('./shared.js').SharedItem} SharedItem */
/** @typedef {import('./shared.js').Change} Change */
/** What is needed of the session: the list, a way to change it from what is saved, whether the device keeps it, and a word after each change.
 * @typedef {{readonly items: readonly Item[], readonly saved?: boolean, change(change: (items: readonly Item[]) => readonly Item[]): readonly Item[], on(listener: () => void): () => void}} Lists */
/** `off`: not shared. `sending`: something changed here that the server did not answer yet. `offline`: no connection for now, it
 * comes back by itself. `full`: the budget of the day is used up, changes wait. `many`: more than 100 articles, some have to go.
 * `ended`: stopped or expired, the list stays here as a copy.
 * @typedef {'off' | 'connecting' | 'synced' | 'sending' | 'offline' | 'full' | 'many' | 'ended'} State */
/** @typedef {{send(data: string): void, close(code?: number): void, onopen: (() => void) | null, onmessage: ((event: {data: unknown}) => void) | null,
 *   onclose: ((event: {code: number}) => void) | null, onerror: (() => void) | null}} Socket */
/** What the page tells: it is seen again or hidden, the network is back or gone, the browser brought it back as it was left (`restored`),
 * another tab saved something about sharing.
 * @typedef {{online(): boolean, hidden(): boolean, origin: string, listen(listener: (what: 'visible' | 'hidden' | 'online' | 'offline' | 'restored' | 'storage') => void): void}} Page */
/** Everything that reaches outside, replaceable in tests. `random` spreads the delays,
 * `bytes` makes the owners, `key` a key from an owner, `id` the SHA-256 of a key.
 * @typedef {{WebSocket?: new (url: string) => Socket, fetch?: (url: string, init: {method: string, headers: Record<string, string>, body: string}) => Promise<{status: number}>,
 *   storage?: {getItem(key: string): string | null, setItem(key: string, value: string): void, removeItem(key: string): void},
 *   setTimeout?: (run: () => void, ms: number) => unknown, clearTimeout?: (timer: any) => void, now?: () => number, random?: () => number,
 *   bytes?: (count: number) => Uint8Array, key?: (owner: string) => Promise<string>, id?: (key: string) => Promise<string>, page?: Page}} Deps */
/** What is kept of a share. `owner` is only known by the device that created it. `sent`: the changes on their way when it was saved.
 * @typedef {{v: 1, key: string, owner: string | null, base: SharedItem[], sent?: Change[]}} Kept */
/** @typedef {ReturnType<typeof makeSharing>} Sharing */

/** Where the share is kept, the list that was there before joining one, and the articles of the copy that a share left here. */
export const SHARE_KEY = 'price-checker.partage', FORMER_KEY = SHARE_KEY + '.avant', COPY_KEY = SHARE_KEY + '.copie';
const KEY = /^[A-Za-z0-9_-]{32}$/;
/** Quick changes go together; a ping while the page is seen, and how long its answer, a hello's or a change's may take. */
const GROUP_MS = 300, PING_MS = 240_000, PONG_MS = 10_000, ANSWER_MS = 20_000;
/** A hidden page keeps its socket this long; seen again after longer than `AWAY_MS`, it takes a new one, sooner it pings and waits `SOON_MS`. */
const HIDDEN_MS = 60_000, AWAY_MS = 20_000, SOON_MS = 4000;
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
  return { v: 1, key: value.key, owner: typeof value.owner === 'string' && KEY.test(value.owner) ? value.owner : null, base: readShared(value.base, now), ...(sent.length && { sent }) };
}

/** The page and its browser, named this way so that this module is read the same where the types of a page are not known. */
const web = /** @type {any} */ (globalThis);

/** @returns {Page} */
function browserPage() {
  return {
    online: () => web.navigator.onLine !== false, hidden: () => web.document.hidden, origin: web.location.origin,
    listen(listener) {
      web.addEventListener('online', () => listener('online'));
      web.addEventListener('offline', () => listener('offline'));
      web.document.addEventListener('visibilitychange', () => listener(web.document.hidden ? 'hidden' : 'visible'));
      web.addEventListener('storage', (/** @type {{key: string | null}} */ { key }) => { if (key === null || key === SHARE_KEY || key === FORMER_KEY) listener('storage'); });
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
  const later = deps.setTimeout ?? ((run, ms) => setTimeout(run, ms)), cancel = deps.clearTimeout ?? (timer => clearTimeout(timer));
  const now = deps.now ?? Date.now, random = deps.random ?? Math.random;
  const bytes = deps.bytes ?? (count => crypto.getRandomValues(new Uint8Array(count))), idOf = deps.id ?? shareId, keyOf = deps.key ?? ownerKey;
  const page = deps.page ?? browserPage();
  /** @param {string} key */
  const address = async key => `${page.origin.replace(/^http/, 'ws')}/api/listes/${await idOf(key)}/direct`;

  /** @returns {Kept | null} */
  const saved = () => { try { return readKept(storage.getItem(SHARE_KEY), now()); } catch { return null; } };
  /** What this page knows of the share. While it is connected, `base` and `sent` are its own: every tab has its own socket. */
  let kept = saved();
  /** Never ahead of the list: what `base` has and the saved list has not would be taken for removed here, and removed for everybody. When the
   * browser refuses the list, the share lasts as long as the page too, or goes on from what was saved before. */
  const keep = () => { try { if (kept && session.saved === false) return; if (kept) storage.setItem(SHARE_KEY, JSON.stringify(kept)); else storage.removeItem(SHARE_KEY); } catch { /* It lasts as long as the page. */ } };
  /** Whether what is saved is still the share that this page follows. Another tab may have joined, left or brought back a list: the
   * saved list is then another one, and nothing of it may be taken for removed here, or it would be removed for everybody. */
  const follows = () => {
    if (session.saved === false) return true;
    try { const value = JSON.parse(storage.getItem(SHARE_KEY) ?? 'null'); return (record(value) ? value.key : null) === (kept?.key ?? null); } catch { return true; }
  };
  /** Whether the share was stopped or expired since the page is open. */
  let over = false;
  /** Grows each time the connection is given up: what was started before is then of no use. */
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
  /** Since when the page is hidden, and whether something of its own still waited to leave then. @type {number | null} */
  let hiddenAt = page.hidden() ? now() : null;
  let owed = false;
  /** Timers: the next try, the changes that wait to go together, the next ping, its answer or a hello's, the answer to a change, the next day,
   * the end of a socket that is not looked at.
   * @type {Record<'again' | 'group' | 'beat' | 'pong' | 'answer' | 'day' | 'sleep', unknown>} */
  const timers = { again: undefined, group: undefined, beat: undefined, pong: undefined, answer: undefined, day: undefined, sleep: undefined };
  /** @param {keyof typeof timers} name */
  const halt = name => { if (timers[name] !== undefined) cancel(timers[name]); timers[name] = undefined; };
  /** @param {keyof typeof timers} name @param {number} ms @param {() => void} run */
  const start = (name, ms, run) => { halt(name); timers[name] = later(() => { timers[name] = undefined; run(); }, ms); };
  /** The list as this module last saw it. */
  let seen = session.items;
  /** How many articles the list set aside has, for what is saved there. @type {{raw: string | null, count: number}} */
  let aside = { raw: null, count: 0 };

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
  /** Says where things are, when that changed. */
  const show = () => {
    /** @type {State} */
    const next = !kept ? (over ? 'ended' : 'off') : !ready ? (socket || dialing ? 'connecting' : 'offline')
      : blocked ? blocked : flying !== null || timers.group !== undefined ? 'sending' : 'synced';
    if (next !== state) { state = next; tell(); }
  };

  /** @param {Change} change The article it is about. */
  const about = change => (change.op === 'put' ? change.item.id : change.id);
  /** Everything that differs from what the server said. @returns {Change[]} */
  const differing = () => (kept ? changesOf(kept.base, shareItems(session.items, kept.base)) : []);
  /** What is still to send: not what the server refused alone, as long as it is the same. @returns {Change[]} */
  const pending = () => differing().filter(change => refused.get(about(change)) !== JSON.stringify(change));

  /** Puts in the local list what the server said, then remembers it: in this order, so that a page closed between the two only
   * sends again what the server already has. @param {SharedItem[]} remote The whole list. @param {boolean} mine @param {boolean} [answered] */
  const take = (remote, mine, answered = mine) => {
    if (!kept) return;
    const { base, sent = [] } = kept;
    session.change(items => received(items, { base, sent, remote, mine }));
    seen = session.items;
    const { sent: _, ...rest } = kept;
    kept = { ...rest, base: remote, ...(!answered && sent.length && { sent }) };
    keep();
  };

  /** Sends what changed here, unless a change is on its way already: its answer sends the rest. */
  const flush = () => {
    halt('group');
    if (!kept || !socket || !ready || flying !== null || blocked) return show();
    // A hidden page only sends what waited when it was hidden: what it learnt since comes from a tab that sends it itself.
    if (page.hidden() && !owed) return show();
    if (!follows()) return look();
    const all = pending(), changes = single ? all.slice(0, 1) : fitting(all);
    if (!changes.length) { single = false; owed = false; return show(); }
    flying = ++count;
    // Remembered before it leaves: after a reload, a field that went back to its former value meanwhile is still known as changed.
    kept = { ...kept, sent: changes }; keep();
    const ws = socket;
    try { ws.send(JSON.stringify({ type: 'change', n: flying, changes })); } catch { return lost(ws, 0); }
    start('answer', ANSWER_MS, () => lost(ws, 0));
    return show();
  };

  /** Asks the server whether the socket still lives. @param {number} [wait] How long its answer may take. */
  const ping = (wait = PONG_MS) => {
    halt('beat');
    const ws = socket;
    if (!ws || !ready || page.hidden()) return;
    try { ws.send('ping'); } catch { lost(ws, 0); return; }
    start('pong', wait, () => lost(ws, 0));
    start('beat', PING_MS, () => ping());
  };

  /** @param {Socket} ws */
  const silence = ws => { ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null; try { ws.close(); } catch { /* Closed already. */ } };
  /** Lets go of the socket, if there is one. What was on its way stays in `sent`: the next list is its answer. */
  const cut = () => {
    if (socket) silence(socket);
    socket = null; ready = false; flying = null;
    for (const name of /** @type {const} */ (['group', 'beat', 'pong', 'answer', 'day'])) halt(name);
    if (blocked !== 'full') blocked = '';
  };
  /** Gives the connection up, without forgetting the share. */
  const quit = () => {
    cut();
    for (const name of /** @type {const} */ (['again', 'sleep'])) halt(name);
    blocked = ''; attempt = 0; single = false; owed = false; turn++;
    refused.clear();
  };
  /** What the visitor has of their own, to set aside when another list is joined: nothing is lost. A copy that a share left here is not
   * theirs as long as they added nothing to it; what they added, or could not send to the list they follow, goes with the list that
   * waits already. @returns {readonly Item[]} */
  const own = () => {
    /** @type {readonly Item[]} */
    let waiting = [];
    /** @type {unknown} */
    let copy = null;
    try { waiting = readItems(storage.getItem(FORMER_KEY), now()) ?? []; copy = JSON.parse(storage.getItem(COPY_KEY) ?? 'null'); } catch { /* None can be read. */ }
    if (!waiting.length) return session.items;
    const others = new Set(kept ? kept.base.map(({ id }) => id) : Array.isArray(copy) ? copy : []);
    const added = session.items.filter(item => !others.has(item.id) && !named(waiting, item.name) && !waiting.some(({ id }) => id === item.id));
    return added.length ? [...waiting, ...added].slice(0, MAX_ITEMS) : waiting;
  };
  /** The list stays here: a copy, or the visitor's own. @param {boolean} copy */
  const mark = copy => { try { if (copy) storage.setItem(COPY_KEY, JSON.stringify(session.items.map(({ id }) => id))); else storage.removeItem(COPY_KEY); } catch { /* It is then taken for the visitor's own. */ } };
  /** The share is over for everybody: the list stays here, a copy unless this device shared it. */
  const end = () => { quit(); if (kept) mark(!kept.owner); kept = null; keep(); over = true; show(); tell(); };

  /** The socket closed, or does not answer. @param {Socket} ws @param {number} code */
  function lost(ws, code) {
    if (socket !== ws) return;
    cut();
    // No such list any more, or it was stopped. Too many devices (4429) or anything else: later.
    if (code === 4404 || code === 4410) return end();
    // A hidden page starts nothing: it connects when it is seen again.
    if (!page.hidden()) start('again', Math.min(MAX_WAIT, FIRST_WAIT * 2 ** attempt++) * (0.5 + random() / 2), () => { void connect(); });
    return show();
  }

  /** @param {Socket} ws @param {unknown} data */
  const hear = (ws, data) => {
    if (socket !== ws || !kept || typeof data !== 'string') return;
    if (data === 'pong') return halt('pong');
    let message;
    try { message = JSON.parse(data); } catch { return; }
    if (!record(message)) return;
    if (!follows()) return look();
    if (message.type === 'list') {
      // Nothing says whether the server got what was on its way when the last socket closed: what it says now is the answer.
      halt('pong');
      take(readShared(message.items, now()), false, true);
      ready = true; attempt = 0; blocked = '';
      // What changed while there was no socket is this device's own, also for a page that is hidden since.
      owed = true;
      start('beat', PING_MS, () => ping()); flush();
    } else if (!ready) {
      return;
    } else if (message.type === 'changed') {
      const gone = Array.isArray(message.gone) ? message.gone.filter(id => typeof id === 'string') : [];
      const remote = applied(kept.base, [...gone.map(id => /** @type {const} */ ({ op: 'del', id })), ...readShared(message.items, now()).map(item => /** @type {const} */ ({ op: 'put', item }))]);
      const mine = flying !== null && message.n === flying;
      if (mine) { flying = null; halt('answer'); }
      take(remote, mine);
      // There may be room again, or a change of ours just went through.
      if (blocked !== 'full' || mine) blocked = '';
      flush();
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
    }
  };

  async function connect() {
    halt('again');
    if (!kept || socket || dialing) return;
    // A hidden page starts nothing; without network, the browser says when it is back.
    if (page.hidden() || !page.online()) return show();
    if (!follows()) return look();
    // What the last connected tab saved goes with the saved list; what this page remembers from before its socket closed may be older,
    // and what the list got since would be taken for changed here.
    const last = session.saved === false ? null : saved();
    if (last) kept = { ...last, ...(!last.sent && kept.sent && { sent: kept.sent }) };
    seen = session.items;
    const { key } = kept, mine = turn;
    dialing = true; show();
    /** @type {Socket | null} */
    let ws = null;
    try { ws = new Socket(await address(key)); } catch { /* Tried again later. */ }
    dialing = false;
    if (mine !== turn || kept?.key !== key || socket || page.hidden()) { if (ws) silence(ws); void connect(); return; }
    if (!ws) { start('again', Math.min(MAX_WAIT, FIRST_WAIT * 2 ** attempt++) * (0.5 + random() / 2), () => { void connect(); }); show(); return; }
    const opened = socket = ws;
    opened.onopen = () => {
      try { opened.send(JSON.stringify({ type: 'hello', key })); } catch { lost(opened, 0); return; }
      start('pong', PONG_MS, () => lost(opened, 0));
    };
    opened.onmessage = ({ data }) => hear(opened, data);
    opened.onclose = ({ code }) => lost(opened, code);
    // A socket that never opened closes without a word in some browsers.
    start('pong', PONG_MS + ANSWER_MS, () => lost(opened, 0));
    show();
  }

  /** Another tab saved something about sharing: this one follows when the share is another, or none. */
  function look() {
    if (!follows()) {
      quit(); kept = saved(); over = false;
      if (kept) void connect();
    }
    show(); tell();
  }

  /** One socket for one question. `then` is told the list once the key is accepted, and ends it or lets the server close.
   * @template T @param {string} key @param {(items: SharedItem[], ws: Socket, end: (answer: T) => void) => void} then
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
        if (record(message) && message.type === 'list') { try { then(readShared(message.items, now()), ws, done); } catch { failed(); } }
      };
      ws.onclose = ({ code }) => (code === 4404 || code === 4410 ? done('gone') : failed());
    })();
  });

  session.on(() => {
    if (session.items === seen) return;
    seen = session.items;
    if (!kept) return;
    // The visitor may have made room.
    if (blocked === 'many') blocked = '';
    // Nobody changes a list on a hidden page: it comes from another tab, which sends it itself.
    if (page.hidden()) { owed = false; show(); return; }
    if (pending().length && timers.group === undefined && flying === null) start('group', GROUP_MS, flush);
    show();
  });
  page.listen(what => {
    if (what === 'storage') return look();
    if (what === 'hidden') {
      hiddenAt = now();
      if (!kept) return undefined;
      // The browser may put the page to sleep at any moment: what waits leaves now, and nothing new starts.
      owed = timers.group !== undefined || flying !== null;
      if (timers.group !== undefined) flush();
      halt('again');
      start('sleep', HIDDEN_MS, () => { cut(); show(); });
      return undefined;
    }
    // The browser says the network is gone: no answer will come on this socket, and the state says so at once.
    if (what === 'offline') { if (socket) lost(socket, 0); return undefined; }
    if (page.hidden()) return undefined;
    const away = hiddenAt === null ? 0 : now() - hiddenAt;
    hiddenAt = null; owed = false; halt('sleep');
    if (what === 'restored') look();
    if (!kept) return undefined;
    // Nothing says that the socket outlived a sleep: a new one costs less than a list that looks up to date and is not.
    if (what === 'restored' || away > AWAY_MS) cut();
    if (!socket) { attempt = 0; void connect(); } else { ping(SOON_MS); flush(); }
    return undefined;
  });
  if (kept) void connect();
  show();

  return {
    get state() { return state; },
    /** Whether this device created the share: it is the only one that can stop it. */
    get mine() { return !!kept?.owner; },
    /** The address to send, or ''. Whoever has it reads and changes the list. */
    get link() { return kept ? `${page.origin}/#rejoindre=${kept.key}` : ''; },
    /** How many articles the list set aside before joining has; 0 without one. */
    get former() {
      let raw = null;
      try { raw = storage.getItem(FORMER_KEY); } catch { /* None can be read. */ }
      if (raw !== aside.raw) aside = { raw, count: raw === null ? 0 : readItems(raw, now())?.length ?? 0 };
      return aside.count;
    },
    /** How many articles have a change that the server refuses: it is not sent again until that article changes. */
    get unsent() { return kept && refused.size ? differing().length - pending().length : 0; },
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
      const items = fitting(shareItems(session.items, []));
      let status = 0;
      try { ({ status } = await ask(`${page.origin}/api/listes`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ owner, items }) })); }
      catch { return page.online() ? 'failed' : 'offline'; }
      if (status !== 201) return status === 429 ? 'full' : 'failed';
      // Another tab joined or created one meanwhile: that one counts, this one expires by itself.
      if (kept || saved()) { look(); return ''; }
      over = false; kept = { v: 1, key, owner, base: items }; keep();
      void connect(); show(); tell();
      return '';
    },
    /** Whether a list exists and how many articles it has, without joining it. @param {string} key
     * @returns {Promise<number | 'gone' | 'offline' | 'failed'>} */
    async peek(key) {
      if (!KEY.test(key)) return 'gone';
      const answer = await once(key, /** @type {(items: SharedItem[], ws: Socket, end: (answer: number) => void) => void} */ ((items, _, end) => end(items.length)));
      return answer === 'full' ? 'failed' : answer;
    },
    /** Joins a list: the present one is set aside when it has articles, then replaced by the shared one. Nothing changes when
     * the list is not there, or is the one shared here already. @param {string} key @returns {Promise<'' | 'gone' | 'offline' | 'failed'>} */
    async join(key) {
      if (!KEY.test(key)) return 'gone';
      if (kept?.key === key) return '';
      const remote = await once(key, /** @type {(items: SharedItem[], ws: Socket, end: (answer: SharedItem[]) => void) => void} */ ((items, _, end) => end(items)));
      if (typeof remote === 'string') return remote === 'full' ? 'failed' : remote;
      if (kept?.key === key) return '';
      const mine = own();
      try { if (mine.length) storage.setItem(FORMER_KEY, writeItems(mine)); }
      catch { return 'failed'; }
      quit(); kept = null; keep();
      session.change(() => received([], { base: [], sent: [], remote, mine: false }));
      mark(false);
      seen = session.items;
      over = false; kept = { v: 1, key, owner: null, base: remote }; keep();
      void connect(); show(); tell();
      return '';
    },
    /** How many articles joining another list would set aside. */
    get aside() { return own().length; },
    /** Stops here only: the list stays as a copy, the others go on. */
    leave() {
      if (kept) mark(!kept.owner);
      quit(); kept = null; keep(); over = false;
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
    /** Brings back the list that was set aside, and forgets it. A share that goes on is left first, so that the others keep
     * their list. @returns {boolean} Whether there was one. */
    restore() {
      let raw = null;
      try { raw = storage.getItem(FORMER_KEY); } catch { /* None can be read. */ }
      const list = raw === null ? null : readItems(raw, now());
      if (!list) return false;
      quit(); kept = null; keep(); over = false;
      session.change(() => list);
      mark(false);
      seen = session.items;
      try { storage.removeItem(FORMER_KEY); } catch { /* It stays, and can be brought back again. */ }
      show(); tell();
      return true;
    },
  };
}
