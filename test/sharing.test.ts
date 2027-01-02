import { describe, expect, it, vi } from 'vitest';
import { ITEMS_KEY, addItem, choose, propose, readItems, removeItem, renameItem, setNeed, setTaken, writeItems } from '../public/app/items.js';
import type { Item } from '../public/app/items.js';
import type { Reference, SeenPrice } from '../public/app/selection.js';
import { applied, shareItems, shareStores } from '../public/app/shared.js';
import type { Change, SharedItem, SharedStore } from '../public/app/shared.js';
import { STORAGE_KEY, storeId, type Store } from '../public/app/stores.js';
import { FORMER_KEY, LOCK, SHARE_KEY, STATE_KEY, TOUCH_KEY, linkKey, makeSharing, shareId, ownerKey } from '../public/app/sharing.js';
import type { Deps, Sharing } from '../public/app/sharing.js';

type List = readonly Item[];
type Frame = string | { open: true } | { close: number };

const T0 = Date.parse('2026-12-25T15:00:00.000Z'), ORIGIN = 'https://courses.example';
const tick = async () => { for (let at = 0; at < 40; at++) await Promise.resolve(); };
/** Stands for the SHA-256 where the test does not wait for the real one: it does not hold the key either. */
/** Stands for the derivation of the key, one way as well for what these tests need. */
const keyFrom = (owner: string) => [...owner].reverse().join('');
const hash = (key: string) => { let h = 5381; for (const c of key) h = (Math.imul(h, 33) ^ c.charCodeAt(0)) >>> 0; return h.toString(16).padStart(8, '0').repeat(8); };
const shop = (brand: string, key: string, more: Partial<Store> = {}): Store => ({ key, brand, channel: 'drive', name: `Magasin ${key}`, address: '1 rue Exemple 75001 Paris', distance_km: 2.5, services: ['Drive'],
  identification: 'store_id', searched_from: '12 rue de chez moi 25000 Besançon', distance_origin: { label: 'Besançon', precision: 'city' }, ...more });
const u = shop('coursesu', 'u1'), inter = shop('intermarche', 'i1'), auchan = shop('auchan', 'x9');
const seen1 = (store: Store, value: number | null, at: string): SeenPrice => seen(store, value, at);
function seen(store: Store, value: number | null, at = '2026-12-25T09:00:00.000Z', more: Partial<SeenPrice> = {}): SeenPrice { return { store: storeId(store), name: store.name, channel: store.channel, area: '', catalogue: false, price: value, unit: '', at, ...more }; }
const reference = (id: string, more: Partial<Reference> = {}): Reference => ({ id, name: `Produit ${id}`, brand: 'Exemple', quantity: '470 g',
  prices: [{ store: '["coursesu","drive","u1"]', name: 'Magasin u1', channel: 'drive', area: '', catalogue: false, price: 1.25, unit: '', at: '2026-12-25T09:00:00.000Z' }], ...more });

/** One end of a socket, as the page sees it. What is sent waits in `up`, what the server says in `down`, until the test delivers it. */
class Wire {
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;
  onerror: (() => void) | null = null;
  up: string[] = [];
  down: Frame[] = [{ open: true }];
  state: 'opening' | 'open' | 'closed' = 'opening';
  accepted = false;
  /** How many messages the server got from it. */
  said = 0;
  /** Nothing goes through any more, and nothing says so. */
  frozen = false;
  /** The page does not handle what comes any more; what it sent before still arrives. */
  asleep = false;
  constructor(readonly url: string, readonly hub: Hub) { hub.wires.push(this); }
  get id() { return /\/api\/listes\/([0-9a-f]{64})\/direct$/.exec(this.url)?.[1] ?? ''; }
  send(data: string) { if (this.state !== 'open') throw new Error('not open'); this.up.push(data); }
  close() { if (this.state === 'closed') return; this.state = 'closed'; this.hub.left(this); }
}

/** A small model of the server: lists by id, what the contract says of each message, and nothing sent before the test says so. */
class Hub {
  lists = new Map<string, { items: SharedItem[], stores: SharedStore[], owner: string, sockets: Set<Wire> }>();
  wires: Wire[] = [];
  /** Delivers everything as soon as it can; otherwise the test chooses what goes first. */
  auto = true;
  full = false;
  /** The articles that the server finds invalid, by name. */
  invalid = new Set<string>();
  /** The server hears and says nothing. */
  deaf = false;
  /** Every `change` message it got, every address it was asked, and all that the pages sent as they sent it. */
  changes: Change[][] = [];
  said: string[] = [];
  urls: string[] = [];
  posts: { url: string, type: string | undefined, body: any }[] = [];
  status = 0;
  frames = 0;

  fetch = async (url: string, init: { method: string, headers: Record<string, string>, body: string }) => {
    this.urls.push(url);
    const body = JSON.parse(init.body);
    this.said.push(init.body);
    this.posts.push({ url, type: init.headers['content-type'], body });
    if (this.status) return { status: this.status };
    if (this.full) return { status: 429 };
    if (body.key !== undefined) return { status: 400 };
    if (this.lists.has(hash(keyFrom(body.owner)))) return { status: 409 };
    this.lists.set(hash(keyFrom(body.owner)), { items: body.items, stores: body.stores ?? [], owner: body.owner, sockets: new Set() });
    return { status: 201 };
  };
  left(wire: Wire) { for (const list of this.lists.values()) list.sockets.delete(wire); }
  shut(wire: Wire, code: number) { this.left(wire); wire.accepted = false; wire.down.push({ close: code }); }
  /** What may be delivered now: per socket and direction, in the order it was said. */
  waiting(): [Wire, 'up' | 'down'][] {
    if (this.deaf) return [];
    // What a page sent before it closed its socket still arrives.
    return this.wires.filter(wire => !wire.frozen).flatMap(wire => [...(wire.up.length ? [[wire, 'up'] as [Wire, 'up']] : []), ...(wire.down.length && !wire.asleep && wire.state !== 'closed' ? [[wire, 'down'] as [Wire, 'down']] : [])]);
  }
  deliver(wire: Wire, way: 'up' | 'down') {
    if (way === 'down') {
      const frame = wire.down.shift()!;
      if (typeof frame === 'string') wire.onmessage?.({ data: frame });
      else if ('open' in frame) { wire.state = 'open'; wire.onopen?.(); }
      else { wire.state = 'closed'; wire.onclose?.({ code: frame.close }); }
      return;
    }
    const data = wire.up.shift()!;
    this.frames++; wire.said++; this.said.push(data);
    if (data === 'ping') { wire.down.push('pong'); return; }
    const message = JSON.parse(data), list = this.lists.get(wire.id);
    if (!wire.accepted) {
      if (message.type !== 'hello' || !list || hash(message.key) !== wire.id) { this.shut(wire, 4404); return; }
      wire.accepted = true; list.sockets.add(wire);
      wire.down.push(JSON.stringify({ type: 'list', items: list.items, stores: list.stores }));
    } else if (!list) {
      this.shut(wire, 4410);
    } else if (message.type === 'stop') {
      if (message.owner !== list.owner) return;
      this.lists.delete(wire.id);
      for (const other of [...list.sockets]) this.shut(other, 4410);
    } else if (message.type === 'change') {
      this.changes.push(message.changes);
      const bad = (change: Change) => this.invalid.has(change.op === 'put' ? change.item.name : change.op === 'set' ? change.fields.name ?? '' : '');
      if (message.changes.some(bad)) { wire.down.push(JSON.stringify({ type: 'refused', n: message.n, reason: 'invalid' })); return; }
      // As the server does: products sent as an array, by a page of the first version, are a choice that keeps the prices known.
      const known = (id: string, pick: string) => { const had = list.items.find(item => item.id === id)?.picks; return (had && !Array.isArray(had) ? had.list.find(one => one.id === pick)?.prices : undefined) ?? []; };
      const today = (id: string, picks: unknown) => (Array.isArray(picks) ? { chosen: true, list: picks.map(pick => ({ ...pick, prices: known(id, pick.id) })) } : picks);
      const changes: Change[] = message.changes.map((change: any) => (change.op === 'put' ? { ...change, item: { ...change.item, picks: today(change.item.id, change.item.picks) } }
        : change.op === 'set' && 'picks' in change.fields ? { ...change, fields: { ...change.fields, picks: today(change.id, change.fields.picks) } } : change));
      const after = applied(list.items, changes), stores = changes.reduce((last, change) => (change.op === 'stores' ? change.stores : last), list.stores);
      if (this.full || after.length > 100 || stores.length > 20) { wire.down.push(JSON.stringify({ type: 'refused', n: message.n, reason: this.full ? 'full' : stores.length > 20 ? 'invalid' : 'many' })); return; }
      const ids = [...new Set(changes.flatMap(change => (change.op === 'put' ? [change.item.id] : change.op === 'stores' ? [] : [change.id])))];
      const altered = ids.filter(id => JSON.stringify(list.items.find(item => item.id === id)) !== JSON.stringify(after.find(item => item.id === id)));
      const moved = JSON.stringify(stores) !== JSON.stringify(list.stores);
      list.items = after; list.stores = stores;
      const items = after.filter(({ id }) => altered.includes(id)), gone = altered.filter(id => !after.some(item => item.id === id));
      for (const other of list.sockets) {
        if (other === wire) other.down.push(JSON.stringify({ type: 'changed', items, gone, ...(moved && { stores }), n: message.n }));
        else if (altered.length || moved) other.down.push(JSON.stringify({ type: 'changed', items, gone, ...(moved && { stores }) }));
      }
    }
  }
  /** The only list there is, for tests that make one. */
  get only() { return [...this.lists.values()][0]!; }
  get open() { return this.wires.filter(wire => wire.state !== 'closed'); }
}

/** `navigator.locks` for the tabs of one browser: one holder, a queue, `steal` and a signal. */
class FakeLocks {
  held: { tab: object, reject: (error: unknown) => void } | null = null;
  queue: { tab: object, grant: () => void }[] = [];
  request(tab: object, options: { steal?: boolean, signal?: AbortSignal }, callback: (lock: unknown) => unknown) {
    return new Promise((resolve, reject) => {
      const grant = () => {
        const me = { tab, reject };
        this.held = me;
        const free = () => { if (this.held === me) { this.held = null; this.queue.shift()?.grant(); } };
        // Taken away before its turn came: it was told so already, and is never called.
        Promise.resolve().then(() => (this.held === me ? callback({ name: LOCK }) : undefined)).then(value => { free(); resolve(value); }, error => { free(); reject(error); });
      };
      if (options.steal) { const old = this.held; this.held = null; old?.reject(new DOMException('stolen', 'AbortError')); grant(); }
      else if (!this.held) grant();
      else {
        const entry = { tab, grant };
        this.queue.push(entry);
        options.signal?.addEventListener('abort', () => { if (this.queue.includes(entry)) { this.queue = this.queue.filter(other => other !== entry); reject(new DOMException('aborted', 'AbortError')); } });
      }
    });
  }
  closed(tab: object) {
    this.queue = this.queue.filter(entry => entry.tab !== tab);
    if (this.held?.tab === tab) { this.held = null; this.queue.shift()?.grant(); }
  }
}

function world() {
  const hub = new Hub();
  let now = T0, ids = 0;
  let timers: { at: number, id: number, run: () => void }[] = [];
  /** What the tabs of a browser tell each other, a moment later as a browser does. */
  const events: (() => void)[] = [];
  /** Lets everything that is ready happen. */
  const settle = async () => {
    for (;;) {
      await tick();
      const event = events.shift();
      if (event) { event(); continue; }
      const [next] = hub.auto ? hub.waiting() : [];
      if (!next) return;
      hub.deliver(...next);
    }
  };
  const advance = async (ms: number) => {
    const until = now + ms;
    for (;;) {
      await settle();
      const due = timers.filter(timer => timer.at <= until).sort((a, b) => a.at - b.at || a.id - b.id)[0];
      if (!due) break;
      now = Math.max(now, due.at);
      timers = timers.filter(timer => timer !== due);
      due.run();
    }
    now = until;
    await settle();
  };

  /** One browser on one device: a storage, locks unless it has none, and tabs. */
  function browser({ locks = true, forbidden = false, random = () => 0.5 }: { locks?: boolean, forbidden?: boolean, random?: () => number } = {}) {
    const data = new Map<string, string>(), manager = locks ? new FakeLocks() : null;
    /** Every write, in order. */
    const writes: string[] = [];
    const tabs: { me: object & { alive: boolean, asleep: boolean, deaf: boolean }, heard(key: string): void }[] = [];
    function open({ hidden = false, online = true }: { hidden?: boolean, online?: boolean } = {}) {
      const me = { alive: true, asleep: false, hidden, online, full: false, touched: 0, deaf: false, broken: false };
      const wires: Wire[] = [];
      let page: (what: 'visible' | 'hidden' | 'online' | 'offline' | 'restored' | 'storage') => void = () => {};
      const told = (key: string) => { for (const other of tabs) if (other.me !== me) events.push(() => { if (other.me.alive && !other.me.asleep && !other.me.deaf) other.heard(key); }); };
      const storage = {
        getItem: (key: string) => data.get(key) ?? null,
        setItem: (key: string, value: string) => { writes.push(key); if (data.get(key) === value) return; data.set(key, value); told(key); },
        removeItem: (key: string) => { if (!data.has(key)) return; writes.push(`-${key}`); data.delete(key); told(key); },
      };
      /** What the module needs of the session, on the storage of this browser, as items-store.js does it. */
      const read = (): List => readItems(data.get(ITEMS_KEY) ?? null, now) ?? [];
      const shops = (): readonly Store[] => JSON.parse(data.get(STORAGE_KEY) ?? '[]');
      let items = read(), saved = true, stores = shops(), running = false;
      const listeners = new Set<() => void>();
      const tell = () => queueMicrotask(() => { if (me.alive && !me.asleep) for (const listener of [...listeners]) listener(); });
      const session = {
        get items() { return items; }, get saved() { return saved; }, get stores() { return stores; }, get running() { return running; },
        /** What the others changed: here nothing is ever proposed because it came. */
        take(change: (items: List) => List, next?: readonly Store[]) {
          if (next) { stores = next; storage.setItem(STORAGE_KEY, JSON.stringify(next)); }
          return session.change(change);
        },
        change(change: (items: List) => List) {
          if (me.broken) { me.broken = false; throw new Error('the list could not be worked out'); }
          const before = saved ? read() : items, after = change(before);
          // Full: what is shown is not what the device keeps, until it accepts again.
          saved = !me.full;
          if (saved && after !== before) storage.setItem(ITEMS_KEY, writeItems(after));
          items = after; tell();
          return items;
        },
        on(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
      };
      const tabSocket = class extends Wire { constructor(url: string) { super(url, hub); hub.urls.push(url); wires.push(this); } };
      const deps: Deps = {
        WebSocket: tabSocket,
        fetch: (url, init) => (me.online ? hub.fetch(url, init) : Promise.reject(new TypeError('Failed to fetch'))),
        storage, locks: manager && { request: (_name, options, callback) => (forbidden ? Promise.reject(new DOMException('locks are forbidden here', 'SecurityError')) : manager.request(me, options, callback)) },
        setTimeout: (run, ms) => { const id = ++ids; timers.push({ at: now + ms, id, run: () => { if (me.alive && !me.asleep) run(); } }); return id; },
        clearTimeout: id => { timers = timers.filter(timer => timer.id !== id); },
        now: () => now, random, bytes: count => Uint8Array.from({ length: count }, () => Math.floor(Math.random() * 256)), key: async owner => keyFrom(owner), id: async key => hash(key),
        page: { online: () => me.online, hidden: () => me.hidden, touched: () => me.touched, origin: ORIGIN, listen: listener => { page = listener; } },
      };
      const sharing: Sharing = makeSharing(session, deps);
      const tab = {
        me, session, sharing, wires,
        get items() { return session.items; },
        get names() { return session.items.map(item => item.name); },
        /** A person changes the list on this page. */
        edit: (change: (items: List) => List) => { me.touched = now; return session.change(change); },
        add: (id: string, name: string) => tab.edit(all => addItem(all, id, name)),
        /** The page changes the list by itself: nobody pressed anything. */
        alone: (change: (items: List) => List) => session.change(change),
        heard(key: string) { if (key === ITEMS_KEY) { items = read(); tell(); } else if (key === STORAGE_KEY) { stores = shops(); tell(); } else page('storage'); },
        get stores() { return session.stores; },
        /** The visitor chooses other stores. */
        choose(next: readonly Store[]) { me.touched = now; stores = next; storage.setItem(STORAGE_KEY, JSON.stringify(next)); tell(); },
        /** A search of prices starts on this page, or ends. */
        search(on: boolean) { running = on; tell(); },
        show() { me.hidden = false; if (me.alive) page('visible'); },
        hide() { me.hidden = true; page('hidden'); },
        /** The browser shows again a page that it kept as it was. */
        restored() { me.hidden = false; page('restored'); },
        /** The browser puts the tab to sleep for ever, without a word: no event, no timer, no message handled; for the server its socket is still open. */
        sleep() { me.asleep = true; for (const wire of wires) wire.asleep = true; },
        /** The browser says the network is gone; the socket itself says nothing yet. */
        offline() { me.online = false; for (const wire of wires) wire.up = []; page('offline'); },
        back() { me.online = true; page('online'); },
        /** The connection drops: the page is told. */
        cut(code = 1006) { for (const wire of wires) if (wire.state !== 'closed') { hub.left(wire); wire.accepted = false; wire.state = 'closed'; wire.up = []; wire.down = []; wire.onclose?.({ code }); } },
        /** The connection is dead and nothing says so. */
        freeze() { for (const wire of wires) if (wire.state !== 'closed') { wire.frozen = true; hub.left(wire); } },
        /** The tab is closed, or reloaded: nothing of it runs any more. */
        close() { me.alive = false; for (const wire of wires) if (wire.state !== 'closed') { wire.state = 'closed'; hub.left(wire); } manager?.closed(me); },
        get live() { return wires.filter(wire => wire.state !== 'closed'); },
      };
      tabs.push(tab);
      return tab;
    }
    return { open, data, writes, manager, kept: () => JSON.parse(data.get(SHARE_KEY) ?? 'null') as { v: 1, key: string, owner: string | null, base: SharedItem[], stores: SharedStore[], sent?: Change[] } | null,
      saved: () => readItems(data.get(ITEMS_KEY) ?? null, now) ?? [] };
  }
  /** Lets things happen until this is answered. */
  const wait = async <T>(asked: Promise<T>): Promise<T> => {
    let done = false;
    void asked.finally(() => { done = true; });
    for (let at = 0; at < 100 && !done; at++) await settle();
    return asked;
  };
  return { hub, browser, settle, advance, wait, get now() { return now; }, get timers() { return timers; } };
}

/** Two devices on one list that the first created, both up to date. */
async function pair(names: string[] = ['Lait', 'Pain']) {
  const w = world(), one = w.browser(), two = w.browser();
  const a = one.open(), b = two.open();
  names.forEach((name, at) => a.add(`a${at}`, name));
  expect(await a.sharing.create()).toBe('');
  await w.settle();
  const key = linkKey(new URL(a.sharing.link).hash);
  expect(await w.wait(b.sharing.join(key))).toBe('');
  await w.settle();
  w.hub.changes = [];
  return { w, one, two, a, b, key };
}
const sharedNames = (w: ReturnType<typeof world>) => w.hub.only.items.map(item => item.name);

/** What the server counts of an article: not what is asked of its products. */
const weigh = (one: object | undefined) => JSON.stringify({ ...one, rules: undefined }).length;

describe('sharing a list', () => {
  it('creates it: a key made from the owner, that is not sent, the list sent once, then the connection', async () => {
    const w = world(), one = w.browser(), a = one.open();
    a.add('a0', 'Lait'); a.add('a1', 'Pain');
    expect([a.sharing.state, a.sharing.mine, a.sharing.link, a.sharing.former]).toEqual(['off', false, '', null]);
    const states: string[] = [];
    a.sharing.on(() => states.push(a.sharing.state));
    expect(await a.sharing.create()).toBe('');
    await w.settle();
    const [post] = w.hub.posts, kept = one.kept()!;
    expect(post!.url).toBe(`${ORIGIN}/api/listes`);
    expect(post!.type).toBe('application/json');
    expect(Object.keys(post!.body).sort()).toEqual(['items', 'owner', 'stores']);
    expect(post!.body.owner).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(post!.body.items).toEqual(shareItems(a.items, []));
    expect(kept).toEqual({ v: 1, key: keyFrom(post!.body.owner), owner: post!.body.owner, base: post!.body.items, stores: [] });
    expect([a.sharing.state, a.sharing.mine, a.sharing.link]).toEqual(['synced', true, `${ORIGIN}/#rejoindre=${kept.key}`]);
    expect(linkKey(new URL(a.sharing.link).hash)).toBe(kept.key);
    expect(states).toContain('connecting');
    expect(states.at(-1)).toBe('synced');
    // Nothing more to say, and a second call makes no second list.
    expect(await a.sharing.create()).toBe('');
    await w.advance(5000);
    expect([w.hub.posts.length, w.hub.changes.length, a.live.length]).toEqual([1, 0, 1]);
  });
  it('says why it could not: no network, the budget of the day, anything else', async () => {
    const w = world(), one = w.browser(), a = one.open();
    a.add('a0', 'Lait');
    a.me.online = false;
    expect(await a.sharing.create()).toBe('offline');
    a.me.online = true; w.hub.full = true;
    expect(await a.sharing.create()).toBe('full');
    w.hub.full = false; w.hub.status = 500;
    expect(await a.sharing.create()).toBe('failed');
    w.hub.status = 413;
    expect(await a.sharing.create()).toBe('failed');
    await w.settle();
    expect([a.sharing.state, a.sharing.link, one.kept(), w.hub.wires.length]).toEqual(['off', '', null, 0]);
  });
  it('never puts the key or the owner in an address: the socket is named by the SHA-256 of the key', async () => {
    const { w, a, b, one, key } = await pair();
    b.add('b0', 'Riz');
    await w.advance(1000);
    expect(await w.wait(a.sharing.peek(key))).toEqual({ articles: 3, stores: [] });
    expect(await w.wait(a.sharing.stop())).toBe('');
    await w.settle();
    const { owner } = w.hub.posts[0]!.body;
    expect(w.hub.urls.length).toBeGreaterThan(4);
    for (const url of w.hub.urls) { expect(url).not.toContain(key); expect(url).not.toContain(owner); expect(url).not.toContain('rejoindre'); }
    expect(w.hub.urls.filter(url => url.startsWith('wss://'))).toEqual(w.hub.urls.slice(1));
    expect(w.hub.urls[1]).toBe(`wss://courses.example/api/listes/${hash(key)}/direct`);
    expect(one.kept()).toBeNull();
    // The real name: lowercase hex SHA-256 of the text of the key.
    expect(await shareId('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(linkKey(`#rejoindre=${key}`)).toBe(key);
    for (const not of ['', '#rejoindre=', `#rejoindre=${key}x`, `#autre=${key}`, `#rejoindre=${key.slice(1)}`]) expect(linkKey(not)).toBe('');
  });
  it('sends a list too long for one request in several times', async () => {
    const w = world(), one = w.browser(), two = w.browser(), a = one.open(), b = two.open();
    const picks = Array.from({ length: 10 }, (_, at) => reference(`ean:${at}`, { name: 'n'.repeat(200), brand: 'b'.repeat(100), quantity: 'q'.repeat(100) }));
    a.edit(() => Array.from({ length: 100 }, (_, at) => ({ id: `i${at}`, name: `Article ${at} ${'x'.repeat(60)}`, words: ['w'.repeat(100), 'v'.repeat(100), 'u'.repeat(100)], references: picks, chosen: true })));
    expect(await a.sharing.create()).toBe('');
    expect(JSON.stringify(w.hub.posts[0]!.body).length).toBeLessThan(200_000);
    expect(w.hub.posts[0]!.body.items.length).toBeLessThan(100);
    await w.advance(2000);
    expect(w.hub.only.items).toHaveLength(100);
    expect(w.hub.changes.length).toBeGreaterThan(1);
    for (const changes of w.hub.changes) expect(JSON.stringify({ type: 'change', n: 1, changes }).length).toBeLessThan(200_000);
    expect(a.sharing.state).toBe('synced');
    expect(await w.wait(b.sharing.join(one.kept()!.key))).toBe('');
    expect(b.items).toHaveLength(100);
  });
});

describe('looking at a list without joining it', () => {
  it('says how many articles it has, and closes', async () => {
    const { w, a, key } = await pair(['Lait', 'Pain', 'Riz']);
    const c = w.browser().open();
    c.add('c0', 'Sel');
    expect(await w.wait(c.sharing.peek(key))).toEqual({ articles: 3, stores: [] });
    await w.settle();
    expect([c.sharing.state, c.names, c.live.length, c.sharing.former]).toEqual(['off', ['Sel'], 0, null]);
    expect(w.hub.only.sockets.size).toBe(2);
    expect(a.sharing.state).toBe('synced');
  });
  it('says when there is none, without telling a wrong key from a list that is gone', async () => {
    const { w, key } = await pair();
    const c = w.browser().open();
    expect(await w.wait(c.sharing.peek(key.slice(0, 31) + (key.endsWith('A') ? 'B' : 'A')))).toBe('gone');
    const sockets = w.hub.wires.length;
    for (const not of ['', 'court', key + 'A', key.slice(0, 31) + '!']) expect(await w.wait(c.sharing.peek(not))).toBe('gone');
    expect(w.hub.wires.length).toBe(sockets);
  });
  it('says when it could not know', async () => {
    const { w, key } = await pair();
    const c = w.browser().open();
    c.me.online = false;
    expect(await w.wait(c.sharing.peek(key))).toBe('offline');
    c.me.online = true; w.hub.deaf = true;
    const asked = c.sharing.peek(key);
    await w.advance(9000);
    expect(c.live.length).toBe(1);
    await w.advance(1000);
    expect(await asked).toBe('failed');
    expect(c.live.length).toBe(0);
  });
});

describe('joining a list', () => {
  it('sets the present list aside, replaces it by the shared one, and brings it back when asked', async () => {
    const w = world(), one = w.browser(), two = w.browser(), a = one.open(), b = two.open();
    a.add('a0', 'Lait'); a.add('a1', 'Pain');
    b.add('b0', 'Sel'); b.add('b1', 'Poivre'); b.add('b2', 'Riz');
    await a.sharing.create();
    const key = one.kept()!.key;
    expect(await w.wait(b.sharing.join(key))).toBe('');
    await w.settle();
    expect([b.names, b.sharing.state, b.sharing.mine, b.sharing.former, b.sharing.link]).toEqual([['Lait', 'Pain'], 'synced', false, { articles: 3, stores: 0 }, a.sharing.link]);
    expect(two.kept()).toEqual({ v: 1, key, owner: null, base: w.hub.only.items, stores: [] });
    expect(readItems(two.data.get(FORMER_KEY)!, w.now)!.map(item => item.name)).toEqual(['Sel', 'Poivre', 'Riz']);
    // The list set aside is written before the list is replaced, and the share after.
    const from = two.writes.indexOf(FORMER_KEY);
    expect(two.writes.slice(from, from + 3)).toEqual([FORMER_KEY, ITEMS_KEY, SHARE_KEY]);
    // Joining it again changes nothing, and opens nothing.
    const sockets = w.hub.wires.length;
    expect(await w.wait(b.sharing.join(key))).toBe('');
    expect([w.hub.wires.length, b.sharing.former]).toEqual([sockets, { articles: 3, stores: 0 }]);
    // Bringing the former list back leaves the share: the others keep their list.
    expect(b.sharing.restore()).toBe(true);
    await w.advance(1000);
    expect([b.names, b.sharing.state, b.sharing.former, two.kept(), two.data.has(FORMER_KEY)]).toEqual([['Sel', 'Poivre', 'Riz'], 'off', null, null, false]);
    expect([sharedNames(w), a.names, w.hub.changes.length]).toEqual([['Lait', 'Pain'], ['Lait', 'Pain'], 0]);
    expect(b.sharing.restore()).toBe(false);
  });
  it('sets nothing aside when there is nothing, and keeps the oldest list set aside', async () => {
    const { w, a, key } = await pair();
    const three = w.browser(), c = three.open();
    expect(await w.wait(c.sharing.join(key))).toBe('');
    expect([c.sharing.former, three.data.has(FORMER_KEY)]).toEqual([null, false]);
    c.sharing.leave();
    expect(c.names).toEqual(['Lait', 'Pain']);
    // A device with its own list joins one, leaves it, joins another: its own list is the one that waits.
    const four = w.browser(), d = four.open(), other = w.browser().open();
    d.add('d0', 'Le mien');
    other.add('o0', 'Autre liste');
    await other.sharing.create();
    await w.wait(d.sharing.join(key));
    await w.wait(d.sharing.join(linkKey(new URL(other.sharing.link).hash)));
    await w.settle();
    expect([d.names, d.sharing.former, d.sharing.link]).toEqual([['Autre liste'], { articles: 1, stores: 0 }, other.sharing.link]);
    expect(d.sharing.restore()).toBe(true);
    expect(d.names).toEqual(['Le mien']);
    expect(a.names).toEqual(['Lait', 'Pain']);
  });
  it('loses nothing of their own when an older list waits already: what was added to the copy goes with it', async () => {
    const { w, a, key } = await pair();
    const three = w.browser(), c = three.open();
    c.add('c0', 'Ancienne');
    await w.wait(c.sharing.join(key));
    c.sharing.leave();
    // Weeks later, the copy has become the list of this device.
    c.add('c1', 'Gâteau');
    await w.wait(a.sharing.stop());
    a.add('a9', 'Nouveau');
    expect(await w.wait(a.sharing.create())).toBe('');
    await w.settle();
    expect(await w.wait(c.sharing.join(linkKey(new URL(a.sharing.link).hash)))).toBe('');
    expect(c.sharing.restore()).toBe(true);
    expect(c.names).toEqual(['Ancienne', 'Gâteau']);
  });
  it('takes the list that this device shared for its own, whatever it was before, and what it could not send', async () => {
    const { w, a, key } = await pair();
    const three = w.browser(), c = three.open();
    c.add('c0', 'Le mien');
    await w.wait(c.sharing.join(key));
    c.sharing.leave();
    c.add('c1', 'Avant');
    expect(await w.wait(c.sharing.create())).toBe('');
    await w.settle();
    c.add('c2', 'Pendant');
    await w.advance(1000);
    await w.wait(c.sharing.stop());
    c.add('c3', 'Après');
    expect(await w.wait(c.sharing.join(key))).toBe('');
    await w.advance(1000);
    // Added to the list that is followed, without network, then another one is joined.
    c.cut(); c.hide();
    c.add('c4', 'Pas envoyé');
    const other = w.browser().open();
    other.add('o0', 'Autre liste');
    expect(await w.wait(other.sharing.create())).toBe('');
    expect(await w.wait(c.sharing.join(linkKey(new URL(other.sharing.link).hash)))).toBe('');
    expect(c.sharing.restore()).toBe(true);
    expect(c.names).toEqual(['Le mien', 'Lait', 'Pain', 'Avant', 'Pendant', 'Après', 'Pas envoyé']);
    expect(a.names).toEqual(['Lait', 'Pain']);
  });
  it('keeps the list set aside when the owner stops, then sends another link', async () => {
    const { w, a, key } = await pair();
    const three = w.browser(), c = three.open();
    c.add('c0', 'Le mien');
    await w.wait(c.sharing.join(key));
    await w.settle();
    await w.wait(a.sharing.stop());
    await w.advance(1000);
    expect([c.sharing.state, c.names, c.sharing.former, c.sharing.aside]).toEqual(['ended', ['Lait', 'Pain'], { articles: 1, stores: 0 }, { articles: 1, stores: 0 }]);
    // Ticked or taken out since: still nothing of their own.
    c.edit(all => removeItem(all, all[0]!.id));
    await w.wait(a.sharing.create());
    await w.settle();
    expect(await w.wait(c.sharing.join(linkKey(new URL(a.sharing.link).hash)))).toBe('');
    expect(c.names).toEqual(['Lait', 'Pain']);
    expect(c.sharing.restore()).toBe(true);
    expect(c.names).toEqual(['Le mien']);
  });
  it('changes nothing when the list is not there, or cannot be reached', async () => {
    const { w, key } = await pair();
    const three = w.browser(), c = three.open();
    c.add('c0', 'Sel');
    expect(await w.wait(c.sharing.join('A'.repeat(32)))).toBe('gone');
    expect(await w.wait(c.sharing.join('pas une clé'))).toBe('gone');
    c.me.online = false;
    expect(await w.wait(c.sharing.join(key))).toBe('offline');
    await w.settle();
    expect([c.names, c.sharing.state, c.sharing.former, three.kept()]).toEqual([['Sel'], 'off', null, null]);
  });
});

describe('two devices on one list', () => {
  it('tells the other what changed, quick changes together, and then says nothing', async () => {
    const { w, a, b } = await pair();
    const states: string[] = [];
    a.sharing.on(() => states.push(a.sharing.state));
    a.add('a2', 'Riz');
    await w.advance(100);
    a.edit(all => setNeed(all, 'a0', { amount: 2, unit: 'pack' }));
    a.edit(all => setTaken(all, new Set(['a1']), true, w.now));
    await w.advance(150);
    expect([w.hub.changes.length, a.sharing.state, b.names]).toEqual([0, 'sending', ['Lait', 'Pain']]);
    await w.advance(100);
    expect(w.hub.changes).toHaveLength(1);
    expect(w.hub.changes[0]!.map(change => change.op)).toEqual(['set', 'set', 'put']);
    expect(b.items).toEqual(a.items);
    expect(b.items[1]!.taken).toBeTruthy();
    expect([a.sharing.state, b.sharing.state]).toEqual(['synced', 'synced']);
    expect(states).toEqual(['sending', 'synced']);
    await w.advance(40_000);
    expect(w.hub.changes).toHaveLength(1);
  });
  it('sends one change at a time: the next waits for the answer, and holds everything since', async () => {
    const { w, a, b } = await pair();
    w.hub.auto = false;
    a.add('a2', 'Riz');
    await w.advance(300);
    const [wire] = a.live;
    expect(wire!.up).toHaveLength(1);
    a.add('a3', 'Sel');
    await w.advance(2000);
    a.add('a4', 'Beurre');
    await w.advance(2000);
    expect([wire!.up.length, a.sharing.state]).toEqual([1, 'sending']);
    w.hub.auto = true;
    await w.advance(0);
    expect(w.hub.changes.map(changes => changes.length)).toEqual([1, 2]);
    expect([a.sharing.state, b.names]).toEqual(['synced', ['Lait', 'Pain', 'Riz', 'Sel', 'Beurre']]);
  });
  it('takes the last change of a field, keeps both changes of two fields, and lets a removal win', async () => {
    const { w, a, b } = await pair(['Lait', 'Pain', 'Riz']);
    w.hub.auto = false;
    a.edit(all => renameItem(all, 'a0', 'Lait entier'));
    b.edit(all => renameItem(all, 'a0', 'Lait bio'));
    a.edit(all => setNeed(all, 'a1', { amount: 2, unit: 'pack' }));
    b.edit(all => setTaken(all, new Set(['a1']), true, w.now));
    a.edit(all => removeItem(all, 'a2'));
    b.edit(all => renameItem(all, 'a2', 'Riz rond'));
    await w.advance(300);
    // The server hears the first device, then the second.
    w.hub.deliver(a.live[0]!, 'up'); w.hub.deliver(b.live[0]!, 'up');
    w.hub.auto = true;
    await w.advance(1000);
    expect(a.items).toEqual(b.items);
    expect(a.items).toMatchObject([{ id: 'a0', name: 'Lait bio' }, { id: 'a1', need: { amount: 2, unit: 'pack' }, taken: expect.any(String) }]);
    expect(a.items).toHaveLength(2);
    expect(sharedNames(w)).toEqual(['Lait bio', 'Pain']);
  });
  it('saves the articles before what the server said, so that a page closed between the two only repeats', async () => {
    const { w, two, a } = await pair();
    two.writes.length = 0;
    a.add('a2', 'Riz');
    await w.advance(1000);
    expect(two.writes).toEqual([ITEMS_KEY, SHARE_KEY]);
    expect(two.kept()!.base).toEqual(w.hub.only.items);
  });
});

/** Two devices on one list, with the same two stores: the first chose them, the second got them by joining. */
async function shops(names: string[] = ['Lait', 'Pain']) {
  const w = world(), one = w.browser(), two = w.browser();
  const a = one.open(), b = two.open();
  a.choose([u, inter]);
  names.forEach((name, at) => a.add(`a${at}`, name));
  expect(await a.sharing.create()).toBe('');
  await w.settle();
  const key = linkKey(new URL(a.sharing.link).hash);
  expect(await w.wait(b.sharing.join(key))).toBe('');
  await w.settle();
  w.hub.changes = [];
  return { w, one, two, a, b, key };
}
/** What must never leave a device: where its stores were looked for from, how far that is, what they offer. */
const PRIVATE = /searched_from|distance|chez moi|Besançon|25000|2\.5|services|Drive"/;

describe('the stores of a shared list', () => {
  it('are those of the device that shares it; the one that joins sets its own aside, and gets them back', async () => {
    const w = world(), one = w.browser(), two = w.browser(), a = one.open(), b = two.open();
    a.choose([u, inter]); a.add('a0', 'Lait');
    b.choose([auchan]);
    expect([a.sharing.aside, b.sharing.aside, b.sharing.former]).toEqual([{ articles: 1, stores: 2 }, { articles: 0, stores: 1 }, null]);
    expect(await a.sharing.create()).toBe('');
    await w.settle();
    expect(w.hub.posts[0]!.body.stores).toEqual(shareStores([u, inter]));
    expect(one.kept()!.stores).toEqual(shareStores([u, inter]));
    const key = one.kept()!.key;
    expect(await w.wait(b.sharing.peek(key))).toEqual({ articles: 1, stores: ['Magasin u1', 'Magasin i1'] });
    expect(b.stores).toEqual([auchan]);
    expect(await w.wait(b.sharing.join(key))).toBe('');
    await w.settle();
    expect(b.stores.map(storeId)).toEqual([u, inter].map(storeId));
    expect(b.stores[0]).toMatchObject({ name: 'Magasin u1', searched_from: '', distance_km: null, services: [] });
    expect([b.sharing.former, b.sharing.state, two.kept()!.stores, w.hub.changes.length]).toEqual([{ articles: 0, stores: 1 }, 'synced', shareStores([u, inter]), 0]);
    expect(JSON.parse(two.data.get(FORMER_KEY)!)).toEqual({ v: 1, items: [], stores: [auchan] });
    // The device that shared them keeps what it alone knows of them.
    expect(a.stores).toEqual([u, inter]);
    // Whoever changes them changes them for everybody, as a whole and in that order.
    b.choose([b.stores[1]!, auchan]);
    await w.advance(400);
    expect([a.stores.map(storeId), w.hub.only.stores]).toEqual([[inter, auchan].map(storeId), shareStores([inter, auchan])]);
    expect(a.stores[0]).toBe(inter);
    a.choose([u]);
    await w.advance(400);
    expect([b.stores.map(storeId), a.sharing.state, b.sharing.state, w.hub.changes.length]).toEqual([[storeId(u)], 'synced', 'synced', 2]);
    // Its own come back with what it knew of them, and the share is left.
    expect(b.sharing.restore()).toBe(true);
    await w.settle();
    expect([b.stores, b.names, b.sharing.former, b.sharing.state, a.stores.map(storeId)]).toEqual([[auchan], [], null, 'off', [storeId(u)]]);
    for (const text of w.hub.said) expect(text).not.toMatch(PRIVATE);
    expect(w.hub.said.join('')).toContain('Magasin u1');
  });
  it('become those of the first device that has some when the list never had any, stay those of a copy, and stay none once somebody emptied them', async () => {
    const { w, a, b, two } = await pair();
    const c = w.browser().open();
    c.choose([u]); c.add('c0', 'Le mien');
    expect(await w.wait(c.sharing.join(two.kept()!.key))).toBe('');
    await w.advance(400);
    expect([c.stores, a.stores.map(storeId), b.stores.map(storeId), w.hub.only.stores]).toEqual([[u], [storeId(u)], [storeId(u)], shareStores([u])]);
    expect(c.sharing.former).toEqual({ articles: 1, stores: 1 });
    // Left: the copy keeps the articles and the stores; the list set aside still waits, with its stores.
    b.sharing.leave();
    a.choose([]);
    await w.advance(400);
    expect([b.stores.map(storeId), b.names, b.sharing.state]).toEqual([[storeId(u)], ['Lait', 'Pain'], 'off']);
    // Emptied by somebody: nobody gives the list its stores back by itself, a page that is reloaded neither.
    expect([w.hub.only.stores, a.stores, c.stores, c.sharing.state]).toEqual([[], [], [], 'synced']);
    c.close();
    const again = [...w.hub.only.sockets].length;
    await w.advance(600_000);
    expect([w.hub.only.stores, again]).toEqual([[], 1]);
    // Until somebody chooses some again.
    a.choose([inter]);
    await w.advance(400);
    expect(w.hub.only.stores).toEqual(shareStores([inter]));
  });
  it('are not set aside twice: those that wait already are the visitor\'s own', async () => {
    const { w, key } = await shops();
    const other = w.browser().open(), c = w.browser().open();
    other.choose([auchan]); other.add('o0', 'Autre liste');
    await other.sharing.create();
    c.choose([inter]); c.add('c0', 'Le mien');
    await w.wait(c.sharing.join(key));
    expect(c.sharing.aside).toEqual({ articles: 1, stores: 0 });
    await w.wait(c.sharing.join(linkKey(new URL(other.sharing.link).hash)));
    await w.settle();
    expect([c.stores.map(storeId), c.sharing.former]).toEqual([[storeId(auchan)], { articles: 1, stores: 1 }]);
    expect(c.sharing.restore()).toBe(true);
    expect([c.stores, c.names]).toEqual([[inter], ['Le mien']]);
  });
});

describe('the products and the prices of a shared list', () => {
  it('gives the others what one device found: its proposals, its choices, and the last price of each shared store', async () => {
    const { w, a, b } = await shops();
    b.edit(all => choose(all, 'a1', [reference('ean:9', { numbers: ['auchan:77'], prices: [seen(auchan, 3)] })]));
    await w.advance(400);
    // A search on the first device: a proposal for one article, prices for the product of the other, also in a store that is not shared.
    a.edit(all => propose(all, 'a0', [reference('ean:1', { prices: [seen(u, 1.25, undefined, { unit: '2 € / L', url: 'https://www.coursesu.com/p/1' }), seen(inter, null), seen(auchan, 9)] }), reference('ean:2', { prices: [] })]));
    a.edit(all => all.map(item => (item.id === 'a1' ? { ...item, references: item.references.map(each => ({ ...each, prices: [seen(u, 2), seen(auchan, 8)] })) } : item)));
    await w.advance(400);
    expect(b.items[0]).toEqual({ id: 'a0', name: 'Lait', words: [], chosen: false, references: [
      { id: 'ean:1', name: 'Produit ean:1', brand: 'Exemple', quantity: '470 g', prices: [seen(u, 1.25, undefined, { unit: '2 € / L', url: 'https://www.coursesu.com/p/1' }), seen(inter, null, undefined, { name: 'Magasin i1' })] },
      { id: 'ean:2', name: 'Produit ean:2', brand: 'Exemple', quantity: '470 g', prices: [] }] });
    // What the second device alone knew of its product stays: the price of its other store, the numbers of the retailer.
    expect(b.items[1]!.references).toEqual([reference('ean:9', { numbers: ['auchan:77'], prices: [seen(auchan, 3), seen(u, 2)] })]);
    expect(a.items[1]!.references[0]!.prices).toEqual([seen(u, 2), seen(auchan, 8)]);
    expect(w.hub.said.join('')).not.toMatch(/auchan|numbers/);
    for (const text of w.hub.said) expect(text).not.toMatch(PRIVATE);
    // A later price wins, an older one does not, whoever read it.
    b.edit(all => all.map(item => (item.id === 'a1' ? { ...item, references: item.references.map(each => ({ ...each, prices: [seen(u, 2.2, '2026-12-25T12:00:00.000Z'), seen(inter, 4, '2026-12-24T09:00:00.000Z')] })) } : item)));
    a.edit(all => all.map(item => (item.id === 'a1' ? { ...item, references: item.references.map(each => ({ ...each, prices: [...each.prices, seen(inter, 5, '2026-12-25T10:00:00.000Z')] })) } : item)));
    await w.advance(1000);
    const prices = (tab: typeof a) => tab.items[1]!.references[0]!.prices.filter(each => each.store !== storeId(auchan)).map(each => [each.store, each.price]).sort();
    expect(prices(a)).toEqual([[storeId(u), 2.2], [storeId(inter), 5]].sort());
    expect(prices(b)).toEqual(prices(a));
    expect([a.sharing.state, b.sharing.state]).toEqual(['synced', 'synced']);
    const said = w.hub.changes.length;
    await w.advance(200_000);
    expect(w.hub.changes.length).toBe(said);
  });
  it('sends what a search finds every 5 s at most, and once more when it ends', async () => {
    const { w, a, b } = await shops();
    a.edit(all => choose(all, 'a0', [reference('ean:1', { prices: [] })]));
    await w.advance(400);
    expect(w.hub.changes).toHaveLength(1);
    a.search(true);
    const read = (value: number) => a.edit(all => all.map(item => (item.id === 'a0' ? { ...item, references: item.references.map(each => ({ ...each, prices: [seen(u, value, new Date(w.now).toISOString())] })) } : item)));
    for (let at = 1; at <= 12; at++) { read(at); await w.advance(1000); }
    // Twelve prices in twelve seconds: sent after 5 s and after 10 s.
    expect([w.hub.changes.length, b.items[0]!.references[0]!.prices[0]!.price]).toEqual([3, 10]);
    read(13);
    await w.advance(100);
    a.search(false);
    await w.advance(350);
    expect([w.hub.changes.length, b.items[0]!.references[0]!.prices[0]!.price, a.sharing.state]).toEqual([4, 13, 'synced']);
    // Without a search, a change waits 300 ms as before.
    read(14);
    await w.advance(350);
    expect(w.hub.changes).toHaveLength(5);
  });
  describe('a page that searches while it is hidden', () => {
    type Tab = Awaited<ReturnType<typeof shops>>['a'];
    const read = (tab: Tab, value: number, now: number) => tab.alone(all => all.map(item => (item.id === 'a0' ? { ...item, references: item.references.map(each => ({ ...each, prices: [seen(u, value, new Date(now).toISOString())] })) } : item)));
    const price = (tab: Tab) => tab.items[0]!.references[0]!.prices[0]?.price;
    const searching = async () => {
      const all = await shops();
      all.a.edit(list => choose(list, 'a0', [reference('ean:1', { prices: [] })]));
      await all.w.advance(400);
      all.w.hub.changes = [];
      all.a.search(true);
      return all;
    };
    it('keeps its connection and goes on sending every 5 s, then lets go once the search ended and what it found was answered', async () => {
      const { w, one, a, b } = await searching();
      const [wire] = a.live;
      a.hide();
      for (let at = 1; at <= 12; at++) { read(a, at, w.now); await w.advance(1000); }
      expect([a.live[0], w.hub.changes.length, price(b), a.sharing.state]).toEqual([wire, 2, 10, 'sending']);
      // What the others change still comes to it.
      b.add('b0', 'Riz');
      await w.advance(400);
      expect(a.names).toContain('Riz');
      read(a, 13, w.now);
      a.search(false);
      await w.settle();
      // The last prices left at once, were answered, and the page holds nothing any more.
      expect([price(b), a.live.length, w.hub.only.sockets.size, one.kept()!.sent]).toEqual([13, 0, 1, undefined]);
      b.add('b1', 'Sel');
      await w.advance(60_000);
      expect([a.names.includes('Sel'), a.live.length]).toEqual([false, 0]);
      a.show();
      await w.settle();
      expect([a.names.includes('Sel'), a.sharing.state]).toEqual([true, 'synced']);
    });
    it('lets go 20 s after the search ended at most, when the server does not answer what it found', async () => {
      const { w, one, a } = await searching();
      a.hide();
      read(a, 2, w.now);
      await w.advance(1000);
      w.hub.deaf = true;
      a.search(false);
      await w.advance(19_000);
      expect([a.live.length, one.kept()!.sent?.length]).toEqual([1, 1]);
      await w.advance(1000);
      expect(a.live.length).toBe(0);
      // Nothing starts again from it: it is hidden, and searches nothing.
      await w.advance(600_000);
      expect([a.live.length, w.hub.wires.filter(wire => a.wires.includes(wire)).length]).toEqual([0, 1]);
      w.hub.deaf = false;
      a.show();
      await w.advance(400);
      expect([a.sharing.state, w.hub.only.items[0]!.picks!.list[0]!.prices[0]!.price]).toEqual(['synced', 2]);
    });
    it('gives the lock to a page of the browser that becomes seen, waits behind it, and writes again when that page goes away before the end', async () => {
      const { w, one, a, b } = await searching();
      a.hide();
      read(a, 2, w.now);
      await w.advance(6000);
      const second = one.open();
      await w.settle();
      expect([a.live.length, second.live.length, w.hub.only.sockets.size, price(b)]).toEqual([0, 1, 2, 2]);
      // What it finds meanwhile leaves through the saved list, by the page that is seen.
      read(a, 3, w.now);
      await w.advance(400);
      expect([price(b), price(second)]).toEqual([3, 3]);
      // That page is hidden in turn: the one that searches writes again, still hidden.
      second.hide();
      await w.settle();
      expect([a.live.length, second.live.length, w.hub.only.sockets.size]).toEqual([1, 0, 2]);
      read(a, 4, w.now);
      await w.advance(5000);
      expect(price(b)).toBe(4);
      // Seen again before the end, the other page takes it back; the search ends, and the hidden page waits for nothing any more.
      second.show();
      await w.settle();
      read(a, 5, w.now);
      a.search(false);
      await w.advance(400);
      expect([price(b), a.live.length, second.live.length]).toEqual([5, 0, 1]);
      second.close();
      await w.advance(60_000);
      expect([a.live.length, w.hub.only.sockets.size]).toEqual([0, 1]);
    });
    it('connects again while the search lasts, when it lost its connection or never had one', async () => {
      const { w, one, a, b } = await searching();
      a.hide();
      const sockets = a.wires.length;
      a.cut();
      read(a, 2, w.now);
      await w.advance(600);
      expect([a.wires.length, a.sharing.state]).toEqual([sockets, 'offline']);
      await w.advance(400);
      expect([a.wires.length, a.sharing.state, price(b)]).toEqual([sockets + 1, 'synced', 2]);
      a.search(false);
      await w.settle();
      expect(a.live.length).toBe(0);
      // A page that was hidden before it searched: it connects when the search starts, if no page that is seen writes.
      a.search(true);
      await w.settle();
      expect([a.live.length, a.sharing.state]).toEqual([1, 'synced']);
      read(a, 3, w.now);
      await w.advance(5000);
      expect(price(b)).toBe(3);
      a.search(false);
      await w.settle();
      const second = one.open();
      await w.settle();
      a.search(true);
      await w.settle();
      // A page that is seen writes: the search of the hidden one goes through it.
      expect([a.live.length, second.live.length]).toEqual([0, 1]);
      read(a, 4, w.now);
      await w.advance(400);
      expect(price(b)).toBe(4);
      a.search(false);
      await w.advance(60_000);
      expect([a.live.length, second.live.length]).toEqual([0, 1]);
    });
    it('sends from the page that writes what a page that does not found or chose', async () => {
      const { w, one, a, b } = await searching();
      a.search(false);
      const second = one.open();
      await w.settle();
      read(a, 4, w.now);
      a.choose([a.stores[1]!, a.stores[0]!]);
      await w.advance(400);
      expect([a.live.length, price(b), b.stores.map(storeId), w.hub.only.stores]).toEqual([0, 4, [inter, u].map(storeId), shareStores([inter, u])]);
      expect(second.sharing.state).toBe('synced');
    });
  });
  it('never lets what a device proposes while it searches replace a choice made by somebody at the same time', async () => {
    for (const first of ['choice', 'proposal'] as const) {
      const { w, a, b } = await shops();
      w.hub.auto = false;
      a.edit(all => propose(all, 'a0', [reference('ean:1'), reference('ean:2')]));
      b.edit(all => choose(all, 'a0', [reference('ean:9', { prices: [] })]));
      await w.advance(300);
      // Both are on their way: the server hears one, then the other.
      for (const tab of first === 'choice' ? [b, a] : [a, b]) w.hub.deliver(tab.live[0]!, 'up');
      w.hub.auto = true;
      await w.advance(2000);
      for (const tab of [a, b]) expect(tab.items[0], first).toMatchObject({ chosen: true, references: [{ id: 'ean:9' }] });
      expect(w.hub.only.items[0]!.picks, first).toMatchObject({ chosen: true, list: [{ id: 'ean:9' }] });
      expect([a.sharing.state, b.sharing.state]).toEqual(['synced', 'synced']);
      // A proposal made before anybody chose is followed by the one that searches later.
      const c = await shops();
      c.a.edit(all => propose(all, 'a0', [reference('ean:1')]));
      await c.w.advance(400);
      c.b.edit(all => propose(all, 'a0', [reference('ean:2')]));
      await c.w.advance(400);
      expect([c.a.items[0]!.references.map(each => each.id), c.a.items[0]!.chosen]).toEqual([['ean:2'], false]);
    }
  });
  it('makes every device leave out the same prices of an article too long, and say nothing more', async () => {
    const stores = Array.from({ length: 20 }, (_, at) => shop('coursesu', `magasin-${String(at).padStart(2, '0')}`));
    const { w, a, b } = await shops();
    a.choose(stores);
    await w.advance(400);
    const read = (tab: typeof a, from: number, minutes: number) => tab.edit(all => choose(all, 'a0', Array.from({ length: 10 }, (_, nth) => reference(`ean:${nth}`, {
      prices: stores.slice(from).map((store, at) => seen(store, 1 + nth, new Date(w.now - (minutes + nth * 20 + at) * 60_000).toISOString(), { url: `https://www.coursesu.com/p/${'x'.repeat(60)}-${nth}-${at}` })) }))));
    read(a, 0, 500); read(b, 8, 0);
    await w.advance(3000);
    const [long] = w.hub.only.items;
    expect(weigh(long)).toBeLessThanOrEqual(12_000);
    expect(long!.picks!.list).toHaveLength(10);
    expect(long!.picks!.list.flatMap(each => each.prices).length).toBeGreaterThan(20);
    for (const tab of [a, b]) expect(shareItems(tab.items, w.hub.only.items, tab.stores, w.now)).toEqual(w.hub.only.items);
    // Each device still has more than what fits, and says so to nobody.
    expect(a.items[0]!.references.flatMap(each => each.prices).length).toBeGreaterThan(long!.picks!.list.flatMap(each => each.prices).length);
    const said = w.hub.changes.length;
    await w.advance(200_000);
    expect([w.hub.changes.length, a.sharing.state, b.sharing.state]).toEqual([said, 'synced', 'synced']);
  });
});

describe('a page of the first version of the site', () => {
  /** What that page sends: products as an array, never a store, never a price. */
  const former = async (w: ReturnType<typeof world>, key: string) => {
    const wire = new Wire(`wss://courses.example/api/listes/${hash(key)}/direct`, w.hub), heard: any[] = [];
    wire.onmessage = ({ data }) => { if (data !== 'pong') heard.push(JSON.parse(String(data))); };
    wire.onopen = () => wire.send(JSON.stringify({ type: 'hello', key }));
    await w.settle();
    let n = 0;
    return { heard, change: async (changes: unknown[]) => { wire.send(JSON.stringify({ type: 'change', n: ++n, changes })); await w.settle(); } };
  };
  const old = (id: string) => ({ id, name: `Produit ${id}`, brand: 'Exemple', quantity: '470 g' });
  it('shares a list with a page of today: its choices are followed, and keep the prices that the list had', async () => {
    const { w, a, b, key } = await shops();
    a.edit(all => choose(all, 'a0', [reference('ean:1'), reference('ean:2')]));
    await w.advance(400);
    const page = await former(w, key);
    expect(page.heard[0]).toMatchObject({ type: 'list', stores: shareStores([u, inter]) });
    await page.change([{ op: 'set', id: 'a0', fields: { picks: [old('ean:2'), old('ean:3')] } }, { op: 'put', item: { id: 'v1', pos: 9, name: 'Riz', words: [], need: null, picks: [old('ean:7')], taken: null } },
      { op: 'set', id: 'a1', fields: { taken: new Date(w.now).toISOString() } }]);
    await w.advance(400);
    for (const tab of [a, b]) {
      expect(tab.items.map(item => [item.name, item.chosen, item.references.map(each => each.id), !!item.taken])).toEqual([['Lait', true, ['ean:2', 'ean:3'], false], ['Pain', false, [], true], ['Riz', true, ['ean:7'], false]]);
      expect(tab.items[0]!.references[0]!.prices).toHaveLength(1);
      expect(tab.sharing.state).toBe('synced');
    }
    expect(w.hub.only.items[0]!.picks).toMatchObject({ chosen: true, list: [{ id: 'ean:2', prices: [{ price: 1.25 }] }, { id: 'ean:3', prices: [] }] });
    // Nothing is answered to it that it did not cause.
    expect(w.hub.changes.filter(changes => JSON.stringify(changes).includes('ean:7'))).toHaveLength(1);
    const said = w.hub.changes.length;
    await w.advance(100_000);
    expect(w.hub.changes.length).toBe(said);
  });
  it('made a list that a page of today joins: no stores, products without prices; it gets those of this device', async () => {
    const w = world(), key = 'K'.repeat(32);
    w.hub.lists.set(hash(key), { owner: 'O'.repeat(32), sockets: new Set(), stores: [],
      items: [{ id: 'x0', pos: 0, name: 'Lait', words: ['lait entier'], need: null, picks: [old('ean:1')], taken: null }, { id: 'x1', pos: 1, name: 'Pain', words: [], need: null, picks: null, taken: null }] as any });
    const a = w.browser().open();
    a.choose([u]);
    expect(await w.wait(a.sharing.peek(key))).toEqual({ articles: 2, stores: [] });
    expect(await w.wait(a.sharing.join(key))).toBe('');
    await w.advance(400);
    expect(a.items[0]).toMatchObject({ name: 'Lait', chosen: true, references: [{ id: 'ean:1', prices: [] }] });
    expect([a.stores, w.hub.only.stores, a.sharing.state]).toEqual([[u], shareStores([u]), 'synced']);
    // Nothing of the articles was written again: it knows no price yet.
    expect(w.hub.changes).toEqual([[{ op: 'stores', stores: shareStores([u]) }]]);
    expect(Array.isArray(w.hub.only.items[0]!.picks)).toBe(true);
    a.edit(all => all.map(item => (item.id === 'x0' ? { ...item, references: item.references.map(each => ({ ...each, prices: [seen(u, 1.5)] })) } : item)));
    await w.advance(400);
    expect(w.hub.only.items[0]!.picks).toEqual({ chosen: true, list: [{ ...old('ean:1'), prices: [{ store: storeId(u), price: 1.5, unit: '', at: '2026-12-25T09:00:00.000Z' }] }] });
    for (const text of w.hub.said) expect(text).not.toMatch(PRIVATE);
  });
});

describe('nothing changed here is forgotten before the server answered', () => {
  it('across a connection lost before the server heard', async () => {
    const { w, one, a, b } = await pair();
    w.hub.auto = false;
    a.add('a2', 'Riz');
    await w.advance(300);
    expect(one.kept()!.sent).toHaveLength(1);
    a.cut();
    w.hub.auto = true;
    await w.advance(5000);
    expect([sharedNames(w), b.names, a.sharing.state, w.hub.changes.length]).toEqual([['Lait', 'Pain', 'Riz'], ['Lait', 'Pain', 'Riz'], 'synced', 1]);
    expect(one.kept()!.sent).toBeUndefined();
  });
  it('across a connection lost after the server heard, without sending it twice', async () => {
    const { w, a, b } = await pair();
    w.hub.auto = false;
    a.add('a2', 'Riz');
    a.edit(all => renameItem(all, 'a0', 'Lait entier'));
    await w.advance(300);
    w.hub.deliver(a.live[0]!, 'up');
    a.cut();
    w.hub.auto = true;
    await w.advance(5000);
    expect([sharedNames(w), a.names, b.names, w.hub.changes.length]).toEqual([['Lait entier', 'Pain', 'Riz'], ['Lait entier', 'Pain', 'Riz'], ['Lait entier', 'Pain', 'Riz'], 1]);
  });
  it('across a change made while another is on its way, also back to the former value', async () => {
    const { w, a, b } = await pair();
    w.hub.auto = false;
    a.edit(all => renameItem(all, 'a0', 'Lait entier'));
    await w.advance(300);
    a.edit(all => renameItem(all, 'a0', 'Lait'));
    a.edit(all => setNeed(all, 'a1', { amount: 4, unit: 'pack' }));
    w.hub.auto = true;
    await w.advance(1000);
    expect(w.hub.changes).toEqual([[{ op: 'set', id: 'a0', fields: { name: 'Lait entier' } }], [{ op: 'set', id: 'a0', fields: { name: 'Lait' } }, { op: 'set', id: 'a1', fields: { need: { amount: 4, unit: 'pack' } } }]]);
    expect(a.items).toEqual(b.items);
    expect(a.items).toMatchObject([{ name: 'Lait' }, { need: { amount: 4, unit: 'pack' } }]);
  });
  it('across a reload while it is on its way, when the visitor went back to the former value meanwhile', async () => {
    const { w, one, a, b } = await pair();
    w.hub.auto = false;
    a.edit(all => renameItem(all, 'a0', 'Lait entier'));
    await w.advance(300);
    a.edit(all => renameItem(all, 'a0', 'Lait'));
    // The server hears it, the page is reloaded before the answer.
    w.hub.deliver(a.live[0]!, 'up');
    a.close();
    w.hub.auto = true;
    await w.settle();
    expect(b.names).toEqual(['Lait entier', 'Pain']);
    const again = one.open();
    await w.advance(1000);
    expect([sharedNames(w), again.names, b.names, again.sharing.state]).toEqual([['Lait', 'Pain'], ['Lait', 'Pain'], ['Lait', 'Pain'], 'synced']);
    expect(again.sharing.mine).toBe(true);
  });
  it('across a tab closed before anything left, and changes made without any connection', async () => {
    const { w, one, a, b } = await pair();
    a.add('a2', 'Riz');
    await w.advance(100);
    a.close();
    await w.advance(5000);
    expect(sharedNames(w)).toEqual(['Lait', 'Pain']);
    const again = one.open({ online: false });
    again.add('a3', 'Sel');
    again.edit(all => removeItem(all, 'a1'));
    b.add('b0', 'Beurre');
    await w.advance(5000);
    expect([again.sharing.state, again.names]).toEqual(['offline', ['Lait', 'Riz', 'Sel']]);
    again.back();
    await w.advance(1000);
    expect(sharedNames(w).sort()).toEqual(['Beurre', 'Lait', 'Riz', 'Sel']);
    expect(again.items.map(item => item.id)).toEqual(b.items.map(item => item.id));
    expect([again.sharing.state, b.sharing.state]).toEqual(['synced', 'synced']);
  });
  it('across a server that does not answer a change: the socket is taken for dead', async () => {
    const { w, a } = await pair();
    a.add('a2', 'Riz');
    await w.advance(250);
    a.freeze();
    await w.advance(300);
    expect(a.live).toHaveLength(1);
    const [dead] = a.live;
    await w.advance(21_000);
    expect(a.live[0]).not.toBe(dead);
    await w.advance(2000);
    expect([sharedNames(w), a.sharing.state]).toEqual([['Lait', 'Pain', 'Riz'], 'synced']);
  });
});

describe('keeping the connection', () => {
  it('tries again with delays that grow and differ, a few minutes at most', async () => {
    const draws = [0, 1, 0.5];
    let drawn = 0;
    const w = world(), one = w.browser({ random: () => draws[drawn++ % 3]! }), a = one.open();
    a.add('a0', 'Lait');
    await a.sharing.create();
    await w.settle();
    w.hub.deaf = true;
    const delays: number[] = [];
    for (let at = 0; at < 12; at++) {
      const sockets = w.hub.wires.length, from = w.now;
      a.cut();
      expect(a.sharing.state).toBe('offline');
      while (w.hub.wires.length === sockets) await w.advance(250);
      delays.push(w.now - from);
      expect(a.sharing.state).toBe('connecting');
    }
    // One second, then twice as long each time, each between half of it and all of it.
    expect(delays.slice(0, 6)).toEqual([500, 2000, 3000, 4000, 16_000, 24_000]);
    expect(Math.max(...delays)).toBe(180_000);
    expect(delays.at(-1)).toBeLessThanOrEqual(180_000);
    // Once the server said the list again, the next wait is short again.
    w.hub.deaf = false;
    await w.advance(1000);
    expect(a.sharing.state).toBe('synced');
    a.cut();
    await w.advance(1000);
    expect(a.sharing.state).toBe('synced');
  });
  it('connects again at once when the page is seen again or the network returns', async () => {
    const { w, a } = await pair();
    a.cut();
    const sockets = w.hub.wires.length;
    await w.advance(400);
    expect([w.hub.wires.length, a.sharing.state]).toEqual([sockets, 'offline']);
    a.show();
    await w.settle();
    expect([w.hub.wires.length, a.sharing.state]).toEqual([sockets + 1, 'synced']);
    a.offline();
    await w.advance(600_000);
    expect([w.hub.wires.length, a.sharing.state]).toEqual([sockets + 1, 'offline']);
    a.back();
    await w.settle();
    expect([w.hub.wires.length, a.sharing.state]).toEqual([sockets + 2, 'synced']);
  });
  it('sends at once what waits when the page is hidden, closes its socket without waiting for the answer, and connects again when seen', async () => {
    const { w, one, a, b } = await pair();
    const sockets = w.hub.wires.length;
    a.add('a2', 'Sel');
    await w.advance(50);
    a.hide();
    // In the same turn: nothing waits for the server.
    expect([a.live.length, one.kept()!.sent?.length]).toEqual([0, 1]);
    await w.settle();
    expect([sharedNames(w), b.names, w.hub.only.sockets.size]).toEqual([['Lait', 'Pain', 'Sel'], ['Lait', 'Pain', 'Sel'], 1]);
    // Hidden, it starts nothing and hears nothing.
    b.add('b0', 'Riz');
    await w.advance(3_600_000);
    expect([w.hub.wires.length, a.names, a.live.length]).toEqual([sockets, ['Lait', 'Pain', 'Sel'], 0]);
    a.show();
    await w.settle();
    expect([w.hub.wires.length, a.sharing.state, a.names, one.kept()!.sent]).toEqual([sockets + 1, 'synced', ['Lait', 'Pain', 'Sel', 'Riz'], undefined]);
    expect(w.hub.changes).toHaveLength(2);
  });
  it('leaves to the next connection what a change on its way kept waiting when the page was hidden', async () => {
    const { w, a, b } = await pair();
    w.hub.auto = false;
    a.add('a2', 'Sel');
    await w.advance(300);
    a.add('a3', 'Riz');
    await w.settle();
    a.hide();
    w.hub.auto = true;
    await w.advance(60_000);
    expect([b.names, a.live.length]).toEqual([['Lait', 'Pain', 'Sel'], 0]);
    a.show();
    await w.advance(400);
    expect([b.names, a.names, a.sharing.state, w.hub.changes.length]).toEqual([['Lait', 'Pain', 'Sel', 'Riz'], ['Lait', 'Pain', 'Sel', 'Riz'], 'synced', 2]);
  });
  it('pings every 2 minutes, and reconnects when no pong came after 10 s', async () => {
    const { w, a } = await pair();
    const [wire] = a.live, frames = () => a.wires.reduce((sum, one) => sum + one.said, 0), before = frames();
    await w.advance(119_000);
    expect(frames()).toBe(before);
    await w.advance(1500);
    expect(frames()).toBe(before + 1);
    await w.advance(240_000);
    expect([frames(), a.live[0], a.sharing.state]).toEqual([before + 3, wire, 'synced']);
    // The connection dies without a word.
    a.freeze();
    await w.advance(120_000);
    expect(a.live[0]).toBe(wire);
    await w.advance(9000);
    expect(a.live[0]).toBe(wire);
    await w.advance(1000 + 1000);
    expect(a.live).toHaveLength(1);
    expect(a.live[0]).not.toBe(wire);
    expect(a.sharing.state).toBe('synced');
  });
  it('takes a new socket each time it is seen again, when the browser brings the page back, and when it loads seen', async () => {
    const { w, one, a, b } = await pair();
    const [wire] = a.live;
    a.hide();
    b.add('b0', 'Riz');
    await w.advance(400);
    a.show();
    await w.settle();
    expect(a.live[0]).not.toBe(wire);
    expect([a.live.length, a.sharing.state, a.names]).toEqual([1, 'synced', ['Lait', 'Pain', 'Riz']]);
    // From the page cache: no time passed for the page, nothing told it that it was hidden, and its socket is gone all the same.
    const [second] = a.live;
    a.freeze();
    b.add('b1', 'Sel');
    await w.advance(400);
    a.restored();
    await w.settle();
    expect(a.live[0]).not.toBe(second);
    expect([a.sharing.state, a.names]).toEqual(['synced', ['Lait', 'Pain', 'Riz', 'Sel']]);
    // A page that loads hidden waits to be seen.
    a.close();
    const behind = one.open({ hidden: true });
    await w.advance(5000);
    expect(behind.live.length).toBe(0);
    behind.show();
    await w.settle();
    expect([behind.live.length, behind.sharing.state]).toEqual([1, 'synced']);
  });
  it('starts again from a new socket when a message could not be worked out, and never stays as it is', async () => {
    const reported = vi.fn();
    vi.stubGlobal('reportError', reported);
    try {
      const { w, a, b } = await pair();
      const [wire] = a.live;
      a.me.broken = true;
      b.add('b0', 'Riz');
      await w.advance(400);
      expect([a.live.includes(wire!), a.sharing.state, a.names]).toEqual([false, 'offline', ['Lait', 'Pain']]);
      await w.advance(2000);
      expect([a.sharing.state, a.names, a.live.length]).toEqual(['synced', ['Lait', 'Pain', 'Riz'], 1]);
      expect(reported).toHaveBeenCalledTimes(1);
    } finally { vi.unstubAllGlobals(); }
  });
  it('waits for the next UTC day when the budget is used up, or for a reconnection', async () => {
    const { w, a, b } = await pair();
    w.hub.full = true;
    a.add('a2', 'Riz');
    await w.advance(1000);
    expect([a.sharing.state, a.names, sharedNames(w), w.hub.changes.length]).toEqual(['full', ['Lait', 'Pain', 'Riz'], ['Lait', 'Pain'], 1]);
    // Nothing is asked again meanwhile, whatever else changes; what the others say still comes.
    a.add('a3', 'Sel');
    await w.advance(3_600_000);
    expect([a.sharing.state, w.hub.changes.length]).toEqual(['full', 1]);
    w.hub.full = false;
    b.add('b0', 'Beurre');
    await w.advance(1000);
    expect([a.names, a.sharing.state, w.hub.changes.length]).toEqual([['Lait', 'Pain', 'Riz', 'Beurre', 'Sel'], 'full', 2]);
    // Midnight UTC is nine hours after the start; each device then waits up to five minutes more.
    await w.advance(9 * 3_600_000 - 3_601_000 - 1000);
    expect(w.hub.changes.length).toBe(2);
    await w.advance(1000 + 150_000 + 1000);
    expect([a.sharing.state, w.hub.changes.length, b.names]).toEqual(['synced', 3, ['Lait', 'Pain', 'Riz', 'Beurre', 'Sel']]);
    // A reconnection asks again too.
    w.hub.full = true;
    a.add('a4', 'Farine');
    await w.advance(1000);
    expect(a.sharing.state).toBe('full');
    w.hub.full = false;
    a.cut();
    await w.advance(1000);
    expect([a.sharing.state, sharedNames(w).length]).toEqual(['synced', 6]);
  });
  it('says when the list has more than a hundred articles, and sends again once there is room', async () => {
    const { w, a, b } = await pair([]);
    w.hub.auto = false;
    a.edit(() => Array.from({ length: 60 }, (_, at) => ({ id: `a${at}`, name: `Article a${at}`, words: [], references: [], chosen: false })));
    b.edit(() => Array.from({ length: 60 }, (_, at) => ({ id: `b${at}`, name: `Article b${at}`, words: [], references: [], chosen: false })));
    await w.advance(300);
    w.hub.deliver(a.live[0]!, 'up'); w.hub.deliver(b.live[0]!, 'up');
    w.hub.auto = true;
    await w.advance(1000);
    // The second one was told that the others were there first, let go of what it could not add, and added the rest.
    expect([a.items.length, b.items.length, w.hub.only.items.length]).toEqual([100, 100, 100]);
    expect(b.items.filter(item => item.id.startsWith('a'))).toHaveLength(60);
    expect([a.sharing.state, b.sharing.state]).toEqual(['synced', 'synced']);
    // The server refuses: the device says so, and asks again when something was taken out.
    w.hub.only.items = [...w.hub.only.items, { id: 'x', pos: 1000, name: 'Un de trop ailleurs', words: [], need: null, rules: null, picks: null, taken: null }].slice(1);
    w.hub.only.items.push({ id: 'y', pos: 1001, name: 'Encore un', words: [], need: null, rules: null, picks: null, taken: null });
    b.edit(all => renameItem(all, 'a5', 'Renommé'));
    await w.advance(1000);
    expect(w.hub.only.items).toHaveLength(101);
    b.edit(all => [...all.slice(0, 99), { id: 'z', name: 'Le mien', words: [], references: [], chosen: false }]);
    await w.advance(1000);
    expect(b.sharing.state).toBe('many');
    const asked = w.hub.changes.length;
    await w.advance(60_000);
    expect(w.hub.changes.length).toBe(asked);
    b.edit(all => removeItem(removeItem(all, 'a7'), 'a8'));
    await w.advance(1000);
    expect(b.sharing.state).toBe('synced');
    expect(w.hub.only.items.some(item => item.id === 'z')).toBe(true);
  });
});

describe('the names of a list', () => {
  it('are those that the server works out, from the owner alone', async () => {
    // Worked out apart from both; the server has the same in shared-list.test.ts.
    const key = await ownerKey('owner-of-a-list-for-the-tests-01');
    expect(key).toBe('wgUGE8ViSRanzg-dGelKdUjd-yLcPWTV');
    expect(await shareId(key)).toBe('bea4281a2dde11d5033d900b37c6e7f318a0ef0a9ef440183921c312d65fa797');
  });
});

describe('a device that keeps nothing more', () => {
  it('never takes what it could not save for something removed here', async () => {
    const { w, one, a, b } = await pair();
    a.me.full = true;
    b.add('b9', 'Beurre');
    await w.advance(1000);
    expect([a.names, a.sharing.state]).toEqual([['Lait', 'Pain', 'Beurre'], 'synced']);
    expect(one.kept()!.base.map(({ name }) => name)).toEqual(['Lait', 'Pain']);
    // Opened again, with the list that was saved: nothing of the others goes away.
    a.close();
    const again = one.open();
    await w.advance(2000);
    expect([again.names, b.names, sharedNames(w)]).toEqual([['Lait', 'Pain', 'Beurre'], ['Lait', 'Pain', 'Beurre'], ['Lait', 'Pain', 'Beurre']]);
  });
  it('shares nothing that it could not stop later', async () => {
    const w = world(), a = w.browser().open();
    a.add('a0', 'Lait');
    a.me.full = true;
    a.add('a1', 'Pain');
    expect([await a.sharing.create(), a.sharing.state, w.hub.posts.length]).toEqual(['unsaved', 'off', 0]);
  });
  it('lasts as long as the page when the list that was joined could not be saved', async () => {
    const { w, key } = await pair();
    const three = w.browser(), c = three.open();
    c.me.full = true;
    expect(await w.wait(c.sharing.join(key))).toBe('');
    expect([c.names, three.kept()]).toEqual([['Lait', 'Pain'], null]);
    c.close();
    const again = three.open();
    await w.advance(2000);
    expect([again.names, again.sharing.state, sharedNames(w)]).toEqual([[], 'off', ['Lait', 'Pain']]);
  });
});

describe('a network that the browser says is gone', () => {
  it('says offline at once, also with a change on its way, and sends it when the network returns', async () => {
    const { w, a, b } = await pair();
    w.hub.auto = false;
    a.add('a2', 'Riz');
    await w.advance(300);
    expect(a.sharing.state).toBe('sending');
    a.offline();
    await w.settle();
    expect([a.sharing.state, a.live.length]).toEqual(['offline', 0]);
    w.hub.auto = true;
    a.add('a3', 'Sel');
    await w.advance(120_000);
    expect([a.sharing.state, a.live.length, sharedNames(w)]).toEqual(['offline', 0, ['Lait', 'Pain']]);
    a.back();
    await w.advance(400);
    expect([a.sharing.state, b.names]).toEqual(['synced', ['Lait', 'Pain', 'Riz', 'Sel']]);
  });
});

describe('stopping', () => {
  it('leaves here only: the list stays as a copy, the others go on', async () => {
    const { w, two, a, b } = await pair();
    b.sharing.leave();
    await w.settle();
    expect([b.sharing.state, b.sharing.link, b.names, two.kept(), b.live.length]).toEqual(['off', '', ['Lait', 'Pain'], null, 0]);
    b.add('b0', 'Rien que pour moi');
    a.add('a2', 'Riz');
    await w.advance(1000);
    expect([a.names, b.names, a.sharing.state, w.hub.only.sockets.size]).toEqual([['Lait', 'Pain', 'Riz'], ['Lait', 'Pain', 'Rien que pour moi'], 'synced', 1]);
  });
  it('stops for everybody when the device that created it asks, and only then', async () => {
    const { w, one, two, a, b } = await pair();
    expect(await w.wait(b.sharing.stop())).toBe('failed');
    await w.settle();
    expect([w.hub.lists.size, b.sharing.state]).toEqual([1, 'synced']);
    a.me.online = false;
    expect(await w.wait(a.sharing.stop())).toBe('offline');
    a.me.online = true;
    expect(await w.wait(a.sharing.stop())).toBe('');
    await w.settle();
    expect([w.hub.lists.size, a.sharing.state, b.sharing.state, a.sharing.link, b.sharing.mine]).toEqual([0, 'ended', 'ended', '', false]);
    expect([one.kept(), two.kept(), a.names, b.names, w.hub.open.length]).toEqual([null, null, ['Lait', 'Pain'], ['Lait', 'Pain'], 0]);
    // Nothing tries again, and the copy is a list like any other.
    b.add('b0', 'Riz');
    await w.advance(600_000);
    expect(w.hub.open.length).toBe(0);
    expect(await b.sharing.create()).toBe('');
    await w.settle();
    expect([b.sharing.state, b.sharing.mine, w.hub.only.items.length]).toEqual(['synced', true, 3]);
  });
  it('takes a list that expired while the device was away as ended', async () => {
    const { w, one, a } = await pair();
    a.close();
    w.hub.lists.clear();
    const again = one.open();
    await w.settle();
    expect([again.sharing.state, again.names, one.kept()]).toEqual(['ended', ['Lait', 'Pain'], null]);
    await w.advance(600_000);
    expect(again.live).toHaveLength(0);
  });
});

describe('several tabs of one browser', () => {
  it('lets one page write for all: the one seen last; the other shows what it saves, and its changes go through it', async () => {
    const { w, one, a, b } = await pair();
    const second = one.open();
    await w.settle();
    // The page opened last has the socket; the first one waits, and takes nothing back by itself.
    expect([a.live.length, second.live.length, w.hub.only.sockets.size, a.sharing.state, second.sharing.state, a.sharing.mine, a.sharing.link]).toEqual([0, 1, 2, 'synced', 'synced', true, second.sharing.link]);
    a.add('a2', 'Riz');
    b.add('b0', 'Sel');
    await w.advance(400);
    expect([a.names, second.names, b.names]).toEqual([['Lait', 'Pain', 'Riz', 'Sel'], ['Lait', 'Pain', 'Riz', 'Sel'], ['Lait', 'Pain', 'Riz', 'Sel']]);
    // Each change left once.
    expect(w.hub.changes).toHaveLength(2);
    const sockets = w.hub.wires.length;
    await w.advance(1_800_000);
    expect([w.hub.wires.length, w.hub.changes.length, a.live.length, second.live.length]).toEqual([sockets, 2, 0, 1]);
    // The page that writes closes: the one that waited writes.
    second.close();
    await w.settle();
    expect([a.live.length, a.sharing.state, w.hub.only.sockets.size]).toEqual([1, 'synced', 2]);
    a.add('a3', 'Beurre');
    await w.advance(400);
    expect([b.names.at(-1), one.kept()!.base]).toEqual(['Beurre', w.hub.only.items]);
  });
  it('gives the lock back to a page that is seen when the one that writes is hidden, and to the one that is seen again after', async () => {
    const { w, one, a, b } = await pair();
    const second = one.open();
    await w.settle();
    second.hide();
    await w.settle();
    expect([a.live.length, second.live.length, w.hub.only.sockets.size]).toEqual([1, 0, 2]);
    b.add('b0', 'Riz');
    await w.advance(400);
    expect([a.names, second.names]).toEqual([['Lait', 'Pain', 'Riz'], ['Lait', 'Pain', 'Riz']]);
    second.show();
    await w.settle();
    expect([a.live.length, second.live.length, w.hub.only.sockets.size, a.sharing.state, second.sharing.state]).toEqual([0, 1, 2, 'synced', 'synced']);
    // Both hidden: nobody writes, nobody holds anything.
    second.hide(); a.hide();
    await w.advance(60_000);
    expect(w.hub.only.sockets.size).toBe(1);
    a.show();
    await w.settle();
    expect([a.live.length, a.sharing.state]).toEqual([1, 'synced']);
  });
  it('takes the lock while a change of the other page is on its way, and settles it', async () => {
    for (const heard of [true, false]) {
      const { w, one, a, b } = await pair();
      const second = one.open({ hidden: true });
      await w.settle();
      w.hub.auto = false;
      a.add('a2', 'Riz');
      await w.advance(300);
      expect(one.kept()!.sent).toHaveLength(1);
      if (!heard) a.live[0]!.up = [];
      second.show();
      await w.settle();
      expect([a.live.length, second.live.length]).toEqual([0, 1]);
      w.hub.auto = true;
      await w.advance(1000);
      expect([sharedNames(w), b.names, second.names, a.names, second.sharing.state, one.kept()!.sent], String(heard)).toEqual([['Lait', 'Pain', 'Riz'], ['Lait', 'Pain', 'Riz'], ['Lait', 'Pain', 'Riz'], ['Lait', 'Pain', 'Riz'], 'synced', undefined]);
      // Once: the page that took over knew what was on its way, and sent it again only where the server had not heard it.
      expect(w.hub.changes, String(heard)).toHaveLength(1);
    }
  });
  it('sends from another page of the browser, and shows on another device, what a hidden page left waiting', async () => {
    const { w, one, a, b } = await pair();
    // Sent as the page was hidden: the other device has it, and a page opened beside knows it was answered.
    a.add('a2', 'Riz');
    a.hide();
    const fresh = one.open();
    await w.settle();
    expect([b.names, fresh.names, fresh.sharing.state, one.kept()!.sent, w.hub.changes.length]).toEqual([['Lait', 'Pain', 'Riz'], ['Lait', 'Pain', 'Riz'], 'synced', undefined, 1]);
    // It could not leave: the page had no connection. The page opened beside sends it.
    fresh.offline();
    fresh.add('f0', 'Sel');
    fresh.hide();
    await w.advance(1000);
    expect(b.names).toEqual(['Lait', 'Pain', 'Riz']);
    const third = one.open();
    await w.advance(400);
    expect([b.names, third.sharing.state, w.hub.changes.length]).toEqual([['Lait', 'Pain', 'Riz', 'Sel'], 'synced', 2]);
  });
  it('shows on every page what only the one that writes knows: no connection, the budget, what the server refuses, the end', async () => {
    const { w, one, two, a, b } = await pair();
    const second = one.open(), other = two.open();
    await w.settle();
    second.offline();
    await w.settle();
    expect([second.sharing.state, a.sharing.state, JSON.parse(one.data.get(STATE_KEY)!)]).toEqual(['offline', 'offline', { state: 'offline', unsent: 0, held: true, alive: w.now }]);
    second.back();
    await w.settle();
    expect([second.sharing.state, a.sharing.state]).toEqual(['synced', 'synced']);
    w.hub.full = true;
    a.add('a2', 'Riz');
    await w.advance(400);
    expect([second.sharing.state, a.sharing.state]).toEqual(['full', 'full']);
    w.hub.full = false;
    second.cut();
    await w.advance(2000);
    expect([second.sharing.state, a.sharing.state, b.names]).toEqual(['synced', 'synced', ['Lait', 'Pain', 'Riz']]);
    w.hub.invalid.add('Interdit');
    a.add('a3', 'Interdit');
    await w.advance(400);
    expect([second.sharing.unsent, a.sharing.unsent, a.sharing.state]).toEqual([1, 1, 'synced']);
    // Stopped by a page that does not write: every page of every browser says so.
    expect(await w.wait(a.sharing.stop())).toBe('');
    await w.settle();
    expect([a.sharing.state, second.sharing.state, other.sharing.state, b.sharing.state]).toEqual(['ended', 'ended', 'ended', 'ended']);
    expect([one.kept(), two.kept(), w.hub.open.length]).toEqual([null, null, 0]);
    // Left: nothing says « ended » any more.
    expect(await b.sharing.create()).toBe('');
    await w.settle();
    b.sharing.leave();
    await w.settle();
    expect([b.sharing.state, other.sharing.state]).toEqual(['off', 'off']);
  });
  it('takes the place of a page that writes and sleeps without having been told hidden: what waits leaves after half a minute, and what the others say comes after five', async () => {
    const { w, one, a, b } = await pair();
    const second = one.open();
    await w.settle();
    expect([a.live.length, second.live.length]).toEqual([0, 1]);
    // The window that writes is put to sleep, and nothing says so; somebody types in the other one, which is seen.
    second.sleep();
    a.add('a2', 'Œufs');
    b.add('b0', 'Sel');
    await w.advance(29_000);
    expect([a.live.length, sharedNames(w)]).toEqual([0, ['Lait', 'Pain', 'Sel']]);
    await w.advance(12_000);
    expect([a.live.length, a.sharing.state, a.names.slice().sort(), sharedNames(w).slice().sort()]).toEqual([1, 'synced', ['Lait', 'Pain', 'Sel', 'Œufs'], ['Lait', 'Pain', 'Sel', 'Œufs']]);
    // Not twice in two minutes, whatever it sees: two windows that are both awake could otherwise take it from each other without end.
    const next = one.open();
    await w.settle();
    next.sleep();
    a.add('a3', 'Beurre');
    await w.advance(75_000);
    expect([a.live.length, sharedNames(w).includes('Beurre')]).toEqual([0, false]);
    await w.advance(65_000);
    expect([a.live.length, sharedNames(w).includes('Beurre')]).toEqual([1, true]);
    // The same with nothing to send: a page that writes and says nothing for five minutes is taken for asleep.
    const third = one.open();
    await w.settle();
    third.sleep();
    expect([a.live.length, third.live.length]).toEqual([0, 1]);
    b.add('b1', 'Riz');
    await w.advance(290_000);
    expect([a.live.length, a.names.includes('Riz')]).toEqual([0, false]);
    await w.advance(20_000);
    expect([a.live.length, a.names.includes('Riz'), a.sharing.state]).toEqual([1, true, 'synced']);
  });
  it('never takes the place of a page that writes and is well, or says why nothing leaves: no connection, no budget, the breaker', async () => {
    const { w, one, a, b } = await pair();
    const second = one.open();
    await w.settle();
    const holds = () => [a.live.length, a.wires.length, one.manager!.held?.tab === second.me];
    const was = holds();
    // Well: an hour of somebody typing in the window that does not write, and of nothing at all.
    for (let at = 0; at < 60; at++) { a.add(`w${at}`, `Article ${at}`); await w.advance(30_000); }
    await w.advance(1_800_000);
    expect([holds(), b.names.length]).toEqual([was, 62]);
    // No connection, with something that waits.
    second.offline();
    a.add('a2', 'Riz');
    await w.advance(900_000);
    expect([holds(), a.sharing.state]).toEqual([was, 'offline']);
    second.back();
    await w.advance(400);
    expect([holds(), b.names.includes('Riz')]).toEqual([was, true]);
    // No budget.
    w.hub.full = true;
    a.add('a3', 'Sel');
    await w.advance(900_000);
    expect([holds(), a.sharing.state]).toEqual([was, 'full']);
    w.hub.full = false;
    second.cut();
    await w.advance(2000);
    expect([holds(), b.names.includes('Sel')]).toEqual([was, true]);
    // The breaker: the page that writes sends too much that nobody asked for, and stops for a minute.
    await w.advance(60_000);
    for (let at = 0; at < 40; at++) { second.alone(all => addItem(all, `x${at}`, `Trop ${at}`)); if (at < 34) await w.advance(400); }
    await w.advance(55_000);
    expect([holds(), second.sharing.state, b.names.filter(name => name.startsWith('Trop')).length]).toEqual([was, 'sending', 31]);
  });
  it('lets one page write when two are seen at the same instant, and connects without a lock only where locks are forbidden', async () => {
    const { w, one, a, b } = await pair();
    const second = one.open();
    await w.settle();
    // Two windows restored together: each takes the lock from the other before either was called.
    a.hide(); second.hide();
    await w.settle();
    a.show(); second.show();
    await w.settle();
    expect([a.live.length + second.live.length, w.hub.only.sockets.size, a.sharing.state, second.sharing.state]).toEqual([1, 2, 'synced', 'synced']);
    a.add('a2', 'Riz'); second.add('s0', 'Sel');
    await w.advance(400);
    expect([b.names.slice().sort(), w.hub.changes.length]).toEqual([['Lait', 'Pain', 'Riz', 'Sel'], 1]);
    // The one that waits gets it when the other is hidden.
    (a.live.length ? a : second).hide();
    await w.settle();
    expect([a.live.length + second.live.length, w.hub.only.sockets.size]).toEqual([1, 2]);
    // Locks that the browser forbids: each page that is seen connects.
    const three = w.browser({ forbidden: true }), c = three.open();
    expect(await w.wait(c.sharing.join(one.kept()!.key))).toBe('');
    const beside = three.open();
    await w.settle();
    expect([c.live.length, beside.live.length, c.sharing.state, beside.sharing.state]).toEqual([1, 1, 'synced', 'synced']);
  });
  it('tells every tab when one joins or leaves', async () => {
    const { w, two, a, b, key } = await pair();
    const other = two.open();
    await w.settle();
    other.sharing.leave();
    await w.settle();
    expect([b.sharing.state, other.sharing.state, w.hub.only.sockets.size]).toEqual(['off', 'off', 1]);
    expect(await w.wait(b.sharing.join(key))).toBe('');
    await w.settle();
    // The page that joined writes.
    expect([b.sharing.state, other.sharing.state, other.sharing.link, b.live.length, other.live.length, w.hub.only.sockets.size]).toEqual(['synced', 'synced', a.sharing.link, 1, 0, 2]);
  });
  it('never takes for removed the articles of a list that another tab just left for its former one', async () => {
    for (const locks of [true, false]) {
      const w = world(), one = w.browser(), two = w.browser({ locks }), a = one.open(), c = two.open();
      a.add('a0', 'Lait'); a.add('a1', 'Pain');
      c.add('c0', 'Le mien');
      await a.sharing.create();
      await w.settle();
      expect(await w.wait(c.sharing.join(one.kept()!.key))).toBe('');
      const second = two.open();
      await w.settle();
      w.hub.auto = false;
      a.add('a2', 'Riz');
      await w.advance(300);
      w.hub.deliver(a.live[0]!, 'up');
      // The first tab brings its former list back; the second hears the server before it hears the first tab.
      expect(c.sharing.restore()).toBe(true);
      w.hub.deliver(second.live[0]!, 'down');
      w.hub.auto = true;
      await w.advance(5000);
      expect([sharedNames(w), a.names, c.names, second.names], String(locks)).toEqual([['Lait', 'Pain', 'Riz'], ['Lait', 'Pain', 'Riz'], ['Le mien'], ['Le mien']]);
      expect([second.sharing.state, c.sharing.state, two.kept(), w.hub.only.sockets.size]).toEqual(['off', 'off', null, 1]);
    }
  });
  it.each([[true, true], [true, false], [false, true], [false, false]])('sends nothing more to the former list from a page whose list could not be saved, once another tab joined another one (locks: %s, told: %s)', async (locks, told) => {
    const w = world(), one = w.browser(), two = w.browser({ locks }), elsewhere = w.browser(), a = one.open(), first = two.open(), m = elsewhere.open();
    ['Pain', 'Lait', 'Riz'].forEach((name, at) => a.add(`s${at}`, name));
    await a.sharing.create();
    await w.settle();
    expect(await w.wait(first.sharing.join(one.kept()!.key))).toBe('');
    m.add('m1', 'Autre liste');
    await m.sharing.create();
    const second = two.open();
    await w.settle();
    first.me.deaf = !told;
    expect(await w.wait(second.sharing.join(elsewhere.kept()!.key))).toBe('');
    // From now on the browser refuses the list, and something is typed in the first tab at once.
    first.me.full = true;
    first.add('q2', 'Ajout');
    await w.advance(10_000);
    const [list] = [...w.hub.lists.values()];
    expect(list!.items.map(item => item.name).sort()).toEqual(['Lait', 'Pain', 'Riz']);
    expect(a.names.slice().sort()).toEqual(['Lait', 'Pain', 'Riz']);
    // Without locks, a page that was told follows the other list at once; with them, the page that joined writes.
    if (locks || !told) expect([w.hub.changes, first.live.length]).toEqual([[], 0]);
    // Looked at again. Told of the other list in time, it shows it, and what was typed is for that one. Not told, it has nothing of
    // that list, and would take all its articles for removed: it follows nothing any more.
    first.me.deaf = false;
    first.hide(); first.show();
    await w.advance(10_000);
    expect([m.names, first.live.length, first.sharing.state]).toEqual(told ? [['Autre liste', 'Ajout'], 1, 'synced'] : [['Autre liste'], 0, 'off']);
    expect(list!.items.map(item => item.name).sort()).toEqual(['Lait', 'Pain', 'Riz']);
  });
});

describe('an exchange that would never end', () => {
  type Tab = Awaited<ReturnType<typeof pair>>['a'];
  /** An article is ticked, then unticked just as the tick leaves, before its answer is worked out: what the review found. Then the
   * server hears what was sent, answers the page that sent it and tells the others after, as it does, round after round.
   * @returns How many rounds had something to hear. */
  const tickThenUntick = async (w: ReturnType<typeof world>, tab: Tab, tabs: Tab[], rounds: number, change: [(all: List) => List, (all: List) => List, string]) => {
    w.hub.auto = false;
    let first = true;
    for (const wire of tabs.flatMap(each => each.live)) {
      const send = wire.send.bind(wire);
      wire.send = data => { send(data); if (first && data.includes(change[2])) { first = false; tab.edit(change[1]); } };
    }
    tab.edit(change[0]);
    let busy = 0;
    for (let at = 0; at < rounds; at++) {
      await w.advance(300);
      const heard = w.hub.waiting().filter(([, way]) => way === 'up');
      if (heard.length) busy++;
      for (const [wire] of heard) w.hub.deliver(wire, 'up');
      for (const each of tabs) for (const wire of each.live) while (wire.down.length) { w.hub.deliver(wire, 'down'); await w.settle(); }
    }
    w.hub.auto = true;
    await w.settle();
    return busy;
  };
  const tick: [(all: List) => List, (all: List) => List, string] = [all => setTaken(all, new Set(['a0']), true, T0), all => setTaken(all, new Set(['a0']), false, T0), '"taken":"'];
  it('does not start between two pages of one browser that are both seen: one of them writes', async () => {
    const { w, one, a, b } = await pair();
    const second = one.open();
    await w.settle();
    expect(await tickThenUntick(w, a, [a, second, b], 40, tick)).toBe(2);
    expect(w.hub.changes).toHaveLength(2);
    expect([a.items[0]!.taken, second.items[0]!.taken, b.items[0]!.taken, w.hub.only.items[0]!.taken]).toEqual([undefined, undefined, undefined, null]);
    // The same with an article removed, then put back while the removal is on its way.
    const bread = a.items[1]!;
    expect(await tickThenUntick(w, a, [a, second, b], 40, [all => removeItem(all, 'a1'), all => [all[0]!, bread], '"del"'])).toBe(2);
    await w.advance(3_600_000);
    expect([w.hub.changes.length, b.names, second.names, a.names]).toEqual([4, ['Lait', 'Pain'], ['Lait', 'Pain'], ['Lait', 'Pain']]);
  });
  it('is stopped by the page itself in a browser without locks, where two pages both write: a minute, then twice as long each time', async () => {
    const w = world(), one = w.browser({ locks: false }), two = w.browser(), a = one.open(), b = two.open();
    a.add('a0', 'Lait'); a.add('a1', 'Pain');
    await a.sharing.create();
    await w.settle();
    expect(await w.wait(b.sharing.join(one.kept()!.key))).toBe('');
    const second = one.open();
    await w.settle();
    expect([a.live.length, second.live.length]).toEqual([1, 1]);
    w.hub.changes = [];
    // Each page has its own idea of what the server knows, over one saved list: they answer each other at every round, until one stops.
    const busy = await tickThenUntick(w, a, [a, second, b], 400, tick);
    // What was sent in the ten seconds after the visitor pressed something is theirs; thirty-one more, then nothing for a minute.
    expect(busy).toBeGreaterThan(40);
    expect(busy).toBeLessThanOrEqual(39 + 31);
    expect(w.hub.changes.length).toBeGreaterThanOrEqual(busy - 2);
    expect(w.hub.changes.length).toBeLessThanOrEqual(busy);
    // Then two minutes, four, up to an hour: a day of it costs less than what it did in twelve seconds before.
    await tickThenUntick(w, a, [a, second, b], 1000, [all => all, all => all, 'nothing']);
    expect(w.hub.changes.length).toBeLessThanOrEqual(busy + 3 * 32);
    w.hub.auto = false;
    for (let hour = 0; hour < 24; hour++) await tickThenUntick(w, a, [a, second, b], 400, [all => all, all => all, 'nothing']).then(() => w.advance(3_600_000 - 120_000));
    expect(w.hub.changes.length).toBeLessThanOrEqual(busy + 3 * 32 + 30 * 32);
    for (const tab of [a, second]) expect(['synced', 'sending']).toContain(tab.sharing.state);
  });
  it('is stopped whatever makes a page send without anybody asking: more than thirty changes in a minute', async () => {
    const { w, a, b } = await pair();
    let made = 0;
    const burst = async (count: number) => { for (let at = 0; at < count; at++) { a.alone(all => addItem(all, `x${made}`, `Article ${made++}`)); await w.advance(400); } };
    await w.advance(60_000);
    await burst(40);
    // Thirty-one left, then nothing for a minute; what the others say still comes meanwhile.
    expect([w.hub.changes.length, b.names.length, a.sharing.state]).toEqual([31, 2 + 31, 'sending']);
    b.add('b0', 'Des autres');
    await w.advance(400);
    expect(a.names).toContain('Des autres');
    await w.advance(60_000 - 9 * 400);
    expect([w.hub.changes.length, b.names.length, a.sharing.state]).toEqual([33, 2 + 41, 'synced']);
    // Again at once: two minutes this time.
    await burst(40);
    const before = w.hub.changes.length;
    await w.advance(110_000);
    expect(w.hub.changes.length).toBe(before);
    await w.advance(10_000);
    expect([w.hub.changes.length, a.sharing.state]).toEqual([before + 1, 'synced']);
  });
  it('is never taken for one when somebody types in a window that does not write, and counts from 3 s after the last touch', async () => {
    const { w, one, a, b } = await pair(Array.from({ length: 80 }, (_, at) => `Article ${at}`));
    const second = one.open();
    await w.settle();
    expect([a.live.length, second.live.length]).toEqual([0, 1]);
    w.hub.changes = [];
    for (let at = 0; at < 80; at++) { a.edit(all => setTaken(all, new Set([`a${at}`]), true, w.now)); await w.advance(1500); }
    expect([w.hub.changes.length, b.items.filter(item => item.taken).length, second.sharing.state, Number(one.data.get(TOUCH_KEY)) > 0]).toEqual([80, 80, 'synced', true]);
    // What the page does by itself more than 3 s after the last touch is asked by nobody, whichever window was touched.
    a.edit(all => setTaken(all, new Set(['a0']), false, w.now));
    await w.advance(3100);
    for (let at = 0; at < 40; at++) { a.alone(all => setNeed(all, 'a1', { amount: 1 + at, unit: 'pack' })); await w.advance(400); }
    expect([w.hub.changes.length, second.sharing.state]).toEqual([81 + 31, 'sending']);
  });
  it('is never taken for one when a person ticks forty articles in a minute, nor when a search sends every 5 s for an hour', async () => {
    const { w, a, b } = await pair(Array.from({ length: 40 }, (_, at) => `Article ${at}`));
    for (let at = 0; at < 40; at++) { a.edit(all => setTaken(all, new Set([`a${at}`]), true, w.now)); await w.advance(1000); }
    expect([w.hub.changes.length, b.items.filter(item => item.taken).length]).toEqual([40, 40]);
    for (let at = 0; at < 720; at++) { a.alone(all => setNeed(all, 'a0', { amount: 1 + at % 9, unit: 'pack' })); await w.advance(5000); }
    expect([w.hub.changes.length, a.sharing.state]).toEqual([40 + 720, 'synced']);
  });
});

describe('a tab that the browser put to sleep for ever, its socket still open', () => {
  /** A page opened or reloaded beside it is up to date at once, sends its changes and receives those of the others. */
  const works = async (w: ReturnType<typeof world>, a: Awaited<ReturnType<typeof pair>>['a'], fresh: Awaited<ReturnType<typeof pair>>['a'], names: string[]) => {
    expect([fresh.sharing.state, fresh.names, a.names, sharedNames(w)]).toEqual(['synced', names, names, names]);
    fresh.add('f0', 'Farine');
    await w.advance(400);
    expect([a.names, fresh.sharing.state]).toEqual([[...names, 'Farine'], 'synced']);
    a.add('a9', 'Sucre');
    await w.advance(400);
    expect([fresh.names, sharedNames(w)]).toEqual([[...names, 'Farine', 'Sucre'], [...names, 'Farine', 'Sucre']]);
    fresh.edit(all => setTaken(all, new Set(['a0']), true, w.now));
    await w.advance(400);
    expect([!!a.items[0]!.taken, fresh.sharing.state, a.sharing.state]).toEqual([true, 'synced', 'synced']);
  };
  it('holds nothing back when it slept before the list was joined', async () => {
    const w = world(), one = w.browser(), two = w.browser(), a = one.open(), sleeper = two.open();
    a.add('a0', 'Lait'); a.add('a1', 'Pain');
    await a.sharing.create();
    await w.settle();
    sleeper.sleep();
    const fresh = two.open();
    expect(await w.wait(fresh.sharing.join(one.kept()!.key))).toBe('');
    await w.settle();
    await works(w, a, fresh, ['Lait', 'Pain']);
    expect([sleeper.sharing.state, sleeper.names]).toEqual(['off', []]);
  });
  it('holds nothing back when it slept after joining: a page reloaded or opened beside it is up to date at once', async () => {
    const { w, two, a, b } = await pair();
    b.sleep();
    a.add('a2', 'Riz');
    await w.advance(1000);
    expect([b.names, b.live.length, w.hub.only.sockets.size]).toEqual([['Lait', 'Pain'], 1, 2]);
    // No time passes: the page that is looked at waits for nothing.
    const fresh = two.open();
    await w.settle();
    await works(w, a, fresh, ['Lait', 'Pain', 'Riz']);
    expect(b.names).toEqual(['Lait', 'Pain']);
    // And again after a reload, and with a second page beside.
    fresh.close();
    const again = two.open(), beside = two.open();
    await w.settle();
    expect([again.sharing.state, beside.sharing.state, again.names, beside.names]).toEqual(['synced', 'synced', a.names, a.names]);
    a.add('a8', 'Thé');
    await w.advance(400);
    expect([again.names.at(-1), beside.names.at(-1)]).toEqual(['Thé', 'Thé']);
  });
  it.each([[true], [false]])('holds nothing back when it slept with a change on its way (heard by the server: %s)', async heard => {
    const { w, two, a, b } = await pair();
    w.hub.auto = false;
    b.add('b0', 'Sel');
    await w.advance(300);
    expect(two.kept()!.sent).toHaveLength(1);
    b.sleep();
    if (heard) w.hub.deliver(b.live[0]!, 'up'); else b.live[0]!.up = [];
    w.hub.auto = true;
    const fresh = two.open();
    await w.settle();
    expect(two.kept()!.sent).toBeUndefined();
    await works(w, a, fresh, ['Lait', 'Pain', 'Sel']);
    expect(w.hub.only.items.filter(item => item.name === 'Sel')).toHaveLength(1);
  });
});

describe('an article that the server refuses', () => {
  it('does not hold the others back: they go one by one, and it is left out until it changes again', async () => {
    const { w, a, b } = await pair();
    w.hub.invalid.add('Interdit');
    a.add('a2', 'Riz'); a.add('a3', 'Interdit'); a.add('a4', 'Sel');
    a.edit(all => setNeed(all, 'a0', { amount: 2, unit: 'pack' }));
    await w.advance(1000);
    expect(b.names).toEqual(['Lait', 'Pain', 'Riz', 'Sel']);
    expect(b.items[0]!.need).toEqual({ amount: 2, unit: 'pack' });
    // All together, then one by one: the bad one was asked twice, and is not asked again.
    expect(w.hub.changes.map(changes => changes.length)).toEqual([4, 1, 1, 1, 1]);
    expect([a.sharing.state, a.sharing.unsent, a.names]).toEqual(['synced', 1, ['Lait', 'Pain', 'Riz', 'Interdit', 'Sel']]);
    // The others go together again, and what the others say still comes.
    a.add('a5', 'Beurre'); a.add('a6', 'Farine');
    b.add('b0', 'Sucre');
    await w.advance(1000);
    expect(w.hub.changes.map(changes => changes.length)).toEqual([4, 1, 1, 1, 1, 2, 1]);
    expect([a.sharing.state, b.names.length, a.names.length, a.sharing.unsent]).toEqual(['synced', 7, 8, 1]);
    await w.advance(600_000);
    expect(w.hub.changes).toHaveLength(7);
    // It changes: it is asked again, and goes when the server takes it.
    a.edit(all => renameItem(all, 'a3', 'Permis'));
    await w.advance(1000);
    expect([b.names.includes('Permis'), a.sharing.state, a.sharing.unsent, w.hub.changes.length]).toEqual([true, 'synced', 0, 8]);
  });
  it('is left out at once when it was alone, and asked again after a reload', async () => {
    const { w, one, a, b } = await pair();
    w.hub.invalid.add('Interdit');
    a.add('a2', 'Interdit');
    await w.advance(1000);
    expect([w.hub.changes.length, a.sharing.state, a.sharing.unsent, b.names]).toEqual([1, 'synced', 1, ['Lait', 'Pain']]);
    a.cut();
    await w.advance(5000);
    expect([w.hub.changes.length, a.sharing.state]).toEqual([1, 'synced']);
    a.close();
    const again = one.open();
    await w.advance(1000);
    expect([w.hub.changes.length, again.sharing.state, again.names]).toEqual([2, 'synced', ['Lait', 'Pain', 'Interdit']]);
  });
});

function seeded(seed: number) {
  return () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

describe.each([2, 3])('%i devices of one to three tabs, some asleep, some hidden, some reloaded, against the model of the server, in random orders', count => {
  it('all end with the same shared articles, and stop talking', async () => {
    const pool = ['Lait', 'Pain', 'Riz', 'Sel', 'Beurre', 'Œufs', 'lait', 'PAIN'];
    let worst = 0;
    for (let seed = 1; seed <= 80; seed++) {
      const next = seeded(seed * 7919 + count), below = (max: number) => Math.floor(next() * max);
      const w = world(), devices = Array.from({ length: count }, () => { const browser = w.browser({ random: next }); return { browser, tabs: [browser.open()] }; });
      devices[0]!.tabs[0]!.choose([u, inter]);
      devices[0]!.tabs[0]!.add('t0-x', 'Farine');
      expect(await devices[0]!.tabs[0]!.sharing.create()).toBe('');
      await w.settle();
      const key = devices[0]!.browser.kept()!.key;
      for (const device of devices.slice(1)) expect(await w.wait(device.tabs[0]!.sharing.join(key))).toBe('');
      await w.settle();
      w.hub.auto = false;
      let made = 0, typed = 0;
      for (let at = 0; at < 140; at++) {
        const nth = below(count), device = devices[nth]!, awake = device.tabs.filter(tab => tab.me.alive && !tab.me.asleep);
        const tab = awake[below(awake.length)], kind = below(22), some = tab?.items[below(tab.items.length)];
        // Only a page that is seen is changed by hand.
        const seen = tab && !tab.me.hidden ? tab : undefined;
        if (kind < 6) {
          if (!seen) continue;
          typed++;
          if (kind === 0 || !some) seen.add(`t${nth}-${made++}`, pool[below(pool.length)]!);
          else if (kind === 1) seen.edit(all => renameItem(all, some.id, pool[below(pool.length)]!));
          else if (kind === 2) seen.edit(all => removeItem(all, some.id));
          else if (kind === 3) seen.edit(all => setNeed(all, some.id, below(3) ? { amount: 1 + below(3), unit: 'pack' } : null));
          else if (kind === 4) seen.edit(all => setTaken(all, new Set([some.id]), !some.taken, w.now));
          else seen.edit(all => choose(all, some.id, below(3) ? [reference(`ean:${below(4)}`, { prices: [] })] : []));
        }
        // A search on this page: what it proposes where nobody chose, the prices it reads, each device at its own moment.
        else if (kind === 18) { if (tab) tab.search(!tab.session.running); }
        else if (kind === 19) {
          const finder = tab && (seen || tab.session.running) ? tab : undefined;
          if (!finder || !some) continue;
          const read = (id: string) => reference(id, { prices: [u, inter, auchan].filter(() => below(3) > 0).map(store => seen1(store, below(4) ? 1 + below(2) / 10 : null, new Date(w.now - below(3) * 1000).toISOString())) });
          if (!some.chosen && below(2)) finder.alone(all => propose(all, some.id, [read(`ean:${below(4)}`), read(`ean:${4 + below(2)}`)]));
          else finder.alone(all => all.map(item => (item.id !== some.id ? item : { ...item, references: item.references.map(each => ({ ...each, prices: [...each.prices.filter(mine => mine.store === storeId(auchan)), ...read(each.id).prices.filter(mine => mine.store !== storeId(auchan))] })) })));
        }
        else if (kind === 20) { if (seen) seen.choose([[u], [u, inter], [inter, u], [inter]][below(4)]!.map(store => seen.stores.find(mine => storeId(mine) === storeId(store)) ?? store)); }

        else if (kind < 9) await w.advance(below(400));
        else if (kind === 9) await w.advance(below(90_000));
        else if (kind < 14) { const waiting = w.hub.waiting(); if (waiting.length) w.hub.deliver(...waiting[below(waiting.length)]!); await w.settle(); }
        else if (kind === 14) tab?.cut();
        else if (kind === 15) { if (tab) { if (tab.me.hidden) tab.show(); else tab.hide(); } }
        else if (kind === 16) { if (awake.length > 1 || below(2)) tab?.sleep(); }
        else if (kind === 17) { if (tab) { tab.close(); device.tabs.push(device.browser.open({ hidden: tab.me.hidden })); } }
        else if (kind === 21 && device.tabs.filter(one => one.me.alive).length < 3) device.tabs.push(device.browser.open({ hidden: below(3) === 0 }));
        await w.settle();
      }
      // Everything is delivered; on each device a page is looked at: a new one where all sleep, or are hidden.
      w.hub.auto = true;
      await w.settle();
      // A page that is looked at: one that becomes seen, which takes the place of any that sleeps, or a new one.
      const looked = devices.map(device => { const tab = device.tabs.find(one => one.me.alive && !one.me.asleep); tab?.show(); return tab ?? device.browser.open(); });
      await w.advance(400_000);
      for (const device of devices) for (const tab of device.tabs) if (tab.me.alive && !tab.me.asleep && tab.session.running) tab.search(false);
      await w.advance(400_000);
      const list = w.hub.only.items, { stores } = w.hub.only;
      expect(stores.length, `seed ${seed}`).toBeGreaterThan(0);
      devices.forEach((device, nth) => {
        expect(looked[nth]!.sharing.state, `seed ${seed}`).toBe('synced');
        for (const tab of [looked[nth]!, ...device.tabs.filter(one => one.me.alive && !one.me.asleep)]) {
          expect(shareItems(tab.items, list, tab.stores, w.now), `seed ${seed}`).toEqual(list);
          expect(shareStores(tab.stores), `seed ${seed}`).toEqual(stores);
        }
        expect([device.browser.kept()!.base, device.browser.kept()!.stores], `seed ${seed}`).toEqual([list, stores]);
      });
      expect(JSON.stringify(w.hub.said), `seed ${seed}`).not.toMatch(/auchan|searched_from|distance/);
      // Then only pings: no change, no new socket.
      const said = w.hub.changes.length, sockets = w.hub.wires.length;
      await w.advance(2_880_000);
      expect([w.hub.changes.length, w.hub.wires.length], `seed ${seed}`).toEqual([said, sockets]);
      worst = Math.max(worst, said / Math.max(1, typed));
      // An exchange that never ends would send far more than what was typed.
      expect(said, `seed ${seed}`).toBeLessThanOrEqual(2 * typed + 5);
    }
    expect(worst).toBeGreaterThan(0.3);
  }, 120_000);
});
