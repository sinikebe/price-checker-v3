import { describe, expect, it } from 'vitest';
import type { Item } from '../public/app/items.js';
import type { SeenPrice } from '../public/app/selection.js';
import { coursesRoute, plan, routeStores } from '../public/app/shopping.js';
import { storeId, type Store } from '../public/app/stores.js';

// Invented stores, products and prices.
const store = (key: string): Store => ({ brand: 'auchan', key, channel: 'drive', name: `Magasin ${key}`, address: '1 rue Exemple 75001 Paris',
  distance_km: 1, identification: 'store_id', services: [], searched_from: '75001 Paris' });
const [a, b, c] = ['a', 'b / c & d'].map(store).concat(store('c')) as [Store, Store, Store];
const seen = (s: Store, price: number | null): SeenPrice => ({ store: storeId(s), name: s.name, channel: s.channel, area: '', catalogue: false, price, unit: '', at: '2026-12-22T10:00:00.000Z' });
const item = (name: string, prices: SeenPrice[], more: Partial<Item> = {}): Item => ({ id: name, name, words: [], references: prices.length ? [{ id: `ean:${name}`, name: `Produit ${name}`, brand: '', quantity: '', prices }] : [], chosen: true, ...more });

describe('the address of a shopping', () => {
  it('names its stores, whatever their identity holds', () => {
    const route = coursesRoute([a, b]);
    expect(route.startsWith('#courses=')).toBe(true);
    // The shell decodes once.
    const param = decodeURIComponent(route.slice('#courses='.length));
    expect(routeStores(param, [c, b, a])).toEqual([a, b]);
  });
  it('is refused when it names no store, one that is not chosen any more, or one twice', () => {
    const one = decodeURIComponent(coursesRoute([a]).slice(9));
    expect(routeStores('', [a])).toBeNull();
    expect(routeStores(one, [b])).toBeNull();
    expect(routeStores(`${one} ${one}`, [a])).toBeNull();
    expect(routeStores('%E0%A4%A', [a])).toBeNull();
  });
});

describe('what to take in each store', () => {
  const list = [item('Lait', [seen(a, 1), seen(b, 0.9)], { need: { amount: 6, unit: 'pack' } }), item('Riz', [seen(a, 2), seen(b, null)]), item('Sel', [seen(c, 1)]), item('Thé', [])];
  it('is everything it has for a single store, and names what it lacks', () => {
    const { trips, missing, count, cents } = plan(list, [a]);
    expect(trips.map(({ store: { key }, lines, cents: sum }) => [key, lines.map(({ article, count: packs }) => `${packs} ${article.name}`), sum])).toEqual([['a', ['6 Lait', '1 Riz'], 800]]);
    expect([count, cents, missing.map(({ article, why }) => [article.name, why])]).toEqual([2, 800, [['Sel', 'unseen'], ['Thé', 'unseen']]]);
  });
  it('is each article where it costs the least for several', () => {
    const { trips, cents } = plan(list, [b, a]);
    expect(trips.map(({ store: { key }, lines, cents: sum }) => [key, lines.map(({ article }) => article.name), sum])).toEqual([['a', ['Riz'], 200], ['b / c & d', ['Lait'], 540]]);
    expect(cents).toBe(740);
  });
  it('is nothing without an article', () => { expect(plan([], [a])).toEqual({ trips: [{ store: a, lines: [], cents: 0, about: false }].slice(1), missing: [], count: 0, cents: 0 }); });
});
