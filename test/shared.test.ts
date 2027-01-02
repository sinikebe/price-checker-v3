import { describe, expect, it } from 'vitest';
import { MAX_ITEMS, addItem, addWord, choose, propose, removeItem, renameItem, setHolds, setNeed, setRules, setTaken } from '../public/app/items.js';
import type { Item } from '../public/app/items.js';
import { searchKey } from '../public/app/price-cache.js';
import type { Reference, SeenPrice } from '../public/app/selection.js';
import { MAX_PICKS, applied, appliedStores, changesOf, localStores, readChanges, readShared, readSharedStores, received, receivedStores, shareItems, shareStores } from '../public/app/shared.js';
import type { Change, Pick, Price, SharedItem } from '../public/app/shared.js';
import { storeId, type Store } from '../public/app/stores.js';

type List = readonly Item[];

const now = Date.parse('2026-12-25T15:00:00.000Z'), today = '2026-12-25T09:00:00.000Z', earlier = '2026-12-24T09:00:00.000Z', later = '2026-12-25T11:00:00.000Z';
const shop = (brand: string, key: string, more: Partial<Store> = {}): Store => ({ key, brand, channel: 'drive', name: `Magasin ${key}`, address: '1 rue Exemple 75001 Paris', distance_km: 2.5, services: ['Drive'],
  identification: 'store_id', searched_from: '12 rue de chez moi 75001 Paris', ...more });
/** Two stores that are shared, and one that this device looked at once and did not keep. */
const u = shop('coursesu', 'u1'), inter = shop('intermarche', 'i1'), other = shop('auchan', 'x9'), both = [u, inter];
const seen = (store: Store, value: number | null, at = today, more: Partial<SeenPrice> = {}): SeenPrice => ({ store: storeId(store), name: store.name, channel: store.channel, area: '', catalogue: false, price: value, unit: '', at, ...more });
const told = (store: Store, value: number | null, at = today, more: Partial<Price> = {}): Price => ({ store: storeId(store), price: value, unit: '', at, ...more });
const price = seen(u, 1.25);
const reference = (id: string, more: Partial<Reference> = {}): Reference => ({ id, name: `Produit ${id}`, brand: 'Exemple', quantity: '470 g', prices: [price], ...more });
const pick = (id: string, prices: Price[] = [], more: Partial<Pick> = {}): Pick => ({ id, name: `Produit ${id}`, brand: 'Exemple', quantity: '470 g', ...more, prices });
const list = (...names: string[]): List => names.reduce<List>((all, name, at) => addItem(all, `id-${at}`, name), []);
const one = (id: string, pos: number, name: string, more: Partial<SharedItem> = {}): SharedItem => ({ id, pos, name, words: [], need: null, rules: null, picks: null, taken: null, ...more });
/** What a device that has nothing makes of a shared list. */
const joined = (remote: SharedItem[], stores: Store[] = both): List => received([], { base: [], sent: [], remote, mine: false, stores, now });
const names = (items: List) => items.map(item => item.name);
/** What a device shares, and what it makes of what the server says, with the two stores and the clock of these tests. */
const share = (items: List, base: SharedItem[] = [], stores: Store[] = both) => shareItems(items, base, stores, now);
const merge = (items: List, base: SharedItem[], remote: SharedItem[], more: { sent?: Change[], mine?: boolean, stores?: Store[] } = {}) => received(items, { base, sent: [], remote, mine: false, stores: both, now, ...more });

/** What the server counts of an article: not what is asked of its products. */
const weigh = (one: object | undefined) => JSON.stringify({ ...one, rules: undefined }).length;

describe('what the local list shares', () => {
  it('shares names, words, quantity, what is taken, the products kept and their last price in the shared stores', () => {
    let items = list('Mayonnaise', 'Lait', 'Riz');
    items = addWord(items, 'id-0', 'mayo');
    items = setNeed(items, 'id-0', { amount: 2, unit: 'pack' });
    items = choose(items, 'id-0', [reference('ean:1', { holds: { g: 470 }, numbers: ['auchan:9'], prices: [seen(inter, null, later, { catalogue: true }), seen(u, 1.25, today, { url: 'https://www.coursesu.com/p/1', unit: '2,66 € / kg' }), seen(other, 9)] })]);
    items = setTaken(items, new Set(['id-1']), true, now);
    items = propose(items, 'id-2', [reference('ean:5')]);
    const shared = share(items);
    expect(shared).toEqual([
      { id: 'id-0', pos: 0, name: 'Mayonnaise', words: ['mayo'], need: { amount: 2, unit: 'pack' }, rules: null, taken: null, picks: { chosen: true, list: [{ id: 'ean:1', name: 'Produit ean:1', brand: 'Exemple', quantity: '470 g', holds: { g: 470 },
        // Sorted by store, whatever the order here.
        prices: [{ store: storeId(u), price: 1.25, unit: '2,66 € / kg', at: today, url: 'https://www.coursesu.com/p/1' }, { store: storeId(inter), price: null, unit: '', at: later, catalogue: true }] }] } },
      { id: 'id-1', pos: 1, name: 'Lait', words: [], need: null, rules: null, picks: null, taken: new Date(now).toISOString() },
      // What a device only proposes is shared too, and said so.
      { id: 'id-2', pos: 2, name: 'Riz', words: [], need: null, rules: null, taken: null, picks: { chosen: false, list: [pick('ean:5', [told(u, 1.25)])] } },
    ]);
    // Nothing of a store that is not shared, of the numbers of the retailers, of the names of the stores.
    expect(JSON.stringify(shared)).not.toMatch(/auchan|numbers|Magasin|channel|area/);
    // Without shared stores, no price leaves.
    expect(JSON.stringify(shareItems(items, [], [], now))).not.toMatch(/coursesu|intermarche/);
    expect(shareItems(items, [], [], now)[0]!.picks!.list[0]!.prices).toEqual([]);
  });
  it('shares ten products at most, a price per shared store, no price dated later than tomorrow, no address that is not the retailer\'s', () => {
    const many = choose(list('Riz'), 'id-0', Array.from({ length: 14 }, (_, at) => reference(`ean:${at}`)));
    expect(share(many)[0]!.picks!.list).toHaveLength(MAX_PICKS);
    const wrong = choose(list('Riz'), 'id-0', [reference('ean:1', { prices: [seen(u, 1, new Date(now + 2 * 86_400_000).toISOString()), seen(inter, 2, new Date(now + 80_000_000).toISOString(), { url: 'https://ailleurs.example/p' })] })]);
    expect(share(wrong)[0]!.picks!.list[0]!.prices).toEqual([told(inter, 2, new Date(now + 80_000_000).toISOString())]);
    // Twenty stores are shared: the prices of the others stay here.
    const stores = Array.from({ length: 25 }, (_, at) => shop('coursesu', `u${at}`));
    const everywhere = choose(list('Riz'), 'id-0', [reference('ean:1', { prices: stores.map(store => seen(store, 1)) })]);
    expect(shareItems(everywhere, [], stores, now)[0]!.picks!.list[0]!.prices).toHaveLength(20);
  });
  it('keeps what the server accepts: texts cut whole, and ten products of the longest texts still fit without their prices', () => {
    let long = choose(list('"'.repeat(80)), 'id-0', Array.from({ length: 10 }, (_, at) => reference(`ean:${at}`, { name: '"'.repeat(249) + '🍎', brand: '\\'.repeat(150), quantity: '"'.repeat(100), prices: [] })));
    for (let at = 0; at < 5; at++) long = addWord(long, 'id-0', '"'.repeat(99 - at));
    const [shared] = share(long);
    expect(weigh(shared)).toBeLessThanOrEqual(12_000);
    expect(shared!.picks!.list).toHaveLength(10);
    for (const each of shared!.picks!.list) { expect(each.name).toBe('"'.repeat(200)); expect(each.brand).toHaveLength(100); }
    // What was cut stays whole here when the same comes back.
    expect(merge(long, [], [shared!])).toBe(long);
  });
  it('keeps the place of a known article and puts new ones between their neighbours', () => {
    const base = [one('id-0', 10, 'Un'), one('id-1', 20, 'Deux')];
    const items: List = [...list('Un', 'Deux'), ...['x', 'y'].map(id => ({ id, name: `Fin ${id}`, words: [], references: [], chosen: false }))];
    const middle: List = [items[0]!, { id: 'm', name: 'Milieu', words: [], references: [], chosen: false }, { id: 'n', name: 'Milieu bis', words: [], references: [], chosen: false }, items[1]!];
    const first: List = [{ id: 'f', name: 'Avant', words: [], references: [], chosen: false }, ...items.slice(0, 2)];
    expect(shareItems(items, base).map(({ pos }) => pos)).toEqual([10, 20, 21, 22]);
    expect(shareItems(middle, base).map(({ pos }) => pos)).toEqual([10, 10 + 10 / 3, 10 + 20 / 3, 20]);
    expect(shareItems(first, base).map(({ pos }) => pos)).toEqual([9, 10, 20]);
    // Adding one changes no other: one `put`, nothing else.
    expect(changesOf(base, shareItems(middle, base)).map(change => change.op)).toEqual(['put', 'put']);
  });
});

describe('an article too long for the server', () => {
  // Ten products seen in twenty stores, with long addresses: more than 12 000 characters.
  const stores = Array.from({ length: 20 }, (_, at) => shop('coursesu', `magasin-${String(at).padStart(2, '0')}`));
  const at = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
  const wide = (from: number) => choose(list('Riz'), 'id-0', Array.from({ length: 10 }, (_, nth) => reference(`ean:${nth}`, {
    prices: stores.slice(from).map((store, where) => seen(store, 1 + nth, at(nth * 20 + where + from), { url: `https://www.coursesu.com/p/${'x'.repeat(60)}-${nth}-${where}` })) })));
  const all = wide(0), [shared] = shareItems(all, [], stores, now);
  const prices = (item: SharedItem) => item.picks!.list.flatMap(each => each.prices);
  it('leaves out its oldest prices, and keeps every product', () => {
    expect(weigh(shareItems(all, [], stores, now)[0])).toBeLessThanOrEqual(12_000);
    expect(shared!.picks!.list).toHaveLength(10);
    const kept = prices(shared!), left = all[0]!.references.flatMap(each => each.prices).filter(mine => !kept.some(other => other.store === mine.store && other.at === mine.at));
    expect(kept.length).toBeGreaterThan(20);
    expect(left.length).toBeGreaterThan(20);
    expect(Math.min(...kept.map(each => Date.parse(each.at)))).toBeGreaterThan(Math.max(...left.map(each => Date.parse(each.at))));
  });
  it('leaves out the same ones on a device that only knows what was shared, which sends nothing back', () => {
    const fresh = received([], { base: [], sent: [], remote: [shared!], mine: false, stores, now });
    expect(shareItems(fresh, [shared!], stores, now)).toEqual([shared]);
    // And the device that knows more is told nothing new by it.
    expect(received(all, { base: [shared!], sent: [], remote: [shared!], mine: false, stores, now })).toBe(all);
    expect(changesOf([shared!], shareItems(all, [shared!], stores, now))).toEqual([]);
  });
  it('makes two devices that know different old prices agree, whoever speaks last', () => {
    // One knows all the stores, the other only the last fifteen, and a later price of one product.
    let less = wide(5);
    less = less.map(item => ({ ...item, references: item.references.map((each, nth) => (nth === 3 ? { ...each, prices: each.prices.map((mine, where) => (where === 0 ? { ...mine, price: 9, at: new Date(now).toISOString() } : mine)) } : each)) }));
    let server = shareItems(all, [], stores, now), a = all, b = received([], { base: [], sent: [], remote: server, mine: false, stores, now });
    b = b.map(item => ({ ...item, references: less[0]!.references }));
    let exchanged = 0;
    for (let round = 0; round < 6; round++) {
      for (const who of ['b', 'a'] as const) {
        const mine = who === 'a' ? a : b, changes = changesOf(server, shareItems(mine, server, stores, now));
        if (changes.length) { exchanged++; server = applied(server, changes); }
        a = received(a, { base: server, sent: [], remote: server, mine: false, stores, now });
        b = received(b, { base: server, sent: [], remote: server, mine: false, stores, now });
      }
    }
    expect(exchanged).toBeLessThanOrEqual(2);
    expect(shareItems(a, server, stores, now)).toEqual(server);
    expect(shareItems(b, server, stores, now)).toEqual(server);
    expect(weigh(server[0])).toBeLessThanOrEqual(12_000);
    expect(prices(server[0]!).some(each => each.price === 9)).toBe(true);
  });
});

describe('the stores that are shared', () => {
  const home = shop('coursesu', 'u1', { distance_origin: { label: 'Besançon', precision: 'city' } });
  const delivery = shop('carrefour', 'c1', { channel: 'delivery', distance_km: null, identification: 'delivery_area', delivery_area: { city: 'Paris', postcode: '75001' } });
  it('never say where they were looked for from, nor how far that is', () => {
    const shared = shareStores([home, delivery]);
    expect(shared).toEqual([
      { brand: 'coursesu', channel: 'drive', key: 'u1', name: 'Magasin u1', address: '1 rue Exemple 75001 Paris', identification: 'store_id', area: null },
      { brand: 'carrefour', channel: 'delivery', key: 'c1', name: 'Magasin c1', address: '1 rue Exemple 75001 Paris', identification: 'delivery_area', area: { city: 'Paris', postcode: '75001' } },
    ]);
    expect(JSON.stringify(shared)).not.toMatch(/searched_from|distance|chez moi|Besançon|services|2\.5/);
    expect(shareStores(Array.from({ length: 30 }, (_, at) => shop('coursesu', `u${at}`)))).toHaveLength(20);
  });
  it('are read with the rules of this device: what it could not keep is left out', () => {
    const [first, second] = shareStores([home, delivery]);
    expect(readSharedStores([first, second, first, null, 'x', { ...first, key: 'u2', brand: 'inconnue' }, { ...first, key: 'u3', channel: 'avion' }, { ...first, key: '' }, { ...first, key: 'u4', area: { city: 'Paris', postcode: '75001' } },
      { ...second, key: 'c2', area: null }, { ...second, key: 'c3', area: { city: 'Paris', postcode: '7500' } }, { ...second, key: 'c4', channel: 'drive' }, { ...first, key: 'u5', searched_from: 'chez moi', distance_km: 3 }])).toEqual([first, second, { ...first, key: 'u5' }]);
    for (const nothing of [null, undefined, {}, 'x']) expect(readSharedStores(nothing)).toEqual([]);
    expect(readSharedStores(Array.from({ length: 30 }, (_, at) => ({ ...first, key: `u${at}` })))).toHaveLength(20);
  });
  it('become stores of this device, which keeps what it alone knows of those it had', () => {
    const shared = shareStores([home, delivery]);
    const made = localStores(shared, [home]);
    expect(made[0]).toBe(home);
    expect(made[1]).toEqual({ key: 'c1', brand: 'carrefour', channel: 'delivery', name: 'Magasin c1', address: '1 rue Exemple 75001 Paris', distance_km: null, services: [], identification: 'delivery_area', searched_from: '',
      delivery_area: { city: 'Paris', postcode: '75001' } });
    expect(shareStores(made)).toEqual(shared);
    // The same store under another name is the one that the others have.
    expect(localStores([{ ...shared[0]!, name: 'U Express' }], [home])[0]).toMatchObject({ name: 'U Express', searched_from: '', distance_km: null });
  });
  it('follow the last change, as a whole and in its order; those changed here that the server does not know stay', () => {
    const base = shareStores([u, inter]), mine = [u, inter];
    expect(receivedStores(mine, { base, sent: [], remote: structuredClone(base), mine: false })).toBe(mine);
    const swapped = shareStores([inter, u, delivery]);
    expect(receivedStores(mine, { base, sent: [], remote: swapped, mine: false }).map(storeId)).toEqual([inter, u, delivery].map(storeId));
    expect(receivedStores(mine, { base, sent: [], remote: swapped, mine: false })[0]).toBe(inter);
    // Changed here: it stays, and is what is sent next.
    const changed = [u];
    expect(receivedStores(changed, { base, sent: [], remote: swapped, mine: false })).toBe(changed);
    // On its way: it stays whoever speaks first, and what came after its answer is followed.
    const sent: Change[] = [{ op: 'stores', stores: shareStores(changed) }];
    expect(appliedStores(base, sent)).toEqual(shareStores(changed));
    expect(receivedStores(changed, { base, sent, remote: swapped, mine: false })).toBe(changed);
    expect(receivedStores(changed, { base, sent, remote: shareStores(changed), mine: true })).toBe(changed);
    expect(receivedStores(changed, { base, sent, remote: swapped, mine: true }).map(storeId)).toEqual([inter, u, delivery].map(storeId));
    // Back to the former ones while it was on its way: still what this device wants.
    expect(receivedStores(mine, { base, sent, remote: shareStores(changed), mine: true })).toBe(mine);
    expect(receivedStores(mine, { base, sent, remote: shareStores(changed), mine: false })).toBe(mine);
  });
  it('are those of a device that has some when the list never had any; a list that somebody emptied stays without', () => {
    const mine = [u, inter];
    // Nothing was ever said of stores: those of this device differ from what the server said, and are sent.
    expect(receivedStores(mine, { base: [], sent: [], remote: [], mine: false })).toBe(mine);
    // The list had them, and has none any more: somebody took them away.
    expect(receivedStores(mine, { base: shareStores(mine), sent: [], remote: [], mine: false })).toEqual([]);
    const none: Store[] = [];
    expect(receivedStores(none, { base: [], sent: [], remote: [], mine: false })).toBe(none);
    expect(receivedStores(none, { base: [], sent: [], remote: shareStores(mine), mine: false }).map(storeId)).toEqual(mine.map(storeId));
    // Emptied here, not known by the server yet: they stay empty.
    expect(receivedStores(none, { base: shareStores(mine), sent: [], remote: shareStores(mine), mine: false })).toBe(none);
    // What this device has beyond the twenty that are shared stays here.
    const many = Array.from({ length: 25 }, (_, at) => shop('coursesu', `u${at}`));
    expect(receivedStores(many, { base: [], sent: [], remote: shareStores(many), mine: false })).toBe(many);
  });
});

describe('changes between two states', () => {
  const base = [one('a', 0, 'Lait'), one('b', 1, 'Pain', { words: ['baguette'] }), one('c', 2, 'Riz')];
  it('names only what differs, removals first, and nothing when nothing does', () => {
    const next = [one('a', 0, 'Lait entier', { taken: today }), base[1]!, one('d', 3, 'Sel')];
    const changes = changesOf(base, next);
    expect(changes).toEqual([{ op: 'del', id: 'c' }, { op: 'set', id: 'a', fields: { name: 'Lait entier', taken: today } }, { op: 'put', item: next[2] }]);
    expect(applied(base, changes)).toEqual(next);
    expect(changesOf(base, structuredClone(base))).toEqual([]);
    expect(changesOf(next, base).length).toBe(3);
    expect(applied(next, changesOf(next, base))).toEqual(base);
  });
  it('applies them as the server does: a set for an article that is gone does nothing, the list stays sorted', () => {
    expect(applied(base, [{ op: 'set', id: 'zz', fields: { name: 'Fantôme' } }])).toEqual(base);
    expect(applied(base, [{ op: 'put', item: one('z', 0.5, 'Entre') }]).map(({ id }) => id)).toEqual(['a', 'z', 'b', 'c']);
    expect(applied(base, [{ op: 'put', item: one('0', 1, 'Même place') }]).map(({ id }) => id)).toEqual(['a', '0', 'b', 'c']);
  });
});

describe('what comes from outside', () => {
  it('leaves out what is unreadable, article by article and field by field', () => {
    const read = readShared([
      one('b', 2, '  Pain   complet '), null, 'x', { id: 'no-pos', name: 'Riz' }, one('', 1, 'Sans id'), one('b', 3, 'Deux fois'), one('n', NaN, 'Riz'), one('s', 1, 'a'),
      one('x'.repeat(61), 1, 'Trop long'), one('l', 1, 'é'.repeat(81)),
      { ...one('a', 1, 'Lait'), words: ['entier', 'ENTIER', 3, 'x', 'bio'], need: { amount: 0, unit: 'pack' }, taken: 'hier',
        picks: { chosen: 'oui', list: [{ id: 'ean:1', name: 'Produit', brand: '', quantity: '', holds: { g: 470, ml: -1, kg: 3 }, prices: [
          told(inter, 2, today, { url: 'https://www.intermarche.com/p/1', catalogue: true }), told(u, 1, earlier), told(u, 3, later), told(u, 2, today), { ...told(u, 1), store: '' }, { ...told(u, 1), at: 'hier' }, { ...told(u, 1), price: -1 },
          { ...told(u, 1), price: '1' }, told(inter, 5, new Date(now + 2 * 86_400_000).toISOString()), told(inter, 1, earlier, { url: 'https://ailleurs.example/' }), { ...told(u, 1), unit: 3 }, null] },
          { id: 'ean:1', name: 'Deux fois', brand: '', quantity: '', prices: [] }, { id: 'ean:2', name: '', brand: '', quantity: '', prices: [] }, { id: 'ean:3', name: 'Sans marque' }, { id: 'ean:4', name: 'Sans prix', brand: '', quantity: '' }] }, extra: 1 },
      { ...one('c', 3, 'Sel'), picks: { chosen: true, list: [] }, need: { amount: 3, unit: 'g' }, taken: today },
      { ...one('d', 4, 'Riz'), picks: { chosen: true, list: [pick('ean:9')] } },
    ], now);
    expect(read).toEqual([
      // The latest price of each store, sorted by store; a choice is only one that says `true`.
      one('a', 1, 'Lait', { words: ['entier', 'bio'], picks: { chosen: false, list: [{ id: 'ean:1', name: 'Produit', brand: '', quantity: '', holds: { g: 470 },
        prices: [told(u, 3, later), told(inter, 2, today, { url: 'https://www.intermarche.com/p/1', catalogue: true })] }, { id: 'ean:4', name: 'Sans prix', brand: '', quantity: '', prices: [] }] } }),
      one('b', 2, 'Pain complet'),
      one('c', 3, 'Sel', { need: { amount: 3, unit: 'g' }, taken: today }),
      one('d', 4, 'Riz', { picks: { chosen: true, list: [pick('ean:9')] } }),
    ]);
    for (const nothing of [null, undefined, {}, 'liste', 3]) expect(readShared(nothing, now)).toEqual([]);
  });
  it('takes a tick older than a week, or later than tomorrow, as none', () => {
    const at = (days: number) => new Date(now + days * 86_400_000).toISOString();
    const read = readShared([one('a', 0, 'Vieux', { taken: at(-8) }), one('b', 1, 'Futur', { taken: at(2) }), one('c', 2, 'Hier', { taken: at(-1) }), one('d', 3, 'Avance', { taken: at(0.5) })], now);
    expect(read.map(({ taken }) => !!taken)).toEqual([false, false, true, true]);
  });
  it('keeps a hundred articles at most, and two of one name for `received` to settle', () => {
    expect(readShared(Array.from({ length: 130 }, (_, at) => one(`i${at}`, at, `Article ${at}`)), now)).toHaveLength(MAX_ITEMS);
    expect(readShared([one('a', 0, 'Lait'), one('b', 1, 'lait')], now)).toHaveLength(2);
  });
  it('reads back the changes it kept, with the same rules', () => {
    const changes: Change[] = [{ op: 'del', id: 'a' }, { op: 'put', item: one('b', 1, 'Pain') }, { op: 'set', id: 'c', fields: { taken: today, words: ['mie'] } }, { op: 'set', id: 'd', fields: { name: 'Sel fin', need: null } },
      { op: 'stores', stores: shareStores(both) }, { op: 'set', id: 'e', fields: { picks: { chosen: false, list: [pick('ean:1', [told(u, 1)], { holds: { piece: 6 } })] } } }];
    expect(readChanges(JSON.parse(JSON.stringify(changes)), now)).toEqual(changes);
    expect(readChanges([{ op: 'put', item: { id: 'x' } }, { op: 'set', id: 'c', fields: { name: 'a' } }, { op: 'del' }, { op: 'boom', id: 'a' }, 3, null], now)).toEqual([]);
    expect(readChanges('x', now)).toEqual([]);
  });
});

describe('the local list after the server said what the shared one is', () => {
  const base = [one('a', 0, 'Lait'), one('b', 1, 'Pain'), one('c', 2, 'Riz')];
  const local = joined(base);

  it('makes the list of a device that had nothing, in the order of the server', () => {
    const delivery = shop('carrefour', 'c1', { channel: 'delivery', distance_km: null, identification: 'delivery_area', delivery_area: { city: 'Paris', postcode: '75001' } });
    const remote = [one('b', 1, 'Pain', { need: { amount: 2, unit: 'pack' }, taken: today, picks: { chosen: false, list: [pick('ean:7', [told(delivery, null, today, { catalogue: true, area: '75001 Paris' })])] } }),
      one('a', 5, 'Lait', { picks: { chosen: true, list: [pick('ean:1', [told(u, 1.1, today, { unit: '1,10 € / L', url: 'https://www.coursesu.com/p/1' }), told(other, 5)], { name: 'Lait 1 L', quantity: '1 L', holds: { ml: 1000 } })] } })];
    // The prices come with the name of the store as this device has it; one of a store that is not shared is not taken.
    expect(joined(remote, [u, delivery])).toEqual([
      { id: 'b', name: 'Pain', words: [], need: { amount: 2, unit: 'pack' }, chosen: false, taken: today, references: [{ id: 'ean:7', name: 'Produit ean:7', brand: 'Exemple', quantity: '470 g',
        prices: [{ store: storeId(delivery), name: 'Magasin c1', channel: 'delivery', area: '75001 Paris', catalogue: true, price: null, unit: '', at: today }] }] },
      { id: 'a', name: 'Lait', words: [], chosen: true, references: [{ id: 'ean:1', name: 'Lait 1 L', brand: 'Exemple', quantity: '1 L', holds: { ml: 1000 },
        prices: [{ store: storeId(u), name: 'Magasin u1', channel: 'drive', area: '', catalogue: false, price: 1.1, unit: '1,10 € / L', url: 'https://www.coursesu.com/p/1', at: today }] }] },
    ]);
    const mine = joined(remote, [u, delivery]), cleaned = shareItems(mine, remote, [u, delivery], now);
    expect(cleaned[1]!.picks!.list[0]!.prices).toEqual([remote[1]!.picks!.list[0]!.prices[0]]);
    expect(cleaned[0]).toEqual(remote[0]);
  });
  it('never gives a price of one delivery area to another', () => {
    // One name stands for every area of a retailer. This device delivered to Paris, and now to Lyon.
    const to = (city: string, postcode: string) => shop('carrefour', 'c1', { channel: 'delivery', distance_km: null, identification: 'delivery_area', delivery_area: { city, postcode } });
    const paris = to('Paris', '75001'), lyon = to('Lyon', '69001'), later = '2026-12-25T10:00:00.000Z', milk = one('a', 0, 'Lait');
    expect(storeId(paris)).toBe(storeId(lyon));
    const listOf = (...prices: SeenPrice[]) => choose(joined([milk]), 'a', [reference('ean:1', { prices })]);
    const former = listOf(seen(paris, 2.5, later, { area: '75001 Paris' })), pricesOf = (items: readonly { references: readonly { prices: readonly unknown[] }[] }[]) => items[0]!.references[0]!.prices;
    // It does not leave, but stays here for what it is.
    const shared = shareItems(former, [milk], [lyon], now);
    expect(shared[0]!.picks!.list[0]!.prices).toEqual([]);
    expect(received(former, { base: [milk], sent: [], remote: shared, mine: false, stores: [lyon], now })).toEqual(former);
    // Another device says it, before it heard of the change, or without saying for where: nobody takes it.
    for (const more of [{ area: '75001 Paris' }, {}]) {
      const remote = readShared([one('a', 0, 'Lait', { picks: { chosen: true, list: [pick('ean:1', [told(paris, 2.5, later, more)])] } })], now);
      expect(pricesOf(received([], { base: [], sent: [], remote, mine: false, stores: [lyon], now }))).toEqual([]);
    }
    // An earlier price of Lyon counts, and takes the place of the one that is of no use here.
    const right = readShared([one('a', 0, 'Lait', { picks: { chosen: true, list: [pick('ean:1', [told(lyon, 3, today, { area: '69001 Lyon' })])] } })], now);
    const after = received(former, { base: [milk], sent: [], remote: right, mine: false, stores: [lyon], now });
    expect(pricesOf(after)).toEqual([seen(lyon, 3, today, { area: '69001 Lyon' })]);
    expect(shareItems(after, right, [lyon], now)).toEqual(right);
  });
  it('returns the same array when the server says what is here already', () => {
    expect(received(local, { base, sent: [], remote: structuredClone(base), mine: false })).toBe(local);
    const priced = choose(local, 'a', [reference('ean:1')]);
    const remote = shareItems(priced, base);
    expect(received(priced, { base, sent: [], remote, mine: false })).toBe(priced);
    expect(received(priced, { base, sent: changesOf(base, remote), remote, mine: true })).toBe(priced);
  });
  it('follows the server field by field, and keeps what changed here that it does not know', () => {
    const mine = setNeed(renameItem(local, 'a', 'Lait entier'), 'b', { amount: 3, unit: 'pack' });
    const remote = [one('a', 0, 'Lait', { taken: today }), one('b', 1, 'Pain de mie', { need: { amount: 9, unit: 'pack' } }), one('c', 2, 'Riz rond')];
    const merged = received(mine, { base, sent: [], remote, mine: false });
    expect(merged).toEqual([
      { id: 'a', name: 'Lait entier', words: [], references: [], chosen: false, taken: today },
      { id: 'b', name: 'Pain de mie', words: [], need: { amount: 3, unit: 'pack' }, references: [], chosen: false },
      { id: 'c', name: 'Riz rond', words: [], references: [], chosen: false },
    ]);
    // Only what the server does not know is still to send.
    expect(changesOf(remote, shareItems(merged, remote))).toEqual([{ op: 'set', id: 'a', fields: { name: 'Lait entier' } }, { op: 'set', id: 'b', fields: { need: { amount: 3, unit: 'pack' } } }]);
  });
  it('shares what is asked of the products, which is set and taken away like the rest', () => {
    const rules = { banned: ['caille'], most: { sugar: 5 }, sort: ['score' as const, 'price' as const] }, mine = setRules(local, 'a', rules), remote = shareItems(mine, base);
    expect(changesOf(base, remote)).toEqual([{ op: 'set', id: 'a', fields: { rules } }]);
    expect(received(local, { base, sent: [], remote, mine: false })).toEqual(mine);
    expect(received(mine, { base: remote, sent: [], remote: base, mine: false })).toEqual(local);
    expect(readShared(JSON.parse(JSON.stringify(remote)))).toEqual(remote);
    // A server or a page of before says nothing of it, or something that is not known yet.
    const { rules: _, ...former } = remote[0]!;
    expect(readShared([former, { ...remote[1]!, rules: { later: true, made: ['later'] } }]).map(item => item.rules)).toEqual([null, null]);
  });
  it('lets each product keep the stores it is proposed for, in an order of the visitor\'s own', () => {
    const rules = { sort: ['score' as const] }, start = propose(setRules(list('Yaourt'), 'id-0', rules), 'id-0', [reference('ean:1', { prices: [seen(u, 1), seen(inter, 1)] }), reference('ean:2', { prices: [] })]);
    const first = share(start), other = merge([], [], first);
    // A later search finds a better one in the second store.
    const searched = propose(start, 'id-0', [reference('ean:1', { prices: [seen(u, 1)] }), reference('ean:2', { prices: [seen(inter, 3, later)] })]), sent = changesOf(first, share(searched, first)), remote = applied(first, sent);
    const there = merge(other, first, remote);
    expect(there[0]!.references.map(each => each.prices.map(({ store }) => store))).toEqual([[storeId(u)], [storeId(inter)]]);
    expect(changesOf(remote, share(there, remote))).toEqual([]);
    // Something else is heard before it is sent: it stays.
    const moved = applied(first, [{ op: 'set', id: 'id-0', fields: { taken: today } }]);
    expect(merge(searched, first, moved)[0]!.references).toEqual(searched[0]!.references);
    // A store taken out at the same time is no change of this device's own.
    expect(merge(other, first, remote, { stores: [u] })[0]!.references.map(each => each.prices.filter(mine => mine.store === storeId(u)).length)).toEqual([1, 0]);
    const better = propose(start, 'id-0', [reference('ean:3', { prices: [seen(u, 3, later)] })]), found = applied(first, changesOf(first, share(better, first, [u])));
    expect(merge(other, first, found, { stores: [u] })[0]!.references.map(each => each.id)).toEqual(['ean:3']);
    // What was ticked is followed in every store.
    const ticked = choose(start, 'id-0', start[0]!.references), known = share(ticked);
    expect(merge(ticked, known, applied(known, changesOf(known, share(choose(ticked, 'id-0', searched[0]!.references), known))))[0]!.references[0]!.prices).toHaveLength(2);
  });
  it('leaves out the same prices whatever is asked of the products, as a page that does not know of it', () => {
    const stores = Array.from({ length: 12 }, (_, at) => shop('coursesu', `u${at}`)), items = choose(list('Riz'), 'id-0', Array.from({ length: 10 }, (_, at) => reference(`ean:${at}`, { prices: stores.map(store => seen(store, 1)) })));
    const [plain] = share(items, [], stores), [asked] = share(setRules(items, 'id-0', { unnamed: true, banned: ['caille', 'oie'], sort: ['price'] }), [], stores);
    expect(plain!.picks!.list.reduce((sum, each) => sum + each.prices.length, 0)).toBeLessThan(120);
    expect(asked!.picks).toEqual(plain!.picks);
  });
  it('lets a removal win over a change, from either side', () => {
    const renamed = renameItem(local, 'b', 'Pain complet');
    expect(names(received(renamed, { base, sent: [], remote: [base[0]!, base[2]!], mine: false }))).toEqual(['Lait', 'Riz']);
    const removed = removeItem(local, 'b');
    const kept = received(removed, { base, sent: [], remote: [base[0]!, one('b', 1, 'Pain complet'), base[2]!], mine: false });
    expect(kept).toBe(removed);
    expect(changesOf(base, shareItems(kept, base))).toEqual([{ op: 'del', id: 'b' }]);
  });
  it('adds what the others added, and keeps what was added here', () => {
    const mine = addItem(local, 'n', 'Sel');
    const merged = received(mine, { base, sent: [], remote: [...base, one('z', 1.5, 'Beurre')], mine: false });
    expect(names(merged)).toEqual(['Lait', 'Pain', 'Beurre', 'Riz', 'Sel']);
    expect(merged[4]).toBe(mine[3]);
  });

  describe('while a change is on its way', () => {
    const sentItems = renameItem(local, 'a', 'Lait entier'), sent = changesOf(base, shareItems(sentItems, base));
    const answer = applied(base, sent);
    it('forgets nothing when the answer comes', () => {
      expect(received(sentItems, { base, sent, remote: answer, mine: true })).toBe(sentItems);
      expect(changesOf(answer, shareItems(sentItems, answer))).toEqual([]);
    });
    it('keeps a change made meanwhile, and sends it next', () => {
      const later = setNeed(renameItem(sentItems, 'a', 'Lait bio'), 'c', { amount: 1, unit: 'pack' });
      const merged = received(later, { base, sent, remote: answer, mine: true });
      expect(merged).toBe(later);
      expect(changesOf(answer, shareItems(merged, answer))).toEqual([{ op: 'set', id: 'a', fields: { name: 'Lait bio' } }, { op: 'set', id: 'c', fields: { need: { amount: 1, unit: 'pack' } } }]);
    });
    it('keeps one that goes back to the former value, whoever speaks first', () => {
      const back = renameItem(sentItems, 'a', 'Lait');
      expect(changesOf(base, shareItems(back, base))).toEqual([]);
      // The answer: the server has what was sent, the device wants the former name again.
      const merged = received(back, { base, sent, remote: answer, mine: true });
      expect(names(merged)).toEqual(['Lait', 'Pain', 'Riz']);
      expect(changesOf(answer, shareItems(merged, answer))).toEqual([{ op: 'set', id: 'a', fields: { name: 'Lait' } }]);
      // The connection was lost and the server applied it: the whole list comes instead of the answer.
      expect(names(received(back, { base, sent, remote: answer, mine: false }))).toEqual(['Lait', 'Pain', 'Riz']);
      // Without knowing what was sent, the former name would be lost to what the server has.
      expect(names(received(back, { base, sent: [], remote: answer, mine: false }))).toEqual(['Lait entier', 'Pain', 'Riz']);
      // Somebody else spoke before the answer: still the former name, and still to send once the answer comes.
      const other = [one('a', 0, 'Lait', { taken: today }), base[1]!, base[2]!];
      const first = received(back, { base, sent, remote: other, mine: false });
      expect(first[0]).toMatchObject({ name: 'Lait', taken: today });
      const then = applied(other, sent);
      const second = received(first, { base: other, sent, remote: then, mine: true });
      expect(changesOf(then, shareItems(second, then))).toEqual([{ op: 'set', id: 'a', fields: { name: 'Lait' } }]);
    });
    it('keeps what is on its way when somebody else speaks first', () => {
      const other = [base[0]!, one('b', 1, 'Pain', { taken: today }), base[2]!];
      const merged = received(sentItems, { base, sent, remote: other, mine: false });
      expect(merged[0]!.name).toBe('Lait entier');
      expect(merged[1]!.taken).toBe(today);
    });
    it('keeps a new article that the server did not answer for, and one put back after its removal was sent', () => {
      const added = addItem(local, 'n', 'Sel'), put = changesOf(base, shareItems(added, base));
      expect(names(received(added, { base, sent: put, remote: base, mine: false }))).toEqual(['Lait', 'Pain', 'Riz', 'Sel']);
      const del: Change[] = [{ op: 'del', id: 'b' }];
      // Removed, sent, put back; the server removed it.
      expect(names(received(local, { base, sent: del, remote: [base[0]!, base[2]!], mine: false }))).toEqual(['Lait', 'Pain', 'Riz']);
      expect(names(received(local, { base, sent: del, remote: [base[0]!, base[2]!], mine: true }))).toEqual(['Lait', 'Pain', 'Riz']);
      // Removed here after it was sent as new: it stays removed when the server has it.
      expect(names(received(local, { base, sent: put, remote: applied(base, put), mine: true }))).toEqual(['Lait', 'Pain', 'Riz']);
      expect(names(received(local, { base, sent: put, remote: applied(base, put), mine: false }))).toEqual(['Lait', 'Pain', 'Riz']);
    });
    it('removes what somebody removed after the answer was on its way', () => {
      expect(names(received(sentItems, { base, sent, remote: [base[1]!, base[2]!], mine: true }))).toEqual(['Pain', 'Riz']);
      expect(names(received(sentItems, { base, sent, remote: [base[1]!, base[2]!], mine: false }))).toEqual(['Pain', 'Riz']);
    });
  });

  it('keeps one of two articles of one name, the first by pos then id, and removes the other for everybody', () => {
    const mine = addItem(local, 'n', 'Sel');
    const remote = [...base, one('z', 1.5, 'sel'), one('y', 1.5, 'SEL')];
    const merged = received(mine, { base, sent: [], remote, mine: false });
    expect(merged.map(({ id }) => id)).toEqual(['a', 'b', 'y', 'c']);
    expect(changesOf(remote, shareItems(merged, remote))).toEqual([{ op: 'del', id: 'z' }]);
    // Every device keeps the same one.
    const theirs = received(local, { base, sent: [], remote, mine: false });
    expect(changesOf(remote, shareItems(theirs, remote))).toEqual([{ op: 'del', id: 'z' }]);
  });
  it('lets go first of what the server does not have yet when there are more than a hundred', () => {
    const big = Array.from({ length: 95 }, (_, at) => one(`s${at}`, at, `Article ${at}`));
    let mine = joined(big);
    for (let at = 0; at < 5; at++) mine = addItem(mine, `m${at}`, `Le mien ${at}`);
    const remote = [...big, ...Array.from({ length: 5 }, (_, at) => one(`o${at}`, 95 + at, `Le leur ${at}`))];
    const merged = received(mine, { base: big, sent: [], remote, mine: false });
    expect(merged).toHaveLength(MAX_ITEMS);
    expect(merged.filter(({ id }) => id.startsWith('o'))).toHaveLength(5);
    expect(merged.filter(({ id }) => id.startsWith('m'))).toHaveLength(0);
    expect(changesOf(remote, shareItems(merged, remote))).toEqual([]);
  });

  describe('what stays on the device', () => {
    let priced = choose(local, 'a', [reference('ean:1', { numbers: ['auchan:9'], prices: [price, seen(other, 7)] }), reference('ean:2')]);
    priced = setHolds(priced, 'a', 'ean:1', 'g', 470);
    const proposed = propose(priced, 'b', [reference('ean:7', { prices: [price, seen(other, 3)] })]);
    const shared = share(proposed, base);
    it('survives a change of anything else', () => {
      const remote = shared.map(item => ({ ...item, name: item.id === 'c' ? 'Riz rond' : item.name, taken: today, need: { amount: 2, unit: 'pack' as const } }));
      const merged = merge(proposed, shared, remote);
      expect(merged[0]!.references).toBe(proposed[0]!.references);
      expect(merged[0]!.references[0]).toMatchObject({ holds: { g: 470 }, numbers: ['auchan:9'], prices: [price, seen(other, 7)] });
      expect(merged[1]!.references).toBe(proposed[1]!.references);
      expect(merged[1]!.chosen).toBe(false);
    });
    it('survives other products chosen or proposed elsewhere, for the products that stay', () => {
      const remote = shared.map(item => (item.id === 'a' ? { ...item, picks: { chosen: true, list: [item.picks!.list[1]!, pick('ean:3', [], { name: 'Autre' }), item.picks!.list[0]!] } }
        : item.id === 'b' ? { ...item, picks: { chosen: true, list: item.picks!.list } } : item));
      const merged = merge(proposed, shared, remote);
      expect(merged[0]!.references).toEqual([proposed[0]!.references[1], { id: 'ean:3', name: 'Autre', brand: 'Exemple', quantity: '470 g', prices: [] }, proposed[0]!.references[0]]);
      expect(merged[0]!.references[2]).toBe(proposed[0]!.references[0]);
      // A proposal that somebody chose is a choice here too, with the prices that this device had.
      expect(merged[1]).toMatchObject({ chosen: true, references: proposed[1]!.references });
      expect(share(merged, remote)).toEqual(remote);
    });
    it('follows what the others said a package holds, and a choice that they undid', () => {
      const remote = shared.map(item => (item.id === 'a' ? { ...item, picks: { chosen: true, list: [{ ...item.picks!.list[0]!, holds: { ml: 500 } }, { ...item.picks!.list[1]!, holds: { piece: 6 } }] } } : item.id === 'b' ? { ...item, picks: null } : item));
      const merged = merge(proposed, shared, remote);
      expect(merged[0]!.references.map(each => each.holds)).toEqual([{ ml: 500 }, { piece: 6 }]);
      expect(merged[0]!.references[0]).toMatchObject({ numbers: ['auchan:9'], prices: [price, seen(other, 7)] });
      expect(merged[1]).toMatchObject({ references: [], chosen: false });
      const none = merge(merged, remote, remote.map(item => (item.id === 'a' ? { ...item, picks: { chosen: true, list: item.picks!.list.map(({ holds: _, ...each }) => each) } } : item)));
      expect(none[0]!.references.map(each => each.holds)).toEqual([undefined, undefined]);
    });
    it('is not sent again by a price read here in a store that is not shared', () => {
      const read = proposed.map(item => ({ ...item, references: item.references.map(each => ({ ...each, prices: [...each.prices.filter(mine => mine.store !== storeId(other)), seen(other, 2, later)] })) }));
      expect(changesOf(shared, share(read, shared))).toEqual([]);
    });
  });

  describe('the prices of the shared stores', () => {
    const mine = choose(local, 'a', [reference('ean:1', { numbers: ['auchan:9'], prices: [seen(u, 1.25, today), seen(other, 7)] }), reference('ean:2', { prices: [] })]);
    const shared = share(mine, base);
    const with1 = (prices: Price[], from = shared) => from.map(item => (item.id === 'a' ? { ...item, picks: { chosen: true, list: [{ ...item.picks!.list[0]!, prices }, item.picks!.list[1]!] } } : item));
    it('take the later one of each store from either side, written with the name of the store here', () => {
      const remote = with1([told(u, 1.4, later, { unit: '3 € / kg' }), told(inter, null, earlier, { catalogue: true })]);
      const merged = merge(mine, shared, remote);
      expect(merged[0]!.references[0]).toEqual({ ...mine[0]!.references[0], prices: [seen(u, 1.4, later, { unit: '3 € / kg' }), seen(other, 7), seen(inter, null, earlier, { catalogue: true, name: 'Magasin i1' })] });
      expect(merged[0]!.references[1]).toBe(mine[0]!.references[1]);
      expect(changesOf(remote, share(merged, remote))).toEqual([]);
      // An older one tells nothing: the list is the same, and the later price is told to the others.
      const old = with1([told(u, 1, earlier)]);
      expect(merge(mine, shared, old)).toBe(mine);
      expect(changesOf(old, share(mine, old))).toEqual([{ op: 'set', id: 'a', fields: { picks: shared[0]!.picks } }]);
    });
    it('take the same one on every device when two were read at the same moment', () => {
      const cheap = with1([told(u, 1.1, today)]), dear = with1([told(u, 1.5, today)]);
      const left = merge(merge(mine, shared, cheap), cheap, dear), right = merge(merge(mine, shared, dear), dear, cheap);
      expect(share(left, base)).toEqual(share(right, base));
      expect(left[0]!.references[0]!.prices[0]!.price).toBe(right[0]!.references[0]!.prices[0]!.price);
    });
    it('are kept when this device changes the products at the same time, and when it follows those of the others', () => {
      // Chosen here: another order. Meanwhile the others saw a price.
      const swapped = choose(mine, 'a', [mine[0]!.references[1]!, mine[0]!.references[0]!]);
      const remote = with1([told(u, 1.25, today), told(inter, 2, later)]);
      const merged = merge(swapped, shared, remote);
      expect(merged[0]!.references.map(each => each.id)).toEqual(['ean:2', 'ean:1']);
      expect(merged[0]!.references[1]!.prices).toEqual([seen(u, 1.25, today), seen(other, 7), seen(inter, 2, later)]);
      // Chosen there: one product less. The price that this device saw later stays, and is told.
      const seenLater = mine.map(item => (item.id === 'a' ? { ...item, references: [{ ...item.references[0]!, prices: [seen(u, 1.6, later)] }, item.references[1]!] } : item));
      const fewer = shared.map(item => (item.id === 'a' ? { ...item, picks: { chosen: true, list: [item.picks!.list[0]!] } } : item));
      const followed = merge(seenLater, shared, fewer);
      expect(followed[0]!.references).toEqual([seenLater[0]!.references[0]]);
      expect(changesOf(fewer, share(followed, fewer))).toEqual([{ op: 'set', id: 'a', fields: { picks: { chosen: true, list: [pick('ean:1', [told(u, 1.6, later)])] } } }]);
    });
    it('are not those of another product that the retailer gives the same number', () => {
      const id = 'coursesu:02000000000008', roast = choose(local, 'a', [reference(id, { name: 'Rôti', prices: [seen(u, 9, later)] })]), from = share(roast, base);
      // Somebody ticked the other product: nothing of the one that stood here goes with it.
      const tart = from.map(item => (item.id === 'a' ? { ...item, picks: { chosen: true, list: [pick(id, [told(inter, 1)], { name: 'Tarte' })] } } : item));
      expect(merge(roast, from, tart)[0]!.references).toMatchObject([{ name: 'Tarte', prices: [{ store: storeId(inter), price: 1 }] }]);
      expect(merge(roast, from, tart)[0]!.references[0]!.prices).toHaveLength(1);
    });
    it('leave out those of a store that is not shared any more, for everybody', () => {
      const remote = with1([told(u, 1.25, today), told(inter, 2, later)]);
      const merged = merge(mine, shared, remote, { stores: [u] });
      expect(merged[0]!.references[0]!.prices.map(each => each.store)).toEqual([storeId(u), storeId(other)]);
      expect(changesOf(remote, shareItems(merged, remote, [u], now))).toEqual([{ op: 'set', id: 'a', fields: { picks: shared[0]!.picks } }]);
    });
  });

  describe('a device that proposes while somebody chooses', () => {
    const proposal = (ids: string[], chosen = false) => ({ chosen, list: ids.map(id => pick(id, [told(u, 1.25)])) });
    const withPicks = (picks: SharedItem['picks'], from = base) => from.map(item => (item.id === 'a' ? { ...item, picks } : item));
    const mine = propose(local, 'a', [reference('ean:1'), reference('ean:2')]);
    it('lets the choice stay, and proposes nothing over it', () => {
      const chosen = withPicks(proposal(['ean:9'], true));
      const merged = merge(mine, base, chosen);
      expect(merged[0]).toMatchObject({ chosen: true, references: [{ id: 'ean:9' }] });
      expect(changesOf(chosen, share(merged, chosen))).toEqual([]);
    });
    it('gives the choice back when its proposal reached the server after it', () => {
      // The proposal is on its way; the server takes the choice of another device, then the proposal over it.
      const sent = changesOf(base, share(mine, base)), chosen = withPicks(proposal(['ean:9'], true));
      const first = merge(mine, base, chosen, { sent });
      expect(first[0]).toMatchObject({ chosen: true, references: [{ id: 'ean:9' }] });
      const answer = applied(chosen, sent);
      expect(answer[0]!.picks!.chosen).toBe(false);
      const second = merge(first, chosen, answer, { sent, mine: true });
      expect(second[0]).toMatchObject({ chosen: true, references: [{ id: 'ean:9' }] });
      expect(changesOf(answer, share(second, answer))).toEqual([{ op: 'set', id: 'a', fields: { picks: proposal(['ean:9'], true) } }]);
      // The same when only prices were on their way, for products that somebody replaced by a choice meanwhile.
      const known = withPicks(proposal(['ean:1', 'ean:2'])), priced = mine.map(item => (item.id === 'a' ? { ...item, references: item.references.map(each => ({ ...each, prices: [seen(u, 2, later)] })) } : item));
      const prices = changesOf(known, share(priced, known)), chose = withPicks(proposal(['ean:2'], true), known);
      const then = merge(merge(priced, known, chose, { sent: prices }), chose, applied(chose, prices), { sent: prices, mine: true });
      expect(then[0]).toMatchObject({ chosen: true, references: [{ id: 'ean:2', prices: [{ price: 2, at: later }] }] });
      expect(changesOf(applied(chose, prices), share(then, applied(chose, prices)))).toHaveLength(1);
    });
    it('follows a proposal of another device that searched later, and a choice that somebody undid', () => {
      const known = withPicks(proposal(['ean:1', 'ean:2'])), theirs = withPicks(proposal(['ean:3']), known);
      expect(merge(mine, known, theirs)[0]).toMatchObject({ chosen: false, references: [{ id: 'ean:3' }] });
      const chosen = choose(mine, 'a', [mine[0]!.references[0]!]), had = share(chosen, known);
      expect(merge(chosen, had, withPicks(null, had))[0]).toMatchObject({ chosen: false, references: [] });
      expect(merge(chosen, had, theirs)[0]).toMatchObject({ chosen: false, references: [{ id: 'ean:3' }] });
      // A choice made here that the server does not know yet wins over what was proposed meanwhile.
      expect(merge(chosen, known, theirs)[0]).toMatchObject({ chosen: true, references: [{ id: 'ean:1' }] });
    });
  });

  describe('a list that the first version of the site wrote', () => {
    const old = [{ ...one('a', 0, 'Lait'), picks: [{ id: 'ean:1', name: 'Produit ean:1', brand: 'Exemple', quantity: '470 g' }] }, one('b', 1, 'Pain')];
    it('is read: its products are a choice, without prices', () => {
      const read = readShared(old, now);
      expect(read[0]!.picks).toEqual({ chosen: true, list: [pick('ean:1')] });
      expect(joined(read)[0]).toMatchObject({ chosen: true, references: [{ id: 'ean:1', prices: [] }] });
      // Nothing is sent for it as long as this device knows no price.
      expect(changesOf(read, share(joined(read), read))).toEqual([]);
    });
    it('gets the prices that this device knows, in the form of today', () => {
      const read = readShared(old, now), mine = choose(joined(read), 'a', [reference('ean:1')]);
      expect(merge(mine, [], read)).toBe(mine);
      expect(changesOf(read, share(mine, read))).toEqual([{ op: 'set', id: 'a', fields: { picks: { chosen: true, list: [pick('ean:1', [told(u, 1.25)])] } } }]);
    });
  });
  it('does not keep a word that the new name already searches', () => {
    const worded = addWord(local, 'a', 'lait entier');
    const sharedNow = shareItems(worded, base), remote = [one('a', 0, 'Lait entier'), base[1]!, base[2]!];
    const merged = received(worded, { base, sent: [], remote, mine: false });
    expect(merged[0]).toMatchObject({ name: 'Lait entier', words: [] });
    expect(sharedNow[0]!.words).toEqual(['lait entier']);
  });
});

/* A small model of the server and of what a device does with `shared.js`, played in random orders. Every device has the two shared
 * stores, and prices of a store of its own that it does not share. */
function random(seed: number) {
  return () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
type Message = { type: 'list', items: SharedItem[] } | { type: 'changed', items: SharedItem[], gone: string[], n?: number };
type Device = { name: string, items: List, base: SharedItem[], sent: Change[], flying: number | null, ready: boolean, n: number, out: { n: number, changes: Change[] }[], inbox: Message[], made: number };
/** The date of each price that a device has, by article, product and store. */
const dates = (items: List) => new Map(items.flatMap(item => item.references.flatMap(each => each.prices.map(mine => [`${item.id} ${each.id} ${mine.store}`, Date.parse(mine.at)] as const))));

function world(seed: number, count: number, { search = true }: { search?: boolean } = {}) {
  const next = random(seed), below = (max: number) => Math.floor(next() * max);
  let server: SharedItem[] = [], messages = 0, clock = 0, older = '';
  const devices: Device[] = Array.from({ length: count }, (_, at) => ({ name: `d${at}`, items: [], base: [], sent: [], flying: null, ready: false, n: 0, out: [], inbox: [{ type: 'list', items: [] }], made: 0 }));
  const pool = ['Lait', 'Pain', 'Riz', 'Sel', 'Beurre', 'Œufs', 'lait', 'PAIN'];
  /** Time passes now and then: several devices read prices at the same moment, some the same, some not. */
  const moment = () => new Date(now - 3_600_000 + (clock += below(3) ? 0 : 1) * 1000).toISOString();
  const read = (id: string) => reference(id, { prices: [u, inter, other].filter(() => below(3) > 0).map(store => seen(store, below(4) ? 1 + below(2) / 10 : null, moment())) });
  /** A search on this device: what it proposes for an article that nobody chose, or the prices of today for the products of one. */
  const searched = (device: Device, some: Item) => {
    if (!some.chosen && below(2)) {
      const taken = new Set<string>();
      // In an order of the visitor's own, each store has one product.
      device.items = propose(device.items, some.id, Array.from({ length: 1 + below(2) }, () => read(`ean:${below(5)}`)).map(each => (some.rules?.sort ? { ...each, prices: each.prices.filter(({ store }) => !taken.has(store) && !!taken.add(store)) } : each)));
    }
    else device.items = device.items.map(item => (item !== some ? item : { ...item, references: item.references.map(each => {
      const found = read(each.id).prices.filter(({ store }) => !some.rules?.sort || some.chosen || each.prices.some(mine => mine.store === store));
      return { ...each, prices: [...each.prices.filter(mine => !found.some(other => other.store === mine.store)), ...found] };
    }) }));
  };
  const edit = (device: Device) => {
    const some = device.items[below(device.items.length)], kind = below(search ? 13 : 8);
    if (!some || kind === 0) device.items = addItem(device.items, `${device.name}-${device.made++}`, pool[below(pool.length)]!);
    else if (kind === 1) device.items = renameItem(device.items, some.id, pool[below(pool.length)]!);
    else if (kind === 2) device.items = removeItem(device.items, some.id);
    else if (kind === 3) device.items = setNeed(device.items, some.id, below(3) ? { amount: 1 + below(3), unit: 'pack' } : null);
    else if (kind === 4) device.items = setTaken(device.items, new Set([some.id]), !some.taken, now - below(1000));
    else if (kind === 5) device.items = choose(device.items, some.id, below(3) ? [reference(`ean:${below(3)}`, { prices: [] }), reference(`ean:${3 + below(2)}`, { prices: [] })] : []);
    else if (kind === 6) device.items = addWord(device.items, some.id, pool[below(pool.length)]!);
    else if (kind === 7) device.items = setHolds(device.items, some.id, some.references[0]?.id ?? '', 'g', 100 + below(3));
    else if (kind === 12) device.items = setRules(device.items, some.id, [{}, { banned: ['caille'] }, { sort: ['score' as const] }, { unnamed: true as const, sort: ['price' as const] }][below(4)]!);
    else searched(device, some);
  };
  const flush = (device: Device) => {
    // Nothing is sent before the server said what the list is.
    if (!device.ready || device.flying !== null) return false;
    const changes = changesOf(device.base, share(device.items, device.base));
    if (!changes.length) return false;
    device.sent = changes; device.flying = ++device.n; device.out.push({ n: device.n, changes }); messages++;
    return true;
  };
  const serve = (device: Device) => {
    const asked = device.out.shift();
    if (!asked) return false;
    const before = server;
    server = applied(server, asked.changes);
    const ids = [...new Set(asked.changes.map(change => (change.op === 'put' ? change.item.id : change.op === 'stores' ? '' : change.id)))];
    const altered = ids.filter(id => JSON.stringify(before.find(item => item.id === id)) !== JSON.stringify(server.find(item => item.id === id)));
    const items = server.filter(({ id }) => altered.includes(id)), gone = altered.filter(id => !server.some(item => item.id === id));
    for (const other of devices) {
      if (other === device) other.inbox.push({ type: 'changed', items, gone, n: asked.n });
      else if (altered.length) other.inbox.push({ type: 'changed', items, gone });
    }
    return true;
  };
  const hear = (device: Device) => {
    const message = device.inbox.shift();
    if (!message) return false;
    const whole = message.type === 'list';
    const remote = whole ? readShared(message.items, now) : applied(device.base, [...message.gone.map(id => ({ op: 'del' as const, id })), ...readShared(message.items, now).map(item => ({ op: 'put' as const, item }))]);
    const mine = !whole && device.flying !== null && message.n === device.flying;
    const before = dates(device.items);
    device.items = merge(device.items, device.base, remote, { sent: device.sent, mine });
    // What the others say never makes a price older here, in a shared store or not.
    for (const [key, at] of dates(device.items)) if ((before.get(key) ?? 0) > at) older = `${device.name} ${key}`;
    device.base = remote;
    if (mine || whole) { device.sent = []; device.flying = null; device.ready = true; }
    return true;
  };
  /** The connection drops: what was on its way may be lost in either direction, and the whole list comes back. */
  const reconnect = (device: Device) => {
    if (below(2)) while (serve(device));
    device.out = []; device.flying = null; device.ready = false;
    device.inbox = [{ type: 'list', items: structuredClone(server) }];
  };
  const act = (device: Device, kind: number) => {
    if (kind < 4) edit(device); else if (kind < 6) flush(device); else if (kind < 8) serve(device); else if (kind < 11) hear(device); else reconnect(device);
  };
  const step = () => act(devices[below(count)]!, below(12));
  /** Everything is delivered until nobody has anything to say. @returns How many rounds it took. */
  const drain = () => {
    for (let round = 0; round < 50; round++) {
      let busy = false;
      for (const device of devices) { busy = flush(device) || busy; while (serve(device)) busy = true; }
      for (const device of devices) while (hear(device)) busy = true;
      if (!busy) return round;
    }
    return Infinity;
  };
  return { devices, step, drain, act, below, get server() { return server; }, get messages() { return messages; }, get older() { return older; } };
}

describe.each([2, 3])('%i devices and a model of the server, in random orders', count => {
  it('all end with the same shared articles, products and prices, and stop talking, each finding its own proposals and prices', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const model = world(seed * 7919 + count, count);
      for (let round = 0; round < 4; round++) {
        for (let at = 0; at < 60; at++) model.step();
        const rounds = model.drain();
        expect(rounds, `seed ${seed}`).toBeLessThan(12);
        const said = model.messages;
        for (const device of model.devices) {
          expect(device.base, `seed ${seed} ${device.name}`).toEqual(model.server);
          expect(share(device.items, device.base), `seed ${seed} ${device.name}`).toEqual(model.server);
          expect(device.sent).toEqual([]);
        }
        // Nobody has two articles of one name, and nobody speaks again.
        expect(new Set(model.server.map(item => searchKey(item.name))).size).toBe(model.server.length);
        expect(model.drain()).toBe(0);
        expect(model.messages).toBe(said);
        expect(model.older, `seed ${seed}`).toBe('');
      }
      // Every device has, of each shared store, the same price as the others; and no price of a store that is not shared left.
      const priced = (items: List) => items.map(item => item.references.map(each => [each.id, ...each.prices.filter(mine => mine.store !== storeId(other)).map(({ store, price: value, at }) => [store, value, at]).sort()]));
      for (const device of model.devices) expect(priced(device.items), `seed ${seed}`).toEqual(priced(model.devices[0]!.items));
      expect(JSON.stringify(model.server)).not.toContain('auchan');
    }
  });
  it('keeps on every device the products of the list, with what that device alone knows of those that stay', () => {
    let kept = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const model = world(seed * 104729 + count, count);
      for (let at = 0; at < 150; at++) model.step();
      model.drain();
      const [alone, ...others] = model.devices;
      // One device reads prices in its own store, and the numbers of a retailer; the others change everything else.
      alone!.items = alone!.items.map(item => ({ ...item, references: item.references.map(each => ({ ...each, numbers: ['auchan:9'], prices: [...each.prices.filter(mine => mine.store !== storeId(other)), seen(other, 7, later)] })) }));
      const mine = new Map(alone!.items.flatMap(item => item.references.map(each => [`${item.id} ${each.id}`, each] as const)));
      /** A product that went away for a moment came back as the others know it: only those that stayed all along are looked at. */
      const stayed = () => { const here = new Set(alone!.items.flatMap(item => item.references.map(each => `${item.id} ${each.id}`))); for (const key of mine.keys()) if (!here.has(key)) mine.delete(key); };
      for (let at = 0; at < 60; at++) { model.act(model.devices[model.below(count)]!, 4 + model.below(8)); if (model.below(4) === 0) model.act(others[model.below(others.length)]!, 0); stayed(); }
      for (let round = 0; round < 12; round++) { for (const device of model.devices) { model.act(device, 4); while (device.out.length) model.act(device, 6); } for (const device of model.devices) while (device.inbox.length) { model.act(device, 8); stayed(); } }
      expect(model.drain()).toBe(0);
      const picks = new Map(model.server.map(item => [item.id, item.picks?.list ?? []]));
      for (const device of model.devices) for (const item of device.items) {
        expect(item.references.map(({ id }) => id), `seed ${seed}`).toEqual(picks.get(item.id)!.map(({ id }) => id));
      }
      for (const item of alone!.items) for (const each of item.references) {
        if (!mine.has(`${item.id} ${each.id}`)) continue;
        kept++;
        expect(each.numbers, `seed ${seed}`).toEqual(['auchan:9']);
        expect(each.prices.find(one => one.store === storeId(other)), `seed ${seed}`).toEqual(seen(other, 7, later));
      }
    }
    expect(kept).toBeGreaterThan(30);
  });
  it('loses no change that only one device made, whatever is lost on the way', () => {
    for (let seed = 1; seed <= 100; seed++) {
      const model = world(seed * 31337 + count, count, { search: false });
      for (let at = 0; at < 80; at++) model.step();
      model.drain();
      // One device changes things alone, with connections dropping: what it has at the end is what everybody has.
      const [alone] = model.devices;
      for (let at = 0; at < 60; at++) {
        const device = model.devices[model.below(count)]!, kind = model.below(12);
        if (device === alone || kind >= 4) model.act(device, kind);
      }
      const told = (items: List) => items.map(({ id, name, words, need, taken, chosen, references }) => ({ id, name, words, need: need ?? null, taken: taken ?? null, picks: chosen ? references.map(one => one.id) : null }))
        .sort((a, b) => (a.id < b.id ? -1 : 1));
      const wanted = told(alone!.items);
      model.drain();
      for (const device of model.devices) expect(told(device.items), `seed ${seed} ${device.name}`).toEqual(wanted);
      expect(model.server.map(({ id }) => id).sort()).toEqual(wanted.map(({ id }) => id));
    }
  });
});
