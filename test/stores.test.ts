import { describe, expect, it } from "vitest";
import { BRANDS, STORES } from "../public/app/retailers.js";
import { parseSelection, searchStores, toggleStore, type Store } from "../public/app/stores.js";

const stores: Store[] = [
  { id: "a1", brand: "a", name: "Marché Part-Dieu", city: "Lyon", postcode: "69003" },
  { id: "a2", brand: "a", name: "Marché Battant", city: "Besançon", postcode: "25000" },
  { id: "b1", brand: "b", name: "Hyper Confluence", city: "Lyon", postcode: "69002" },
];

describe("searching stores", () => {
  it("ignores case and accents", () => {
    expect(searchStores(stores, "a", "besancon").map(store => store.id)).toEqual(["a2"]);
  });

  it("finds by city, postcode or name, within one brand only", () => {
    expect(searchStores(stores, "a", "lyon").map(store => store.id)).toEqual(["a1"]);
    expect(searchStores(stores, "b", "690").map(store => store.id)).toEqual(["b1"]);
    expect(searchStores(stores, "a", "battant").map(store => store.id)).toEqual(["a2"]);
  });

  it("finds a name with an apostrophe however the apostrophe is typed", () => {
    const horloge: Store = { id: "c1", brand: "c", name: "Marché de l'Horloge", city: "L'Isle-d'Abeau", postcode: "38080" };
    expect(searchStores([horloge], "c", "l\u2019horloge").map(store => store.id)).toEqual(["c1"]);
    expect(searchStores([horloge], "c", "l'isle").map(store => store.id)).toEqual(["c1"]);
  });

  it("requires every word of the query", () => {
    expect(searchStores(stores, "a", "marché lyon").map(store => store.id)).toEqual(["a1"]);
    expect(searchStores(stores, "a", "marché paris")).toEqual([]);
  });

  it("finds nothing for an empty query", () => {
    expect(searchStores(stores, "a", "   ")).toEqual([]);
  });
});

describe("the selection", () => {
  it("adds a store, then removes it", () => {
    const [first, second] = stores as [Store, Store, Store];
    const added = toggleStore([first], second);
    expect(added.map(store => store.id)).toEqual(["a1", "a2"]);
    expect(toggleStore(added, first).map(store => store.id)).toEqual(["a2"]);
  });

  it("reads back what was saved", () => {
    expect(parseSelection(JSON.stringify(stores))).toEqual(stores);
  });

  it("drops what it cannot read instead of failing", () => {
    expect(parseSelection(null)).toEqual([]);
    expect(parseSelection("not json")).toEqual([]);
    expect(parseSelection('{"id":"a1"}')).toEqual([]);
    const mixed = JSON.stringify([stores[0], { id: "x" }, "text", null, stores[0], { ...stores[1], extra: 1 }]);
    expect(parseSelection(mixed)).toEqual([stores[0], stores[1]]);
  });
});

describe("the mock data", () => {
  it("gives every store a unique id and a known brand", () => {
    const brands = new Set(BRANDS.map(brand => brand.id));
    expect(new Set(STORES.map(store => store.id)).size).toBe(STORES.length);
    expect(STORES.every(store => brands.has(store.brand))).toBe(true);
    expect(BRANDS.every(brand => STORES.some(store => store.brand === brand.id))).toBe(true);
  });
});
