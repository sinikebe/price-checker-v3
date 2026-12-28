import { describe, expect, it } from 'vitest';
import { freshness } from '../public/app/freshness.js';
import type { Offer, Results } from '../public/app/products.js';
import { MAX_REFERENCES, addReference, codeLinks, observe, readReferences, recode, referenceId, sortedPrices, withCodes, type Reference } from '../public/app/selection.js';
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
  it('takes the EAN before the retailer\'s own number, so that the product is the same in every shop', () => {
    expect(referenceId('auchan', offer({ reference: 'C123' }))).toBe(referenceId('intermarche', offer()));
    // An EAN that only means something in one shop does not.
    expect(referenceId('auchan', offer({ ean: '2000000000008', reference: 'C123' }))).toBe('auchan:C123');
  });
  it('never matches on possible EANs', () => {
    expect(referenceId('auchan', offer({ ean: '', reference: 'C123', ean_options: ['3560070937059'] }))).toBe('auchan:C123');
  });
});

describe('ticking references', () => {
  it('adds a reference once', () => {
    const one = addReference([], 'intermarche', offer());
    expect(one).toHaveLength(1);
    expect(addReference(one, 'coursesu', offer({ name: 'Autre libellé' }))).toBe(one);
  });
  it('stops at its limit without losing what is ticked', () => {
    let selection: readonly Reference[] = [];
    for (let i = 0; i <= MAX_REFERENCES; i++) selection = addReference(selection, 'auchan', offer({ ean: '', reference: `C${i}` }));
    expect(selection).toHaveLength(MAX_REFERENCES);
    expect(selection[0]?.id).toBe('auchan:C0');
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
    expect(readReferences(JSON.parse(JSON.stringify(seen)))).toEqual(seen);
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

describe('an EAN that comes later', () => {
  const bare = offer({ ean: '', reference: 'C1', url: 'https://www.auchan.fr/p/pr-C1' }), coded = { ...bare, ean: '3560070937059' }, EAN = 'ean:03560070937059', now = Date.parse('2026-12-25T00:00:00.000Z');
  const day = (n: number) => `2026-12-2${n}T10:00:00.000Z`;
  const chosen = observe(addReference([], 'auchan', bare), auchan, results([bare]), now);
  it('takes the place of the number of the shop, without losing the choice, its prices or what the visitor said', () => {
    expect(chosen[0]?.id).toBe('auchan:C1');
    const [one, ...others] = observe([{ ...chosen[0]!, holds: { g: 470 } }], auchan, results([{ ...coded, price: 1.4 }], day(3)), now);
    expect(others).toEqual([]);
    expect(one).toMatchObject({ id: EAN, numbers: ['auchan:C1'], holds: { g: 470 }, prices: [{ price: 1.4, at: day(3) }] });
    // Even when the price kept is the latest.
    expect(observe(chosen, auchan, results([{ ...coded, price: 9 }], day(1)), now)[0]).toMatchObject({ id: EAN, prices: [{ price: 1.25 }] });
  });
  it('still renews the price when the shop shows only its number again', () => {
    const known = observe(chosen, auchan, results([coded]), now), later = observe(known, auchan, results([{ ...bare, price: 1.5 }], day(4)), now);
    expect(later).toMatchObject([{ id: EAN, prices: [{ price: 1.5 }] }]);
    expect(addReference(later, 'auchan', bare)).toBe(later);
    expect(observe(later, auchan, results([{ ...bare, price: 1.5 }], day(4)), now)).toBe(later);
  });
  it('joins the product of two shops, with the last price of each store', () => {
    const both = [...observe(addReference([], 'intermarche', offer()), inter, results([offer({ price: 1.1 })]), now), ...chosen];
    const joined = observe(both, auchan, results([{ ...coded, price: 1.3 }], day(3)), now);
    expect(joined).toHaveLength(1);
    expect(joined[0]?.prices.map(({ store: at, price }) => [at, price])).toEqual([[storeId(inter), 1.1], [storeId(auchan), 1.3]]);
    // Chosen elsewhere, then met at Auchan with its EAN: its number there is learnt.
    expect(observe(addReference([], 'intermarche', offer()), auchan, results([coded]), now)).toMatchObject([{ id: EAN, numbers: ['auchan:C1'] }]);
  });
  it('does nothing in doubt: two EANs for one number, or one EAN for two products of a store', () => {
    const other = { ...bare, ean: '3017620422003' }, links = codeLinks([{ store: auchan, result: results([coded]) }, { store: store('auchan', 'a2'), result: results([other]) }]);
    expect(recode(chosen, links)).toBe(chosen);
    expect(withCodes('auchan', [bare], links)).toEqual([bare]);
    const sure = codeLinks([{ store: auchan, result: results([coded]) }]), twin = { ...coded, reference: 'C2' };
    expect(withCodes('auchan', [bare], sure)).toEqual([coded]);
    expect(withCodes('auchan', [bare, twin], sure)).toEqual([bare, twin]);
    expect(withCodes('auchan', [{ ...bare, ean_options: ['3560070937059'] }], sure)[0]?.ean).toBe('');
    expect(withCodes('coursesu', [bare], sure)[0]?.ean).toBe('');
  });
  it('gives back an EAN as it is written, short or long', () => {
    for (const ean of ['96385074', '3560070937059', '13560070937056']) expect(withCodes('auchan', [bare], codeLinks([{ store: auchan, result: results([{ ...bare, ean }]) }]))[0]?.ean).toBe(ean);
  });
  it('is saved with the numbers of the shops, and reads no other', () => {
    const known = observe(chosen, auchan, results([coded]), now);
    expect(readReferences(JSON.parse(JSON.stringify(known)))).toEqual(known);
    for (const numbers of [7, [7, ''], ['ean:03017620422003']]) expect(readReferences(JSON.parse(JSON.stringify([{ ...known[0], numbers }])))[0]).not.toHaveProperty('numbers');
  });
});

describe('reading the selection back', () => {
  const selection = observe(addReference([], 'intermarche', offer()), inter, results([offer()]));
  it('restores what was saved', () => {
    expect(readReferences(JSON.parse(JSON.stringify(selection)))).toEqual(selection);
  });
  it('keeps a price without its page when that is missing, or is not on the site of the retailer', () => {
    const [reference] = selection, [{ url, ...price }] = reference!.prices as [NonNullable<typeof reference>['prices'][number]];
    expect(url).toBe('https://www.intermarche.com/p');
    for (const other of [undefined, 7, '', 'javascript:alert(1)', 'http://www.intermarche.com/p', 'blob:https://www.intermarche.com/p', 'https://www.intermarche.com.evil.test/p', 'https://x@www.intermarche.com/p', 'https://www.coursesu.com/p', `${url}?${'x'.repeat(2000)}`, `${url}/${'é'.repeat(1900)}`]) {
      expect(readReferences(JSON.parse(JSON.stringify([{ ...reference, prices: [{ ...price, url: other }] }])))[0]?.prices, String(other)).toEqual([price]);
    }
    expect(readReferences(JSON.parse(JSON.stringify([{ ...reference, prices: [{ ...price, store: 'i1', url }] }])))[0]?.prices[0]).not.toHaveProperty('url');
  });
  it('drops what it cannot read, field by field, and copies nothing else', () => {
    for (const raw of ['null', '{}', '[null, 1, {"id":"x"}]']) expect(readReferences(JSON.parse(raw))).toEqual([]);
    const [reference] = selection, [price] = reference!.prices;
    for (const bad of [{ price: 0 }, { price: '1' }, { price: -1 }, { at: 'hier' }, { channel: 'store' }, { store: '' }, { area: undefined }, { catalogue: 1 }]) {
      expect(readReferences(JSON.parse(JSON.stringify([{ ...reference, prices: [{ ...price, ...bad }] }])))[0]?.prices, JSON.stringify(bad)).toEqual([]);
    }
    expect(JSON.stringify(readReferences(JSON.parse(JSON.stringify([{ ...reference, cookie: 'private' }, reference]))))).toBe(JSON.stringify(selection));
    const many = Array.from({ length: MAX_REFERENCES + 5 }, (_, i) => ({ ...reference, id: `auchan:C${i}` }));
    expect(readReferences(JSON.parse(JSON.stringify(many)))).toHaveLength(MAX_REFERENCES);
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
