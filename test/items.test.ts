import { afterEach, describe, expect, it, vi } from 'vitest';
import { byProduct } from '../public/app/by-product.js';
import { ITEMS_KEY, MAX_ITEMS, MAX_NAME, MAX_WORDS, addItem, addWord, choose, correctItems, itemName, itemSearches, itemWord, listSearches, migrate, named, observeItems, pastedLines, propose, putBackItem, recodeItems, readItems, removeItem, removeWord, renameItem, setHolds, setNeed, setRules, wanted, withoutUnfit, writeItems, TAKEN_MS, readTaken, setTaken } from '../public/app/items.js';
import type { Item } from '../public/app/items.js';
import { changeItems, savedItems } from '../public/app/items-store.js';
import { grouped, itemResults, readToday, searchCount, toSearch } from '../public/app/list-results.js';
import { searchKey } from '../public/app/price-cache.js';
import { shopLook } from '../public/app/product-search.js';
import type { Offer, Results } from '../public/app/products.js';
import { MAX_REFERENCES, codeLinks, type Reference, type SeenPrice, type Shown } from '../public/app/selection.js';
import { storeId, type Store } from '../public/app/stores.js';
import { basketTotals } from '../public/app/totals.js';

type List = readonly Item[];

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
const empty = { words: [], references: [], chosen: false };
const seen = (s: Store, price: number | null, at = today, more: Partial<SeenPrice> = {}): SeenPrice => ({ store: storeId(s), name: s.name, channel: s.channel, area: '', catalogue: false, price, unit: '', at, ...more });
const reference = (id: string, prices: SeenPrice[] = [], more: Partial<Reference> = {}): Reference => ({ id, name: `Produit ${id}`, brand: '', quantity: '', prices, ...more });

describe('the items of the list', () => {
  it('adds a free text at the end, once, without any product, within limits', () => {
    const two = list('Mayonnaise', '  Lait   demi-écrémé ');
    expect(two).toEqual([{ id: 'id-0', name: 'Mayonnaise', ...empty }, { id: 'id-1', name: 'Lait demi-écrémé', ...empty }]);
    for (const refused of ['', ' ', 'a', 'mayonnaise', ' MAYONNAISE ']) expect(addItem(two, 'x', refused), refused).toBe(two);
    expect(addItem(two, 'id-0', 'Beurre')).toBe(two);
    expect(addItem(two, 'x', 'é'.repeat(200))[2]!.name).toHaveLength(MAX_NAME);
    expect(addItem(two, 'x', 'a'.repeat(MAX_NAME - 1) + '🍎🍎')[2]!.name).toBe('a'.repeat(MAX_NAME - 1));
    const full = Array.from({ length: MAX_ITEMS }, (_, at) => `Article ${at}`).reduce<List>((all, name, at) => addItem(all, String(at), name), []);
    expect(full).toHaveLength(100);
    expect(addItem(full, 'x', 'Un de plus')).toBe(full);
    expect(ITEMS_KEY).toBe('price-checker.items');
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
    expect([named(three, 'LAIT'), named(three, 'lait', 'id-1'), named(three, 'laits')]).toEqual([true, false, false]);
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
    // What is kept of the searches is what the list asks for, and nothing else.
    expect([...wanted(all)]).toEqual(['mayonnaise', 'mayo', 'lait', 'lait uht']);
    expect(wanted([])).toEqual(new Set());
  });
});

describe('what is asked of the products of an item', () => {
  const rules = { unnamed: true, banned: ['caille'], sort: ['score', 'price'] } as const, asked = { ...rules, banned: [...rules.banned], sort: [...rules.sort] };
  it('is set and taken away, on its item alone, and the same list is given back when nothing changes', () => {
    const items = list('Œufs', 'Lait'), set = setRules(items, 'id-0', asked);
    expect(set).toEqual([{ id: 'id-0', name: 'Œufs', ...empty, rules }, { id: 'id-1', name: 'Lait', ...empty }]);
    expect(setRules(set, 'id-0', { ...asked })).toBe(set);
    expect(setRules(items, 'id-0', { banned: [] })).toBe(items);
    expect(setRules(items, 'gone', asked)).toBe(items);
    expect(setRules(set, 'id-0', {})).toEqual(items);
    expect(setRules(set, 'id-0', {})[0]).not.toHaveProperty('rules');
  });
  it('takes away at once what was proposed and has a banned word, not what was ticked', () => {
    const quail = { ...reference('ean:1'), name: 'Œufs de caille' }, hen = { ...reference('ean:2'), name: 'Œufs frais' }, proposed = propose(list('Œufs'), 'id-0', [quail, hen]);
    expect(setRules(proposed, 'id-0', { banned: ['caille'] })[0]!.references).toEqual([hen]);
    expect(setRules(choose(proposed, 'id-0', [quail]), 'id-0', { banned: ['caille'] })[0]!.references).toEqual([quail]);
  });
  it('takes away what came from another page and is known not to suit, never a choice, nor what another device may know', () => {
    const quail = { ...reference('ean:1'), name: 'Œufs de caille' }, hen = { ...reference('ean:2'), name: 'Œufs frais' }, none = new Map();
    const ruled = setRules(list('Œufs'), 'id-0', { banned: ['caille'] }), came = propose(ruled, 'id-0', [quail, hen]);
    expect(withoutUnfit(came, none)[0]!.references).toEqual([hen]);
    expect(withoutUnfit(came, new Map([['id-0', structuredClone(came[0]!)]]))).toBe(came);
    const chosen = choose(ruled, 'id-0', [quail]), limited = setRules(list('Œufs'), 'id-0', { most: { sugar: 5 } }), unknown = propose(limited, 'id-0', [hen]);
    expect(withoutUnfit(chosen, none)).toBe(chosen);
    expect(withoutUnfit(unknown, none, () => 'absent')).toBe(unknown);
    // Without a barcode nobody can look it up: only its name may tell.
    const own = { ...reference('auchan:C1'), name: 'Œufs' }, bio = { ...reference('auchan:C2'), name: 'Œufs bio' }, picked = choose(limited, 'id-0', [own]);
    expect(withoutUnfit(propose(limited, 'id-0', [own, hen]), none, () => 'absent')[0]!.references).toEqual([hen]);
    expect(withoutUnfit(picked, none)).toBe(picked);
    // The same product at the same price, once the choice is undone elsewhere.
    expect(withoutUnfit([{ ...picked[0]!, chosen: false }], new Map([['id-0', picked[0]!]]))[0]!.references).toEqual([]);
    expect(withoutUnfit(propose(setRules(list('Œufs'), 'id-0', { made: ['bio'] }), 'id-0', [own, bio]), none)[0]!.references).toEqual([bio]);
  });
  it('takes away what was proposed when nobody knows if it suits what is asked from now on, until something else is', () => {
    const bare = reference('auchan:C1'), coded = reference(`ean:0${A}`), proposed = propose(list('Yaourt'), 'id-0', [bare, coded]);
    const facts = (code: string) => (code === A ? { nutriscore: null, nova: null, ecoscore: null, categories: [], labels: [], sugar: 4 } : 'unusable' as const);
    const kept = (items: List) => items[0]!.references.map(({ id }) => id);
    expect(kept(setRules(proposed, 'id-0', { most: { sugar: 5 } }))).toEqual([]);
    const limited = setRules(proposed, 'id-0', { most: { sugar: 5 } }, facts);
    expect(kept(limited)).toEqual([coded.id]);
    expect(kept(setRules(limited, 'id-0', { most: { sugar: 3 } }, facts))).toEqual([]);
    // It suited already: a word, an order or a looser limit asks nothing more of it.
    for (const rules of [{ most: { sugar: 5 }, banned: ['caille'] }, { most: { sugar: 5 }, sort: ['price' as const] }, { most: { sugar: 9 } }, {}]) expect(kept(setRules(limited, 'id-0', rules))).toEqual([coded.id]);
    expect(kept(setRules(choose(proposed, 'id-0', [bare]), 'id-0', { most: { sugar: 5 } }, facts))).toEqual([bare.id]);
  });
  it('leaves out of the searches a name that is only a label, once there is a word', () => {
    const only = setRules(list('Goûter', 'Lait'), 'id-0', { unnamed: true }), words = addWord(only, 'id-0', 'madeleines');
    expect(only.flatMap(itemSearches)).toEqual(['Goûter', 'Lait']);
    expect(words.flatMap(itemSearches)).toEqual(['madeleines', 'Lait']);
    expect([...listSearches(words).values()]).toEqual(['madeleines', 'Lait']);
  });
  it('is read back from the device, without what cannot be read', () => {
    const items = setRules(list('Œufs'), 'id-0', asked);
    expect(readItems(writeItems(items))).toEqual(items);
    expect(readItems(JSON.stringify({ v: 1, items: [{ ...items[0], rules: { banned: 5, score: 'z' } }] }))).toEqual(list('Œufs'));
  });
  it('keeps what is proposed in an order to the stores where it came first, when prices are renewed', () => {
    const proposed = propose(setRules(list('Yaourt'), 'id-0', { sort: ['score'] }), 'id-0', [reference(`ean:0${A}`, [seen(u, 1)])]);
    const again = observeItems(observeItems(proposed, u, results([offer(A, 2)], later), now), inter, results([offer(A, 3)], later), now);
    expect(again[0]!.references[0]!.prices.map(({ store, price }) => [store, price])).toEqual([[storeId(u), 2]]);
    // What the visitor ticked is followed everywhere.
    const ticked = observeItems(choose(proposed, 'id-0', proposed[0]!.references), inter, results([offer(A, 3)], later), now);
    expect(ticked[0]!.references[0]!.prices).toHaveLength(2);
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

describe('the quantity wanted', () => {
  const two = list('Mayonnaise', 'Lait');
  it('is set, changed and taken away, on its item alone, in packages too', () => {
    const set = setNeed(two, 'id-0', { amount: 2, unit: 'pack' });
    expect(set).toEqual([{ ...two[0]!, need: { amount: 2, unit: 'pack' } }, two[1]]);
    expect(setNeed(set, 'id-0', { amount: 500, unit: 'g' })[0]!.need).toEqual({ amount: 500, unit: 'g' });
    expect('need' in setNeed(set, 'id-0', null)[0]!).toBe(false);
  });
  it('gives the same list back when nothing changes', () => {
    const set = setNeed(two, 'id-0', { amount: 2, unit: 'pack' });
    expect(setNeed(set, 'id-0', { amount: 2, unit: 'pack' })).toBe(set);
    expect(setNeed(two, 'id-0', null)).toBe(two);
    expect(setNeed(two, 'gone', { amount: 1, unit: 'g' })).toBe(two);
  });
  it('stays when the item is renamed or its products change', () => {
    const set = choose(setNeed(two, 'id-0', { amount: 2, unit: 'pack' }), 'id-0', [reference('ean:1')]);
    expect(renameItem(set, 'id-0', 'Mayo')[0]!.need).toEqual({ amount: 2, unit: 'pack' });
    expect(choose(set, 'id-0', [])[0]!.need).toEqual({ amount: 2, unit: 'pack' });
  });
});

describe('the products of an item', () => {
  const two = list('Mayonnaise', 'Lait');
  it('are a choice once the visitor ticked some, and no other', () => {
    const chosen = choose(two, 'id-0', [reference('ean:1'), reference('ean:2')]);
    expect(chosen[0]).toMatchObject({ chosen: true, references: [{ id: 'ean:1' }, { id: 'ean:2' }] });
    expect(chosen[1]).toBe(two[1]);
    expect(choose(chosen, 'id-0', [reference('ean:2'), reference('ean:3')])[0]!.references.map(r => r.id)).toEqual(['ean:2', 'ean:3']);
    expect(choose(chosen, 'id-0', [reference('ean:1'), reference('ean:2')])).toBe(chosen);
    expect(choose(two, 'gone', [reference('ean:1')])).toBe(two);
  });
  it('keep what was said of a package and the latest price of each store when they are chosen again', () => {
    const first = setHolds(choose(two, 'id-0', [reference('ean:1', [seen(u, 2, later), seen(inter, 3, yesterday)])]), 'id-0', 'ean:1', 'g', 470);
    const [{ references: [kept] }] = choose(first, 'id-0', [reference('ean:1', [seen(u, 1, today), seen(inter, 4, today)]), reference('ean:1', [seen(u, 9, today)])]) as [Item];
    expect(kept).toMatchObject({ holds: { g: 470 }, prices: [{ price: 2, at: later }, { price: 4, at: today }] });
  });
  it('are not mixed with another product that the retailer gives the same number', () => {
    const id = 'coursesu:02000000000008', kept = setHolds(choose(two, 'id-0', [reference(id, [seen(u, 9)], { name: 'Rôti' })]), 'id-0', id, 'g', 800), tart = reference(id, [seen(inter, 1)], { name: 'Tarte' });
    expect(choose(kept, 'id-0', [tart])[0]!.references).toEqual([tart]);
    expect(propose(propose(two, 'id-0', [reference(id, [seen(u, 9)], { name: 'Rôti' })]), 'id-0', [tart])[0]!.references).toEqual([tart]);
    expect(choose(kept, 'id-0', [reference(id, [seen(inter, 8)], { name: 'RÔTI' })])[0]!.references).toMatchObject([{ holds: { g: 800 }, prices: [{ price: 9 }, { price: 8 }] }]);
  });
  it('lose, by the results kept on the device, a price that was the one of that other product', () => {
    const id = 'coursesu:02000000000008', number = { ean: '2000000000008' }, far = shop('coursesu', 'u2');
    const wrong = choose(two, 'id-0', [reference(id, [seen(u, 9), seen(far, 1)], { name: 'Rôti' }), reference('ean:03560070937059', [seen(u, 2, yesterday)])]);
    const shown = [{ store: u, result: results([offer('', 9, { ...number, name: 'Rôti' }), offer(A, 3)]) }, { store: far, result: results([offer('', 1, { ...number, name: 'Tarte' })]) }];
    const right = correctItems(wrong, shown);
    expect(right[0]!.references.map(({ prices }) => prices.map(({ price }) => price))).toEqual([[9, null], [2]]);
    expect(right[1]).toBe(two[1]);
    expect(correctItems(right, shown)).toBe(right);
    const coded = choose(two, 'id-0', [reference(`ean:0${A}`, [seen(u, 2, yesterday)])]);
    expect(correctItems(coded, shown)).toBe(coded);
  });
  it('are fifty at most', () => {
    const many = Array.from({ length: MAX_REFERENCES + 5 }, (_, at) => reference(`ean:${at}`));
    expect(choose(two, 'id-0', many)[0]!.references).toHaveLength(MAX_REFERENCES);
  });
  it('go back to no choice without any', () => {
    const chosen = choose(two, 'id-0', [reference('ean:1')]), none = choose(chosen, 'id-0', []);
    expect(none[0]).toEqual(two[0]);
    expect(choose(none, 'id-0', [])).toBe(none);
  });
  it('are what the site proposes until then, replaced by a later proposal', () => {
    const proposed = propose(two, 'id-0', [reference('ean:1', [seen(u, 2), seen(inter, 3)])]);
    expect(proposed[0]).toMatchObject({ chosen: false, references: [{ id: 'ean:1' }] });
    expect(propose(proposed, 'id-0', [reference('ean:1', [seen(u, 2), seen(inter, 3)])])).toBe(proposed);
    // Only what was just seen: the store that does not show it any more has no price left.
    expect(propose(proposed, 'id-0', [reference('ean:1', [seen(u, 2)]), reference('ean:2')])[0]!.references).toEqual([reference('ean:1', [seen(u, 2)]), reference('ean:2')]);
    expect(propose(proposed, 'id-0', [])[0]).toEqual(two[0]);
    expect(propose(two, 'id-0', [])).toBe(two);
    // What was said of a package stays with the product.
    expect(propose(setHolds(proposed, 'id-0', 'ean:1', 'piece', 6), 'id-0', [reference('ean:1')])[0]!.references[0]!.holds).toEqual({ piece: 6 });
  });
  it('are never proposed once the visitor chose', () => {
    const chosen = choose(two, 'id-0', [reference('ean:1')]);
    expect(propose(chosen, 'id-0', [reference('ean:2')])).toBe(chosen);
    expect(propose(chosen, 'id-0', [])).toBe(chosen);
  });
  it('go away with the former name when they were proposed, and stay when they were chosen', () => {
    expect(renameItem(propose(two, 'id-0', [reference('ean:1')]), 'id-0', 'Moutarde')[0]).toEqual({ id: 'id-0', name: 'Moutarde', ...empty });
    expect(renameItem(choose(two, 'id-0', [reference('ean:1')]), 'id-0', 'Moutarde')[0]).toMatchObject({ name: 'Moutarde', chosen: true, references: [{ id: 'ean:1' }] });
  });
  it('come back with an item put back', () => {
    const chosen = choose(two, 'id-0', [reference('ean:1')]);
    expect(putBackItem(removeItem(chosen, 'id-0'), chosen[0]!, 0)).toEqual(chosen);
  });
  it('hold what the visitor says of a package, each unit on its own, or what the shops write again', () => {
    const chosen = choose(two, 'id-0', [reference('ean:1'), reference('ean:2')]);
    const said = setHolds(setHolds(chosen, 'id-0', 'ean:1', 'g', 470), 'id-0', 'ean:1', 'piece', 1);
    expect(said[0]!.references).toEqual([reference('ean:1', [], { holds: { g: 470, piece: 1 } }), reference('ean:2')]);
    expect(setHolds(said, 'id-0', 'ean:1', 'g', 470)).toBe(said);
    expect(setHolds(setHolds(said, 'id-0', 'ean:1', 'g', null), 'id-0', 'ean:1', 'piece', null)).toEqual(chosen);
    for (const same of [setHolds(chosen, 'id-0', 'ean:1', 'g', null), setHolds(chosen, 'id-0', 'ean:9', 'g', 5), setHolds(chosen, 'id-1', 'ean:1', 'g', 5), setHolds(chosen, 'gone', 'ean:1', 'g', 5)]) expect(same).toBe(chosen);
  });
  it('have their prices renewed by a search, chosen or proposed, in every item that holds the product', () => {
    const all = propose(choose(list('Mayonnaise', 'Lait', 'Riz'), 'id-0', [reference(`ean:${A.padStart(14, '0')}`, [seen(u, 2, yesterday)])]), 'id-1', [reference(`ean:${A.padStart(14, '0')}`), reference(`ean:${B.padStart(14, '0')}`)]);
    const renewed = observeItems(all, u, results([offer(A, 1.4, { unit_price_label: '2,98 €/kg' }), offer(C)]), now);
    expect(renewed[0]!.references[0]!.prices).toEqual([seen(u, 1.4, today, { unit: '2,98 €/kg', url: `https://www.coursesu.com/p/${A}` })]);
    expect(renewed[1]!.references.map(r => r.prices.map(p => p.price))).toEqual([[1.4], []]);
    expect(renewed[1]!.chosen).toBe(false);
    expect(renewed[2]).toBe(all[2]);
    // Results that are older than what is kept, or that show none of the products, change nothing.
    expect(observeItems(renewed, u, results([offer(A, 9)], yesterday), now)).toBe(renewed);
    expect(observeItems(all, u, results([offer(C)]), now)).toBe(all);
  });
  it('are counted by the totals as they are: an item is an article', () => {
    const all = setNeed(choose(list('Mayonnaise'), 'id-0', [reference('ean:1', [seen(u, 1.25)])]), 'id-0', { amount: 2, unit: 'pack' });
    expect(basketTotals(all, [u])[0]).toMatchObject({ cents: 250, lines: [{ article: all[0], count: 2 }] });
  });
});

describe('the list read back from the device', () => {
  it('gives back what was written', () => {
    const all = setHolds(setNeed(propose(choose(addWord(list('Mayonnaise', 'Lait', 'Riz'), 'id-0', 'mayo'), 'id-0', [reference('ean:1', [seen(u, 1.25)])]), 'id-1', [reference('ean:2')]), 'id-0', { amount: 2, unit: 'pack' }), 'id-0', 'ean:1', 'g', 470);
    expect(readItems(writeItems(all))).toEqual(all);
    expect(JSON.parse(writeItems(all))).toMatchObject({ v: 1, items: [{ chosen: true }, { chosen: false }, { chosen: false }] });
    expect(readItems(null)).toEqual([]);
  });
  it('never throws, and says when nothing can be read', () => {
    for (const raw of ['', '{', 'null', '[]', '"x"', '{"v":2,"items":[]}', '{"v":1}', '{"v":1,"items":{}}']) expect(readItems(raw), raw).toBeNull();
  });
  it('leaves out what is wrong and keeps the rest', () => {
    const raw = JSON.stringify({ v: 1, items: [null, 'x', { id: 'a', name: 'Mayonnaise', words: ['mayo', 3, null, 'x', 'MAYO', 'mayonnaise', ' sauce  frites ', { a: 1 }] },
      { id: 'a', name: 'Doublon', words: [] }, { id: '', name: 'Sans identifiant' }, { id: 'b', name: 'L' }, { id: 'c', name: 'x'.repeat(81) }, { id: 'd', name: 'Lait\nentier' },
      { id: 'e', name: 'Beurre' }, { id: 'f', name: 'Café', words: 'moulu' }, { id: 7, name: 'Thé' },
      { id: 'g', name: 'Riz', words: ['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7'] }] });
    expect(readItems(raw)).toEqual([{ id: 'a', name: 'Mayonnaise', ...empty, words: ['mayo', 'sauce frites'] }, { id: 'e', name: 'Beurre', ...empty }, { id: 'f', name: 'Café', ...empty },
      { id: 'g', name: 'Riz', ...empty, words: ['r1', 'r2', 'r3', 'r4', 'r5'] }]);
    // The first of two items of one name stays, and a name loses the spaces around it.
    expect(readItems(JSON.stringify({ v: 1, items: [{ id: 'a', name: '  Lait  entier ', words: [' lait UHT '] }, { id: 'b', name: 'lait entier', words: ['x1'] }, { id: 'c', name: 'Lait', words: [] }, { id: 'd', name: ' LAIT ', words: [] },
      { id: 'e', name: '  ', words: [] }] }))).toEqual([{ id: 'a', name: 'Lait entier', ...empty, words: ['lait UHT'] }, { id: 'c', name: 'Lait', ...empty }]);
    const many = JSON.stringify({ v: 1, items: Array.from({ length: 150 }, (_, at) => ({ id: String(at), name: `Article ${at}`, words: [] })) });
    expect(readItems(many)).toHaveLength(MAX_ITEMS);
  });
  it('leaves out a product, a quantity or an answer it cannot read, not the item, and copies nothing else', () => {
    const good = reference('ean:1', [seen(u, 1.25)]);
    const read = (more: object) => readItems(JSON.stringify({ v: 1, items: [{ id: 'a', name: 'Mayonnaise', words: [], cookie: 'private', ...more }] }))![0];
    expect(read({ references: [good, { id: 'ean:2' }, null, { ...good, id: 'ean:3', holds: { g: -1, piece: 6 }, cookie: 'private' }], chosen: true, need: { amount: 2, unit: 'pack' } }))
      .toEqual({ id: 'a', name: 'Mayonnaise', words: [], need: { amount: 2, unit: 'pack' }, references: [good, { ...good, id: 'ean:3', holds: { piece: 6 } }], chosen: true });
    expect(read({ references: [good], chosen: true, need: { amount: 100, unit: 'pack' } })).toEqual({ id: 'a', name: 'Mayonnaise', words: [], references: [good], chosen: true });
    expect(read({ references: [good], chosen: 'yes' })).toMatchObject({ references: [good], chosen: false });
    expect(read({ references: 'x' })).toMatchObject({ references: [], chosen: false });
  });
  it('never takes for a choice what holds no product', () => {
    expect(readItems(JSON.stringify({ v: 1, items: [{ id: 'a', name: 'Mayonnaise', words: [], references: [{ id: 'ean:2' }], chosen: true }] }))).toEqual([{ id: 'a', name: 'Mayonnaise', ...empty }]);
  });
});

describe('the former list and the former basket', () => {
  const formerList = (...items: unknown[]) => JSON.stringify({ v: 1, items }), formerBasket = (...articles: unknown[]) => JSON.stringify({ v: 1, articles });
  const r1 = reference('ean:1', [seen(u, 1.25)]), r2 = reference('ean:2', [], { holds: { g: 470 } }), r3 = reference('ean:3');
  it('make one list: the items in their order, then the articles that were only in the basket, in theirs', () => {
    expect(migrate(formerList({ id: 'a', name: 'Mayonnaise', words: ['mayo'] }, { id: 'b', name: 'Lait', words: [] }),
      formerBasket({ id: 'x', name: 'Riz', references: [r3] }, { id: 'b', name: 'Lait', references: [r1, r2], need: { amount: 1000, unit: 'ml' } }, { id: 'y', name: 'Café', references: [r1] })))
      .toEqual([{ id: 'a', name: 'Mayonnaise', words: ['mayo'], references: [], chosen: false }, { id: 'b', name: 'Lait', words: [], need: { amount: 1000, unit: 'ml' }, references: [r1, r2], chosen: true },
        { id: 'x', name: 'Riz', words: [], references: [r3], chosen: true }, { id: 'y', name: 'Café', words: [], references: [r1], chosen: true }]);
  });
  it('give an article to the item that has its identifier, otherwise to the one that has its name', () => {
    const items = formerList({ id: 'a', name: 'Lait', words: [] }, { id: 'b', name: 'Riz', words: [] });
    // Renamed in the basket since: the identifier tells.
    expect(migrate(items, formerBasket({ id: 'b', name: 'Lait', references: [r1] }))).toMatchObject([{ id: 'a', name: 'Lait', chosen: false }, { id: 'b', name: 'Riz', references: [r1], chosen: true }]);
    expect(migrate(items, formerBasket({ id: 'x', name: ' LAIT', references: [r1] }))).toMatchObject([{ id: 'a', name: 'Lait', references: [r1], chosen: true }, { id: 'b', chosen: false }]);
    // An accent is another search, and another line.
    expect(migrate(formerList({ id: 'a', name: 'pâte', words: [] }), formerBasket({ id: 'x', name: 'pâté', references: [r1] })).map(item => [item.id, item.chosen])).toEqual([['a', false], ['x', true]]);
  });
  it('make one line of two articles of one name, with the products of both, the one of the identifier first', () => {
    const [one, ...others] = migrate(formerList({ id: 'a', name: 'Lait', words: [] }),
      formerBasket({ id: 'x', name: 'lait', references: [r2, r1], need: { amount: 2, unit: 'piece' } }, { id: 'a', name: 'Lait', references: [r1, r3], need: { amount: 1000, unit: 'ml' } }, { id: 'y', name: 'Lait', references: [r3] }));
    expect(others).toEqual([]);
    expect(one).toEqual({ id: 'a', name: 'Lait', words: [], need: { amount: 1000, unit: 'ml' }, references: [r1, r3, r2], chosen: true });
    expect(migrate(null, formerBasket({ id: 'x', name: 'Lait', references: [r1] }, { id: 'y', name: 'LAIT', references: [r2] }))).toEqual([{ id: 'x', name: 'Lait', words: [], references: [r1, r2], chosen: true }]);
  });
  it('make a word of what an article was searched with, when it is not its name and there is room', () => {
    expect(migrate(formerList({ id: 'a', name: 'Mayonnaise', words: ['mayo'] }), formerBasket({ id: 'a', name: 'Mayonnaise', search: 'sauce frites', references: [r1] }))[0]!.words).toEqual(['mayo', 'sauce frites']);
    expect(migrate(null, formerBasket({ id: 'x', name: 'Mayonnaise', search: 'MAYONNAISE', references: [r1] }, { id: 'y', name: 'Lait', search: 'x', references: [r1] })).map(item => item.words)).toEqual([[], []]);
    expect(migrate(formerList({ id: 'a', name: 'Mayonnaise', words: ['m1', 'm2', 'm3', 'm4', 'm5'] }), formerBasket({ id: 'a', name: 'Mayonnaise', search: 'sauce frites', references: [r1] }))[0]!.words).toEqual(['m1', 'm2', 'm3', 'm4', 'm5']);
  });
  it('name an article that was only in the basket by what it was searched with: its own name was a label, that no shop is asked for', () => {
    const [meal, same, plain] = migrate(formerList({ id: 'a', name: 'Riz', words: [] }), formerBasket({ id: 'x', name: 'Pour dimanche', search: 'poulet rôti', references: [r1] },
      { id: 'y', name: 'Mayonnaise', search: ' MAYONNAISE ', references: [r2] }, { id: 'z', name: 'Repas de midi', references: [r3] })).slice(1);
    expect(meal).toEqual({ id: 'x', name: 'poulet rôti', words: [], references: [r1], chosen: true });
    // The same search written another way is the name: it stays as the visitor wrote it. And without a search, nothing else is known.
    expect([same!.name, same!.words, plain!.name]).toEqual(['Mayonnaise', [], 'Repas de midi']);
    // In the list, the name is the one of the item, and the label still finds it.
    expect(migrate(formerList({ id: 'a', name: 'Dimanche', words: [] }), formerBasket({ id: 'x', name: 'dimanche', search: 'poulet rôti', references: [r1] })))
      .toEqual([{ id: 'a', name: 'Dimanche', words: ['poulet rôti'], references: [r1], chosen: true }]);
    // What was searched may be a line already.
    expect(migrate(formerList({ id: 'a', name: 'Poulet rôti', words: [] }), formerBasket({ id: 'x', name: 'Pour dimanche', search: 'poulet rôti', references: [r1] })))
      .toEqual([{ id: 'a', name: 'Poulet rôti', words: [], references: [r1], chosen: true }]);
  });
  it('keep two articles of one name apart when they hold different products for different quantities, the second under its first product', () => {
    const one = { id: 'x', name: 'Lait', references: [r1], need: { amount: 1000, unit: 'ml' } }, other = { id: 'y', name: 'lait', references: [r2, r3], need: { amount: 2, unit: 'piece' } };
    expect(migrate(null, formerBasket(one, other))).toEqual([{ id: 'x', name: 'Lait', words: [], need: one.need, references: [r1], chosen: true },
      { id: 'y', name: 'Produit ean:2', words: ['lait'], need: other.need, references: [r2, r3], chosen: true }]);
    // One line as soon as a product is in both, the quantity is the same, or that name is taken.
    expect(migrate(null, formerBasket(one, { ...other, references: [r2, r1] }))).toHaveLength(1);
    expect(migrate(null, formerBasket(one, { ...other, need: one.need }))).toHaveLength(1);
    expect(migrate(null, formerBasket({ ...one, need: undefined }, { ...other, need: undefined }))).toHaveLength(1);
    expect(migrate(formerList({ id: 'a', name: 'produit EAN:2', words: [] }), formerBasket(one, other)).map(item => item.references.length)).toEqual([0, 3]);
    // The article that an item of the list made is not a second one, and one that joins an empty item is the first.
    expect(migrate(formerList({ id: 'x', name: 'Lait', words: [] }), formerBasket(other, one)).map(item => [item.id, item.name])).toEqual([['x', 'Lait'], ['y', 'Produit ean:2']]);
    expect(migrate(formerList({ id: 'a', name: 'Lait', words: [] }), formerBasket(other)).map(item => [item.id, item.name])).toEqual([['a', 'Lait']]);
  });
  it('name an article that cannot be searched under its name by what it was searched with, then by its first product', () => {
    expect(migrate(null, formerBasket({ id: 'x', name: 'L', search: 'lait', references: [r1] }, { id: 'y', name: 'R', references: [r3] })).map(item => [item.name, item.words])).toEqual([['lait', []], ['Produit ean:3', []]]);
  });
  it('leave out what cannot be read alone, as the former versions did, and never throw', () => {
    expect(migrate(formerList(null, { id: 'a', name: 'Mayonnaise', words: 'x' }, { id: 'a', name: 'Doublon' }, { id: 'b', name: 'L' }),
      formerBasket('x', { id: 'x', name: 'Riz', references: [] }, { id: 'y', name: 'Café', references: [{ id: 'ean:9' }, r1], need: { amount: 5, unit: 'kg' }, search: 7 }, { id: 'y', name: 'Doublon', references: [r1] })))
      .toEqual([{ id: 'a', name: 'Mayonnaise', ...empty }, { id: 'y', name: 'Café', words: [], references: [r1], chosen: true }]);
    for (const raw of [null, '', '{', 'null', '[]', '{"v":2,"items":[],"articles":[]}']) {
      expect(migrate(raw, raw), String(raw)).toEqual([]);
      expect(migrate(raw, formerBasket({ id: 'x', name: 'Riz', references: [r3] })), String(raw)).toHaveLength(1);
      expect(migrate(formerList({ id: 'a', name: 'Lait' }), raw), String(raw)).toHaveLength(1);
    }
  });
  it('lose nothing within the limit, and stop there', () => {
    const items = Array.from({ length: 60 }, (_, at) => ({ id: `i${at}`, name: `Article ${at}`, words: [] })), articles = Array.from({ length: 60 }, (_, at) => ({ id: `a${at}`, name: `Produit ${at}`, references: [r1] }));
    const all = migrate(formerList(...items), formerBasket(...articles));
    expect(all).toHaveLength(MAX_ITEMS);
    expect([all[59]!.id, all[60]!.id, all[99]!.id]).toEqual(['i59', 'a0', 'a39']);
    expect(readItems(writeItems(all))).toEqual(all);
  });
});

describe('the list on the device', () => {
  const device = (entries: Record<string, string> = {}) => {
    const kept = new Map(Object.entries(entries)), written: string[] = [];
    vi.stubGlobal('localStorage', { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { written.push(key); kept.set(key, value); } });
    return { kept, written };
  };
  afterEach(() => { vi.unstubAllGlobals(); });
  const formerOnes = { 'price-checker.list': JSON.stringify({ v: 1, items: [{ id: 'a', name: 'Lait', words: [] }] }), 'price-checker.basket': JSON.stringify({ v: 1, articles: [{ id: 'x', name: 'Riz', references: [reference('ean:1')] }] }) };
  it('is the one of the former versions until it is saved, and those are never written', () => {
    const { kept, written } = device(formerOnes);
    expect(savedItems().map(item => item.name)).toEqual(['Lait', 'Riz']);
    expect(written).toEqual([]);
    const { items, saved } = changeItems(all => addItem(all, 'c', 'Café'));
    expect([saved, items.map(item => item.name)]).toEqual([true, ['Lait', 'Riz', 'Café']]);
    expect(written).toEqual([ITEMS_KEY]);
    expect(kept.get('price-checker.list')).toBe(formerOnes['price-checker.list']);
    expect(kept.get('price-checker.basket')).toBe(formerOnes['price-checker.basket']);
    expect(savedItems()).toEqual(items);
  });
  it('is not read from the former versions any more once it is saved, even empty', () => {
    device({ ...formerOnes, [ITEMS_KEY]: writeItems([]) });
    expect(savedItems()).toEqual([]);
  });
  it('writes nothing when nothing changes', () => {
    const { written } = device(formerOnes);
    expect(changeItems(all => all)).toMatchObject({ saved: true, items: [{ name: 'Lait' }, { name: 'Riz' }] });
    expect(written).toEqual([]);
  });
  it('sets aside what a newer version saved before anything replaces it', () => {
    const newer = '{"v":2,"items":[{"id":"a"}]}', { kept, written } = device({ ...formerOnes, [ITEMS_KEY]: newer });
    expect(savedItems()).toEqual([]);
    expect(written).toEqual([]);
    changeItems(all => addItem(all, 'c', 'Café'));
    expect(written).toEqual([`${ITEMS_KEY}.illisible`, ITEMS_KEY]);
    expect(kept.get('price-checker.items.illisible')).toBe(newer);
    expect(savedItems().map(item => item.name)).toEqual(['Café']);
  });
  it('holds a change that the browser refuses until the page is left, says so, and saves it with the next one that is accepted', () => {
    const { kept } = device(formerOnes);
    vi.stubGlobal('localStorage', { getItem: (key: string) => kept.get(key) ?? null, setItem: () => { throw new Error('quota'); } });
    expect(changeItems(all => addItem(all, 'c', 'Café'))).toMatchObject({ saved: false, items: [{ name: 'Lait' }, { name: 'Riz' }, { name: 'Café' }] });
    expect(savedItems().map(item => item.name)).toEqual(['Lait', 'Riz', 'Café']);
    expect(kept.has(ITEMS_KEY)).toBe(false);
    const { kept: again } = device(formerOnes);
    expect(changeItems(all => addItem(all, 't', 'Thé'))).toMatchObject({ saved: true, items: [{ name: 'Lait' }, { name: 'Riz' }, { name: 'Café' }, { name: 'Thé' }] });
    expect(readItems(again.get(ITEMS_KEY) ?? null)!.map(item => item.name)).toEqual(['Lait', 'Riz', 'Café', 'Thé']);
  });
  it('puts together what another tab saved and what this page could not save', () => {
    const former = [addItem([], 'l', 'Lait'), 'Beurre'].reduce<any>((all, name) => typeof name === 'string' ? addItem(all, 'b', name) : name, []);
    const { kept } = device({ [ITEMS_KEY]: writeItems(former) });
    vi.stubGlobal('localStorage', { getItem: (key: string) => kept.get(key) ?? null, setItem: () => { throw new Error('quota'); } });
    expect(changeItems(all => addItem(all, 'c', 'Café'))).toMatchObject({ saved: false });
    // Meanwhile the other tab takes the milk away and adds tea.
    const { kept: again } = device({ [ITEMS_KEY]: writeItems(addItem(former.filter((item: any) => item.id !== 'l'), 't', 'Thé')) });
    expect(savedItems().map(item => item.name)).toEqual(['Beurre', 'Thé', 'Café']);
    expect(changeItems(all => addItem(all, 'r', 'Riz'))).toMatchObject({ saved: true });
    expect(readItems(again.get(ITEMS_KEY) ?? null)!.map(item => item.name)).toEqual(['Beurre', 'Thé', 'Café', 'Riz']);
  });
  it('does without storage', () => {
    vi.stubGlobal('localStorage', undefined);
    expect(savedItems()).toEqual([]);
    expect(changeItems(all => addItem(all, 'c', 'Café'))).toMatchObject({ items: [{ name: 'Café' }], saved: false });
    // The next test starts from what a device holds again.
    device();
    expect(changeItems(all => removeItem(all, 'c'))).toEqual({ items: [], saved: true });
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
  const item = { name: 'Mayonnaise', words: ['mayo', 'sauce frites'] };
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
    const read = kept(['mayonnaise', [{ store: u, result: results([offer(A)], today, { skipped: 2 }) }]], ['mayo', [{ store: u, result: results([offer(A)], today, { partial: true, skipped: 1, catalogue: true }) }]]);
    expect(itemResults(item, [u], read).shown[0]!.result).toEqual(results([offer(A)], today, { partial: true, skipped: 3, catalogue: true }));
  });
  it('leaves out an answer without a product that can be used, which is asked for again the same day', () => {
    const read = kept(['mayonnaise', [{ store: u, result: results([], today, { skipped: 12 }) }, { store: inter, result: results([]) }]]), one = { name: 'mayonnaise', words: [] };
    expect(itemResults(one, [u, inter], read).shown.map(s => s.store)).toEqual([inter]);
    expect(toSearch([one], [u, inter], read, 10, now)).toEqual([{ store: u, groups: [['mayonnaise']] }]);
  });
  it('leaves out a store where nothing was read, and the stores that are not chosen', () => {
    const read = kept(['mayonnaise', [{ store: u, result: results([offer(A)]) }]]);
    expect(itemResults(item, [inter], read)).toEqual({ searches: 3, shown: [] });
    expect(itemResults(item, [inter, u], read).shown.map(s => s.store)).toEqual([u]);
    expect(itemResults(item, [u], new Map()).shown).toEqual([]);
  });
});

describe('a product of Auchan whose EAN is learnt after it was chosen', () => {
  const EAN = '3560070937059', ID = `ean:0${EAN}`, drive: Store = { ...u, brand: 'auchan', key: 'a1' }, second: Store = { ...drive, key: 'a2' };
  const bare = offer('', 1.25, { reference: 'C1', name: 'Mayonnaise', url: 'https://www.auchan.fr/p/pr-C1' }), coded = { ...bare, ean: EAN };
  const read = new Map([[searchKey('mayonnaise'), [{ store: drive, result: results([bare]) }, { store: second, result: results([coded]) }, { store: u, result: results([offer(EAN, 1.1)]) }]]]);
  const item: Item = { id: 'i', name: 'mayonnaise', words: [], references: [{ id: 'auchan:C1', name: 'Mayonnaise', brand: 'Exemple', quantity: '470 g', prices: [] }], chosen: true };
  it('is one product in every store, those that only show its number included', () => {
    const { shared, alone } = byProduct(itemResults(item, [drive, second, u], read).shown);
    expect(shared.map(product => [product.id, product.sales.length])).toEqual([[ID, 3]]);
    expect(alone).toEqual([]);
  });
  it('stays chosen under its EAN, and the list is left alone when nothing is learnt', () => {
    const items = [item, { ...item, id: 'j', name: 'autre', references: [], chosen: false }], links = codeLinks([...read.values()].flat());
    const next = recodeItems(items, links);
    expect(next[0]).toMatchObject({ chosen: true, references: [{ id: ID, numbers: ['auchan:C1'] }] });
    expect(next[1]).toBe(items[1]);
    expect(recodeItems(next, links)).toBe(next);
    expect(recodeItems(items, new Map())).toBe(items);
  });
  it('is known by the item itself when no result says its EAN any more', () => {
    const [known] = recodeItems([item], codeLinks([...read.values()].flat())), only = new Map([[searchKey('mayonnaise'), [{ store: drive, result: results([bare]) }]]]);
    expect(itemResults(known!, [drive], only).shown[0]!.result.items).toEqual([coded]);
    expect(itemResults({ name: 'mayonnaise', words: [] }, [drive], only).shown[0]!.result.items).toEqual([bare]);
  });
  it('keeps the number of a shop that is learnt after the product was chosen elsewhere', () => {
    const elsewhere: Item = { ...item, references: [{ id: ID, name: 'Mayonnaise', brand: 'Exemple', quantity: '470 g', prices: [] }] };
    const learnt = [{ ...elsewhere.references[0]!, numbers: ['auchan:C1'] }];
    expect(choose([elsewhere], 'i', learnt)[0]?.references).toMatchObject([{ id: ID, numbers: ['auchan:C1'] }]);
    // A proposal that did not meet the shop again does not forget it either.
    expect(propose([{ ...elsewhere, references: learnt, chosen: false }], 'i', elsewhere.references)[0]?.references).toMatchObject([{ id: ID, numbers: ['auchan:C1'] }]);
  });
  it('keeps two products apart when two searches of a store leave a doubt', () => {
    const twin = { ...coded, reference: 'C2', price: 5 };
    const doubt = new Map([[searchKey('mayonnaise'), [{ store: drive, result: results([bare]) }, { store: second, result: results([coded]) }]], [searchKey('sauce'), [{ store: drive, result: results([twin]) }]]]);
    expect(itemResults({ ...item, words: ['sauce'] }, [drive, second], doubt).shown[0]!.result.items.map(({ reference, price }) => [reference, price])).toEqual([['C1', 1.25], ['C2', 5]]);
  });
  it('is once in a store that two searches showed, with its last price', () => {
    const two = new Map([[searchKey('mayonnaise'), [{ store: drive, result: results([bare], yesterday) }]], [searchKey('sauce'), [{ store: drive, result: results([{ ...coded, price: 1.4 }]) }]]]);
    expect(itemResults({ ...item, words: ['sauce'] }, [drive], two).shown[0]!.result.items.map(({ ean, price }) => [ean, price])).toEqual([[EAN, 1.4]]);
  });
});

describe('what is in the trolley', () => {
  const now = Date.parse('2026-12-28T12:00:00.000Z'), two = list('Lait', 'Riz'), only = new Set([two[0]!.id]);
  it('is said of the article, whatever the store, and changes nothing else', () => {
    const taken = setTaken(two, only, true, now);
    expect(taken).toEqual([{ ...two[0], taken: '2026-12-28T12:00:00.000Z' }, two[1]]);
    expect(taken[1]).toBe(two[1]);
    // Ticked twice, or unticked twice: the same list, so that nothing is saved nor sent.
    expect(setTaken(taken, only, true, now + 5)).toBe(taken);
    expect(setTaken(two, only, false, now)).toBe(two);
    expect(setTaken(taken, new Set(two.map(({ id }) => id)), false, now)).toEqual(two);
    expect(setTaken(two, new Set(['elsewhere']), true, now)).toBe(two);
  });
  it('is read back for a week, and forgotten when it cannot be true', () => {
    const at = (when: number) => readItems(JSON.stringify({ v: 1, items: setTaken(two, only, true, when) }), now)?.[0]?.taken;
    expect([at(now), at(now - TAKEN_MS), at(now - TAKEN_MS - 1), at(now + 3_600_000), at(now + 2 * 86_400_000)]).toEqual(['2026-12-28T12:00:00.000Z', '2026-12-21T12:00:00.000Z', undefined, '2026-12-28T13:00:00.000Z', undefined]);
    for (const bad of [undefined, null, 3, '', 'hier', {}, 'x'.repeat(50)]) expect(readTaken(bad, now), String(bad)).toBeNull();
  });
});
