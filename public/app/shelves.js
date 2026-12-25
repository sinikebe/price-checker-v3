// @ts-check
import { el, place } from './dom.js';
import './header.js';
import { STORAGE_KEY, parseSelection, storeId, text } from './stores.js';
import { probe } from './extension-probe.js';
import { findProducts, keptAge, keptLabel, searchEnd, searchError, shopsLabel, shopsNote, nothingFound, unavailable } from './product-search.js';
import { SELECTION_KEY, MAX_REFERENCES, addReference, leftOut, observe, parseReferences, referenceId, removeReference, selectionLabel, tickAll, untickAll } from './selection.js';
import { selectionPanel } from './selection-panel.js';
import { BASKET_KEY, MAX_ARTICLES, holdsOnly, observeBasket, removeArticle, replaceReferences, searchOf, setSearch } from './basket.js';
import { changeBasket, savedBasket } from './basket-store.js';
import { addToBasket } from './basket-add.js';
import { forgetSearches, keepResults, keptResults, keptSearches } from './kept-results.js';
import { LIST_KEY, itemSearches } from './list.js';
import { FROM_KEY, articleOf, caseOf, itemAddress, itemNothing, itemOf, withArticle } from './list-case.js';
import { itemResults } from './list-results.js';
import { savedList } from './list-store.js';
import { searchKey, shopKey } from './price-cache.js';
import { modeName } from './reference-item.js';
import { resultsView } from './results-view.js';
import { stopLabel } from './steps.js';
import { guidanceMode, ignoreSecondTap, stepsView } from './steps-view.js';
/** @typedef {import('./stores.js').Store} Store */
/** @typedef {import('./selection.js').Reference} Reference */
/** `aside` is for a store that stays in view: it waits for the visitor, or its search failed. `height` is what it took on
 * screen before it was searched again. `prior` is for a result of before, that the last search did not renew.
 * @typedef {{status: string, result?: import('./products.js').Results, prior?: boolean, aside?: boolean, height?: number}} Row */
/** @typedef {{store: Store, row: Row | undefined, node: HTMLElement, retry: HTMLButtonElement}} Section */
/** @returns {Store[]} */
function saved() { try {return parseSelection(localStorage.getItem(STORAGE_KEY));} catch {return [];} }
/** What is done when the last product of an article is unticked: it is only taken out of the basket on purpose. */
const LAST = 'Un article garde au moins une référence. Cochez-en d’abord une autre, ou supprimez l’article dans le panier.';
/** @returns {readonly Reference[]} */
function ticked() { try {return parseReferences(sessionStorage.getItem(SELECTION_KEY));} catch {return [];} }
/** Where the page of an article was left: its address and how far down. */
const PLACE = 'price-checker.place';
/** How far down this page was left, or where it is. */
function left() {
  try {const [href,y]=JSON.parse(sessionStorage.getItem(PLACE) ?? '');if(href===location.href && Number.isFinite(y))return Number(y);} catch {}
  return scrollY;
}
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
  #steps = stepsView(()=>this.#rest());
  /** In the place of the search button while it runs. */
  #progress = el('div',{className:'progress'},this.#where,this.#steps.doing);
  /** The stores, one line each. Unfolded until the first search; those that have something to say stay out of it. */
  #count = el('summary',{});
  #folded = el('ul',{className:'shops'});
  /** On an item of the list, the search is out of the way until it is asked for. */
  #renew = el('button',{type:'button',className:'secondary',textContent:'Chercher à nouveau',hidden:true});
  #fold = el('details',{className:'shops-fold',open:true},this.#count,this.#renew,this.#folded);
  /** How old the kept results of an item are, said with the stores. */
  #aged = '';
  #aside = el('ul',{className:'shops'});
  #shops = el('div',{},this.#fold,this.#aside);
  #empty = el('div',{hidden:true},el('p',{textContent:'Aucun magasin sélectionné.'}));
  /** For everything on screen. Above the results: the bar of the search has no room left for it on a phone. */
  #all = el('button',{type:'button',className:'secondary tick-all',hidden:true});
  /** How many references the limit kept out, next to the button when the bar of the selection is not in view. */
  #limit = el('p',{className:'tick-limit'});
  #results = resultsView({box:product=>this.#box(product),all:this.#all,limit:this.#limit,
    view:()=>({top:Math.max(document.querySelector('.site-header')?.getBoundingClientRect().bottom ?? 0,this.#form.getBoundingClientRect().bottom),
      bottom:this.#panel.inView()?this.#panel.element.getBoundingClientRect().top:innerHeight}),rest:()=>this.#rest(),
    // An item of the list opens on its cheapest products, unless the visitor chose an order.
    order:itemOf(savedList(),savedBasket(),new URLSearchParams(location.search).get('article') ?? '')?'unit':'shops'});
  /** What is on screen for each store, to redraw only the store that changes. @type {Map<string, Section>} */
  #sections = new Map();
  /** The article of the basket that the page is open on, or null. What is ticked is then what it holds, saved at once; what
   * was ticked for a new one waits. @type {import('./basket.js').Article | null} */
  #article = null;
  /** The item of the shopping list that the page is open on, or null. Its results are those of all its searches, and what is
   * ticked is its article of the basket, made at the first tick and taken out with the last. @type {import('./list.js').Item | null} */
  #item = null;
  /** What is kept of the searches of the item. @type {Map<string, import('./selection.js').Shown[]>} */
  #itemKept = new Map();
  /** Where the item is in the list, and the way to the next one. */
  #crumbs = el('nav',{className:'crumbs',ariaLabel:'Article de la liste',hidden:true});
  /** What was searched for the item, and the way to change it. */
  #words = el('p',{className:'words',hidden:true});
  /** The title of the page, which is the name of the item while the page is on one, and what the page says of itself under it. */
  #heading = document.querySelector('h1');
  #title = this.#heading?.textContent ?? '';
  #tab = document.title;
  /** The article that the last untick took out of the basket, and its place: ticking again brings the very same one back. @type {{article: import('./basket.js').Article, at: number} | null} */
  #gone = null;
  #note = document.querySelector('.shelves-note');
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
    const query=this.#query();
    this.#articles=articles;this.#select([],this.#selection,`« ${name} » est dans le panier.`,takeBack);this.#panel.focusBasket();
    // The article opens on these results from now on.
    if(query)void keepResults(query,this.#shown(),savedBasket());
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
      if(!before.length)this.#rest();
    },
  });
  connectedCallback() {
    if (this.firstChild) return;
    const asked=new URLSearchParams(location.search),id=asked.get('article') ?? '',basket=savedBasket(),item=itemOf(savedList(),basket,id) ?? null;
    const article=item?articleOf(basket,item):basket.find(a=>a.id===id);
    this.#item=item;
    if(article){this.#article=article;this.#selection=article.references;}
    else if(item)this.#selection=[];
    this.#input.value=(item?item.name:article?searchOf(article):asked.get('q') ?? '').slice(0,100);
    for(const status of [this.#status,this.#where,this.#limit])status.setAttribute('role','status');
    const form=this.#form;
    form.append(el('label',{htmlFor:'product-search',textContent:'Produit recherché'}),this.#input,this.#progress,
      el('div',{className:'actions'},this.#submit,this.#cancel));
    form.addEventListener('submit',e=>{e.preventDefault();void this.#search(this.#stores);if(this.#running)this.#progress.scrollIntoView({block:'nearest'});});
    this.#renew.addEventListener('click',()=>{this.toggleAttribute('data-search',true);this.#renew.hidden=true;this.#measure();this.#input.focus();});
    this.#cancel.addEventListener('click',e=>{
      ignoreSecondTap(e);this.#running?.abort();this.#say(searchError('cancelled'));
    });
    this.#all.addEventListener('click',e=>{
      // A double click is one use: the second one would untick everything.
      ignoreSecondTap(e);
      const {products}=this.#results,{selection,left}=tickAll(this.#selection,products),full=leftOut(left),bar=this.#panel.inView();
      this.#full=bar?full:'';
      const rest=selection===this.#selection && !left?untickAll(selection,products):null;
      if(selection!==this.#selection)this.#select(this.#observed(selection),this.#selection,this.#full);
      else if(rest && !(this.#article && !this.#item && !rest.length))this.#select(rest,selection);
      else this.#again(this.#full);
      this.#limit.textContent=this.#article && !this.#item && rest && !rest.length?LAST:bar?'':full;
      // The bar of the selection may just have come over the button, which keeps the focus.
      this.#panel.measure();this.#all.scrollIntoView({block:'nearest'});
      if(!bar && full)this.#limit.scrollIntoView({block:'nearest'});
    });
    this.#input.addEventListener('input',()=>{
      this.#running?.abort();this.#rows.clear();this.#forgetLimit();this.#status.textContent='Validez pour lancer une nouvelle recherche.';this.#render();
      const url=new URL(location.href);if(this.#input.value.trim())url.searchParams.set('q',this.#input.value.trim());else url.searchParams.delete('q');
      try {history.replaceState(history.state,'',url);} catch {}
      // Back to what the article opens on.
      if(this.#on() && searchKey(this.#input.value)===searchKey(this.#opens()))void this.#recall();
    });
    /** @param {Store[]} stores */
    const changed=stores=>{
      if(JSON.stringify(stores)===JSON.stringify(this.#stores))return;
      this.#running?.abort();this.#stores=stores;this.#rows.clear();this.#forgetLimit();
      this.#status.textContent='Choix de magasins modifiés. Relancez la recherche.';this.#render();
      if(this.#on())void this.#recall();
    };
    window.addEventListener('stores-changed',e=>{if(e instanceof CustomEvent)changed(parseSelection(JSON.stringify(e.detail)));},{signal:this.#lifecycle.signal});
    window.addEventListener('storage',e=>{
      if(e.key===STORAGE_KEY||e.key===null)changed(saved());
      if(e.key===BASKET_KEY||e.key===null){this.#articles=savedBasket().length;if(this.#on())this.#reread();else this.#again('');}
      else if(e.key===LIST_KEY && this.#item)this.#reread();
    },{signal:this.#lifecycle.signal});
    window.addEventListener('pagehide',()=>{
      this.#running?.abort();
      // The results come back after the browser put the page where it was: too short by then to go that far.
      if(this.#on())try {sessionStorage.setItem(PLACE,JSON.stringify([location.href,scrollY]));} catch {}
    },{signal:this.#lifecycle.signal});
    // Back to a page the browser kept as it was: another page of this tab may have changed what is saved since.
    window.addEventListener('pageshow',e=>{
      if(!e.persisted)return;
      changed(saved());this.#articles=savedBasket().length;
      if(this.#on())this.#reread();else if(this.#kept)this.#select(ticked());else this.#again();
    },{signal:this.#lifecycle.signal});
    // The page may have stayed open for days: ages are worked out again when the visitor comes back to it.
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)this.#render();},{signal:this.#lifecycle.signal});
    new ResizeObserver(()=>this.#measure()).observe(form);
    for(const list of [this.#folded,this.#aside])list.setAttribute('role','list');
    const choose=el('button',{type:'button',className:'primary',textContent:'Choisir mes magasins'});choose.dataset.openSettings='';this.#empty.append(choose);
    this.#heading?.before(this.#crumbs);
    this.append(this.#words,form,el('p',{},'La recherche change parfois le magasin actif du site marchand. Sur mobile, revenez ici pour les résultats ou les instructions. ',
      el('a',{href:'/tester-extension',textContent:'Installer ou vérifier l’extension'})),this.#status,this.#steps.log,
      el('div',{className:'gondolas'},this.#empty,this.#shops,this.#results.element),this.#panel.element,this.#adding.element);
    this.#render();this.#drawItem();this.#again();void this.#recall(!!(article||item));void forgetSearches(savedBasket());
  }
  /** Shows what is kept of the search in the field, without asking a store for anything.
   * @param {boolean} [arriving] On an article just opened: its results come into view, or the page goes back where it was. */
  async #recall(arriving=false) {
    const query=this.#input.value.trim(),stores=this.#stores,article=this.#article,on=this.#item,item=on && searchKey(query)===searchKey(on.name)?on:null;
    if(!stores.length)return;
    // An item of the list opens on all its searches, put together.
    const kept=item?await keptSearches(itemSearches(item),stores):null;
    const shown=item?kept && itemResults(item,stores,kept).shown:text(query,100,2)?await keptResults(query,stores):[];
    // The visitor may have gone on in the meantime.
    if(this.#running||this.#rows.size||this.#input.value.trim()!==query||this.#stores!==stores||this.#article!==article||this.#item!==on||this.#lifecycle.signal.aborted)return;
    if(kept)this.#itemKept=kept;
    this.#aged=item && shown?.length?keptAge(shown.map(s=>s.result)):'';
    if(!shown?.length){
      if(article||on)this.#status.textContent=`Article « ${(on ?? article)?.name} »\u00a0: `+(shown?'les résultats de sa recherche ne sont pas gardés sur cet appareil. Lancez-la une fois\u00a0: ils seront ensuite là dès que vous l’ouvrirez.'
        :'ce navigateur ne garde pas les résultats. Relancez la recherche pour les revoir.');
      return;
    }
    for(const {store,result} of shown)this.#rows.set(storeId(store),(item?this.#united(store):undefined) ?? {status:`${result.items.length} référence(s) pour « ${query} »`,result});
    this.#searched=true;this.#fold.open=false;
    // On an item the stores say how old it is, and the bar that what is ticked is saved: nothing more to read before its products.
    this.#status.textContent=item?'':this.#about()+keptLabel(shown.map(s=>s.result));this.#render();
    if(!arriving)return;
    const [visit]=/** @type {PerformanceNavigationTiming[]} */ (performance.getEntriesByType('navigation'));
    if(visit?.type!=='navigate')scrollTo({top:left(),behavior:'instant'});
    // An item shows first where it is in the list and what was searched for it.
    else if(!scrollY && !on){this.#measure();this.#status.scrollIntoView({behavior:'instant'});}
  }
  /** On an article, what the results are for: on a low window, the bar that names it is out of view. */
  #about(){
    return this.#article && !this.#item?`Article « ${this.#article.name} »\u00a0: vos changements sont enregistrés aussitôt. `:'';
  }
  /** Takes the focus when what had it goes away: the search, or the title on an item whose search is out of the way. */
  #rest(){(this.#form.getClientRects().length?this.#form:this.#heading ?? this.#form).focus({preventScroll:true});}
  /** Whether what is ticked is saved at once: the page is open on an article of the basket or on an item of the list. */
  #on(){return !!(this.#article || this.#item);}
  /** What is searched to open what the page is on. */
  #opens(){return this.#item?this.#item.name:this.#article?searchOf(this.#article):'';}
  /** What one store shows for the item: the results of all its searches that were read there, as one.
   * @param {Store} store @returns {Row | undefined} */
  #united(store) {
    if(!this.#item)return undefined;
    const {searches,shown:[seen]}=itemResults(this.#item,[store],this.#itemKept);
    return seen && {status:`${seen.result.items.length} référence(s) pour l’article`+(seen.read<searches?`\u00a0: ${seen.read} de ses ${searches} recherches lue${seen.read>1?'s':''} ici.`:''),result:seen.result};
  }
  /** Where the item is in the list, above the search and in the bar at the bottom. Nothing when the page is not on an item. */
  #drawItem() {
    const item=this.#item,list=item?savedList():[],at=list.findIndex(i=>i.id===item?.id),next=list[at+1];
    const said=JSON.stringify(item && [item,at,list.length,next]);
    if(this.#crumbs.dataset.said===said)return;
    this.#crumbs.dataset.said=said;this.#crumbs.hidden=this.#words.hidden=!item;
    this.toggleAttribute('data-item',!!item);if(!item)this.removeAttribute('data-search');
    this.#renew.hidden=!item || this.hasAttribute('data-search');
    document.title=item?`${item.name} — Liste de courses`:this.#tab;
    if(this.#heading){this.#heading.textContent=item?item.name:this.#title;this.#heading.tabIndex=-1;}
    if(this.#note instanceof HTMLElement)this.#note.hidden=!!item;
    // In the header, an item is a part of the list.
    for(const link of document.querySelectorAll('.site-header nav a')){if((link.getAttribute('href')==='/liste')===!!item)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');}
    if(!item){this.#crumbs.replaceChildren();this.#words.replaceChildren();this.#panel.links([]);return;}
    const onward=next?[el('a',{className:'primary',href:itemAddress(next),textContent:'Article suivant →',ariaLabel:`Article suivant\u00a0: ${next.name}`})]:[];
    // Back by one of its links, the list brings the case of this item into view.
    const back=()=>{const way=el('a',{href:'/liste',textContent:'← Liste'});way.addEventListener('click',()=>{try {sessionStorage.setItem(FROM_KEY,item.id);} catch {}});return way;};
    this.#crumbs.replaceChildren(back(),el('span',{textContent:`Article ${at+1} sur ${list.length}`}));
    const change=`/liste?modifier=${encodeURIComponent(item.id)}`;
    // Its name is the title already: only the other words it is searched with, or the way to give it some.
    this.#words.replaceChildren(...(item.words.length?['Cherché aussi avec\u00a0: ',...item.words.map(textContent=>el('b',{textContent})),el('a',{href:change,textContent:'Modifier',ariaLabel:'Modifier les mots-clés'})]
      :[el('a',{href:change,textContent:'Ajouter un mot-clé'})]));
    const down=back();down.className='secondary';
    this.#panel.links([down,...onward]);
  }
  /** The article may have changed in another tab, or on another page before coming back to this one. */
  #reread() {
    const basket=savedBasket(),item=this.#item && (savedList().find(i=>i.id===this.#item?.id) ?? null);
    const article=(item?articleOf(basket,item):basket.find(a=>a.id===this.#article?.id)) ?? null;
    // An item that the list has no more, or under another name, is not what the page opened on.
    if((!item && !article) || (item && searchKey(item.name)!==searchKey(this.#opens()))){this.#leave(this.#item?'Cet article n’est plus dans la liste.':'Cet article n’est plus dans le panier.');return;}
    const same=article?holdsOnly(article,this.#selection):!this.#selection.length;
    this.#item=item;this.#article=article;this.#selection=article?.references ?? [];this.#drawItem();
    if(!same)this.#before=null;
    this.#again(same?this.#said:'');
  }
  /** What is ticked is for a new article again. @param {string} why */
  #leave(why) {
    this.#status.textContent=this.#status.textContent?.replace(this.#about(),'') ?? '';this.#article=this.#item=null;this.#drawItem();
    const url=new URL(location.href);url.searchParams.delete('article');
    try {history.replaceState(history.state,'',url);} catch {}
    this.#select(ticked(),null,why);
  }
  disconnectedCallback(){this.#running?.abort();this.#lifecycle.abort();this.#crumbs.remove();}
  /** What the search covers at the top of the window. */
  #measure(){document.documentElement.style.setProperty('--search-h',`${getComputedStyle(this.#form).position==='sticky'?this.#form.offsetHeight:0}px`);}
  /** @param {Store[]} stores */
  async #search(stores) {
    if(this.#running)return;
    const query=this.#input.value.trim();
    if(!text(query,100,2)){this.#status.textContent='Saisissez au moins deux caractères.';return;}
    if(!stores.length){this.#status.textContent='Choisissez un magasin dans les réglages.';return;}
    if(stores.length>20){this.#fold.open=true;this.#status.textContent='Recherchez magasin par magasin avec les boutons ci-dessous, ou gardez au plus 20 choix pour une recherche groupée.';return;}
    if(!navigator.onLine){this.#status.textContent='Une connexion Internet est nécessaire pour consulter les magasins.';return;}
    const controller=new AbortController();this.#running=controller;this.#forgetLimit();
    // Where it is and what it asks for are said in the search: it comes back for an item.
    this.toggleAttribute('data-search',true);this.#renew.hidden=true;this.#aged='';
    /** @type {ReturnType<typeof probe>} */
    const stopped=new Promise(resolve=>controller.signal.addEventListener('abort',()=>resolve({replies:[],invalid:false}),{once:true}));
    let refused=false,missing=0;
    // Without the extension nothing is searched: what was on screen comes back.
    const prior=new Map(this.#rows),untouched=()=>snapshot.forEach(s=>{const id=storeId(s),row=prior.get(id);this.#rows.set(id,row?.result?row:{status:'Non recherché'});});
    /** A store that gives nothing new keeps what it had on screen. @param {string} id @param {Row} row */
    const without=(id,row)=>{const result=prior.get(id)?.result;this.#rows.set(id,result?{...row,status:`${row.status} Ses résultats précédents restent affichés.`,result,prior:true}:row);};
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
      // Stopped before the extension answers, what was on screen comes back at once.
      const {replies,invalid}=await Promise.race([probe(window),stopped]);
      if(controller.signal.aborted)return;
      if(invalid||replies.length!==1){
        this.#say(replies.length>1?'Plusieurs extensions répondent. Gardez une seule installation active.':'Extension absente ou incompatible. Vérifiez son installation et, sur une prévisualisation, l’autorisation de cette adresse.');
        untouched();return;
      }
      const extension=replies[0];still(()=>this.#steps.start(extension));
      if(this.#on()){
        const id=this.#article?.id,name=(this.#item ?? this.#article)?.name;
        if(searchKey(query)!==searchKey(this.#opens()))this.#leave(`Autre recherche\u00a0: ce que vous cochez ne va plus dans « ${name} ».`);
        // It opens on this search even if it gets another name.
        else if(id)this.#article=changeBasket(basket=>setSearch(basket,id,query)).basket.find(a=>a.id===id)??this.#article;
      }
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
          // An item goes on showing what its other searches found in this store.
          if(this.#item){const k=searchKey(query);this.#itemKept.set(k,[...(this.#itemKept.get(k) ?? []).filter(s=>shopKey(s.store)!==shopKey(store)),{store,result}]);}
          this.#rows.set(key,this.#united(store) ?? {status:`${result.items.length} référence(s) pour « ${query} »`,result});
          // A ticked reference found again gets its new price, without another request.
          // So does one that « Rétablir » could bring back.
          const renewed=observe(this.#selection,store,result),before=this.#before && observe(this.#before,store,result);
          if(renewed!==this.#selection || before!==this.#before){this.#selection=renewed;this.#before=before;this.#again();}
          // And so does the basket: this is the only way its prices are renewed.
          const {basket,saved}=changeBasket(basket=>observeBasket(basket,store,result));
          if(!saved)refused=true;
          void keepResults(query,[{store,result}],basket);
        } catch(e) {
          const reason=e instanceof Error?e.message:'failed';still(()=>this.#steps.end(stopLabel(reason)));
          if(controller.signal.aborted)break;
          without(key,{status:searchError(reason),aside:true});missing++;
          // A blocked site stays available for human intervention; do not open more tabs over it.
          if(!unavailable(reason) && reason!=='unsupported' && reason!=='skipped') {
            snapshot.slice(i+1).forEach(s=>without(storeId(s),{status:'Non recherché : la recherche groupée a été interrompue.'}));
            this.#say(`Recherche arrêtée. Consultez le message sous « ${store.name} » ; vous pouvez relancer chaque magasin séparément.`);return;
          }
        }
        this.#render();
      }
      if(!controller.signal.aborted)this.#say(searchEnd(snapshot.length,missing)+(refused?' Ceux du panier n’ont pas pu être mis à jour : enregistrement refusé par le navigateur.':''));
    } catch { if(!controller.signal.aborted){
      this.#say('Connexion à l’extension interrompue. Réessayez.');
      untouched();
    } }
    finally {
      // Input/store changes clear the rows. Never recreate their stale results.
      if(controller.signal.aborted){for(const [key,row] of this.#rows)if(!row.result && /En attente|Recherche en cours/.test(row.status))without(key,{status:'Recherche annulée.'});}
      const stopping=document.activeElement===this.#cancel;
      this.#results.still(()=>{this.#running=null;this.#where.textContent='';this.#render();});
      // The focus does not go away with the button that stops the search, nor to one that starts another.
      if(stopping)this.#form.focus();
    }
  }
  /** What a search says when there may be results on screen. @param {string} text */
  #say(text){this.#results.still(()=>{this.#status.textContent=this.#about()+text;});}
  /** The stores whose results are on screen, with these results. */
  #shown() {
    return this.#stores.flatMap(store=>{const result=this.#rows.get(storeId(store))?.result;return result?[{store,result}]:[];});
  }
  /** What the stores that answered the last search gave. */
  #answers(){return this.#stores.flatMap(store=>{const row=this.#rows.get(storeId(store));return row?.result && !row.prior?[row.result]:[];});}
  /** The selection with the prices of the results on screen. @param {readonly Reference[]} selection */
  #observed(selection) {
    for(const {store,result} of this.#shown())selection=observe(selection,store,result);
    return selection;
  }
  /** The button for everything on screen, once the results or what is ticked changed. */
  #drawAll() {
    const boxes=[...this.#results.element.querySelectorAll('input')],label=boxes.every(box=>box.checked)?'Tout désélectionner':'Tout sélectionner';
    // The focus does not go away with it, as when another tab changes the stores.
    if(!boxes.length && document.activeElement===this.#all)this.#rest();
    this.#all.hidden=!boxes.length;
    if(this.#all.textContent!==label)this.#all.textContent=label;
  }
  /** Another selection. What was said of the limit goes away with the one before.
   * @param {readonly Reference[]} selection @param {readonly Reference[] | null} [before] what « Rétablir » brings back
   * @param {string} [said] what was just done
   * @param {((basket: import('./basket.js').Basket) => import('./basket.js').Basket) | null} [takeBack] what undoes it in the basket */
  #select(selection,before=null,said='',takeBack=null) {
    const item=this.#item,refused='Enregistrement refusé par le navigateur. Le panier n’a pas changé.';
    // The first tick on an item of the list makes its article, under its identifier and its name; after the last untick, it
    // brings back the one that was taken out, as it was.
    if(item && !this.#article && selection.length){
      const gone=this.#gone,{basket,saved}=changeBasket(basket=>withArticle(basket,item,selection,gone)),article=articleOf(basket,item);
      if(!saved || !article){this.#again(saved?`Le panier est limité à ${MAX_ARTICLES} articles.`:refused);return;}
      this.#article=article;this.#gone=null;this.#articles=basket.length;said||='Ajouté au panier.';
    }
    if(this.#article && item && !selection.length){
      // And the last one takes it out: the item stays in the list.
      const {id}=this.#article;
      /** @type {{article: import('./basket.js').Article, at: number} | null} */
      let gone=null;
      const {basket,saved}=changeBasket(basket=>{const at=basket.findIndex(a=>a.id===id);gone=at<0?null:{article:basket[at],at};return removeArticle(basket,id);});
      if(!saved){this.#again(refused);return;}
      this.#article=null;this.#gone=gone;this.#articles=basket.length;said||='Plus rien n’est coché\u00a0: l’article est retiré du panier. Il reste dans votre liste.';
    }
    else if(this.#article){
      const {id}=this.#article;
      if(!selection.length){this.#again(LAST);return;}
      const {basket,saved}=changeBasket(basket=>replaceReferences(basket,id,selection)),article=basket.find(a=>a.id===id);
      if(!article){this.#leave('Cet article n’est plus dans le panier.');return;}
      if(!saved){this.#again('Enregistrement refusé par le navigateur. L’article n’a pas changé.');return;}
      // On an item the bar counts what is ticked: that it is saved was said at the first tick.
      this.#article=article;selection=article.references;if(!item)said||='Article mis à jour dans le panier.';
    }
    this.#selection=selection;this.#before=before;this.#takeBack=takeBack;this.#limit.textContent='';this.#again(said);
  }
  /** Keeps the selection as it is now, and ticks the same references in every store. */
  #again(said=this.#said) {
    this.#said=said;
    const selection=this.#selection;
    if(!this.#on())try {sessionStorage.setItem(SELECTION_KEY,JSON.stringify(selection));this.#kept=true;} catch {this.#kept=false;}
    const message=[said,this.#on() || this.#kept || !selection.length?'':'Enregistrement impossible. La sélection ne dure que le temps de cette page.'].filter(Boolean).join(' ');
    const ids=new Set(selection.map(r=>r.id));
    for(const box of this.#results.element.querySelectorAll('input')){box.checked=ids.has(box.dataset.reference ?? '');if(selection.length<MAX_REFERENCES)box.setCustomValidity('');}
    this.#drawAll();
    this.#panel.show(selection,!!this.#before,message,this.#articles,!!this.#takeBack,this.#item?.name ?? this.#article?.name ?? '');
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
      // Said next to the box, like the limit.
      if(!box.checked && this.#article && !this.#item && this.#selection.length===1){box.checked=true;box.setCustomValidity(LAST);box.reportValidity();}
      else if(!box.checked)this.#select(removeReference(this.#selection,id),this.#selection);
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
    const item=this.#item,seen=item && caseOf(item,this.#stores,this.#itemKept,[]);
    // An item names no search: some of its own may not have been made.
    const shown=this.#shown(),nothing=this.#running?'':seen?(shown.length?itemNothing(seen):''):nothingFound(this.#input.value.trim(),this.#stores.length,this.#answers());
    // Its words, or the way to give it some when it has no product.
    if(item)this.#words.hidden=!item.words.length && !(seen && !seen.products && shown.length && !this.#running);
    this.#panel.tickable(!seen || !!seen.products);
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
    const results=this.#answers(),note=[shopsNote(results),this.#aged].filter(Boolean).join(' · ');
    // For an item, a store answered once all its searches were read there, as its case counts them.
    const answered=this.#item?caseOf(this.#item,this.#stores,this.#itemKept,[]).answered:results.length;
    this.#count.replaceChildren(shopsLabel(all.length,answered),...(note?[' ',el('small',{textContent:note})]:[]));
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
