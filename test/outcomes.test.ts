import { describe, expect, it } from 'vitest';
import type { Item } from '../public/app/items.js';
import { cheapestLine } from '../public/app/item-row.js';
import { notes, outcomes } from '../public/app/outcomes.js';
import type { Need } from '../public/app/quantity.js';
import type { Reference, SeenPrice } from '../public/app/selection.js';
import { plan } from '../public/app/shopping.js';
import { storeId, type Store } from '../public/app/stores.js';

// Invented stores, products and prices.
const store = (key: string): Store => ({ brand: 'auchan', key, channel: 'drive', name: `Magasin ${key}`, address: '1 rue Exemple 75001 Paris',
  distance_km: 1, identification: 'store_id', services: [], searched_from: '75001 Paris' });
const [a, b, c, d] = ['a', 'b', 'c', 'd'].map(store) as [Store, Store, Store, Store];
const seen = (s: Store, price: number | null, more: Partial<SeenPrice> = {}): SeenPrice => ({ store: storeId(s), name: s.name, channel: s.channel, area: '', catalogue: false, price, unit: '',
  at: '2026-12-22T10:00:00.000Z', ...more });
let made = 0;
const reference = (prices: SeenPrice[], quantity = ''): Reference => ({ id: `ean:${++made}`, name: `Produit ${made}`, brand: '', quantity, prices });
const item = (name: string, prices: SeenPrice[], more: Partial<Item> & { need?: Need } = {}): Item => ({ id: name, name, words: [], references: prices.length ? [reference(prices)] : [], chosen: true, ...more });
const none = new Set<string>();
const keys = (totals: readonly { store: Store }[]) => totals.map(({ store: { key } }) => key).join('');

describe('the ways to buy the list', () => {
  it('has nothing to say without an article, a store or a price', () => {
    expect(outcomes([], [a, b], none)).toMatchObject({ count: 0, best: null, pair: null, split: null, others: [] });
    expect(outcomes([item('Lait', [seen(a, 1)])], [], none)).toMatchObject({ count: 1, best: null, others: [] });
    expect(outcomes([item('Lait', []), item('Riz', [seen(a, null)])], [a, b], none)).toMatchObject({ count: 2, best: null, pair: null, split: null, others: [] });
  });

  it('answers with the store that has the most articles, whatever a store with fewer costs', () => {
    const list = [item('Lait', [seen(a, 3), seen(b, 1)]), item('Riz', [seen(a, 4)]), item('Sel', [])];
    const { count, best, others, pair } = outcomes(list, [b, a], none);
    expect([count, best?.store.key, best?.lines.length, best?.cents]).toEqual([3, 'a', 2, 700]);
    expect(best?.missing.map(({ article, why }) => [article.name, why])).toEqual([['Sel', 'unseen']]);
    expect(others.map(({ store, lines, cents }) => [store.key, lines.length, cents])).toEqual([['b', 1, 100]]);
    // Two stores have no more articles than the best one, and cost less.
    expect([keys(pair?.stores ?? []), pair?.split.count, pair?.split.cents, pair?.versus]).toEqual(['ab', 2, 500, { saving: 200, same: 2, more: 0, fewer: 0, about: false }]);
  });

  it('does not take a small package for the cheapest store, in the answer as in the line of the list and the shopping', () => {
    const tube = reference([seen(a, 0.92, { unit: '5,26 €/kg' })], '175 g'), pot = reference([seen(b, 1.25, { unit: '2,66 €/kg' })], '470 g'), mayonnaise = item('Mayonnaise', [], { references: [tube, pot] });
    const { best, others, pair } = outcomes([mayonnaise], [a, b], none);
    expect([best?.store.key, best?.cents, best?.lines[0]?.count, pair]).toEqual(['b', 125, 1, null]);
    // As much of the tube: three of them.
    expect(others.map(({ store, cents, lines }) => [store.key, cents, lines[0]?.count])).toEqual([['a', 276, 3]]);
    expect(cheapestLine(mayonnaise, [a, b])).toMatchObject({ store: b, line: { cents: 125 } });
    expect(plan([mayonnaise], [a], [a, b]).trips).toMatchObject([{ lines: [{ count: 3 }], cents: 276 }]);
    // With a quantity, what is really paid: three pots for a kilogram, or six tubes.
    expect(outcomes([{ ...mayonnaise, need: { amount: 1000, unit: 'g' } }], [a, b], none).totals.map(({ store, cents }) => [store.key, cents])).toEqual([['b', 375], ['a', 552]]);
  });

  it('takes a package for as much as another only within a tenth, and never a sack for what is meant', () => {
    const flour = item('Farine', [], { references: [reference([seen(a, 2, { unit: '2,00 €/kg' })], '1 kg'), reference([seen(b, 1.6, { unit: '2,29 €/kg' })], '700 g')] });
    // 700 g are not a kilogram: two of them.
    expect(outcomes([flour], [a, b], none).totals.map(({ store, cents, lines }) => [store.key, cents, lines[0]?.count])).toEqual([['a', 200, 1], ['b', 320, 2]]);
    // Of two sizes, the larger one is no sack.
    const cola = item('Cola', [], { references: [reference([seen(a, 0.6, { unit: '1,82 €/l' })], '33 cl'), reference([seen(b, 1.2, { unit: '0,80 €/l' })], '1,5 l')] });
    expect(outcomes([cola], [a, b], none).totals.map(({ store, cents, lines }) => [store.key, cents, lines[0]?.count])).toEqual([['b', 120, 1], ['a', 300, 5]]);
    const jam = item('Confiture', [], { references: [reference([seen(a, 2, { unit: '4,26 €/kg' })], '470 g'), reference([seen(b, 1.98, { unit: '4,40 €/kg' })], '450 g')] });
    expect(outcomes([jam], [a, b], none).totals.map(({ store, cents, lines }) => [store.key, cents, lines[0]?.count])).toEqual([['b', 198, 1], ['a', 200, 1]]);
    const rice = item('Riz', [], { references: [reference([seen(a, 7.5, { unit: '1,50 €/kg' })], '5 kg'), reference([seen(a, 1.9, { unit: '1,90 €/kg' })], '1 kg'), reference([seen(b, 1.85, { unit: '1,85 €/kg' })], '1 kg')] });
    expect(outcomes([rice], [a, b], none).totals.map(({ store, cents, lines }) => [store.key, cents, lines[0]?.count])).toEqual([['b', 185, 1], ['a', 190, 1]]);
  });

  it('has no other way with a single store, nor when a second store brings nothing', () => {
    const list = [item('Lait', [seen(a, 1), seen(b, 1)]), item('Riz', [seen(a, 2), seen(b, 3)])];
    expect(outcomes(list, [a], none)).toMatchObject({ pair: null, split: null, others: [] });
    const two = outcomes(list, [a, b], none);
    expect([two.best?.store.key, two.pair, two.split, keys(two.others)]).toEqual(['a', null, null, 'b']);
  });

  it('finds the best two stores, even when the best one is not among them', () => {
    const list = [item('Lait', [seen(a, 5), seen(b, 1), seen(c, 9)]), item('Riz', [seen(a, 5), seen(b, 9), seen(c, 1)])];
    const { best, pair, split } = outcomes(list, [a, b, c], none);
    expect([best?.store.key, best?.cents]).toEqual(['a', 1000]);
    expect([keys(pair?.stores ?? []), pair?.split.cents, pair?.versus.saving]).toEqual(['bc', 200, 800]);
    // All three do no better than these two.
    expect(split).toBeNull();
  });

  it('tells two stores that have more articles, and compares their cost on the articles of the best one only', () => {
    const list = [item('Lait', [seen(a, 2), seen(b, 1.5)]), item('Riz', [seen(a, 2)]), item('Café', [seen(b, 4)]), item('Sel', [])];
    const { best, pair } = outcomes(list, [a, b], none);
    expect([best?.store.key, best?.cents, best?.lines.length]).toEqual(['a', 400, 2]);
    // Dearer in all, since it has the coffee: on the milk and the rice it saves fifty cents.
    expect([pair?.split.count, pair?.split.cents, pair?.versus]).toEqual([3, 750, { saving: 50, same: 2, more: 1, fewer: 0, about: false }]);
    expect(pair?.split.missing.map(({ article }) => article.name)).toEqual(['Sel']);
  });

  it('says what the best store has that two others lack', () => {
    const list = [item('Lait', [seen(a, 2)]), item('Riz', [seen(a, 2), seen(b, 1)]), item('Café', [seen(b, 4)]), item('Thé', [seen(c, 3)])];
    const { best, pair } = outcomes(list, [a, b, c], none);
    expect([best?.store.key, keys(pair?.stores ?? []), pair?.split.count]).toEqual(['a', 'ab', 3]);
    const other = outcomes(list.slice(1), [a, b, c], none);
    expect([other.best?.store.key, keys(other.pair?.stores ?? []), other.pair?.versus]).toEqual(['b', 'bc', { saving: 0, same: 2, more: 1, fewer: 0, about: false }]);
  });

  const wide = [
    item('Lait', [seen(a, 1.2), seen(b, 1), seen(c, 1.5)]),
    item('Riz', [seen(a, 2), seen(b, 2.5), seen(c, 3)]),
    item('Café', [seen(a, 5), seen(b, 5), seen(c, 4)]),
  ];
  it('splits over the ticked stores when that does better than the best two', () => {
    const { best, pair, split, others } = outcomes(wide, [a, b, c, d], none);
    expect([best?.store.key, best?.cents, keys(others)]).toEqual(['a', 820, 'bcd']);
    expect([keys(pair?.stores ?? []), pair?.split.cents]).toEqual(['ac', 720]);
    expect([keys(split?.stores ?? []), split?.split.cents, split?.versus.saving, split?.better]).toEqual(['abc', 700, 120, true]);
  });
  it('works the split out again without an unticked store, and keeps it in sight when it is no better', () => {
    const without = outcomes(wide, [a, b, c, d], new Set([storeId(b)]));
    expect([keys(without.pair?.stores ?? []), keys(without.split?.stores ?? []), without.split?.split.cents, without.split?.better]).toEqual(['ac', 'ac', 720, false]);
    expect(without.split?.split.parts.map(({ total, ticked }) => [total.store.key, ticked])).toEqual([['a', true], ['b', false], ['c', true], ['d', true]]);
    const nothing = outcomes(wide, [a, b, c, d], new Set([a, b, c, d].map(storeId)));
    expect([nothing.split?.stores, nothing.split?.split.count, nothing.split?.better, nothing.best?.store.key]).toEqual([[], 0, false, 'a']);
    // A store that is not chosen any more changes nothing.
    expect(outcomes(wide, [a, b, c], new Set([storeId(d)])).split?.split.cents).toBe(700);
  });

  it('counts the packages wanted, and never an unavailable product', () => {
    const list = [item('Lait', [seen(a, 1), seen(b, 0.9)], { need: { amount: 6, unit: 'pack' } }), item('Riz', [seen(a, 2), seen(b, null)])];
    const { best, others } = outcomes(list, [a, b], none);
    expect([best?.store.key, best?.cents, best?.lines[0]?.count]).toEqual(['a', 800, 6]);
    expect(others[0]?.missing.map(({ article, why }) => [article.name, why])).toEqual([['Riz', 'unavailable']]);
  });
});

describe('what is said under the answer', () => {
  it('counts the products only proposed and the articles without a quantity, among those that have a price', () => {
    const list = [item('Lait', [seen(a, 1)], { chosen: false }), item('Riz', [seen(a, 2, { catalogue: true })], { need: { amount: 2, unit: 'pack' } }),
      item('Thé', [seen(a, 3)], { chosen: false }), item('Sel', [], { chosen: false })];
    expect(notes(list, outcomes(list, [a], none))).toEqual({ proposed: 2, first: 'Lait', packages: 2, bare: 'Lait', about: false, catalogue: true });
    const chosen = [item('Riz', [seen(a, 2)], { need: { amount: 500, unit: 'g' } })];
    expect(notes(chosen, outcomes(chosen, [a], none))).toEqual({ proposed: 0, first: '', packages: 0, bare: '', about: false, catalogue: false });
  });
});
