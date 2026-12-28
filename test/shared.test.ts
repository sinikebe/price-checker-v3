import { describe, expect, it } from 'vitest';
import { MAX_ITEMS, addItem, addWord, choose, removeItem, renameItem, setHolds, setNeed, setTaken } from '../public/app/items.js';
import type { Item } from '../public/app/items.js';
import { searchKey } from '../public/app/price-cache.js';
import type { Reference, SeenPrice } from '../public/app/selection.js';
import { MAX_PICKS, applied, changesOf, readChanges, readShared, received, shareItems } from '../public/app/shared.js';
import type { Change, SharedItem } from '../public/app/shared.js';

type List = readonly Item[];

const now = Date.parse('2026-12-25T15:00:00.000Z'), today = '2026-12-25T09:00:00.000Z';
const price: SeenPrice = { store: '["coursesu","drive","u1"]', name: 'Magasin u1', channel: 'drive', area: '', catalogue: false, price: 1.25, unit: '', at: today };
const reference = (id: string, more: Partial<Reference> = {}): Reference => ({ id, name: `Produit ${id}`, brand: 'Exemple', quantity: '470 g', prices: [price], ...more });
const list = (...names: string[]): List => names.reduce<List>((all, name, at) => addItem(all, `id-${at}`, name), []);
const one = (id: string, pos: number, name: string, more: Partial<SharedItem> = {}): SharedItem => ({ id, pos, name, words: [], need: null, picks: null, taken: null, ...more });
/** What a device that has nothing makes of a shared list. */
const joined = (remote: SharedItem[]): List => received([], { base: [], sent: [], remote, mine: false });
const names = (items: List) => items.map(item => item.name);

describe('what the local list shares', () => {
  it('shares names, words, quantity, chosen products and what is taken, and nothing a store said', () => {
    let items = list('Mayonnaise', 'Lait');
    items = addWord(items, 'id-0', 'mayo');
    items = setNeed(items, 'id-0', { amount: 2, unit: 'pack' });
    items = choose(items, 'id-0', [reference('ean:1', { holds: { g: 470 }, numbers: ['auchan:9'] })]);
    items = setTaken(items, new Set(['id-1']), true, now);
    const shared = shareItems(items, []);
    expect(shared).toEqual([
      { id: 'id-0', pos: 0, name: 'Mayonnaise', words: ['mayo'], need: { amount: 2, unit: 'pack' }, picks: [{ id: 'ean:1', name: 'Produit ean:1', brand: 'Exemple', quantity: '470 g' }], taken: null },
      { id: 'id-1', pos: 1, name: 'Lait', words: [], need: null, picks: null, taken: new Date(now).toISOString() },
    ]);
    expect(JSON.stringify(shared)).not.toMatch(/prices|holds|numbers|coursesu/);
  });
  it('never shares what the site only proposes, and ten products at most', () => {
    const proposed: List = [{ id: 'a', name: 'Riz', words: [], references: [reference('ean:1')], chosen: false }];
    expect(shareItems(proposed, [])[0]!.picks).toBeNull();
    const many = choose(list('Riz'), 'id-0', Array.from({ length: 14 }, (_, at) => reference(`ean:${at}`)));
    expect(shareItems(many, [])[0]!.picks).toHaveLength(MAX_PICKS);
  });
  it('keeps what the server accepts: texts cut whole, and fewer products rather than an article too long', () => {
    const long = choose(list('Riz'), 'id-0', Array.from({ length: 10 }, (_, at) => reference(`ean:${at}`, { name: '"'.repeat(249) + '🍎', brand: 'é'.repeat(150) })));
    const [shared] = shareItems(long, []);
    expect(JSON.stringify(shared).length).toBeLessThanOrEqual(6000);
    expect(shared!.picks!.length).toBeGreaterThan(0);
    for (const pick of shared!.picks!) { expect(pick.name).toBe('"'.repeat(200)); expect(pick.brand).toHaveLength(100); }
    // What was left out stays here when the same comes back.
    expect(received(long, { base: [], sent: [], remote: [shared!], mine: false })).toBe(long);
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
        picks: [{ id: 'ean:1', name: 'Produit', brand: '', quantity: '' }, { id: 'ean:1', name: 'Deux fois', brand: '', quantity: '' }, { id: 'ean:2', name: '', brand: '', quantity: '' }, { id: 'ean:3', name: 'Sans marque' }], extra: 1 },
      { ...one('c', 3, 'Sel'), picks: [], need: { amount: 3, unit: 'g' }, taken: today },
    ], now);
    expect(read).toEqual([
      one('a', 1, 'Lait', { words: ['entier', 'bio'], picks: [{ id: 'ean:1', name: 'Produit', brand: '', quantity: '' }] }),
      one('b', 2, 'Pain complet'),
      one('c', 3, 'Sel', { need: { amount: 3, unit: 'g' }, taken: today }),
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
    const changes: Change[] = [{ op: 'del', id: 'a' }, { op: 'put', item: one('b', 1, 'Pain') }, { op: 'set', id: 'c', fields: { taken: today, words: ['mie'] } }, { op: 'set', id: 'd', fields: { name: 'Sel fin', need: null } }];
    expect(readChanges(JSON.parse(JSON.stringify(changes)), now)).toEqual(changes);
    expect(readChanges([{ op: 'put', item: { id: 'x' } }, { op: 'set', id: 'c', fields: { name: 'a' } }, { op: 'del' }, { op: 'boom', id: 'a' }, 3, null], now)).toEqual([]);
    expect(readChanges('x', now)).toEqual([]);
  });
});

describe('the local list after the server said what the shared one is', () => {
  const base = [one('a', 0, 'Lait'), one('b', 1, 'Pain'), one('c', 2, 'Riz')];
  const local = joined(base);

  it('makes the list of a device that had nothing, in the order of the server', () => {
    const remote = [one('b', 1, 'Pain', { need: { amount: 2, unit: 'pack' }, taken: today }), one('a', 5, 'Lait', { picks: [{ id: 'ean:1', name: 'Lait 1 L', brand: 'Exemple', quantity: '1 L' }] })];
    expect(joined(remote)).toEqual([
      { id: 'b', name: 'Pain', words: [], need: { amount: 2, unit: 'pack' }, references: [], chosen: false, taken: today },
      { id: 'a', name: 'Lait', words: [], references: [{ id: 'ean:1', name: 'Lait 1 L', brand: 'Exemple', quantity: '1 L', prices: [] }], chosen: true },
    ]);
    expect(shareItems(joined(remote), remote)).toEqual(remote);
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
    let priced = choose(local, 'a', [reference('ean:1', { numbers: ['auchan:9'] }), reference('ean:2')]);
    priced = setHolds(priced, 'a', 'ean:1', 'g', 470);
    const proposed: List = priced.map(item => (item.id === 'b' ? { ...item, references: [reference('ean:7')] } : item));
    const shared = shareItems(proposed, base);
    it('survives a change of anything else', () => {
      const remote = shared.map(item => ({ ...item, name: item.id === 'c' ? 'Riz rond' : item.name, taken: today, need: { amount: 2, unit: 'pack' as const } }));
      const merged = received(proposed, { base: shared, sent: [], remote, mine: false });
      expect(merged[0]!.references).toBe(proposed[0]!.references);
      expect(merged[0]!.references[0]).toMatchObject({ holds: { g: 470 }, numbers: ['auchan:9'], prices: [price] });
      // A proposal stays while the name it was made for does.
      expect(merged[1]!.references).toBe(proposed[1]!.references);
      expect(merged[1]!.chosen).toBe(false);
    });
    it('keeps the prices of a product that stays chosen, or that was only proposed here', () => {
      const remote = shared.map(item => (item.id === 'a' ? { ...item, picks: [item.picks![1]!, { id: 'ean:3', name: 'Autre', brand: '', quantity: '' }] }
        : item.id === 'b' ? { ...item, picks: [{ id: 'ean:7', name: 'Produit ean:7', brand: 'Exemple', quantity: '470 g' }] } : item));
      const merged = received(proposed, { base: shared, sent: [], remote, mine: false });
      expect(merged[0]!.references).toEqual([proposed[0]!.references[1], { id: 'ean:3', name: 'Autre', brand: '', quantity: '', prices: [] }]);
      expect(merged[1]).toMatchObject({ chosen: true, references: [reference('ean:7')] });
      expect(shareItems(merged, remote)).toEqual(remote);
    });
    it('drops a proposal with the name it was made for, and a choice that the others undid', () => {
      const remote = shared.map(item => (item.id === 'b' ? { ...item, name: 'Baguette' } : item.id === 'a' ? { ...item, picks: null } : item));
      const merged = received(proposed, { base: shared, sent: [], remote, mine: false });
      expect(merged[1]).toMatchObject({ name: 'Baguette', references: [], chosen: false });
      expect(merged[0]).toMatchObject({ references: [], chosen: false });
    });
    it('is not sent again by a price read here', () => {
      const seen = proposed.map(item => ({ ...item, references: item.references.map(one => ({ ...one, prices: [{ ...price, price: 2 }] })) }));
      expect(changesOf(shared, shareItems(seen, shared))).toEqual([]);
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

/* A small model of the server and of what a device does with `shared.js`, played in random orders. */
function random(seed: number) {
  return () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
type Message = { type: 'list', items: SharedItem[] } | { type: 'changed', items: SharedItem[], gone: string[], n?: number };
type Device = { name: string, items: List, base: SharedItem[], sent: Change[], flying: number | null, ready: boolean, n: number, out: { n: number, changes: Change[] }[], inbox: Message[], made: number };

function world(seed: number, count: number) {
  const next = random(seed), below = (max: number) => Math.floor(next() * max);
  let server: SharedItem[] = [], messages = 0;
  const devices: Device[] = Array.from({ length: count }, (_, at) => ({ name: `d${at}`, items: [], base: [], sent: [], flying: null, ready: false, n: 0, out: [], inbox: [{ type: 'list', items: [] }], made: 0 }));
  const pool = ['Lait', 'Pain', 'Riz', 'Sel', 'Beurre', 'Œufs', 'lait', 'PAIN'];
  const edit = (device: Device) => {
    const some = device.items[below(device.items.length)], kind = below(8);
    if (!some || kind === 0) device.items = addItem(device.items, `${device.name}-${device.made++}`, pool[below(pool.length)]!);
    else if (kind === 1) device.items = renameItem(device.items, some.id, pool[below(pool.length)]!);
    else if (kind === 2) device.items = removeItem(device.items, some.id);
    else if (kind === 3) device.items = setNeed(device.items, some.id, below(3) ? { amount: 1 + below(3), unit: 'pack' } : null);
    else if (kind === 4) device.items = setTaken(device.items, new Set([some.id]), !some.taken, now - below(1000));
    else if (kind === 5) device.items = choose(device.items, some.id, below(3) ? [reference(`ean:${below(3)}`), reference(`ean:${3 + below(2)}`)] : []);
    else if (kind === 6) device.items = addWord(device.items, some.id, pool[below(pool.length)]!);
    else device.items = setHolds(device.items, some.id, some.references[0]?.id ?? '', 'g', 100 + below(3));
  };
  const flush = (device: Device) => {
    // Nothing is sent before the server said what the list is.
    if (!device.ready || device.flying !== null) return false;
    const changes = changesOf(device.base, shareItems(device.items, device.base));
    if (!changes.length) return false;
    device.sent = changes; device.flying = ++device.n; device.out.push({ n: device.n, changes }); messages++;
    return true;
  };
  const serve = (device: Device) => {
    const asked = device.out.shift();
    if (!asked) return false;
    const before = server;
    server = applied(server, asked.changes);
    const ids = [...new Set(asked.changes.map(change => (change.op === 'put' ? change.item.id : change.id)))];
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
    device.items = received(device.items, { base: device.base, sent: device.sent, remote, mine });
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
  return { devices, step, drain, act, below, get server() { return server; }, get messages() { return messages; } };
}

describe.each([2, 3])('%i devices and a model of the server, in random orders', count => {
  it('all end with the same shared articles, and stop talking', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const model = world(seed * 7919 + count, count);
      for (let round = 0; round < 4; round++) {
        for (let at = 0; at < 60; at++) model.step();
        const rounds = model.drain();
        expect(rounds, `seed ${seed}`).toBeLessThan(12);
        const said = model.messages;
        for (const device of model.devices) {
          expect(device.base, `seed ${seed} ${device.name}`).toEqual(model.server);
          expect(shareItems(device.items, device.base), `seed ${seed} ${device.name}`).toEqual(model.server);
          expect(device.sent).toEqual([]);
        }
        // Nobody has two articles of one name, and nobody speaks again.
        expect(new Set(model.server.map(item => searchKey(item.name))).size).toBe(model.server.length);
        expect(model.drain()).toBe(0);
        expect(model.messages).toBe(said);
      }
    }
  });
  it('keeps on every device the prices and what a package holds, for the products that stay', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const model = world(seed * 104729 + count, count);
      for (let at = 0; at < 150; at++) model.step();
      model.drain();
      const picks = new Map(model.server.map(item => [item.id, item.picks ?? []]));
      for (const device of model.devices) for (const item of device.items) {
        expect(item.references.map(({ id }) => id), `seed ${seed}`).toEqual(picks.get(item.id)!.map(({ id }) => id));
      }
    }
  });
  it('loses no change that only one device made, whatever is lost on the way', () => {
    for (let seed = 1; seed <= 100; seed++) {
      const model = world(seed * 31337 + count, count);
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
