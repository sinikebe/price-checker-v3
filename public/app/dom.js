// @ts-check
/* Building page elements without HTML strings. */

/**
 * A new element with its properties and children. Text always goes through textContent, never HTML.
 * @template {keyof HTMLElementTagNameMap} K
 * @param {K} tag
 * @param {Partial<HTMLElementTagNameMap[K]>} [props]
 * @param {...(Node | string)} children
 * @returns {HTMLElementTagNameMap[K]}
 */
export function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

/**
 * Closes a dialog when the visitor clicks around it. Its content fills it, so a click that lands on the dialog
 * itself is a click around it, unless the press began inside, as when selecting text.
 * @param {HTMLDialogElement} dialog
 */
export function closeFromOutside(dialog) {
  let outside = false;
  dialog.addEventListener("pointerdown", event => { outside = event.target === dialog; });
  dialog.addEventListener("click", event => { if (outside && event.target === dialog) dialog.close(); });
}
