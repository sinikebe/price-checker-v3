import { describe, expect, it } from 'vitest';
import { freshness } from '../public/app/freshness.js';
import type { Offer, Results } from '../public/app/products.js';
import { MAX_REFERENCES, addReference, leftOut, observe, parseReferences, referenceId, removeReference, selectionLabel, sortedPrices, tickAll, untickAll, type Reference } from '../public/app/selection.js';
import { byProduct } from '../public/app/by-product.js';
import { storeId, type Store } from '../public/app/stores.js';

const store = (brand: string, key: string, channel: 'drive' | 'delivery' = 'drive'): Store => ({ brand, key, channel, name: `Magasin ${key}`, address: '1 rue Exemple 75001 Paris',
  distance_km: 1, identification: 'store_id', services: [], searched_from: '75001 Paris' });
const offer = (changes: Partial<Offer> = {}): Offer => ({ ean: '3560070937059', ean_options: [], reference: '', name: 'Mayonnaise', brand: 'Exemple', quantity: '470 g',
  url: 'https://www.intermarche.com/p', price: 1.25, available: true, unit_price_label: '2,66 €/kg', ...changes });
const results = (items: Offer[], observedAt = '2026-12-22T10:00:00.000Z'): Results => ({ items, partial: false, skipped: 0, catalogue: false, observedAt });
const inter = store('intermarche', 'i1'), u = store('coursesu', 'u1'), auchan = store('auchan', 'a1');

describe('naming a reference', () => {
  it('gives the same product the same name in every shop that states its EAN, whatever its length', () => {
    expect(referenceId('intermarche', offer())).toBe(referenceId('coursesu', offer({ ean: '03560070937059' })));
  });
  it('keeps the retailer\'s own number inside that retailer', () => {
    expect(referenceId('auchan', offer({ ean: '', reference: 'C123' }))).toBe('auchan:C123');
    // Counter and variable-weight numbers: another shop may give the same one to another product.
    for (const ean of ['2000000000008', '0200000000004', '0400000000002', '20000004', '01234565', '00000020000004', '000020000004']) {
      expect(referenceId('intermarche', offer({ ean })), ean).not.toBe(referenceId('coursesu', offer({ ean })));
    }
    for (const ean of ['3017620422003', '96385074']) expect(referenceId('intermarche', offer({ ean })), ean).toBe(referenceId('coursesu', offer({ ean })));
  });
  it('names a short number the same way with or without the zeros in front', () => {
    expect(new Set(['20000004', '000020000004', '0000020000004', '00000020000004'].map(ean => referenceId('intermarche', offer({ ean })))).size).toBe(1);
  });
  it('keeps the retailer\'s own number even when an EAN comes with it, so the name never changes', () => {
    expect(referenceId('auchan', offer({ reference: 'C123' }))).toBe('auchan:C123');
  });
  it('never matches on possible EANs', () => {
    expect(referenceId('auchan', offer({ ean: '', reference: 'C123', ean_options: ['3560070937059'] }))).toBe('auchan:C123');
  });
});

describe('ticking references', () => {
  it('adds a reference once and removes it', () => {
    const one = addReference([], 'intermarche', offer());
    expect(one).toHaveLength(1);
    expect(addReference(one, 'coursesu', offer({ name: 'Autre libellé' }))).toBe(one);
    expect(removeReference(one, one[0]!.id)).toEqual([]);
  });
  it('stops at its limit without losing what is ticked', () => {
    let selection: readonly Reference[] = [];
    for (let i = 0; i <= MAX_REFERENCES; i++) selection = addReference(selection, 'auchan', offer({ ean: '', reference: `C${i}` }));
    expect(selection).toHaveLength(MAX_REFERENCES);
    expect(selection[0]?.id).toBe('auchan:C0');
  });
  it('counts in French', () => {
    expect([0, 1, 2].map(selectionLabel)).toEqual(['Aucune référence sélectionnée', '1 référence sélectionnée', '2 références sélectionnées']);
  });
});

describe('ticking everything on screen', () => {
  const own = (reference: string) => offer({ ean: '', reference });
  const onScreen = (...stores: [Store, Offer[]][]) => {
    const { shared, alone } = byProduct(stores.map(([store, items]) => ({ store, result: results(items) })));
    return [...shared, ...alone.flatMap(({ products }) => products)];
  };
  const shown = onScreen([inter, [offer({ ean: '3665468403601', available: false, price: null }), offer()]], [u, [offer({ name: 'Autre libellé' })]], [auchan, [own('C1')]]);
  const many = (count: number, from = 0) => Array.from({ length: count }, (_, i) => own(`C${from + i}`));
  it('gives what ticking one by one gives, in the order of the screen', () => {
    let byHand: readonly Reference[] = [];
    // What several stores show comes first, under the name that the first of them gives it.
    for (const [brand, item] of [['intermarche', offer()], ['intermarche', offer({ ean: '3665468403601' })], ['auchan', own('C1')]] as const) byHand = addReference(byHand, brand, item);
    expect(byHand.map(r => r.id)).toEqual(['ean:03560070937059', 'ean:03665468403601', 'auchan:C1']);
    expect(tickAll([], shown)).toEqual({ selection: byHand, left: 0 });
  });
  it('keeps what an earlier search ticked, and returns the same selection when nothing is missing', () => {
    const earlier = addReference([], 'auchan', own('C99'));
    const { selection } = tickAll(earlier, shown);
    expect(selection.map(r => r.id)).toEqual(['auchan:C99', 'ean:03560070937059', 'ean:03665468403601', 'auchan:C1']);
    const again = tickAll(selection, shown);
    expect(again.selection).toBe(selection);
    expect(again.left).toBe(0);
    expect(untickAll(selection, shown)).toEqual(earlier);
  });
  it('stops at the limit and counts what found no room, each product once', () => {
    const items = many(MAX_REFERENCES + 3);
    const { selection, left } = tickAll(addReference([], 'intermarche', offer()), onScreen([auchan, items], [store('auchan', 'a2'), items]));
    expect(selection).toHaveLength(MAX_REFERENCES);
    expect(left).toBe(4);
    const full = tickAll(selection, onScreen([auchan, many(2, 1000)]));
    expect(full.selection).toBe(selection);
    expect(full.left).toBe(2);
    // The one that just fits, and what is ticked already, are not left out.
    expect(tickAll([], onScreen([auchan, many(MAX_REFERENCES)])).left).toBe(0);
    expect(tickAll(selection, onScreen([auchan, many(5)]))).toEqual({ selection, left: 0 });
    // Two products that two stores gave the same number are one reference.
    const same = (name: string) => [offer({ ean: '2000000000015', name })];
    const twice = onScreen([store('coursesu', 'u1'), same('Rôti de porc')], [store('coursesu', 'u2'), same('Tarte aux pommes')]);
    expect(twice).toHaveLength(2);
    expect(tickAll(selection, twice).left).toBe(1);
  });
  it('says how many were left out', () => {
    expect([0, 1, 12].map(leftOut)).toEqual(['', 'La sélection est limitée à 50 références : 1 n’a pas été ajoutée.', 'La sélection est limitée à 50 références : 12 n’ont pas été ajoutées.']);
  });
});

describe('the prices seen while searching', () => {
  const picked = addReference([], 'intermarche', offer());
  it('keeps one price per store, with its store, mode, page and date', () => {
    let seen = observe(picked, inter, results([offer()]));
    seen = observe(seen, u, results([offer({ price: 1.1, unit_price_label: '2,34 €/kg', url: 'https://www.coursesu.com/p' })]));
    expect(seen[0]?.prices).toEqual([
      { store: storeId(inter), name: 'Magasin i1', channel: 'drive', area: '', catalogue: false, price: 1.25, unit: '2,66 €/kg', url: 'https://www.intermarche.com/p', at: '2026-12-22T10:00:00.000Z' },
      { store: storeId(u), name: 'Magasin u1', channel: 'drive', area: '', catalogue: false, price: 1.1, unit: '2,34 €/kg', url: 'https://www.coursesu.com/p', at: '2026-12-22T10:00:00.000Z' },
    ]);
    expect(sortedPrices(seen[0]!).map(p => p.price)).toEqual([1.1, 1.25]);
  });
  it('renews a price when a later search shows the reference again, never with an older one', () => {
    const now = Date.parse('2026-12-25T00:00:00.000Z');
    const first = observe(picked, inter, results([offer()]), now);
    const later = observe(first, inter, results([offer({ price: 1.4 })], '2026-12-24T10:00:00.000Z'), now);
    expect(later[0]?.prices).toMatchObject([{ price: 1.4, at: '2026-12-24T10:00:00.000Z' }]);
    expect(observe(later, inter, results([offer()]), now)).toBe(later);
  });
  it('takes the date of a price that has its own', () => {
    const now = Date.parse('2026-12-25T00:00:00.000Z'), at = '2026-12-23T10:00:00.000Z';
    const kept = observe(picked, inter, results([offer({ price: 2, at })]), now);
    expect(kept[0]?.prices).toMatchObject([{ price: 2, at }]);
    expect(observe(kept, inter, results([offer({ price: 3 })]), now)).toBe(kept);
  });
  it('reads the same results twice without a change, and does not hold on to a date to come', () => {
    const now = Date.parse('2026-12-22T12:00:00.000Z');
    const seen = observe(picked, inter, results([offer()]), now);
    expect(observe(seen, inter, results([offer({ price: 9 })]), now)).toBe(seen);
    const ahead = observe(picked, inter, results([offer()], '2027-12-22T10:00:00.000Z'), now);
    expect(observe(ahead, inter, results([offer({ price: 1.4 })]), now)[0]?.prices).toMatchObject([{ price: 1.4 }]);
  });
  it('keeps what the price holds for: mode still to confirm, delivery destination', () => {
    const delivery: Store = { ...store('auchan', 'd1', 'delivery'), distance_km: null, identification: 'delivery_area', delivery_area: { city: 'Lyon', postcode: '69001' } };
    const reference = addReference([], 'auchan', offer({ ean: '', reference: 'C1' }));
    expect(observe(reference, delivery, results([offer({ ean: '', reference: 'C1' })]))[0]?.prices[0]).toMatchObject({ channel: 'delivery', area: '69001 Lyon', catalogue: false });
    expect(observe(picked, inter, { ...results([offer()]), catalogue: true })[0]?.prices[0]?.catalogue).toBe(true);
  });
  it('tells two stores of the same name apart, and forgets none of the chosen ones', () => {
    let seen: readonly Reference[] = picked;
    for (let i = 0; i < 200; i++) seen = observe(seen, { ...store('intermarche', `k${i}`), name: 'Même nom' }, results([offer({ price: i + 1 })]));
    expect(seen[0]?.prices).toHaveLength(200);
    expect(sortedPrices(seen[0]!)[0]?.price).toBe(1);
    expect(parseReferences(JSON.stringify(seen))).toEqual(seen);
    expect(observe(seen, store('intermarche', 'one-more'), results([offer()]))[0]?.prices).toHaveLength(200);
  });
  it('sorts equal prices by store name', () => {
    const seen = observe(observe(picked, { ...u, name: 'Zoé' }, results([offer()])), { ...inter, name: 'Élan' }, results([offer()]));
    expect(sortedPrices(seen[0]!).map(p => p.name)).toEqual(['Élan', 'Zoé']);
  });
  it('leaves everything as it was when the results hold nothing ticked', () => {
    expect(observe(picked, inter, results([offer({ ean: '3665468403601' })]))).toBe(picked);
    expect(observe(picked, auchan, results([offer({ ean: '', reference: 'C123', ean_options: ['3560070937059'] })]))).toBe(picked);
  });
  it('says a product was unavailable, never free', () => {
    const seen = observe(observe(picked, inter, results([offer({ available: false, price: null })])), u, results([offer()]));
    expect(sortedPrices(seen[0]!).map(p => p.price)).toEqual([1.25, null]);
    expect(seen[0]?.prices[0]?.unit).toBe('');
  });
});

describe('reading the selection back', () => {
  const selection = observe(addReference([], 'intermarche', offer()), inter, results([offer()]));
  it('restores what was saved', () => {
    expect(parseReferences(JSON.stringify(selection))).toEqual(selection);
  });
  it('keeps a price without its page when that is missing, or is not on the site of the retailer', () => {
    const [reference] = selection, [{ url, ...price }] = reference!.prices as [NonNullable<typeof reference>['prices'][number]];
    expect(url).toBe('https://www.intermarche.com/p');
    for (const other of [undefined, 7, '', 'javascript:alert(1)', 'http://www.intermarche.com/p', 'blob:https://www.intermarche.com/p', 'https://www.intermarche.com.evil.test/p', 'https://x@www.intermarche.com/p', 'https://www.coursesu.com/p', `${url}?${'x'.repeat(2000)}`, `${url}/${'é'.repeat(1900)}`]) {
      expect(parseReferences(JSON.stringify([{ ...reference, prices: [{ ...price, url: other }] }]))[0]?.prices, String(other)).toEqual([price]);
    }
    expect(parseReferences(JSON.stringify([{ ...reference, prices: [{ ...price, store: 'i1', url }] }]))[0]?.prices[0]).not.toHaveProperty('url');
  });
  it('drops what it cannot read, field by field, and copies nothing else', () => {
    for (const raw of [null, 'oops', '{}', '[null, 1, {"id":"x"}]']) expect(parseReferences(raw)).toEqual([]);
    const [reference] = selection, [price] = reference!.prices;
    for (const bad of [{ price: 0 }, { price: '1' }, { price: -1 }, { at: 'hier' }, { channel: 'store' }, { store: '' }, { area: undefined }, { catalogue: 1 }]) {
      expect(parseReferences(JSON.stringify([{ ...reference, prices: [{ ...price, ...bad }] }]))[0]?.prices, JSON.stringify(bad)).toEqual([]);
    }
    expect(JSON.stringify(parseReferences(JSON.stringify([{ ...reference, cookie: 'private' }, reference])))).toBe(JSON.stringify(selection));
    const many = Array.from({ length: MAX_REFERENCES + 5 }, (_, i) => ({ ...reference, id: `auchan:C${i}` }));
    expect(parseReferences(JSON.stringify(many))).toHaveLength(MAX_REFERENCES);
  });
});

describe('how recent a price is', () => {
  const now = new Date(2026, 11, 22, 9, 0).getTime();
  const ago = (days: number, hour = 9) => freshness(new Date(2026, 11, 22 - days, hour, 0).toISOString(), now);
  it('says it in words and in four levels', () => {
    expect(ago(0, 1)).toEqual({ level: 'today', label: 'aujourd’hui' });
    expect(ago(1, 23)).toEqual({ level: 'week', label: 'hier' });
    expect(ago(7)).toEqual({ level: 'week', label: 'il y a 7 jours' });
    expect(ago(8)).toEqual({ level: 'month', label: 'il y a 8 jours' });
    expect(ago(30).level).toBe('month');
    expect(ago(31).level).toBe('older');
    expect([60, 61, 100, 364].map(days => ago(days).label)).toEqual(['il y a 60 jours', 'il y a 2 mois', 'il y a 3 mois', 'il y a 12 mois']);
    expect(ago(400).label).toBe('il y a plus d’un an');
  });
  it('takes a date slightly ahead of the clock for today', () => {
    expect(freshness(new Date(now + 3_600_000).toISOString(), now).level).toBe('today');
    expect(ago(-1).level).toBe('today');
  });
});
