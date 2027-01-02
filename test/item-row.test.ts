import { describe, expect, it } from 'vitest';
import { cheapestLine, rowOf, searchPlace, type Found, type Running } from '../public/app/item-row.js';
import type { Item } from '../public/app/items.js';
import type { Need } from '../public/app/quantity.js';
import type { Reference, SeenPrice } from '../public/app/selection.js';
import { storeId, type Store } from '../public/app/stores.js';

const store = (key: string): Store => ({ brand: 'auchan', key, channel: 'drive', name: `Magasin ${key}`, address: '1 rue Exemple 75001 Paris', distance_km: 1, identification: 'store_id', services: [], searched_from: '75001 Paris' });
const a = store('a'), b = store('b');
const seen = (s: Store, price: number | null, unit = ''): SeenPrice => ({ store: storeId(s), name: s.name, channel: 'drive', area: '', catalogue: false, price, unit, at: '2026-12-28T10:00:00.000Z' });
const reference = (id: string, prices: SeenPrice[], quantity = ''): Reference => ({ id, name: `Produit ${id}`, brand: '', quantity, prices });
const item = (references: Reference[] = [], more: Partial<Item> = {}): Item => ({ id: 'i', name: 'Œufs', words: ['oeufs plein air'], references, chosen: false, ...more });
const session = (more: Partial<{ stores: Store[]; found: Map<string, Found>; running: Running | null }> = {}) => ({ stores: [a, b], found: new Map<string, Found>(), running: null, ...more });
const running = (queries: string[], ...now: string[]): Running => ({ shops: 2, done: 0, active: [a], queries: new Set(queries), now: new Set(now) });
const found = (more: Partial<Found>) => new Map([['i', { count: 0, products: 0, doubt: true, answered: 2, ...more }]]);

describe('where an article costs the least', () => {
  const twelve = reference('douze', [seen(a, 3.3, '0,28 €/pièce')], '12 œufs'), six = reference('six', [seen(b, 1.8, '0,30 €/pièce')], '6 œufs');
  it('goes by the piece, the kilogram or the litre without a quantity, not by the smallest package', () => {
    expect(cheapestLine(item([twelve, six]), [a, b])).toMatchObject({ store: a, line: { cents: 330 } });
    expect(cheapestLine(item([twelve, six], { need: { amount: 1, unit: 'pack' } }), [a, b])?.store).toBe(a);
  });
  it('goes by what is paid for a quantity, or when a price has no unit to compare', () => {
    const need: Need = { amount: 6, unit: 'piece' };
    expect(cheapestLine(item([twelve, six], { need }), [a, b])).toMatchObject({ store: b, line: { cents: 180 } });
    expect(cheapestLine(item([twelve, reference('six', [seen(b, 1.8)])]), [a, b])?.store).toBe(b);
  });
  it('is nowhere without a price in the chosen stores', () => {
    expect(cheapestLine(item(), [a])).toBeNull();
    expect(cheapestLine(item([twelve]), [b])).toBeNull();
  });
});

describe('the line of an article', () => {
  it('has the price, the product and the store, and says when the product is only proposed', () => {
    const one = reference('x', [seen(b, 2)]);
    expect(rowOf(item([one]), session())).toMatchObject({ state: 'priced', product: 'Produit x', proposed: true, cents: 200, store: b });
    expect(rowOf(item([one], { chosen: true, need: { amount: 2, unit: 'pack' } }), session())).toMatchObject({ state: 'priced', proposed: false, cents: 400 });
  });
  it('keeps its price while it is searched again', () => {
    expect(rowOf(item([reference('x', [seen(a, 2)])]), session({ running: running(['oeufs plein air'], 'oeufs plein air') })).state).toBe('priced');
  });
  it('says what is missing when it has none', () => {
    expect(rowOf(item(), session()).state).toBe('new');
    expect(rowOf(item(), session({ running: running(['oeufs plein air', 'lait'], 'lait') })).state).toBe('waiting');
    expect(rowOf(item(), session({ running: running(['oeufs plein air'], 'oeufs plein air') })).state).toBe('searching');
    // Several shops are searched at the same time, each at its own pace.
    expect(rowOf(item(), session({ running: running(['oeufs plein air', 'lait'], 'lait', 'oeufs plein air') })).state).toBe('searching');
    expect(rowOf(item(), session({ running: running(['lait'], 'lait') })).state).toBe('new');
    expect(rowOf(item(), session({ found: found({ products: 14, count: 3 }) }))).toMatchObject({ state: 'choose', count: 3 });
    expect(rowOf(item(), session({ found: found({}) })).state).toBe('none');
    expect(rowOf(item([reference('x', [seen(a, 2)])], { chosen: true }), session({ stores: [b] })).state).toBe('elsewhere');
  });
  it('says why a product that is chosen, or proposed, cannot be counted, never « choisir »', () => {
    const need: Need = { amount: 500, unit: 'g' }, other = found({ products: 14, count: 3 });
    const state = (one: Reference, more: Partial<Item>, stores = [a, b]) => rowOf(item([one], more), session({ stores, found: other })).state;
    for (const chosen of [true, false]) {
      expect(state(reference('x', [seen(a, 2)], 'le bocal'), { need, chosen })).toBe('content');
      expect(state(reference('x', [seen(a, null)]), { chosen })).toBe('unavailable');
      expect(state(reference('x', [seen(a, 2)], '1 l'), { need, chosen })).toBe('unit');
    }
    expect(state(reference('x', [seen(a, 2)]), { chosen: true }, [b])).toBe('elsewhere');
    expect(state(reference('x', [seen(a, 2)]), {}, [b])).toBe('choose');
  });
});

describe('where a search is', () => {
  const at = (done: number, active: Store[], shops = 5) => searchPlace({ shops, done, active, queries: new Set(), now: new Set() }, ({ name }) => name);
  it('names the store searched alone, and counts those that are searched together', () => {
    expect(at(0, [])).toBe('');
    expect(at(1, [a])).toBe('Magasin 2 sur 5\u00a0: Magasin a');
    expect(at(0, [a, b])).toBe('2 magasins en cours, 0 fini sur 5');
    expect(at(2, [a, b])).toBe('2 magasins en cours, 2 finis sur 5');
    expect(at(5, [])).toBe('5 magasins finis sur 5');
  });
});
