/* A list shared live: whoever has its key reads and changes it. One SharedList object holds one list, in one row, so that a
 * change writes one row however many articles it touches. One Budget object counts the rows that all of them write in a day:
 * the free plan gives 100 000 a day to the whole account, and sharing must never be what spends them. */
import { DurableObject } from "cloudflare:workers";

type Price = { store: string; price: number | null; unit: string; at: string; url?: string; catalogue?: true; area?: string };
type Pick = { id: string; name: string; brand: string; quantity: string; holds?: { g?: number; ml?: number; piece?: number }; prices: Price[] };
/** The products kept for an article. The first version kept an array, without prices: such rows are given as they are, and no
 * array is written any more. */
export type Picks = { chosen: boolean; list: Pick[] } | null;
/** What is asked of the products of an article. The pages know what each word of it means: here it only has to have the right shape. */
type Rules = { unnamed?: true; banned?: string[]; made?: string[]; score?: string; most?: { sugar?: number; salt?: number; fat?: number }; sort?: string[] };
export type SharedItem = { id: string; pos: number; name: string; words: string[]; need: { amount: number; unit: string } | null; rules?: Rules;
  picks: Picks | Omit<Pick, "prices">[]; taken: string | null };
export type SharedStore = { brand: string; channel: "drive" | "delivery"; key: string; name: string; address: string;
  identification: "store_id" | "name_address" | "delivery_area"; area: { city: string; postcode: string } | null };
/** What a list is: the text of the column `items`. The first version kept the array of the articles alone there, and those
 * rows read as a list without stores: no column was added, so nothing is written to an old row before it changes. */
type Kept = { items: SharedItem[]; stores: SharedStore[] };
/** `name` is the SHA-256 of the key: no secret is kept. `paid` are rows of `day` that the Budget already charged and that were
 * not written yet. `items` is the text of a `Kept`. */
type Row = { name: string; day: string; paid: number; items: string };

const KEY = /^[A-Za-z0-9_-]{32}$/;
export const MAX_ITEMS = 100, MAX_MESSAGE = 200_000;
const MAX_CHANGES = 200, MAX_ITEM = 12_000, MAX_STORES = 20, MAX_DEVICES = 20;
/** The bytes of a whole list: a row holds 2 MB, and 100 articles of 12 000 characters could weigh more. */
export const MAX_LIST = 1_500_000;
/** The rows that one list may buy in a day, removal aside: a page that went wrong must not close sharing for everybody else. A long
 * day of shopping and searches takes a few hundred. */
export const LIST_ROWS = 1_500;
/** A page that is seen says something every few minutes: one that is silent for longer sleeps, and gives its place. */
const ASLEEP_MS = 5 * 60_000;
/** Rows are bought from the Budget this many at a time: one call for twenty changes. */
export const BLOCK = 20;
/** The storage of the account is shared too. One more row is charged for each of these bytes that a creation stores, that a
 * change adds, and that the first use of a day keeps for 90 more days. So no byte stays 90 days without a day that paid for
 * it, and what is stored is at most (rows of a day) × 2 000 bytes × 90 days: 3.6 GB with 20 000 rows, under the 5 GB of the
 * free plan whatever is asked. */
export const WEIGHT = 2_000;
/** The share of the day that only removals may spend. Nothing keeps a stranger from stopping lists of their own until it is
 * spent too: a stop may be refused, and an alarm may have to ring again. */
export const LAST = 0.05;
/** The rows read and the requests of the account are shared as well, and a message that writes nothing would spend them for
 * free. After its hello a socket pays one row for each of these messages that wrote none, `ping` included, or is closed.
 * So, for the rows R of a day and whatever is asked: messages that write nothing ≤ 20 × R, plus 20 for each socket opened;
 * object requests, which count 20 messages for one, ≤ R for messages, plus one for each socket opened and one Budget call
 * for each block; rows read ≤ 3 each time an object wakes, since it keeps its row in memory, one for each row written and 3 for each Budget
 * call, as the cursors count them. Opening sockets is not bounded here: each one is a request of the Worker first. */
export const FREE = 20;
const DAY_MS = 86_400_000;
/** A list that nobody used for this long is removed. */
export const KEPT_MS = 90 * DAY_MS;

const record = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown, max: number, min = 0): value is string => typeof value === "string" && value.length >= min && value.length <= max;
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const today = () => new Date().toISOString().slice(0, 10);
const bytes = (list: string) => new TextEncoder().encode(list).byteLength;
/** The rows that the weight of this list was charged. */
const weight = (list: string) => Math.floor(bytes(list) / WEIGHT);
const kept = (list: string): Kept => { const read = JSON.parse(list) as Kept | SharedItem[]; return Array.isArray(read) ? { items: read, stores: [] } : read; };

function parsed(raw: string): unknown {
  try { return JSON.parse(raw); } catch { return null; }
}

async function sha256(value: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
}

/** The name of the list of a key: what its address shows, and what names its object. */
export async function nameOf(key: string): Promise<string> {
  return [...await sha256(key)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

/** The key of the list of an owner: the first 24 bytes of its SHA-256, in base64url. Who only has the link cannot work the
 * owner out, and so can neither stop the list nor create it again once it was stopped. */
export async function ownerKey(owner: string): Promise<string> {
  return btoa(String.fromCharCode(...(await sha256(owner)).subarray(0, 24))).replaceAll("+", "-").replaceAll("/", "_");
}

/** The key that an owner sent, or nothing. */
const keyOf = async (owner: unknown) => (text(owner, 32) && KEY.test(owner) ? ownerKey(owner) : "");

/** Each of these values as `read` gives it, or null when they are too many, too few, or one of them is not right. */
function each<T>(values: unknown, max: number, read: (value: unknown) => T | null, min = 0): T[] | null {
  if (!Array.isArray(values) || values.length < min || values.length > max) return null;
  const all = values.map(read);
  return all.includes(null) ? null : all as T[];
}

function readPrice(value: unknown): Price | null {
  if (!record(value)) return null;
  const { store, price, unit, at, url, catalogue, area } = value;
  if (!text(store, 1200) || (price !== null && !finite(price)) || !text(unit, 100) || !text(at, 40)) return null;
  if ((url !== undefined && !text(url, 500)) || (catalogue !== undefined && catalogue !== true) || (area !== undefined && !text(area, 120))) return null;
  return { store, price, unit, at, ...(url !== undefined && { url }), ...(catalogue && { catalogue }), ...(area !== undefined && { area }) };
}

/** A product. One of the first version comes without prices: `known` gives those to keep for it. */
function readPick(value: unknown, known?: (id: string) => Price[]): Pick | null {
  if (!record(value)) return null;
  const { id, name, brand, quantity, holds } = value, held: NonNullable<Pick["holds"]> = {};
  if (!text(id, 60) || !text(name, 200) || !text(brand, 100) || !text(quantity, 100) || (holds !== undefined && !record(holds))) return null;
  for (const unit of ["g", "ml", "piece"] as const) {
    const amount = holds?.[unit];
    if (finite(amount)) held[unit] = amount;
    else if (amount !== undefined) return null;
  }
  const prices = known ? known(id) : each(value.prices, 20, readPrice);
  return prices && { id, name, brand, quantity, ...(Object.keys(held).length > 0 && { holds: held }), prices };
}

/** The products of an article, or undefined when they are not right. An array is what a page of the first version sends:
 * always a choice, and it knows no price, so those that the list has for the same products stay. */
function readPicks(value: unknown, before: SharedItem["picks"] | undefined): Picks | undefined {
  if (value === null) return null;
  const had = before && !Array.isArray(before) ? before.list : [], old = Array.isArray(value), chosen = old || (record(value) && value.chosen);
  const list = old ? each(value, 10, pick => readPick(pick, id => had.find(one => one.id === id)?.prices ?? []), 1)
    : record(value) ? each(value.list, 10, pick => readPick(pick), 1) : null;
  return list && typeof chosen === "boolean" ? { chosen, list } : undefined;
}

/** Nothing when there is none, which is also what a page that does not know them sends; null when they are not right. */
function readRules(value: unknown): Rules | undefined | null {
  if (value === undefined || value === null) return undefined;
  if (!record(value)) return null;
  const { unnamed, banned, made, score, most, sort } = value, held: NonNullable<Rules["most"]> = {};
  const texts = (list: unknown, max: number, longest: number) => list === undefined ? [] : each(list, max, one => text(one, longest, 1) ? one : null);
  const words = texts(banned, 10, 40), kinds = texts(made, 20, 20), order = texts(sort, 10, 20);
  if ((unnamed !== undefined && unnamed !== true) || !words || !kinds || !order || (score !== undefined && !text(score, 1, 1)) || (most !== undefined && !record(most))) return null;
  for (const key of ["sugar", "salt", "fat"] as const) {
    const grams = most?.[key];
    if (finite(grams)) held[key] = grams;
    else if (grams !== undefined) return null;
  }
  const rules: Rules = { ...(unnamed === true && { unnamed }), ...(words.length > 0 && { banned: words }), ...(kinds.length > 0 && { made: kinds }), ...(score !== undefined && { score }),
    ...(Object.keys(held).length > 0 && { most: held }), ...(order.length > 0 && { sort: order }) };
  return Object.keys(rules).length ? rules : undefined;
}

/** An article as it is kept, made again from what was sent: only the known fields, always in this order, so that two equal
 * articles are the same JSON. Null when anything is not as the contract says. `before` is the article that it replaces. */
export function readItem(value: unknown, before?: SharedItem): SharedItem | null {
  if (!record(value)) return null;
  const { id, pos, name, words, need, taken } = value, picks = readPicks(value.picks, before?.picks), rules = readRules(value.rules);
  if (!text(id, 60, 1) || !finite(pos) || !text(name, 80, 2) || (taken !== null && !text(taken, 40)) || picks === undefined || rules === null) return null;
  if (!Array.isArray(words) || words.length > 5 || !words.every((word): word is string => text(word, 100, 2))) return null;
  if (need !== null && !(record(need) && finite(need.amount) && text(need.unit, 10))) return null;
  const item = { id, pos, name, words: [...words], need: need && { amount: need.amount as number, unit: need.unit as string }, ...(rules && { rules }), picks, taken };
  // What is asked has its own limits, above. Counted here, it would refuse an article from a page that does not know of it.
  return JSON.stringify({ ...item, rules: undefined }).length <= MAX_ITEM ? item : null;
}

export function readStore(value: unknown): SharedStore | null {
  if (!record(value)) return null;
  const { brand, channel, key, name, address, identification, area } = value;
  if (!text(brand, 40) || (channel !== "drive" && channel !== "delivery") || !text(key, 1000) || !text(name, 250) || !text(address, 300)) return null;
  if (identification !== "store_id" && identification !== "name_address" && identification !== "delivery_area") return null;
  if (area !== null && !(record(area) && text(area.city, 100) && text(area.postcode, 5) && /^\d{5}$/.test(area.postcode))) return null;
  return { brand, channel, key, name, address, identification, area: area && { city: area.city as string, postcode: area.postcode as string } };
}

/** The body of a request, or null when it is longer than `max` characters: nothing is read past what these could weigh. */
async function body(request: Request, max: number): Promise<string | null> {
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  for await (const chunk of request.body ?? []) {
    if ((bytes += chunk.byteLength) > max * 3) return null;
    chunks.push(chunk);
  }
  const all = await new Blob(chunks).text();
  return all.length <= max ? all : null;
}

/** The lightest creation that the Budget refused, and its day: on a day that is full, the next ones wake no object. */
let full = { day: "", weight: 0 };

/** `POST /api/listes`: the status, and the error when there is one. What is not a list never reaches an object. */
export async function createList(request: Request, exports: Cloudflare.Exports): Promise<[status: number, error?: string]> {
  // Another site cannot send JSON without asking first, which this API never allows.
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") return [400, "invalid"];
  const raw = await body(request, MAX_MESSAGE);
  if (raw === null) return [413, "large"];
  const said = parsed(raw), key = record(said) ? await keyOf(said.owner) : "";
  const items = record(said) ? each(said.items, MAX_ITEMS, item => readItem(item)) : null;
  // A page of the first version sends no stores.
  const stores = record(said) && said.stores !== undefined ? each(said.stores, MAX_STORES, readStore) : [];
  if (!key || !items || !stores || new Set(items.map(item => item.id)).size < items.length) return [400, "invalid"];
  const json = JSON.stringify({ items, stores } satisfies Kept), heavy = weight(json), name = await nameOf(key);
  if (full.day === today() && heavy >= full.weight) return [429, "full"];
  const made = await exports.SharedList.getByName(name).create(name, json);
  if (made === "full") full = { day: today(), weight: full.day === today() ? Math.min(full.weight, heavy) : heavy };
  return made === "ok" ? [201] : made === "exists" ? [409, "exists"] : [429, "full"];
}

function tell(socket: WebSocket, message: unknown): void {
  // A socket that is closing takes nothing more, and the others must still hear.
  try { socket.send(typeof message === "string" ? message : JSON.stringify(message)); } catch { /* gone */ }
}

/** What a socket that said hello is known by, asleep or not: how many of its messages wrote nothing since it last paid, and when it
 * last said something. Nothing before its hello. */
type Heard = { count: number; at: number };
function heard(socket: WebSocket): Heard | null {
  const kept: unknown = socket.deserializeAttachment();
  // A socket outlives a deployment in its sleep: the first version only kept the count.
  return typeof kept === "number" ? { count: kept, at: 0 } : kept as Heard | null;
}
const hear = (socket: WebSocket, count: number): void => socket.serializeAttachment({ count, at: Date.now() } satisfies Heard);

function shut(socket: WebSocket, code: number, reason: string): void {
  try { socket.close(code, reason); } catch { /* closed already */ }
}

export class SharedList extends DurableObject<Env> {
  /** The end of the turn before. Asking the Budget is an await, which lets the next message in: each one waits here instead,
   * so that it sees what the one before wrote. Not a state: a turn that waits keeps the object in memory. */
  private last: Promise<unknown> = Promise.resolve();
  /** The row as it is stored, once read: only this object writes it. Null when there is no list. */
  private row?: Row | null;
  /** What this list bought on a day. Kept with the row, after its day in the column `day` (`2031-01-01 40`), so that leaving
   * memory forgets nothing: it is no change of the list and weighs nothing. A row of a former version has the day alone. */
  private bought = { day: "", rows: 0 };
  /** The smallest count of ordinary rows that the Budget refused, and its day: a day only fills up, so it is not asked again
   * for as many. Forgotten with the memory, which costs one call. */
  private refused = { day: "", rows: 0 };

  private alone<T>(turn: () => Promise<T>): Promise<T> {
    const done = this.last.then(turn);
    this.last = done.catch(() => {});
    return done;
  }

  /** The list, or null: an object that holds none has no table, and looking for one writes nothing. */
  private load(): Row | null {
    const { sql } = this.ctx.storage;
    if (this.row === undefined) {
      const made = sql.exec("SELECT 1 FROM sqlite_master WHERE name = 'list'").toArray().length > 0;
      this.row = (made && sql.exec<Row>("SELECT name, day, paid, items FROM list").toArray()[0]) || null;
      const [day = "", rows] = this.row?.day.split(" ") ?? [];
      if (this.row) [this.row.day, this.bought] = [day, { day, rows: Number(rows ?? 0) }];
    }
    return this.row;
  }

  /** The column `day`: the day, and what the list bought on it. */
  private dated(day: string): string {
    return `${day} ${this.bought.day === day ? this.bought.rows : 0}`;
  }

  /** Pays for `rows` rows about to be written today. What stays paid after them, or null when the day cannot hold them: nothing
   * may be written then. What was paid on another day is lost. A removal (`last`) buys no more than it writes, from the
   * whole day. */
  private async pay(list: Row | null, rows: number, last = false): Promise<number | null> {
    const day = today();
    let paid = list?.day === day ? list.paid : 0;
    if (paid < rows) {
      const more = last ? rows - paid : Math.ceil((rows - paid) / BLOCK) * BLOCK;
      if (!last && this.refused.day === day && more >= this.refused.rows) return null;
      const bought = this.bought.day === day ? this.bought.rows : 0;
      if (!last && bought + more > LIST_ROWS) return null;
      const charged = await this.ctx.exports.Budget.getByName("budget").take(more, last);
      if (charged === null && !last) this.refused = { day, rows: more };
      // Charged on a day that ended while asking: those rows are lost rather than written on the next one.
      if (charged !== day || today() !== day) return null;
      if (!last) this.bought = { day, rows: bought + more };
      paid += more;
    }
    return paid - rows;
  }

  /** Writes the row: when the articles changed, on the first use of a day, which pushes the end back, and for a `toll`. The
   * alarm is one more row, and so is each WEIGHT of what a day keeps or of what a change adds. True when the row was written,
   * false when there was nothing to write, null when the day cannot hold it: nothing was written. */
  private async save(list: Row, items = list.items, toll = false): Promise<boolean | null> {
    const fresh = list.day !== today();
    if (items === list.items && !fresh && !toll) return false;
    const paid = await this.pay(list, fresh ? 2 + weight(items) : 1 + Math.max(0, weight(items) - weight(list.items)));
    if (paid === null) return null;
    const row = { ...list, day: today(), paid, items };
    this.ctx.storage.sql.exec("UPDATE list SET day = ?, paid = ?, items = ?", this.dated(row.day), paid, items);
    this.row = row;
    if (fresh) await this.ctx.storage.setAlarm(Date.now() + KEPT_MS);
    return true;
  }

  /** Removes everything. False when the day cannot hold it: the list is still there. */
  private async end(list: Row): Promise<boolean> {
    // One row to delete, and one for the alarm that deleteAll removes: what deleteAll itself is billed is not documented, so
    // it is given nothing to delete.
    if ((await this.pay(list, 2, true)) === null) return false;
    this.ctx.storage.sql.exec("DELETE FROM list");
    this.row = null;
    await this.ctx.storage.deleteAll();
    for (const socket of this.ctx.getWebSockets()) shut(socket, 4410, "gone");
    return true;
  }

  /** Called by `createList` only, with what it checked. */
  create(name: string, items: string): Promise<"ok" | "exists" | "full"> {
    return this.alone(async () => {
      if (this.load()) return "exists";
      // Two rows for the table, as the cursor counts them, one for the list and one for the alarm; then its weight.
      const paid = await this.pay(null, 4 + weight(items));
      if (paid === null) return "full";
      const { sql } = this.ctx.storage;
      const row = { name, day: today(), paid, items };
      sql.exec("CREATE TABLE IF NOT EXISTS list (id INTEGER PRIMARY KEY CHECK (id = 0), name TEXT NOT NULL, day TEXT NOT NULL, paid INTEGER NOT NULL, items TEXT NOT NULL)");
      sql.exec("INSERT INTO list VALUES (0, ?, ?, ?, ?)", name, this.dated(row.day), paid, items);
      this.row = row;
      await this.ctx.storage.setAlarm(Date.now() + KEPT_MS);
      return "ok";
    });
  }

  /** A socket is taken whatever the object holds, and told nothing before its hello: the address alone must not tell whether
   * a list is there. Its attachment is then what it is known by (`Heard`), which sleeps with it. */
  override async fetch(): Promise<Response> {
    const sockets = this.ctx.getWebSockets(), { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    if (sockets.length >= MAX_DEVICES) {
      // A socket that never said hello gives its place: who only has the address must not keep the devices out. Then the one
      // that has been silent for the longest, when it sleeps.
      const silent = sockets.find(socket => !heard(socket)), [oldest] = sockets.sort((a, b) => (heard(a)?.at ?? 0) - (heard(b)?.at ?? 0));
      shut(silent ?? (oldest && (heard(oldest)?.at ?? 0) < Date.now() - ASLEEP_MS ? oldest : server), 4429, "many");
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  override webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): Promise<void> {
    return this.alone(async () => {
      const said = typeof message === "string" && message.length <= MAX_MESSAGE && message !== "ping" ? parsed(message) : null;
      const list = this.load(), before = heard(socket);
      if (!before) {
        const key = record(said) && said.type === "hello" && text(said.key, 32) && KEY.test(said.key) ? said.key : "";
        if (!list || (await nameOf(key)) !== list.name) return shut(socket, 4404, "unknown");
        hear(socket, 0);
        // A day that is full does not keep anybody from reading.
        await this.save(list);
        const { items, stores } = kept(list.items);
        return tell(socket, { type: "list", items: items.sort((a, b) => a.pos - b.pos || (a.id < b.id ? -1 : 1)), stores });
      }
      if (!list) return shut(socket, 4410, "gone");
      hear(socket, before.count);
      if (message === "ping") tell(socket, "pong");
      else if (record(said) && said.type === "stop") {
        // A wrong owner is told nothing. The right one hears when the day cannot hold the removal, and tries again later.
        if ((await nameOf(await keyOf(said.owner))) === list.name) {
          if (await this.end(list)) return;
          tell(socket, { type: "refused", reason: "full" });
        }
      } else if (!record(said) || said.type !== "change" || !finite(said.n)) return shut(socket, 4400, "unreadable");
      else if (await this.change(socket, list, said.n, said.changes)) return;
      // This message wrote nothing.
      if (before.count + 1 < FREE) return hear(socket, before.count + 1);
      if (await this.save(this.row ?? list, undefined, true)) hear(socket, 0);
      else shut(socket, 4429, "many");
    });
  }

  /** Whether a row was written. */
  private async change(socket: WebSocket, list: Row, n: number, changes: unknown): Promise<boolean> {
    const refuse = (reason: "full" | "many" | "invalid") => (tell(socket, { type: "refused", n, reason }), false);
    if (!Array.isArray(changes) || !changes.length || changes.length > MAX_CHANGES) return refuse("invalid");
    // A Map: an article may be named `__proto__`.
    const was = kept(list.items), before = new Map(was.items.map(item => [item.id, item])), items = new Map(before);
    let { stores } = was;
    for (const change of changes) {
      if (!record(change)) return refuse("invalid");
      if (change.op === "stores") {
        const all = each(change.stores, MAX_STORES, readStore);
        if (!all) return refuse("invalid");
        stores = all;
        continue;
      }
      const known = text(change.id, 60, 1) ? items.get(change.id) : undefined;
      // Fields are checked with the article they change: it must still be one, and not too long.
      const item = change.op === "put" ? readItem(change.item, record(change.item) && text(change.item.id, 60) ? items.get(change.item.id) : undefined)
        : change.op === "set" && known && record(change.fields) ? readItem({ ...known, ...change.fields, id: known.id }, known) : null;
      if (item) items.set(item.id, item);
      else if (change.op === "del" && text(change.id, 60, 1)) items.delete(change.id);
      else if (change.op !== "set" || known || !text(change.id, 60, 1) || !record(change.fields)) return refuse("invalid");
    }
    // Against what was there before the message: an article changed twice, or put and removed, counts for what it ends as.
    const altered = [...items.values()].filter(item => JSON.stringify(item) !== JSON.stringify(before.get(item.id)));
    const gone = [...before.keys()].filter(id => !items.has(id)), moved = JSON.stringify(stores) !== JSON.stringify(was.stores);
    const any = altered.length + gone.length > 0 || moved, next = any ? JSON.stringify({ items: [...items.values()], stores } satisfies Kept) : undefined;
    if (items.size > MAX_ITEMS || (next !== undefined && bytes(next) > MAX_LIST)) return refuse("many");
    const saved = await this.save(list, next);
    if (saved === null && any) return refuse("full");
    const changed = { type: "changed", items: altered, gone, ...(moved && { stores }) };
    tell(socket, { ...changed, n });
    for (const other of any ? this.ctx.getWebSockets() : []) {
      if (other !== socket && heard(other)) tell(other, changed);
    }
    return saved === true;
  }

  /** Ninety days after the last day it was used. */
  override alarm(): Promise<void> {
    return this.alone(async () => {
      const list = this.load();
      // The day cannot hold the removal: tomorrow may. This alarm is one row that nothing paid, one a day for a list at most.
      if (list && !(await this.end(list))) await this.ctx.storage.setAlarm(Date.now() + DAY_MS);
    });
  }
}

/** The rows that sharing wrote today, in one row. One object for all the lists: `getByName("budget")`. */
export class Budget extends DurableObject<Env> {
  /** Charges `rows` rows, and those that writing it down takes here. The day they are for, or null when it cannot hold them:
   * the whole day for a removal (`last`), the day without its last part for everything else. */
  take(rows: number, last = false): string | null {
    const { sql } = this.ctx.storage, day = today();
    const made = sql.exec("SELECT 1 FROM sqlite_master WHERE name = 'spent'").toArray().length > 0;
    const spent = made ? sql.exec<{ day: string; rows: number }>("SELECT day, rows FROM spent").toArray()[0] : undefined;
    // One row for the count; the first time, two more for its table.
    const rowsNow = (spent?.day === day ? spent.rows : 0) + rows + (made ? 1 : 3);
    const most = Number(this.env.SHARED_ROWS_A_DAY) * (last ? 1 : 1 - LAST);
    if (!Number.isInteger(rows) || rows < 0 || !(rowsNow <= most)) return null;
    if (!made) sql.exec("CREATE TABLE spent (id INTEGER PRIMARY KEY CHECK (id = 0), day TEXT NOT NULL, rows INTEGER NOT NULL)");
    sql.exec("INSERT INTO spent VALUES (0, ?, ?) ON CONFLICT (id) DO UPDATE SET day = excluded.day, rows = excluded.rows", day, rowsNow);
    return day;
  }
}
