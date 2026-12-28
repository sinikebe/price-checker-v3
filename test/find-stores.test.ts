import { describe, expect, it } from 'vitest';
import { findStores, nearestFirst, pickAddress, sameTown, targetsFor, townKey } from '../public/app/find-stores.js';
import type { ProbeHost, ProbeMessage, ExtensionInfo } from '../public/app/extension-probe.js';
import type { Store } from '../public/app/stores.js';

const ORIGINS: Record<string, string> = { carrefour: 'https://www.carrefour.fr', auchan: 'https://www.auchan.fr', intermarche: 'https://www.intermarche.com', coursesu: 'https://www.coursesu.com' };
// Announced in another order than the site's, with one way that is not asked for.
const extension: ExtensionInfo = { version: '0.17.2', revision: 'a'.repeat(40), search: [], stores: [], targets: [
  { adapter: 'intermarche', channel: 'drive', city: false }, { adapter: 'auchan', channel: 'drive', city: true },
  { adapter: 'carrefour', channel: 'drive', city: false }, { adapter: 'auchan', channel: 'delivery', city: true },
] };
const TOWN = '25000 Besançon';
const card = (key: string, name: string, distance_km: number) => ({ key, channel: 'drive', name, address: '1 rue Inventée, 25000 Besançon', distance_km, services: [], identification: 'store_id' });
const tick = () => new Promise(resolve => setTimeout(resolve));

/** A window where a fake extension answers by hand, as in store-locator.test.ts. */
function host() {
  const listeners = new Set<(e: ProbeMessage) => void>();
  const sent: Record<string, unknown>[] = [];
  let broken = false;
  const win: ProbeHost = {
    location: { origin: 'https://client.example' }, setTimeout, clearTimeout,
    addEventListener: (_, fn) => { listeners.add(fn); }, removeEventListener: (_, fn) => { listeners.delete(fn); },
    postMessage: m => { if (broken) throw new Error('gone'); sent.push(m as Record<string, unknown>); },
  };
  const asked = () => sent.filter(m => m.type === 'locate-stores');
  /** Answers the last request. */
  const reply = (changes: Record<string, unknown>) => {
    const request = asked().at(-1)!;
    const data = { ...request, source: 'pc-ext', source_url: ORIGINS[String(request.adapter)] + '/', ...changes };
    for (const fn of [...listeners]) fn({ data, source: win, origin: win.location.origin });
  };
  const stores = (cards: unknown[]) => reply({ type: 'store-locations', kind: 'stores', address: TOWN, stores: cards, partial: false, skipped: 0 });
  const addresses = (list: string[]) => reply({ type: 'store-locations', kind: 'addresses', addresses: list });
  return { win, sent, asked, reply, stores, addresses, listeners, breakIt: () => { broken = true; } };
}
function search(h: ReturnType<typeof host>, more: Partial<Parameters<typeof findStores>[2]> = {}) {
  let told = 0;
  const finder = findStores(h.win, extension, { channel: 'drive', address: TOWN, ...more }, () => { told++; });
  const states = () => finder.lines.map(line => `${line.target.adapter}:${line.state}`);
  return { finder, states, told: () => told };
}

describe('the town typed and the towns a site proposes', () => {
  it('compares postcode and name, case, accents and order aside', () => {
    expect(townKey('Besançon (25000)')).toBe('25000 besancon');
    expect(sameTown('25000 Besançon', 'BESANCON 25000')).toBe(true);
    expect(sameTown('25000 besancon', 'Besançon, 25000, France')).toBe(true);
    expect(sameTown('42000 Saint-Étienne', 'Saint Etienne (42000)')).toBe(true);
    expect(sameTown('25000 Besançon', '25000 Besançon Centre')).toBe(false);
    expect(sameTown('25000 Besançon', '25480 Besançon')).toBe(false);
    expect(sameTown('Besançon', 'Besançon 25000')).toBe(false);
    expect(sameTown('25000', '25000 Besançon')).toBe(false);
    expect(sameTown(' , ', '()')).toBe(false);
  });
  it('picks the proposal that is what was typed, and nothing otherwise', () => {
    expect(pickAddress(TOWN, ['Besançon Centre 25000', 'Besançon (25000)', 'BESANCON 25000'])).toBe('Besançon (25000)');
    expect(pickAddress(TOWN, ['Besançon Centre 25000', 'Besançon Ouest 25000'])).toBeNull();
    expect(pickAddress(TOWN, [])).toBeNull();
  });
});

describe('one list for all the retailers', () => {
  it('asks only the retailers announced for the way, in the order of the site', () => {
    expect(targetsFor(extension, 'drive').map(t => t.adapter)).toEqual(['carrefour', 'auchan', 'intermarche']);
    expect(targetsFor(extension, 'delivery').map(t => t.adapter)).toEqual(['auchan']);
    expect(targetsFor({ ...extension, targets: [] }, 'drive')).toEqual([]);
  });
  it('puts the nearest first and what has no distance last', () => {
    const store = (key: string, name: string, distance_km: number | null) => ({ key, name, distance_km }) as Store;
    expect(nearestFirst([store('a', 'Zed', 2), store('b', 'Loin', null), store('c', 'Bis', 0.6), store('d', 'Abc', 2)]).map(s => s.key)).toEqual(['c', 'd', 'a', 'b']);
  });
});

describe('the search of stores around a town', () => {
  it('asks one retailer at a time and gives the stores of each as soon as it answers', async () => {
    const h = host(), { finder, states } = search(h);
    finder.start();
    await tick();
    expect(states()).toEqual(['carrefour:running', 'auchan:pending', 'intermarche:pending']);
    expect(h.asked()).toHaveLength(1);
    expect(h.asked()[0]).toMatchObject({ adapter: 'carrefour', channel: 'drive', address: TOWN });
    expect(finder.busy).toBe(true);
    h.stores([card('c1', 'Carrefour Inventé', 2.5)]);
    await tick();
    expect(states()).toEqual(['carrefour:done', 'auchan:running', 'intermarche:pending']);
    expect(finder.lines[0].stores.map(s => s.name)).toEqual(['Carrefour Inventé']);
    h.stores([]);
    await tick();
    h.stores([card('i1', 'Intermarché Inventé', 0.8)]);
    await finder.settled();
    expect(states()).toEqual(['carrefour:done', 'auchan:done', 'intermarche:done']);
    expect(finder.busy).toBe(false);
    expect(h.asked().map(m => m.adapter)).toEqual(['carrefour', 'auchan', 'intermarche']);
    expect(nearestFirst(finder.lines.flatMap(line => line.stores)).map(s => s.name)).toEqual(['Intermarché Inventé', 'Carrefour Inventé']);
    expect(h.listeners.size).toBe(0);
  });

  it('goes on after a retailer that fails, and asks it again alone', async () => {
    const h = host(), { finder, states } = search(h);
    finder.start();
    await tick();
    h.reply({ type: 'aborted', reason: 'challenge' });
    await tick();
    expect(states()).toEqual(['carrefour:failed', 'auchan:running', 'intermarche:pending']);
    expect(finder.lines[0].reason).toBe('challenge');
    h.reply({ type: 'store-locations', kind: 'stores', stores: 'bad' });
    await tick();
    h.stores([card('i1', 'Intermarché Inventé', 0.8)]);
    await finder.settled();
    expect(states()).toEqual(['carrefour:failed', 'auchan:failed', 'intermarche:done']);
    expect(finder.lines[1].reason).toBe('invalid_response');
    finder.retry('carrefour');
    finder.retry('intermarche');
    await tick();
    expect(states()).toEqual(['carrefour:running', 'auchan:failed', 'intermarche:done']);
    expect(h.asked()).toHaveLength(4);
    h.stores([card('c1', 'Carrefour Inventé', 2.5)]);
    await finder.settled();
    expect(states()).toEqual(['carrefour:done', 'auchan:failed', 'intermarche:done']);
    expect(finder.lines[0].reason).toBe('');
  });

  it('takes by itself the proposal that is the town typed', async () => {
    const h = host(), { finder, states } = search(h);
    finder.start();
    await tick();
    h.addresses(['Besançon Centre (25000)', 'BESANCON (25000)']);
    await tick();
    // The same retailer goes on before the next one.
    expect(states()).toEqual(['carrefour:running', 'auchan:pending', 'intermarche:pending']);
    expect(h.asked()).toHaveLength(2);
    expect(h.asked()[1]).toMatchObject({ adapter: 'carrefour', address: TOWN, selected_address: 'BESANCON (25000)' });
    // A site that asks again is not answered twice in the visitor's name.
    h.addresses(['BESANCON (25000)', 'Besançon Centre (25000)']);
    await tick();
    expect(states()).toEqual(['carrefour:asking', 'auchan:running', 'intermarche:pending']);
    expect(h.asked()).toHaveLength(3);
  });

  it('asks the visitor when no proposal is the town typed, while the others go on', async () => {
    const h = host(), { finder, states } = search(h);
    finder.start();
    await tick();
    h.addresses(['Besançon Centre (25000)', 'Besançon Ouest (25000)']);
    await tick();
    expect(states()).toEqual(['carrefour:asking', 'auchan:running', 'intermarche:pending']);
    expect(finder.lines[0].addresses).toEqual(['Besançon Centre (25000)', 'Besançon Ouest (25000)']);
    finder.choose('carrefour', 'Une autre ville');
    finder.choose('carrefour', 'Besançon Ouest (25000)');
    expect(states()).toEqual(['carrefour:pending', 'auchan:running', 'intermarche:pending']);
    h.stores([card('a1', 'Auchan Inventé', 4)]);
    await tick();
    h.stores([card('i1', 'Intermarché Inventé', 0.8)]);
    await tick();
    // The answer comes after those that waited already.
    expect(h.asked().at(-1)).toMatchObject({ adapter: 'carrefour', selected_address: 'Besançon Ouest (25000)' });
    h.stores([card('c1', 'Carrefour Inventé', 2.5)]);
    await finder.settled();
    expect(states()).toEqual(['carrefour:done', 'auchan:done', 'intermarche:done']);
  });

  it('says that a site knows no such town when it proposes nothing', async () => {
    const h = host(), { finder } = search(h);
    finder.start();
    await tick();
    h.addresses([]);
    await tick();
    expect(finder.lines[0]).toMatchObject({ state: 'failed', reason: 'no_location' });
    expect(finder.lines[1].state).toBe('running');
  });

  it('stops everything when the visitor stops, and keeps what was received', async () => {
    const h = host(), { finder, states } = search(h);
    finder.start();
    await tick();
    h.stores([card('c1', 'Carrefour Inventé', 2.5)]);
    await tick();
    finder.stop();
    await finder.settled();
    expect(states()).toEqual(['carrefour:done', 'auchan:stopped', 'intermarche:stopped']);
    expect(h.sent.map(m => m.type)).toEqual(['locate-stores', 'locate-stores', 'cancel']);
    expect(finder.lines[0].stores).toHaveLength(1);
    expect(finder.busy).toBe(false);
    expect(h.listeners.size).toBe(0);
    finder.retry('intermarche');
    await tick();
    expect(states()).toEqual(['carrefour:done', 'auchan:stopped', 'intermarche:running']);
  });

  it('stops everything when the visitor stops in the tab of a store, or when the extension is gone', async () => {
    const h = host(), { finder, states } = search(h);
    finder.start();
    await tick();
    h.reply({ type: 'aborted', reason: 'cancelled' });
    await finder.settled();
    expect(states()).toEqual(['carrefour:stopped', 'auchan:stopped', 'intermarche:stopped']);
    expect(h.asked()).toHaveLength(1);
    expect(finder.gone).toBe(false);

    const other = host(), next = search(other);
    next.finder.start();
    await tick();
    other.breakIt();
    other.reply({ type: 'aborted', reason: 'timeout' });
    await next.finder.settled();
    expect(next.states()).toEqual(['carrefour:failed', 'auchan:failed', 'intermarche:stopped']);
    expect(next.finder.lines[1].reason).toBe('extension_stopped');
    expect(next.finder.gone).toBe(true);
  });

  it('says when a site waits for the visitor, and lets the visitor go on without it', async () => {
    const h = host(), shown: string[] = [], outcomes: string[] = [];
    let leave = () => {};
    const { finder, states } = search(h, {
      guide: target => ({ mode: 'auto', onStep: (step, actions) => { shown.push(`${target.adapter}:${step.state}`); leave = actions.leave; } }),
      ended: (target, answer, reason) => { outcomes.push(`${target.adapter}:${answer ? answer.kind : reason}`); },
    });
    finder.start();
    await tick();
    expect(h.asked()[0]).toMatchObject({ guidance: 'auto' });
    h.reply({ type: 'step', seq: 1, state: 'running', text: 'Ouverture du site' });
    expect(finder.lines[0].waiting).toBe(false);
    h.reply({ type: 'step', seq: 2, state: 'waiting', text: 'Répondez à la vérification', why: 'challenge' });
    expect(finder.lines[0]).toMatchObject({ state: 'running', waiting: true });
    leave();
    h.reply({ type: 'aborted', reason: 'cancelled' });
    await tick();
    expect(states()).toEqual(['carrefour:failed', 'auchan:running', 'intermarche:pending']);
    expect(finder.lines[0]).toMatchObject({ reason: 'skipped', waiting: false });
    h.stores([]);
    await tick();
    h.stores([]);
    await finder.settled();
    expect(shown).toEqual(['carrefour:running', 'carrefour:waiting']);
    expect(outcomes).toEqual(['carrefour:skipped', 'auchan:stores', 'intermarche:stores']);
  });

  it('asks nothing for a way that no retailer announces', async () => {
    const h = host(), finder = findStores(h.win, { ...extension, targets: [] }, { channel: 'drive', address: TOWN }, () => {});
    finder.start();
    await finder.settled();
    expect(finder.lines).toEqual([]);
    expect(h.sent).toHaveLength(0);
  });
});
