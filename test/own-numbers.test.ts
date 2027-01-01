import { describe, expect, it } from 'vitest';
import { byProduct } from '../public/app/by-product.js';
import { choose, correctItems, type Item } from '../public/app/items.js';
import { proposal } from '../public/app/match.js';
import { asReferences } from '../public/app/product-line.js';
import type { Offer, Results } from '../public/app/products.js';
import { lastNumbered, type Shown } from '../public/app/selection.js';
import { storeId, type Store } from '../public/app/stores.js';
import { basketTotals } from '../public/app/totals.js';

/* Two stores of one retailer, and one number that each of them gives to a product of its own. */
const shop = (key: string): Store => ({ brand: 'coursesu', key, name: `U ${key}`, address: '1 rue Exemple 75001 Paris', channel: 'drive', distance_km: 2, identification: 'store_id', services: [], searched_from: '75001 Paris' });
const a = shop('a'), b = shop('b');
const T = ['2026-12-25T09:00:00.000Z', '2026-12-25T10:00:00.000Z', '2026-12-25T11:00:00.000Z'] as const;
const offer = (name: string, price: number, more: Partial<Offer> = {}): Offer => ({ ean: '2000000000008', ean_options: [], reference: '', name, brand: '', quantity: '', url: 'https://www.coursesu.com/p/x', price, available: true, unit_price_label: '', ...more });
const show = (store: Store, offer: Offer, at: string = T[0]): Shown => ({ store, result: { items: [offer], partial: false, skipped: 0, catalogue: false, observedAt: at } satisfies Results });
const all = (shown: Shown[]) => { const { shared, alone } = byProduct(shown); return [...shared, ...alone.flatMap(({ products }) => products)]; };
const both = (one: Shown, other: Shown) => [[one, other], [other, one]];
const prices = (item: Item | undefined) => item?.references.map(({ name, prices }) => [name, prices.map(seen => [seen.store === storeId(a) ? 'a' : 'b', seen.price])]);

describe('packages that do not hold the same', () => {
  const kilo = show(a, offer('Pommes Golden', 4, { quantity: '1 kg' })), half = show(b, offer('Pommes-Golden', 2, { quantity: '500 g' }));
  it('are two products, each counted for what it holds, whichever store comes first', () => {
    for (const shown of both(kilo, half)) {
      const products = all(shown);
      expect(products).toHaveLength(2);
      for (const product of products) {
        const references = [...asReferences([product], shown)], [{ store, offer: sold }] = product.sales as [typeof product.sales[0]];
        const item: Item = { id: 'i', name: 'pommes', words: [], need: { amount: 1000, unit: 'g' }, references, chosen: true };
        expect(references[0]?.prices.map(seen => seen.store)).toEqual([storeId(store)]);
        expect(basketTotals([item], [store])[0]?.cents, sold.name).toBe(400);
      }
    }
  });
  it('are one product when the same content is written in two ways', () => {
    for (const quantity of ['1000 g', '1 000 g', '1\u00a0000\u00a0g', 'le sachet de 1 kg']) for (const shown of both(kilo, show(b, offer('Pommes-Golden', 3, { quantity })))) {
      expect(all(shown).map(product => product.sales.length), quantity).toEqual([2]);
      expect(asReferences(all(shown), shown)[0]?.prices).toHaveLength(2);
    }
  });
  it('are not taken for one when only one of them says what it holds', () => {
    expect(all([kilo, show(b, offer('Pommes Golden', 2))])).toHaveLength(2);
  });
});

describe('names that only their accents tell apart', () => {
  const pie = show(a, offer('Pâté', 4, { unit_price_label: '4,00 €/kg' })), dough = show(b, offer('Pâte', 2, { unit_price_label: '2,00 €/kg' }));
  it('are two products, on screen and in what is proposed', () => {
    for (const shown of both(pie, dough)) {
      expect(all(shown)).toHaveLength(2);
      expect(proposal({ name: 'Pâté', words: [] }, shown).references.map(({ name, prices }) => [name, prices.map(seen => seen.price)])).toEqual([['Pâté', [4]]]);
    }
  });
});

describe('a number that a store gave to another product since', () => {
  const list = choose([{ id: 'i', name: 'rôti', words: [], references: [], chosen: false }], 'i', [...asReferences(all([show(a, offer('Rôti de porc', 9))]), [show(a, offer('Rôti de porc', 9))])]);
  const then = show(b, offer('Rôti de porc', 5), T[1]), since = show(b, offer('Tarte aux pommes', 1), T[2]);
  it('leaves no price of the former one, whatever the order they are read in', () => {
    for (const shown of both(then, since)) {
      const once = correctItems(list, shown);
      expect(prices(once[0])).toEqual([['Rôti de porc', [['a', 9]]]]);
      expect(correctItems(once, shown)).toBe(once);
    }
  });
  it('makes unavailable the price that was kept before, at the last date', () => {
    const had = correctItems(list, [then]), last = show(b, offer('Gratin', 3), '2026-12-25T12:00:00.000Z');
    expect(prices(had[0])).toEqual([['Rôti de porc', [['a', 9], ['b', 5]]]]);
    for (const shown of [[then, since, last], [last, since, then], [since, last, then]]) {
      const once = correctItems(had, shown);
      expect(once[0]?.references[0]?.prices[1]).toMatchObject({ price: null, at: '2026-12-25T12:00:00.000Z' });
      expect(correctItems(once, shown)).toBe(once);
    }
  });
});

describe('two products that one store shows under one number at the same date', () => {
  it('are told apart by their names, whatever the order', () => {
    const list = choose([{ id: 'i', name: 'rôti', words: [], references: [], chosen: false }], 'i', [...asReferences(all([show(a, offer('Rôti de porc', 9))]), [show(a, offer('Rôti de porc', 9))])]);
    for (const shown of both(show(b, offer('Rôti de porc', 5), T[1]), show(b, offer('Tarte aux pommes', 1), T[1]))) {
      const once = correctItems(list, shown);
      expect(prices(once[0])).toEqual([['Rôti de porc', [['a', 9], ['b', 5]]]]);
      expect(correctItems(once, shown)).toBe(once);
    }
  });
});

describe('what the results keep of a number', () => {
  const now = Date.parse('2026-12-25T15:00:00.000Z'), roast = (at: string) => show(b, offer('Rôti', 5), at), tart = (at: string) => show(b, offer('Tarte', 1), at);
  const names = (...shown: Shown[]) => lastNumbered(shown, now).map(({ result }) => result.items.map(({ name }) => name));
  it('is the last product of each store, and both of two at the same date', () => {
    expect(names(roast(T[1]), tart(T[2]))).toEqual([[], ['Tarte']]);
    expect(names(tart(T[2]), roast(T[1]))).toEqual([['Tarte'], []]);
    expect(names(roast(T[1]), tart(T[1]))).toEqual([['Rôti'], ['Tarte']]);
    expect(names(show(a, offer('Rôti', 5), T[1]), tart(T[2]))).toEqual([['Rôti'], ['Tarte']]);
  });
  it('does not follow a date to come, and leaves alone what nothing contradicts', () => {
    expect(names(roast(T[1]), tart('2027-12-25T10:00:00.000Z'))).toEqual([['Rôti'], []]);
    const same = [roast(T[1]), roast(T[2]), show(b, offer('Lait', 1, { ean: '3560070937059' }), T[1]), show(b, offer('Beurre', 1, { ean: '3560070937059' }), T[2])];
    lastNumbered(same, now).forEach((one, at) => expect(one).toBe(same[at]));
  });
});

describe('what the site proposes among products of one number', () => {
  const words = { name: 'Pommes Golden', words: ['Pommes Gala'] };
  const golden = (unit: string) => show(a, offer('Pommes Golden', 4, { unit_price_label: unit })), gala = (unit: string) => show(b, offer('Pommes Gala', 2, { unit_price_label: unit }));
  it('is the one that costs the least for the same unit, whichever store comes first', () => {
    for (const shown of both(golden('4,00 €/kg'), gala('2,00 €/kg'))) expect(proposal(words, shown).references.map(({ name }) => name)).toEqual(['Pommes Gala']);
  });
  it('is the one that costs the least to pay when the unit costs the same', () => {
    const big = show(a, offer('Pommes Gala', 4, { unit_price_label: '2,00 €/kg' })), small = show(b, offer('Pommes Golden', 2, { unit_price_label: '2,00 €/kg' }));
    for (const shown of both(big, small)) expect(proposal(words, shown).references.map(({ name }) => name)).toEqual(['Pommes Golden']);
  });
  it('is none when nothing compares them: the visitor chooses', () => {
    for (const shown of both(golden(''), gala(''))) expect(proposal(words, shown)).toMatchObject({ references: [], doubt: true });
  });
});
