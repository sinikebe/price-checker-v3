// @ts-check
/* « Mes magasins »: the stores where the prices are asked. The first time, three things are asked one at a time: the extension, the
 * town, the stores. Later the chosen stores come first, and the same search adds others. One button asks every retailer, and their
 * stores come in one list, the nearest first. */
import { el, place } from './dom.js';
import { siteKind } from './extension-probe.js';
import { findStores, nearestFirst, targetsFor } from './find-stores.js';
import { BRANDS } from './retailers.js';
import { MAX_STORES } from './session.js';
import { stopLabel } from './steps.js';
import { guidanceMode, ignoreSecondTap, saveGuidanceMode, stepsView } from './steps-view.js';
import { locatorError } from './store-locator.js';
import { MAX_SELECTED, MIN_ADDRESS, PREFERENCES_KEY, areaOf, beyondRadius, parsePreferences, storeId, text, toggleStore, withinRadius } from './stores.js';
import { TEST_PACKAGE } from './tester-package.js';
import { undoLine } from './undo-line.js';

/** @typedef {import('./stores.js').Store} Store */
/** @typedef {import('./retailers.js').Channel} Channel */
/** @typedef {import('./find-stores.js').Line} Line */
/** @typedef {import('./session.js').Extension} Extension */

const WAY = { drive: 'Drive', delivery: 'Livraison' };
/** The distances proposed for a drive, in kilometres. */
const RADII = [2, 5, 10, 20, 50];
/** An answer of the extension younger than this is not asked again before a search. */
const FRESH = 60_000;
/** A press still counts as « under the finger » this long after it ends: the click comes after it. */
const PRESS = 1000;

/** @param {string} key */
function read(key) { try { return localStorage.getItem(key); } catch { return null; } }
/** @param {number} count */
const some = count => (count ? `${count} magasin${count > 1 ? 's' : ''}` : 'aucun magasin');
/** @param {number} distance */
const km = distance => `${distance.toLocaleString('fr-FR', { maximumFractionDigits: 1 })}\u00a0km`;
/** @param {string} id */
const brandName = id => BRANDS.find(brand => brand.id === id)?.name ?? id;
/** How a store is reached, and how far it is or where it delivers. @param {Store} store */
const noteOf = store => [WAY[store.channel], store.distance_km === null ? areaOf(store) : km(store.distance_km)].filter(Boolean).join(', ');
/** @param {HTMLElement} node */
const visible = node => node.isConnected && node.getClientRects().length > 0;

/** What the extension is, or what is wrong with it, in words. @param {Extension} extension */
function extensionWords({ state, info }) {
  if (state === 'unknown') return '';
  if (state === 'checking') return 'Vérification de l’extension…';
  if (state === 'several') return 'Plusieurs extensions répondent. Gardez-en une seule, puis rechargez cette page.';
  if (state === 'incompatible') return 'Cette extension ne convient pas à ce site. Remplacez-la par celle de «\u00a0Ajouter l’extension\u00a0».';
  if (!info) {
    return siteKind(location.origin, TEST_PACKAGE) === 'preview'
      ? `L’extension ne répond pas. Cette adresse est un essai du site\u00a0: autorisez ${location.origin} dans le menu de l’extension, puis rechargez cette page.`
      : 'L’extension ne répond pas. Ajoutez-la ou activez-la, puis rechargez cette page.';
  }
  return info.targets.length ? `Extension ${info.version}\u00a0: elle répond.` : `Extension ${info.version}\u00a0: elle ne sait pas chercher de magasins. Remplacez-la par celle de «\u00a0Ajouter l’extension\u00a0».`;
}

/** What the line of a retailer says. @param {Line} line */
function lineWords({ state, waiting, stores, partial, reason }) {
  if (waiting) return 'à vous d’agir';
  if (state === 'done') return some(stores.length) + (partial ? ', liste incomplète' : '');
  if (state === 'failed') return locatorError(reason);
  return { pending: 'en attente', running: 'en cours…', asking: 'quelle commune\u00a0?', stopped: 'arrêté' }[state];
}

/** @param {import('./session.js').Session} session @param {import('./app.js').Go} go @returns {import('./app.js').View} */
export function make(session, go) {
  let prefs = parsePreferences(read(PREFERENCES_KEY));
  /** @type {Channel} */
  let channel = 'drive';
  /** The first time: no store is chosen yet. `step` 0 while the extension is looked for, then 1 to 3; it never goes back. */
  let wizard = false, step = 3;
  /** Later: whether « Ajouter un magasin » was pressed. */
  let adding = false;
  /** The search under way, or the last one. @type {ReturnType<typeof findStores> | null} */
  let finder = null;
  /** What each retailer answered for the town, by retailer and way. @type {Map<string, readonly Store[]>} */
  const results = new Map();
  /** A search that waits for the extension to say that it is there; `turn` tells it that it was stopped meanwhile. */
  let starting = false, turn = 0, checked = 0;
  /** Why the last press on the search button asked nothing. */
  let notice = '';
  /** Whether the visitor said that the extension is there, the browser refused to save, the limit was met. */
  let told = false, unsaved = false, full = false;
  /** The store just removed, and where it was. @type {{store: Store, at: number} | null} */
  let removed = null;
  /** What takes the focus at the next drawing, on purpose. @type {(() => HTMLElement | null | undefined) | null} */
  let moveTo = null;

  const title = el('h1', { tabIndex: -1, textContent: 'Mes magasins' }), count = el('p', { className: 'hint' });
  const looking = el('p', { className: 'lead', textContent: 'Je regarde si l’extension est là…' });
  looking.setAttribute('role', 'status');

  // Step 1: the extension.
  const problem = el('p', { className: 'stores-why' });
  problem.setAttribute('role', 'status');
  const first = el('div', { className: 'stores-part' },
    el('p', { textContent: 'Les magasins n’affichent leurs prix que sur leur site. L’extension les lit pour vous, seulement quand vous le demandez.' }), problem);
  const nextTown = el('li', { textContent: 'Ensuite\u00a0: votre commune' });
  const next = el('ol', { className: 'stores-next' }, nextTown, el('li', { textContent: 'Ensuite\u00a0: vos magasins' }));

  // The chosen stores.
  const mine = el('ul', { className: 'stack' }), none = el('p', { className: 'hint', textContent: 'Aucun magasin choisi.' });
  mine.setAttribute('role', 'list');
  const undo = undoLine('stores-said', () => putBack());
  undo.element.classList.add('stores-undo');
  const many = el('p', { className: 'stores-why' });
  const more = el('button', { type: 'button', className: 'secondary', textContent: 'Ajouter un magasin' });
  const chosen = el('div', { className: 'stores-part' }, mine, none, undo.element, many, more);

  // The search: the town, the way, then every retailer.
  const heading = el('h2', { tabIndex: -1, textContent: 'Ajouter un magasin' });
  const input = el('input', { id: 'stores-town', type: 'text', maxLength: 250, placeholder: '69003 Lyon', enterKeyHint: 'search' });
  const townHint = el('span', { id: 'stores-town-hint', className: 'hint', textContent: 'Code postal et nom.' });
  const why = el('p', { id: 'stores-town-why', className: 'stores-why' });
  why.setAttribute('role', 'alert');
  input.setAttribute('aria-describedby', `${townHint.id} ${why.id}`);
  const privacy = el('p', { className: 'hint', textContent: 'Elle reste sur cet appareil et ne va qu’au site des magasins.' });
  const ways = /** @type {const} */ (['drive', 'delivery']).map(way => {
    const radio = el('input', { type: 'radio', name: 'stores-way', value: way, checked: way === channel });
    radio.addEventListener('change', () => { channel = way; halt(); draw(); });
    return el('label', {}, radio, WAY[way]);
  });
  const radius = el('select', { ariaLabel: 'Distance des drives' });
  const way = el('fieldset', { className: 'stores-ways' }, el('legend', { className: 'unseen', textContent: 'Façon de faire vos courses' }), ...ways, radius);
  const around = el('button', { type: 'submit', className: 'primary', textContent: 'Chercher autour de moi' });
  const stop = el('button', { type: 'button', className: 'secondary', textContent: 'Arrêter', hidden: true });
  const form = el('form', { id: 'stores-form', className: 'stores-part', noValidate: true },
    el('div', { className: 'field' }, el('label', { htmlFor: input.id, textContent: 'Ma commune' }), input, townHint), why, privacy, way, around, stop);
  const status = el('p', { tabIndex: -1 });
  status.setAttribute('role', 'status');
  const lines = el('ul', { className: 'stores-lines' }), found = el('ul', { className: 'stack' }), beyond = el('p', { className: 'hint' });
  for (const list of [lines, found]) list.setAttribute('role', 'list');
  const steps = stepsView(() => (visible(status) ? status : title).focus({ preventScroll: true }));
  steps.doing.classList.add('stores-doing');
  // What a store asks of the visitor stands at one place, above the retailers: nothing that is being read comes between.
  const outcome = el('div', { className: 'stores-part' }, status, steps.doing, steps.step, lines, found, beyond);
  const panel = el('div', { className: 'stores-part' }, heading, form, outcome);

  // What is rarely needed.
  const modes = /** @type {const} */ (['auto', 'manual']).map(mode => {
    const radio = el('input', { type: 'radio', name: 'stores-guidance', value: mode });
    radio.addEventListener('change', () => { unsaved = !saveGuidanceMode(mode); draw(); });
    return radio;
  });
  const guidance = el('fieldset', { className: 'stores-guidance', hidden: true }, el('legend', { textContent: 'Sur les sites des magasins' }),
    el('label', {}, modes[0], 'L’extension agit seule'), el('label', {}, modes[1], 'J’agis moi-même, elle me dit quoi faire'));
  const extension = el('p', {});
  extension.setAttribute('role', 'status');
  const install = el('a', { className: 'plain', href: '/tester-extension', textContent: 'Ajouter l’extension' });
  const verify = el('button', { type: 'button', className: 'secondary', textContent: 'Vérifier l’extension' });
  const options = el('details', { className: 'stores-options' }, el('summary', { textContent: 'Plus d’options' }),
    el('div', { className: 'stores-part' }, guidance, extension, install, verify, steps.log));
  const storage = el('p', { className: 'stores-why' });
  storage.setAttribute('role', 'status');

  const element = el('div', { className: 'stores-view' }, title, count, looking, first, chosen, panel, next, storage, options);

  const add = el('a', { className: 'primary', href: '/tester-extension', textContent: 'Ajouter l’extension' });
  const have = el('button', { type: 'button', className: 'secondary', textContent: 'Je l’ai ajoutée' });
  // The button of the second step is that of the search: the town is all it needs, and the visitor asked for it.
  const begin = el('button', { type: 'submit', className: 'primary', textContent: 'Chercher autour de moi' });
  begin.setAttribute('form', form.id);
  const prices = el('button', { type: 'button' });
  const bar = el('div', {}, add, have, begin, prices);

  /* Nothing moves under a finger. A store that comes nearer than others takes its place in the list at once, so that the list is
   * always the nearest first; what the visitor presses, has the focus on, touched last, points at, or else the first line of the list
   * in the window when the list began above it, is then put back where it was by scrolling the page by what was added above it.
   * One line is held: those under it still go down when a store comes between. */
  /** @type {HTMLElement | null} */
  let pressed = null;
  /** @type {HTMLElement | null} */
  let pointed = null;
  let released = 0;
  /** @param {Event} event */
  const control = event => (event.target instanceof Element ? /** @type {HTMLElement | null} */ (event.target.closest('label, button, a, input, select, summary')) : null);
  element.addEventListener('pointerdown', event => { pressed = control(event); released = Infinity; });
  for (const type of /** @type {const} */ (['pointerup', 'pointercancel'])) addEventListener(type, () => { released = Date.now(); });
  element.addEventListener('pointerover', event => { if (event.pointerType === 'mouse') pointed = control(event); });
  element.addEventListener('pointerleave', () => { pointed = null; });
  const anchor = () => {
    if (pressed && Date.now() - released < PRESS && visible(pressed)) return pressed;
    const active = document.activeElement, edge = document.querySelector('.site-header')?.getBoundingClientRect().bottom ?? 0;
    /** @param {HTMLElement} node */
    const seen = node => { const { top, bottom } = node.getBoundingClientRect(); return visible(node) && bottom > edge && top < innerHeight; };
    // What has the focus counts while it is in the window: a field left far above says nothing of what is being read.
    if (active instanceof HTMLElement && active !== title && element.contains(active) && seen(active)) return active;
    // A browser that gives no focus to a box that is tapped: the last thing touched, while it is still there.
    if (pressed && seen(pressed)) return pressed;
    if (pointed && seen(pointed)) return pointed;
    if (!visible(found) || found.getBoundingClientRect().top >= edge) return null;
    return /** @type {HTMLElement | undefined} */ ([...found.children].find(row => row.getBoundingClientRect().top >= edge)) ?? null;
  };
  /** @param {() => boolean | void} change Says whether it moved the focus on purpose: the page then follows it. */
  const steady = change => {
    const kept = anchor(), top = kept?.getBoundingClientRect().top ?? 0;
    if (change() || !kept || !visible(kept)) return;
    const moved = kept.getBoundingClientRect().top - top;
    if (Math.abs(moved) >= 1) scrollBy({ top: moved, behavior: 'instant' });
  };

  const savePrefs = () => { try { localStorage.setItem(PREFERENCES_KEY, JSON.stringify(prefs)); unsaved = false; } catch { unsaved = true; } };
  /** @param {Store[]} stores */
  const saveStores = stores => { unsaved = !session.setStores(stores); };
  const check = async () => {
    const answer = await session.check();
    checked = Date.now();
    return answer;
  };
  /** Stops what is asked of the stores: what they gave stays. */
  const halt = () => { turn++; starting = false; finder?.stop(); };

  /** @type {Map<string, {node: HTMLElement, said: HTMLElement, again: HTMLButtonElement, choices: HTMLElement, drawn: string}>} */
  const lineNodes = new Map();
  /** @param {Line} line */
  const lineOf = line => {
    const { adapter } = line.target, name = brandName(adapter);
    let known = lineNodes.get(adapter);
    if (!known) {
      const said = el('span', {}), choices = el('div', { className: 'stores-choices', hidden: true });
      const again = el('button', { type: 'button', className: 'plain', textContent: 'Réessayer', ariaLabel: `Réessayer ${name}`, hidden: true });
      again.addEventListener('click', event => { ignoreSecondTap(event); finder?.retry(adapter); });
      known = { node: el('li', { tabIndex: -1 }, el('p', {}, el('strong', { textContent: name }), '\u00a0: ', said), again, choices), said, again, choices, drawn: '' };
      lineNodes.set(adapter, known);
    }
    const drawn = JSON.stringify([line.state, line.waiting, line.stores.length, line.partial, line.reason, line.addresses]);
    if (known.drawn !== drawn) {
      const { node, said, again, choices } = known;
      known.drawn = drawn;
      said.textContent = lineWords(line);
      node.dataset.state = line.waiting ? 'waiting' : line.state;
      again.hidden = line.state !== 'failed' && line.state !== 'stopped';
      choices.hidden = line.state !== 'asking';
      choices.replaceChildren(...(line.state === 'asking' ? line.addresses : []).map(address => {
        const button = el('button', { type: 'button', className: 'secondary', textContent: address });
        button.addEventListener('click', event => { ignoreSecondTap(event); finder?.choose(adapter, address); });
        return button;
      }));
    }
    return known.node;
  };

  /** A store with its box, in the list of the search. @type {Map<string, {node: HTMLElement, box: HTMLInputElement, store: Store, show: (store: Store) => void}>} */
  const picks = new Map();
  /** @param {Store} store */
  const pickOf = store => {
    const id = storeId(store);
    let known = picks.get(id);
    if (!known) {
      const box = el('input', { type: 'checkbox' }), name = el('span', { className: 'row-name' }), note = el('span', { className: 'row-note' }), address = el('span', { className: 'row-note' });
      const label = el('label', { className: 'row stores-pick' }, box, el('span', { className: 'row-main' }, name, note, address));
      const one = known = { node: el('li', {}, label), box, store, show(now) { one.store = now; name.textContent = now.name; note.textContent = noteOf(now); address.textContent = now.address; } };
      box.addEventListener('change', () => {
        const now = session.stores, on = now.some(other => storeId(other) === id);
        if (box.checked === on) return;
        full = box.checked && now.length >= MAX_SELECTED;
        if (full) box.checked = false; else saveStores(toggleStore(now, one.store));
        draw();
      });
      one.show(store);
      picks.set(id, one);
    } else if (known.store !== store && JSON.stringify(known.store) !== JSON.stringify(store)) known.show(store);
    return known;
  };

  /** A chosen store, with the way to remove it. @type {Map<string, {node: HTMLElement, button: HTMLButtonElement, drawn: string}>} */
  const rows = new Map();
  /** @param {Store} store */
  const rowOf = store => {
    const id = storeId(store), drawn = JSON.stringify(store), known = rows.get(id);
    if (known?.drawn === drawn) return known;
    const button = el('button', { type: 'button', className: 'plain', textContent: 'Retirer', ariaLabel: `Retirer ${store.name}` });
    button.addEventListener('click', event => {
      ignoreSecondTap(event);
      const now = session.stores, at = now.findIndex(other => storeId(other) === id);
      if (at < 0) return;
      removed = { store: now[at], at };
      saveStores(now.filter((_, index) => index !== at));
      undo.say(`${store.name} retiré.`, true);
      // The line goes away with its button: the way back takes the focus.
      moveTo = () => undo.button;
      draw();
    });
    const node = el('li', { className: 'row' }, el('span', { className: 'row-main' },
      el('span', { className: 'row-name', textContent: store.name }), el('span', { className: 'row-note', textContent: noteOf(store) }), el('span', { className: 'row-note', textContent: store.address })), button);
    const made = { node, button, drawn };
    rows.set(id, made);
    return made;
  };
  function putBack() {
    if (!removed) return;
    const { store, at } = removed, now = session.stores, id = storeId(store);
    removed = null;
    if (!now.some(other => storeId(other) === id) && now.length < MAX_SELECTED) saveStores([...now.slice(0, at), store, ...now.slice(at)]);
    undo.say(`${store.name} est de retour.`);
    moveTo = () => rows.get(id)?.button ?? title;
    draw();
  }

  /** @returns {boolean} Whether the focus was moved on purpose. */
  const paint = () => {
    const { stores, items, running } = session, state = session.extension, active = document.activeElement;
    const held = active instanceof HTMLElement && active !== title && (element.contains(active) || bar.contains(active)) ? active : null, home = held?.closest('li');
    const busy = starting || !!finder?.busy, searching = wizard ? step === 3 : adding, ids = new Set(stores.map(storeId));

    count.hidden = !wizard || !step; count.textContent = `Étape ${step || 1} sur 3`;
    looking.hidden = !wizard || step > 0;
    first.hidden = !wizard || step !== 1;
    const wrong = wizard && step === 1 && (told || state.state === 'several' || state.state === 'incompatible') ? extensionWords(state) : '';
    if (problem.textContent !== wrong) problem.textContent = wrong;
    next.hidden = !wizard || (step !== 1 && step !== 2); nextTown.hidden = step !== 1;
    for (const button of [have, verify]) button.setAttribute('aria-disabled', String(state.state === 'checking'));

    chosen.hidden = wizard;
    if (!wizard) {
      place(mine, stores.map(store => rowOf(store).node));
      for (const id of [...rows.keys()]) if (!ids.has(id)) rows.delete(id);
      none.hidden = stores.length > 0; more.hidden = adding;
      const over = stores.length - MAX_STORES, late = over > 0 ? `Une recherche de prix prend ${MAX_STORES} magasins au plus. Retirez-en ${over}.` : '';
      if (many.textContent !== late) many.textContent = late;
    }

    panel.hidden = wizard ? step < 2 : !adding;
    heading.hidden = wizard; privacy.hidden = wizard && step === 3;
    way.hidden = outcome.hidden = !searching;
    around.hidden = !searching || busy; stop.hidden = !searching || !busy;
    if (document.activeElement !== input && input.value !== prefs.address) input.value = prefs.address;
    const shownRadii = [...new Set([...RADII, prefs.radius])].sort((a, b) => a - b);
    if (radius.options.length !== shownRadii.length) radius.replaceChildren(...shownRadii.map(value => el('option', { value: String(value), textContent: `Jusqu’à ${km(value)}` })));
    radius.value = String(prefs.radius); radius.hidden = channel !== 'drive';

    // The stores of every retailer in one list. A chosen one stays, however far it is.
    const all = [...results.values()].flat(), within = new Set(withinRadius(all, prefs.radius));
    const listed = nearestFirst([...new Map([...(wizard ? stores : []), ...all.filter(store => within.has(store) || ids.has(storeId(store)))].map(store => [storeId(store), store])).values()]);
    place(lines, (finder?.lines ?? []).map(lineOf));
    place(found, listed.map(store => {
      const { node, box } = pickOf(store), on = ids.has(storeId(store));
      if (box.checked !== on) box.checked = on;
      node.firstElementChild?.toggleAttribute('data-on', on);
      return node;
    }));
    lines.hidden = !lines.children.length; found.hidden = !listed.length;
    const far = beyondRadius(all, prefs.radius, stores), hides = far ? `${some(far)} à plus de ${km(prefs.radius)}\u00a0: changez la distance pour ${far > 1 ? 'les' : 'le'} voir.` : '';
    if (beyond.textContent !== hides) beyond.textContent = hides;
    let says = notice;
    if (starting) says = 'Vérification de l’extension…';
    else if (finder?.busy) says = 'Recherche en cours…';
    else if (finder) {
      const got = finder.lines.reduce((sum, line) => sum + line.stores.length, 0), asks = finder.lines.some(line => line.state === 'asking');
      says = asks ? `${some(got)} pour l’instant. Une question attend votre réponse.`.replace(/^a/, 'A')
        : `Recherche ${finder.lines.some(line => line.state === 'stopped') ? 'arrêtée' : 'terminée'}\u00a0: ${some(got)}.`;
    }
    if (status.textContent !== says) status.textContent = says;

    // Kept as it is during a check, so that nothing moves for a moment.
    if (state.state !== 'checking') { guidance.hidden = !state.info?.guidance; install.hidden = state.state === 'ready' || state.state === 'unknown'; }
    for (const radio of modes) radio.checked = radio.value === guidanceMode();
    const words = extensionWords(state);
    if (extension.textContent !== words) extension.textContent = words;
    const refused = unsaved ? 'Votre navigateur refuse d’enregistrer. Vos choix restent le temps de cette page.'
      : full ? `Vous avez déjà ${MAX_SELECTED} magasins. Retirez-en un pour en ajouter.` : '';
    if (storage.textContent !== refused) storage.textContent = refused;

    options.hidden = wizard && step < 2;
    add.hidden = have.hidden = !wizard || step !== 1;
    begin.hidden = !wizard || step !== 2;
    prices.hidden = wizard && step < 3;
    const can = items.length > 0 && stores.length > 0 && stores.length <= MAX_STORES && !running;
    prices.textContent = can ? `Chercher les prix, ${some(stores.length)}` : 'Revenir à ma liste';
    prices.className = can || stores.length ? 'primary' : 'secondary';
    prices.dataset.search = can ? 'yes' : '';

    const wanted = moveTo?.();
    moveTo = null;
    if (wanted && visible(wanted)) { wanted.focus(); return true; }
    // What had the focus went away: it goes to something near that a second Enter does not set off.
    if (held && !visible(held)) (home && visible(home) ? home : visible(status) ? status : title).focus({ preventScroll: true });
    return false;
  };
  const draw = () => steady(paint);

  /** Asks every retailer for the stores around the town. */
  const search = async () => {
    const address = input.value.trim();
    if (!text(address, 250, MIN_ADDRESS)) {
      // The button is never grey: it says what it waits for.
      why.textContent = `Écrivez au moins ${MIN_ADDRESS} caractères, par exemple «\u00a069003 Lyon\u00a0».`;
      input.setAttribute('aria-invalid', 'true');
      moveTo = () => input;
      draw();
      return;
    }
    if (starting || finder?.busy) return;
    if (wizard && step === 2) step = 3;
    notice = session.running ? 'Les prix sont en cours de recherche. Attendez la fin, ou arrêtez-la dans «\u00a0Ma liste\u00a0».'
      : navigator.onLine ? '' : 'Pas de connexion Internet\u00a0: les magasins ne peuvent pas répondre.';
    finder = null; lineNodes.clear();
    if (notice) { draw(); return; }
    const mine = ++turn;
    starting = true;
    draw();
    const answer = session.extension.info && Date.now() - checked < FRESH ? session.extension : await check();
    if (mine !== turn) return;
    starting = false;
    const { info } = answer;
    if (!info || !targetsFor(info, channel).length) {
      notice = info ? `L’extension ne propose aucun magasin en ${WAY[channel].toLowerCase()}.` : extensionWords(answer);
      draw();
      return;
    }
    steps.start(info);
    for (const key of [...results.keys()]) if (key.endsWith(`:${channel}`)) results.delete(key);
    const asked = finder = findStores(window, info, {
      channel, address,
      guide: target => {
        if (!info.guidance) return undefined;
        const mode = guidanceMode(), name = brandName(target.adapter);
        steps.shop(target.adapter, target.channel, mode);
        // What waits for the visitor comes into view; what the extension does alone moves nothing.
        return { mode, onStep: (shown, actions) => { if (shown.state === 'waiting') steps.show(shown, actions, `Continuer sans ${name}`); else steady(() => steps.show(shown, actions)); } };
      },
      ended: (target, locations, reason) => {
        steady(() => steps.end(!locations ? stopLabel(reason) : locations.kind === 'stores' ? some(locations.stores.length) : `${locations.addresses.length} commune(s) proposée(s)`));
        if (locations?.kind !== 'stores') return;
        results.set(`${target.adapter}:${target.channel}`, locations.stores);
        // A chosen store that is found again says where it is now.
        const fresh = session.stores.map(store => locations.stores.find(other => storeId(other) === storeId(store)) ?? store);
        if (JSON.stringify(fresh) !== JSON.stringify(session.stores)) saveStores(fresh);
      },
    }, () => { if (finder === asked) draw(); });
    asked.start();
    draw();
  };

  form.addEventListener('submit', event => { event.preventDefault(); void search(); });
  // The button goes away when it is used: a second tap is not for what takes its place.
  for (const button of [begin, around]) button.addEventListener('click', ignoreSecondTap);
  stop.addEventListener('click', event => { ignoreSecondTap(event); halt(); draw(); });
  input.addEventListener('input', () => {
    prefs = { ...prefs, address: input.value };
    savePrefs();
    if (text(input.value, 250, MIN_ADDRESS)) { why.textContent = ''; input.removeAttribute('aria-invalid'); }
    // The stores found are those of another town now; the chosen ones stay.
    if (starting || (finder && finder.address !== input.value.trim())) { halt(); finder = null; lineNodes.clear(); results.clear(); notice = ''; }
    draw();
  });
  radius.addEventListener('change', () => { prefs = { ...prefs, radius: Number(radius.value) }; savePrefs(); draw(); });
  more.addEventListener('click', () => { adding = true; moveTo = () => heading; draw(); });
  have.addEventListener('click', async () => {
    if (session.extension.state === 'checking') return;
    told = true;
    const { state } = await check();
    // Its button goes away: the next thing asked takes the focus.
    if (state === 'ready' && wizard && step === 1) { step = 2; moveTo = () => input; }
    draw();
  });
  verify.addEventListener('click', () => { if (session.extension.state !== 'checking') void check(); });
  options.addEventListener('toggle', () => { if (options.open && session.extension.state === 'unknown') void check(); });
  prices.addEventListener('click', () => {
    if (prices.dataset.search) { halt(); void session.search(); }
    go('');
  });
  // Another tab may have changed who acts on the sites, or the town.
  addEventListener('storage', ({ key }) => {
    if (key === PREFERENCES_KEY && document.activeElement !== input && !finder && !starting) prefs = parsePreferences(read(PREFERENCES_KEY));
    if (element.isConnected) draw();
  });
  addEventListener('pagehide', halt);

  return {
    element, bar, update: draw, title: () => 'Mes magasins',
    open() {
      // A search under way keeps the page as it is; otherwise the first steps are for a visitor who has no store.
      if (!starting && !finder?.busy) {
        const { state } = session.extension;
        wizard = session.stores.length === 0; adding = false; notice = ''; told = false; full = false;
        if (!wizard) { removed = null; undo.say(''); }
        else if (finder) step = 3;
        else if (state === 'ready') step = 2;
        else if (state === 'several' || state === 'incompatible') step = 1;
        else {
          step = 0;
          void check().then(answer => { if (wizard && step === 0) { step = answer.state === 'ready' ? 2 : 1; draw(); } });
        }
      }
      draw();
    },
  };
}
