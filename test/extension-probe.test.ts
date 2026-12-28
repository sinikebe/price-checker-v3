import { describe, expect, it } from 'vitest';
import { diagnostic, parsePong, probe, resultState, siteKind } from '../public/app/extension-probe.js';

const expected = { version: '0.14.0', revision: 'a'.repeat(40), origin: 'https://client.example', origins: ['https://client.example', 'https://dev.client.example'], preview_domain: 'client.example' };
const pong = (id: string) => ({
  source: 'pc-ext', type: 'pong', id, connector_id: 'basket_browser',
  version: expected.version, revision: expected.revision,
  search: { version: 1, targets: [{ adapter: 'auchan' }, { adapter: 'auchan' }, { adapter: 'coursesu' }] },
  store_locator: { version: 1, targets: [{ adapter: 'carrefour' }] },
});

describe('extension connection test', () => {
  it('allows both fixed sites and exact HTTPS preview origins, never adjacent hosts or ports', () => {
    expect(siteKind(expected.origin, expected)).toBe('base');
    expect(siteKind('https://dev.client.example', expected)).toBe('base');
    expect(siteKind('https://branch.client.example', expected)).toBe('preview');
    for (const origin of ['https://branch.client.example:444','http://branch.client.example','https://branch.client.example.evil.test','https://a.b.client.example','https://-bad.client.example','https://branch.client.example/path']) expect(siteKind(origin,expected)).toBe('unsupported');
  });
  it('accepts the documented handshake and keeps only bounded public diagnostics', () => {
    const info = parsePong({ ...pong('test'), cookie: 'private', address: 'private', token: 'private' }, 'test')!;
    expect(info.search).toEqual(['Auchan', 'U']);
    expect(info.stores).toEqual(['Carrefour']);
    const report = diagnostic('connected', [info], expected);
    expect(report).toContain(expected.version);
    expect(report).not.toContain('private');
    expect(Object.keys(info).sort()).toEqual(['revision', 'search', 'searchTargets', 'stores', 'targets', 'version']);
  });

  it('knows whether the extension says its steps, and takes anything else for an extension without them', () => {
    const guided = (guidance?: unknown) => parsePong({ ...pong('test'), guidance }, 'test')!.guidance;
    expect(guided({ version: 1, modes: ['auto', 'manual'] })).toBe(true);
    for (const other of [undefined, null, 'auto', { version: 2, modes: ['auto', 'manual'] }, { version: 1 }, { version: 1, modes: ['auto'] }, { version: 1, modes: 'auto manual' }]) expect(guided(other)).toBeUndefined();
  });

  it('rejects unrelated IDs, unexpected protocols and injected labels', () => {
    expect(parsePong(pong('old'), 'new')).toBeNull();
    for (const change of [
      { source: 'elsewhere' }, { connector_id: 'other' }, { version: '<img>' },
      { revision: 'bad' }, { search: { version: 2, targets: [] } },
      { search: { version: 1, targets: Array(33).fill({ adapter: 'auchan' }) } },
    ]) expect(parsePong({ ...pong('test'), ...change }, 'test')).toBeNull();
    const info = parsePong({ ...pong('test'), search: { version: 1, targets: [{ adapter: '<img>' }, { adapter: '__proto__' }] } }, 'test');
    expect(info?.search).toEqual([]);
  });

  it('distinguishes no response, incompatible, wrong revision and duplicate installs', () => {
    const info = parsePong(pong('test'), 'test')!;
    expect(resultState([], false, expected)).toBe('absent');
    expect(resultState([], true, expected)).toBe('incompatible');
    expect(resultState([info], false, expected)).toBe('connected');
    expect(resultState([{ ...info, revision: 'b'.repeat(40) }], false, expected)).toBe('different-package');
    expect(resultState([info, info], false, expected)).toBe('multiple');
    expect(resultState([info], true, expected)).toBe('multiple');
  });

  it('accepts a compatible beta version regardless of the shared ZIP revision', () => {
    const info = parsePong({ ...pong('test'), version: '0.18.1', revision: 'c'.repeat(40),
      search: { version: 1, manual_cache: 1, targets: [{ adapter: 'auchan', channel: 'drive', selection: 'saved_store', product_origin: 'https://www.auchan.fr' }] },
      store_locator: { version: 1, targets: [{ adapter: 'auchan', channel: 'drive', site_origin: 'https://www.auchan.fr' }] },
    }, 'test')!;
    expect(resultState([info], false, expected)).toBe('compatible');
    expect(resultState([info, info], false, expected)).toBe('multiple');
    expect(resultState([{ ...info, manualCache: undefined }], false, expected)).toBe('different-package');
    expect(resultState([{ ...info, targets: [] }], false, expected)).toBe('different-package');
  });

  it('listens before ping, ignores foreign senders, bounds replies and removes its listener', async () => {
    let listener: ((e: unknown) => void) | null = null;
    let removed = false;
    const win = {
      location: { origin: expected.origin },
      setTimeout, clearTimeout,
      addEventListener: (_type: string, callback: (e: unknown) => void) => { listener = callback; },
      removeEventListener: (_type: string, callback: (e: unknown) => void) => { removed = listener === callback; listener = null; },
      postMessage: (message: { id: string, type: string }, target: string) => {
        expect(listener).not.toBeNull();
        expect(message.type).toBe('ping');
        expect(target).toBe(expected.origin);
        listener!({ source: {}, origin: expected.origin, data: pong(message.id) });
        listener!({ source: win, origin: 'https://foreign.example', data: pong(message.id) });
        listener!({ source: win, origin: expected.origin, data: pong('old') });
        listener!({ source: win, origin: expected.origin, data: pong(message.id) });
      },
    };
    const result = await probe(win as unknown as Parameters<typeof probe>[0], 1);
    expect(result.replies).toHaveLength(1);
    expect(result.invalid).toBe(false);
    expect(removed).toBe(true);
  });
});
