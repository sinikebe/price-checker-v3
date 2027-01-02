import {describe,it,expect} from 'vitest';
import {MAX_RESULTS,parseResults,searchTarget,validEan} from '../public/app/products.js';
import {searchTargets} from '../public/app/retailers.js';
import type {Store} from '../public/app/stores.js';
const store:Store={brand:'intermarche',key:'00123',name:'Intermarché Exemple',address:'1 rue Exemple 75001 Paris',channel:'drive',distance_km:2,identification:'store_id',services:['Drive','Livraison'],searched_from:'75001 Paris'};
const item={ean:'3560070937059',name:'Mayonnaise',brand:'Exemple',quantity:'470 g',price:1.25,available:true,unit_price_label:'2,66 €/kg',url:'https://www.intermarche.com/produit/mayonnaise/3560070937059'};
const result=()=>({context:{name:store.name,store_key:store.key,channel:'drive',verified:true,channel_verified:false,identification:'store_id',catalogue_channels:['drive','delivery']},items:[item],partial:true,skipped:0});
describe('merchant product results',()=>{
 it('accepts a confirmed store catalogue without claiming the checkout channel is verified',()=>{
  expect(parseResults(result(),store)).toMatchObject({catalogue:true,items:[{price:1.25,quantity:'470 g',ean:item.ean}]});
 });
 it('rejects another store, mode or unconfirmed catalogue before retaining any prices',()=>{
  for(const changed of [{store_key:'123'},{channel:'delivery'},{verified:false},{catalogue_channels:['delivery']},{identification:'name_address'}])expect(()=>parseResults({...result(),context:{...result().context,...changed}},store)).toThrow();
 });
 it('requires the exact destination and postal code for delivery prices',()=>{
  const area={city:'Paris',postcode:'75001'},delivery:Store={...store,brand:'auchan',channel:'delivery',key:'delivery-75001-paris',identification:'delivery_area',delivery_area:area,distance_km:null};
  const r={...result(),context:{name:'Auchan',channel:'delivery',store_key:delivery.key,identification:'delivery_area',verified:false,channel_verified:true,delivery_area:area},items:[]};
  expect(parseResults(r,delivery).catalogue).toBe(false);
  expect(()=>parseResults({...r,context:{...r.context,delivery_area:{...area,postcode:'75002'}}},delivery)).toThrow('wrong_store');
 });
 it('takes the products of every page of the results, up to a limit',()=>{
  const s:Store={...store,brand:'auchan'},r={...result(),context:{...result().context,channel_verified:true}};
  const many=(count:number)=>Array.from({length:count},(_,at)=>({...item,ean:'',reference:`C${at+1}`,url:`https://www.auchan.fr/mayonnaise/pr-C${at+1}`}));
  expect(parseResults({...r,items:many(300)},s).items).toHaveLength(300);
  expect(()=>parseResults({...r,items:many(MAX_RESULTS+1)},s)).toThrow('invalid_response');
 });
 it('matches Carrefour by public name AND address, not a guessed slug',()=>{
  const s:Store={...store,brand:'carrefour',name:'Carrefour City Exemple',identification:'name_address',key:'opaque-name-address'};
  const r={...result(),context:{name:s.name,address:s.address,channel:'drive',verified:true,channel_verified:true,identification:'store_url',store_key:'city-exemple'},items:[]};
  expect(parseResults(r,s).items).toEqual([]);
  for(const changed of [{address:undefined},{address:'2 rue Exemple 75001 Paris'},{name:'Carrefour Market Exemple'}])expect(()=>parseResults({...r,context:{...r.context,...changed}},s)).toThrow('carrefour_selection');
 });
 it('keeps reference-only and multiple-EAN Auchan products without inventing identities',()=>{
  const s:Store={...store,brand:'auchan'};
  const r={...result(),context:{...result().context,channel_verified:true},items:[{...item,ean:'',reference:'C123',url:'https://www.auchan.fr/mayonnaise/pr-C123',ean_options:['3560070937059','3665468403601']}]};
  expect(parseResults(r,s).items[0]?.ean_options).toHaveLength(2);
  expect(parseResults({...r,items:[{...r.items[0],ean_options:undefined}]},s).items[0]?.reference).toBe('C123');
 });
 it('drops bad prices, identities and links; never changes absence into zero',()=>{
  for(const change of [{price:0},{price:-1},{price:Infinity},{price:null},{ean:'1234567890123'},{url:'https://www.intermarche.com.evil.test/p'},{url:'javascript:alert(1)'},{ean_options:['invalid']}]){
   const r=parseResults({...result(),items:[{...item,...change}]},store);expect(r.items).toHaveLength(0);expect(r.skipped).toBe(1);
  }
  expect(parseResults({...result(),items:[{...item,available:false,price:null}]},store).items[0]?.price).toBeNull();
 });
 it('dates the prices itself: what the extension says of it does not count',()=>{
  const r=parseResults({...result(),observedAt:'2020-01-01T00:00:00.000Z',items:[{...item,at:'2020-01-01T00:00:00.000Z'}]},store);
  expect(r.items[0]).not.toHaveProperty('at');expect(Date.now()-Date.parse(r.observedAt)).toBeLessThan(60000);
 });
 it('excludes conflicting offers and does not leak extra fields',()=>{
  expect(parseResults({...result(),items:[item,item]},store).items).toHaveLength(1);
  expect(parseResults({...result(),items:[item,{...item,price:2},item]},store)).toMatchObject({items:[],skipped:3});
  expect(JSON.stringify(parseResults({...result(),items:[{...item,cookie:'private'}]},store))).not.toContain('private');
 });
 it('validates bounded targets, ignoring unknown brands and unavailable modes',()=>{
  const targets=searchTargets({version:1,targets:[{adapter:'intermarche',selection:'saved_store',channel:'drive',product_origin:'https://www.intermarche.com'},{adapter:'auchan',selection:'saved_store',channel:'delivery',product_origin:'https://evil.test'},{adapter:'carrefour',store_key:'session',channel:'session',product_origin:'https://www.carrefour.fr'}]});
  expect(targets).toContainEqual({adapter:'carrefour',channel:'session',selection:'session'});
  expect(targets).toHaveLength(2);
  // A later extension may name its session: Carrefour must not disappear for it.
  expect(searchTargets({version:1,targets:[{adapter:'carrefour',store_key:'session',selection:'session',channel:'session',product_origin:'https://www.carrefour.fr'}]})).toHaveLength(1);
  const ext={version:'0.14.0',revision:'a'.repeat(40),search:[],stores:[],targets:[],searchTargets:targets};
  expect(searchTarget(ext,store)).toBeDefined();expect(searchTarget(ext,{...store,channel:'delivery'})).toBeUndefined();
  expect(searchTarget(ext,{...store,brand:'carrefour',channel:'drive'})).toMatchObject({selection:'session'});
  expect(validEan(item.ean)).toBe(true);expect(validEan('00000000')).toBe(false);
 });
});
