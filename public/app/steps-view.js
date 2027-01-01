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

/** For a button that goes away when it is used: a second tap at the same place is not meant for what comes under it.
 * A key has no place on the page (`detail` is 0). @param {MouseEvent} used */
export function ignoreSecondTap(used) {
  if (!used.detail) return;
  /** @param {MouseEvent} e */
  const ignore = e => {
    if (e.detail && Math.hypot(e.clientX - used.clientX, e.clientY - used.clientY) < 30) { e.preventDefault(); e.stopPropagation(); }
  };
  // A field takes the focus, and opens the keyboard of a phone, before the click.
  for (const type of /** @type {const} */ (['mousedown', 'click'])) {
    window.addEventListener(type, ignore, true);
    setTimeout(() => window.removeEventListener(type, ignore, true), 500);
  }
}

/** What a page shows of it: what the extension is doing, what the visitor has to do, to place under the shop concerned,
 * and the folded detail of the last search.
 * @param {() => void} rest Takes the focus when the buttons of a step go away, to something that a second Enter does not set off. */
export function stepsView(rest) {
  /** @type {Actions | null} */
  let actions = null;
  /** The shop being searched, as the page names it. */
  let where = '';
  const doing = el('p', { className: 'hint', hidden: true });
  // Only what is asked of the visitor is read out, once. It is in the page while empty, so that its first words are too.
  const asked = el('p', {});
  asked.setAttribute('role', 'alert');
  const open = el('button', { type: 'button', className: 'primary', textContent: 'Ouvrir l’onglet du magasin' });
  const leave = el('button', { type: 'button', className: 'secondary' });
  const buttons = el('div', { className: 'actions', hidden: true }, open, leave);
  const step = el('div', { className: 'step' }, asked, buttons);
  // The same, short, in a window that is open over the page: the page is out of reach until it is closed.
  const over = el('p', { className: 'step-over' });
  over.setAttribute('role', 'alert');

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
    if (!order && buttons.contains(document.activeElement)) rest();
    doing.textContent = quiet;
    if (asked.dataset.text !== order) {
      asked.dataset.text = order;
      asked.replaceChildren(...(order ? [el('strong', { textContent: `${where} : à vous d’agir.` }), ' ', order] : []));
    }
    buttons.hidden = !order;
    step.toggleAttribute('data-waiting', !!order);
    const dialog = document.querySelector('dialog[open]');
    if (!order) over.remove();
    else if (dialog && !dialog.contains(step)) {
      const words = `${where} : à vous d’agir. Fermez cette fenêtre pour voir quoi faire.`;
      // It is read out each time it is put there.
      if (over.parentNode !== dialog || over.textContent !== words) { over.textContent = words; dialog.prepend(over); }
    }
    if (order && !before) bring();
  };
  // Back from the shop's tab, or from another one: what is asked comes first.
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !buttons.hidden) bring(); });
  open.addEventListener('click', () => actions?.showTab());
  leave.addEventListener('click', e => { ignoreSecondTap(e); actions?.leave(); draw('Arrêt de la recherche dans ce magasin…'); });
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
    doing, step, log,
    /** The shop that waits for the visitor, if one does: a page that shows the steps elsewhere says so. */
    get waiting() { return buttons.hidden ? '' : where; },
    /** To what has to be done, for the visitor who asked to see it. */
    seek() { bring(); open.focus({ preventScroll: true }); },
    /** A new search. Its detail stays out of the page until the extension gives a step, and the room for the steps too
     * when it gives none.
     * @param {import('./extension-probe.js').ExtensionInfo} extension */
    start(extension) {
      list.replaceChildren(); copied.textContent = ''; log.hidden = true; doing.hidden = !extension.guidance;
      write(`${new Date().toLocaleDateString('fr-FR')} · Extension ${extension.version} (${extension.revision.slice(0, 12)})`);
    },
    /** The next shop. Its own name stays out of the detail, like its address: they may say where the visitor lives.
     * @param {string} brand @param {import('./retailers.js').Channel} channel @param {Mode} mode @param {string} [name] */
    shop(brand, channel, mode, name) {
      const known = BRANDS.find(b => b.id === brand)?.name ?? brand;
      where = name ?? known;
      write(`${known} · ${channel === 'drive' ? 'Drive' : 'Livraison'} · ${mode === 'manual' ? 'Manuel' : 'Automatique'}`);
    },
    /** @param {Step} next @param {Actions} asks @param {string} [other] What the button that leaves this shop says, if there is one. */
    show(next, asks, other = '') {
      actions = asks; leave.textContent = other; leave.hidden = !other; log.hidden = false;
      const waiting = next.state === 'waiting', why = next.why && WHY[/** @type {keyof WHY} */ (next.why)];
      write((waiting ? `À vous d’agir${why && ` (${why})`} : ` : '') + next.text);
      if (waiting) draw('', next.text); else draw(next.text);
    },
    /** A line for the detail only. @param {string} line */
    note(line) { write(line); },
    /** @param {string} outcome */
    end(outcome) { write(outcome); draw(''); actions = null; },
  };
}
