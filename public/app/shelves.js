// @ts-check
import { el, place } from './dom.js';
import './header.js';
import { STORAGE_KEY, parseSelection, storeId, text } from './stores.js';
import { probe } from './extension-probe.js';
import { findProducts, searchEnd, searchError, shopsLabel, shopsNote, nothingFound, unavailable } from './product-search.js';
import { SELECTION_KEY, MAX_REFERENCES, addReference, leftOut, observe, parseReferences, referenceId, removeReference, selectionLabel, tickAll, untickAll } from './selection.js';
import { selectionPanel } from './selection-panel.js';
import { BASKET_KEY, observeBasket } from './basket.js';
import { changeBasket, savedBasket } from './basket-store.js';
import { addToBasket } from './basket-add.js';
import { modeName } from './reference-item.js';
import { resultsView } from './results-view.js';
import { stopLabel } from './steps.js';
import { guidanceMode, ignoreSecondTap, stepsView } from './steps-view.js';
/** @typedef {import('./stores.js').Store} Store */
/** @typedef {import('./selection.js').Reference} Reference */
/** `aside` is for a store that stays in view: it waits for the visitor, or its search failed. `height` is what it took on
 * screen before it was searched again.
 * @typedef {{status: string, result?: import('./products.js').Results, aside?: boolean, height?: number}} Row */
/** @typedef {{store: Store, row: Row | undefined, node: HTMLElement, retry: HTMLButtonElement}} Section */
/** @returns {Store[]} */
function saved() { try {return parseSelection(localStorage.getItem(STORAGE_KEY));} catch {return [];} }
/** @returns {readonly Reference[]} */
function ticked() { try {return parseReferences(sessionStorage.getItem(SELECTION_KEY));} catch {return [];} }
class Shelves extends HTMLElement {
  #stores = saved();
  /** @type {Map<string, Row>} */
  #rows = new Map();
  /** @type {AbortController | null} */
  #running = null;
  #lifecycle = new AbortController();
  #input = el('input',{type:'search',id:'product-search',maxLength:100,placeholder:'Mayonnaise…',autocomplete:'off',enterKeyHint:'search'});
  #submit = el('button',{type:'submit',className:'primary',textContent:'Rechercher dans mes magasins'});
  #cancel = el('button',{type:'button',className:'secondary',textContent:'Arrêter la recherche',hidden:true});
  #status = el('p',{className:'shelves-status'});
  /** Where a running search is. It stays in the page while empty, so that its first words are read out too. */
  #where = el('p',{});
  #form = el('form',{className:'product-search',tabIndex:-1,ariaLabel:'Recherche de produits'});
  // On a small window the search is not in view while a step waits: the page stays where the visitor is.
  #steps = stepsView(()=>this.#form.focus({preventScroll:true}));
  /** In the place of the search button while it runs. */
  #progress = el('div',{className:'progress'},this.#where,this.#steps.doing);
  /** The stores, one line each. Unfolded until the first search; those that have something to say stay out of it. */
  #count = el('summary',{});
  #folded = el('ul',{className:'shops'});
  #fold = el('details',{className:'shops-fold',open:true},this.#count,this.#folded);
  #aside = el('ul',{className:'shops'});
  #shops = el('div',{},this.#fold,this.#aside);
  #empty = el('div',{hidden:true},el('p',{textContent:'Aucun magasin sélectionné.'}));
  /** For everything on screen. Above the results: the bar of the search has no room left for it on a phone. */
  #all = el('button',{type:'button',className:'secondary tick-all',hidden:true});
  /** How many references the limit kept out, next to the button when the bar of the selection is not in view. */
  #limit = el('p',{className:'tick-limit'});
  #results = resultsView({box:product=>this.#box(product),all:this.#all,limit:this.#limit,
    view:()=>({top:Math.max(document.querySelector('.site-header')?.getBoundingClientRect().bottom ?? 0,this.#form.getBoundingClientRect().bottom),
      bottom:this.#panel.inView()?this.#panel.element.getBoundingClientRect().top:innerHeight}),rest:()=>this.#form.focus({preventScroll:true})});
  /** What is on screen for each store, to redraw only the store that changes. @type {Map<string, Section>} */
  #sections = new Map();
  #selection = ticked();
  /** The selection before it was last emptied, reduced or ticked all at once, until something else is ticked. @type {readonly Reference[] | null} */
  #before = null;
  /** Whether a store was searched since the page is open. */
  #searched = false;
  /** What was just done, as said in the bar. */
  #said = '';
  /** The same words of the limit when the bar says them: they go away with the results they are about. */
  #full = '';
  /** Takes what was just added back out of the basket. @type {((basket: import('./basket.js').Basket) => import('./basket.js').Basket) | null} */
  #takeBack = null;
  /** Whether what is ticked could be saved: otherwise this page is the only one that knows it. */
  #kept = true;
  /** How many articles the basket holds. */
  #articles = savedBasket().length;
  #adding = addToBasket(()=>this.#selection,(name,articles,takeBack)=>{
    this.#articles=articles;this.#select([],this.#selection,`« ${name} » est dans le panier.`,takeBack);this.#panel.focusBasket();
  });
  #panel = selectionPanel({
    add:()=>this.#adding.open(this.#query()),
    remove:id=>this.#select(removeReference(this.#selection,id),this.#selection),
    clear:()=>this.#select([],this.#selection),
    restore:()=>{
      if(this.#takeBack){
        const {basket,saved}=changeBasket(this.#takeBack);
        if(!saved){this.#again('Enregistrement refusé par le navigateur. Le panier n’a pas changé.');return;}
        this.#articles=basket.length;
      }
      const before=this.#before ?? [];
      this.#select(before,null,before.length?'':`${selectionLabel(0)}.`);
      // Nothing was ticked before « Tout sélectionner »: the buttons of the bar go away.
      if(!before.length)this.#form.focus({preventScroll:true});
    },
  });
  connectedCallback() {
    if (this.firstChild) return;
    this.#input.value=(new URLSearchParams(location.search).get('q') ?? '').slice(0,100);
    for(const status of [this.#status,this.#where,this.#limit])status.setAttribute('role','status');
    const form=this.#form;
    form.append(el('label',{htmlFor:'product-search',textContent:'Produit recherché'}),this.#input,this.#progress,
      el('div',{className:'actions'},this.#submit,this.#cancel));
    form.addEventListener('submit',e=>{e.preventDefault();void this.#search(this.#stores);if(this.#running)this.#progress.scrollIntoView({block:'nearest'});});
    this.#cancel.addEventListener('click',e=>{
      ignoreSecondTap(e);this.#running?.abort();this.#say(searchError('cancelled'));
    });
    this.#all.addEventListener('click',e=>{
      // A double click is one use: the second one would untick everything.
      ignoreSecondTap(e);
      const {products}=this.#results,{selection,left}=tickAll(this.#selection,products),full=leftOut(left),bar=this.#panel.inView();
      this.#full=bar?full:'';
      if(selection!==this.#selection)this.#select(this.#observed(selection),this.#selection,this.#full);
      else if(!left)this.#select(untickAll(selection,products),selection);
      else this.#again(this.#full);
      this.#limit.textContent=bar?'':full;
      // The bar of the selection may just have come over the button, which keeps the focus.
      this.#panel.measure();this.#all.scrollIntoView({block:'nearest'});
      if(!bar && full)this.#limit.scrollIntoView({block:'nearest'});
    });
    this.#input.addEventListener('input',()=>{
      this.#running?.abort();this.#rows.clear();this.#forgetLimit();this.#status.textContent='Validez pour lancer une nouvelle recherche.';this.#render();
      const url=new URL(location.href);if(this.#input.value.trim())url.searchParams.set('q',this.#input.value.trim());else url.searchParams.delete('q');
      try {history.replaceState(history.state,'',url);} catch {}
    });
    /** @param {Store[]} stores */
    const changed=stores=>{
      if(JSON.stringify(stores)===JSON.stringify(this.#stores))return;
      this.#running?.abort();this.#stores=stores;this.#rows.clear();this.#forgetLimit();
      this.#status.textContent='Choix de magasins modifiés. Relancez la recherche.';this.#render();
    };
    window.addEventListener('stores-changed',e=>{if(e instanceof CustomEvent)changed(parseSelection(JSON.stringify(e.detail)));},{signal:this.#lifecycle.signal});
    window.addEventListener('storage',e=>{
      if(e.key===STORAGE_KEY||e.key===null)changed(saved());
      if(e.key===BASKET_KEY||e.key===null){this.#articles=savedBasket().length;this.#again('');}
    },{signal:this.#lifecycle.signal});
    window.addEventListener('pagehide',()=>this.#running?.abort(),{signal:this.#lifecycle.signal});
    // Back to a page the browser kept as it was: another page of this tab may have changed what is saved since.
    window.addEventListener('pageshow',e=>{
      if(!e.persisted)return;
      changed(saved());this.#articles=savedBasket().length;
      if(this.#kept)this.#select(ticked());else this.#again();
    },{signal:this.#lifecycle.signal});
    new ResizeObserver(()=>this.#measure()).observe(form);
    for(const list of [this.#folded,this.#aside])list.setAttribute('role','list');
    const choose=el('button',{type:'button',className:'primary',textContent:'Choisir mes magasins'});choose.dataset.openSettings='';this.#empty.append(choose);
    this.append(form,el('p',{},'La recherche change parfois le magasin actif du site marchand. Sur mobile, revenez ici pour les résultats ou les instructions. ',
      el('a',{href:'/tester-extension',textContent:'Installer ou vérifier l’extension'})),this.#status,this.#steps.log,
      el('div',{className:'gondolas'},this.#empty,this.#shops,this.#results.element),this.#panel.element,this.#adding.element);
    this.#render();this.#select(this.#selection);
  }
  disconnectedCallback(){this.#running?.abort();this.#lifecycle.abort();}
  /** What the search covers at the top of the window. */
  #measure(){document.documentElement.style.setProperty('--search-h',`${this.#form.offsetHeight}px`);}
  /** @param {Store[]} stores */
  async #search(stores) {
    if(this.#running)return;
    const query=this.#input.value.trim();
    if(!text(query,100,2)){this.#status.textContent='Saisissez au moins deux caractères.';return;}
    if(!stores.length){this.#status.textContent='Choisissez un magasin dans les réglages.';return;}
    if(stores.length>20){this.#fold.open=true;this.#status.textContent='Recherchez magasin par magasin avec les boutons ci-dessous, ou gardez au plus 20 choix pour une recherche groupée.';return;}
    if(!navigator.onLine){this.#status.textContent='Une connexion Internet est nécessaire pour consulter les magasins.';return;}
    const controller=new AbortController();this.#running=controller;this.#forgetLimit();
    let refused=false,missing=0;
    // A store whose search failed keeps its place and its height while it is searched again: nothing slides under the finger.
    const snapshot=[...stores],kept=new Map(snapshot.map(s=>{
      const id=storeId(s),aside=this.#rows.get(id)?.aside;
      return [id,{aside,height:aside?this.#sections.get(id)?.node.offsetHeight:undefined}];
    }));
    snapshot.forEach(s=>this.#rows.set(storeId(s),{status:'En attente',...kept.get(storeId(s))}));
    // Its results are still to come, and those of the others do not change until then.
    const fixed=snapshot.length===1 && kept.get(storeId(snapshot[0]))?.aside?this.#results.element:undefined;
    /** @param {() => void} change */
    const still=change=>this.#results.still(change,fixed);
    still(()=>{this.#status.textContent='';this.#where.textContent='Connexion à l’extension…';this.#steps.log.hidden=true;this.#render();});
    try {
      const {replies,invalid}=await probe(window);
      if(controller.signal.aborted)return;
      if(invalid||replies.length!==1){
        this.#say(replies.length>1?'Plusieurs extensions répondent. Gardez une seule installation active.':'Extension absente ou incompatible. Vérifiez son installation et, sur une prévisualisation, l’autorisation de cette adresse.');
        snapshot.forEach(s=>this.#rows.set(storeId(s),{status:'Non recherché'}));return;
      }
      const extension=replies[0];still(()=>this.#steps.start(extension));
      // Now, and not at the next frame: the first step may already bring its box under the search.
      this.#measure();
      // The results take the place of the list of the stores, that the visitor may open again.
      if(!this.#searched){
        // The browser would run after the line of the store that was pressed, now folded, each time the page gets longer.
        this.#searched=true;this.#results.takeOver();this.#fold.open=false;
        if(this.#count.getBoundingClientRect().top<this.#form.getBoundingClientRect().bottom)this.#count.scrollIntoView({block:'nearest'});
      }
      for (let i=0;i<snapshot.length;i++) {
        if(controller.signal.aborted)break;
        const store=snapshot[i],key=storeId(store);
        /** @type {Row} */
        const row={status:'Recherche en cours dans un onglet marchand…',...kept.get(key)};
        this.#rows.set(key,row);still(()=>{this.#where.textContent=`Magasin ${i+1} sur ${snapshot.length} · ${store.name}`;this.#render();});
        /** @type {import('./steps.js').Guide | undefined} */
        let guide;
        if(extension.guidance){
          guide={mode:guidanceMode(),onStep:(step,actions)=>{
            const show=()=>{
              if(snapshot.length>1)this.#steps.show(step,actions,'Passer ce magasin');
              else this.#steps.show(step,{...actions,leave:()=>this.#cancel.click()},'Arrêter la recherche');
            };
            // What the visitor has to do comes into view with its store; the rest changes nothing of what they look at.
            if(step.state==='waiting'){if(!row.aside){row.aside=true;this.#render();}show();}
            else still(()=>{row.aside=kept.get(key)?.aside;show();this.#drawShops();});
          }};
          const {mode}=guide;
          still(()=>{this.#steps.shop(store.brand,store.channel,mode,store.name);this.#sections.get(key)?.node.append(this.#steps.step);});
        }
        try {
          const result=await findProducts(window,extension,store,query,controller.signal,undefined,guide);
          still(()=>this.#steps.end(`${result.items.length} référence(s)`));
          if(controller.signal.aborted)break;
          this.#rows.set(key,{status:`${result.items.length} référence(s) pour « ${query} »`,result});
          // A ticked reference found again gets its new price, without another request.
          // So does one that « Rétablir » could bring back.
          const renewed=observe(this.#selection,store,result),before=this.#before && observe(this.#before,store,result);
          if(renewed!==this.#selection || before!==this.#before){this.#selection=renewed;this.#before=before;this.#again();}
          // And so does the basket: this is the only way its prices are renewed.
          if(!changeBasket(basket=>observeBasket(basket,store,result)).saved)refused=true;
        } catch(e) {
          const reason=e instanceof Error?e.message:'failed';still(()=>this.#steps.end(stopLabel(reason)));
          if(controller.signal.aborted)break;
          this.#rows.set(key,{status:searchError(reason),aside:true});missing++;
          // A blocked site stays available for human intervention; do not open more tabs over it.
          if(!unavailable(reason) && reason!=='unsupported' && reason!=='skipped') {
            snapshot.slice(i+1).forEach(s=>this.#rows.set(storeId(s),{status:'Non recherché : la recherche groupée a été interrompue.'}));
            this.#say(`Recherche arrêtée. Consultez le message sous « ${store.name} » ; vous pouvez relancer chaque magasin séparément.`);return;
          }
        }
        this.#render();
      }
      if(!controller.signal.aborted)this.#say(searchEnd(snapshot.length,missing)+(refused?' Ceux du panier n’ont pas pu être mis à jour : enregistrement refusé par le navigateur.':''));
    } catch { if(!controller.signal.aborted){
      this.#say('Connexion à l’extension interrompue. Réessayez.');
      snapshot.forEach(s=>this.#rows.set(storeId(s),{status:'Non recherché'}));
    } }
    finally {
      // Input/store changes clear the rows. Never recreate their stale results.
      if(controller.signal.aborted){for(const [key,row] of this.#rows)if(!row.result && /En attente|Recherche en cours/.test(row.status))this.#rows.set(key,{status:'Recherche annulée.'});}
      const stopping=document.activeElement===this.#cancel;
      this.#results.still(()=>{this.#running=null;this.#where.textContent='';this.#render();});
      // The focus does not go away with the button that stops the search, nor to one that starts another.
      if(stopping)this.#form.focus();
    }
  }
  /** What a search says when there may be results on screen. @param {string} text */
  #say(text){this.#results.still(()=>{this.#status.textContent=text;});}
  /** The stores whose results are on screen, with these results. */
  #shown() {
    return this.#stores.flatMap(store=>{const result=this.#rows.get(storeId(store))?.result;return result?[{store,result}]:[];});
  }
  /** The selection with the prices of the results on screen. @param {readonly Reference[]} selection */
  #observed(selection) {
    for(const {store,result} of this.#shown())selection=observe(selection,store,result);
    return selection;
  }
  /** The button for everything on screen, once the results or what is ticked changed. */
  #drawAll() {
    const boxes=[...this.#results.element.querySelectorAll('input')],label=boxes.every(box=>box.checked)?'Tout désélectionner':'Tout sélectionner';
    // The focus does not go away with it, as when another tab changes the stores.
    if(!boxes.length && document.activeElement===this.#all)this.#form.focus();
    this.#all.hidden=!boxes.length;
    if(this.#all.textContent!==label)this.#all.textContent=label;
  }
  /** Another selection. What was said of the limit goes away with the one before.
   * @param {readonly Reference[]} selection @param {readonly Reference[] | null} [before] what « Rétablir » brings back
   * @param {string} [said] what was just done
   * @param {((basket: import('./basket.js').Basket) => import('./basket.js').Basket) | null} [takeBack] what undoes it in the basket */
  #select(selection,before=null,said='',takeBack=null) {
    this.#selection=selection;this.#before=before;this.#takeBack=takeBack;this.#limit.textContent='';this.#again(said);
  }
  /** Keeps the selection as it is now, and ticks the same references in every store. */
  #again(said=this.#said) {
    this.#said=said;
    const selection=this.#selection;
    try {sessionStorage.setItem(SELECTION_KEY,JSON.stringify(selection));this.#kept=true;} catch {this.#kept=false;}
    const message=[said,this.#kept || !selection.length?'':'Enregistrement impossible. La sélection ne dure que le temps de cette page.'].filter(Boolean).join(' ');
    const ids=new Set(selection.map(r=>r.id));
    for(const box of this.#results.element.querySelectorAll('input')){box.checked=ids.has(box.dataset.reference ?? '');if(selection.length<MAX_REFERENCES)box.setCustomValidity('');}
    this.#drawAll();
    this.#panel.show(selection,!!this.#before,message,this.#articles,!!this.#takeBack);
  }
  /** What was said of the limit was about results that go away. */
  #forgetLimit() {
    this.#limit.textContent='';
    if(this.#full && this.#said===this.#full)this.#again('');
    this.#full='';
  }
  /** What was searched to find what is ticked; empty when the results on screen are not those. */
  #query() {
    const ids=new Set(this.#selection.map(r=>r.id));
    return this.#shown().some(({store,result})=>result.items.some(item=>ids.has(referenceId(store.brand,item))))?this.#input.value:'';
  }
  /** @param {import('./by-product.js').Product} product */
  #box(product) {
    const {id,key}=product;
    const box=el('input',{type:'checkbox',checked:this.#selection.some(r=>r.id===id)});
    box.dataset.reference=id;
    box.addEventListener('change',()=>{
      if(!box.checked)this.#select(removeReference(this.#selection,id),this.#selection);
      else if(this.#selection.length<MAX_REFERENCES){
        // As it is on screen now: another store may give it its name since the box was made.
        const {store,offer}=(this.#results.products.find(p=>p.key===key)??product).sales[0];
        this.#select(this.#observed(addReference(this.#selection,store.brand,offer)));
      }
      else {
        // Said next to the box: the bar may be out of view.
        box.checked=false;box.setCustomValidity(`La sélection est limitée à ${MAX_REFERENCES} références. Retirez-en une pour cocher celle-ci.`);box.reportValidity();
      }
    });
    return box;
  }
  #render() {
    const shown=this.#shown(),nothing=this.#running?'':nothingFound(this.#input.value.trim(),this.#stores.length,shown.map(s=>s.result));
    this.#results.still(()=>{
      this.#submit.disabled=this.#submit.hidden=!!this.#running;this.#cancel.hidden=!this.#running;
      this.#drawShops();this.#results.show(shown,this.#stores,nothing);
    });
    this.#drawAll();
  }
  #drawShops() {
    /** @type {Map<string, Section>} */
    const sections=new Map();
    for(const store of this.#stores){
      const id=storeId(store),row=this.#rows.get(id),shown=this.#sections.get(id);
      sections.set(id,shown && shown.store===store && shown.row===row?shown:this.#section(store,row));
    }
    this.#sections=sections;
    const all=[...sections.values()];
    for(const {retry} of all)retry.disabled=!!this.#running;
    place(this.#aside,all.filter(({row})=>row?.aside).map(({node})=>node));
    place(this.#folded,all.filter(({row})=>!row?.aside).map(({node})=>node));
    const results=this.#shown().map(s=>s.result),note=shopsNote(results);
    this.#count.replaceChildren(shopsLabel(all.length,results.length),...(note?[' ',el('small',{textContent:note})]:[]));
    this.#empty.hidden=!!all.length;this.#shops.hidden=!all.length;
  }
  /** @param {Store} store @param {Row | undefined} row @returns {Section} */
  #section(store,row) {
    const result=row?.result,label=result||row?.aside?'Relancer':'Rechercher ici';
    const retry=el('button',{type:'button',className:'secondary',textContent:label,ariaLabel:`${label} : ${store.name}`});
    retry.addEventListener('click',e=>{
      const here=document.activeElement===retry;
      ignoreSecondTap(e);void this.#search([store]);
      // The button goes away with the line it is on: the focus goes where Enter starts nothing.
      if(this.#running && here)this.#form.focus({preventScroll:true});
    });
    const status=el('p',{textContent:row?.status || 'Prêt à rechercher.'});status.setAttribute('role','status');
    const about=el('div',{},el('strong',{textContent:store.name}),
      el('p',{className:'hint'},el('span',{className:`mode-badge mode-${store.channel}`,textContent:modeName[store.channel]}),` ${store.address}`),status);
    if(store.brand==='carrefour')about.append(el('p',{className:'hint',textContent:'Carrefour : choisissez ce drive sur le site avant la recherche. Son nom et son adresse seront vérifiés.'}));
    if(result)about.append(el('p',{className:'hint',textContent:`${result.partial?'Liste partielle. ':''}${result.skipped} référence(s) écartée(s). Lu le ${new Date(result.observedAt).toLocaleString('fr-FR')}.`}));
    const node=el('li',{},about,retry);
    if(row?.height)node.style.minHeight=`${row.height}px`;
    return {store,row,node,retry};
  }
}
customElements.define('pc-shelves',Shelves);
