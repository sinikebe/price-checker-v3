import { describe, expect, it } from 'vitest';
import { fromEntries, replaces, searchKey, shopKey, toEntries, unused } from '../public/app/price-cache.js';
import { searchesOf } from '../public/app/basket.js';
import type { Offer, Results } from '../public/app/products.js';
import type { Store } from '../public/app/stores.js';

const store: Store = { brand: 'intermarche', key: '00123', name: 'Intermarché Exemple', address: '1 rue Exemple 75001 Paris', channel: 'drive', distance_km: 2,
  identification: 'store_id', services: ['Drive'], searched_from: '75001 Paris' };
const early = '2026-12-01T10:00:00.000Z', late = '2026-12-20T10:00:00.000Z';
const offer = (ean: string, price: number | null = 1.25, more: Partial<Offer> = {}): Offer => ({ ean, ean_options: [], reference: '', name: `Produit ${ean}`, brand: 'Exemple', quantity: '470 g',
  url: `https://www.intermarche.com/produit/${ean}`, price, available: price !== null, unit_price_label: '', ...more });
const A = '3560070937059', B = '3665468403601';
const results = (items: Offer[], more: Partial<Results> = {}): Results => ({ items, partial: false, skipped: 0, catalogue: true, observedAt: early, ...more });
/** What a cache gives back, after it went through a storage or a network. */
const back = (saved: Results, change: (prices: Map<string, any>, list: any) => void = () => {}) => {
  const { list, prices } = toEntries(store, saved), kept = JSON.parse(JSON.stringify([list, [...prices]])), known = new Map<string, any>(kept[1]);
  change(known, kept[0]);
  return fromEntries(store, kept[0], list.products.map(product => known.get(product)));
};

describe('what a cache keeps of a search', () => {
  it('gives the same results back, in the same order', () => {
    const saved = results([offer(B), offer(A, null), offer('2000000000015', 3)], { partial: true, skipped: 2 });
    expect(back(saved)).toEqual(saved);
    expect(back(results([]))).toEqual(results([]));
  });
  it('says nothing of the visitor: neither where they searched from nor how far the store is', () => {
    const { list, prices } = toEntries(store, results([offer(A)]));
    const all = JSON.stringify([shopKey(store), list, [...prices]]);
    for (const own of ['75001', 'distance', 'searched_from', 'rue Exemple']) expect(all).not.toContain(own);
    expect(shopKey({ ...store, distance_km: 9, searched_from: '69001 Lyon', name: 'Autre nom' })).toBe(shopKey(store));
  });
  it('tells the stores, the modes and the places a store delivers to from one another', () => {
    const delivery = (postcode: string): Store => ({ ...store, channel: 'delivery', distance_km: null, identification: 'delivery_area', delivery_area: { city: 'Exemple', postcode } });
    expect(new Set([store, { ...store, key: '00124' }, { ...store, brand: 'coursesu' }, delivery('75001'), delivery('75002')].map(shopKey)).size).toBe(5);
  });
  it('dates each price: one that another search renewed keeps its own date', () => {
    const found = back(results([offer(A), offer(B)]), prices => { const price = prices.get(`ean:0${A}`); price.at = late; price.offer.price = 2; });
    expect(found).toMatchObject({ observedAt: early, items: [{ price: 2, at: late }, { price: 1.25 }] });
    expect(found!.items[1]).not.toHaveProperty('at');
    // And puts it back where it was, with that date.
    expect(toEntries(store, found!).prices.get(`ean:0${A}`)).toMatchObject({ at: late, offer: { price: 2 } });
  });
  it('checks what comes back like an answer of the extension', () => {
    const one = results([offer(A), offer(B)]);
    for (const change of [{ url: 'https://exemple.test/p' }, { url: 'javascript:alert(1)' }, { price: -1 }, { price: 0 }, { name: '' }, { ean: '123' }]) {
      expect(back(one, prices => Object.assign(prices.get(`ean:0${A}`).offer, change))).toMatchObject({ items: [{ ean: B }], partial: true, skipped: 1 });
    }
    expect(back(one, prices => { prices.get(`ean:0${A}`).at = 'hier'; })!.items).toHaveLength(1);
    expect(back(one, (_, list) => { list.at = 'hier'; })).toBeNull();
    expect(fromEntries(store, 'liste', [])).toBeNull();
    expect(fromEntries({ ...store, brand: 'coursesu' }, ...(({ list, prices }) => [list, [...prices.values()]] as const)(toEntries(store, one)))!.items).toEqual([]);
  });
  it('does not pass for complete when a price is missing', () => {
    expect(back(results([offer(A), offer(B)]), prices => { prices.delete(`ean:0${A}`); })).toMatchObject({ partial: true, items: [{ ean: B }] });
  });
  it('knows a search however it was typed, but not without its accents, which change what the shops find', () => {
    expect(searchKey('  Crème   FRAÎCHE ')).toBe(searchKey('cre\u0300me frai\u0302che'));
    expect(searchKey('pâté')).not.toBe(searchKey('pâte'));
  });
  it('replaces an entry with a later one only, whatever a wrong clock wrote', () => {
    const now = Date.parse('2026-12-21T00:00:00.000Z'), next = '2027-01-01T00:00:00.000Z';
    expect([[early, late], [late, early], [late, late], [next, late], ['?', late]].map(([known, at]) => replaces({ at: known }, { at: at! }, false, now))).toEqual([true, false, false, true, true]);
    expect([true, false].map(add => replaces(undefined, { at: late }, add, now))).toEqual([true, false]);
  });
  it('has no use for a search that nobody wants, nor for a price that is in no other list', () => {
    const list = (search: string, shop: string, ...products: string[]) => ({ search, shop, products });
    const lists = [list('lait', 'u', 'a', 'b'), list('mayo', 'u', 'b', 'c'), list('mayo', 'i', 'a')], prices: [string, string][] = [['i', 'a'], ['u', 'a'], ['u', 'b'], ['u', 'c'], ['u', 'd']];
    expect(unused(lists, prices, new Set(['mayo']))).toEqual({ lists: [lists[0]], prices: [['u', 'a'], ['u', 'd']] });
    expect(unused(lists, prices, new Set(['mayo', 'lait']))).toEqual({ lists: [], prices: [['u', 'd']] });
    expect(unused([{ search: 'mayo', shop: 'u', products: 7 }], prices, new Set(['mayo'])).prices).toHaveLength(5);
  });
  it('only wants the searches that an article opens on', () => {
    expect(searchesOf([{ id: '1', name: 'Sauce du dimanche', search: 'Mayonnaise', references: [] }, { id: '2', name: 'Lait', references: [] }])).toEqual(new Set(['mayonnaise', 'lait']));
  });
});
