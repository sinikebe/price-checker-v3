import { describe, expect, it } from 'vitest';
import type { Need } from '../public/app/quantity.js';
import type { Reference, SeenPrice } from '../public/app/selection.js';
import { parseUnticked, splitBasket } from '../public/app/split.js';
import { storeId, type Store } from '../public/app/stores.js';
import { basketTotals, type Article } from '../public/app/totals.js';

const store = (key: string): Store => ({ brand: 'auchan', key, channel: 'drive', name: `Magasin ${key}`, address: '1 rue Exemple 75001 Paris',
  distance_km: 1, identification: 'store_id', services: [], searched_from: '75001 Paris' });
const [a, b, c, d] = ['a', 'b', 'c', 'd'].map(store) as [Store, Store, Store, Store];
const seen = (s: Store, price: number | null, more: Partial<SeenPrice> = {}): SeenPrice => ({ store: storeId(s), name: s.name, channel: s.channel, area: '', catalogue: false, price, unit: '',
  at: '2026-12-22T10:00:00.000Z', ...more });
let made = 0;
const reference = (prices: SeenPrice[], quantity = ''): Reference => ({ id: `ean:${++made}`, name: `Produit ${made}`, brand: '', quantity, prices });
const article = (name: string, prices: SeenPrice[], need?: Need, quantity = ''): Article => ({ id: name, name, references: [reference(prices, quantity)], ...(need && { need }) });
const split = (basket: Article[], stores: Store[], ...off: Store[]) => splitBasket(basket, basketTotals(basket, stores), new Set(off.map(storeId)));
/** What is bought in each store: the articles, their cost, the saving and how many no other ticked store has. */
const said = ({ parts }: ReturnType<typeof split>) => Object.fromEntries(parts.map(({ total, picks, cents, saving, needed }) => [total.store.key, [picks.map(({ line }) => line.article.name).join(' '), cents, saving, needed]]));

describe('the basket split over the ticked stores', () => {
  const basket = [
    article('Lait', [seen(a, 1.2), seen(b, 1), seen(c, 1.5)]),
    article('Riz', [seen(a, 2), seen(b, 2.5), seen(c, 3)]),
    article('Café', [seen(c, 4)]),
  ];
  it('buys each article where it costs the least, and says what each store saves', () => {
    const all = split(basket, [a, b, c]);
    expect(said(all)).toEqual({ a: ['Riz', 200, 50, 0], b: ['Lait', 100, 20, 0], c: ['Café', 400, 0, 1] });
    expect([all.cents, all.count, all.missing]).toEqual([700, 3, []]);
    expect(Object.fromEntries(all.parts.map(({ total, picks }) => [total.store.key, picks[0]?.next?.total.store.key]))).toEqual({ a: 'b', b: 'a', c: undefined });
  });
  it('is worked out again without the unticked ones, and says what they would save', () => {
    const without = split(basket, [a, b, c], b);
    expect(said(without)).toEqual({ a: ['Lait Riz', 320, 130, 0], b: ['Lait', 100, 20, 0], c: ['Café', 400, 0, 1] });
    expect([without.cents, without.count]).toEqual([720, 3]);
    expect(without.parts.map(({ total, ticked }) => [total.store.key, ticked])).toEqual(split(basket, [a, b, c]).parts.map(({ total }) => [total.store.key, total.store.key !== 'b']));
  });
  it('names what no ticked store has: a price known elsewhere before any other reason', () => {
    const more = [...basket, article('Œufs', [seen(a, null), seen(b, null, { at: '2026-12-01T10:00:00.000Z' })]), article('Sel', [])];
    expect(split(more, [a, b, c], c).missing.map(({ article: { name }, why, seen: s }) => [name, why, s?.at])).toEqual([
      ['Café', 'unticked', undefined], ['Œufs', 'unavailable', '2026-12-01T10:00:00.000Z'], ['Sel', 'unseen', undefined]]);
    const none = split(basket, [a, b, c], a, b, c);
    expect([none.cents, none.count, none.oldest, none.alone, none.missing.map(({ why }) => why)]).toEqual([0, 0, '', null, ['unticked', 'unticked', 'unticked']]);
    // Nothing else is ticked: each of them would bring its articles, and there is no saving to speak of.
    expect(said(none).a).toEqual(['Lait Riz', 320, 0, 2]);
  });
  it('is compared to the best single store, on the articles that one has', () => {
    const { alone } = split(basket, [a, b, c]);
    expect([alone?.total.store.key, alone?.saving, alone?.more]).toEqual(['c', 150, 0]);
    const partial = split(basket, [a, b, c], c).alone;
    expect([partial?.total.store.key, partial?.saving, partial?.more]).toEqual(['a', 20, 0]);
    const more = split([basket[0]!, basket[1]!, article('Sel', [seen(b, 1)]), article('Thé', [seen(a, 1)]), article('Eau', [seen(a, 1)])], [a, b]).alone;
    expect([more?.total.store.key, more?.saving, more?.more]).toEqual(['a', 20, 1]);
  });
});

describe('at the same cost', () => {
  it('goes to a store that is needed anyway, then to the one with the most articles: the fewest stores', () => {
    const tied = article('Lait', [seen(a, 1), seen(b, 1)]);
    expect(said(split([tied, article('Riz', [seen(a, 3), seen(b, 2)])], [a, b]))).toMatchObject({ a: ['', 0, 0, 0], b: ['Lait Riz', 300, 100, 0] });
    const spread = split([article('Un', [seen(a, 1), seen(b, 1)]), article('Deux', [seen(b, 1), seen(c, 1)]), article('Trois', [seen(c, 1), seen(b, 1)])], [a, b, c]);
    expect(spread.parts.filter(({ picks }) => picks.length).map(({ total }) => total.store.key)).toEqual(['b']);
  });
  it('an unticked store has nothing to bring', () => {
    expect(said(split([article('Lait', [seen(a, 1), seen(b, 1)])], [a, b], b)).b).toEqual(['', 0, 0, 0]);
  });
});

it('keeps what the totals say: whole packages, contents that are about right, the age of the prices', () => {
  const need: Need = { amount: 1000, unit: 'g' };
  const rice: Article = { id: 'Riz', name: 'Riz', need, references: [reference([seen(a, 2, { at: '2026-11-01T10:00:00.000Z' })], 'environ 500 g'), reference([seen(b, 5)], '1 kg')] };
  const basket = [rice, article('Lait', [seen(b, 1)])];
  const { parts, cents, about, oldest } = split(basket, [a, b]);
  expect([cents, about, oldest]).toEqual([500, true, '2026-11-01T10:00:00.000Z']);
  // The saving is as old as the oldest of the two prices it compares.
  expect(parts.map(({ total, saving, about: rough, since }) => [total.store.key, saving, rough, since]).sort()).toEqual([['a', 100, true, '2026-11-01T10:00:00.000Z'], ['b', 0, false, '']]);
  const old = split([article('Riz', [seen(a, 2), seen(b, 3, { at: '2026-01-05T10:00:00.000Z' })]), article('Lait', [seen(a, 2), seen(b, 1)])], [a, b]);
  expect(old.parts.map(({ total, oldest: its, since }) => [total.store.key, its.slice(0, 7), since.slice(0, 7)]).sort()).toEqual([['a', '2026-12', '2026-01'], ['b', '2026-12', '2026-12']]);
});

it('a tick changes the split by exactly what it says, in any basket', () => {
  let seed = 7;
  const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  const stores = [a, b, c, d];
  for (let round = 0; round < 400; round++) {
    const basket = Array.from({ length: 1 + next(7) }, (_, n) => article(`${n}`, stores.filter(() => next(4)).map(s => seen(s, next(6) ? 1 + next(5) / 10 : null))));
    const off = stores.filter(() => !next(3)), now = split(basket, stores, ...off);
    // The lowest cost of each article in the ticked stores, worked out apart.
    const costs = basket.map(({ references: [r] }) => Math.min(...r!.prices.filter(p => p.price !== null && !off.some(s => storeId(s) === p.store)).map(p => Math.round(p.price! * 100)))).filter(Number.isFinite);
    expect([now.cents, now.count]).toEqual([costs.reduce((x, y) => x + y, 0), costs.length]);
    expect(now.count + now.missing.length).toBe(basket.length);
    for (const { total: { store: s }, ticked, picks, saving, needed } of now.parts) {
      const other = split(basket, stores, ...(ticked ? [...off, s] : off.filter(x => x !== s))), [more, less] = ticked ? [now, other] : [other, now];
      const alone = picks.filter(({ next: n }) => !n).reduce((sum, { line }) => sum + line.cents, 0);
      expect([less.cents - more.cents + alone, more.count - less.count]).toEqual([saving, needed]);
    }
  }
});

it('splits what the totals count: a number of packages of the product that costs the least for a kilogram in each store', () => {
  const small = reference([seen(a, 1.25, { unit: '2,50 €/kg' }), seen(b, 1.5, { unit: '3,00 €/kg' })]), large = reference([seen(a, 2, { unit: '2,00 €/kg' }), seen(b, 4, { unit: '4,00 €/kg' })]);
  const rice: Article = { id: 'Riz', name: 'Riz', need: { amount: 2, unit: 'pack' }, references: [small, large] }, basket = [rice, article('Lait', [seen(a, 1), seen(b, 0.5)])];
  const { parts, cents } = split(basket, [a, b]);
  // Two large ones in store a cost more than two small ones in store b: the split goes by what is paid.
  expect(cents).toBe(350);
  expect(parts.map(({ total, picks }) => [total.store.key, picks.map(({ line }) => [line.article.name, line.reference.id, line.count, line.cents])]).sort())
    .toEqual([['a', []], ['b', [['Riz', small.id, 2, 300], ['Lait', expect.any(String), 1, 50]]]]);
});

it('reads the unticked stores again, and nothing else', () => {
  expect([...parseUnticked(JSON.stringify([storeId(a), 3, null, storeId(b)]))]).toEqual([storeId(a), storeId(b)]);
  expect([...parseUnticked(JSON.stringify(Array.from({ length: 250 }, (_, i) => `${i}`)))].at(-1)).toBe('249');
  for (const raw of [null, '', '{', '{"a":1}', '3']) expect(parseUnticked(raw).size).toBe(0);
});
