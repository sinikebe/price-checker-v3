import { describe, expect, it, vi } from 'vitest';
import { parsePong } from '../public/app/extension-probe.js';
import type { ExtensionInfo, ProbeHost, ProbeMessage } from '../public/app/extension-probe.js';
import { lanes, searchList, stepText } from '../public/app/list-search.js';
import type { Outcome, Progress } from '../public/app/list-search.js';
import { findBatch, findProducts } from '../public/app/product-search.js';
import type { Results } from '../public/app/products.js';
import { LEAVING_LIMIT } from '../public/app/steps.js';
import type { Store } from '../public/app/stores.js';

const shop = (key: string): Store => ({ brand: 'auchan', key, name: `Auchan ${key}`, address: '1 rue Exemple 75001 Paris', channel: 'drive', identification: 'store_id', services: [], distance_km: 1, searched_from: '75001 Paris' });
const a = shop('a1'), b = shop('b2'), c = shop('c3');
const single: ExtensionInfo = { version: '0.16.2', revision: 'a'.repeat(40), targets: [], search: [], stores: [], searchTargets: [{ adapter: 'auchan', channel: 'drive', selection: 'saved_store' }] };
const batch: ExtensionInfo = { ...single, version: '0.17.0', batch: 10 };
type Sent = Record<string, unknown> & { queries?: string[], query?: string, storeHint?: string };

/** A stand-in for the page and the extension. `reply` is called for each search sent. Like the real one, it takes one request at a
 * time, refuses the others as `busy`, and is free again `closing` ms after it was told to cancel, which it says last. */
function host(reply?: (m: Sent, say: (type: string, more?: Record<string, unknown>) => void) => void, closing = 0) {
  let busy: unknown = null;
  const listeners = new Set<(e: ProbeMessage) => void>(), sent: Sent[] = [];
  const emit = (data: Record<string, unknown>) => [...listeners].forEach(fn => fn({ data, source: win, origin: win.location.origin }));
  const context = (m: Sent) => ({ name: 'Auchan', store_key: m.storeHint, channel: 'drive', verified: true, channel_verified: true, identification: 'store_id' });
  const part = (m: Sent, type: string, more: Record<string, unknown> = {}) => ({ source: 'pc-ext', id: m.id, connector_id: m.connector_id, revision: m.revision, type,
    ...(type === 'search-part' || type === 'search-results' ? { context: context(m), items: [], partial: false, skipped: 0 } : {}), ...more });
  const win: ProbeHost = { location: { origin: 'https://client.example' }, setTimeout, clearTimeout, addEventListener: (_, fn) => { listeners.add(fn); }, removeEventListener: (_, fn) => { listeners.delete(fn); },
    postMessage: m => {
      const message = m as Sent, say = (type: string, more?: Record<string, unknown>) => {
        if (message.type === 'search' && busy === message.id && ['aborted', 'search-done', 'search-results'].includes(type)) busy = null;
        emit(part(message, type, more));
      };
      sent.push(message);
      if (message.type === 'cancel' && busy === message.id) setTimeout(() => { if (busy === message.id) { busy = null; say('aborted', { reason: 'cancelled' }); } }, closing);
      if (message.type !== 'search') return;
      if (busy) { queueMicrotask(() => say('aborted', { reason: 'busy' })); return; }
      busy = message.id;
      queueMicrotask(() => reply?.(message, say));
    } };
  return { win, sent, listeners, emit, part, searches: () => sent.filter(m => m.type === 'search') };
}
/** Answers every search asked. */
const all = (m: Sent, say: (type: string, more?: Record<string, unknown>) => void) => {
  if (m.queries) { m.queries.forEach((_, index) => say('search-part', { index })); say('search-done'); } else say('search-results');
};
const run = async (h: ReturnType<typeof host>, extension: ExtensionInfo, plan: { store: Store, groups: string[][] }[], signal = new AbortController().signal) => {
  const read: [string, string][] = [], progress: Progress[] = [], ends: Outcome[] = [];
  const outcomes = await searchList(h.win, extension, plan, signal, { result: (store, query) => { read.push([store.key, query]); }, progress: at => { progress.push(at); }, end: outcome => { ends.push({ ...outcome }); } }, 1000);
  return { outcomes, read, progress, ends };
};
const brief = (outcomes: Outcome[]) => outcomes.map(o => [o.store.key, o.asked, o.read, o.reason]);

describe('what the extension says it takes', () => {
  const pong = (search: Record<string, unknown>) => parsePong({ source: 'pc-ext', type: 'pong', id: 'p', connector_id: 'basket_browser', version: '0.17.0', revision: 'a'.repeat(40),
    store_locator: { version: 1, targets: [] }, search: { version: 1, targets: [], ...search } }, 'p');
  it('reads how many searches go in one request, ten at most', () => {
    expect(pong({ batch: { max: 10 } })?.batch).toBe(10);
    expect(pong({ batch: { max: 4 } })?.batch).toBe(4);
    expect(pong({ batch: { max: 50 } })?.batch).toBe(10);
    for (const none of [undefined, null, 10, {}, { max: 0 }, { max: '10' }, { max: 2.5 }, [10]]) expect(pong({ batch: none }), JSON.stringify(none)).not.toHaveProperty('batch');
  });
});

describe('what a newer extension adds', () => {
  const pong = (search: Record<string, unknown>) => parsePong({ source: 'pc-ext', type: 'pong', id: 'p', connector_id: 'basket_browser', version: '0.20.0', revision: 'a'.repeat(40),
    store_locator: { version: 1, targets: [] }, search: { version: 1, targets: [], ...search } }, 'p');
  it('says that it takes several retailers at once, and that it reads every page', () => {
    expect(pong({ parallel: 1, all_pages: 1 })).toMatchObject({ parallel: true, allPages: true });
    for (const none of [undefined, null, 0, 2, true, '1']) { const info = pong({ parallel: none, all_pages: none }); expect(info).not.toHaveProperty('parallel'); expect(info).not.toHaveProperty('allPages'); }
  });
});

describe('several searches in one request', () => {
  it('sends them at once and gives each answer as it comes', async () => {
    const h = host(), got: number[] = [], p = findBatch(h.win, batch, a, [' lait ', 'beurre', 'café'], new AbortController().signal, index => { got.push(index); });
    const [m] = h.sent as [Sent];
    expect(m).toMatchObject({ type: 'search', adapter: 'auchan', queries: ['lait', 'beurre', 'café'], storeHint: 'a1', channel: 'drive' });
    expect(m).not.toHaveProperty('query');
    h.emit(h.part(m, 'search-part', { index: 0 }));
    expect(got).toEqual([0]);
    // Not asked, given already, of another shape, of another request: all left out.
    for (const wrong of [{ index: 3 }, { index: -1 }, { index: 0 }, { index: '1' }, { index: 1.5 }, {}, { index: 1, id: 'other' }, { index: 1, revision: 'b'.repeat(40) }]) h.emit(h.part(m, 'search-part', wrong));
    h.emit(h.part(m, 'unknown', { index: 1 }));
    h.emit(h.part(m, 'search-results'));
    expect(got).toEqual([0]);
    h.emit(h.part(m, 'search-part', { index: 2 }));
    h.emit(h.part(m, 'search-part', { index: 1 }));
    expect(got).toEqual([0, 2, 1]);
    expect(h.listeners.size).toBe(1);
    h.emit(h.part(m, 'search-done'));
    await expect(p).resolves.toBeUndefined();
    expect(h.listeners.size).toBe(0);
    // Late.
    h.emit(h.part(m, 'search-part', { index: 1 }));
    expect(got).toEqual([0, 2, 1]);
    expect(h.sent).toHaveLength(1);
  });
  it('keeps what came before a refusal', async () => {
    const h = host(), got: number[] = [], p = findBatch(h.win, batch, a, ['lait', 'beurre'], new AbortController().signal, index => { got.push(index); });
    h.emit(h.part(h.sent[0]!, 'search-part', { index: 0 }));
    h.emit(h.part(h.sent[0]!, 'aborted', { reason: 'challenge' }));
    await expect(p).rejects.toThrow('challenge');
    expect(got).toEqual([0]);
    expect(h.sent).toHaveLength(1);
  });
  it('gives the whole time again at each answer, then gives up and says so', async () => {
    vi.useFakeTimers();
    try {
      const h = host(), got: number[] = [], p = findBatch(h.win, batch, a, ['lait', 'beurre', 'café'], new AbortController().signal, index => { got.push(index); }, 100);
      const failed = expect(p).rejects.toThrow('timeout');
      await vi.advanceTimersByTimeAsync(80); h.emit(h.part(h.sent[0]!, 'search-part', { index: 0 }));
      await vi.advanceTimersByTimeAsync(80); h.emit(h.part(h.sent[0]!, 'search-part', { index: 1 }));
      await vi.advanceTimersByTimeAsync(80); expect(h.listeners.size).toBe(1);
      await vi.advanceTimersByTimeAsync(20); expect(h.sent.at(-1)?.type).toBe('cancel');
      // Too late: what comes while the extension leaves the shop is not taken, nor is it its last word.
      h.emit(h.part(h.sent[0]!, 'search-part', { index: 2 }));
      await vi.advanceTimersByTimeAsync(1); await failed;
      expect(got).toEqual([0, 1]);
    } finally { vi.useRealTimers(); }
  });
  it('does not trust an end that comes before every answer, nor an answer for another store', async () => {
    const h = host(), p = findBatch(h.win, batch, a, ['lait', 'beurre'], new AbortController().signal, () => {});
    h.emit(h.part(h.sent[0]!, 'search-part', { index: 0 }));
    h.emit(h.part(h.sent[0]!, 'search-done'));
    await expect(p).rejects.toThrow('invalid_response');
    expect(h.sent).toHaveLength(1);
    const other = host(), got: number[] = [], q = findBatch(other.win, batch, a, ['lait', 'beurre'], new AbortController().signal, index => { got.push(index); });
    other.emit(other.part(other.sent[0]!, 'search-part', { index: 0, context: { name: 'Auchan', store_key: 'elsewhere', channel: 'drive', verified: true, channel_verified: true, identification: 'store_id' } }));
    await expect(q).rejects.toThrow('wrong_store');
    expect(got).toEqual([]);
    // The extension is still at work on the next one.
    expect(other.sent.at(-1)?.type).toBe('cancel');
  });
  it('asks nothing of an extension that takes one search at a time, nor for what the contract refuses', async () => {
    const h = host(), signal = new AbortController().signal;
    await expect(findBatch(h.win, single, a, ['lait'], signal, () => {})).rejects.toThrow('unsupported');
    await expect(findBatch(h.win, batch, { ...a, channel: 'delivery' }, ['lait'], signal, () => {})).rejects.toThrow('unsupported');
    for (const refused of [[], ['lait', ' lait'], ['pâte', 'pâté'], ['coca cola', 'Coca-Cola'], ['x'], Array.from({ length: 11 }, (_, at) => `lait ${at}`)]) await expect(findBatch(h.win, batch, a, refused, signal, () => {}), String(refused)).rejects.toThrow('invalid_request');
    expect(h.sent).toHaveLength(0);
  });
});

describe('prices kept by the extension from a manual search', () => {
  const recent = { ...batch, manualCache: true as const };
  const item = { ean: '', reference: 'C1821027', name: 'Mayonnaise 470 g', brand: 'Exemple', quantity: '470 g',
    available: true, price: 1.25, url: 'https://www.auchan.fr/article/pr-C1821027', unit_price_label: '2,66 €/kg' };

  it('keeps the original reading date and delivers a cache hit before a live search fails', async () => {
    const now = new Date(), midnight = new Date(now).setHours(0, 0, 0, 0);
    const observed_at = new Date(Math.max(midnight, now.getTime() - 3_600_000)).toISOString();
    const h = host((_m, say) => {
      say('search-part', { index: 1, items: [item], partial: true, observed_at });
      say('aborted', { reason: 'challenge' });
    });
    const kept: [string, Results][] = [];
    const outcomes = await searchList(h.win, recent, [{ store: a, groups: [['beurre', 'mayonnaise']] }], new AbortController().signal,
      { result: (_store, query, result) => kept.push([query, result]) }, 1000);
    expect(h.searches()[0]?.reuse_manual).toBe(true);
    expect(kept).toEqual([['mayonnaise', expect.objectContaining({ observedAt: observed_at, fromManual: true, partial: true })]]);
    expect(outcomes[0]).toMatchObject({ asked: 2, read: 1, reused: 1, reason: 'challenge' });
  });

  it('rejects stale, future and empty saved answers, and uses the regular search for older extensions', async () => {
    const today = new Date().toISOString();
    for (const [observed_at, items] of [[new Date(2000, 1, 1).toISOString(), [item]],
      [new Date(Date.now() + 60_000).toISOString(), [item]], [today, []]] as const) {
      const h = host((_m, say) => say('search-part', { index: 0, items, observed_at }));
      await expect(findBatch(h.win, recent, a, ['lait'], new AbortController().signal, () => {}, 1000, undefined, true)).rejects.toThrow('invalid_response');
    }
    const legacy = host((_m, say) => say('search-results'));
    await findProducts(legacy.win, single, a, 'lait', new AbortController().signal, 1000, undefined, true);
    expect(legacy.searches()[0]).not.toHaveProperty('reuse_manual');
  });
});

describe('the search of a list', () => {
  const plan = [{ store: a, groups: [['lait', 'beurre'], ['café']] }, { store: b, groups: [['lait', 'beurre'], ['café']] }];
  it('asks a store for all its searches before the next one, group by group', async () => {
    const h = host(all), { outcomes, read, progress, ends } = await run(h, batch, plan);
    expect(h.searches().map(m => [m.storeHint, m.queries])).toEqual([['a1', ['lait', 'beurre']], ['a1', ['café']], ['b2', ['lait', 'beurre']], ['b2', ['café']]]);
    expect(read).toEqual([['a1', 'lait'], ['a1', 'beurre'], ['a1', 'café'], ['b2', 'lait'], ['b2', 'beurre'], ['b2', 'café']]);
    expect(brief(outcomes)).toEqual([['a1', 3, 3, ''], ['b2', 3, 3, '']]);
    expect(ends).toEqual(outcomes);
    expect(progress.map(p => [p.shop, p.shops, p.search, p.searches, p.query])).toEqual([[1, 2, 1, 3, 'lait'], [1, 2, 2, 3, 'beurre'], [1, 2, 3, 3, 'café'], [1, 2, 3, 3, 'café'],
      [2, 2, 1, 3, 'lait'], [2, 2, 2, 3, 'beurre'], [2, 2, 3, 3, 'café'], [2, 2, 3, 3, 'café']]);
    expect(h.listeners.size).toBe(0);
  });
  it('gives an extension without groups the same searches one at a time, in the same order', async () => {
    const h = host(all), { outcomes, read } = await run(h, single, plan);
    expect(h.searches().map(m => [m.storeHint, m.query, m.queries])).toEqual([['a1', 'lait', undefined], ['a1', 'beurre', undefined], ['a1', 'café', undefined],
      ['b2', 'lait', undefined], ['b2', 'beurre', undefined], ['b2', 'café', undefined]]);
    expect(read).toHaveLength(6);
    expect(brief(outcomes)).toEqual([['a1', 3, 3, ''], ['b2', 3, 3, '']]);
  });
  it('drops the rest of a store that fails, keeps the reason and goes on with the next', async () => {
    const h = host((m, say) => {
      if (m.storeHint !== 'a1') { all(m, say); return; }
      say('search-part', { index: 0 }); say('aborted', { reason: 'challenge' });
    });
    const { outcomes, read } = await run(h, batch, [...plan, { store: c, groups: [['lait']] }]);
    expect(h.searches().map(m => m.storeHint)).toEqual(['a1', 'b2', 'b2', 'c3']);
    expect(read).toEqual([['a1', 'lait'], ['b2', 'lait'], ['b2', 'beurre'], ['b2', 'café'], ['c3', 'lait']]);
    expect(brief(outcomes)).toEqual([['a1', 3, 1, 'challenge'], ['b2', 3, 3, ''], ['c3', 1, 1, '']]);
    const one = host((m, say) => { if (m.query === 'beurre' && m.storeHint === 'a1') say('aborted', { reason: 'store_unavailable' }); else all(m, say); });
    expect(brief((await run(one, single, plan)).outcomes)).toEqual([['a1', 3, 1, 'store_unavailable'], ['b2', 3, 3, '']]);
    expect(one.searches().map(m => [m.storeHint, m.query])).toEqual([['a1', 'lait'], ['a1', 'beurre'], ['b2', 'lait'], ['b2', 'beurre'], ['b2', 'café']]);
  });
  it('leaves a store that never answers after its time, and goes on once the extension is free', async () => {
    vi.useFakeTimers();
    try {
      for (const extension of [batch, single]) {
        const h = host((m, say) => { if (m.storeHint !== 'a1') all(m, say); }, 1200), done = run(h, extension, plan);
        await vi.advanceTimersByTimeAsync(1000); expect(h.sent.map(m => m.type)).toEqual(['search', 'cancel']);
        await vi.advanceTimersByTimeAsync(1199); expect(h.searches()).toHaveLength(1);
        await vi.advanceTimersByTimeAsync(1);
        expect(brief((await done).outcomes)).toEqual([['a1', 3, 0, 'timeout'], ['b2', 3, 3, '']]);
      }
    } finally { vi.useRealTimers(); }
  });
  it('does not wait for ever for the last word of the extension', async () => {
    vi.useFakeTimers();
    try {
      const h = host(undefined, Infinity), done = run(h, batch, [plan[0]!]);
      await vi.advanceTimersByTimeAsync(1000 + LEAVING_LIMIT);
      expect(brief((await done).outcomes)).toEqual([['a1', 3, 0, 'timeout']]);
      expect(h.listeners.size).toBe(0);
    } finally { vi.useRealTimers(); }
  });
  it('goes on after a part that cannot be trusted, once the extension is free', async () => {
    const elsewhere = { name: 'Auchan', store_key: 'elsewhere', channel: 'drive', verified: true, channel_verified: true, identification: 'store_id' };
    const h = host((m, say) => { if (m.storeHint === 'a1') say('search-part', { index: 0, context: elsewhere }); else all(m, say); }, 20);
    expect(brief((await run(h, batch, plan)).outcomes)).toEqual([['a1', 3, 0, 'wrong_store'], ['b2', 3, 3, '']]);
  });
  it('does not take products that cannot be used for an answer, and asks the rest all the same', async () => {
    for (const extension of [batch, single]) {
      const h = host((m, say) => {
        const answer = (query: string) => (m.storeHint === 'a1' && query === 'beurre' ? { skipped: 12 } : {});
        if (m.queries) { m.queries.forEach((query, index) => say('search-part', { index, ...answer(query) })); say('search-done'); } else say('search-results', answer(m.query!));
      });
      const { outcomes, read, progress, ends } = await run(h, extension, plan);
      expect(read).toEqual([['a1', 'lait'], ['a1', 'café'], ['b2', 'lait'], ['b2', 'beurre'], ['b2', 'café']]);
      expect(brief(outcomes)).toEqual([['a1', 3, 2, 'unreadable'], ['b2', 3, 3, '']]);
      expect(ends).toEqual(outcomes);
      expect(progress.slice(0, 4).map(at => [at.search, at.query])).toEqual([[1, 'lait'], [2, 'beurre'], [3, 'café'], [3, 'café']]);
    }
  });
  it('keeps the reason of a store that fails after products that cannot be used', async () => {
    const h = host((_, say) => { say('search-part', { index: 0, skipped: 3 }); say('aborted', { reason: 'challenge' }); });
    expect(brief((await run(h, batch, [plan[0]!])).outcomes)).toEqual([['a1', 3, 0, 'challenge']]);
  });
  it('stops when the visitor says so: what was read stays, nothing more is asked', async () => {
    const stop = new AbortController();
    const h = host((_, say) => { say('search-part', { index: 0 }); stop.abort(); say('search-part', { index: 1 }); });
    const { outcomes, read } = await run(h, batch, plan, stop.signal);
    expect(read).toEqual([['a1', 'lait']]);
    expect(brief(outcomes)).toEqual([['a1', 3, 1, 'cancelled'], ['b2', 3, 0, 'not_reached']]);
    expect(h.sent.map(m => m.type)).toEqual(['search', 'cancel']);
    expect(h.listeners.size).toBe(0);
    const before = new AbortController(); before.abort();
    const none = host(all);
    expect(brief((await run(none, batch, plan, before.signal)).outcomes)).toEqual([['a1', 3, 0, 'not_reached'], ['b2', 3, 0, 'not_reached']]);
    expect(none.sent).toHaveLength(0);
  });
  it('does not go on when the extension cannot take more, or was stopped from the tab of the shop', async () => {
    for (const reason of ['busy', 'extension_stopped', 'cancelled']) {
      const h = host((_, say) => say('aborted', { reason }));
      expect(brief((await run(h, batch, plan)).outcomes), reason).toEqual([['a1', 3, 0, reason], ['b2', 3, 0, reason === 'busy' ? 'busy' : 'not_reached']]);
      expect(h.searches()).toHaveLength(1);
    }
  });
  it('goes on when the page fails to keep an answer, and does not search a store the extension does not know', async () => {
    const h = host(all);
    const outcomes = await searchList(h.win, batch, [{ store: { ...a, channel: 'delivery' }, groups: [['lait']] }, { store: b, groups: [['lait'], ['café']] }], new AbortController().signal,
      { result: () => { throw new Error('storage'); } });
    expect(brief(outcomes)).toEqual([['a1', 1, 0, 'unsupported'], ['b2', 2, 2, '']]);
  });
  it('asks who acts on the site at each store', async () => {
    const asked: string[] = [], steps: string[] = [];
    const h = host((m, say) => { say('step', { seq: 1, state: 'running', text: 'Recherche 1 sur 2' }); all(m, say); });
    await searchList(h.win, { ...batch, guidance: true }, [{ store: a, groups: [['lait', 'café']] }, { store: b, groups: [['lait']] }], new AbortController().signal,
      { result: () => {}, guide: store => { asked.push(store.key); return { mode: 'manual', onStep: step => { steps.push(`${store.key} ${step.text}`); } }; } });
    expect(asked).toEqual(['a1', 'b2']);
    expect(h.searches().map(m => m.guidance)).toEqual(['manual', 'manual']);
    expect(steps).toEqual(['a1 Recherche 1 sur 2', 'b2 Recherche 1 sur 2']);
  });
});

describe('several retailers at the same time', () => {
  const of = (brand: string, key: string): Store => ({ ...shop(key), brand, name: `${brand} ${key}` });
  const able: ExtensionInfo = { ...batch, parallel: true, allPages: true, searchTargets: ['auchan', 'coursesu'].map(adapter => ({ adapter, channel: 'drive', selection: 'saved_store' as const })) };
  const u = of('coursesu', 'u1'), v = of('coursesu', 'u2'), plan = [a, u, b, v].map(store => ({ store, groups: [['lait'], ['café']] }));
  /** An extension that takes one request for each retailer, and answers each one when `next` is called. */
  function many(reply?: (m: Sent, say: (type: string, more?: Record<string, unknown>) => void) => void) {
    const listeners = new Set<(e: ProbeMessage) => void>(), open = new Map<string, Sent>(), sent: Sent[] = [], twice: string[] = [];
    const say = (m: Sent) => (type: string, more: Record<string, unknown> = {}) => {
      if (['aborted', 'search-done'].includes(type) && open.get(String(m.adapter)) === m) open.delete(String(m.adapter));
      const data = { source: 'pc-ext', id: m.id, connector_id: m.connector_id, revision: m.revision, type,
        ...(type === 'search-part' ? { context: { name: 'x', store_key: m.storeHint, channel: 'drive', verified: true, channel_verified: true, identification: 'store_id' }, items: [], partial: false, skipped: 0 } : {}), ...more };
      [...listeners].forEach(fn => fn({ data, source: win, origin: win.location.origin }));
    };
    const win: ProbeHost = { location: { origin: 'https://client.example' }, setTimeout, clearTimeout, addEventListener: (_, fn) => { listeners.add(fn); }, removeEventListener: (_, fn) => { listeners.delete(fn); },
      postMessage: message => {
        const m = message as Sent; sent.push(m);
        if (m.type === 'cancel') { const was = [...open.values()].find(({ id }) => id === m.id); if (was) queueMicrotask(() => say(was)('aborted', { reason: 'cancelled' })); }
        if (m.type !== 'search') return;
        if (open.has(String(m.adapter))) twice.push(String(m.storeHint));
        open.set(String(m.adapter), m);
        if (reply) queueMicrotask(() => reply(m, say(m)));
      } };
    return { win, sent, open, twice, next: (adapter: string) => { const m = open.get(adapter)!; all(m, say(m)); }, say: (adapter: string, type: string, more = {}) => say(open.get(adapter)!)(type, more),
      searches: () => sent.filter(m => m.type === 'search').map(m => [m.storeHint, ...m.queries!]) };
  }
  const go = (h: ReturnType<typeof many>, signal = new AbortController().signal, hooks: Partial<Parameters<typeof searchList>[4]> = {}) => searchList(h.win, able, plan, signal, { result: () => {}, ...hooks }, 1000, true);
  const settled = () => new Promise(resolve => setTimeout(resolve));

  it('makes one line for each retailer, or a single one', () => {
    expect(lanes(plan, true).map(line => line.map(([at, { store }]) => [at, store.key]))).toEqual([[[0, 'a1'], [2, 'b2']], [[1, 'u1'], [3, 'u2']]]);
    expect(lanes(plan, false).map(line => line.map(([at]) => at))).toEqual([[0, 1, 2, 3]]);
  });
  it('never has two searches at the same retailer, whatever the pace of the others', async () => {
    const h = many(), places: string[] = [], done = go(h, undefined, { progress: ({ shop, shops, store, query }) => { places.push(`${shop}/${shops} ${store.key} ${query}`); } });
    expect(h.searches()).toEqual([['a1', 'lait'], ['u1', 'lait']]);
    // U goes through its two stores while Auchan is still at its first search.
    for (let n = 0; n < 4; n++) { h.next('coursesu'); await settled(); }
    expect(h.searches().slice(2)).toEqual([['u1', 'café'], ['u2', 'lait'], ['u2', 'café']]);
    expect([...h.open.keys()]).toEqual(['auchan']);
    for (let n = 0; n < 4; n++) { h.next('auchan'); await settled(); }
    expect(brief(await done)).toEqual([['a1', 2, 2, ''], ['u1', 2, 2, ''], ['b2', 2, 2, ''], ['u2', 2, 2, '']]);
    expect(h.twice).toEqual([]);
    expect(places.slice(0, 3)).toEqual(['1/4 a1 lait', '2/4 u1 lait', '2/4 u1 café']);
  });
  it('stops everywhere when the visitor stops it, here or in the tab of one shop', async () => {
    for (const here of [true, false]) {
      const h = many(), stop = new AbortController(), done = go(h, stop.signal);
      await settled();
      if (here) stop.abort(); else h.say('auchan', 'aborted', { reason: 'cancelled' });
      expect(brief(await done), String(here)).toEqual([['a1', 2, 0, 'cancelled'], ['u1', 2, 0, 'cancelled'], ['b2', 2, 0, 'not_reached'], ['u2', 2, 0, 'not_reached']]);
      expect(h.searches()).toHaveLength(2);
      expect(h.sent.filter(m => m.type === 'cancel').map(m => m.id)).toHaveLength(here ? 2 : 1);
    }
  });
  it('goes on with the others when a shop fails, or when the extension is busy with one retailer', async () => {
    const failing = (reason: string) => many((m, say) => { if (m.storeHint === 'a1') say('aborted', { reason }); else all(m, say); });
    expect(brief(await go(failing('challenge')))).toEqual([['a1', 2, 0, 'challenge'], ['u1', 2, 2, ''], ['b2', 2, 2, ''], ['u2', 2, 2, '']]);
    expect(brief(await go(failing('busy')))).toEqual([['a1', 2, 0, 'busy'], ['u1', 2, 2, ''], ['b2', 2, 0, 'busy'], ['u2', 2, 2, '']]);
  });
  it('stays one store after the other when it is not asked for', async () => {
    const h = many(), done = searchList(h.win, able, plan, new AbortController().signal, { result: () => {} }, 1000);
    await settled();
    expect(h.searches()).toEqual([['a1', 'lait']]);
    for (let n = 0; n < 8; n++) { h.next([...h.open.keys()][0]!); await settled(); }
    expect(brief(await done).every(([, , read]) => read === 2)).toBe(true);
  });
  it('asks for every page, and gives a search that goes on all its time at each page', async () => {
    vi.useFakeTimers();
    try {
      const h = many(), done = searchList(h.win, { ...able, guidance: true }, [plan[0]!], new AbortController().signal, { result: () => {}, guide: () => ({ mode: 'auto', onStep: () => {} }) }, 1000);
      await vi.advanceTimersByTimeAsync(0);
      expect(h.sent[0]).toMatchObject({ all_pages: true });
      for (let page = 2; page < 8; page++) { await vi.advanceTimersByTimeAsync(900); h.say('auchan', 'step', { seq: page, state: 'running', text: `Je lis la page ${page}.` }); }
      h.next('auchan'); await vi.advanceTimersByTimeAsync(900); h.next('auchan'); await vi.advanceTimersByTimeAsync(0);
      expect(brief(await done)).toEqual([['a1', 2, 2, '']]);
      // A shop that says the same thing again and again is stuck.
      const stuck = many(), left = searchList(stuck.win, { ...able, guidance: true }, [plan[0]!], new AbortController().signal, { result: () => {}, guide: () => ({ mode: 'auto', onStep: () => {} }) }, 1000);
      for (let seq = 1; seq < 3; seq++) { stuck.say('auchan', 'step', { seq, state: 'running', text: 'J’attends les produits.' }); await vi.advanceTimersByTimeAsync(600); }
      expect(stuck.sent.at(-1)?.type).toBe('cancel'); await vi.advanceTimersByTimeAsync(LEAVING_LIMIT); expect(brief(await left)).toEqual([['a1', 2, 0, 'timeout']]);
      // Nor is it asked without the steps, which alone tell that it goes on, or of an older extension.
      const silent = many(all); await searchList(silent.win, able, [plan[0]!], new AbortController().signal, { result: () => {} }, 1000);
      expect(silent.sent[0]).not.toHaveProperty('all_pages');
      const older = host(all); await run(older, batch, [{ store: a, groups: [['lait']] }]);
      expect(older.sent[0]).not.toHaveProperty('all_pages');
    } finally { vi.useRealTimers(); }
  });
});

describe('the text of a step in a search of the list', () => {
  it('leaves out the count of the extension, which is the one of a single request', () => {
    expect(['Recherche 2 sur 5. Lecture des produits', 'Recherche 2 sur 5 · Ouverture du site', 'recherche 10 sur 10 : Attente', 'Recherche 2 sur 5', 'Recherche 2 sur 5.', 'Ouverture du site',
      'Recherche de 2 produits', 'Recherche 1 sur 2 : dans la barre du magasin, cherchez ce produit.', 'Recherche 2 sur 2 : écrivez l’adresse.'].map(stepText)).toEqual(['Lecture des produits', 'Ouverture du site', 'Attente', '', '', 'Ouverture du site', 'Recherche de 2 produits',
      'Dans la barre du magasin, cherchez ce produit.', 'Écrivez l’adresse.']);
  });
});
