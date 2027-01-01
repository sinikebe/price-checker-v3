import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { findProducts, searchError, unavailable } from '../public/app/product-search.js';
import { locateStores, locatorError } from '../public/app/store-locator.js';
import { LEAVING_LIMIT, WAITING_LIMIT, parseStep, stopLabel } from '../public/app/steps.js';
import type { ProbeHost, ProbeMessage, ExtensionInfo } from '../public/app/extension-probe.js';
import type { Actions, Guide, Mode, Step } from '../public/app/steps.js';
import type { Store } from '../public/app/stores.js';

const store: Store = { brand: 'auchan', key: 'id-1', name: 'Auchan Exemple', address: '1 rue Exemple 75001 Paris', channel: 'drive', identification: 'store_id', services: ['Drive'], distance_km: 1, searched_from: '75001 Paris' };
const target = { adapter: 'auchan', channel: 'drive' as const, city: true };
const extension: ExtensionInfo = { version: '0.16.0', revision: 'a'.repeat(40), search: [], stores: [], targets: [target], searchTargets: [{ adapter: 'auchan', channel: 'drive', selection: 'saved_store' }], guidance: true };

function host() {
  const listeners = new Set<(e: ProbeMessage) => void>(), sent: Record<string, unknown>[] = [];
  const win: ProbeHost = { location: { origin: 'https://client.example' }, setTimeout, clearTimeout,
    addEventListener: (_, fn) => { listeners.add(fn); }, removeEventListener: (_, fn) => { listeners.delete(fn); },
    postMessage: (m, origin) => { expect(origin).toBe(win.location.origin); sent.push(m as Record<string, unknown>); } };
  const reply = (data: Record<string, unknown>) => listeners.forEach(fn => fn({ data: { ...sent[0], source: 'pc-ext', ...data }, source: win, origin: win.location.origin }));
  return { win, sent, listeners, reply, types: () => sent.map(m => m.type) };
}
function guide(mode: Mode = 'auto') {
  const seen: Step[] = [], asks: Actions[] = [];
  return { seen, asks, guide: { mode, onStep: (step, actions) => { seen.push(step); asks.push(actions); } } satisfies Guide };
}
/** The two requests that have steps, with the same limit. */
const requests = {
  products: (win: ProbeHost, signal: AbortSignal, g?: Guide) => findProducts(win, extension, store, 'mayonnaise', signal, 1000, g),
  stores: (win: ProbeHost, signal: AbortSignal, g?: Guide) => locateStores(win, extension, target, '75001 Paris', undefined, signal, 1000, g),
};
const answers = {
  products: { type: 'search-results', context: { name: store.name, store_key: store.key, channel: 'drive', verified: true, channel_verified: true, identification: 'store_id' }, items: [], partial: false, skipped: 0 },
  stores: { type: 'store-locations', kind: 'stores', address: '75001 Paris', stores: [], partial: false, skipped: 0, source_url: 'https://www.auchan.fr/' },
};

describe.each(['products', 'stores'] as const)('steps of a request: %s', kind => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('sends the mode and passes the steps on until the answer', async () => {
    const h = host(), g = guide('manual'), p = requests[kind](h.win, new AbortController().signal, g.guide);
    expect(h.sent[0]?.guidance).toBe('manual');
    h.reply({ type: 'step', seq: 1, state: 'running', text: 'Ouverture du site', why: 'cookies', address: 'privée' });
    h.reply({ type: 'step', seq: 2, state: 'waiting', text: 'Choisissez le magasin', why: 'chosen' });
    h.reply({ type: 'step', seq: 2, state: 'running', text: 'déjà reçue' });
    h.reply({ type: 'step', seq: 3, state: 'running', text: 'autre demande', id: 'autre' });
    expect(g.seen).toEqual([{ seq: 1, state: 'running', text: 'Ouverture du site', why: '' }, { seq: 2, state: 'waiting', text: 'Choisissez le magasin', why: 'chosen' }]);
    h.reply(answers[kind]);
    await expect(p).resolves.toBeTruthy();
    h.reply({ type: 'step', seq: 4, state: 'running', text: 'trop tard' });
    expect(g.seen).toHaveLength(2); expect(h.listeners.size).toBe(0);
  });

  it('sends nothing new and ignores the steps for an extension without them', async () => {
    const h = host(), p = requests[kind](h.win, new AbortController().signal), end = expect(p).rejects.toThrow('timeout');
    expect(h.sent[0]).not.toHaveProperty('guidance');
    h.reply({ type: 'step', seq: 1, state: 'waiting', text: 'Choisissez le magasin' });
    await vi.advanceTimersByTimeAsync(1000); expect(h.types()).toEqual([h.types()[0], 'cancel']);
    await vi.advanceTimersByTimeAsync(LEAVING_LIMIT); await end;
  });

  it('asks for the tab of this request only', async () => {
    const h = host(), g = guide(), c = new AbortController(), p = requests[kind](h.win, c.signal, g.guide);
    h.reply({ type: 'step', seq: 1, state: 'waiting', text: 'Choisissez le magasin' });
    g.asks[0]!.showTab();
    expect(h.sent[1]).toEqual({ source: 'pc-app', type: 'show-tab', id: h.sent[0]!.id, connector_id: 'basket_browser', revision: extension.revision });
    c.abort(); await expect(p).rejects.toThrow('cancelled'); expect(h.types().at(-1)).toBe('cancel');
  });

  it('sets its limit aside while the visitor is waited for, then starts it again in full', async () => {
    const h = host(), g = guide(), p = requests[kind](h.win, new AbortController().signal, g.guide), end = expect(p).rejects.toThrow('timeout');
    await vi.advanceTimersByTimeAsync(900);
    h.reply({ type: 'step', seq: 1, state: 'waiting', text: 'a' });
    await vi.advanceTimersByTimeAsync(WAITING_LIMIT - 1);
    h.reply({ type: 'step', seq: 2, state: 'waiting', text: 'b' });
    await vi.advanceTimersByTimeAsync(WAITING_LIMIT - 1);
    h.reply({ type: 'step', seq: 3, state: 'running', text: 'c' });
    await vi.advanceTimersByTimeAsync(600);
    // A step does not push the limit back by itself.
    h.reply({ type: 'step', seq: 4, state: 'running', text: 'd' });
    await vi.advanceTimersByTimeAsync(399); expect(h.types()).not.toContain('cancel');
    await vi.advanceTimersByTimeAsync(1); expect(h.types().at(-1)).toBe('cancel');
    await vi.advanceTimersByTimeAsync(LEAVING_LIMIT); await end;
  });

  it('does not wait for ever for an extension that stopped', async () => {
    const h = host(), g = guide(), p = requests[kind](h.win, new AbortController().signal, g.guide), end = expect(p).rejects.toThrow('timeout');
    h.reply({ type: 'step', seq: 1, state: 'waiting', text: 'a' });
    await vi.advanceTimersByTimeAsync(WAITING_LIMIT); expect(h.types().at(-1)).toBe('cancel');
    await vi.advanceTimersByTimeAsync(LEAVING_LIMIT); await end; expect(h.listeners.size).toBe(0);
  });

  it('leaves a shop once the extension is free, or after a moment', async () => {
    for (const free of [true, false]) {
      const h = host(), g = guide(), p = requests[kind](h.win, new AbortController().signal, g.guide), end = expect(p).rejects.toThrow('skipped');
      h.reply({ type: 'step', seq: 1, state: 'waiting', text: 'a' });
      g.asks[0]!.leave(); expect(h.types().at(-1)).toBe('cancel');
      h.reply({ type: 'step', seq: 2, state: 'running', text: 'b' });
      expect(g.seen).toHaveLength(1); expect(h.listeners.size).toBe(1);
      if (free) h.reply({ type: 'aborted', reason: 'cancelled' }); else await vi.advanceTimersByTimeAsync(LEAVING_LIMIT);
      await end; expect(h.listeners.size).toBe(0);
    }
  });

  it('gives up once the extension is free, and does not take an answer that comes too late', async () => {
    const h = host(), p = requests[kind](h.win, new AbortController().signal), end = expect(p).rejects.toThrow('timeout');
    await vi.advanceTimersByTimeAsync(1000); expect(h.types().at(-1)).toBe('cancel');
    h.reply({ type: 'started' }); h.reply({ type: 'step', seq: 1, state: 'running', text: 'b' });
    await vi.advanceTimersByTimeAsync(0); expect(h.listeners.size).toBe(1);
    h.reply(answers[kind]); await end;
    expect(h.types().filter(type => type === 'cancel')).toHaveLength(1); expect(h.listeners.size).toBe(0);
  });
});

describe('what a step says', () => {
  const step = { seq: 1, state: 'waiting', text: 'Choisissez le magasin', why: 'chosen' };
  it('leaves out a step that is malformed, too long or not newer', () => {
    expect(parseStep(step, 0)).toEqual(step);
    expect(parseStep({ ...step, text: 'x'.repeat(200) }, 0)).not.toBeNull();
    for (const change of [{ seq: 0 }, { seq: 1.5 }, { seq: '1' }, { seq: undefined }, { state: 'done' }, { text: '' }, { text: 'x'.repeat(201) }, { text: 'a\nb' }, { text: 1 }]) expect(parseStep({ ...step, ...change }, 0)).toBeNull();
    // Nothing to read in these: invisible characters, two of which count as letters, or punctuation alone.
    for (const text of ['\u200b\u2060', '\u00ad', '\u3164', '\u115f', '\u2800', '…']) expect(parseStep({ ...step, text }, 0)).toBeNull();
    expect(parseStep({ ...step, text: 'Étape\u00a02\u200b' }, 0)).not.toBeNull();
    expect(parseStep(step, 1)).toBeNull();
  });
  it('keeps what is asked even when the reason is not known', () => {
    for (const why of ['autre', '__proto__', 'constructor', 3, undefined]) expect(parseStep({ ...step, why }, 0)).toEqual({ ...step, why: '' });
  });
  it('says why a search stopped, without copying free text', () => {
    expect(stopLabel('tab_closed')).toBe('Arrêt : onglet fermé');
    expect(stopLabel('other_code')).toBe('Arrêt : other_code');
    for (const reason of ['store_unavailable', 'context_changed', 'context_unconfirmed', 'address_changed', 'no_location', 'store_cards_not_ready', 'extension_stopped', 'site_error', 'interaction_required', 'not_ready']) expect(stopLabel(reason)).not.toContain('_');
    for (const reason of ['1 rue Exemple 75001 Paris', 'x'.repeat(41), '']) expect(stopLabel(reason)).toBe('Arrêt : erreur');
    for (const say of [searchError, locatorError]) for (const reason of ['manual_timeout', 'tab_closed', 'address_changed', 'no_location', 'extension_stopped']) expect(say(reason)).not.toBe(say('anything_else'));
    for (const reason of ['store_unavailable', 'context_changed', 'context_unconfirmed']) expect(searchError(reason)).not.toBe(searchError('anything_else'));
    // Only what nobody can solve in the tab of the shop lets the search go on by itself.
    for (const reason of ['store_unavailable', 'no_location', 'address_changed']) expect(unavailable(reason)).toBe(true);
    for (const reason of ['challenge', 'cookies_required', 'context_changed', 'context_unconfirmed', 'wrong_store', 'manual_timeout', 'tab_closed', 'cancelled', 'busy', 'anything_else']) expect(unavailable(reason)).toBe(false);
  });
});
