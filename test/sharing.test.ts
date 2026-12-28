import { describe, expect, it } from 'vitest';
import { ITEMS_KEY, addItem, choose, readItems, removeItem, renameItem, setHolds, setNeed, setTaken, writeItems } from '../public/app/items.js';
import type { Item } from '../public/app/items.js';
import type { Reference } from '../public/app/selection.js';
import { applied, readShared, shareItems } from '../public/app/shared.js';
import type { Change, SharedItem } from '../public/app/shared.js';
import { FORMER_KEY, LOCK, SHARE_KEY, linkKey, makeSharing, shareId, ownerKey } from '../public/app/sharing.js';
import type { Deps, Sharing } from '../public/app/sharing.js';

type List = readonly Item[];
type Frame = string | { open: true } | { close: number };

const T0 = Date.parse('2026-12-25T15:00:00.000Z'), ORIGIN = 'https://courses.example';
const tick = async () => { for (let at = 0; at < 40; at++) await Promise.resolve(); };
/** Stands for the SHA-256 where the test does not wait for the real one: it does not hold the key either. */
/** Stands for the derivation of the key, one way as well for what these tests need. */
const keyFrom = (owner: string) => [...owner].reverse().join('');
const hash = (key: string) => { let h = 5381; for (const c of key) h = (Math.imul(h, 33) ^ c.charCodeAt(0)) >>> 0; return h.toString(16).padStart(8, '0').repeat(8); };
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
  constructor(readonly url: string, readonly hub: Hub) { hub.wires.push(this); }
  get id() { return /\/api\/listes\/([0-9a-f]{64})\/direct$/.exec(this.url)?.[1] ?? ''; }
  send(data: string) { if (this.state !== 'open') throw new Error('not open'); this.up.push(data); }
  close() { if (this.state === 'closed') return; this.state = 'closed'; this.hub.left(this); }
}

/** A small model of the server: lists by id, what the contract says of each message, and nothing sent before the test says so. */
class Hub {
  lists = new Map<string, { items: SharedItem[], owner: string, sockets: Set<Wire> }>();
  wires: Wire[] = [];
  /** Delivers everything as soon as it can; otherwise the test chooses what goes first. */
  auto = true;
  full = false;
  /** The server hears and says nothing. */
  deaf = false;
  /** Every `change` message it got, and every address it was asked. */
  changes: Change[][] = [];
  urls: string[] = [];
  posts: { url: string, type: string | undefined, body: any }[] = [];
  status = 0;
  frames = 0;

  fetch = async (url: string, init: { method: string, headers: Record<string, string>, body: string }) => {
    this.urls.push(url);
    const body = JSON.parse(init.body);
    this.posts.push({ url, type: init.headers['content-type'], body });
    if (this.status) return { status: this.status };
    if (this.full) return { status: 429 };
    if (body.key !== undefined) return { status: 400 };
    if (this.lists.has(hash(keyFrom(body.owner)))) return { status: 409 };
    this.lists.set(hash(keyFrom(body.owner)), { items: readShared(body.items, T0), owner: body.owner, sockets: new Set() });
    return { status: 201 };
  };
  left(wire: Wire) { for (const list of this.lists.values()) list.sockets.delete(wire); }
  shut(wire: Wire, code: number) { this.left(wire); wire.accepted = false; wire.down.push({ close: code }); }
  /** What may be delivered now: per socket and direction, in the order it was said. */
  waiting(): [Wire, 'up' | 'down'][] {
    if (this.deaf) return [];
    return this.wires.filter(wire => !wire.frozen && wire.state !== 'closed').flatMap(wire => [...(wire.up.length ? [[wire, 'up'] as [Wire, 'up']] : []), ...(wire.down.length ? [[wire, 'down'] as [Wire, 'down']] : [])]);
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
    this.frames++; wire.said++;
    if (data === 'ping') { wire.down.push('pong'); return; }
    const message = JSON.parse(data), list = this.lists.get(wire.id);
    if (!wire.accepted) {
      if (message.type !== 'hello' || !list || hash(message.key) !== wire.id) { this.shut(wire, 4404); return; }
      wire.accepted = true; list.sockets.add(wire);
      wire.down.push(JSON.stringify({ type: 'list', items: list.items }));
    } else if (!list) {
      this.shut(wire, 4410);
    } else if (message.type === 'stop') {
      if (message.owner !== list.owner) return;
      this.lists.delete(wire.id);
      for (const other of [...list.sockets]) this.shut(other, 4410);
    } else if (message.type === 'change') {
      this.changes.push(message.changes);
      const after = applied(list.items, message.changes);
      if (this.full || after.length > 100) { wire.down.push(JSON.stringify({ type: 'refused', n: message.n, reason: this.full ? 'full' : 'many' })); return; }
      const ids: string[] = [...new Set<string>(message.changes.map((change: Change) => (change.op === 'put' ? change.item.id : change.id)))];
      const altered = ids.filter(id => JSON.stringify(list.items.find(item => item.id === id)) !== JSON.stringify(after.find(item => item.id === id)));
      list.items = after;
      const items = after.filter(({ id }) => altered.includes(id)), gone = altered.filter(id => !after.some(item => item.id === id));
      for (const other of list.sockets) {
        if (other === wire) other.down.push(JSON.stringify({ type: 'changed', items, gone, n: message.n }));
        else if (altered.length) other.down.push(JSON.stringify({ type: 'changed', items, gone }));
      }
    }
  }
  /** The only list there is, for tests that make one. */
  get only() { return [...this.lists.values()][0]!; }
  get open() { return this.wires.filter(wire => wire.state !== 'closed'); }
}

/** `navigator.locks` for the tabs of one browser: one holder, a queue, `ifAvailable`, `steal` and a signal. */
class FakeLocks {
  held: { tab: object, reject: (error: unknown) => void } | null = null;
  queue: { tab: object, grant: () => void }[] = [];
  request(tab: object, options: { ifAvailable?: boolean, steal?: boolean, signal?: AbortSignal }, callback: (lock: unknown) => unknown) {
    return new Promise((resolve, reject) => {
      const grant = () => {
        const me = { tab, reject };
        this.held = me;
        const free = () => { if (this.held === me) { this.held = null; this.queue.shift()?.grant(); } };
        Promise.resolve().then(() => callback({ name: LOCK })).then(value => { free(); resolve(value); }, error => { free(); reject(error); });
      };
      if (options.steal) { const old = this.held; this.held = null; old?.reject(new DOMException('stolen', 'AbortError')); grant(); }
      else if (!this.held) grant();
      else if (options.ifAvailable) Promise.resolve().then(() => callback(null)).then(resolve, reject);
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
  function browser({ locks = true, random = () => 0.5 }: { locks?: boolean, random?: () => number } = {}) {
    const data = new Map<string, string>(), manager = locks ? new FakeLocks() : null;
    /** Every write, in order. */
    const writes: string[] = [];
    const tabs: { me: object & { alive: boolean }, heard(key: string): void }[] = [];
    function open({ hidden = false, online = true }: { hidden?: boolean, online?: boolean } = {}) {
      const me = { alive: true, hidden, online, full: false };
      const wires: Wire[] = [];
      let page: (what: 'visible' | 'hidden' | 'online' | 'offline' | 'storage') => void = () => {};
      const told = (key: string) => { for (const other of tabs) if (other.me !== me && other.me.alive) events.push(() => other.heard(key)); };
      const storage = {
        getItem: (key: string) => data.get(key) ?? null,
        setItem: (key: string, value: string) => { writes.push(key); if (data.get(key) === value) return; data.set(key, value); told(key); },
        removeItem: (key: string) => { if (!data.has(key)) return; writes.push(`-${key}`); data.delete(key); told(key); },
      };
      /** What the module needs of the session, on the storage of this browser, as items-store.js does it. */
      const read = (): List => readItems(data.get(ITEMS_KEY) ?? null, now) ?? [];
      let items = read(), saved = true;
      const listeners = new Set<() => void>();
      const tell = () => queueMicrotask(() => { if (me.alive) for (const listener of [...listeners]) listener(); });
      const session = {
        get items() { return items; }, get saved() { return saved; },
        change(change: (items: List) => List) {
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
        storage, locks: manager && { request: (_name, options, callback) => manager.request(me, options, callback) },
        setTimeout: (run, ms) => { const id = ++ids; timers.push({ at: now + ms, id, run: () => { if (me.alive) run(); } }); return id; },
        clearTimeout: id => { timers = timers.filter(timer => timer.id !== id); },
        now: () => now, random, bytes: count => Uint8Array.from({ length: count }, () => Math.floor(Math.random() * 256)), key: async owner => keyFrom(owner), id: async key => hash(key),
        page: { online: () => me.online, hidden: () => me.hidden, origin: ORIGIN, listen: listener => { page = listener; } },
      };
      const sharing: Sharing = makeSharing(session, deps);
      const tab = {
        me, session, sharing, wires,
        get items() { return session.items; },
        get names() { return session.items.map(item => item.name); },
        edit: (change: (items: List) => List) => session.change(change),
        add: (id: string, name: string) => session.change(all => addItem(all, id, name)),
        heard(key: string) { if (key === ITEMS_KEY) { items = read(); tell(); } else page('storage'); },
        show() { me.hidden = false; if (me.alive) page('visible'); },
        hide() { me.hidden = true; page('hidden'); },
        /** The browser says the network is gone; the socket itself says nothing yet. */
        offline() { me.online = false; page('offline'); },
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
    return { open, data, writes, kept: () => JSON.parse(data.get(SHARE_KEY) ?? 'null') as { v: 1, key: string, owner: string | null, base: SharedItem[], sent?: Change[] } | null,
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

describe('sharing a list', () => {
  it('creates it: a key made from the owner, that is not sent, the list sent once, then the connection', async () => {
    const w = world(), one = w.browser(), a = one.open();
    a.add('a0', 'Lait'); a.add('a1', 'Pain');
    expect([a.sharing.state, a.sharing.mine, a.sharing.link, a.sharing.former]).toEqual(['off', false, '', 0]);
    const states: string[] = [];
    a.sharing.on(() => states.push(a.sharing.state));
    expect(await a.sharing.create()).toBe('');
    await w.settle();
    const [post] = w.hub.posts, kept = one.kept()!;
    expect(post!.url).toBe(`${ORIGIN}/api/listes`);
    expect(post!.type).toBe('application/json');
    expect(Object.keys(post!.body).sort()).toEqual(['items', 'owner']);
    expect(post!.body.owner).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(post!.body.items).toEqual(shareItems(a.items, []));
    expect(kept).toEqual({ v: 1, key: keyFrom(post!.body.owner), owner: post!.body.owner, base: post!.body.items });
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
    expect(await w.wait(a.sharing.peek(key))).toBe(3);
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
    expect(await w.wait(c.sharing.peek(key))).toBe(3);
    await w.settle();
    expect([c.sharing.state, c.names, c.live.length, c.sharing.former]).toEqual(['off', ['Sel'], 0, 0]);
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
    expect([b.names, b.sharing.state, b.sharing.mine, b.sharing.former, b.sharing.link]).toEqual([['Lait', 'Pain'], 'synced', false, 3, a.sharing.link]);
    expect(two.kept()).toEqual({ v: 1, key, owner: null, base: w.hub.only.items });
    expect(readItems(two.data.get(FORMER_KEY)!, w.now)!.map(item => item.name)).toEqual(['Sel', 'Poivre', 'Riz']);
    // The list set aside is written before the list is replaced, and the share after.
    const from = two.writes.indexOf(FORMER_KEY);
    expect(two.writes.slice(from, from + 3)).toEqual([FORMER_KEY, ITEMS_KEY, SHARE_KEY]);
    // Joining it again changes nothing, and opens nothing.
    const sockets = w.hub.wires.length;
    expect(await w.wait(b.sharing.join(key))).toBe('');
    expect([w.hub.wires.length, b.sharing.former]).toEqual([sockets, 3]);
    // Bringing the former list back leaves the share: the others keep their list.
    expect(b.sharing.restore()).toBe(true);
    await w.advance(1000);
    expect([b.names, b.sharing.state, b.sharing.former, two.kept(), two.data.has(FORMER_KEY)]).toEqual([['Sel', 'Poivre', 'Riz'], 'off', 0, null, false]);
    expect([sharedNames(w), a.names, w.hub.changes.length]).toEqual([['Lait', 'Pain'], ['Lait', 'Pain'], 0]);
    expect(b.sharing.restore()).toBe(false);
  });
  it('sets nothing aside when there is nothing, and keeps the oldest list set aside', async () => {
    const { w, a, key } = await pair();
    const three = w.browser(), c = three.open();
    expect(await w.wait(c.sharing.join(key))).toBe('');
    expect([c.sharing.former, three.data.has(FORMER_KEY)]).toEqual([0, false]);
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
    expect([d.names, d.sharing.former, d.sharing.link]).toEqual([['Autre liste'], 1, other.sharing.link]);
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
    expect([c.sharing.state, c.names, c.sharing.former, c.sharing.aside]).toEqual(['ended', ['Lait', 'Pain'], 1, 1]);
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
    expect([c.names, c.sharing.state, c.sharing.former, three.kept()]).toEqual([['Sel'], 'off', 0, null]);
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
  it('keeps on each device its prices, its proposals and what it said of a package', async () => {
    const { w, a, b } = await pair();
    a.edit(all => setHolds(choose(all, 'a0', [reference('ean:1'), reference('ean:2')]), 'a0', 'ean:1', 'g', 470));
    b.edit(all => all.map(item => (item.id === 'a1' ? { ...item, references: [reference('ean:9')] } : item)));
    await w.advance(1000);
    // The other device has the choice without the prices, and its own proposal is not sent.
    expect(b.items[0]).toMatchObject({ chosen: true, references: [{ id: 'ean:1', prices: [] }, { id: 'ean:2', prices: [] }] });
    expect(a.items[1]).toMatchObject({ chosen: false, references: [] });
    expect(JSON.stringify(w.hub.changes)).not.toMatch(/prices|holds|coursesu/);
    b.edit(all => setNeed(setTaken(all, new Set(['a0', 'a1']), true, w.now), 'a0', { amount: 3, unit: 'pack' }));
    b.edit(all => choose(all, 'a0', [reference('ean:2', { prices: [] }), reference('ean:3')]));
    await w.advance(1000);
    expect(a.items[0]).toMatchObject({ need: { amount: 3, unit: 'pack' }, taken: expect.any(String), references: [reference('ean:2'), { id: 'ean:3', prices: [] }] });
    expect(b.items[1]).toMatchObject({ chosen: false, references: [reference('ean:9')], taken: expect.any(String) });
    a.edit(all => choose(all, 'a0', [reference('ean:1'), reference('ean:2')]));
    await w.advance(1000);
    expect(b.items[0]!.references.map(one => one.prices.length)).toEqual([0, 0]);
    expect(a.items[0]!.references[0]).toMatchObject({ id: 'ean:1', prices: [{ price: 1.25 }] });
    expect([a.sharing.state, b.sharing.state]).toEqual(['synced', 'synced']);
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
  it('keeps the socket of a hidden page, which still sends, and starts nothing from it', async () => {
    const { w, a, b } = await pair();
    a.hide();
    const sockets = w.hub.wires.length;
    b.add('b0', 'Riz');
    a.add('a2', 'Sel');
    await w.advance(1000);
    // Two articles added at one place at once: every device puts them in the same order.
    expect([a.names, b.names, sharedNames(w), w.hub.wires.length]).toEqual([['Lait', 'Pain', 'Sel', 'Riz'], ['Lait', 'Pain', 'Sel', 'Riz'], ['Lait', 'Pain', 'Sel', 'Riz'], sockets]);
    a.cut();
    a.add('a3', 'Beurre');
    await w.advance(3_600_000);
    expect([w.hub.wires.length, a.sharing.state, sharedNames(w).length]).toEqual([sockets, 'offline', 4]);
    a.show();
    await w.advance(400);
    expect([w.hub.wires.length, a.sharing.state, b.names]).toEqual([sockets + 1, 'synced', ['Lait', 'Pain', 'Sel', 'Riz', 'Beurre']]);
  });
  it('pings every 4 minutes while the page is seen, and reconnects when no pong came after 10 s', async () => {
    const { w, a } = await pair();
    const [wire] = a.live, frames = () => a.wires.reduce((sum, one) => sum + one.said, 0), before = frames();
    await w.advance(239_000);
    expect(frames()).toBe(before);
    await w.advance(1500);
    expect(frames()).toBe(before + 1);
    await w.advance(480_000);
    expect([frames(), a.live[0], a.sharing.state]).toEqual([before + 3, wire, 'synced']);
    // Hidden: no ping. Seen again: one at once, since nothing says the socket outlived the sleep.
    a.hide();
    await w.advance(300_000);
    expect(frames()).toBe(before + 3);
    a.show();
    await w.settle();
    expect(frames()).toBe(before + 4);
    // The connection dies without a word.
    a.freeze();
    await w.advance(240_000);
    expect(a.live[0]).toBe(wire);
    await w.advance(9000);
    expect(a.live[0]).toBe(wire);
    await w.advance(1000 + 1000);
    expect(a.live).toHaveLength(1);
    expect(a.live[0]).not.toBe(wire);
    expect(a.sharing.state).toBe('synced');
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
    w.hub.only.items = [...w.hub.only.items, { id: 'x', pos: 1000, name: 'Un de trop ailleurs', words: [], need: null, picks: null, taken: null }].slice(1);
    w.hub.only.items.push({ id: 'y', pos: 1001, name: 'Encore un', words: [], need: null, picks: null, taken: null });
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
    expect(again.sharing.state).toBe('connecting');
    await w.settle();
    expect([again.sharing.state, again.names, one.kept()]).toEqual(['ended', ['Lait', 'Pain'], null]);
    await w.advance(600_000);
    expect(again.live).toHaveLength(0);
  });
});

describe('several tabs of one browser', () => {
  it('lets one tab hold the connection; the other changes the saved list, and takes over when the first closes', async () => {
    const { w, one, a, b } = await pair();
    const second = one.open();
    await w.settle();
    expect([a.sharing.state, second.sharing.state, second.sharing.mine, second.sharing.link, second.live.length]).toEqual(['synced', 'elsewhere', true, a.sharing.link, 0]);
    second.add('s0', 'Riz');
    b.add('b0', 'Sel');
    await w.advance(1000);
    expect([b.names, second.names, a.names]).toEqual([['Lait', 'Pain', 'Sel', 'Riz'], ['Lait', 'Pain', 'Sel', 'Riz'], ['Lait', 'Pain', 'Sel', 'Riz']]);
    expect(w.hub.only.sockets.size).toBe(2);
    a.close();
    await w.settle();
    expect([second.sharing.state, second.live.length, w.hub.only.sockets.size]).toEqual(['synced', 1, 2]);
    second.add('s1', 'Beurre');
    await w.advance(1000);
    expect(b.names).toContain('Beurre');
    expect(one.kept()!.base).toEqual(w.hub.only.items);
  });
  it('gives the connection to the tab that is looked at', async () => {
    const { w, one, a, b } = await pair();
    const second = one.open({ hidden: true });
    await w.settle();
    w.hub.auto = false;
    a.add('a2', 'Riz');
    await w.advance(300);
    // The first tab goes to sleep with a change on its way; the second is looked at.
    a.hide();
    second.show();
    w.hub.auto = true;
    await w.advance(1000);
    expect([second.sharing.state, a.sharing.state, a.live.length, second.live.length]).toEqual(['synced', 'elsewhere', 0, 1]);
    expect([b.names, w.hub.only.sockets.size]).toEqual([['Lait', 'Pain', 'Riz'], 2]);
    a.show();
    await w.settle();
    expect([second.sharing.state, a.sharing.state, w.hub.only.sockets.size]).toEqual(['elsewhere', 'synced', 2]);
  });
  it('lets a tab that is seen connect when the hidden one lost its socket', async () => {
    const { w, one, a, b } = await pair();
    const second = one.open();
    await w.settle();
    a.hide();
    a.cut();
    await w.settle();
    expect([a.sharing.state, second.sharing.state]).toEqual(['elsewhere', 'synced']);
    second.add('s0', 'Riz');
    await w.advance(1000);
    expect(b.names).toEqual(['Lait', 'Pain', 'Riz']);
  });
  it('tells every tab when one joins, leaves or stops', async () => {
    const { w, one, two, a, b, key } = await pair();
    const second = one.open(), other = two.open();
    await w.settle();
    other.sharing.leave();
    await w.settle();
    expect([b.sharing.state, other.sharing.state, b.live.length, w.hub.only.sockets.size]).toEqual(['off', 'off', 0, 1]);
    expect(await w.wait(other.sharing.join(key))).toBe('');
    await w.settle();
    expect([b.sharing.state, other.sharing.state, b.sharing.link]).toEqual(['elsewhere', 'synced', a.sharing.link]);
    // The tab that does not hold the connection stops the share for everybody.
    expect(await w.wait(second.sharing.stop())).toBe('');
    await w.settle();
    expect([a.sharing.state, second.sharing.state, other.sharing.state, b.sharing.state]).toEqual(['ended', 'ended', 'ended', 'off']);
    expect([one.kept(), two.kept(), w.hub.open.length]).toEqual([null, null, 0]);
  });
  it('still ends with one list when the browser has no locks and each tab connects', async () => {
    const w = world(), one = w.browser({ locks: false }), two = w.browser(), a = one.open(), second = one.open(), b = two.open();
    a.add('a0', 'Lait');
    await a.sharing.create();
    await w.settle();
    expect(await w.wait(b.sharing.join(one.kept()!.key))).toBe('');
    await w.settle();
    expect([a.sharing.state, second.sharing.state, w.hub.only.sockets.size]).toEqual(['synced', 'synced', 3]);
    a.add('a1', 'Pain'); second.add('s0', 'Riz'); b.add('b0', 'Sel');
    await w.advance(100);
    second.edit(all => renameItem(all, 'a0', 'Lait entier'));
    b.edit(all => setNeed(all, 'a0', { amount: 2, unit: 'pack' }));
    await w.advance(2000);
    expect(a.items).toEqual(second.items);
    expect(shareItems(a.items, w.hub.only.items)).toEqual(w.hub.only.items);
    expect(shareItems(b.items, w.hub.only.items)).toEqual(w.hub.only.items);
    expect(b.items).toMatchObject([{ name: 'Lait entier', need: { amount: 2, unit: 'pack' } }, {}, {}, {}]);
    const said = w.hub.changes.length;
    await w.advance(40_000);
    expect(w.hub.changes.length).toBe(said);
  });
});

function seeded(seed: number) {
  return () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

describe.each([[2, true], [3, true], [3, false]])('%i tabs of as many devices or of one without locks (%s), against the model of the server, in random orders', (count, apart) => {
  it('all end with the same shared articles, and stop talking', async () => {
    const pool = ['Lait', 'Pain', 'Riz', 'Sel', 'Beurre', 'Œufs', 'lait', 'PAIN'];
    for (let seed = 1; seed <= 80; seed++) {
      const next = seeded(seed * 7919 + count), below = (max: number) => Math.floor(next() * max);
      const w = world(), first = w.browser({ locks: false, random: next });
      // Without locks, two tabs of the first browser both connect; the last tab is always another device.
      const tabs = [first.open(), ...Array.from({ length: count - 1 }, (_, at) => (apart || at === count - 2 ? w.browser({ random: next }) : first).open())];
      tabs[0]!.add('t0-x', 'Farine');
      expect(await tabs[0]!.sharing.create()).toBe('');
      await w.settle();
      const key = first.kept()!.key;
      for (const tab of tabs.slice(1)) if (tab.sharing.state === 'off') expect(await w.wait(tab.sharing.join(key))).toBe('');
      await w.settle();
      w.hub.auto = false;
      let made = 0;
      for (let at = 0; at < 120; at++) {
        const nth = below(count), tab = tabs[nth]!, kind = below(14), some = tab.items[below(tab.items.length)];
        if (kind === 0 || (!some && kind < 6)) tab.add(`t${nth}-${made++}`, pool[below(pool.length)]!);
        else if (kind === 1) tab.edit(all => renameItem(all, some!.id, pool[below(pool.length)]!));
        else if (kind === 2) tab.edit(all => removeItem(all, some!.id));
        else if (kind === 3) tab.edit(all => setNeed(all, some!.id, below(3) ? { amount: 1 + below(3), unit: 'pack' } : null));
        else if (kind === 4) tab.edit(all => setTaken(all, new Set([some!.id]), !some!.taken, w.now));
        else if (kind === 5) tab.edit(all => choose(all, some!.id, below(3) ? [reference(`ean:${below(4)}`)] : []));
        else if (kind < 9) await w.advance(below(400));
        else if (kind < 13) { const waiting = w.hub.waiting(); if (waiting.length) w.hub.deliver(...waiting[below(waiting.length)]!); await w.settle(); }
        else tab.cut();
      }
      // Everything is delivered, and every lost connection is back.
      w.hub.auto = true;
      await w.advance(400_000);
      const list = w.hub.only.items;
      for (const tab of tabs) {
        expect(tab.sharing.state, `seed ${seed}`).toBe('synced');
        expect(shareItems(tab.items, list), `seed ${seed}`).toEqual(list);
      }
      // Then only pings: no change, no new socket.
      const said = w.hub.changes.length, sockets = w.hub.wires.length, frames = w.hub.frames;
      await w.advance(2_880_000);
      expect([w.hub.changes.length, w.hub.wires.length], `seed ${seed}`).toEqual([said, sockets]);
      expect(w.hub.frames - frames, `seed ${seed}`).toBe(12 * count);
    }
  }, 60_000);
});
