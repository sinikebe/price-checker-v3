import {describe,it,expect,vi} from 'vitest';
import {findProducts,keptAge,keptLabel,nothingFound,shopsLabel,shopsNote} from '../public/app/product-search.js';
import type {ProbeHost,ProbeMessage,ExtensionInfo} from '../public/app/extension-probe.js';
import type {Store} from '../public/app/stores.js';
const store:Store={brand:'auchan',key:'id-1',name:'Auchan Exemple',address:'1 rue Exemple 75001 Paris',channel:'drive',identification:'store_id',services:['Drive'],distance_km:1,searched_from:'75001 Paris'};
const extension:ExtensionInfo={version:'0.14.0',revision:'a'.repeat(40),targets:[],search:[],stores:[],searchTargets:[{adapter:'auchan',channel:'drive',selection:'saved_store'}]};
function host(){
 const listeners=new Set<(e:ProbeMessage)=>void>(),sent:Record<string,unknown>[]=[];
 const win:ProbeHost={location:{origin:'https://client.example'},setTimeout,clearTimeout,addEventListener:(_,fn)=>{listeners.add(fn);},removeEventListener:(_,fn)=>{listeners.delete(fn);},postMessage:(m,target)=>{expect(target).toBe(win.location.origin);sent.push(m as Record<string,unknown>);}};
 const emit=(data:Record<string,unknown>,source:unknown=win,origin=win.location.origin)=>listeners.forEach(fn=>fn({data,source,origin}));
 const answer=()=>({...sent[0],source:'pc-ext',type:'search-results',context:{name:store.name,store_key:store.key,channel:'drive',verified:true,channel_verified:true,identification:'store_id'},items:[],partial:true,skipped:0});
 return {win,sent,listeners,emit,answer};
}
describe('product request protocol',()=>{
 it('sends the selected outlet, awaits its matching reply and removes listeners',async()=>{
  const h=host(),p=findProducts(h.win,extension,store,'mayonnaise',new AbortController().signal);
  expect(h.sent[0]).toMatchObject({type:'search',query:'mayonnaise',adapter:'auchan',channel:'drive',storeHint:store.key,store:{name:store.name,address:store.address}});
  h.emit(h.answer(),{});h.emit(h.answer(),h.win,'https://foreign.test');h.emit({...h.answer(),id:'old'});h.emit({...h.answer(),revision:'b'.repeat(40)});h.emit({...h.answer(),connector_id:'other'});
  expect(h.listeners.size).toBe(1);h.emit(h.answer());await expect(p).resolves.toMatchObject({items:[]});expect(h.listeners.size).toBe(0);
 });
 it('cancels without accepting late results or starting another request',async()=>{
  const h=host(),c=new AbortController(),p=findProducts(h.win,extension,store,'mayonnaise',c.signal);c.abort();h.emit(h.answer());
  await expect(p).rejects.toThrow('cancelled');expect(h.sent.map(x=>x.type)).toEqual(['search','cancel']);expect(h.listeners.size).toBe(0);
 });
 it('times out with cancellation, preserving site refusals without retry',async()=>{
  vi.useFakeTimers();try{const h=host(),p=findProducts(h.win,extension,store,'mayonnaise',new AbortController().signal,100);const a=expect(p).rejects.toThrow('timeout');await vi.advanceTimersByTimeAsync(100);await a;expect(h.sent.at(-1)?.type).toBe('cancel');}finally{vi.useRealTimers();}
  const h=host(),p=findProducts(h.win,extension,store,'mayonnaise',new AbortController().signal);h.emit({...h.answer(),type:'aborted',reason:'challenge'});await expect(p).rejects.toThrow('challenge');expect(h.sent).toHaveLength(1);
 });
 it('does not contact unsupported stores and uses session only for Carrefour',async()=>{
  const h=host();await expect(findProducts(h.win,extension,{...store,channel:'delivery'},'mayonnaise',new AbortController().signal)).rejects.toThrow('unsupported');expect(h.sent).toHaveLength(0);
  const c=new AbortController(),p=findProducts(h.win,{...extension,searchTargets:[{adapter:'carrefour',channel:'session',selection:'session'}]},{...store,brand:'carrefour',identification:'name_address'},'mayonnaise',c.signal);
  expect(h.sent[0]?.storeHint).toBe('session');expect(h.sent[0]?.store).toBeUndefined();c.abort();await expect(p).rejects.toThrow('cancelled');
 });
});
describe('the name of the list of the stores',()=>{
 it('counts those that answered, and only them',()=>{
  expect([[1,0],[1,1],[5,0],[5,1],[5,3],[5,5]].map(([total,answered])=>shopsLabel(total!,answered!))).toEqual(['Votre magasin','Votre magasin a répondu','Vos 5 magasins',
   '1 magasin sur 5 a répondu','3 magasins sur 5 ont répondu','Vos 5 magasins ont répondu']);
 });
 const got=(count:number,skipped=0,partial=false)=>({items:Array.from({length:count},()=>({ean:'',ean_options:[],reference:'C1',name:'Lait',brand:'',quantity:'',url:'https://www.example.com/',price:1,available:true,unit_price_label:''})),skipped,partial,catalogue:false,observedAt:'2026-12-25T10:00:00.000Z'});
 it('says which lists are empty or partial',()=>{
  expect([[],[got(2)],[got(0),got(3,0,true)],[got(0,2,true),got(0),got(1,1,true),got(1,1,true)]].map(shopsNote)).toEqual(['','','1 sans produit · 1 liste partielle','2 sans produit · 2 listes partielles']);
 });
 it('says how old kept results are, price by price',()=>{
  const now=Date.parse('2026-12-28T10:00:00.000Z'),old=got(2);
  expect(keptLabel([old],now)).toMatch(/lus il y a 3 jours\. Relancez/);
  expect(keptAge([old],now)).toBe('lus il y a 3 jours');
  expect(keptLabel([got(0)],now)).toMatch(/lus il y a 3 jours\./);
  expect(keptLabel([{...old,items:[old.items[0]!,{...old.items[1]!,at:'2026-12-27T10:00:00.000Z'}]}],now)).toMatch(/lus hier pour les plus récents, il y a 3 jours pour les plus anciens\./);
 });
 it('never says more than what is known when there is nothing to show',()=>{
  expect(nothingFound('lait',3,[])).toBe('');
  expect(nothingFound('lait',3,[got(0),got(1)])).toBe('');
  expect(nothingFound('lait',1,[got(0)])).toMatch(/dans votre magasin\.$/);
  expect(nothingFound('lait',2,[got(0),got(0)])).toMatch(/dans vos magasins\.$/);
  expect(nothingFound('lait',3,[got(0)])).toMatch(/dans le seul magasin qui a répondu\.$/);
  expect(nothingFound('lait',3,[got(0),got(0)])).toMatch(/dans les magasins qui ont répondu\.$/);
  expect(nothingFound('lait',2,[got(0,12),got(0)])).toMatch(/12 références écartées/);
 });
});
