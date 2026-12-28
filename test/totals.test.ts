import { describe, expect, it } from 'vitest';
import type { Need } from '../public/app/quantity.js';
import type { Reference, SeenPrice } from '../public/app/selection.js';
import { storeId, type Store } from '../public/app/stores.js';
import { basketTotals, coverageLabel, unseen, type Article, type Total } from '../public/app/totals.js';

const store = (key: string, more: Partial<Store> = {}): Store => ({ brand: 'auchan', key, channel: 'drive', name: `Magasin ${key}`, address: '1 rue Exemple 75001 Paris',
  distance_km: 1, identification: 'store_id', services: [], searched_from: '75001 Paris', ...more });
const a = store('a'), b = store('b'), c = store('c');
const seen = (s: Store, price: number | null, more: Partial<SeenPrice> = {}): SeenPrice => ({ store: storeId(s), name: s.name, channel: s.channel, area: '', catalogue: false, price, unit: '',
  at: '2026-12-22T10:00:00.000Z', ...more });
let made = 0;
const reference = (prices: SeenPrice[], quantity = '', more: Partial<Reference> = {}): Reference => ({ id: `ean:${++made}`, name: `Produit ${made}`, brand: '', quantity, prices, ...more });
const article = (name: string, references: Reference[], need?: Need): Article => ({ id: name, name, references, ...(need && { need }) });
const said = (total: Total | undefined) => total && { store: total.store.key, cents: total.cents, of: coverageLabel(total), missing: total.missing.map(m => `${m.article.name}: ${m.why}`) };

describe('the basket in one store', () => {
  it('adds up one package of the cheapest reference of each article, in whole cents', () => {
    const [total] = basketTotals([
      article('Lait', [reference([seen(a, 1.2)]), reference([seen(a, 1.15), seen(b, 0.05)])]),
      article('Riz', [reference([seen(a, 4.35)])]),
    ], [a]);
    // As they are, 1.15 × 100 is 114.99999999999999.
    expect(said(total)).toEqual({ store: 'a', cents: 550, of: '2 articles sur 2', missing: [] });
  });
  it('buys whole packages for a quantity wanted: the cheapest to pay, not the cheapest package', () => {
    const small = reference([seen(a, 1.25)], '470 g'), large = reference([seen(a, 3)], '1 kg');
    const [total] = basketTotals([article('Mayonnaise', [small, large], { amount: 1000, unit: 'g' })], [a]);
    expect([total?.lines[0]?.reference.id, total?.cents]).toEqual([large.id, 300]);
    expect(basketTotals([article('Mayonnaise', [small, large])], [a])[0]?.lines[0]).toMatchObject({ reference: { id: small.id }, cents: 125, content: null });
  });
  it('counts, without a quantity, the product that costs the least for a kilogram when all those of the store say it', () => {
    const small = reference([seen(a, 1.25, { unit: '2,66 €/kg' }), seen(b, 1.25, { unit: '2,66 €/kg' })], '470 g'), large = reference([seen(a, 2, { unit: '2,00 €/kg' }), seen(b, 2)], '1 kg');
    const [first, second] = basketTotals([article('Mayonnaise', [small, large])], [a, b]);
    expect([first?.store.key, first?.lines[0]?.reference.id, first?.cents]).toEqual(['b', small.id, 125]);
    // In store a, the large one is dearer to pay and cheaper for what it holds: one package of it.
    expect(second?.lines[0]).toMatchObject({ reference: { id: large.id }, count: 1, cents: 200, content: null });
    for (const references of [[small, large], [large, small]]) expect(basketTotals([article('Mayonnaise', references)], [a])[0]?.lines[0]?.reference.id).toBe(large.id);
  });
  it('goes by the price to pay as soon as one of them says nothing, or says it in another unit', () => {
    const small = reference([seen(a, 1.25, { unit: '2,66 €/kg' })]), large = reference([seen(a, 2, { unit: '2,00 €/kg' })]);
    for (const other of [reference([seen(a, 3)]), reference([seen(a, 3, { unit: '0,10 €/l' })]), reference([seen(a, 3, { unit: '0,50 € la pièce' })])])
      for (const references of [[small, large, other], [other, large, small]]) expect(basketTotals([article('Mayonnaise', references)], [a])[0]?.lines[0]?.reference.id).toBe(small.id);
    // What is not on sale there, or was read for another store, is not compared.
    expect(basketTotals([article('Mayonnaise', [small, large, reference([seen(a, null)]), reference([seen(b, 3)])])], [a])[0]?.lines[0]?.reference.id).toBe(large.id);
  });
  it('takes the cheapest to pay, then the price read last, between two that cost the same for a kilogram', () => {
    const dear = reference([seen(a, 4, { unit: '2,00 €/kg' })]), old = reference([seen(a, 2, { unit: '2,00 €/kg', at: '2026-10-01T10:00:00.000Z' })]), recent = reference([seen(a, 2, { unit: '2,00 €/kg' })]);
    for (const references of [[dear, old, recent], [recent, old, dear]]) expect(basketTotals([article('Riz', references)], [a])[0]?.lines[0]?.reference).toBe(recent);
  });
  it('counts a number of packages of that same product, whatever they hold', () => {
    const small = reference([seen(a, 1.25, { unit: '2,66 €/kg' })], '470 g'), large = reference([seen(a, 2, { unit: '2,00 €/kg' })], ''), need: Need = { amount: 3, unit: 'pack' };
    expect(basketTotals([article('Mayonnaise', [small, large], need)], [a])[0]).toMatchObject({ cents: 600, about: false, lines: [{ reference: { id: large.id }, count: 3, cents: 600, content: null }] });
    expect(basketTotals([article('Mayonnaise', [small, reference([seen(a, 2)])], need)], [a])[0]).toMatchObject({ cents: 375, lines: [{ reference: { id: small.id }, count: 3 }] });
    // Nothing has to be read on a packaging, and what is not on sale is still not counted.
    expect(basketTotals([article('Pain', [reference([seen(a, 1.15)], 'environ 500 g')], need)], [a])[0]).toMatchObject({ cents: 345, about: false, missing: [] });
    expect(basketTotals([article('Pain', [reference([seen(a, null)])], need)], [a])[0]?.missing[0]?.why).toBe('unavailable');
  });
  it('says how many packages a weight takes', () => {
    expect(basketTotals([article('Mayonnaise', [reference([seen(a, 1.25)], '470 g')], { amount: 1000, unit: 'g' })], [a])[0]?.lines[0]).toMatchObject({ count: 3, cents: 375 });
    expect(basketTotals([article('Mayonnaise', [reference([seen(a, 1.25)], '470 g')])], [a])[0]?.lines[0]?.count).toBe(1);
  });
  it('takes the price read last between two that cost the same', () => {
    const old = reference([seen(a, 2, { at: '2026-10-01T10:00:00.000Z' })]), recent = reference([seen(a, 2)]), again = reference([seen(a, 2)]);
    for (const references of [[old, recent, again], [recent, again, old]]) expect(basketTotals([article('Lait', references)], [a])[0]?.lines[0]?.reference).toBe(recent);
  });
  it('is as old as the oldest of the prices it counts, whatever their time zone', () => {
    const [total] = basketTotals([
      article('Lait', [reference([seen(a, 1, { at: '2026-12-20T00:30:00+02:00' })]), reference([seen(a, 9, { at: '2026-01-01T10:00:00.000Z' })])]),
      article('Riz', [reference([seen(a, 1, { at: '2026-12-19T23:00:00.000Z' })])]),
    ], [a]);
    expect(total?.oldest).toBe('2026-12-20T00:30:00+02:00');
  });
  it('is about right when one of its packages only holds about what it says', () => {
    const [sure, about] = [reference([seen(a, 3), seen(b, 3)], '500 g'), reference([seen(a, 2)], 'environ 500 g')], need: Need = { amount: 500, unit: 'g' };
    const total = (...references: Reference[][]) => basketTotals(references.map((all, i) => article(`Article ${i}`, all, need)), [a])[0];
    expect([total([about], [sure])?.about, total([sure], [sure])?.about, total([about, reference([seen(a, 1)], '500 g')])?.about]).toEqual([true, false, false]);
    // One package, whatever it holds.
    expect(basketTotals([article('Pain', [about])], [a])[0]?.about).toBe(false);
  });
  it('says when the mode of a price it counts is still to confirm', () => {
    const basket = [article('Lait', [reference([seen(a, 1, { catalogue: true }), seen(b, 1)]), reference([seen(b, 2, { catalogue: true })])]), article('Riz', [reference([seen(a, 1), seen(b, 1)])])];
    expect(basketTotals(basket, [a, b]).map(total => [total.store.key, total.cents, total.catalogue])).toEqual([['a', 200, true], ['b', 200, false]]);
  });
});

describe('an article that is not counted', () => {
  const need: Need = { amount: 1000, unit: 'g' };
  const why = (references: Reference[], wanted?: Need, s = a) => { const [total] = basketTotals([article('Lait', references, wanted)], [s]); return [total?.cents, total?.oldest, total?.missing[0]?.why]; };
  it('is named with its reason, and adds nothing', () => {
    expect(why([reference([])])).toEqual([0, '', 'unseen']);
    expect(why([reference([seen(a, null)])])).toEqual([0, '', 'unavailable']);
    expect(why([reference([seen(a, 2)], '1 l')], need)).toEqual([0, '', 'unit']);
    expect(why([reference([seen(a, 2)], '')], need)).toEqual([0, '', 'content']);
    // The unit price says 440 g, the packaging 800 g.
    expect(why([reference([seen(a, 1.76, { unit: '4,00 €/kg' })], '800 g')], need)).toEqual([0, '', 'content']);
  });
  it('has the reason that tells the most, in any order', () => {
    const none = reference([]), out = reference([seen(a, null)], '1 kg'), litre = reference([seen(a, 2)], '1 l'), unclear = reference([seen(a, 2)]);
    for (const [references, reason] of [[[none, out], 'unavailable'], [[out, litre], 'unit'], [[out, litre, unclear], 'content']] as const) {
      expect(why([...references], need)[2]).toBe(reason);
      expect(why([...references].reverse(), need)[2]).toBe(reason);
    }
  });
  it('keeps what was seen of it, the oldest behind that reason, in any order', () => {
    const on = (day: string, price: number | null = null, s = a) => reference([seen(s, price, { at: `2026-${day}T10:00:00.000Z` })], '1 l');
    const day = (references: Reference[], wanted?: Need) => basketTotals([article('Lait', references, wanted)], [a])[0]?.missing[0]?.seen?.at.slice(5, 10);
    for (const references of [[on('12-22'), on('06-05'), on('12-20')], [on('06-05'), on('12-22'), on('12-20')]]) expect(day(references)).toBe('06-05');
    // Another reason, another price.
    expect(day([on('06-05'), on('12-20', 2)], need)).toBe('12-20');
    expect(basketTotals([article('Lait', [on('06-05', 2, b)])], [a])[0]?.missing[0]).toMatchObject({ why: 'unseen', seen: null });
  });
  it('is counted as soon as one of its references can be', () => {
    for (const other of [reference([seen(a, null)]), reference([seen(a, 0.5)], '1 l'), reference([seen(a, 0.5)])])
      for (const references of [[other, reference([seen(a, 3)], '500 g')], [reference([seen(a, 3)], '500 g'), other]]) expect(why(references, need)).toEqual([600, '2026-12-22T10:00:00.000Z', undefined]);
  });
  it('does not take the price of another delivery area', () => {
    const zone = (postcode: string, city: string) => store('zone', { channel: 'delivery', distance_km: null, identification: 'delivery_area', delivery_area: { postcode, city } });
    const paris = zone('75001', 'Paris'), read = [reference([seen(paris, 2, { area: '75001 Paris' })])];
    expect(storeId(paris)).toBe(storeId(zone('69001', 'Lyon')));
    expect(why(read, undefined, paris)[0]).toBe(200);
    expect(why(read, undefined, zone('69001', 'Lyon'))).toEqual([0, '', 'area']);
  });
});

describe('comparing stores', () => {
  const lait = article('Lait', [reference([seen(a, 5), seen(b, 1), seen(c, 5)])]), riz = article('Riz', [reference([seen(a, 5), seen(c, 4)])]);
  it('puts the most complete first, however cheap a partial total is, then the cheapest', () => {
    expect(basketTotals([lait, riz], [b, a, c]).map(said)).toEqual([
      { store: 'c', cents: 900, of: '2 articles sur 2', missing: [] }, { store: 'a', cents: 1000, of: '2 articles sur 2', missing: [] },
      { store: 'b', cents: 100, of: '1 article sur 2', missing: ['Riz: unseen'] }]);
  });
  it('puts last the stores where nothing was seen, after those where nothing could be counted', () => {
    const totals = basketTotals([article('Lait', [reference([seen(b, null)])])], [a, b]);
    expect(totals.map(total => [total.store.key, coverageLabel(total), unseen(total)])).toEqual([['b', '0 article sur 1', false], ['a', '0 article sur 1', true]]);
  });
  it('goes by name between two that cost the same', () => {
    const [first, second] = [store('1', { name: 'Épicerie Exemple' }), store('2', { name: 'Zèbre Exemple' })];
    expect(basketTotals([article('Lait', [reference([seen(second, 2), seen(first, 2)])])], [second, first]).map(total => total.store.key)).toEqual(['1', '2']);
  });
  it('leaves out a price kept for a store that is no longer chosen, and counts each mode apart', () => {
    const delivery = store('a', { channel: 'delivery' });
    const basket = [article('Lait', [reference([seen(a, 1), seen(delivery, 3), seen(b, 0.5)])])];
    expect(basketTotals(basket, [delivery, a]).map(total => [total.store.channel, total.cents])).toEqual([['drive', 100], ['delivery', 300]]);
    expect(basketTotals(basket, [])).toEqual([]);
  });
  it('has nothing to count in an empty basket', () => {
    expect(basketTotals([], [a]).map(coverageLabel)).toEqual(['0 article sur 0']);
  });
});
