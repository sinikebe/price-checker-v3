/* A list shared live: whoever has its key reads and changes it. One SharedList object holds one list, in one row, so that a
 * change writes one row however many articles it touches. One Budget object counts the rows that all of them write in a day:
 * the free plan gives 100 000 a day to the whole account, and sharing must never be what spends them. */
import { DurableObject } from "cloudflare:workers";

type Pick = { id: string; name: string; brand: string; quantity: string };
export type SharedItem = { id: string; pos: number; name: string; words: string[]; need: { amount: number; unit: string } | null;
  picks: Pick[] | null; taken: string | null };
/** `name` is the SHA-256 of the key and `owner` that of the owner: neither secret is kept. `paid` are rows of `day` that the
 * Budget already charged and that were not written yet. */
type Row = { name: string; owner: string; day: string; paid: number; items: string };

const KEY = /^[A-Za-z0-9_-]{32}$/;
export const MAX_ITEMS = 100, MAX_MESSAGE = 200_000;
const MAX_CHANGES = 200, MAX_ITEM = 6_000, MAX_DEVICES = 20;
/** Rows are bought from the Budget this many at a time: one call for twenty changes. */
export const BLOCK = 20;
/** The storage of the account is shared too. One more row is charged for each of these bytes that a creation stores or that a
 * change adds: with 20 000 rows a day and lists kept 90 days, 20 000 × 2 000 × 90 is 3.6 GB, under the 5 GB of the free plan
 * whatever is asked. Keeping a list alive longer costs more rows a day than creating it again. */
export const WEIGHT = 2_000;
/** The share of the day that only removals may spend: who shared a list can always take it back. */
export const LAST = 0.05;
/** A list that nobody used for this long is removed. */
export const KEPT_MS = 90 * 86_400_000;

const record = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown, max: number, min = 0): value is string => typeof value === "string" && value.length >= min && value.length <= max;
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const today = () => new Date().toISOString().slice(0, 10);
/** The rows that the weight of these articles was charged. */
const weight = (items: string) => Math.floor(new TextEncoder().encode(items).byteLength / WEIGHT);

function parsed(raw: string): unknown {
  try { return JSON.parse(raw); } catch { return null; }
}

async function sha256(value: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(hash)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

/** An article as it is kept, made again from what was sent: only the known fields, always in this order, so that two equal
 * articles are the same JSON. Null when anything is not as the contract says. */
export function readItem(value: unknown): SharedItem | null {
  if (!record(value)) return null;
  const { id, pos, name, words, need, picks, taken } = value;
  if (!text(id, 60, 1) || !finite(pos) || !text(name, 80, 2) || (taken !== null && !text(taken, 40))) return null;
  if (!Array.isArray(words) || words.length > 5 || !words.every((word): word is string => text(word, 100, 2))) return null;
  if (need !== null && !(record(need) && finite(need.amount) && text(need.unit, 10))) return null;
  const pick = (p: unknown): Pick | null => (record(p) && text(p.id, 60) && text(p.name, 200) && text(p.brand, 100) && text(p.quantity, 100)
    ? { id: p.id, name: p.name, brand: p.brand, quantity: p.quantity } : null);
  const chosen = picks === null ? null : Array.isArray(picks) && picks.length >= 1 && picks.length <= 10 ? picks.map(pick) : [null];
  if (chosen?.includes(null)) return null;
  const item = { id, pos, name, words: [...words], need: need && { amount: need.amount as number, unit: need.unit as string },
    picks: chosen as Pick[] | null, taken };
  return JSON.stringify(item).length <= MAX_ITEM ? item : null;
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

/** `POST /api/listes`: the status, and the error when there is one. What is not a list never reaches an object. */
export async function createList(request: Request, exports: Cloudflare.Exports): Promise<[status: number, error?: string]> {
  // Another site cannot send JSON without asking first, which this API never allows.
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") return [400, "invalid"];
  const raw = await body(request, MAX_MESSAGE);
  if (raw === null) return [413, "large"];
  const said = parsed(raw);
  if (!record(said) || !text(said.key, 32) || !KEY.test(said.key) || !text(said.owner, 32) || !KEY.test(said.owner)) return [400, "invalid"];
  const items = Array.isArray(said.items) && said.items.length <= MAX_ITEMS ? said.items.map(readItem) : [null];
  if (items.includes(null) || new Set(items.map(item => item?.id)).size < items.length) return [400, "invalid"];
  const name = await sha256(said.key);
  const made = await exports.SharedList.getByName(name).create(name, await sha256(said.owner), JSON.stringify(items));
  return made === "ok" ? [201] : made === "exists" ? [409, "exists"] : [429, "full"];
}

function tell(socket: WebSocket, message: unknown): void {
  // A socket that is closing takes nothing more, and the others must still hear.
  try { socket.send(JSON.stringify(message)); } catch { /* gone */ }
}

function shut(socket: WebSocket, code: number, reason: string): void {
  try { socket.close(code, reason); } catch { /* closed already */ }
}

export class SharedList extends DurableObject<Env> {
  /** The end of the turn before. Asking the Budget is an await, which lets the next message in: each one waits here instead,
   * so that it sees what the one before wrote. Not a state: a turn that waits keeps the object in memory. */
  private last: Promise<unknown> = Promise.resolve();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Answered for a sleeping object, without waking it.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  private alone<T>(turn: () => Promise<T>): Promise<T> {
    const done = this.last.then(turn);
    this.last = done.catch(() => {});
    return done;
  }

  /** The list, or null: an object that holds none has no table, and looking for one writes nothing. */
  private load(): Row | null {
    const { sql } = this.ctx.storage;
    if (!sql.exec("SELECT 1 FROM sqlite_master WHERE name = 'list'").toArray().length) return null;
    return sql.exec<Row>("SELECT name, owner, day, paid, items FROM list").toArray()[0] ?? null;
  }

  /** Pays for `rows` rows about to be written today. What stays paid after them, or null when the day cannot hold them: nothing
   * may be written then. What was paid on another day is lost. A removal (`last`) buys no more than it writes, from the
   * whole day. */
  private async pay(list: Row | null, rows: number, last = false): Promise<number | null> {
    const day = today();
    let paid = list?.day === day ? list.paid : 0;
    if (paid < rows) {
      const more = last ? rows - paid : Math.ceil((rows - paid) / BLOCK) * BLOCK;
      // Charged on a day that ended while asking: those rows are lost rather than written on the next one.
      if ((await this.ctx.exports.Budget.getByName("budget").take(more, last)) !== day || today() !== day) return null;
      paid += more;
    }
    return paid - rows;
  }

  /** Writes the row, with the articles when they changed. The first use of a day also pushes the end back, which is one more
   * row for the alarm, and articles that weigh more than before are charged for it. False when the day cannot hold it:
   * nothing was written. */
  private async save(list: Row, items?: string): Promise<boolean> {
    const fresh = list.day !== today();
    if (items === undefined && !fresh) return true;
    const heavier = items === undefined ? 0 : Math.max(0, weight(items) - weight(list.items));
    const paid = await this.pay(list, (fresh ? 2 : 1) + heavier);
    if (paid === null) return false;
    this.ctx.storage.sql.exec("UPDATE list SET day = ?, paid = ?, items = ?", today(), paid, items ?? list.items);
    if (fresh) await this.ctx.storage.setAlarm(Date.now() + KEPT_MS);
    return true;
  }

  /** Removes everything. False when the day cannot hold it: the list is still there. */
  private async end(list: Row): Promise<boolean> {
    // One row to delete, and one for the alarm that deleteAll removes: what deleteAll itself is billed is not documented, so
    // it is given nothing to delete.
    if ((await this.pay(list, 2, true)) === null) return false;
    this.ctx.storage.sql.exec("DELETE FROM list");
    await this.ctx.storage.deleteAll();
    return true;
  }

  private gone(): void {
    for (const socket of this.ctx.getWebSockets()) shut(socket, 4410, "gone");
  }

  /** Called by `createList` only, with what it checked. */
  create(name: string, owner: string, items: string): Promise<"ok" | "exists" | "full"> {
    return this.alone(async () => {
      if (this.load()) return "exists";
      // Two rows for the table, as the cursor counts them, one for the list and one for the alarm; then its weight.
      const paid = await this.pay(null, 4 + weight(items));
      if (paid === null) return "full";
      const { sql } = this.ctx.storage;
      sql.exec(`CREATE TABLE IF NOT EXISTS list (id INTEGER PRIMARY KEY CHECK (id = 0), name TEXT NOT NULL, owner TEXT NOT NULL,
        day TEXT NOT NULL, paid INTEGER NOT NULL, items TEXT NOT NULL)`);
      sql.exec("INSERT INTO list VALUES (0, ?, ?, ?, ?, ?)", name, owner, today(), paid, items);
      await this.ctx.storage.setAlarm(Date.now() + KEPT_MS);
      return "ok";
    });
  }

  /** A socket is taken whatever the object holds, and told nothing before its hello: the address alone must not tell whether
   * a list is there. */
  override async fetch(): Promise<Response> {
    const sockets = this.ctx.getWebSockets(), { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    // A socket that never said hello gives its place: who only has the address must not keep the devices out.
    if (sockets.length >= MAX_DEVICES) shut(sockets.find(socket => socket.deserializeAttachment() !== true) ?? server, 4429, "many");
    return new Response(null, { status: 101, webSocket: client });
  }

  override webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): Promise<void> {
    return this.alone(async () => {
      const said = typeof message === "string" && message.length <= MAX_MESSAGE ? parsed(message) : null, list = this.load();
      if (socket.deserializeAttachment() !== true) {
        const key = record(said) && said.type === "hello" && text(said.key, 32) && KEY.test(said.key) ? said.key : "";
        if (!list || (await sha256(key)) !== list.name) return shut(socket, 4404, "unknown");
        // The alarm rang on a day that could not hold the removal.
        if ((await this.ctx.storage.getAlarm()) === null) { await this.end(list); return this.gone(); }
        socket.serializeAttachment(true);
        // A day that is full does not keep anybody from reading.
        await this.save(list);
        const items = (JSON.parse(list.items) as SharedItem[]).sort((a, b) => a.pos - b.pos || (a.id < b.id ? -1 : 1));
        return tell(socket, { type: "list", items });
      }
      if (!list) return shut(socket, 4410, "gone");
      if (record(said) && said.type === "stop") {
        const owner = text(said.owner, 32) && KEY.test(said.owner) ? await sha256(said.owner) : "";
        if (owner === list.owner && (await this.end(list))) this.gone();
      } else if (record(said) && said.type === "change" && finite(said.n)) await this.change(socket, list, said.n, said.changes);
      else shut(socket, 4400, "unreadable");
    });
  }

  private async change(socket: WebSocket, list: Row, n: number, changes: unknown): Promise<void> {
    const refuse = (reason: "full" | "many" | "invalid") => tell(socket, { type: "refused", n, reason });
    if (!Array.isArray(changes) || !changes.length || changes.length > MAX_CHANGES) return refuse("invalid");
    // A Map: an article may be named `__proto__`.
    const before = new Map((JSON.parse(list.items) as SharedItem[]).map(item => [item.id, item])), items = new Map(before);
    for (const change of changes) {
      if (!record(change)) return refuse("invalid");
      const known = text(change.id, 60, 1) ? items.get(change.id) : undefined;
      // Fields are checked with the article they change: it must still be one, and not too long.
      const item = change.op === "put" ? readItem(change.item) : change.op === "set" && known && record(change.fields)
        ? readItem({ ...known, ...change.fields, id: known.id }) : null;
      if (item) items.set(item.id, item);
      else if (change.op === "del" && text(change.id, 60, 1)) items.delete(change.id);
      else if (change.op !== "set" || known || !text(change.id, 60, 1) || !record(change.fields)) return refuse("invalid");
    }
    if (items.size > MAX_ITEMS) return refuse("many");
    // Against what was there before the message: an article changed twice, or put and removed, counts for what it ends as.
    const altered = [...items.values()].filter(item => JSON.stringify(item) !== JSON.stringify(before.get(item.id)));
    const gone = [...before.keys()].filter(id => !items.has(id)), any = altered.length + gone.length > 0;
    if (!(await this.save(list, any ? JSON.stringify([...items.values()]) : undefined)) && any) return refuse("full");
    tell(socket, { type: "changed", items: altered, gone, n });
    if (!any) return;
    for (const other of this.ctx.getWebSockets()) {
      if (other !== socket && other.deserializeAttachment() === true) tell(other, { type: "changed", items: altered, gone });
    }
  }

  /** Ninety days after the last day it was used. */
  override alarm(): Promise<void> {
    return this.alone(async () => {
      const list = this.load();
      // When the day cannot hold the removal the list stays, out of reach: the next hello removes it.
      if (list) await this.end(list);
      this.gone();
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
