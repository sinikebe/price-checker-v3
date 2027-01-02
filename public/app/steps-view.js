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
  /** A shop being searched: how the page names it, in full and in short, what the extension does there, and what it asks of the visitor.
   * `line` is its last line in the detail. @typedef {{name: string, short: string, doing: string, asks: {step: Step, actions: Actions, other: string} | null, line: {element: HTMLElement, text: string} | null}} Shop */
  /** The shops being searched, in the order they started. @type {Shop[]} */
  let shops = [];
  /** Those that wait for the visitor, in the order they asked. The first one is shown: the extension brings their tabs to the front one at a
   * time, in the same order. @type {Shop[]} */
  let asking = [];
  /** Whether several shops are searched at the same time. */
  let together = false;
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

  /** @param {string} text */
  const said = text => `${new Date().toLocaleTimeString('fr-FR')} · ${text}`;
  /** @param {string} text @returns {HTMLElement} */
  const write = text => {
    const line = el('li', { textContent: said(text) });
    list.append(line);
    if (list.children.length > MAX_LINES) list.children[0].remove();
    return line;
  };
  /** Several shops are searched at the same time: each line says which one. What only counts up, as the pages that are read, stays on one line.
   * @param {Shop} shop @param {string} text */
  const tell = (shop, text) => {
    const line = together ? `${shop.short} · ${text}` : text, { line: last } = shop;
    /** @param {string} words */
    const shape = words => words.replace(/\d+/g, '0');
    if (last?.element.parentNode === list && /\d/.test(line) && shape(last.text) === shape(line)) { last.element.textContent = said(line); last.text = line; list.append(last.element); }
    else shop.line = { element: write(line), text: line };
  };
  const bring = () => {
    const fold = step.closest('details');
    if (fold) fold.open = true;
    step.scrollIntoView();
  };
  /** The shop whose step is shown. @type {Shop | null} */
  let shown = null;
  /** When the buttons went from a shop to another one: what is pressed then was meant for the former. */
  let turned = 0;
  const meant = () => performance.now() - turned > 700;
  const draw = () => {
    const [first] = asking, asks = first?.asks, order = asks ? asks.step.text : '', where = first?.name ?? '', other = first !== shown;
    // The same buttons now speak of another shop: a second Enter is not for it.
    if ((!order || (shown && other)) && buttons.contains(document.activeElement)) rest();
    if (!order) turned = 0; else if (shown && other) turned = performance.now();
    shown = first ?? null;
    const lines = shops.flatMap(shop => {
      const words = shop === first ? '' : shop.asks ? 'attend son tour, vous aurez à agir.' : shop.doing;
      return words ? [shops.length > 1 ? `${shop.short}\u00a0: ${words}` : words] : [];
    });
    if (lines.join('\n') !== [...doing.children].map(line => line.textContent).join('\n')) doing.replaceChildren(...lines.map(textContent => el('span', { textContent })));
    if (asked.dataset.text !== `${where} ${order}`) {
      asked.dataset.text = `${where} ${order}`;
      asked.replaceChildren(...(order ? [el('strong', { textContent: `${where} : à vous d’agir.` }), ' ', order] : []));
    }
    leave.textContent = asks?.other ?? ''; leave.hidden = !asks?.other;
    buttons.hidden = !order;
    step.toggleAttribute('data-waiting', !!order);
    const dialog = document.querySelector('dialog[open]');
    if (!order) over.remove();
    else if (dialog && !dialog.contains(step)) {
      const words = `${where} : à vous d’agir. Fermez cette fenêtre pour voir quoi faire.`;
      // It is read out each time it is put there.
      if (over.parentNode !== dialog || over.textContent !== words) { over.textContent = words; dialog.prepend(over); }
    }
    if (order && other) bring();
  };
  // Back from the shop's tab, or from another one: what is asked comes first.
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !buttons.hidden) bring(); });
  open.addEventListener('click', () => { if (meant()) shown?.asks?.actions.showTab(); });
  leave.addEventListener('click', e => {
    if (!meant()) return;
    ignoreSecondTap(e);
    const shop = shown, actions = shop?.asks?.actions;
    if (!shop || !actions) return;
    shop.asks = null; shop.doing = 'Arrêt de la recherche dans ce magasin…'; asking = asking.filter(one => one !== shop);
    actions.leave(); draw();
  });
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
    get waiting() { return shown?.name ?? ''; },
    /** To what has to be done, for the visitor who asked to see it. */
    seek() { bring(); open.focus({ preventScroll: true }); },
    /** A new search. Its detail stays out of the page until the extension gives a step, and the room for the steps too
     * when it gives none.
     * @param {import('./extension-probe.js').ExtensionInfo} extension @param {boolean} [several] Whether shops are searched at the same time. */
    start(extension, several = false) {
      together = several; shops = []; asking = []; draw();
      list.replaceChildren(); copied.textContent = ''; log.hidden = true; doing.hidden = !extension.guidance;
      write(`${new Date().toLocaleDateString('fr-FR')} · Extension ${extension.version} (${extension.revision.slice(0, 12)})`);
    },
    /** One more shop, until its `end`. Its own name stays out of the detail, like its address: they may say where the visitor lives.
     * @param {string} brand @param {import('./retailers.js').Channel} channel @param {Mode} mode @param {string} [name] */
    shop(brand, channel, mode, name) {
      const short = BRANDS.find(b => b.id === brand)?.name ?? brand;
      /** @type {Shop} */
      const shop = { name: name ?? short, short, doing: '', asks: null, line: null };
      shops.push(shop);
      write(`${short} · ${channel === 'drive' ? 'Drive' : 'Livraison'} · ${mode === 'manual' ? 'Manuel' : 'Automatique'}`);
      return {
        /** @param {Step} next @param {Actions} actions @param {string} [other] What the button that leaves this shop says, if there is one. */
        show(next, actions, other = '') {
          if (!shops.includes(shop)) return;
          log.hidden = false;
          const waiting = next.state === 'waiting', why = next.why && WHY[/** @type {keyof WHY} */ (next.why)];
          // The extension says it again when the turn of this shop comes.
          if (!waiting || shop.asks?.step.text !== next.text) tell(shop, (waiting ? `À vous d’agir${why && ` (${why})`} : ` : '') + next.text);
          if (!waiting) { shop.doing = next.text; asking = asking.filter(one => one !== shop); } else if (!asking.includes(shop)) asking.push(shop);
          shop.asks = waiting ? { step: next, actions, other } : null;
          draw();
        },
        /** @param {string} outcome */
        end(outcome) {
          if (!shops.includes(shop)) return;
          tell(shop, outcome);
          shops = shops.filter(one => one !== shop); asking = asking.filter(one => one !== shop);
          draw();
        },
      };
    },
    /** A line for the detail only. @param {string} line */
    note(line) { write(line); },
  };
}
