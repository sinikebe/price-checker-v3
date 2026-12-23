// @ts-check
/* The steps of a request on the page, and the choice of who acts on the shops' sites: the extension or the visitor.
 * Shared by the product search and the settings pane. */
import { el } from './dom.js';
import { BRANDS } from './retailers.js';
import { WHY } from './steps.js';

/** @typedef {import('./steps.js').Mode} Mode */
/** @typedef {import('./steps.js').Step} Step */
/** @typedef {import('./steps.js').Actions} Actions */

export const GUIDANCE_KEY = 'price-checker.guidance';
const MAX_LINES = 500;

/** The mode chosen on this page when the browser refuses to save it. @type {Mode | null} */
let unsaved = null;
/** Read each time: another tab may have changed it. @returns {Mode} */
export function guidanceMode() {
  if (unsaved) return unsaved;
  try { return localStorage.getItem(GUIDANCE_KEY) === 'manual' ? 'manual' : 'auto'; } catch { return 'auto'; }
}
/** @param {Mode} mode @returns {boolean} Whether it could be saved. */
export function saveGuidanceMode(mode) {
  try { localStorage.setItem(GUIDANCE_KEY, mode); unsaved = null; } catch { unsaved = mode; }
  return !unsaved;
}

/** What a page shows of it: the current step, to place under the shop concerned, and the folded detail of the last search.
 * @param {HTMLElement} stop The button that stops the search. It takes the focus when the buttons of a step go away. */
export function stepsView(stop) {
  /** @type {Actions | null} */
  let actions = null;
  /** The shop being searched, as the page names it. */
  let where = '';
  const doing = el('p', { className: 'hint' });
  // Only what is asked of the visitor is read out, once. It is in the page while empty, so that its first words are too.
  const asked = el('p', {});
  asked.setAttribute('role', 'alert');
  const open = el('button', { type: 'button', className: 'primary', textContent: 'Ouvrir l’onglet du magasin' });
  const skip = el('button', { type: 'button', className: 'secondary', textContent: 'Passer ce magasin' });
  const buttons = el('div', { className: 'actions', hidden: true }, open, skip);
  const step = el('div', { className: 'step' }, doing, asked, buttons);

  const list = el('ol', {}), copied = el('p', { className: 'hint' });
  list.setAttribute('role', 'list');
  copied.setAttribute('role', 'status');
  const copy = el('button', { type: 'button', className: 'secondary', textContent: 'Copier' });
  const log = el('details', { className: 'steps-log', hidden: true }, el('summary', { textContent: 'Détail de la recherche' }), list, copy, copied);

  /** @param {string} line */
  const write = line => {
    list.append(el('li', { textContent: `${new Date().toLocaleTimeString('fr-FR')} · ${line}` }));
    if (list.children.length > MAX_LINES) list.children[0].remove();
  };
  const bring = () => {
    const fold = step.closest('details');
    if (fold) fold.open = true;
    step.scrollIntoView();
  };
  /** @param {string} quiet @param {string} [order] */
  const draw = (quiet, order = '') => {
    const before = !buttons.hidden;
    if (!order && buttons.contains(document.activeElement)) stop.focus({ preventScroll: true });
    doing.textContent = quiet;
    if (asked.dataset.text !== order) {
      asked.dataset.text = order;
      asked.replaceChildren(...(order ? [el('strong', { textContent: `${where} : à vous d’agir.` }), ' ', order] : []));
    }
    buttons.hidden = !order;
    step.toggleAttribute('data-waiting', !!order);
    if (order && !before) bring();
  };
  // Back from the shop's tab, or from another one: what is asked comes first.
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !buttons.hidden) bring(); });
  open.addEventListener('click', () => actions?.showTab());
  skip.addEventListener('click', () => { actions?.leave(); draw('Arrêt de la recherche dans ce magasin…'); });
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText([...list.children].map(line => line.textContent).join('\n'));
      copied.textContent = 'Détail copié.';
    } catch {
      getSelection()?.selectAllChildren(list);
      copied.textContent = 'Copie automatique indisponible. Le texte est sélectionné : copiez-le.';
    }
  });

  return {
    step, log,
    /** A new search. Its detail stays out of the page until the extension gives a step.
     * @param {import('./extension-probe.js').ExtensionInfo} extension */
    start(extension) {
      list.replaceChildren(); copied.textContent = ''; log.hidden = true;
      write(`${new Date().toLocaleDateString('fr-FR')} · Extension ${extension.version} (${extension.revision.slice(0, 12)})`);
    },
    /** The next shop. Its own name stays out of the detail, like its address: they may say where the visitor lives.
     * @param {string} brand @param {import('./retailers.js').Channel} channel @param {Mode} mode @param {string} [name] */
    shop(brand, channel, mode, name) {
      const known = BRANDS.find(b => b.id === brand)?.name ?? brand;
      where = name ?? known;
      write(`${known} · ${channel === 'drive' ? 'Drive' : 'Livraison'} · ${mode === 'manual' ? 'Manuel' : 'Automatique'}`);
    },
    /** @param {Step} next @param {Actions} asks @param {boolean} [grouped] Whether other shops can be searched instead. */
    show(next, asks, grouped = false) {
      actions = asks; skip.hidden = !grouped; log.hidden = false;
      const waiting = next.state === 'waiting', why = next.why && WHY[/** @type {keyof WHY} */ (next.why)];
      write((waiting ? `À vous d’agir${why && ` (${why})`} : ` : '') + next.text);
      if (waiting) draw('', next.text); else draw(next.text);
    },
    /** @param {string} outcome */
    end(outcome) { write(outcome); draw(''); actions = null; },
  };
}
