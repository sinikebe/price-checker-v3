// @ts-check
import { el } from './dom.js';
import './header.js';
import { STORAGE_KEY, parseSelection, storeId, text } from './stores.js';
import { probe } from './extension-probe.js';
import { findProducts, searchError } from './product-search.js';
/** @typedef {import('./stores.js').Store} Store */
/** @typedef {{status: string, result?: import('./products.js').Results}} Row */
/** @returns {Store[]} */
function saved() { try {return parseSelection(localStorage.getItem(STORAGE_KEY));} catch {return [];} }
const mode = {drive:'Drive',delivery:'Livraison'};
const euros = new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'});
class Shelves extends HTMLElement {
  #stores = saved();
  /** @type {Map<string, Row>} */
  #rows = new Map();
  /** @type {AbortController | null} */
  #running = null;
  #lifecycle = new AbortController();
  #input = el('input',{type:'search',id:'product-search',maxLength:100,placeholder:'Mayonnaise…',autocomplete:'off',enterKeyHint:'search'});
  #submit = el('button',{type:'submit',className:'primary',textContent:'Rechercher dans mes magasins'});
  #cancel = el('button',{type:'button',textContent:'Arrêter la recherche',hidden:true});
  #status = el('p',{className:'shelves-status'});
  #results = el('div',{className:'gondolas'});
  connectedCallback() {
    if (this.firstChild) return;
    this.#input.value=(new URLSearchParams(location.search).get('q') ?? '').slice(0,100);
    this.#status.setAttribute('role','status');
    const form=el('form',{className:'product-search'},el('label',{htmlFor:'product-search',textContent:'Produit recherché'}),this.#input,
      el('div',{className:'actions'},this.#submit,this.#cancel));
    form.addEventListener('submit',e=>{e.preventDefault();void this.#search(this.#stores);});
    this.#cancel.addEventListener('click',()=>{
      this.#running?.abort();this.#status.textContent=searchError('cancelled');
    });
    this.#input.addEventListener('input',()=>{
      this.#running?.abort();this.#rows.clear();this.#status.textContent='Validez pour lancer une nouvelle recherche.';this.#render();
      const url=new URL(location.href);if(this.#input.value.trim())url.searchParams.set('q',this.#input.value.trim());else url.searchParams.delete('q');
      try {history.replaceState(history.state,'',url);} catch {}
    });
    /** @param {Store[]} stores */
    const changed=stores=>{
      if(JSON.stringify(stores)===JSON.stringify(this.#stores))return;
      this.#running?.abort();this.#stores=stores;this.#rows.clear();
      this.#status.textContent='Choix de magasins modifiés. Relancez la recherche.';this.#render();
    };
    window.addEventListener('stores-changed',e=>{if(e instanceof CustomEvent)changed(parseSelection(JSON.stringify(e.detail)));},{signal:this.#lifecycle.signal});
    window.addEventListener('storage',e=>{if(e.key===STORAGE_KEY||e.key===null)changed(saved());},{signal:this.#lifecycle.signal});
    window.addEventListener('pagehide',()=>this.#running?.abort(),{signal:this.#lifecycle.signal});
    this.append(form,el('p',{},'La recherche change parfois le magasin actif du site marchand. Sur mobile, revenez ici pour les résultats ou les instructions. ',
      el('a',{href:'/tester-extension',textContent:'Installer ou vérifier l’extension'})),this.#status,this.#results);
    this.#render();
  }
  disconnectedCallback(){this.#running?.abort();this.#lifecycle.abort();}
  /** @param {Store[]} stores */
  async #search(stores) {
    if(this.#running)return;
    const query=this.#input.value.trim();
    if(!text(query,100,2)){this.#status.textContent='Saisissez au moins deux caractères.';return;}
    if(!stores.length){this.#status.textContent='Choisissez un magasin dans les réglages.';return;}
    if(stores.length>20){this.#status.textContent='Recherchez magasin par magasin avec les boutons ci-dessous, ou gardez au plus 20 choix pour une recherche groupée.';return;}
    if(!navigator.onLine){this.#status.textContent='Une connexion Internet est nécessaire pour consulter les magasins.';return;}
    const controller=new AbortController();this.#running=controller;
    const snapshot=[...stores];snapshot.forEach(s=>this.#rows.set(storeId(s),{status:'En attente'}));
    this.#status.textContent='Connexion à l’extension…';this.#render();
    try {
      const {replies,invalid}=await probe(window);
      if(controller.signal.aborted)return;
      if(invalid||replies.length!==1){
        this.#status.textContent=replies.length>1?'Plusieurs extensions répondent. Gardez une seule installation active.':'Extension absente ou incompatible. Vérifiez son installation et, sur une prévisualisation, l’autorisation de cette adresse.';
        snapshot.forEach(s=>this.#rows.set(storeId(s),{status:'Non recherché'}));return;
      }
      for (let i=0;i<snapshot.length;i++) {
        if(controller.signal.aborted)break;
        const store=snapshot[i],key=storeId(store);
        this.#rows.set(key,{status:'Recherche en cours dans un onglet marchand…'});this.#status.textContent=`Magasin ${i+1} sur ${snapshot.length} · ${store.name}`;this.#render();
        try {
          const result=await findProducts(window,replies[0],store,query,controller.signal);
          if(controller.signal.aborted)break;
          this.#rows.set(key,{status:`${result.items.length} référence(s) pour « ${query} »`,result});
        } catch(e) {
          if(controller.signal.aborted)break;
          const reason=e instanceof Error?e.message:'failed';this.#rows.set(key,{status:searchError(reason)});
          // A blocked site stays available for human intervention; do not open more tabs over it.
          if(reason!=='unsupported') {
            snapshot.slice(i+1).forEach(s=>this.#rows.set(storeId(s),{status:'Non recherché : la recherche groupée a été interrompue.'}));
            this.#status.textContent='Recherche arrêtée. Consultez le message du magasin ; vous pouvez relancer chaque magasin séparément.';return;
          }
        }
        this.#render();
      }
      if(!controller.signal.aborted)this.#status.textContent='Recherche terminée. Les prix affichés excluent les frais de livraison et les remises conditionnelles.';
    } catch { if(!controller.signal.aborted){
      this.#status.textContent='Connexion à l’extension interrompue. Réessayez.';
      snapshot.forEach(s=>this.#rows.set(storeId(s),{status:'Non recherché'}));
    } }
    finally {
      // Input/store changes clear the rows. Never recreate their stale results.
      if(controller.signal.aborted){for(const [key,row] of this.#rows)if(!row.result && /En attente|Recherche en cours/.test(row.status))this.#rows.set(key,{status:'Recherche annulée.'});}
      this.#running=null;this.#render();
    }
  }
  #render() {
    this.#submit.disabled=!!this.#running;this.#cancel.hidden=!this.#running;
    this.#results.replaceChildren();
    if(!this.#stores.length){const button=el('button',{type:'button',className:'primary',textContent:'Choisir mes magasins'});button.dataset.openSettings='';this.#results.append(el('p',{},'Aucun magasin sélectionné.'),button);return;}
    for (const store of this.#stores) {
      const row=this.#rows.get(storeId(store)),result=row?.result;
      const retry=el('button',{type:'button',textContent:'Rechercher ici',disabled:!!this.#running});retry.addEventListener('click',()=>void this.#search([store]));
      const status=el('p',{className:'hint',textContent:row?.status || 'Prêt à rechercher.'});status.setAttribute('role','status');
      const section=el('section',{className:'gondola'},el('h2',{className:'gondola-sign',textContent:store.name}),
        el('p',{},el('span',{className:'mode-tag mode-'+store.channel,textContent:mode[store.channel]}),' · '+store.address),status,retry);
      if(store.brand==='carrefour')section.append(el('p',{className:'hint',textContent:'Carrefour : choisissez ce drive sur le site avant la recherche. Son nom et son adresse seront vérifiés.'}));
      if(result){
        if(result.catalogue)section.append(el('p',{className:'notice',textContent:'Catalogue du magasin Intermarché : le mode final de commande et le créneau ne sont pas confirmés.'}));
        section.append(el('p',{className:'hint',textContent:`${result.partial?'Liste partielle. ':''}${result.skipped} référence(s) écartée(s). Lu le ${new Date(result.observedAt).toLocaleString('fr-FR')}.`}));
        const list=el('ul',{className:'offer-list'});list.setAttribute('role','list');
        for(const item of result.items){
          const card=el('li',{},el('a',{href:item.url,target:'_blank',rel:'noopener noreferrer',textContent:item.name}),
            el('p',{textContent:[item.brand,item.quantity].filter(Boolean).join(' · ')}),
            el('strong',{textContent:item.available && item.price!==null?euros.format(item.price):'Indisponible'}),
            el('p',{textContent:item.available?item.unit_price_label:''}));
          card.append(el('small',{textContent:item.ean?'EAN '+item.ean:item.ean_options.length?'EAN possibles : '+item.ean_options.join(', '):'Référence '+item.reference+' · EAN non fourni'}));
          list.append(card);
        }
        section.append(list);
      }
      this.#results.append(section);
    }
  }
}
customElements.define('pc-shelves',Shelves);
