import { renamed } from '../public/app/product-line.js';
import { describe, expect, it } from 'vitest';
import type { Product } from '../public/app/by-product.js';
import { arrange, asReferences, following, forOne, needFields, productLine, referenceLine, storeNames, typedNeed } from '../public/app/product-line.js';
import type { Offer } from '../public/app/products.js';
import type { Reference, Shown } from '../public/app/selection.js';
import { storeId, type Store } from '../public/app/stores.js';

const plain = (text: string) => text.replace(/\s/g, ' ');
const store = (brand: string, key = '1', channel: Store['channel'] = 'drive'): Store => ({ key, brand, channel, name: `Magasin ${brand} ${key}`, address: '1 rue Exemple 75001 Paris', distance_km: 1, services: [],
  identification: 'store_id', searched_from: '75001 Paris' });
const offer = (price: number | null, unit = '', more: Partial<Offer> = {}): Offer => ({ ean: '3999000100018', ean_options: [], reference: '', name: 'Œufs plein air', brand: 'Ferme Exemple', quantity: 'la boîte de 12',
  url: 'https://www.carrefour.fr/p/1', price, available: price !== null, unit_price_label: unit, ...more });
const A = store('carrefour'), B = store('auchan'), AT = '2026-12-28T10:00:00.000Z';
const product = (...sales: [Store, Offer][]): Product => ({ id: 'ean:03999000100018', key: 'ean:03999000100018', sales: sales.map(([shop, sold]) => ({ store: shop, offer: sold, at: AT })) });

describe('the line of a product', () => {
  it('says what it is, what one unit costs at the least, and what each store asks, cheapest first', () => {
    const line = productLine(product([B, offer(3.55, '0,30 €/PCE')], [A, offer(3.3, '0,28 € / PCE')]), storeNames([A, B]), new Set([storeId(B)]), 'piece',
      () => ({ nutriscore: 'a', nova: 1, ecoscore: null, categories: [], labels: [] }));
    expect(plain(line.note)).toBe('Ferme Exemple · la boîte de 12 · 0,28 € la pièce');
    expect(plain(line.score)).toBe('Nutri-Score A');
    expect(line.prices.map(({ name, cents, low, catalogue }) => [name, cents, low, catalogue])).toEqual([['Carrefour', 330, true, false], ['Auchan', 355, false, true]]);
  });
  it('puts no price forward when there is one, or when they are the same, and says where it is unavailable', () => {
    expect(productLine(product([A, offer(3.3)]), storeNames([A]), new Set(), null).prices.map(({ low }) => low)).toEqual([false]);
    expect(productLine(product([A, offer(3.3)], [B, offer(3.3)]), storeNames([A, B]), new Set(), null).prices.map(({ low }) => low)).toEqual([false, false]);
    const away = productLine(product([A, offer(null)], [B, offer(3.3, '0,28 €/PCE')]), storeNames([A, B]), new Set(), 'piece');
    expect(away.prices.map(({ name, cents, low }) => [name, cents, low])).toEqual([['Auchan', 330, false], ['Carrefour', null, false]]);
  });
  it('names two stores of one retailer apart', () => {
    const drive = store('carrefour', '1'), delivery = store('carrefour', '2', 'delivery');
    expect([...storeNames([drive, delivery]).values()]).toEqual(['Carrefour Drive', 'Carrefour Livraison']);
  });
  it('reads the price for one unit in the unit of the sort when a store writes it', () => {
    expect(plain(forOne(['9,40 € / KG', '9,96 €/kg'], 'g'))).toBe('9,40 € le kilo');
    expect(plain(forOne(['0,98 € / L', '0,30 €/PCE'], 'piece'))).toBe('0,30 € la pièce');
    expect(plain(forOne(['1,20 €/100 g']))).toBe('12,00 € le kilo');
    expect(forOne(['', 'le lot'])).toBe('');
  });
  it('shows a product that was ticked and that no store shows any more as it was last seen', () => {
    const reference: Reference = { id: 'ean:1', name: 'Œufs bio', brand: '', quantity: 'x6', prices: [
      { store: storeId(B), name: 'Magasin auchan 1', channel: 'drive', area: '', catalogue: false, price: null, unit: '', at: AT },
      { store: 'gone', name: 'Ancien magasin', channel: 'drive', area: '', catalogue: true, price: 2.5, unit: '0,42 € / PCE', url: 'https://www.carrefour.fr/p/2', at: AT }] };
    const line = referenceLine(reference, storeNames([A, B]), 'piece');
    expect(line.key).toBe('kept ean:1');
    expect(plain(line.note)).toBe('x6 · 0,42 € la pièce');
    expect(line.prices.map(({ name, cents, url, catalogue }) => [name, cents, url, catalogue])).toEqual([['Ancien magasin', 250, 'https://www.carrefour.fr/p/2', true], ['Auchan', null, '', false]]);
  });
});

describe('what a tick keeps', () => {
  it('is the product with the price of every store that shows it', () => {
    const one = offer(3.3, '0,28 € / PCE'), other = offer(3.55, '0,30 €/PCE', { url: 'https://www.auchan.fr/p/1' });
    const shown: Shown[] = [{ store: A, result: { items: [one], partial: false, skipped: 0, catalogue: false, observedAt: AT } }, { store: B, result: { items: [other], partial: false, skipped: 0, catalogue: true, observedAt: AT } }];
    const [reference, ...rest] = asReferences([product([A, one], [B, other])], shown);
    expect(rest).toEqual([]);
    expect(reference.id).toBe('ean:03999000100018');
    expect(reference.prices.map(({ store: id, price, catalogue, url }) => [id, price, catalogue, url])).toEqual([[storeId(A), 3.3, false, one.url], [storeId(B), 3.55, true, other.url]]);
  });
});

describe('where the lines stand', () => {
  const now = { main: ['a', 'b', 'c', 'd', 'e', 'f', 'g'], more: ['m'], away: ['z'], out: [], kept: ['k'] };
  it('shows the first ones, what is ticked and what is only kept; the others wait', () => {
    expect(arrange(null, now, new Set(['g', 'z']), false)).toEqual({ top: ['a', 'b', 'c', 'd', 'e', 'g', 'z', 'k'], rest: ['f', 'm'], away: [], out: [] });
    expect(arrange(null, { ...now, kept: [] }, new Set(), false)).toEqual({ top: ['a', 'b', 'c', 'd', 'e'], rest: ['f', 'g', 'm'], away: ['z'], out: [] });
  });
  it('keeps what is on screen where it is while a search goes on, and puts what comes after it', () => {
    const before = { top: ['c', 'd'], rest: [], away: ['z'], out: [] };
    expect(arrange(before, { main: ['a', 'b', 'c', 'd', 'e', 'f'], more: ['m'], away: ['y', 'z'], out: [], kept: [] }, new Set(['m']), true))
      .toEqual({ top: ['c', 'd', 'a', 'b', 'e', 'm'], rest: ['f'], away: ['z', 'y'], out: [] });
    expect(arrange({ top: ['a', 'b', 'c', 'd', 'e'], rest: [], away: [], out: [] }, { main: ['n', 'a', 'b', 'c', 'd', 'e'], more: [], away: [], out: [], kept: [] }, new Set(), true))
      .toEqual({ top: ['a', 'b', 'c', 'd', 'e'], rest: ['n'], away: [], out: [] });
  });
  it('sorts again when the search ends, without hiding a line that stood first, and drops what is gone', () => {
    expect(arrange({ top: ['c', 'd', 'x'], rest: ['n'], away: [], out: [] }, { main: ['n', 'a', 'b', 'c', 'e', 'f', 'd'], more: [], away: [], out: [], kept: [] }, new Set(), false))
      .toEqual({ top: ['n', 'a', 'b', 'c', 'e', 'd'], rest: ['f'], away: [], out: [] });
  });
  it('puts behind a fold of its own what the visitor does not want, unless it is ticked', () => {
    const then = { main: ['a'], more: [], away: [], out: ['x', 'y'], kept: [] };
    expect(arrange(null, then, new Set(['y']), false)).toEqual({ top: ['a', 'y'], rest: [], away: [], out: ['x'] });
  });
  it('gives the article that follows in the list', () => {
    const items = [{ id: 'a' }, { id: 'b' }];
    expect([following(items, 'a'), following(items, 'b'), following(items, 'x')]).toEqual([{ id: 'b' }, undefined, undefined]);
  });
});

describe('the quantity as it is typed', () => {
  it('takes kilograms and litres as a way to type grams and millilitres', () => {
    expect(typedNeed('1,5', 'kg')).toEqual({ need: { amount: 1500, unit: 'g' }, choice: 'kg', refusal: '' });
    expect(typedNeed('0.75', 'l').need).toEqual({ amount: 750, unit: 'ml' });
    expect(typedNeed(' 1 500 ', 'g').need).toEqual({ amount: 1500, unit: 'g' });
    expect(typedNeed('2', 'pack').need).toEqual({ amount: 2, unit: 'pack' });
    expect(typedNeed('12', 'piece').need).toEqual({ amount: 12, unit: 'piece' });
  });
  it('takes a unit written after the number before the one chosen', () => {
    expect(typedNeed('1,5 kg', 'pack')).toEqual({ need: { amount: 1500, unit: 'g' }, choice: 'kg', refusal: '' });
    expect(typedNeed('500g', 'piece')).toEqual({ need: { amount: 500, unit: 'g' }, choice: 'g', refusal: '' });
    expect(typedNeed('2 Litres', 'g').need).toEqual({ amount: 2000, unit: 'ml' });
  });
  it('has no quantity without a number, and refuses what is not one', () => {
    expect(typedNeed('  ', 'kg')).toEqual({ need: null, choice: 'kg', refusal: '' });
    for (const [raw, choice] of [['abc', 'g'], ['1,5', 'pack'], ['0', 'g'], ['100', 'pack'], ['1,2345', 'kg'], ['1001', 'kg'], ['2 pots', 'g'], ['-3', 'g'], ['1000', 'piece']] as const) {
      const { need, refusal } = typedNeed(raw, choice);
      expect([raw, need, refusal !== '']).toEqual([raw, null, true]);
    }
    expect(plain(typedNeed('100', 'pack').refusal)).toBe('Un nombre entier, de 1 à 99 paquets.');
    expect(plain(typedNeed('1001', 'kg').refusal)).toBe('Au plus 1 000 kg, au gramme ou au millilitre près.');
  });
  it('shows a quantity in the unit it was typed in while it fits, otherwise in kilograms or litres from a thousand', () => {
    expect(needFields(undefined)).toEqual({ amount: '', choice: 'pack' });
    expect(needFields(undefined, 'kg')).toEqual({ amount: '', choice: 'kg' });
    expect(needFields({ amount: 1500, unit: 'g' })).toEqual({ amount: '1,5', choice: 'kg' });
    expect(needFields({ amount: 1500, unit: 'g' }, 'g')).toEqual({ amount: '1500', choice: 'g' });
    expect(needFields({ amount: 500, unit: 'g' }, 'kg')).toEqual({ amount: '0,5', choice: 'kg' });
    expect(needFields({ amount: 750, unit: 'ml' }, 'kg')).toEqual({ amount: '750', choice: 'ml' });
    expect(needFields({ amount: 2000, unit: 'ml' })).toEqual({ amount: '2', choice: 'l' });
    expect(needFields({ amount: 6, unit: 'piece' }, 'pack')).toEqual({ amount: '6', choice: 'piece' });
    for (const need of [{ amount: 1250, unit: 'g' }, { amount: 3, unit: 'pack' }, { amount: 999_999, unit: 'ml' }] as const) {
      const fields = needFields(need);
      expect(typedNeed(fields.amount, fields.choice).need).toEqual(need);
    }
  });
});

describe('a line whose EAN comes while it is on screen', () => {
  it('keeps its place, and is there once', () => {
    const names = new Map([['auchan:C1', 'ean:1']]);
    expect(renamed({ top: ['a', 'auchan:C1', 'b'], rest: ['c'], away: [], out: [] }, names)).toEqual({ top: ['a', 'ean:1', 'b'], rest: ['c'], away: [], out: [] });
    expect(renamed({ top: ['ean:1', 'b'], rest: ['auchan:C1'], away: ['d'], out: [] }, names)).toEqual({ top: ['ean:1', 'b'], rest: [], away: ['d'], out: [] });
  });
});
