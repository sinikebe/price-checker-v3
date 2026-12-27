import { describe, expect, it } from "vitest";
import { nutriScore, offCode, offCounts, offReader, offSummary } from "../public/app/off.js";

// Made-up products and records: none of these barcodes is taken from a real index.
type Row = [ean: string, scores: string, categories?: string[], labels?: string[]];
const MILK = "3000000000014", JAM = "3000000000021", RICE = "5000000000017", TEA = "40000015", NONE = "3999999999990";

/** A part of the index, as the format writes it. */
function part(rows: Row[]) {
  const tags: string[] = [], lists: number[][] = [[]];
  const list = (names: string[] = []) => {
    const ids = names.map(name => (tags.includes(name) ? tags.indexOf(name) : tags.push(name) - 1));
    const at = lists.findIndex(known => JSON.stringify(known) === JSON.stringify(ids));
    return at < 0 ? lists.push(ids) - 1 : at;
  };
  const eans = rows.map(([ean]) => Number(ean));
  return JSON.stringify({ v: 1, e: eans.map((ean, i) => ean - (eans[i - 1] ?? 0)), c: rows.map(row => list(row[2])), l: rows.map(row => list(row[3])),
    s: rows.map(row => row[1][0]).join(""), n: rows.map(row => row[1][1]).join(""), g: rows.map(row => row[1][2]).join(""), tags, lists });
}
const index = (files: [name: string, from: string][], built = "2026-12-27") => JSON.stringify({ v: 1, built, files: files.map(([name, from]) => ({ name, from })) });

const LOW = "0-aaaaaaaaaaaa.json", HIGH = "1-bbbbbbbbbbbb.json", LOW2 = "0-cccccccccccc.json", HIGH2 = "1-dddddddddddd.json";
/** What the site serves: an index of two parts. */
const site = () => new Map([
  ["/off/index.json", index([[LOW, "0000000000000"], [HIGH, "4000000000000"]])],
  ["/off/p/" + LOW, part([["0000040000015", "b1A", ["en:teas"]], [MILK, "a1b", ["en:dairies", "en:milks"], ["en:organic"]], [JAM, "-4-"]])],
  ["/off/p/" + HIGH, part([[RICE, "e3f"]])],
]);
/** The same products in a later index: the milk changed its score. */
const later = () => new Map([
  ["/off/index.json", index([[LOW2, "0000000000000"], [HIGH2, "4000000000000"]], "2026-12-28")],
  ["/off/p/" + LOW2, part([[MILK, "c1b"], [JAM, "-4-"]])],
  ["/off/p/" + HIGH2, part([[RICE, "e3f"]])],
]);

function device(files = site(), { cache = true, saver = false } = {}) {
  const kept = new Map<string, string>(), asked: string[] = [], said: string[] = [];
  const state = { files, online: true, saver, reading: 0, most: 0, hold: null as Promise<void> | null };
  const storage = { match: async (url: string) => (kept.has(url) ? new Response(kept.get(url)) : undefined),
    put: async (url: string, response: Response) => { kept.set(url, await response.text()); },
    keys: async () => [...kept.keys()].map(url => ({ url: "https://site.test" + url })),
    delete: async (url: string) => kept.delete(new URL(url, "https://site.test").pathname) };
  const reader = () => offReader({
    request: async url => {
      asked.push(url);
      state.most = Math.max(state.most, ++state.reading);
      try {
        await state.hold;
        if (!state.online) throw new TypeError("offline");
        const body = state.files.get(url);
        return body === undefined ? Response.json({ error: "not_found" }, { status: 404 }) : new Response(body);
      } finally { state.reading--; }
    },
    storage: async () => (cache ? storage : null), saver: () => state.saver, downloading: () => { said.push("downloading"); }, breath: async () => {},
  });
  return { kept, asked, said, state, reader };
}

describe("the barcode that the index knows a product by", () => {
  it("is written with 13 digits", () => {
    expect(offCode(MILK)).toBe(MILK);
    expect(offCode("40170725")).toBe("0000040170725");
  });
  it("is none for no barcode, a number that a shop gives itself, and codes of 12 or 14 digits", () => {
    for (const ean of ["", null, undefined, "C123456", "2012345678901", "0212345678905", "0412345678903", "20123451", "01234565", "012345678905", "03000000000014"]) expect(offCode(ean), String(ean)).toBeNull();
  });
});

describe("looking products up", () => {
  it("answers a record, no record or no usable barcode, and leaves unknown what is unknown", async () => {
    const { reader } = device(), off = reader();
    expect(off.peek(MILK)).toBeUndefined();
    expect(await off.lookup([MILK, JAM, RICE, TEA, NONE, "", "2012345678901"])).toBe("ready");
    expect(off.peek(MILK)).toEqual({ nutriscore: "a", nova: 1, ecoscore: "b", categories: ["en:dairies", "en:milks"], labels: ["en:organic"] });
    expect(off.peek(JAM)).toEqual({ nutriscore: null, nova: 4, ecoscore: null, categories: [], labels: [] });
    expect(off.peek(RICE)).toMatchObject({ nutriscore: "e", nova: 3, ecoscore: "f" });
    expect(off.peek(TEA)).toMatchObject({ nutriscore: "b", ecoscore: "a-plus", categories: ["en:teas"] });
    expect(off.peek(NONE)).toBe("absent");
    expect(off.peek("")).toBe("unusable");
    expect(off.peek("2012345678901")).toBe("unusable");
  });

  it("asks nothing when no product has a usable barcode", async () => {
    const { reader, asked, kept } = device();
    expect(await reader().lookup(["", "2012345678901", "012345678905"])).toBe("ready");
    expect(asked).toEqual([]);
    expect(kept.size).toBe(0);
  });

  it("keeps the whole index at the first lookup, then asks the network for index.json only", async () => {
    const { reader, asked, kept, said } = device(), off = reader();
    await off.lookup([MILK]);
    expect(asked).toEqual(["/off/index.json", "/off/p/" + LOW, "/off/p/" + HIGH]);
    expect(said).toEqual(["downloading"]);
    expect([...kept.keys()].sort()).toEqual(["/off/index.json", "/off/p/" + LOW, "/off/p/" + HIGH]);
    // What was looked up is remembered, and the index is read once for the page.
    await off.lookup([MILK]); await off.lookup([RICE]);
    expect(asked).toHaveLength(3);
    // Another page of the site.
    const again = reader();
    expect(await again.lookup([RICE])).toBe("ready");
    expect(again.peek(RICE)).toMatchObject({ nova: 3 });
    expect(asked.slice(3)).toEqual(["/off/index.json"]);
    expect(said).toHaveLength(1);
  });

  it("replaces the index by a new one once all its parts are there, then removes the former parts", async () => {
    const { reader, kept, state } = device();
    await reader().lookup([MILK]);
    state.files = later();
    const off = reader();
    expect(await off.lookup([MILK])).toBe("ready");
    expect(off.peek(MILK)).toMatchObject({ nutriscore: "c" });
    expect([...kept.keys()].sort()).toEqual(["/off/index.json", "/off/p/" + LOW2, "/off/p/" + HIGH2]);
    expect(JSON.parse(kept.get("/off/index.json") ?? "").built).toBe("2026-12-28");
  });

  it("goes on with the former index when the download of a new one is interrupted, and finishes it the next time", async () => {
    const { reader, kept, asked, state } = device();
    await reader().lookup([MILK]);
    const whole = later();
    state.files = new Map([...whole].filter(([url]) => url !== "/off/p/" + HIGH2));
    const off = reader();
    expect(await off.lookup([MILK, RICE])).toBe("ready");
    expect(off.peek(MILK)).toMatchObject({ nutriscore: "a" });
    expect(JSON.parse(kept.get("/off/index.json") ?? "").built).toBe("2026-12-27");
    for (const name of [LOW, HIGH, LOW2]) expect(kept.has("/off/p/" + name), name).toBe(true);
    state.files = whole; asked.length = 0;
    const next = reader();
    expect(await next.lookup([MILK])).toBe("ready");
    expect(next.peek(MILK)).toMatchObject({ nutriscore: "c" });
    expect(asked).toEqual(["/off/index.json", "/off/p/" + HIGH2]);
    expect([...kept.keys()].sort()).toEqual(["/off/index.json", "/off/p/" + LOW2, "/off/p/" + HIGH2]);
  });

  it("reads index.json again, once, when a part is gone because the site was deployed meanwhile", async () => {
    // With a cache: the index that was read names parts that the site no longer has.
    const { reader, kept, state } = device(), stale = site().get("/off/index.json") ?? "";
    let reads = 0;
    state.files = new Proxy(later(), { get: (files, key) => (key === "get" ? (url: string) => (url === "/off/index.json" && !reads++ ? stale : files.get(url)) : Reflect.get(files, key).bind(files)) });
    const off = reader();
    expect(await off.lookup([MILK])).toBe("ready");
    expect(off.peek(MILK)).toMatchObject({ nutriscore: "c" });
    expect(kept.has("/off/p/" + LOW2)).toBe(true);
    // Without one: the page read the index before the deployment.
    const bare = device(site(), { cache: false }), page = bare.reader();
    await page.lookup([RICE]);
    bare.state.files = later();
    expect(await page.lookup([MILK])).toBe("ready");
    expect(page.peek(MILK)).toMatchObject({ nutriscore: "c" });
    expect(bare.asked.slice(2)).toEqual(["/off/p/" + LOW, "/off/index.json", "/off/p/" + LOW2]);
  });

  it("works offline once the index is kept", async () => {
    const { reader, state } = device();
    await reader().lookup([MILK]);
    state.online = false;
    const off = reader();
    expect(await off.lookup([RICE, NONE])).toBe("ready");
    expect(off.peek(RICE)).toMatchObject({ nutriscore: "e" });
    expect(off.peek(NONE)).toBe("absent");
  });

  it("never remembers a failure as a product without a record", async () => {
    const { reader, state, kept } = device(), off = reader();
    state.online = false;
    expect(await off.lookup([MILK, NONE])).toBe("unavailable");
    expect(off.peek(MILK)).toBeUndefined();
    expect(off.peek(NONE)).toBeUndefined();
    state.online = true;
    expect(await off.lookup([MILK, NONE])).toBe("ready");
    expect(off.peek(MILK)).toMatchObject({ nutriscore: "a" });
    expect(off.peek(NONE)).toBe("absent");
    // A site that was deployed without the index answers its 404.
    const without = device(new Map()).reader();
    expect(await without.lookup([MILK])).toBe("unavailable");
    expect(without.peek(MILK)).toBeUndefined();
    // A part that cannot be read is not kept.
    kept.set("/off/p/" + HIGH, "<html>Portail</html>");
    const page = reader();
    state.online = false;
    expect(await page.lookup([RICE, MILK])).toBe("unavailable");
    expect(page.peek(RICE)).toBeUndefined();
    expect(page.peek(MILK)).toMatchObject({ nutriscore: "a" });
    expect(kept.has("/off/p/" + HIGH)).toBe(false);
    state.online = true;
    expect(await page.lookup([RICE])).toBe("ready");
    expect(page.peek(RICE)).toMatchObject({ nutriscore: "e" });
  });

  it("works where nothing can be kept, from the network", async () => {
    const { reader, asked, said } = device(site(), { cache: false }), off = reader();
    expect(await off.lookup([RICE, NONE])).toBe("ready");
    expect(off.peek(RICE)).toMatchObject({ nutriscore: "e" });
    expect(off.peek(NONE)).toBe("absent");
    expect(asked).toEqual(["/off/index.json", "/off/p/" + LOW, "/off/p/" + HIGH]);
    expect(said).toEqual([]);
    await off.lookup([RICE, NONE]);
    expect(asked).toHaveLength(3);
  });

  it("downloads nothing for who saves data, unless the index is on the device already", async () => {
    const { reader, asked, state } = device(site(), { saver: true }), off = reader();
    expect(await off.lookup([MILK])).toBe("saver");
    expect(off.peek(MILK)).toBeUndefined();
    expect(asked).toEqual([]);
    state.saver = false;
    expect(await off.lookup([MILK])).toBe("ready");
    state.saver = true; state.files = later(); asked.length = 0;
    const page = reader();
    expect(await page.lookup([MILK, RICE])).toBe("ready");
    expect(page.peek(MILK)).toMatchObject({ nutriscore: "a" });
    expect(asked).toEqual([]);
    const bare = device(site(), { cache: false, saver: true });
    expect(await bare.reader().lookup([MILK])).toBe("saver");
    expect(bare.asked).toEqual([]);
  });

  it("makes one lookup at a time: what is asked meanwhile goes together in the next", async () => {
    const { reader, asked, state } = device(), off = reader();
    let open = () => {};
    state.hold = new Promise(done => { open = done; });
    const first = off.lookup([MILK]), second = off.lookup([RICE]), third = off.lookup([JAM, NONE]);
    expect(third).toBe(second);
    expect(second).not.toBe(first);
    await new Promise(done => setTimeout(done, 5));
    expect(asked).toEqual(["/off/index.json"]);
    state.hold = null; open();
    expect(await Promise.all([first, second, third])).toEqual(["ready", "ready", "ready"]);
    expect(state.most).toBe(1);
    expect(asked).toHaveLength(3);
    expect([MILK, RICE, JAM, NONE].map(ean => typeof off.peek(ean))).toEqual(["object", "object", "object", "string"]);
    // And a lookup that fails does not stop those that follow.
    const other = device(), page = other.reader();
    other.state.online = false;
    const lost = page.lookup([MILK]), after = page.lookup([RICE]);
    expect(await Promise.all([lost, after])).toEqual(["unavailable", "unavailable"]);
    other.state.online = true;
    expect(await page.lookup([MILK, RICE])).toBe("ready");
    expect(page.peek(RICE)).toMatchObject({ nutriscore: "e" });
  });
});

describe("what is said of the records", () => {
  const facts = { nutriscore: "b" as const, nova: null, ecoscore: null, categories: [] as string[], labels: [] as string[] };
  it("counts the products that have a record, that cannot have one and that wait", () => {
    expect(offCounts([facts, "absent", "unusable", undefined, facts])).toEqual({ total: 5, found: 2, unusable: 1, waiting: 1 });
    expect(offCounts([])).toEqual({ total: 0, found: 0, unusable: 0, waiting: 0 });
  });
  it("says it in a few words", () => {
    expect(offSummary({ total: 0, found: 0, unusable: 0 })).toBe("");
    expect(offSummary({ total: 60, found: 42, unusable: 12 })).toBe("42 produits sur 60 ont une fiche\u00a0; 12 n’ont pas de code-barres utilisable.");
    expect(offSummary({ total: 3, found: 1, unusable: 1 })).toBe("1 produit sur 3 a une fiche\u00a0; 1 n’a pas de code-barres utilisable.");
    expect(offSummary({ total: 8, found: 0, unusable: 0 })).toBe("Aucun produit sur 8 n’a de fiche.");
    expect(offSummary({ total: 30, found: 0, unusable: 30 })).toBe("Aucun de ces 30 produits n’a de code-barres utilisable\u00a0: pas de fiche Open Food Facts ni de Nutri-Score.");
    expect(offSummary({ total: 1, found: 0, unusable: 1 })).toBe("Ce produit n’a pas de code-barres utilisable\u00a0: pas de fiche Open Food Facts ni de Nutri-Score.");
  });
  it("writes a Nutri-Score only when it is known", () => {
    expect(nutriScore(facts)).toBe("Nutri-Score\u00a0B");
    for (const answer of [{ ...facts, nutriscore: null }, "absent" as const, "unusable" as const, undefined]) expect(nutriScore(answer)).toBe("");
  });
});
