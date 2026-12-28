import { describe, expect, it } from 'vitest';
import { byProduct, byUnitPrice, columnNames, compare, shopNames } from '../public/app/by-product.js';
import type { Offer } from '../public/app/products.js';
import { storeId, type Store } from '../public/app/stores.js';

const store = (brand: string, key: string, more: Partial<Store> = {}): Store => ({ brand, key, channel: 'drive', name: `Magasin ${key}`, address: `${key} rue Exemple 75001 Paris`,
  distance_km: 1, identification: 'store_id', services: [], searched_from: '75001 Paris', ...more });
const offer = (ean: string, price: number | null = 1, more: Partial<Offer> = {}): Offer => ({ ean, ean_options: [], reference: '', name: `Produit ${ean}`, brand: 'Exemple', quantity: '470 g',
  url: 'https://www.example.com/p', price, available: price !== null, unit_price_label: '', ...more });
const own = (reference: string, price: number | null = 1, more: Partial<Offer> = {}) => offer('', price, { reference, name: `Produit ${reference}`, ...more });
const shows = (store: Store, ...items: Offer[]) => ({ store, result: { items, partial: false, skipped: 0, catalogue: false, observedAt: '2026-12-25T10:00:00.000Z' } });
const A = '3560070937059', B = '3665468403601', C = '3017620422003', D = '96385074';
const u = store('coursesu', 'u1'), inter = store('intermarche', 'i1'), carrefour = store('carrefour', 'c1');
const drive = store('auchan', 'a1'), delivery = store('auchan', 'a2', { channel: 'delivery' });
const names = (products: { sales: { offer: Offer }[] }[]) => products.map(p => p.sales[0]!.offer.name);

describe('the products by the price of a kilogram, a litre or a piece', () => {
  const E = '4006381333931';
  /** @param labels By product, what each store writes. */
  const sorted = (...labels: [string, ...(string | null)[]][]) => {
    const { shared, alone } = byProduct([u, inter].map((shop, at) => shows(shop, ...labels.flatMap(([ean, ...own]) => own[at] === undefined ? [] : [offer(ean, own[at] === null ? null : 1, { unit_price_label: own[at] ?? '1 €/kg' })]))));
    const { products, units, by, without } = byUnitPrice([...shared, ...alone.flatMap(s => s.products)]);
    expect(products.map(p => by.has(p.key))).toEqual(products.map((_, at) => at < products.length - without));
    return [names(products).map(name => name.split(' ')[1]), units, without];
  };
  it('puts the cheapest first, whatever sells it and by the store that asks the least', () => {
    expect(sorted([A, '9,50 €/kg', '4,00 €/kg'], [B, '3,20 €/kg'], [C, '12 €/kg', '11 €/kg'])).toEqual([[B, A, C], ['g'], 0]);
  });
  it('compares what is written for 100 g or 1 cl with the rest', () => {
    expect(sorted([A, '0,90 €/100 g'], [B, '8,50 €/kg'], [C, '9,10 €/kg'])).toEqual([[B, A, C], ['g'], 0]);
    expect(sorted([A, '0,02 €/cl'], [B, '1,50 €/L'], [C, '1,20 € / 1 L'])).toEqual([[C, B, A], ['ml'], 0]);
    expect(sorted([A, '6 € / le kg'], [B, '5 € le kilo'], [C, '1 €/100g'])).toEqual([[B, A, C], ['g'], 0]);
  });
  it('never compares a kilogram with a litre or a piece: the unit of the most products comes first', () => {
    expect(sorted([A, '0,20 €/pièce'], [B, '5 €/kg'], [C, '3 €/kg'], [D, '1 €/l'])).toEqual([[C, B, D, A], ['g', 'ml', 'piece'], 0]);
    // One store writes a price for a piece, another for a kilogram.
    expect(sorted([A, '0,20 €/pièce', '6 €/kg'], [B, '5 €/kg'], [C, '3 €/kg'])).toEqual([[C, B, A], ['g'], 0]);
  });
  it('leaves at the end, as they were, those that no available offer gives a price for', () => {
    expect(sorted([A, ''], [B, null], [C, '7 €/kg'], [E, '0,90 €/1100 g'])).toEqual([[C, A, B, E], ['g'], 3]);
    expect(sorted([A, ''], [B, ''])).toEqual([[A, B], [], 2]);
    expect(sorted()).toEqual([[], [], 0]);
  });
});

describe('the results product by product', () => {
  it('shows a product of several stores once, whatever the length of its EAN, and lists the others under their store', () => {
    const { shared, alone } = byProduct([shows(u, offer(A, 2), offer(B)), shows(inter, offer(`0${A}`, 3), offer(C))]);
    expect(shared.map(p => p.sales.map(s => [s.store.key, s.offer.price]))).toEqual([[['u1', 2], ['i1', 3]]]);
    expect(alone.map(s => [s.store.key, names(s.products)])).toEqual([['u1', [`Produit ${B}`]], ['i1', [`Produit ${C}`]]]);
  });
  it('puts the products of the most stores first, then follows the order of the sites', () => {
    const { shared } = byProduct([shows(u, offer(D), offer(A), offer(B), offer(C)), shows(inter, offer(C), offer(B), offer(A)), shows(carrefour, offer(D), offer(B))]);
    expect(names(shared)).toEqual([B, D, C, A].map(ean => `Produit ${ean}`));
  });
  it('matches the numbers of a retailer between its own stores only, and nothing on a name or a possible EAN', () => {
    const twin = { name: 'Mayonnaise', ean_options: [A] };
    const { shared, alone } = byProduct([shows(u, offer(A, 1, { name: 'Mayonnaise' })), shows(drive, own('C1', 1, twin)), shows(delivery, own('C1', 1.2, twin))]);
    expect(shared.map(p => [p.id, p.sales.length])).toEqual([['auchan:C1', 2]]);
    // The reference of the retailer is enough, even if two of its stores write the name differently.
    expect(byProduct([shows(drive, own('C1', 1)), shows(delivery, own('C1', 1, { name: 'Autre nom' }))]).shared).toHaveLength(1);
    expect(alone.map(s => s.store.key)).toEqual(['u1']);
  });
  it('puts an Auchan product with the same EAN elsewhere, even where one of its stores does not show it', () => {
    const { shared, alone } = byProduct([shows(u, offer(A, 1)), shows(drive, own('C1', 2, { ean: A })), shows(delivery, own('C1', 3))]);
    expect(shared.map(p => [p.id, p.sales.map(s => s.offer.price)])).toEqual([[`ean:0${A}`, [1, 2, 3]]]);
    expect(alone).toEqual([]);
  });
  it('does not merge two products that two stores of a retailer gave the same number of their own', () => {
    const two = store('coursesu', 'u2'), number = '2000000000015';
    const { shared, alone } = byProduct([shows(u, offer(number, 9, { name: 'Rôti de porc' })), shows(two, offer(number, 3, { name: 'Tarte aux pommes' }))]);
    expect(shared).toEqual([]);
    // One tick still keeps both, as the selection knows them by their number alone.
    expect(new Set(alone.flatMap(s => s.products.map(p => p.id))).size).toBe(1);
    expect(new Set(alone.flatMap(s => s.products.map(p => p.key))).size).toBe(2);
    expect(byProduct([shows(u, offer(number, 9, { name: 'Rôti de porc' })), shows(two, offer(number, 8, { name: 'Rôti de Porc' }))]).shared).toHaveLength(1);
  });
  it('takes one offer per store for a product that it names twice: the last, as a tick does', () => {
    const { shared, alone } = byProduct([shows(drive, own('C1', 1), own('C1', 2, { ean: A }))]);
    expect(shared).toEqual([]);
    expect(alone[0]!.products.map(p => p.sales.map(s => s.offer.price))).toEqual([[2]]);
  });
  it('dates each price: that of its results, unless a later search renewed it', () => {
    const renewed = '2026-12-25T18:00:00.000Z';
    const { shared } = byProduct([shows(u, offer(A)), shows(inter, offer(A, 1, { at: renewed }))]);
    expect(shared[0]!.sales.map(s => s.at)).toEqual(['2026-12-25T10:00:00.000Z', renewed]);
  });
  it('has nothing to show for a store that found nothing', () => {
    expect(byProduct([shows(u)])).toEqual({ shared: [], alone: [] });
  });
});

describe('comparing the prices of a product', () => {
  const rank = (...prices: (number | null)[]) => compare({ id: A, key: A, sales: prices.map((price, i) => ({ store: store('coursesu', `u${i}`), offer: offer(A, price), at: '2026-12-25T10:00:00.000Z' })) }).map(s => [s.cents, s.rank, s.more]);
  it('sorts them, with what each costs above the lowest, to the cent', () => {
    expect(rank(2.35, 2.49, null, 2.29)).toEqual([[229, 'best', 0], [235, 'more', 6], [249, 'more', 20], [null, '', 0]]);
  });
  it('gives the first place to all those that share the lowest price', () => {
    expect(rank(2, 1.5, 1.5).map(r => r[1])).toEqual(['best', 'best', 'more']);
  });
  it('calls nothing the cheapest when there is nothing to compare', () => {
    expect(rank(1.5, 1.5).map(r => r[1])).toEqual(['same', 'same']);
    expect(rank(1.5, null).map(r => r[1])).toEqual(['', '']);
    expect(rank(null, null).map(r => r[1])).toEqual(['', '']);
  });
});

describe('the short names of the stores', () => {
  const short = (...stores: Store[]) => { const all = shopNames(stores); return stores.map(s => { const { name, mode } = all.get(storeId(s))!; return mode ? `${name} + mode` : name; }); };
  it('are those of the retailers, with the mode when a retailer is there twice', () => {
    expect(short(u, inter, drive, delivery)).toEqual(['U', 'Intermarché', 'Auchan + mode', 'Auchan + mode']);
  });
  it('are their own when a retailer has two stores of the same mode, down to the address if need be', () => {
    expect(short(drive, store('auchan', 'a3'), delivery)).toEqual(['Magasin a1 + mode', 'Magasin a3 + mode', 'Auchan + mode']);
    expect(short(store('coursesu', '1', { name: 'U Exemple' }), store('coursesu', '2', { name: 'U Exemple' }))).toEqual(['U Exemple, 1 rue Exemple 75001 Paris + mode', 'U Exemple, 2 rue Exemple 75001 Paris + mode']);
    const area = (key: string, postcode: string) => store('auchan', key, { name: 'Auchan Livraison', channel: 'delivery', identification: 'delivery_area', delivery_area: { city: 'Lyon', postcode } });
    expect(short(area('z1', '69001'), area('z2', '69002'))).toEqual(['Auchan Livraison 69001 Lyon + mode', 'Auchan Livraison 69002 Lyon + mode']);
  });
  it('are cut in the columns of the table, but never into the name of another store', () => {
    const cut = (...names: string[]) => [...columnNames(names.map((name, i) => store('intermarche', `i${i}`, { name }))).values()];
    expect(cut('Intermarché SUPER Saint-Exemple Nord', 'Intermarché SUPER Saint-Exemple Sud')).toEqual(['Intermarché … Exemple Nord', 'Intermarché … Exemple Sud']);
    // The same end: both stay whole.
    const two = ['Intermarché SUPER Saint-Exemple Nord', 'Intermarché HYPER Saint-Exemple Nord'];
    expect(cut(...two)).toEqual(two);
    // Nothing is left out of these.
    expect(cut('Intermarché SUPER Exemple', 'Intermarché Exemple Nord')).toEqual(['Intermarché SUPER Exemple', 'Intermarché Exemple Nord']);
    expect(cut('Intermarché de Montexemplesurgaronne', 'Intermarché Exemple')).toEqual(['Intermarché de Montexemplesurgaronne', 'Intermarché Exemple']);
    expect(cut('Intermarché SUPER de Montexemplesurgaronne', 'Intermarché Exemple')).toEqual(['Intermarché … Montexemplesurgaronne', 'Intermarché Exemple']);
    expect([...columnNames([u, drive]).values()]).toEqual(['U', 'Auchan']);
  });
});
