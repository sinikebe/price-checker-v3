import { describe, expect, it } from 'vitest';
import { locatorTargets } from '../public/app/retailers.js';
import { MIN_ADDRESS, beyondRadius, parseStore, parseLocations, parseSelection, parsePreferences, storeId, toggleStore, withinRadius, type Store } from '../public/app/stores.js';
const from = '75001 Paris';
const card = { key: '00123', name: 'Magasin exemple', address: '1 rue Exemple 75001 Paris', distance_km: 2,
  channel: 'drive' as const, services: ['Drive'], identification: 'store_id' as const };
const store = parseStore(card, 'intermarche', 'drive', from)!;
const reply = (stores: unknown[]) => ({kind: 'stores', address: from, stores, partial: false, skipped: 0, source_url: 'https://www.intermarche.com/accueil'});

describe('real store choices', () => {
  it('keeps opaque IDs and separates brands, modes and delivery areas', () => {
    const delivery = parseStore({...card, channel: 'delivery'}, 'intermarche', 'delivery', from)!;
    const other = parseStore(card, 'coursesu', 'drive', from)!;
    expect(store.key).toBe('00123');
    const selected = toggleStore(toggleStore([store], delivery), other);
    expect(new Set(selected.map(storeId)).size).toBe(3);
    expect(toggleStore(selected, store)).toEqual([delivery, other]);
    expect(parseSelection(JSON.stringify(selected))).toEqual(selected);
  });
  it('rejects mocks, malformed data, private extra fields and contradictory identities', () => {
    expect(parseSelection('oops')).toEqual([]);
    expect(parseSelection(JSON.stringify([{id: 'alpha-1', brand:'alpha', name:'mock', city:'Paris', postcode:'75001'}]))).toEqual([]);
    expect(parseSelection(JSON.stringify([store, store, {...store, cookie:'secret'}]))).toEqual([store]);
    expect(parseSelection(JSON.stringify([store, {...store, name:'Different place'}]))).toEqual([]);
    expect(parseSelection(JSON.stringify([{...store, searched_from:undefined}]))).toEqual([]);
    for (const distance_km of [undefined, -1, Infinity, NaN, '2', null]) expect(parseStore({...card,distance_km}, 'intermarche', 'drive', from)).toBeNull();
  });
  it('filters drive by distance, never delivery; reads back the public delivery context', () => {
    const area = parseStore({...card, key:'delivery-zone', channel:'delivery', distance_km:null, identification:'delivery_area',
      delivery_area:{city:'Paris',postcode:'75001'}}, 'coursesu','delivery',from)!;
    const physical = parseStore({...card, channel:'delivery',distance_km:20}, 'intermarche','delivery',from)!;
    expect(withinRadius([store,area,physical],1)).toEqual([area,physical]);
    expect(parseSelection(JSON.stringify([area]))).toEqual([area]);
    expect(parseStore({...area, delivery_area:undefined},'coursesu','delivery',from)).toBeNull();
    expect(parseStore({...area, distance_km:0},'coursesu','delivery',from)).toBeNull();
  });
  it('preserves city distance provenance and original search without leaking extra fields', () => {
    const v = parseStore({...card,distance_origin:{label:from,precision:'city',token:'secret'},cookie:'secret'},'auchan','drive','1 rue Exemple 75001 Paris')!;
    expect(v.distance_origin).toEqual({label:from,precision:'city'});
    expect(v.searched_from).toBe('1 rue Exemple 75001 Paris');
    expect(JSON.stringify(v)).not.toContain('secret');
  });
  it('validates reply origin, suggestions, channels and partial or conflicting results', () => {
    expect(parseLocations({...reply([]),source_url:'https://evil.example'},'intermarche','drive',from)).toBeNull();
    expect(parseLocations({...reply([]),source_url:'https://user:pass@www.intermarche.com/'},'intermarche','drive',from)).toBeNull();
    expect(parseLocations({...reply([]),kind:'addresses', addresses:[from,from]},'intermarche','drive',from)).toEqual({kind:'addresses',addresses:[from]});
    const result = parseLocations(reply([card,{...card,key:'bad',channel:'delivery'}, {...card,key:'conflict'}, {...card,key:'conflict',address:'Elsewhere'}]),'intermarche','drive',from)!;
    expect(result.kind).toBe('stores');
    if(result.kind==='stores') { expect(result.stores).toEqual([store]); expect(result.partial).toBe(true); expect(result.skipped).toBe(3); }
    expect(parseLocations(reply([]),'intermarche','drive',from)).toMatchObject({kind:'stores',stores:[],partial:false});
  });
  it('keeps, for the address a store was searched from, the shortest one the extension accepts', () => {
    expect(MIN_ADDRESS).toBe(5);
    expect(parseStore(card, 'intermarche', 'drive', 'Lyon')).toBeNull();
    expect(parseStore(card, 'intermarche', 'drive', 'Paris')?.searched_from).toBe('Paris');
  });
  it('reads a short label in a reply, without offering it as a choice to send back', () => {
    expect(parseLocations({...reply([]), kind:'addresses', addresses:[from, 'Lyon', 'Paris']}, 'intermarche', 'drive', from)).toEqual({kind:'addresses', addresses:[from, 'Paris']});
    expect(parseLocations({...reply([]), kind:'addresses', addresses:[from, '']}, 'intermarche', 'drive', from)).toBeNull();
    expect(parseLocations({...reply([card]), address:'Lyon'}, 'intermarche', 'drive', from)).toMatchObject({kind:'stores', address:'Lyon', stores:[{key:'00123'}]});
    expect(parseLocations({...reply([]), address:''}, 'intermarche', 'drive', from)).toBeNull();
  });
  it('counts the drives the chosen distance hides', () => {
    const at = (key: string, distance_km: number) => parseStore({...card, key, distance_km}, 'intermarche', 'drive', from)!;
    const delivery = parseStore({...card, key:'home', channel:'delivery', distance_km:30}, 'intermarche', 'delivery', from)!;
    const results = [at('a', 2), at('b', 5), at('c', 5.01), at('d', 20), delivery];
    expect(beyondRadius(results, 5, [])).toBe(2);
    expect(beyondRadius(results, 5, [at('d', 20)])).toBe(1);
    expect(beyondRadius(results, 20, [])).toBe(0);
    expect(beyondRadius([delivery], 1, [])).toBe(0);
  });
  it('bounds local choices and restores valid preferences', () => {
    const many: Store[] = Array.from({length:201},(_,i)=>({...store,key:String(i)}));
    expect(parseSelection(JSON.stringify(many))).toHaveLength(200);
    expect(toggleStore(many.slice(0,200),many[200]!)).toHaveLength(200);
    expect(parsePreferences(JSON.stringify({address:from,radius:10}))).toEqual({address:from,radius:10});
    expect(parsePreferences('{')).toEqual({address:'',radius:5});
    expect(parsePreferences('{"radius":-1}').radius).toBe(5);
  });
  it('uses only advertised, known retailer/mode capabilities', () => {
    const t={adapter:'carrefour',channel:'drive',site_origin:'https://www.carrefour.fr'};
    expect(locatorTargets({version:1,targets:[t,t,{...t,channel:'store'},{...t,site_origin:'https://evil.example'}]})).toEqual([{adapter:'carrefour',channel:'drive',city:false}]);
    expect(locatorTargets({version:2,targets:[t]})).toEqual([]);
    expect(locatorTargets({version:1,targets:[{...t,adapter:'__proto__'}]})).toEqual([]);
  });
});

describe('a store that came with a shared list', () => {
  it('is read without where its visitor looked from, nor how far it is', () => {
    const bare = parseStore({ ...card, distance_km: null }, 'intermarche', 'drive', '');
    expect(bare).toMatchObject({ key: '00123', distance_km: null, searched_from: '' });
    expect(parseSelection(JSON.stringify([bare]))).toEqual([bare]);
    // What the extension answers still has to say them.
    expect(parseStore({ ...card, distance_km: null }, 'intermarche', 'drive', from)).toBeNull();
    expect(parseStore({ ...card, distance_km: undefined }, 'intermarche', 'drive', '')).toBeNull();
  });
});
