import { SELF, evictDurableObject, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { BLOCK, FREE, KEPT_MS, LAST, LIST_ROWS, MAX_LIST, WEIGHT, nameOf, ownerKey, type SharedItem, type SharedStore } from "../src/shared-list";

const DAY_MS = 86_400_000, LIMIT = env.SHARED_ROWS_A_DAY, MOST = Math.floor(LIMIT * (1 - LAST));
/** The rows that the weight of a list costs. */
const weight = (items: unknown) => Math.floor(new TextEncoder().encode(typeof items === "string" ? items : JSON.stringify(items)).byteLength / WEIGHT);
// Storage is shared by the tests of this file and the budget is one for a day: each test has its own day.
let days = 0;
const newDay = () => vi.setSystemTime(Date.UTC(2031, 0, 1, 8) + days++ * 200 * DAY_MS);
beforeAll(() => { vi.useFakeTimers({ toFake: ["Date"] }); });
afterAll(() => { vi.useRealTimers(); });

let keys = 0;
const newKey = () => `${keys++}`.padStart(32, "k");
const item = (id: string, more: Partial<SharedItem> = {}): SharedItem => ({ id, pos: 1, name: `article ${id}`, words: [], need: null, picks: null, taken: null, ...more });
const price = (store: string, more: object = {}) => ({ store, price: 1.5, unit: "€/kg", at: "2031-01-01T08:00:00.000Z", ...more });
const pick = (id: string, more: object = {}) => ({ id, name: `Product ${id}`, brand: "Brand", quantity: "1 kg", prices: [price("s1")], ...more });
const store = (key: string, more: Partial<SharedStore> = {}): SharedStore => ({ brand: "brand", channel: "drive", key, name: `Store ${key}`, address: "1 rue des Tests",
  identification: "store_id", area: { city: "Ville", postcode: "75001" }, ...more });
const budget = () => exports.Budget.getByName("budget");
const listOf = async (key: string) => exports.SharedList.getByName(await nameOf(key));

function post(body: unknown, type = "application/json") {
  return SELF.fetch("https://example.com/api/listes", { method: "POST", headers: { "content-type": type }, body: typeof body === "string" ? body : JSON.stringify(body) });
}

/** A new list, and what names it. */
async function shared(items: SharedItem[] = []) {
  const owner = newKey(), key = await ownerKey(owner);
  expect((await post({ owner, items })).status).toBe(201);
  return { key, owner, name: await nameOf(key) };
}

/** A socket of the list, with what it receives in order: messages, `pong`, then `{closed: code}`. */
async function connect(name: string, key?: string) {
  const response = await SELF.fetch(`https://example.com/api/listes/${name}/direct`, { headers: { upgrade: "websocket" } });
  expect(response.status).toBe(101);
  const socket = response.webSocket!, got: unknown[] = [], waiting: ((value: unknown) => void)[] = [];
  const push = (value: unknown) => { const next = waiting.shift(); if (next) next(value); else got.push(value); };
  socket.addEventListener("message", event => push(event.data === "pong" ? "pong" : JSON.parse(event.data as string)));
  socket.addEventListener("close", event => push({ closed: event.code }));
  socket.accept();
  const device = {
    say: (message: unknown) => socket.send(typeof message === "string" || message instanceof ArrayBuffer ? message : JSON.stringify(message)),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    next: () => new Promise<any>(resolve => (got.length ? resolve(got.shift()) : waiting.push(resolve))),
    /** Sends changes and gives the answer. */
    change: (n: number, ...changes: unknown[]) => { device.say({ type: "change", n, changes }); return device.next(); },
  };
  if (key) { device.say({ type: "hello", key }); expect((await device.next()).type).toBe("list"); }
  return device;
}

/** What the list holds for a device that arrives. */
async function read(name: string, key: string): Promise<SharedItem[]> {
  const device = await connect(name), list = (device.say({ type: "hello", key }), await device.next());
  return list.items;
}

/** Every write of an object, in the order they happen: the cursors of its SQL, and one row for each alarm set or removed, as
 * the pricing page counts them. Lost when the object leaves memory: watch again then. */
type Write = { list: boolean; rows: () => number; read?: () => number; charged?: number };
function watch(stub: DurableObjectStub, writes: Write[], list: boolean) {
  return runInDurableObject(stub, (_, state) => {
    const { storage } = state, { sql } = storage, exec = sql.exec.bind(sql), setAlarm = storage.setAlarm.bind(storage), deleteAll = storage.deleteAll.bind(storage);
    sql.exec = ((query: string, ...bindings: unknown[]) => {
      const cursor = exec(query, ...bindings);
      // The Budget writes what the day was charged so far as the last value of its only INSERT.
      writes.push({ list, rows: () => cursor.rowsWritten, read: () => cursor.rowsRead, ...(!list && query.startsWith("INSERT") && { charged: bindings[1] as number }) });
      return cursor;
    }) as typeof sql.exec;
    storage.setAlarm = (...args: Parameters<typeof setAlarm>) => { writes.push({ list, rows: () => 1 }); return setAlarm(...args); };
    storage.deleteAll = (...args: Parameters<typeof deleteAll>) => { writes.push({ list, rows: () => 1 }); return deleteAll(...args); };
  });
}

/** What was charged and what was written, after checking that no write of a list came before its payment. */
function account(writes: Write[]) {
  let written = 0, charged = 0, list = 0;
  for (const write of writes) {
    charged = write.charged ?? charged;
    written += write.rows();
    if (write.list) list += write.rows();
    if (write.list && write.rows()) expect(written, "a row written before it was paid").toBeLessThanOrEqual(charged);
  }
  return { written, charged, list };
}

/** What a stretch of messages cost: the rows that the lists wrote and read, and the calls of the Budget, which makes two SELECT each. */
function cost(writes: Write[]) {
  const sum = (all: Write[], of: "rows" | "read") => all.reduce((total, write) => total + (write[of]?.() ?? 0), 0);
  const lists = writes.filter(write => write.list), calls = writes.filter(write => !write.list && write.read && write.charged === undefined);
  return { written: sum(lists, "rows"), read: sum(lists, "read"), calls: calls.filter(call => !call.rows()).length / 2 };
}

const spent = () => runInDurableObject(budget(), (_, state) => state.storage.sql.exec<{ day: string; rows: number }>("SELECT day, rows FROM spent").one());
const paid = (stub: DurableObjectStub) => runInDurableObject(stub, (_, state) => state.storage.sql.exec<{ paid: number }>("SELECT paid FROM list").one().paid);
const stored = (stub: DurableObjectStub) => runInDurableObject(stub, (_, state) => state.storage.sql.exec<{ items: string }>("SELECT items FROM list").one().items);
const tables = (stub: DurableObjectStub) => runInDurableObject(stub, (_, state) => state.storage.sql.exec("SELECT name FROM sqlite_master WHERE name = 'list'").toArray().length);

describe("the budget of rows", () => {
  it("charges every row before it is written, over a scripted day, a new day and the alarm", async () => {
    newDay();
    const owner = newKey(), key = await ownerKey(owner), name = await nameOf(key), list = await listOf(key);
    const writes: Write[] = [];
    await watch(budget(), writes, false);
    await watch(list, writes, true);

    // An address that names no list: read, refused, and nothing written anywhere.
    const nobody = await connect(name);
    nobody.say({ type: "hello", key });
    expect(await nobody.next()).toEqual({ closed: 4404 });
    expect(account(writes)).toEqual({ written: 0, charged: 0, list: 0 });
    expect(await tables(list)).toBe(0);

    // The creation of 100 articles: the table, the row and the alarm of the list; the table and the row of the Budget.
    const items = Array.from({ length: 100 }, (_, at) => item(`a${at}`, { pos: at }));
    expect((await post({ owner, items })).status).toBe(201);
    let heavy = weight({ items, stores: [] });
    expect(heavy).toBeGreaterThan(0);
    expect(account(writes)).toEqual({ written: 4 + 3, charged: BLOCK + 3, list: 4 });
    // Nothing is lost during a day: what was charged is what was written, what the list weighs and what it may still write.
    expect(await paid(list)).toBe(BLOCK - 4 - heavy);

    // Many changes, of one article or of all of them: one row each.
    const device = await connect(name, key), other = await connect(name, key);
    let before = heavy;
    for (let n = 0; n < 120; n++) {
      const changes = n % 10 ? [{ op: "set", id: `a${n % 100}`, fields: { taken: `2031-01-01T08:00:${n}` } }]
        : items.map(({ id }) => ({ op: "set", id, fields: { pos: n + Math.random() } }));
      expect(await device.change(n, ...changes)).toMatchObject({ type: "changed", n, gone: [] });
      expect((await other.next()).type).toBe("changed");
      const now = weight(await stored(list));
      heavy += Math.max(0, now - before);
      before = now;
    }
    let { written, charged, list: rows } = account(writes);
    expect(rows).toBe(4 + 120);
    expect(heavy).toBeGreaterThan(weight({ items, stores: [] }));
    expect(charged).toBe(written + heavy + await paid(list));
    expect((await spent()).rows).toBe(charged);

    // Changes that alter nothing: no row, no call.
    for (let n = 0; n < 10; n++) {
      expect(await device.change(n, { op: "set", id: "a1", fields: { name: "article a1" } }, { op: "del", id: "nobody" }, { op: "set", id: "nobody", fields: {} }))
        .toEqual({ type: "changed", items: [], gone: [], n });
    }
    expect(account(writes)).toEqual({ written, charged, list: rows });

    // A new day: what was paid is lost, the first use pushes the alarm back, once, and pays again for what the list weighs.
    vi.setSystemTime(Date.now() + DAY_MS);
    writes.length = 0;
    heavy = weight(await stored(list));
    expect(await device.change(1, { op: "del", id: "nobody" })).toEqual({ type: "changed", items: [], gone: [], n: 1 });
    expect(account(writes)).toEqual({ written: 2 + 1, charged: Math.ceil((2 + heavy) / BLOCK) * BLOCK + 1, list: 2 });
    expect(await device.change(2, { op: "del", id: "a0" }, { op: "del", id: "nobody" })).toEqual({ type: "changed", items: [], gone: ["a0"], n: 2 });
    expect(await other.next()).toEqual({ type: "changed", items: [], gone: ["a0"] });
    expect(await read(name, key)).toHaveLength(99);
    ({ written, charged } = account(writes));
    expect(written).toBe(2 + 1 + 1);
    expect(charged).toBe(written + heavy + await paid(list));
    expect(await spent()).toEqual({ day: new Date().toISOString().slice(0, 10), rows: charged });
    expect(await runInDurableObject(list, (_, state) => state.storage.getAlarm())).toBe(Date.now() + KEPT_MS);

    // The alarm, ninety days later: the row and the alarm go, paid on that day, and no more than they are.
    vi.setSystemTime(Date.now() + KEPT_MS);
    writes.length = 0;
    expect(await runDurableObjectAlarm(list)).toBe(true);
    expect(await device.next()).toEqual({ closed: 4410 });
    expect(await other.next()).toEqual({ closed: 4410 });
    expect(account(writes)).toEqual({ written: 2 + 1, charged: 2 + 1, list: 2 });
    expect(await tables(list)).toBe(0);
    const late = await connect(name);
    late.say({ type: "hello", key });
    expect(await late.next()).toEqual({ closed: 4404 });
    expect(account(writes).written).toBe(3);
  });

  it("never goes over the rows of a day, whatever is asked", async () => {
    newDay();
    const first = await shared([item("a")]);
    let made = 1;
    for (;; made++) {
      const response = await post({ owner: newKey(), items: [] });
      if (response.status !== 201) { expect([response.status, await response.json()]).toEqual([429, { error: "full" }]); break; }
    }
    expect(made).toBe(Math.floor(MOST / (BLOCK + 1)));
    const { rows } = await spent();
    expect(rows).toBeLessThanOrEqual(MOST);
    expect(rows).toBeGreaterThan(MOST - BLOCK - 1);

    // A list goes on with what it paid, then waits: reading stays, and so does a change that alters nothing.
    const device = await connect(first.name, first.key), stub = await listOf(first.key);
    for (let n = 0; n < BLOCK - 4; n++) expect((await device.change(n, { op: "set", id: "a", fields: { pos: n + 2 } })).type).toBe("changed");
    expect(await paid(stub)).toBe(0);
    expect(await device.change(7, { op: "set", id: "a", fields: { pos: 0 } }, { op: "put", item: item("b") })).toEqual({ type: "refused", n: 7, reason: "full" });
    expect(await device.change(8, { op: "del", id: "nobody" })).toEqual({ type: "changed", items: [], gone: [], n: 8 });
    expect(await read(first.name, first.key)).toEqual([item("a", { pos: BLOCK - 3 })]);
    expect((await spent()).rows).toBe(rows);

    // Who shared it can still take it back, for the rows that it writes and the one of the Budget.
    device.say({ type: "stop", owner: first.owner });
    expect(await device.next()).toEqual({ closed: 4410 });
    expect([await tables(stub), (await spent()).rows]).toEqual([0, rows + 3]);

    // Removals stop at the rows of the day, like everything.
    expect(await budget().take(LIMIT - rows - 3, true)).toBeNull();
    expect(await budget().take(LIMIT - rows - 5, true)).toBe(new Date().toISOString().slice(0, 10));
    expect((await spent()).rows).toBe(LIMIT - 1);
    for (const [asked, last] of [[1, true], [0, false], [-LIMIT, true], [0.5, true], [NaN, true]] as const) expect(await budget().take(asked, last)).toBeNull();
    expect((await spent()).rows).toBe(LIMIT - 1);

    // The next day has its own rows.
    vi.setSystemTime(Date.now() + DAY_MS);
    await shared();
    expect((await spent()).rows).toBe(BLOCK + 1);
  }, 60_000);

  it("stops a list that writes without end, and it alone, however often it leaves memory", async () => {
    newDay();
    const owner = newKey(), key = await ownerKey(owner), name = await nameOf(key), stub = await listOf(key), writes: Write[] = [];
    await watch(budget(), writes, false);
    await watch(stub, writes, true);
    expect((await post({ owner, items: [item("a")] })).status).toBe(201);
    const device = await connect(name, key);
    let n = 0;
    // As two tabs that answer each other would do, slowly enough for the object to sleep now and then.
    for (;; n++) {
      if (n % 100 === 99) { await evictDurableObject(stub); await watch(stub, writes, true); }
      if ((await device.change(n, { op: "set", id: "a", fields: { pos: n + 2 } })).type === "refused") break;
    }
    // 1 500 rows in all: the four of the creation, then one for each change. The Budget adds one for each block.
    expect(n).toBe(LIST_ROWS - 4);
    const { written, charged } = account(writes), blocks = LIST_ROWS / BLOCK;
    expect([charged, written, await paid(stub)]).toEqual([LIST_ROWS + blocks, LIST_ROWS + blocks, 0]);
    expect((await spent()).rows).toBe(charged);
    // What it bought is beside the day, not in the list.
    expect(await runInDurableObject(stub, (_, state) => state.storage.sql.exec("SELECT day, items FROM list").one()))
      .toEqual({ day: `${new Date().toISOString().slice(0, 10)} ${LIST_ROWS}`, items: JSON.stringify({ items: [item("a", { pos: n + 1 })], stores: [] }) });
    await evictDurableObject(stub);
    expect(await device.change(n, { op: "set", id: "a", fields: { pos: 0 } })).toEqual({ type: "refused", n, reason: "full" });
    expect((await spent()).rows).toBe(charged);
    // The others go on; so does this one the next day, from nothing.
    const other = await shared([item("b")]), calm = await connect(other.name, other.key);
    expect((await calm.change(1, { op: "del", id: "b" })).gone).toEqual(["b"]);
    vi.setSystemTime(Date.now() + DAY_MS);
    await evictDurableObject(stub);
    expect((await device.change(1, { op: "del", id: "a" })).gone).toEqual(["a"]);
    expect(await runInDurableObject(stub, (_, state) => state.storage.sql.exec("SELECT day, paid FROM list").one())).toEqual({ day: `${new Date().toISOString().slice(0, 10)} ${BLOCK}`, paid: BLOCK - 2 });
    // A row of a former version has the day alone: it bought nothing yet, as far as anybody knows.
    await runInDurableObject(stub, (_, state) => { state.storage.sql.exec("UPDATE list SET day = ?, paid = 0, items = '[]'", new Date().toISOString().slice(0, 10)); });
    await evictDurableObject(stub);
    expect((await device.change(2, { op: "put", item: item("c") })).items).toEqual([item("c")]);
    expect(await runInDurableObject(stub, (_, state) => state.storage.sql.exec("SELECT day, paid FROM list").one())).toEqual({ day: `${new Date().toISOString().slice(0, 10)} ${BLOCK}`, paid: BLOCK - 1 });
  }, 30_000);

  it("charges what a list weighs, at its creation and when it grows", async () => {
    newDay();
    const picks = Array(10).fill({ id: "p".repeat(60), name: "é".repeat(60), brand: "b".repeat(20), quantity: "1 kg" });
    const items = Array.from({ length: 100 }, (_, at) => item(`a${at}`, { picks })), owner = newKey(), key = await ownerKey(owner), list = await listOf(key), writes: Write[] = [];
    // What is kept: the articles, their products in the shape of today, and no store.
    const heavy = weight({ items: items.map(one => ({ ...one, picks: { chosen: true, list: picks.map(product => ({ ...product, prices: [] })) } })), stores: [] });
    const blocks = Math.ceil((4 + heavy) / BLOCK) * BLOCK;
    expect(heavy).toBeGreaterThan(80);
    await watch(budget(), writes, false);
    await watch(list, writes, true);
    expect((await post({ owner, items })).status).toBe(201);
    expect(weight(await stored(list))).toBe(heavy);
    // Never less than the rows really written: those, the weight, and what the list may still write. A new day: nothing was charged before.
    expect(account(writes).list).toBe(4);
    expect((await spent()).rows).toBe(blocks + 1);
    expect(await paid(list)).toBe(blocks - 4 - heavy);

    const device = await connect(await nameOf(key), key), left = await paid(list), more = item("more", { picks });
    // Lighter, or no heavier: the row only.
    expect((await device.change(1, { op: "del", id: "a0" }, { op: "del", id: "a2" }, { op: "set", id: "a1", fields: { picks: null } })).gone).toEqual(["a0", "a2"]);
    expect((await paid(list) - left + 1 + BLOCK) % BLOCK).toBe(0);
    // Heavier, by articles or by stores: the row, and each 2 000 bytes that it grew by.
    let grown = 0, now = weight(await stored(list));
    const stores = Array.from({ length: 20 }, (_, at) => store(`s${at}`, { address: "é".repeat(300) }));
    for (const changes of [[{ op: "put", item: more }, { op: "put", item: { ...more, id: "more2" } }], [{ op: "stores", stores }]]) {
      expect((await device.change(2, ...changes)).type).toBe("changed");
      const after = weight(await stored(list));
      expect(after).toBeGreaterThan(now);
      [grown, now] = [grown + after - now, after];
    }
    // The same stores again: nothing.
    expect(await device.change(3, { op: "stores", stores })).toEqual({ type: "changed", items: [], gone: [], n: 3 });
    const { written, charged } = account(writes);
    expect([charged, charged]).toEqual([(await spent()).rows, written + heavy + grown + await paid(list)]);
  });

  it("applies one after the other two messages that both wait for the budget", async () => {
    newDay();
    const { key, name } = await shared(), device = await connect(name, key);
    // A new day: nothing is paid, and the first message has to ask.
    vi.setSystemTime(Date.now() + DAY_MS);
    device.say({ type: "change", n: 1, changes: [{ op: "put", item: item("a") }] });
    device.say({ type: "change", n: 2, changes: [{ op: "set", id: "a", fields: { name: "second" } }] });
    device.say({ type: "change", n: 3, changes: [{ op: "del", id: "a" }, { op: "put", item: item("b") }] });
    expect(await device.next()).toEqual({ type: "changed", items: [item("a")], gone: [], n: 1 });
    expect(await device.next()).toEqual({ type: "changed", items: [item("a", { name: "second" })], gone: [], n: 2 });
    expect(await device.next()).toEqual({ type: "changed", items: [item("b")], gone: ["a"], n: 3 });
    // One block for the three of them.
    expect((await spent()).rows).toBe(BLOCK + 1);
    expect(await paid(await listOf(key))).toBe(BLOCK - 4);
  });
});

describe("POST /api/listes", () => {
  it("creates a list once, and refuses what is not one", async () => {
    newDay();
    const owner = newKey(), key = await ownerKey(owner), good = { owner, items: [item("b", { pos: 2 }), item("a", { pos: 2 }), item("c", { pos: -1 })] };
    const created = await post(good);
    expect([created.status, await created.json(), created.headers.get("cache-control")]).toEqual([201, { ok: true }, "no-store"]);
    expect([(await post(good)).status, await (await post({ owner, items: [] })).json()]).toEqual([409, { error: "exists" }]);
    // Sorted by pos, then id.
    expect((await read(await nameOf(key), key)).map(({ id }) => id)).toEqual(["c", "a", "b"]);

    const before = (await spent()).rows;
    const bad: unknown[] = [null, [], "{", {}, { ...good, owner: "short" }, { ...good, owner: 5 }, { ...good, owner: `${newKey()}=` }, { owner: newKey(), items: {} },
      { owner: newKey(), items: [item("a"), item("a")] }, { owner: newKey(), items: Array.from({ length: 101 }, (_, at) => item(`${at}`)) },
      { owner: newKey(), items: [{ ...item("a"), name: "x" }] }, { owner: newKey() }, { key: newKey(), items: [] }];
    for (const body of bad) expect([(await post(body)).status, body]).toEqual([400, body]);
    // Another site can only send what needs no preflight.
    expect((await post({ ...good, owner: newKey() }, "text/plain")).status).toBe(400);
    const large = await post({ owner: newKey(), items: [], more: "x".repeat(200_000) });
    expect([large.status, await large.json()]).toEqual([413, { error: "large" }]);
    expect((await spent()).rows).toBe(before);
  });

  it("makes the key of a list from its owner", async () => {
    // The vector that the page tests too.
    const owner = "owner-of-a-list-for-the-tests-01", key = await ownerKey(owner);
    expect([key, await nameOf(key)]).toEqual(["wgUGE8ViSRanzg-dGelKdUjd-yLcPWTV", "bea4281a2dde11d5033d900b37c6e7f318a0ef0a9ef440183921c312d65fa797"]);
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(owner)));
    expect(Uint8Array.from(atob(key.replaceAll("-", "+").replaceAll("_", "/")), character => character.charCodeAt(0))).toEqual(hash.subarray(0, 24));
    for (let at = 0; at < 200; at++) expect(await ownerKey(newKey() + at)).toMatch(/^[A-Za-z0-9_-]{32}$/);
  });

  it("answers 426 without an upgrade, and 404 for what does not name a list", async () => {
    const name = await nameOf(newKey());
    const plain = await SELF.fetch(`https://example.com/api/listes/${name}/direct`);
    expect([plain.status, plain.headers.get("cache-control")]).toEqual([426, "no-store"]);
    for (const [path, method] of [[`/api/listes/${name.toUpperCase()}/direct`, "GET"], [`/api/listes/${name}0/direct`, "GET"], [`/api/listes/${name}`, "GET"],
      [`/api/listes/${name}/direct`, "POST"], ["/api/listes", "GET"], ["/api/listes/__proto__/direct", "GET"]]) {
      expect([(await SELF.fetch(`https://example.com${path}`, { method, headers: method === "GET" ? { upgrade: "websocket" } : {} })).status, path, method]).toEqual([404, path, method]);
    }
  });
});

describe("the socket of a list", () => {
  it("tells nothing and takes nothing before a right key", async () => {
    newDay();
    const { key, name } = await shared([item("a")]);
    const hellos: unknown[] = [{ type: "hello", key: newKey() }, { type: "hello" }, { type: "hello", key: [key] }, { type: "hello", key: `${key}x` },
      { type: "change", n: 1, changes: [{ op: "del", id: "a" }] }, { type: "stop", owner: key }, "{", "x".repeat(200_001), new ArrayBuffer(8), "null"];
    for (const hello of hellos) {
      const device = await connect(name);
      device.say(hello);
      expect(await device.next()).toEqual({ closed: 4404 });
    }
    expect(await read(name, key)).toEqual([item("a")]);
    // The same answer where there is no list.
    const nobody = await connect(await nameOf(newKey()));
    nobody.say({ type: "hello", key });
    expect(await nobody.next()).toEqual({ closed: 4404 });
  });

  it("closes on what it cannot read, a second hello included", async () => {
    newDay();
    const { key, name } = await shared([item("a")]);
    const unreadable: unknown[] = [{ type: "hello", key }, "{", "[]", "null", "x".repeat(200_001), `{"type":"change","n":1,"changes":[],"more":"${"x".repeat(200_000)}"}`,
      new ArrayBuffer(8), new TextEncoder().encode(JSON.stringify({ type: "change", n: 1, changes: [{ op: "del", id: "a" }] })).buffer, { type: "other" },
      { type: "change", changes: [{ op: "del", id: "a" }] }, { type: "change", n: "1", changes: [{ op: "del", id: "a" }] },
      '{"type":"change","n":1e999,"changes":[{"op":"del","id":"a"}]}', `${"[".repeat(100_000)}`];
    for (const message of unreadable) {
      const device = await connect(name, key);
      device.say(message);
      expect(await device.next()).toEqual({ closed: 4400 });
    }
    expect(await read(name, key)).toEqual([item("a")]);
  });

  it("refuses a whole message for one change that is not as it should be", async () => {
    newDay();
    const { key, name } = await shared([item("a")]), device = await connect(name, key);
    const good = item("b"), old = { id: "p", name: "Product", brand: "", quantity: "1 kg" }, one = pick("p"), picks = (...list: unknown[]) => ({ ...good, picks: { chosen: true, list } });
    const prices = (...all: unknown[]) => picks({ ...one, prices: all }), stores = (...all: unknown[]) => ({ op: "stores", stores: all });
    const badItems: unknown[] = [null, "b", [good], { ...good, id: "" }, { ...good, id: "x".repeat(61) }, { ...good, id: 1 }, { ...good, pos: "1" }, { ...good, pos: null },
      { ...good, name: "x" }, { ...good, name: "x".repeat(81) }, { ...good, words: "ab" }, { ...good, words: ["a"] }, { ...good, words: [1] }, { ...good, words: Array(6).fill("ab") },
      { ...good, words: ["x".repeat(101)] }, { ...good, need: {} }, { ...good, need: { amount: "1", unit: "kg" } }, { ...good, need: { amount: 1, unit: "x".repeat(11) } },
      { ...good, need: [] }, { ...good, picks: [] }, { ...good, picks: {} }, { ...good, picks: Array(11).fill(old) }, { ...good, picks: [{ ...old, brand: null }] },
      { ...good, picks: [{ ...old, name: "x".repeat(201) }] }, { ...good, picks: [null] }, { ...good, picks: "p" }, { ...good, picks: { list: [one] } }, { ...good, picks: { chosen: 1, list: [one] } },
      { ...good, picks: { chosen: true } }, picks(), picks(...Array(11).fill(one)), picks(null), picks(old), picks({ ...one, id: "x".repeat(61) }), picks({ ...one, quantity: 1 }),
      picks({ ...one, holds: [] }), picks({ ...one, holds: { g: "1" } }), picks({ ...one, holds: { piece: null } }), picks({ ...one, prices: {} }), prices(...Array(21).fill(price("s"))),
      prices(null), prices({ ...price("s"), store: 1 }), prices(price("x".repeat(1201))), prices(price("s", { price: "1" })), prices({ store: "s", unit: "", at: "" }),
      prices(price("s", { unit: "x".repeat(101) })), prices(price("s", { at: "x".repeat(41) })), prices(price("s", { at: 5 })), prices(price("s", { url: "x".repeat(501) })),
      prices(price("s", { url: null })), prices(price("s", { catalogue: false })), prices(price("s", { catalogue: "true" })), prices(price("s", { area: null })), prices(price("s", { area: "x".repeat(121) })), { ...good, taken: 5 }, { ...good, taken: "x".repeat(41) },
      ...[[], "x", 1, { unnamed: false }, { banned: "x" }, { banned: [""] }, { banned: [1] }, { banned: ["x".repeat(41)] }, { banned: Array(11).fill("x") }, { made: ["x".repeat(21)] }, { made: {} }, { score: "ab" }, { score: 1 },
        { most: [] }, { most: { sugar: "5" } }, { sort: [null] }, { sort: Array(11).fill("x") }].map(rules => ({ ...good, rules })),
      { id: "b", pos: 1, name: "bb", words: [] }, picks(...Array(10).fill({ ...one, prices: Array(20).fill(price("s", { url: "x".repeat(60) })) }))];
    const bad: unknown[] = [...badItems.map(value => ({ op: "put", item: value })), null, "del", {}, { op: "other", id: "a" }, { op: "del" }, { op: "del", id: 1 }, { op: "del", id: "" },
      { op: "set", id: "a" }, { op: "set", id: "a", fields: [] }, { op: "set", id: 1, fields: {} }, { op: "set", id: "a", fields: { name: "" } }, { op: "set", id: "a", fields: { pos: null } },
      { op: "set", id: "a", fields: { words: [""] } }, { op: "put" }, { op: "set", id: "a", fields: { picks: { chosen: true, list: [] } } },
      { op: "stores" }, { op: "stores", stores: {} }, stores(null), stores(...Array(21).fill(store("s"))), stores({ ...store("s"), brand: "x".repeat(41) }), stores({ ...store("s"), channel: "shop" }),
      stores({ ...store("s"), key: "x".repeat(1001) }), stores({ ...store("s"), name: 5 }), stores({ ...store("s"), address: "x".repeat(301) }), stores({ ...store("s"), identification: "other" }),
      stores({ ...store("s"), area: undefined }), stores({ ...store("s"), area: {} }), stores({ ...store("s"), area: { city: "Ville", postcode: "7500" } }),
      stores({ ...store("s"), area: { city: "Ville", postcode: "75001\n" } }), stores({ ...store("s"), area: { city: "x".repeat(101), postcode: "75001" } }), stores({ ...store("s"), area: [] })];
    for (const [n, change] of bad.entries()) {
      expect([await device.change(n, { op: "put", item: item("c") }, change), change]).toEqual([{ type: "refused", n, reason: "invalid" }, change]);
    }
    // Numbers that JSON can write and that are not finite once read.
    for (const raw of ['{"op":"set","id":"a","fields":{"pos":1e999}}', `{"op":"put","item":${JSON.stringify(item("d")).replace('"pos":1', '"pos":-1e999')}}`,
      `{"op":"set","id":"a","fields":{"need":{"amount":1e999,"unit":"kg"}}}`]) {
      device.say(`{"type":"change","n":5,"changes":[${raw}]}`);
      expect(await device.next()).toEqual({ type: "refused", n: 5, reason: "invalid" });
    }
    for (const changes of [null, {}, "x", [], Array(201).fill({ op: "del", id: "a" })]) {
      device.say({ type: "change", n: 6, changes });
      expect(await device.next()).toEqual({ type: "refused", n: 6, reason: "invalid" });
    }
    expect(await read(name, key)).toEqual([item("a")]);
  });

  it("keeps only what it knows of an article, whatever the keys", async () => {
    newDay();
    const { key, name } = await shared([item("a")]), device = await connect(name, key);
    const full = item("__proto__", { need: { amount: 1.5, unit: "kg" }, picks: { chosen: false, list: [pick("p", { holds: { g: 500, piece: 2 }, prices: [price("s1", { url: "https://example.com/p", catalogue: true }), price("s2", { price: null, area: "75001 Paris" })] })] },
      taken: "2031-01-01T08:00:00.000Z", words: ["other"] });
    const kept = full.picks as { chosen: boolean; list: { holds: object; prices: object[] }[] };
    device.say(`{"type":"change","n":1,"__proto__":{"type":"stop"},"changes":[{"op":"put","item":${JSON.stringify({ ...full, more: 1, need: { ...full.need, more: 1 }, picks: { ...kept, more: 1, list: [{ ...kept.list[0], more: 1, holds: { ...kept.list[0].holds, kg: 1 }, prices: kept.list[0].prices.map(one => ({ ...one, more: 1, distance_km: 3 })) }] } })
      .replace('"more":1', '"__proto__":{"pos":9},"constructor":1,"toString":2')}},{"op":"put","item":${JSON.stringify(item("constructor"))}}]}`);
    expect(await device.next()).toEqual({ type: "changed", items: [full, item("constructor")], gone: [], n: 1 });
    device.say('{"type":"change","n":2,"changes":[{"op":"set","id":"__proto__","fields":{"__proto__":{"pos":9},"id":"z","more":1,"pos":3}},{"op":"set","id":"toString","fields":{"pos":3}}]}');
    expect(await device.next()).toEqual({ type: "changed", items: [{ ...full, pos: 3 }], gone: [], n: 2 });
    expect(await device.change(3, { op: "del", id: "__proto__" }, { op: "del", id: "hasOwnProperty" })).toEqual({ type: "changed", items: [], gone: ["__proto__"], n: 3 });
    expect(await read(name, key)).toEqual([item("a"), item("constructor")]);
    expect(({} as Record<string, unknown>).pos).toBeUndefined();
  });

  it("keeps what is asked of the products of an article, and nothing when nothing is", async () => {
    newDay();
    const { key, name } = await shared([item("a")]), device = await connect(name, key);
    const rules = { unnamed: true as const, banned: ["caille"], made: ["bio"], score: "b", most: { sugar: 5.5, salt: 0 }, sort: ["score", "unit:g", "price"] };
    expect(await device.change(1, { op: "set", id: "a", fields: { rules: { more: 1, ...rules, most: { ...rules.most, more: 1 } } } })).toEqual({ type: "changed", items: [item("a", { rules })], gone: [], n: 1 });
    // A page that does not know them changes the rest without a word of them.
    expect(await device.change(2, { op: "set", id: "a", fields: { pos: 2 } })).toEqual({ type: "changed", items: [item("a", { pos: 2, rules })], gone: [], n: 2 });
    // They take nothing of the room of the products: a page that does not know them fills it without counting them.
    const list = Array.from({ length: 10 }, (_, at) => pick(`p${at}`, { prices: Array.from({ length: 14 }, (_, nth) => price(`s${nth}`)) })), heavy = item("a", { pos: 2, picks: { chosen: true, list } });
    heavy.name = "x".repeat(80); list[0]!.prices.push(price("y".repeat(12_000 - JSON.stringify(heavy).length - JSON.stringify(price("")).length - 1)));
    expect(JSON.stringify(heavy)).toHaveLength(12_000);
    expect(await device.change(3, { op: "set", id: "a", fields: { name: heavy.name, picks: heavy.picks } })).toEqual({ type: "changed", items: [{ ...heavy, rules }], gone: [], n: 3 });
    await device.change(4, { op: "set", id: "a", fields: { name: "article a", picks: null } });
    for (const [n, none] of [null, {}, { banned: [], most: {} }].entries()) {
      await device.change(10 + n, { op: "set", id: "a", fields: { rules } });
      const { items } = await device.change(20 + n, { op: "set", id: "a", fields: { rules: none } });
      expect(items).toEqual([item("a", { pos: 2 })]);
      expect(items[0]).not.toHaveProperty("rules");
    }
  });

  it("counts an article named twice in a message for what it ends as", async () => {
    newDay();
    const { key, name } = await shared([item("a")]), device = await connect(name, key), stub = await listOf(key), before = await paid(stub);
    expect(await device.change(1, { op: "put", item: item("b") }, { op: "put", item: item("b", { name: "twice" }) }, { op: "set", id: "b", fields: { pos: 4 } },
      { op: "del", id: "a" }, { op: "put", item: item("a", { pos: 7 }) })).toEqual({ type: "changed", items: [item("b", { name: "twice", pos: 4 }), item("a", { pos: 7 })], gone: [], n: 1 });
    expect(await paid(stub)).toBe(before - 1);
    // Put and removed, or changed and put back: nothing happened.
    expect(await device.change(2, { op: "put", item: item("c") }, { op: "del", id: "c" }, { op: "set", id: "a", fields: { pos: 1 } }, { op: "set", id: "a", fields: { pos: 7 } }))
      .toEqual({ type: "changed", items: [], gone: [], n: 2 });
    expect(await paid(stub)).toBe(before - 1);
  });

  it("holds 100 articles and no more", async () => {
    newDay();
    const { key, name } = await shared(Array.from({ length: 99 }, (_, at) => item(`${at}`))), device = await connect(name, key);
    expect(await device.change(1, { op: "put", item: item("x") }, { op: "put", item: item("y") })).toEqual({ type: "refused", n: 1, reason: "many" });
    expect((await device.change(2, { op: "put", item: item("x") }, { op: "put", item: item("y") }, { op: "del", id: "0" })).gone).toEqual(["0"]);
    expect(await read(name, key)).toHaveLength(100);
  });

  it("still works after the object left memory", async () => {
    newDay();
    const { key, name } = await shared([item("a")]), device = await connect(name, key), other = await connect(name, key), silent = await connect(name);
    const stub = await listOf(key);
    await runInDurableObject(stub, instance => { (instance as unknown as { mark: boolean }).mark = true; });
    await evictDurableObject(stub);
    expect(await runInDurableObject(stub, instance => (instance as unknown as { mark?: boolean }).mark)).toBeUndefined();
    await evictDurableObject(stub);

    device.say("ping");
    expect(await device.next()).toBe("pong");
    expect(await device.change(1, { op: "set", id: "a", fields: { taken: "2031" } })).toEqual({ type: "changed", items: [item("a", { taken: "2031" })], gone: [], n: 1 });
    expect(await other.next()).toEqual({ type: "changed", items: [item("a", { taken: "2031" })], gone: [] });
    // Who had not said hello is still nobody.
    silent.say({ type: "change", n: 1, changes: [{ op: "del", id: "a" }] });
    expect(await silent.next()).toEqual({ closed: 4404 });
    await evictDurableObject(stub);
    expect(await other.change(2, { op: "del", id: "a" })).toEqual({ type: "changed", items: [], gone: ["a"], n: 2 });
    expect(await device.next()).toEqual({ type: "changed", items: [], gone: ["a"] });
  });

  it("takes 20 devices, and a socket that said nothing gives its place", async () => {
    newDay();
    const { key, name } = await shared(), silent = await connect(name), devices = [];
    for (let at = 0; at < 19; at++) devices.push(await connect(name, key));
    devices.push(await connect(name, key));
    expect(await silent.next()).toEqual({ closed: 4429 });
    const late = await connect(name);
    expect(await late.next()).toEqual({ closed: 4429 });
    expect((await devices[19].change(1, { op: "put", item: item("a") })).items).toEqual([item("a")]);
    for (const device of devices.slice(0, 19)) expect(await device.next()).toEqual({ type: "changed", items: [item("a")], gone: [] });
  });

  it("gives the place of the device that has been silent for the longest, once it sleeps", async () => {
    newDay();
    const { key, name } = await shared(), devices = [];
    for (let at = 0; at < 20; at++) devices.push(await connect(name, key));
    // Everybody spoke a moment ago: nobody has to leave.
    expect(await (await connect(name)).next()).toEqual({ closed: 4429 });
    vi.setSystemTime(Date.now() + 6 * 60_000);
    for (const [at, device] of devices.entries()) if (at !== 7) { device.say("ping"); expect(await device.next()).toBe("pong"); }
    const late = await connect(name, key);
    expect(await devices[7]!.next()).toEqual({ closed: 4429 });
    expect((await late.change(1, { op: "put", item: item("a") })).items).toEqual([item("a")]);
  });

  it("knows a device whose socket slept through the deployment of this version", async () => {
    newDay();
    const { key, name } = await shared(), device = await connect(name, key);
    await runInDurableObject(exports.SharedList.getByName(name), (_, state) => { for (const socket of state.getWebSockets()) socket.serializeAttachment(3); });
    expect((await device.change(1, { op: "put", item: item("a") })).items).toEqual([item("a")]);
  });

  it("stops for the owner only, at once, and the key may be shared again", async () => {
    newDay();
    const { key, owner, name } = await shared([item("a")]), device = await connect(name, key), other = await connect(name, key);
    for (const wrong of [key, newKey(), "", null, [owner], undefined]) device.say({ type: "stop", owner: wrong });
    expect(await device.change(1, { op: "del", id: "nobody" })).toMatchObject({ type: "changed", n: 1 });
    other.say({ type: "stop", owner });
    expect(await device.next()).toEqual({ closed: 4410 });
    expect(await other.next()).toEqual({ closed: 4410 });
    const stub = await listOf(key);
    expect([await tables(stub), await runInDurableObject(stub, (_, state) => state.storage.getAlarm())]).toEqual([0, null]);
    const late = await connect(name);
    late.say({ type: "hello", key });
    expect(await late.next()).toEqual({ closed: 4404 });
    // Who has the link has the key, not the owner: what they create is another list.
    expect((await post({ owner: key, items: [item("theirs")] })).status).toBe(201);
    expect((await post({ key, owner: key, items: [item("theirs")] })).status).toBe(409);
    expect(await tables(stub)).toBe(0);
    expect((await post({ owner, items: [] })).status).toBe(201);
    expect(await read(name, key)).toEqual([]);
  });

  it("says when a stop cannot be paid, and rings again the next day for a removal that cannot", async () => {
    newDay();
    const { key, owner, name } = await shared([item("a")]), stub = await listOf(key), device = await connect(name, key);
    const fill = () => runInDurableObject(budget(), (_, state) => { state.storage.sql.exec("UPDATE spent SET day = ?, rows = ?", new Date().toISOString().slice(0, 10), LIMIT); });
    // Ninety days later, a day that has nothing left, not even for removals.
    vi.setSystemTime(Date.now() + KEPT_MS);
    await fill();
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    expect([await tables(stub), await runInDurableObject(stub, (_, state) => state.storage.getAlarm()), (await spent()).rows]).toEqual([1, Date.now() + DAY_MS, LIMIT]);
    device.say({ type: "stop", owner });
    expect(await device.next()).toEqual({ type: "refused", reason: "full" });
    expect(await read(name, key)).toEqual([item("a")]);
    // The next day can.
    vi.setSystemTime(Date.now() + DAY_MS);
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    expect(await device.next()).toEqual({ closed: 4410 });
    expect([await tables(stub), (await spent()).rows]).toEqual([0, 2 + 1]);
  });

  it("makes a socket pay a row for each 20 messages that write nothing, and closes it when it cannot", async () => {
    newDay();
    const { key, name } = await shared([item("a")]), stub = await listOf(key), device = await connect(name, key), writes: Write[] = [];
    await watch(budget(), writes, false);
    await watch(stub, writes, true);
    // A normal day: pings, changes that alter nothing and changes that are refused, none of which reads a row.
    const idle = (n: number) => (n % 3 === 0 ? "ping" : { type: "change", n, changes: n % 3 === 1 ? [] : [{ op: "set", id: "a", fields: { pos: 1 } }] });
    const THOUSANDS = 3000;
    for (let n = 0; n < THOUSANDS; n++) device.say(idle(n));
    for (let n = 0; n < THOUSANDS; n++) expect(await device.next()).toEqual(n % 3 === 0 ? "pong" : n % 3 === 1 ? { type: "refused", n, reason: "invalid" } : { type: "changed", items: [], gone: [], n });
    // An UPDATE reads the row that it writes, and nothing else is read.
    expect(cost(writes)).toEqual({ written: THOUSANDS / FREE, read: THOUSANDS / FREE, calls: Math.ceil((THOUSANDS / FREE - (BLOCK - 4)) / BLOCK) });
    // It sleeps with the socket: 19 messages before, one after.
    for (let n = 0; n < FREE - 1; n++) device.say("ping");
    for (let n = 0; n < FREE - 1; n++) expect(await device.next()).toBe("pong");
    const before = await paid(stub);
    await evictDurableObject(stub);
    device.say("ping");
    expect([await device.next(), await paid(stub)]).toEqual(["pong", before - 1]);
    // A message that writes is not counted.
    for (let n = 0; n < FREE + 5; n++) expect((await device.change(n, { op: "set", id: "a", fields: { pos: n + 2 } })).type).toBe("changed");
    expect(await paid(stub)).toBe((before - 1 - FREE - 5 + 10 * BLOCK) % BLOCK);

    // A day that is full: what the list paid already lets it go on, then one call, and the socket is closed.
    while ((await budget().take(BLOCK)) !== null) { /* until the ordinary rows are spent */ }
    // A device that stays and says nothing keeps the object awake between the others.
    await connect(name, key);
    const left = await paid(stub), total = (await spent()).rows;
    await evictDurableObject(stub);
    // The Budget did not leave memory: it is watched still.
    writes.length = 0;
    await watch(stub, writes, true);
    for (let n = 0; n < THOUSANDS; n++) device.say(idle(n));
    let answers = 0;
    while (!(await device.next()).closed) answers++;
    expect(answers).toBe((left + 1) * FREE);
    // Sockets that come back get 20 messages each, changes that are refused included, and nobody is asked any more.
    for (let again = 0; again < 20; again++) {
      const other = await connect(name, key);
      for (let n = 0; n < FREE; n++) other.say(n % 2 ? "ping" : { type: "change", n, changes: [{ op: "set", id: "a", fields: { pos: -n - 1 } }] });
      for (let n = 0; n < FREE; n++) expect(await other.next()).toEqual(n % 2 ? "pong" : { type: "refused", n, reason: "full" });
      expect(await other.next()).toEqual({ closed: 4429 });
    }
    // Three rows read to wake up, two of them to look for the table, and one for each row written; the 20 hellos read none.
    expect(cost(writes)).toEqual({ written: left, read: left + 3, calls: 1 });
    // Creations too stop asking, as long as the Worker remembers.
    for (let n = 0; n < 20; n++) expect((await post({ owner: newKey(), items: [] })).status).toBe(429);
    expect([cost(writes).calls, (await spent()).rows]).toEqual([2, total]);
  }, 60_000);

  it("shares the stores: given at the hello, replaced as a whole, told to everybody when they change", async () => {
    newDay();
    const owner = newKey(), key = await ownerKey(owner), name = await nameOf(key), first = [store("s1"), store("s2", { channel: "delivery", identification: "delivery_area", area: null })];
    expect((await post({ owner, items: [item("a")], stores: [{ ...first[0], searched_from: "home", distance_km: 3, area: { ...first[0]!.area, more: 1 } }, first[1]] })).status).toBe(201);
    for (const stores of [null, {}, [null], Array(21).fill(store("s"))]) expect((await post({ owner: newKey(), items: [], stores })).status).toBe(400);
    const device = await connect(name), other = await connect(name, key);
    device.say({ type: "hello", key });
    // Only what the contract names is kept: nothing tells where the stores were looked for from.
    expect(await device.next()).toEqual({ type: "list", items: [item("a")], stores: first });
    const next = [store("s3"), store("s1")];
    expect(await device.change(1, { op: "stores", stores: [] }, { op: "put", item: item("b") }, { op: "stores", stores: next })).toEqual({ type: "changed", items: [item("b")], gone: [], stores: next, n: 1 });
    expect(await other.next()).toEqual({ type: "changed", items: [item("b")], gone: [], stores: next });
    // Articles alone: the stores are not told again. The same stores: nothing happened.
    expect(await device.change(2, { op: "del", id: "b" })).toEqual({ type: "changed", items: [], gone: ["b"], n: 2 });
    expect(await other.next()).toEqual({ type: "changed", items: [], gone: ["b"] });
    expect(await device.change(3, { op: "stores", stores: [] }, { op: "stores", stores: next })).toEqual({ type: "changed", items: [], gone: [], n: 3 });
    expect(await device.change(4, { op: "stores", stores: [] })).toEqual({ type: "changed", items: [], gone: [], stores: [], n: 4 });
    expect(await other.next()).toEqual({ type: "changed", items: [], gone: [], stores: [] });
  });

  it("reads and changes a list that the first version saved, and hears a page of the first version", async () => {
    newDay();
    const former = { id: "p1", name: "Product p1", brand: "Brand", quantity: "1 kg" }, olds = [item("a", { picks: [former] }), item("b", { pos: 2 })];
    const { key, name } = await shared(), stub = await listOf(key);
    // The row as the first version wrote it: the array of the articles, products as arrays.
    await runInDurableObject(stub, (_, state) => { state.storage.sql.exec("UPDATE list SET items = ?", JSON.stringify(olds)); });
    await evictDurableObject(stub);
    const before = await paid(stub), device = await connect(name), page = await connect(name, key);
    device.say({ type: "hello", key });
    // Given as it is, and nothing written for it.
    expect(await device.next()).toEqual({ type: "list", items: olds, stores: [] });
    expect([await paid(stub), await stored(stub)]).toEqual([before, JSON.stringify(olds)]);
    // It takes stores and prices like any other.
    const priced = { chosen: true, list: [pick("p1", { prices: [price("s1"), price("s2")] }), pick("p2")] };
    expect(await device.change(1, { op: "stores", stores: [store("s1")] }, { op: "set", id: "a", fields: { picks: priced } }))
      .toEqual({ type: "changed", items: [item("a", { picks: priced })], gone: [], stores: [store("s1")], n: 1 });
    expect((await page.next()).stores).toEqual([store("s1")]);
    expect(JSON.parse(await stored(stub))).toEqual({ items: [item("a", { picks: priced }), olds[1]], stores: [store("s1")] });
    // A page of the first version: its products are arrays, always a choice, and it knows neither prices nor stores. The prices
    // of the products that it keeps stay, and so do the stores.
    const told = { chosen: true, list: [{ ...former, name: "Renamed", prices: priced.list[0]!.prices }, { id: "p3", name: "Product p3", brand: "", quantity: "", prices: [] }] };
    expect(await page.change(1, { op: "put", item: item("a", { picks: [{ ...former, name: "Renamed" }, { id: "p3", name: "Product p3", brand: "", quantity: "" }] }) },
      { op: "set", id: "b", fields: { taken: "2031" } })).toEqual({ type: "changed", items: [item("a", { picks: told }), item("b", { pos: 2, taken: "2031" })], gone: [], n: 1 });
    expect(await device.next()).toEqual({ type: "changed", items: [item("a", { picks: told }), item("b", { pos: 2, taken: "2031" })], gone: [] });
    // The same again from that page changes nothing, and a list that it creates has no stores.
    expect(await page.change(2, { op: "set", id: "a", fields: { picks: [{ ...former, name: "Renamed" }, { id: "p3", name: "Product p3", brand: "", quantity: "" }] } }))
      .toEqual({ type: "changed", items: [], gone: [], n: 2 });
    const late = await connect(name);
    late.say({ type: "hello", key });
    expect(await late.next()).toEqual({ type: "list", items: [item("a", { picks: told }), item("b", { pos: 2, taken: "2031" })], stores: [store("s1")] });
  });

  it("holds the heaviest list, charged for what it weighs, and no more than a row can", async () => {
    newDay();
    const owner = newKey(), key = await ownerKey(owner), name = await nameOf(key), stub = await listOf(key), writes: Write[] = [];
    await watch(budget(), writes, false);
    await watch(stub, writes, true);
    expect((await post({ owner, items: [] })).status).toBe(201);
    const device = await connect(name, key);
    // An article as long as one may be, in characters of three bytes.
    const product = (at: number) => pick(`${at}`.padEnd(60, "€"), { name: "€".repeat(200), brand: "€".repeat(100), quantity: "€".repeat(100), holds: { g: 1, ml: 1, piece: 1 },
      prices: Array.from({ length: 9 }, (_, shop) => price(`${shop}`.padEnd(40, "€"), { unit: "€/kg", url: `https://example.com/${"€".repeat(480)}`.slice(0, 378 + (at ? 0 : 93 + (shop ? 0 : 1))), catalogue: true })) });
    const heaviest = (id: string) => item(id.padEnd(60, "€"), { name: "€".repeat(80), words: Array(5).fill("€".repeat(100)), need: { amount: 1.5, unit: "kg" },
      picks: { chosen: true, list: Array.from({ length: 2 }, (_, at) => product(at)) }, taken: "2031-01-01T08:00:00.000Z" });
    expect(JSON.stringify(heaviest("0")).length).toBe(12_000);
    expect((await device.change(0, { op: "put", item: { ...heaviest("0"), name: "€".repeat(79) } })).type).toBe("changed");
    expect(await device.change(0, { op: "put", item: { ...heaviest("0"), words: [...heaviest("0").words.slice(1), "€".repeat(99) + "\u0000"] } })).toEqual({ type: "refused", n: 0, reason: "invalid" });
    const stores = Array.from({ length: 20 }, (_, at) => store(`${at}`.padEnd(1000, "€"), { name: "€".repeat(250), address: "€".repeat(300), brand: "€".repeat(40), area: { city: "€".repeat(100), postcode: "75001" } }));
    expect((await device.change(0, { op: "stores", stores })).stores).toHaveLength(20);
    let n = 1, held = 1, refused = "";
    for (; n < 100 && !refused; n += 5) {
      const answer = await device.change(n, ...Array.from({ length: 5 }, (_, at) => ({ op: "put", item: heaviest(`${n + at}`) })));
      if (answer.type === "changed") held += 5; else refused = answer.reason;
    }
    // A hundred of them would weigh more than a row holds: the list stops before, and what it holds is still there to read.
    expect(refused).toBe("many");
    const text = await stored(stub), size = new TextEncoder().encode(text).byteLength, { written, charged } = account(writes);
    expect(size).toBeLessThanOrEqual(MAX_LIST);
    expect(size).toBeGreaterThan(MAX_LIST - 5 * 36_000);
    expect(charged).toBe(written + weight(text) + await paid(stub));
    await evictDurableObject(stub);
    const reader = await connect(name);
    reader.say({ type: "hello", key });
    const list = await reader.next();
    expect([list.items.length, list.stores.length, JSON.stringify(list).length > 200_000]).toEqual([held, 20, true]);
    // Lighter changes still pass.
    expect((await device.change(n, { op: "set", id: heaviest("1").id, fields: { taken: null } }, { op: "stores", stores: [] })).type).toBe("changed");
  });
});
