// @ts-check
import { BRANDS } from './retailers.js';
import { el } from './dom.js';
import { STORAGE_KEY, PREFERENCES_KEY, MAX_SELECTED, MIN_ADDRESS, parseSelection, parsePreferences, storeId, toggleStore, withinRadius, beyondRadius, beyondLabel, text } from './stores.js';
import { probe } from './extension-probe.js';
import { locateStores, locatorError } from './store-locator.js';
import { stopLabel } from './steps.js';
import { GUIDANCE_KEY, guidanceMode, ignoreSecondTap, saveGuidanceMode, stepsView } from './steps-view.js';
/** @typedef {import('./stores.js').Store} Store */
/** @typedef {import('./retailers.js').LocatorTarget} Target */
/** @typedef {{brand: string, count: HTMLElement, actions: HTMLElement, list: HTMLElement, status: HTMLElement, beyond: HTMLElement, choices: HTMLElement, buttons: HTMLButtonElement[]}} Section */
/** @param {string} key */
function read(key) { try { return localStorage.getItem(key); } catch { return null; } }
const modeName = { drive: 'Drive', delivery: 'Livraison' };
class Settings extends HTMLElement {
  #selection = parseSelection(read(STORAGE_KEY));
  #preferences = parsePreferences(read(PREFERENCES_KEY));
  /** @type {import('./extension-probe.js').ExtensionInfo | null} */
  #extension = null;
  /** @type {AbortController | null} */
  #request = null;
  #checking = false;
  #unsaved = new Set();
  #lifecycle = new AbortController();
  /** @type {Map<string, Store[]>} */
  #results = new Map();
  /** @type {Section[]} */
  #sections = [];
  #address = el('input', { type: 'text', autocomplete: 'street-address', maxLength: 250, value: this.#preferences.address });
  #radius = el('input', { type: 'number', min: '1', max: '100', step: '1', value: String(this.#preferences.radius) });
  #connection = el('p', { className: 'hint' });
  #storage = el('p', { className: 'hint' });
  #addressHint = el('p', { className: 'hint', id: 'settings-address-hint' });
  #connect = el('button', { type: 'button', textContent: 'Vérifier l’extension' });
  #cancel = el('button', { type: 'button', textContent: 'Annuler la recherche', hidden: true });
  /** The section of the last search. @type {Section | null} */
  #searched = null;
  #steps = stepsView(() => this.#searched?.actions.focus());
  #modes = /** @type {const} */ (['auto', 'manual']).map(mode => {
    const radio = el('input', { type: 'radio', name: 'guidance', value: mode });
    radio.addEventListener('change', () => this.#kept(GUIDANCE_KEY, saveGuidanceMode(mode)));
    return radio;
  });
  /** Who acts on the shops' sites. Only there for an extension that lets the visitor choose. */
  #guidance = el('fieldset', { className: 'guidance', hidden: true }, el('legend', { textContent: 'Pendant une recherche' }),
    el('label', {}, this.#modes[0], 'Automatique'), el('label', {}, this.#modes[1], 'Manuel'),
    el('p', { id: 'settings-guidance-hint', textContent: 'En manuel, l’extension vous dit quoi faire sur le site du magasin et vous le faites vous-même.' }));

  connectedCallback() {
    if (this.firstChild) return;
    for (const status of [this.#connection, this.#storage]) status.setAttribute('role', 'status');
    this.#address.setAttribute('aria-describedby', this.#addressHint.id);
    this.#modes[1].setAttribute('aria-describedby', 'settings-guidance-hint');
    const dialog = el('dialog', { className: 'settings' });
    dialog.setAttribute('aria-labelledby', 'settings-title');
    const close = el('button', { type: 'button', className: 'settings-close', ariaLabel: 'Fermer', textContent: '×' });
    close.addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });
    dialog.addEventListener('close', () => this.#request?.abort());
    this.#connect.addEventListener('click', () => void this.#check());
    this.#cancel.addEventListener('click', e => { ignoreSecondTap(e); this.#request?.abort(); });
    this.#address.addEventListener('input', () => {
      this.#request?.abort();
      this.#preferences.address = this.#address.value;
      this.#results.clear();
      this.#sections.forEach(s => { s.choices.replaceChildren(); s.status.textContent = ''; });
      this.#persist(PREFERENCES_KEY, this.#preferences);
      this.#render(); this.#controls();
    });
    this.#radius.addEventListener('input', () => {
      if (!this.#radius.checkValidity() || !this.#radius.value) return;
      this.#preferences.radius = this.#radius.valueAsNumber;
      this.#persist(PREFERENCES_KEY, this.#preferences); this.#render();
    });
    dialog.append(el('div', { className: 'settings-body' },
      el('header', {}, el('h2', { id: 'settings-title', textContent: 'Réglages' }), close),
      el('h3', { textContent: 'Mes magasins' }),
      el('p', { textContent: 'Votre adresse et vos choix restent sur cet appareil. Chaque recherche transmet votre adresse uniquement au site de l’enseigne via l’extension.' }),
      el('label', { className: 'search' }, 'Adresse de départ ou commune', this.#address),
      this.#addressHint,
      el('label', { className: 'search' }, 'Distance maximale en drive (km)', this.#radius),
      el('p', { textContent: 'Les distances viennent du site, parfois depuis le centre de la commune. La livraison n’est pas filtrée par distance ; l’adresse exacte et les créneaux restent à vérifier sur le site.' }),
      el('p', {}, el('a', { href: '/tester-extension', textContent: 'Installer ou vérifier l’extension' })),
      this.#connect, this.#connection, this.#guidance, this.#cancel, this.#storage,
      ...BRANDS.map(brand => this.#section(brand)),
    ));
    const open = () => { if (!dialog.open) { dialog.showModal(); void this.#check(); } };
    const button = el('button', { type: 'button', className: 'settings-open', textContent: 'Réglages' });
    button.addEventListener('click', open);
    document.addEventListener('click', e => {
      if (e.target instanceof Element && e.target.closest('[data-open-settings]')) open();
    }, { signal: this.#lifecycle.signal });
    window.addEventListener('storage', e => {
      if (e.key === STORAGE_KEY || e.key === null) { this.#selection = parseSelection(read(STORAGE_KEY)); this.#render(); }
      if (e.key === GUIDANCE_KEY || e.key === null) this.#controls();
    }, { signal: this.#lifecycle.signal });
    window.addEventListener('pagehide', () => this.#request?.abort(), { signal: this.#lifecycle.signal });
    for (const event of ['online', 'offline']) window.addEventListener(event, () => this.#controls(), { signal: this.#lifecycle.signal });
    this.append(button, dialog);
    this.#render(); this.#controls();
  }
  disconnectedCallback() { this.#request?.abort(); this.#lifecycle.abort(); }

  /** @param {string} key @param {unknown} value */
  #persist(key, value) {
    let saved = true;
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { saved = false; }
    this.#kept(key, saved);
    if (key === STORAGE_KEY) window.dispatchEvent(new CustomEvent('stores-changed', { detail: value }));
  }
  /** Says when something could not be saved. @param {string} key @param {boolean} saved */
  #kept(key, saved) {
    if (saved) this.#unsaved.delete(key); else this.#unsaved.add(key);
    this.#storage.textContent = this.#unsaved.size ? 'Enregistrement local impossible. Des modifications ne sont conservées que sur cette page.' : '';
  }
  async #check() {
    if (this.#checking || this.#request) return;
    this.#checking = true; this.#extension = null; this.#controls();
    this.#connection.textContent = 'Vérification de l’extension…';
    try {
      const { replies, invalid } = await probe(window);
      if (replies.length > 1 || (invalid && replies.length)) this.#connection.textContent = 'Plusieurs extensions répondent. Gardez une seule installation active.';
      else if (invalid) this.#connection.textContent = 'Extension incompatible. Installez le paquet proposé sur la page de test.';
      else if (!replies.length) this.#connection.textContent = 'Extension non détectée sur ce site. Installez le paquet partagé ; sur une prévisualisation, autorisez cette adresse dans son menu, puis rechargez la page.';
      else {
        this.#extension = replies[0];
        this.#connection.textContent = replies[0].targets.length ? 'Extension connectée. Choisissez une enseigne et un mode pour lancer une recherche.' : 'Cette extension ne propose pas de recherche de magasins compatible.';
      }
    } catch { this.#connection.textContent = 'Connexion à l’extension impossible. Rechargez la page puis réessayez.'; }
    finally { this.#checking = false; this.#controls(); }
  }
  #controls() {
    const busy = this.#checking || !!this.#request, ready = text(this.#address.value, 250, MIN_ADDRESS);
    // Why the search buttons are off: the extension refuses a shorter address.
    this.#addressHint.textContent = ready ? '' : `Pour lancer une recherche, saisissez au moins ${MIN_ADDRESS} caractères, par exemple le code postal et la commune : « 69001 Lyon ».`;
    this.#connect.disabled = busy;
    // Kept as it is during a check, so that nothing moves for a moment.
    if (!this.#checking) this.#guidance.hidden = !this.#extension?.guidance;
    for (const radio of this.#modes) radio.checked = radio.value === guidanceMode();
    this.#cancel.hidden = !this.#request;
    for (const s of this.#sections) {
      for (const button of s.buttons) {
        const supported = this.#extension?.targets.some(t => t.adapter === s.brand && t.channel === button.dataset.channel);
        button.disabled = busy || !supported || !ready || !navigator.onLine;
        button.title = supported ? '' : 'Ce mode n’est pas annoncé par l’extension connectée.';
      }
      s.choices.querySelectorAll('button').forEach(button => { button.disabled = busy; });
    }
  }
  /** @param {import('./retailers.js').Brand} brand */
  #section(brand) {
    const count = el('span', { className: 'count' }), list = el('ul', { className: 'stores' });
    const status = el('p', { className: 'hint' }), choices = el('div', { className: 'address-choices' });
    const beyond = el('p', { className: 'hint beyond' });
    beyond.setAttribute('role', 'status');
    status.setAttribute('role', 'status');
    const actions = el('div', { className: 'store-actions', tabIndex: -1, ariaLabel: brand.name });
    actions.setAttribute('role', 'group');
    const s = { brand: brand.id, count, actions, list, status, beyond, choices, buttons: /** @type {HTMLButtonElement[]} */ ([]) };
    for (const channel of /** @type {const} */ (['drive', 'delivery'])) {
      const button = el('button', { type: 'button', className: 'mode-button mode-' + channel, textContent: 'Rechercher · ' + modeName[channel] });
      button.dataset.channel = channel;
      button.addEventListener('click', () => {
        const target = this.#extension?.targets.find(t => t.adapter === brand.id && t.channel === channel);
        if (target) void this.#search(s, target);
      });
      s.buttons.push(button); actions.append(button);
    }
    this.#sections.push(s);
    return el('details', {}, el('summary', {}, el('span', { textContent: brand.name }), count),
      actions,
      ...(brand.id === 'carrefour' ? [el('p', { textContent: 'La recherche de destinations de livraison Carrefour n’est pas encore proposée par l’extension.' })] : []),
      status, choices, list, beyond);
  }
  /** @param {Section} section @param {Target} target @param {string} [choice] */
  async #search(section, target, choice) {
    if (this.#request || this.#checking || !this.#extension) return;
    const address = this.#address.value.trim(), controller = new AbortController();
    this.#request = controller; this.#searched = section;
    section.choices.replaceChildren();
    this.#results.delete(target.adapter + ':' + target.channel); this.#render();
    section.status.textContent = `${modeName[target.channel]} : recherche en cours dans un onglet de l’enseigne…${target.city ? ' Le site recherche par commune.' : ''}`;
    this.#controls();
    /** @type {import('./steps.js').Guide | undefined} */
    let guide;
    if (this.#extension.guidance) {
      guide = { mode: guidanceMode(), onStep: (step, actions) => this.#steps.show(step, actions) };
      // Confirming an address goes on with the same search.
      if (choice === undefined) this.#steps.start(this.#extension);
      this.#steps.shop(target.adapter, target.channel, guide.mode);
      // The button that stops the search comes with the step, which may be far below its usual place.
      section.status.after(this.#steps.doing, this.#steps.step, this.#cancel); section.beyond.after(this.#steps.log);
    }
    try {
      const answer = await locateStores(window, this.#extension, target, address, choice, controller.signal, undefined, guide);
      this.#steps.end(answer.kind === 'addresses' ? `${answer.addresses.length} adresse(s) proposée(s)` : `${answer.stores.length} résultat(s)`);
      if (controller.signal.aborted || this.#address.value.trim() !== address) return;
      if (answer.kind === 'addresses') {
        section.status.textContent = answer.addresses.length ? 'Confirmez l’adresse ou la commune proposée par le site :' : 'Aucune adresse trouvée. Précisez la commune ou le code postal.';
        for (const label of answer.addresses) {
          const button = el('button', { type: 'button', textContent: label });
          button.addEventListener('click', () => void this.#search(section, target, label));
          section.choices.append(button);
        }
      } else {
        this.#results.set(target.adapter + ':' + target.channel, answer.stores);
        this.#selection = this.#selection.map(s => answer.stores.find(found => storeId(found) === storeId(s)) ?? s);
        this.#persist(STORAGE_KEY, this.#selection);
        section.status.textContent = `${modeName[target.channel]} : ${answer.stores.length} résultat(s) pour ${answer.address}.${answer.partial ? ' Liste partielle fournie par le site.' : ''}${answer.skipped ? ` ${answer.skipped} entrée(s) écartée(s).` : ''}`;
        this.#render();
      }
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'failed';
      this.#steps.end(stopLabel(reason));
      if (this.#address.value.trim() === address) section.status.textContent = locatorError(reason);
    } finally {
      const stopping = document.activeElement === this.#cancel;
      if (this.#request === controller) this.#request = null;
      this.#controls();
      // The focus does not go away with the button that stops the search, nor to one that starts another.
      if (stopping) section.actions.focus();
    }
  }
  #render() {
    for (const section of this.#sections) {
      const selected = this.#selection.filter(s => s.brand === section.brand);
      const results = [...this.#results.values()].flat().filter(s => s.brand === section.brand);
      const found = withinRadius(results, this.#preferences.radius);
      // Written only when it changes: a status line is read out each time it is written.
      const beyond = beyondLabel(beyondRadius(results, this.#preferences.radius, selected), this.#preferences.radius);
      if (section.beyond.textContent !== beyond) section.beyond.textContent = beyond;
      const rows = [...selected.filter(s => !found.some(f => storeId(f) === storeId(s))), ...found];
      section.count.textContent = selected.length ? `${selected.length} choisi(s)` : '';
      section.list.replaceChildren(...rows.map(store => {
        const box = el('input', { type: 'checkbox', checked: selected.some(s => storeId(s) === storeId(store)) });
        box.addEventListener('change', () => {
          if (box.checked && this.#selection.length >= MAX_SELECTED) { box.checked = false; this.#storage.textContent = 'Vous avez atteint la limite de 200 choix.'; return; }
          this.#selection = toggleStore(this.#selection, store);
          this.#persist(STORAGE_KEY, this.#selection);
          const count = this.#selection.filter(s => s.brand === section.brand).length;
          section.count.textContent = count ? `${count} choisi(s)` : '';
        });
        const current = store.searched_from === this.#address.value.trim();
        const distance = store.distance_km === null ? '' : `${store.distance_km.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} km${store.distance_origin ? ' depuis ' + store.distance_origin.label + ' (commune)' : ' depuis l’adresse recherchée'}`;
        const outside = store.channel === 'drive' && !withinRadius([store], this.#preferences.radius).length;
        return el('li', {}, el('label', {}, box, el('span', {},
          el('span', { className: 'mode-badge mode-' + store.channel, textContent: modeName[store.channel] }),
          el('strong', { textContent: store.name }), el('small', { textContent: store.address }),
          el('small', { textContent: store.services.join(' · ') }),
          el('small', { textContent: current ? distance + (outside ? ' · Choix hors rayon conservé' : '') : 'Choix conservé depuis une recherche précédente ; relancez pour actualiser la distance ou la destination.' }))));
      }));
      if (!rows.length) section.list.append(el('li', { className: 'hint', textContent: 'Aucun magasin sélectionné ni résultat dans ce rayon.' }));
    }
  }
}
customElements.define('pc-settings', Settings);
