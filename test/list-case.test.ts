import { describe, expect, it } from 'vitest';
import type { Article } from '../public/app/basket.js';
import { removeArticle, setNeed } from '../public/app/basket.js';
import { articleOf, caseNote, caseOf, cheapest, itemAddress, itemNothing, itemOf, withArticle } from '../public/app/list-case.js';
import { searchKey } from '../public/app/price-cache.js';
import type { Offer, Results } from '../public/app/products.js';
import type { Shown } from '../public/app/selection.js';
import type { Store } from '../public/app/stores.js';

const shop = (brand: string, key: string): Store => ({ brand, key, name: `Magasin ${key}`, address: '1 rue Exemple 75001 Paris', channel: 'drive', distance_km: 2,
  identification: 'store_id', services: [], searched_from: '75001 Paris' });
const u = shop('coursesu', 'u1'), inter = shop('intermarche', 'i1');
const A = '3560070937059', B = '3665468403601', C = '3560070000364';
const offer = (ean: string, price: number | null, unit = '', more: Partial<Offer> = {}): Offer => ({ ean, ean_options: [], reference: '', name: `Produit ${ean}`, brand: 'Exemple', quantity: '470 g',
  url: `https://www.coursesu.com/p/${ean}`, price, available: price !== null, unit_price_label: unit, ...more });
const results = (items: Offer[], more: Partial<Results> = {}): Results => ({ items, partial: false, skipped: 0, catalogue: false, observedAt: '2026-12-25T09:00:00.000Z', ...more });
const kept = (...entries: [string, Shown[]][]) => new Map(entries.map(([query, shown]) => [searchKey(query), shown]));
const item = { id: 'm', name: 'Mayonnaise', words: ['mayo'] };
const article = (id: string, name: string, count = 1): Article => ({ id, name, references: Array.from({ length: count }, (_, at) => ({ id: `ean:${at}`, name: 'x', brand: '', quantity: '', prices: [] })) });

describe('the article of the basket that an item fills', () => {
  it('is the one it made, otherwise the one of the same name', () => {
    const basket = [article('x', 'MAYONNAISE'), article('m', 'Autre nom'), article('y', 'Lait')];
    expect(articleOf(basket, item)?.id).toBe('m');
    expect(articleOf([basket[0]!, basket[2]!], item)?.id).toBe('x');
    expect(articleOf([basket[2]!], item)).toBeUndefined();
    expect(articleOf([article('z', 'Mayonnaisé')], item)).toBeUndefined();
  });
  it('finds the item again from the article', () => {
    const list = [item, { id: 'l', name: 'Lait', words: [] }], basket = [article('x', 'mayonnaise'), article('q', 'Café')];
    expect(itemOf(list, basket, 'l')?.id).toBe('l');
    expect(itemOf(list, basket, 'x')?.id).toBe('m');
    expect(itemOf(list, basket, 'q')).toBeUndefined();
    expect(itemAddress(item)).toBe('/produits?q=Mayonnaise&article=m');
  });
});

describe('the cheapest product of an item', () => {
  it('goes by the price of a kilogram when a product has one, as the sort does', () => {
    const shown = [{ store: u, result: results([offer(A, 1.15, '2,42 €/kg'), offer(B, 0.99, '5,00 €/kg')]) }, { store: inter, result: results([offer(A, 1.25, '2,63 €/kg'), offer(C, 0.5)]) }];
    expect(cheapest(shown)).toMatchObject({ store: u, offer: { ean: A, price: 1.15 } });
    // The same product is dearer by the kilogram in the store that sells it for less.
    const odd = [{ store: u, result: results([offer(A, 1.15, '2,42 €/kg')]) }, { store: inter, result: results([offer(A, 1.1, '2,60 €/kg')]) }];
    expect(cheapest(odd)).toMatchObject({ store: u });
  });
  it('goes by the price to pay when no product has such a price', () => {
    const shown = [{ store: u, result: results([offer(A, 1.15), offer(B, 0.99)]) }, { store: inter, result: results([offer(A, 0.95), offer(C, null)]) }];
    expect(cheapest(shown)).toMatchObject({ store: inter, offer: { ean: A, price: 0.95 } });
  });
  it('is never a product that is not on sale', () => {
    expect(cheapest([{ store: u, result: results([offer(A, null), offer(B, null, '1,00 €/kg')]) }])).toBeNull();
    expect(cheapest([{ store: u, result: results([offer(A, null, '1,00 €/kg'), offer(B, 3, '6,00 €/kg')]) }])).toMatchObject({ offer: { ean: B } });
    expect(cheapest([{ store: u, result: results([offer(A, null)]) }, { store: inter, result: results([offer(A, 2)]) }])).toMatchObject({ store: inter });
    expect(cheapest([])).toBeNull();
    expect(cheapest([{ store: u, result: results([]) }])).toBeNull();
  });
  it('keeps the date of a price that another search read', () => {
    const at = '2026-12-20T09:00:00.000Z';
    expect(cheapest([{ store: u, result: results([offer(A, 1, '', { at })]) }])?.at).toBe(at);
  });
});

describe('what a case says', () => {
  const stores = [u, inter];
  it('counts the products, the stores that show some and those that have not answered everything', () => {
    const read = kept(['mayonnaise', [{ store: u, result: results([offer(A, 1), offer(B, 2)]) }, { store: inter, result: results([]) }]], ['mayo', [{ store: u, result: results([offer(A, 1), offer(C, 3)]) }]]);
    expect(caseOf(item, stores, read, [article('m', 'Mayonnaise', 2)])).toMatchObject({ products: 3, shops: 1, answered: 1, unread: 1, ticked: 2, low: { offer: { ean: A } } });
    expect(caseOf(item, stores, read, [])).toMatchObject({ ticked: 0 });
  });
  it('never says that there is no product while a store has something left to answer', () => {
    const none = [{ store: u, result: results([]) }], both = [...none, { store: inter, result: results([]) }];
    const say = (read: Map<string, Shown[]>) => caseNote(caseOf(item, stores, read, []), stores.length);
    expect(say(new Map())).toBe('Pas encore lu');
    // One of its two searches says nothing of the other.
    expect(say(kept(['mayonnaise', none]))).toBe('Pas encore lu');
    expect(say(kept(['mayonnaise', both]))).toBe('Pas encore lu');
    expect(say(kept(['mayonnaise', both], ['mayo', none]))).toBe('Aucun produit dans un magasin sur 2');
    expect(say(kept(['mayonnaise', both], ['mayo', both]))).toBe('');
    expect(caseOf(item, stores, kept(['mayonnaise', both], ['mayo', both]), [])).toMatchObject({ products: 0, answered: 2, unread: 0, low: null });
    expect(say(kept(['mayonnaise', [{ store: u, result: results([offer(A, null)]) }]]))).toBe('Aucun en vente');
  });
  it('says nothing of a name that was never searched: renamed since, or read for a word only', () => {
    const both = [{ store: u, result: results([]) }, { store: inter, result: results([]) }];
    const renamed = { id: 'm', name: 'Mayonnaise bio', words: [] }, read = kept(['mayonnaise', both]);
    expect(caseOf(renamed, stores, read, [])).toMatchObject({ answered: 0, unread: 2 });
    expect(caseNote(caseOf(renamed, stores, read, []), 2)).toBe('Pas encore lu');
    const word = kept(['mayo', both]);
    expect(caseNote(caseOf(item, stores, word, []), 2)).toBe('Pas encore lu');
    expect(itemNothing(caseOf(item, stores, word, []))).toMatch(/Aucun magasin n’a encore lu toutes ses recherches\.$/);
    expect(itemNothing(caseOf(item, stores, kept(['mayo', both], ['mayonnaise', [both[0]!]]), []))).toMatch(/dans le magasin qui a tout lu\. Les autres/);
    expect(itemNothing(caseOf(item, stores, kept(['mayo', both], ['mayonnaise', both]), []))).toMatch(/^Aucun produit trouvé pour cet article dans vos magasins\./);
    expect(itemNothing(caseOf(item, stores, kept(['mayonnaise', [{ store: u, result: results([offer(A, 1)]) }]]), []))).toBe('');
    for (const text of [itemNothing(caseOf(item, stores, word, [])), itemNothing(caseOf(item, stores, kept(['mayo', both], ['mayonnaise', both]), []))]) expect(text).not.toMatch(/Mayonnaise|mayo\b/);
  });
});

describe('the article that a tick gives to an item', () => {
  const references = article('x', 'x', 2).references;
  it('is made under the identifier and the name of the item, with what it opens on', () => {
    expect(withArticle([article('y', 'Lait')], item, references)).toEqual([article('y', 'Lait'), { id: 'm', name: 'Mayonnaise', search: 'Mayonnaise', references }]);
  });
  it('is the one it has already, by its identifier or by its name', () => {
    const own = [article('m', 'Autre nom')], named = [article('old', 'MAYONNAISE')];
    expect(withArticle(own, item, references)).toBe(own);
    expect(withArticle(named, item, references)).toBe(named);
  });
  it('is the very one that the last untick took out, at its place', () => {
    const made = { ...article('old', 'mayonnaise', 2), search: 'mayo bio' };
    const basket = setNeed([article('y', 'Lait'), made, article('z', 'Café')], 'old', { amount: 500, unit: 'g' }), gone = { article: basket[1]!, at: 1 };
    const without = removeArticle(basket, 'old');
    expect(withArticle(without, item, references.slice(0, 1), gone)).toEqual(basket);
    expect(withArticle(without, item, references, gone)[1]).toMatchObject({ id: 'old', name: 'mayonnaise', search: 'mayo bio', need: { amount: 500, unit: 'g' } });
    // Without it, a new one.
    expect(withArticle(without, item, references)[2]).toMatchObject({ id: 'm', name: 'Mayonnaise' });
  });
});
