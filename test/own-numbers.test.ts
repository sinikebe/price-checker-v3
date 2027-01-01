import { describe, expect, it } from 'vitest';
import { byProduct } from '../public/app/by-product.js';
import { choose, correctItems, type Item } from '../public/app/items.js';
import { proposal } from '../public/app/match.js';
import { asReferences } from '../public/app/product-line.js';
import type { Offer, Results } from '../public/app/products.js';
import { searchKey } from '../public/app/price-cache.js';
import { itemResults, touchedBy } from '../public/app/list-results.js';
import { superseded, type Shown } from '../public/app/selection.js';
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
  it('count the same whichever store comes first, once they are one product', () => {
    for (const shown of both(kilo, show(b, offer('Pommes-Golden', 3, { quantity: '1 000 g', unit_price_label: '3,00 €/kg' })))) {
      const item: Item = { id: 'i', name: 'pommes', words: [], need: { amount: 2000, unit: 'g' }, references: [...asReferences(all(shown), shown)], chosen: true };
      expect(basketTotals([item], [a, b]).map(({ store, cents }) => [store.key, cents]).sort()).toEqual([['a', 800], ['b', 600]]);
    }
  });
  it('are two products when they hold as much in another number of pieces', () => {
    const four = show(a, offer('Yaourts', 4, { quantity: '4 x 125 g', unit_price_label: '8,00 €/kg' })), two = show(b, offer('Yaourts', 2, { quantity: '2 x 250 g', unit_price_label: '4,00 €/kg' }));
    for (const shown of both(four, two)) for (const product of all(shown)) {
      const item: Item = { id: 'i', name: 'yaourts', words: [], need: { amount: 4, unit: 'piece' }, references: [...asReferences([product], shown)], chosen: true };
      expect(product.sales).toHaveLength(1);
      expect(basketTotals([item], [product.sales[0].store])[0]?.cents).toBe(400);
    }
    // The same content, whatever the order it is written in.
    expect(all([four, show(b, offer('Yaourts', 4, { quantity: '125 g x 4' }))])).toHaveLength(1);
  });
  it('are two products when packs of another number weigh about as much', () => {
    const steaks = (store: Store, quantity: string, price: number) => show(store, offer('Steaks hachés', price, { brand: 'Alpha', quantity, unit_price_label: `${price * 2},00 €/kg` }));
    for (const [one, other] of [['4 x 125 g environ', '2 x 250 g environ'], ['environ 4 x 125 g', 'environ 2 x 250 g'], ['125 g x 4 env.', '250 g x 2 env.'], ['4 x 125 g', '2 x 250 g environ']] as const)
      for (const shown of both(steaks(a, one, 4), steaks(b, other, 2))) {
        expect(all(shown), one).toHaveLength(2);
        const ticked = choose([{ id: 'i', name: 'steaks', words: [], references: [], chosen: false }], 'i', asReferences(all(shown).filter(({ sales }) => sales[0].store === a), shown));
        expect(prices(ticked[0])).toEqual([['Steaks hachés', [['a', 4]]]]);
        expect(correctItems(ticked, shown)).toBe(ticked);
      }
    // A store that has another pack under the number does not sell the first one any more.
    const kept = choose([{ id: 'i', name: 'steaks', words: [], references: [], chosen: false }], 'i', asReferences(all([steaks(a, '4 x 125 g environ', 4)]), [steaks(a, '4 x 125 g environ', 4)]));
    const since = steaks(a, '2 x 250 g environ', 2);
    expect(prices(correctItems(kept, [{ ...since, result: { ...since.result, observedAt: T[1] } }])[0])).toEqual([['Steaks hachés', [['a', null]]]]);
  });
  it('count the same whichever store comes first when one of them only says about how much', () => {
    const exact = show(a, offer('Rôti', 4, { quantity: '500 g', unit_price_label: '8,00 €/kg' })), about = show(b, offer('Rôti', 4.32, { quantity: '500 g environ', unit_price_label: '8,00 €/kg' }));
    for (const shown of both(exact, about)) {
      const totals = all(shown).map(product => {
        const item: Item = { id: 'i', name: 'rôti', words: [], need: { amount: 500, unit: 'g' }, references: [...asReferences([product], shown)], chosen: true };
        return basketTotals([item], [product.sales[0].store])[0]?.cents;
      });
      expect(totals.sort()).toEqual([400, 432]);
    }
    // The same store may write it both ways: what was kept stays.
    const kept = choose([{ id: 'i', name: 'rôti', words: [], references: [], chosen: false }], 'i', asReferences(all([exact]), [exact]));
    expect(correctItems(kept, [show(a, about.result.items[0]!, T[1])])).toBe(kept);
  });
  it('are one product when they hold the same number of pieces, and say nothing else', () => {
    const count = (one: string, other: string) => all([show(a, offer('Produit', 4, { quantity: one })), show(b, offer('Produit', 4, { quantity: other }))]).length;
    for (const [one, other] of [['6 pièces', '6 pcs'], ['boîte de 12 œufs', '12 oeufs'], ['la pièce', 'l’unité'], ['lot de 6', '6 unités']] as const) expect(count(one, other), one).toBe(1);
    expect(count('6 tranches 180 g', '6 tranches 200 g')).toBe(2);
  });
  it('are two products when what they say cannot be read but differs', () => {
    for (const [one, other] of [['500 g + 100 g offerts', '1 kg + 200 g offerts'], ['1.000 g', '1.500 g'], ['2 à 3 pièces', '5 à 6 pièces'], ['1 500 g', '500 g']] as const)
      expect(all([show(a, offer('Pommes', 4, { quantity: one })), show(b, offer('Pommes', 4, { quantity: other }))]), one).toHaveLength(2);
  });
  it('are not taken for one when only one of them says what it holds', () => {
    expect(all([kilo, show(b, offer('Pommes Golden', 2))])).toHaveLength(2);
  });
});

describe('two brands under one number', () => {
  const now = Date.parse('2026-12-25T15:00:00.000Z'), yogurt = (brand: string, price: number) => offer('Yaourt nature', price, { brand, quantity: '4 x 125 g', unit_price_label: `${price * 2},00 €/kg` });
  const alpha = show(a, yogurt('Alpha', 4)), beta = show(b, yogurt('Bêta', 2));
  const brands = (shown: Shown[]) => all(shown).map(({ sales }) => sales.map(({ store, offer }) => [store.key, offer.brand, offer.price]));
  it('are two products on screen, in what is proposed and in what a tick keeps, now and at the next opening', () => {
    for (const shown of both(alpha, beta)) {
      expect(brands(shown).sort()).toEqual([[['a', 'Alpha', 4]], [['b', 'Bêta', 2]]]);
      expect(proposal({ name: 'yaourt nature', words: [] }, shown, undefined, now).references.map(({ brand, prices }) => [brand, prices.map(seen => seen.price)])).toEqual([['Bêta', [2]]]);
      const ticked = choose([{ id: 'i', name: 'yaourt', words: [], references: [], chosen: false }], 'i', asReferences(all(shown).filter(({ sales }) => sales[0].offer.brand === 'Alpha'), shown));
      expect(prices(ticked[0])).toEqual([['Yaourt nature', [['a', 4]]]]);
      expect(correctItems(ticked, shown, now)).toBe(ticked);
    }
  });
  it('take the number from each other in one store, unless one of them may be the other', () => {
    const kept = (brand: string) => choose([{ id: 'i', name: 'yaourt', words: [], references: [], chosen: false }], 'i', asReferences(all([show(b, yogurt(brand, 5))]), [show(b, yogurt(brand, 5))]));
    const after = (brand: string, next: string) => correctItems(kept(brand), [show(b, yogurt(next, 2), T[1])], now)[0]?.references[0]?.prices.map(seen => seen.price);
    expect(after('Alpha', 'Bêta')).toEqual([null]);
    for (const [one, next] of [['Alpha', ''], ['', 'Alpha'], ['Alpha', 'Alpha Bio'], ['Alpha, Groupe', 'Alpha']] as const) expect(after(one, next), `${one} > ${next}`).toEqual([5]);
    for (const next of ['ALPHA', 'Alpha.']) expect(after('Alpha', next), next).toEqual([2]);
    for (const [one, next] of [['Bêta, Groupe', 'groupe, BETA'], ['Coca-Cola', 'CocaCola'], ['D’Aucy', 'Daucy']] as const) expect(after(one, next), `${one} > ${next}`).toEqual([2]);
    expect(after('Coca-Cola, Groupe', 'CocaCola')).toEqual([5]);
  });
  it('are one product under a barcode', () => {
    for (const shown of both(show(a, { ...yogurt('Alpha', 4), ean: '3560070937059' }), show(b, { ...yogurt('Bêta', 2), ean: '3560070937059' }))) expect(all(shown)).toHaveLength(1);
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

describe('what the kept results say of a number', () => {
  const now = Date.parse('2026-12-25T15:00:00.000Z'), from = show(a, offer('Rôti de porc', 9));
  const list = choose([{ id: 'i', name: 'rôti', words: [], references: [], chosen: false }], 'i', [...asReferences(all([from]), [from])]);
  const then = show(b, offer('Rôti de porc', 5), T[1]), had = correctItems(list, [then], now);
  const at = (items: readonly Item[], store = b) => items[0]?.references[0]?.prices.find(seen => seen.store === storeId(store))?.price;
  it('is not read when it is not sure, nor when its date is still to come', () => {
    expect(at(had)).toBe(5);
    for (const doubt of [show(b, offer('ROTI DE PORC', 7), T[2]), show(b, offer('Rôti de porc', 7, { quantity: '1 kg' }), T[2]), show(b, offer('Tarte', 1), '2027-12-25T10:00:00.000Z')]) {
      expect(correctItems(had, [then, doubt], now)).toBe(had);
      // What is sure and older than the doubt still counts.
      expect(at(correctItems(list, [doubt, then], now))).toBe(5);
    }
  });
  it('is the same product when only a space or a case differs', () => {
    const packs = show(a, offer('Yaourts 1kg x6', 3)), again = show(b, offer('YAOURTS 1 kg x 6', 2));
    for (const shown of both(packs, again)) expect(all(shown)).toHaveLength(1);
  });
  it('concerns one destination when the store delivers', () => {
    const to = (postcode: string, city: string): Store => ({ ...b, channel: 'delivery', delivery_area: { postcode, city } });
    const paris = to('75001', 'Paris'), lyon = to('69001', 'Lyon'), kept = correctItems(list, [show(paris, offer('Rôti de porc', 5), T[1])], now);
    expect(at(kept, paris)).toBe(5);
    expect(correctItems(kept, [show(lyon, offer('Tarte', 1), T[2])], now)).toBe(kept);
    expect(at(correctItems(kept, [show(paris, offer('Tarte', 1), T[2])], now), paris)).toBeNull();
  });
});

describe('a price whose number the store gave to another product since', () => {
  const golden = (store: Store, price: number, at: string) => show(store, offer('Pommes Golden', price, { quantity: '1 kg', unit_price_label: `${price},00 €/kg` }), at);
  const gala = show(b, offer('Pommes Gala', 2, { quantity: '1 kg', unit_price_label: '2,00 €/kg' }), T[1]);
  const article: Item = { id: 'i', name: 'Pommes Golden', words: ['Pommes Gala'], references: [], chosen: false };
  const key = ({ name, words }: Item, at: number) => searchKey([name, ...words][at] ?? '');
  const now = Date.parse('2026-12-25T15:00:00.000Z');
  it('is neither shown, proposed nor ticked', () => {
    const kept = new Map([[key(article, 0), [golden(a, 4, T[0]), golden(b, 1, T[0])]], [key(article, 1), [gala]]]), { shown } = itemResults(article, [a, b], kept);
    expect(all(shown).map(({ sales }) => sales.map(({ store, offer }) => [store.key, offer.name, offer.price]))).toEqual([[['a', 'Pommes Golden', 4]], [['b', 'Pommes Gala', 2]]]);
    expect(proposal(article, shown, undefined, now).references.map(({ name }) => name)).toEqual(['Pommes Gala']);
    // The total after a tick is the one of the next opening.
    const ticked = choose([{ ...article, need: { amount: 1000, unit: 'g' } }], 'i', asReferences(all(shown).filter(({ sales }) => sales[0].offer.name === 'Pommes Golden'), shown));
    expect(prices(ticked[0])).toEqual([['Pommes Golden', [['a', 4]]]]);
    expect(correctItems(ticked, [...kept.values()].flat(), now)).toBe(ticked);
  });
  it('is left out when another article showed it, whatever it is', () => {
    const kept = new Map([[key(article, 0), [golden(b, 1, T[0])]]]), tart = show(b, offer('Tarte', 8), T[1]);
    expect(itemResults(article, [b], kept).shown[0]?.result.items).toHaveLength(1);
    expect(itemResults(article, [b], kept, undefined, superseded([...kept.values()].flat().concat(tart), now)).shown[0]?.result.items).toEqual([]);
  });
  it('stays on a doubt, for another destination, on a date to come, or when it was shown again', () => {
    const to = (postcode: string): Store => ({ ...b, channel: 'delivery', delivery_area: { postcode, city: 'X' } }), one = golden(b, 1, T[0]);
    const safe = [[one, show(b, offer('POMMES GOLDEN', 2), T[1])], [golden(to('75001'), 1, T[0]), { ...gala, store: to('69001') }], [one, { ...gala, result: { ...gala.result, observedAt: '2999-12-25T10:00:00.000Z' } }]];
    for (const shown of safe) expect(superseded(shown, now).size).toBe(0);
    const again = golden(b, 1, T[2]);
    for (const shown of [[one, gala, again], [again, gala, one]]) expect(superseded(shown, now)).toEqual(new Set([gala.result.items[0]]));
  });
});

describe('the articles to propose something for again after an answer', () => {
  const item = (name: string, references: Item['references'] = []): Item => ({ id: name, name, words: [], references, chosen: false });
  const roast = show(b, offer('Rôti', 5)), tart = show(b, offer('Tarte', 1)), milk = show(b, offer('Lait', 1, { ean: '3560070937059' }));
  const held = (shown: Shown) => [...asReferences(all([shown]), [shown])], kept = new Map([[searchKey('rôti'), [roast]], [searchKey('lait'), [milk]]]);
  it('are those whose product has a number of the answer, or of the one it replaces', () => {
    for (const answers of [[undefined, tart], [tart, milk], [tart, { ...tart, result: { ...tart.result, items: [] } }]]) expect(touchedBy(kept, answers, false)(item('rôti', held(roast)))).toBe(true);
    for (const answers of [[undefined, milk], [milk, milk]]) expect(touchedBy(kept, answers, true)(item('rôti', held(roast)))).toBe(false);
    // A barcode names one product everywhere.
    expect(touchedBy(kept, [undefined, milk], true)(item('lait', held(milk)))).toBe(false);
  });
  it('are those without a product whose searches showed such a number, once the past changed', () => {
    expect(touchedBy(kept, [undefined, tart], true)(item('rôti'))).toBe(true);
    expect(touchedBy(kept, [undefined, tart], false)(item('rôti'))).toBe(false);
    for (const name of ['lait', 'pain']) expect(touchedBy(kept, [undefined, tart], true)(item(name))).toBe(false);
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
  it('is then, in the other store, its next product', () => {
    const next = offer('Pommes Golden', 3.1, { ean: '3560070937059', unit_price_label: '3,10 €/kg' }), { store, result } = show(b, offer('Pommes Gala', 3, { unit_price_label: '3,00 €/kg' }));
    for (const shown of both(show(a, offer('Pommes Golden', 2, { unit_price_label: '2,00 €/kg' })), { store, result: { ...result, items: [...result.items, next] } }))
      expect(proposal(words, shown).references.map(({ id, prices }) => [id, prices.map(seen => seen.price)]).sort()).toEqual([['coursesu:02000000000008', [2]], ['ean:03560070937059', [3.1]]]);
  });
  it('stays when the visitor adds a wider word', () => {
    const milk = [show(a, offer('Lait demi-écrémé', 1, { ean: '3560070937059', unit_price_label: '1,00 €/l' }))];
    for (const others of [[], ['Lait']]) expect(proposal({ name: 'Lait demi-écrémé', words: others }, milk).references.map(({ name }) => name)).toEqual(['Lait demi-écrémé']);
  });
  it('reads one barcode written in two ways by its clearest name', () => {
    const ean = { ean: '3560070937059' };
    for (const shown of both(show(a, offer('ROTI', 4, { ...ean, unit_price_label: '4,00 €/kg' })), show(b, offer('Rôti', 3, { ...ean, unit_price_label: '3,00 €/kg' }))))
      expect(proposal({ name: 'Rôti', words: [] }, shown).references.map(({ prices }) => prices.map(({ price }) => price).sort())).toEqual([[3, 4]]);
  });
  it('does not follow the order of the stores when all costs the same', () => {
    const one = offer('Pommes Golden', 2, { ean: '3560070937059', unit_price_label: '2,00 €/kg' }), two = { ...one, name: 'Pommes Gala', ean: '3560070937066' };
    const at = (store: Store, items: Offer[]): Shown => ({ store, result: { items, partial: false, skipped: 0, catalogue: false, observedAt: T[0] } });
    expect(new Set(both(at(a, [one, two]), at(b, [two, one])).map(shown => proposal(words, shown).references.map(({ id }) => id).join())).size).toBe(1);
  });
  it('is none when nothing compares them: the visitor chooses', () => {
    for (const shown of both(golden(''), gala(''))) expect(proposal(words, shown)).toMatchObject({ references: [], doubt: true });
  });
});
