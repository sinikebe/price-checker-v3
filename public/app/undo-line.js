// @ts-check
import { el } from './dom.js';
import { ignoreSecondTap } from './steps-view.js';

/** What was just done, and the way to undo it. @param {string} id @param {() => void} undo */
export function undoLine(id, undo) {
  const said = el('p', { id }), button = el('button', { type: 'button', className: 'plain', textContent: 'Rétablir', hidden: true });
  said.setAttribute('role', 'status');
  button.setAttribute('aria-describedby', id);
  button.addEventListener('click', event => { ignoreSecondTap(event); undo(); });
  return {
    element: el('div', { className: 'undo-line' }, said, button), button,
    /** @param {string} message @param {boolean} [undoable] */
    say(message, undoable = false) { if (said.textContent !== message) said.textContent = message; button.hidden = !undoable; },
  };
}
