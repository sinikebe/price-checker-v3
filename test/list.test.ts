import { describe, expect, it } from 'vitest';
import { MAX_ARTICLES, MAX_NAME } from '../public/app/basket.js';
import { byProduct } from '../public/app/by-product.js';
import { LIST_KEY, MAX_ITEMS, MAX_WORDS, addItem, addWord, itemName, itemSearches, itemWord, listSearches, pastedLines, putBackItem, readList, removeItem, removeWord, renameItem, writeList } from '../public/app/list.js';
import type { List } from '../public/app/list.js';
import { grouped, itemResults, readToday, searchCount, toSearch } from '../public/app/list-results.js';
import { searchKey } from '../public/app/price-cache.js';
import { shopLook } from '../public/app/product-search.js';
import type { Offer, Results } from '../public/app/products.js';
import type { Shown } from '../public/app/selection.js';
import type { Store } from '../public/app/stores.js';

const shop = (brand: string, key: string): Store => ({ brand, key, name: `Magasin ${key}`, address: '1 rue Exemple 75001 Paris', channel: 'drive', distance_km: 2,
  identification: 'store_id', services: [], searched_from: '75001 Paris' });
const u = shop('coursesu', 'u1'), inter = shop('intermarche', 'i1');
const now = Date.parse('2026-12-25T15:00:00.000Z'), today = '2026-12-25T09:00:00.000Z', later = '2026-12-25T11:00:00.000Z', yesterday = '2026-12-24T09:00:00.000Z';
const A = '3560070937059', B = '3665468403601', C = '3560070000364';
const offer = (ean: string, price: number | null = 1.25, more: Partial<Offer> = {}): Offer => ({ ean, ean_options: [], reference: '', name: `Produit ${ean}`, brand: 'Exemple', quantity: '470 g',
  url: `https://www.coursesu.com/p/${ean}`, price, available: price !== null, unit_price_label: '', ...more });
const results = (items: Offer[], observedAt = today, more: Partial<Results> = {}): Results => ({ items, partial: false, skipped: 0, catalogue: false, observedAt, ...more });
const kept = (...entries: [string, Shown[]][]) => new Map(entries.map(([query, shown]) => [searchKey(query), shown]));
const list = (...names: string[]): List => names.reduce<List>((all, name, at) => addItem(all, `id-${at}`, name), []);

describe('the items of the list', () => {
  it('adds a free text at the end, once, with the limits of the basket', () => {
    const two = list('Mayonnaise', '  Lait   demi-écrémé ');
    expect(two).toEqual([{ id: 'id-0', name: 'Mayonnaise', words: [] }, { id: 'id-1', name: 'Lait demi-écrémé', words: [] }]);
    for (const refused of ['', ' ', 'a', 'mayonnaise', ' MAYONNAISE ']) expect(addItem(two, 'x', refused), refused).toBe(two);
    expect(addItem(two, 'id-0', 'Beurre')).toBe(two);
    expect(addItem(two, 'x', 'é'.repeat(200))[2]!.name).toHaveLength(MAX_NAME);
    const full = Array.from({ length: MAX_ARTICLES }, (_, at) => `Article ${at}`).reduce<List>((all, name, at) => addItem(all, String(at), name), []);
    expect(full).toHaveLength(MAX_ITEMS);
    expect(addItem(full, 'x', 'Un de plus')).toBe(full);
    expect(LIST_KEY).toBe('price-checker.list');
  });
  it('keeps accents apart, as a search does', () => {
    expect(list('pâté', 'pâte', 'pate')).toHaveLength(3);
  });
  it('renames, removes and puts back at its place', () => {
    const three = list('Mayonnaise', 'Lait', 'Beurre');
    expect(renameItem(three, 'id-1', ' Lait entier ')[1]).toMatchObject({ id: 'id-1', name: 'Lait entier' });
    for (const refused of ['', 'x', 'beurre', 'Lait']) expect(renameItem(three, 'id-1', refused), refused).toBe(three);
    expect(renameItem(three, 'gone', 'Café')).toBe(three);
    const without = removeItem(three, 'id-1');
    expect(without.map(item => item.name)).toEqual(['Mayonnaise', 'Beurre']);
    expect(removeItem(without, 'id-1')).toBe(without);
    expect(putBackItem(without, three[1]!, 1)).toEqual(three);
    expect(putBackItem(three, three[1]!, 1)).toBe(three);
    // Written again since under the same name.
    const again = addItem(without, 'new', 'lait');
    expect(putBackItem(again, three[1]!, 1)).toBe(again);
  });
  it('adds words to try, five at most, each search once', () => {
    let all = list('Mayonnaise', 'Lait');
    all = addWord(all, 'id-0', ' mayo   allégée ');
    expect(all[0]!.words).toEqual(['mayo allégée']);
    for (const refused of ['', 'x', 'MAYONNAISE', 'Mayo Allégée', 'é'.repeat(101)]) expect(addWord(all, 'id-0', refused), refused).toBe(all);
    expect(addWord(all, 'gone', 'sauce')).toBe(all);
    // Another item may try the same word.
    expect(addWord(all, 'id-1', 'mayo allégée')[1]!.words).toEqual(['mayo allégée']);
    const full = ['b1', 'b2', 'b3', 'b4'].reduce((next, word) => addWord(next, 'id-0', word), all);
    expect(full[0]!.words).toHaveLength(MAX_WORDS);
    expect(addWord(full, 'id-0', 'b5')).toBe(full);
    expect(removeWord(full, 'id-0', 'b2')[0]!.words).toEqual(['mayo allégée', 'b1', 'b3', 'b4']);
    expect(removeWord(full, 'id-0', 'absent')).toBe(full);
    // A name that becomes one of its words searches it once.
    expect(renameItem(full, 'id-0', 'Mayo allégée')[0]).toMatchObject({ name: 'Mayo allégée', words: ['b1', 'b2', 'b3', 'b4'] });
    expect(itemName(' a ')).toBe('');
    expect(itemWord('lait\nUHT')).toBe('lait UHT');
  });
  it('lists what is searched: the name, then the words, each search of the list once', () => {
    const all = addWord(addWord(addWord(list('Mayonnaise', 'Lait'), 'id-0', 'mayo'), 'id-1', 'MAYO'), 'id-1', 'lait UHT');
    expect(itemSearches(all[1]!)).toEqual(['Lait', 'MAYO', 'lait UHT']);
    expect([...listSearches(all)]).toEqual([['mayonnaise', 'Mayonnaise'], ['mayo', 'mayo'], ['lait', 'Lait'], ['lait uht', 'lait UHT']]);
  });
});

describe('a list pasted from elsewhere', () => {
  it('gives one line for each item, without its bullet or its box', () => {
    expect(pastedLines('Riz\r\n- Pâtes\n\n  • Sel fin \n* Café\n– Thé\n[ ] Lait\n- [x] Beurre\n☐ Farine\n-Demi-sel')).toEqual(['Riz', 'Pâtes', 'Sel fin', 'Café', 'Thé', 'Lait', 'Beurre', 'Farine', '-Demi-sel']);
    expect(pastedLines('\n \n')).toEqual([]);
  });
  it('takes a number away only when every line has one', () => {
    expect(pastedLines('1. Riz\n2) Pâtes\n10. Sel')).toEqual(['Riz', 'Pâtes', 'Sel']);
    expect(pastedLines('6 œufs\n1. Riz\nLait')).toEqual(['6 œufs', '1. Riz', 'Lait']);
    expect(pastedLines('1. Riz\n2 baguettes')).toEqual(['1. Riz', '2 baguettes']);
    expect(pastedLines('1. Riz')).toEqual(['1. Riz']);
  });
});

describe('the list read back from the device', () => {
  it('gives back what was written', () => {
    const all = addWord(list('Mayonnaise', 'Lait'), 'id-0', 'mayo');
    expect(readList(writeList(all))).toEqual(all);
    expect(readList(null)).toEqual([]);
  });
  it('never throws, and says when nothing can be read', () => {
    for (const raw of ['', '{', 'null', '[]', '"x"', '{"v":2,"items":[]}', '{"v":1}', '{"v":1,"items":{}}']) expect(readList(raw), raw).toBeNull();
  });
  it('leaves out what is wrong and keeps the rest', () => {
    const raw = JSON.stringify({ v: 1, items: [null, 'x', { id: 'a', name: 'Mayonnaise', words: ['mayo', 3, null, 'x', 'MAYO', 'mayonnaise', ' sauce  frites ', { a: 1 }] },
      { id: 'a', name: 'Doublon', words: [] }, { id: '', name: 'Sans identifiant' }, { id: 'b', name: 'L' }, { id: 'c', name: 'x'.repeat(81) }, { id: 'd', name: 'Lait\nentier' },
      { id: 'e', name: 'Beurre' }, { id: 'f', name: 'Café', words: 'moulu' }, { id: 7, name: 'Thé' },
      { id: 'g', name: 'Riz', words: ['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7'] }] });
    expect(readList(raw)).toEqual([{ id: 'a', name: 'Mayonnaise', words: ['mayo', 'sauce frites'] }, { id: 'e', name: 'Beurre', words: [] }, { id: 'f', name: 'Café', words: [] },
      { id: 'g', name: 'Riz', words: ['r1', 'r2', 'r3', 'r4', 'r5'] }]);
    // The first of two items of one name stays, and a name loses the spaces around it.
    expect(readList(JSON.stringify({ v: 1, items: [{ id: 'a', name: '  Lait  entier ', words: [' lait UHT '] }, { id: 'b', name: 'lait entier', words: ['x1'] }, { id: 'c', name: 'Lait', words: [] }, { id: 'd', name: ' LAIT ', words: [] },
      { id: 'e', name: '  ', words: [] }] }))).toEqual([{ id: 'a', name: 'Lait entier', words: ['lait UHT'] }, { id: 'c', name: 'Lait', words: [] }]);
    const many = JSON.stringify({ v: 1, items: Array.from({ length: 150 }, (_, at) => ({ id: String(at), name: `Article ${at}`, words: [] })) });
    expect(readList(many)).toHaveLength(MAX_ITEMS);
  });
});

describe('what a search of the list asks for', () => {
  const all = addWord(addWord(list('Mayonnaise', 'Lait'), 'id-0', 'mayo'), 'id-1', 'mayo');
  it('goes store after store, with every search of the list once', () => {
    expect(toSearch(all, [u, inter], new Map(), 10, now)).toEqual([{ store: u, groups: [['Mayonnaise', 'mayo', 'Lait']] }, { store: inter, groups: [['Mayonnaise', 'mayo', 'Lait']] }]);
    expect(toSearch([], [u], new Map(), 10, now)).toEqual([]);
    expect(toSearch(all, [], new Map(), 10, now)).toEqual([]);
  });
  it('cuts them into groups of the size the extension takes', () => {
    expect(toSearch(all, [u], new Map(), 2, now)[0]!.groups).toEqual([['Mayonnaise', 'mayo'], ['Lait']]);
    for (const one of [1, 0, -3, NaN, 0.5]) expect(toSearch(all, [u], new Map(), one, now)[0]!.groups, String(one)).toEqual([['Mayonnaise'], ['mayo'], ['Lait']]);
    expect(searchCount(toSearch(all, [u, inter], new Map(), 2, now))).toBe(6);
  });
  it('never puts in one group two searches that look the same to a shop, and makes them both', () => {
    const same = (a: string, b: string) => shopLook(a) === shopLook(b);
    expect([same('pâte', 'pâté'), same('Lait', 'lait'), same('oeufs', 'œufs'), same('ŒUFS', 'oeufs'), same('coca cola', 'coca-cola'), same('jus d\'orange', 'jus d’orange'),
      same('  jus   d orange ', 'Jus d’Orange'), same('lait', 'laits'), same('1 l', '1l')]).toEqual([true, true, true, true, true, true, true, false, false]);
    expect([shopLook('Cæsar  salade'), shopLook(' -- '), shopLook(' +  + ')]).toEqual(['caesar salade', '--', '+ +']);
    expect(grouped(['pâte', 'pâté', 'riz'], 10)).toEqual([['pâte', 'riz'], ['pâté']]);
    expect(grouped(['pâte', 'riz', 'pâté', 'pate', 'thé', 'coca cola', 'coca-cola'], 3)).toEqual([['pâte', 'riz', 'thé'], ['pâté', 'coca cola'], ['pate', 'coca-cola']]);
    expect(grouped(['oeufs', 'œufs'], 1)).toEqual([['oeufs'], ['œufs']]);
    expect(grouped([], 10)).toEqual([]);
    const accents = list('pâte', 'pâté', 'Riz');
    expect(toSearch(accents, [u], new Map(), 10, now)).toEqual([{ store: u, groups: [['pâte', 'Riz'], ['pâté']] }]);
    expect(searchCount(toSearch(accents, [u, inter], new Map(), 10, now))).toBe(6);
  });
  it('leaves out what was read today in that store, and only there', () => {
    const read = kept(['MAYONNAISE', [{ store: u, result: results([]) }]], ['mayo', [{ store: u, result: results([offer(A)]) }, { store: inter, result: results([], yesterday) }]],
      ['lait', [{ store: u, result: results([]) }]]);
    expect(toSearch(all, [u, inter], read, 10, now)).toEqual([{ store: inter, groups: [['Mayonnaise', 'mayo', 'Lait']] }]);
    expect(readToday(read, 'Mayo', u, now)).toBe(true);
    expect(readToday(read, 'mayo', inter, now)).toBe(false);
    expect(readToday(read, 'beurre', u, now)).toBe(false);
  });
  it('goes on where a search stopped', () => {
    const read = kept(['mayonnaise', [{ store: u, result: results([]) }]]);
    expect(toSearch(all, [u, inter], read, 10, now)).toEqual([{ store: u, groups: [['mayo', 'Lait']] }, { store: inter, groups: [['Mayonnaise', 'mayo', 'Lait']] }]);
  });
  it('does not take a date to come, nor another delivery area, for a reading of today', () => {
    expect(readToday(kept(['lait', [{ store: u, result: results([], '2026-12-25T18:00:00.000Z') }]]), 'lait', u, now)).toBe(false);
    const delivery = (postcode: string): Store => ({ ...u, channel: 'delivery', distance_km: null, identification: 'delivery_area', delivery_area: { city: 'Exemple', postcode } });
    const read = kept(['lait', [{ store: delivery('75001'), result: results([]) }]]);
    expect(readToday(read, 'lait', delivery('75001'), now)).toBe(true);
    expect(readToday(read, 'lait', delivery('75002'), now)).toBe(false);
  });
});

describe('what the searches of one item showed', () => {
  const item = { id: 'm', name: 'Mayonnaise', words: ['mayo', 'sauce frites'] };
  it('makes one result for each store, each product once, in the order of the searches', () => {
    const read = kept(['mayonnaise', [{ store: u, result: results([offer(A), offer(B)]) }, { store: inter, result: results([offer(A, 1.4)]) }]],
      ['mayo', [{ store: u, result: results([offer(C), offer(A)]) }]]);
    const { searches, shown } = itemResults(item, [u, inter], read);
    expect(searches).toBe(3);
    expect(shown.map(s => [s.store, s.read, s.result.items.map(o => o.ean)])).toEqual([[u, 2, [A, B, C]], [inter, 1, [A]]]);
    const { shared, alone } = byProduct(shown);
    expect(shared.map(p => p.sales.map(s => s.offer.price))).toEqual([[1.25, 1.4]]);
    expect(alone.map(s => s.products.length)).toEqual([2]);
  });
  it('keeps the latest reading of a product, with its own date', () => {
    const read = kept(['mayonnaise', [{ store: u, result: results([offer(A, 1), offer(B, 2)], today) }]], ['mayo', [{ store: u, result: results([offer(A, 1.1), offer(C, 3)], later) }]],
      ['sauce frites', [{ store: u, result: results([offer(B, 2.2, { at: later }), offer(C, 2.9)], yesterday) }]]);
    const [{ result, read: count }] = itemResults(item, [u], read).shown as [ReturnType<typeof itemResults>['shown'][number]];
    expect(count).toBe(3);
    expect(result.observedAt).toBe(later);
    expect(result.items.map(o => [o.ean, o.price, o.at])).toEqual([[A, 1.1, undefined], [B, 2.2, undefined], [C, 3, undefined]]);
    const older = itemResults({ ...item, words: [] }, [u], kept(['mayonnaise', [{ store: u, result: results([offer(A, 1, { at: yesterday }), offer(B, 2)], today) }]])).shown[0]!.result;
    expect(older.items.map(o => o.at)).toEqual([yesterday, undefined]);
  });
  it('says what is partial, set aside or of a mode that was not confirmed in any of them', () => {
    const read = kept(['mayonnaise', [{ store: u, result: results([], today, { skipped: 2 }) }]], ['mayo', [{ store: u, result: results([], today, { partial: true, skipped: 1, catalogue: true }) }]]);
    expect(itemResults(item, [u], read).shown[0]!.result).toEqual(results([], today, { partial: true, skipped: 3, catalogue: true }));
  });
  it('leaves out a store where nothing was read, and the stores that are not chosen', () => {
    const read = kept(['mayonnaise', [{ store: u, result: results([offer(A)]) }]]);
    expect(itemResults(item, [inter], read)).toEqual({ searches: 3, shown: [] });
    expect(itemResults(item, [inter, u], read).shown.map(s => s.store)).toEqual([u]);
    expect(itemResults(item, [u], new Map()).shown).toEqual([]);
  });
});
