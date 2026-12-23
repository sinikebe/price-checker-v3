import { describe, expect, it } from 'vitest';
import { MAX_ARTICLES, MAX_NAME, addArticle, addReferences, articleLabel, articleName, hasRoom, likelyArticle, observeBasket, putBack, readBasket, removeArticle,
  removeReferenceOf, renameArticle, storesWithoutPrice, suggestedName, writeBasket, type Basket } from '../public/app/basket.js';
import type { Offer, Results } from '../public/app/products.js';
import { MAX_REFERENCES, type Reference } from '../public/app/selection.js';
import { storeId, type Store } from '../public/app/stores.js';

const store = (brand: string, key: string): Store => ({ brand, key, channel: 'drive', name: `Magasin ${key}`, address: '1 rue Exemple 75001 Paris',
  distance_km: 1, identification: 'store_id', services: [], searched_from: '75001 Paris' });
const inter = store('intermarche', 'i1'), u = store('coursesu', 'u1');
const seen = (s: Store, price: number | null, at: string) => ({ store: storeId(s), name: s.name, channel: s.channel, area: '', catalogue: false, price, unit: '', at });
const reference = (id: string, prices: Reference['prices'] = []): Reference => ({ id, name: `Produit ${id}`, brand: '', quantity: '', prices });
const early = '2026-12-20T10:00:00.000Z', late = '2026-12-22T10:00:00.000Z';
const mayo = { id: 'm', name: 'Mayonnaise', references: [reference('ean:1', [seen(inter, 1.25, early)]), reference('auchan:C2')] };
const milk = { id: 'l', name: 'Lait', references: [reference('ean:3')] };
const basket: Basket = [mayo, milk];

describe('naming an article', () => {
  it('keeps one clean line, cut between characters', () => {
    expect(articleName('  Mayo\n\tà   l’ancienne ')).toBe('Mayo à l’ancienne');
    expect(articleName(' \u0000\n ')).toBe('');
    expect(articleName('a'.repeat(MAX_NAME - 1) + '🍎🍎')).toBe('a'.repeat(MAX_NAME - 1));
    expect(articleName('a'.repeat(200))).toHaveLength(MAX_NAME);
  });
  it('proposes what was searched, otherwise the first reference', () => {
    expect(suggestedName(' mayonnaise ', mayo.references)).toBe('Mayonnaise');
    expect(suggestedName('', mayo.references)).toBe('Produit ean:1');
  });
  it('counts in French', () => {
    expect([0, 1, 8].map(articleLabel)).toEqual(['vide', '1 article', '8 articles']);
  });
});

describe('filling the basket', () => {
  it('adds an article at the end, never without a name or a reference, nor beyond the limit', () => {
    expect(addArticle(basket, { id: 'x', name: ' Riz ', references: [reference('ean:9')] }).at(-1)).toMatchObject({ id: 'x', name: 'Riz' });
    expect(addArticle(basket, { id: 'x', name: ' ', references: [reference('ean:9')] })).toBe(basket);
    expect(addArticle(basket, { id: 'x', name: 'Riz', references: [] })).toBe(basket);
    expect(addArticle(basket, { ...milk })).toBe(basket);
    const full: Basket = Array.from({ length: MAX_ARTICLES }, (_, i) => ({ ...milk, id: String(i) }));
    expect(addArticle(full, { ...milk, id: 'x' })).toBe(full);
  });
  it('completes an article: each reference once, with the latest price of each store', () => {
    const again = reference('ean:1', [seen(inter, 1.4, late), seen(u, 1.1, early)]);
    const [article] = addReferences(basket, 'm', [again, reference('ean:5')]);
    expect(article?.references.map(r => r.id)).toEqual(['ean:1', 'auchan:C2', 'ean:5']);
    expect(article?.references[0]?.prices.map(p => p.price)).toEqual([1.4, 1.1]);
    const older = addReferences([{ ...mayo, references: [again] }], 'm', [reference('ean:1', [seen(inter, 9, early)])]);
    expect(older[0]?.references[0]?.prices[0]?.price).toBe(1.4);
  });
  it('leaves an article alone when the references do not fit, or when it is gone', () => {
    const many = Array.from({ length: MAX_REFERENCES - 1 }, (_, i) => reference(`auchan:C${100 + i}`));
    expect(hasRoom(mayo, many)).toBe(false);
    expect(hasRoom(mayo, [...many.slice(1), mayo.references[0]!])).toBe(true);
    expect(addReferences(basket, 'm', many)[0]).toBe(mayo);
    expect(addReferences(basket, 'gone', [reference('ean:5')])).toBe(basket);
  });
  it('recognises the article to complete by a reference it holds, then by its name', () => {
    expect(likelyArticle(basket, 'MAYONNAISE', [reference('ean:3')])?.id).toBe('l');
    expect(likelyArticle(basket, 'MAYONNAISE', [reference('ean:9')])?.id).toBe('m');
    expect(likelyArticle(basket, 'Riz', [reference('ean:9')])).toBeUndefined();
  });
});

describe('changing the basket', () => {
  it('renames, but never to nothing', () => {
    expect(renameArticle(basket, 'l', ' Lait bio ')[1]?.name).toBe('Lait bio');
    expect(renameArticle(basket, 'l', '  ')).toBe(basket);
    expect(renameArticle(basket, 'gone', 'Riz')).toBe(basket);
  });
  it('removes an article, or one reference, and the article with its last one', () => {
    expect(removeArticle(basket, 'm')).toEqual([milk]);
    expect(removeReferenceOf(basket, 'm', 'ean:1')[0]?.references.map(r => r.id)).toEqual(['auchan:C2']);
    expect(removeReferenceOf(basket, 'l', 'ean:3')).toEqual([mayo]);
    for (const same of [removeArticle(basket, 'gone'), removeReferenceOf(basket, 'gone', 'ean:1'), removeReferenceOf(basket, 'm', 'gone')]) expect(same).toBe(basket);
  });
  it('puts an article or a reference back where it was, keeping what changed since', () => {
    expect(putBack(removeArticle(basket, 'm'), mayo, 0)).toEqual(basket);
    const since = renameArticle(addReferences(removeReferenceOf(basket, 'm', 'ean:1'), 'm', [reference('ean:7')]), 'm', 'Mayo');
    expect(putBack(since, mayo, 0)[0]).toMatchObject({ name: 'Mayo', references: [{ id: 'ean:1' }, { id: 'auchan:C2' }, { id: 'ean:7' }] });
  });
  it('puts nothing back rather than losing what came since, when there is no room left', () => {
    const full = { ...mayo, references: Array.from({ length: MAX_REFERENCES }, (_, i) => reference(`auchan:C${100 + i}`)) };
    const since = addReferences(removeReferenceOf([full], 'm', 'auchan:C100'), 'm', [reference('ean:7')]);
    expect(putBack(since, full, 0)).toBe(since);
    const crowded: Basket = Array.from({ length: MAX_ARTICLES }, (_, i) => ({ ...milk, id: String(i) }));
    expect(putBack(crowded, mayo, 0)).toBe(crowded);
  });
});

describe('the prices of the basket', () => {
  const offer: Offer = { ean: '3560070937059', ean_options: [], reference: '', name: 'Mayonnaise', brand: '', quantity: '', url: 'https://www.coursesu.com/p', price: 1.1, available: true, unit_price_label: '' };
  const results: Results = { items: [offer], partial: false, skipped: 0, catalogue: false, observedAt: late };
  it('are renewed by a search, in every article that holds the reference', () => {
    const held = reference('ean:03560070937059');
    const both: Basket = [{ id: 'a', name: 'A', references: [held] }, { id: 'b', name: 'B', references: [held] }, milk];
    const next = observeBasket(both, u, results);
    expect(next.slice(0, 2).map(a => a.references[0]?.prices[0]?.price)).toEqual([1.1, 1.1]);
    expect(next[2]).toBe(milk);
    expect(observeBasket(basket, u, results)).toBe(basket);
  });
  it('tell which chosen stores were never seen, unavailable counting as seen', () => {
    expect(storesWithoutPrice(mayo, [inter, u])).toEqual([u]);
    expect(storesWithoutPrice({ ...mayo, references: [reference('ean:1', [seen(u, null, early)])] }, [u])).toEqual([]);
  });
});

describe('reading the basket back', () => {
  it('restores what was saved', () => {
    expect(readBasket(writeBasket(basket))).toEqual(basket);
    expect(readBasket(null)).toEqual([]);
  });
  it('says when it cannot read a basket, instead of taking it for an empty one', () => {
    for (const raw of ['oops', '[]', '{}', '{"v":2,"articles":[]}', '{"v":1}']) expect(readBasket(raw), raw).toBeNull();
  });
  it('leaves out an unreadable article alone, and copies nothing else', () => {
    const raw = JSON.stringify({ v: 1, articles: [null, { ...milk, name: '' }, { ...milk, id: 'e', references: [] }, { ...mayo, cookie: 'private' }, mayo, { ...milk, references: [{ id: 'x' }, ...milk.references] }] });
    expect(readBasket(raw)).toEqual(basket);
    expect(JSON.stringify(readBasket(raw))).not.toContain('private');
  });
});
