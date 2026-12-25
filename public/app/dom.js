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
 * Gives an element these children, in this order. Those that are in their place already are not touched: they keep
 * the focus, and a press that has begun on them.
 * @param {HTMLElement} parent @param {readonly HTMLElement[]} children
 */
export function place(parent, children) {
  const kept = new Set(children);
  for (const child of [...parent.children]) if (!kept.has(/** @type {HTMLElement} */ (child))) child.remove();
  children.forEach((child, at) => { if (parent.children[at] !== child) parent.insertBefore(child, parent.children[at] ?? null); });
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
