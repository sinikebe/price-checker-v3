import { describe, expect, it, vi } from 'vitest';
import { locateStores, locatorError } from '../public/app/store-locator.js';
import type { ProbeHost, ProbeMessage, ExtensionInfo } from '../public/app/extension-probe.js';
import { LEAVING_LIMIT } from '../public/app/steps.js';
const target = {adapter:'auchan',channel:'drive' as const,city:true};
const extension: ExtensionInfo = {version:'0.13.0',revision:'a'.repeat(40),search:[],stores:[],targets:[target]};
function host() {
  const listeners = new Set<(e:ProbeMessage)=>void>();
  const sent: Record<string,unknown>[]=[];
  const win: ProbeHost = {
    location:{origin:'https://client.example'},setTimeout,clearTimeout,
    addEventListener:(_,fn)=>{listeners.add(fn);},removeEventListener:(_,fn)=>{listeners.delete(fn);},
    postMessage:(m,origin)=>{expect(origin).toBe(win.location.origin);sent.push(m as Record<string,unknown>);},
  };
  const emit=(data:Record<string,unknown>,source:unknown=win,origin=win.location.origin)=>listeners.forEach(fn=>fn({data,source,origin}));
  const answer=(changes:Record<string,unknown>={})=>({...sent[0],source:'pc-ext',type:'store-locations',kind:'stores',address:'75001 Paris',stores:[],partial:false,skipped:0,source_url:'https://www.auchan.fr/',...changes});
  return {win,sent,listeners,emit,answer};
}
describe('store discovery protocol',()=>{
  it('correlates origin, window, request, connector and revision and cleans up',async()=>{
    const h=host(), controller=new AbortController();
    const p=locateStores(h.win,extension,target,'75001 Paris',undefined,controller.signal);
    expect(h.sent).toHaveLength(1);
    h.emit(h.answer(),{}); h.emit(h.answer(),h.win,'https://evil.example');
    h.emit(h.answer({id:'stale'})); h.emit(h.answer({revision:'b'.repeat(40)})); h.emit(h.answer({connector_id:'other'}));
    expect(h.listeners.size).toBe(1);
    h.emit(h.answer());
    await expect(p).resolves.toMatchObject({kind:'stores',stores:[]});
    expect(h.listeners.size).toBe(0);
  });
  it('confirms an explicit address and never automatically chooses a suggestion',async()=>{
    const h=host();
    const p=locateStores(h.win,extension,target,'75001 Paris','Paris 75001',new AbortController().signal);
    expect(h.sent[0]?.selected_address).toBe('Paris 75001');
    h.emit(h.answer({kind:'addresses',addresses:['Paris 75001','Autre ville 75001']}));
    await expect(p).resolves.toMatchObject({kind:'addresses'});
    expect(h.sent).toHaveLength(1);
  });
  it('sends no request for an address or a confirmed choice the extension would refuse',async()=>{
    const h=host(), signal=new AbortController().signal;
    await expect(locateStores(h.win,extension,target,'Lyon',undefined,signal)).rejects.toThrow('invalid_request');
    await expect(locateStores(h.win,extension,target,'75001 Paris','Lyon',signal)).rejects.toThrow('invalid_request');
    expect(h.sent).toHaveLength(0);
    const p=locateStores(h.win,extension,target,'Paris','Paris',signal);
    expect(h.sent[0]).toMatchObject({type:'locate-stores',address:'Paris',selected_address:'Paris'});
    h.emit(h.answer()); await p;
    expect(locatorError('invalid_job')).not.toBe(locatorError('anything_else'));
  });
  it('cancels without accepting late replies or retrying',async()=>{
    const h=host(),controller=new AbortController();
    const p=locateStores(h.win,extension,target,'75001 Paris',undefined,controller.signal);
    controller.abort(); h.emit(h.answer());
    await expect(p).rejects.toThrow('cancelled');
    expect(h.sent.map(x=>x.type)).toEqual(['locate-stores','cancel']);
    expect(h.listeners.size).toBe(0);
  });
  it('bounds waits, sends cancel and removes listeners on timeout',async()=>{
    vi.useFakeTimers();
    try {
      const h=host();
      const p=locateStores(h.win,extension,target,'75001 Paris',undefined,new AbortController().signal,100);
      const assertion=expect(p).rejects.toThrow('timeout');
      await vi.advanceTimersByTimeAsync(100 + LEAVING_LIMIT); await assertion;
      expect(h.sent.at(-1)?.type).toBe('cancel'); expect(h.listeners.size).toBe(0);
    } finally {vi.useRealTimers();}
  });
  it('rejects malformed or blocked replies and unsupported requests',async()=>{
    for(const response of [{type:'aborted',reason:'challenge'},{kind:'stores',stores:'bad'}]) {
      const h=host(),p=locateStores(h.win,extension,target,'75001 Paris',undefined,new AbortController().signal);
      h.emit(h.answer(response)); await expect(p).rejects.toThrow(); expect(h.listeners.size).toBe(0);
    }
    const h=host();
    await expect(locateStores(h.win,extension,{...target,channel:'delivery'},'75001 Paris',undefined,new AbortController().signal)).rejects.toThrow('invalid_request');
    expect(h.sent).toHaveLength(0);
  });
});
