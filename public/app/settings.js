// @ts-check
/* The settings pane, available on every page that includes <pc-settings>. Settings stay on this device. */
import { BRANDS, STORES } from "./retailers.js";
import { STORAGE_KEY, parseSelection, searchStores, toggleStore } from "./stores.js";

/** @typedef {import("./stores.js").Store} Store */

const MAX_RESULTS = 20;

/** @returns {Store[]} */
function load() {
  try { return parseSelection(localStorage.getItem(STORAGE_KEY)); } catch { return []; }
}

/** @param {Store[]} selection */
function save(selection) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(selection)); } catch { /* Storage refused: the choice lasts for this page only. */ }
}

/**
 * A new element with its properties and children. Text always goes through textContent, never HTML.
 * @template {keyof HTMLElementTagNameMap} K
 * @param {K} tag
 * @param {Partial<HTMLElementTagNameMap[K]>} [props]
 * @param {...(Node | string)} children
 * @returns {HTMLElementTagNameMap[K]}
 */
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

class Settings extends HTMLElement {
  /** @type {Store[]} */
  #selection = [];

  connectedCallback() {
    if (this.firstChild) return;
    this.#selection = load();

    const dialog = el("dialog", { className: "settings" });
    dialog.setAttribute("aria-labelledby", "settings-title");
    const close = el("button", { type: "button", className: "settings-close", ariaLabel: "Fermer", textContent: "×" });
    close.addEventListener("click", () => dialog.close());
    // The dialog has no padding of its own: a click that lands on it is a click on the backdrop.
    dialog.addEventListener("click", event => { if (event.target === dialog) dialog.close(); });

    dialog.append(el("div", { className: "settings-body" },
      el("header", {}, el("h2", { id: "settings-title", textContent: "Réglages" }), close),
      el("h3", { textContent: "Magasins" }),
      el("p", { textContent: "Choisissez les magasins où vous faites vos courses. Vos choix restent sur cet appareil." }),
      el("p", { className: "mock", textContent: "Enseignes et magasins fictifs, pour essayer." }),
      ...BRANDS.map(brand => this.#brandSection(brand)),
    ));

    const open = el("button", { type: "button", className: "settings-open", textContent: "Réglages" });
    open.addEventListener("click", () => dialog.showModal());
    // Any element of the page marked data-open-settings opens the pane too.
    document.addEventListener("click", event => {
      if (event.target instanceof Element && event.target.closest("[data-open-settings]")) dialog.showModal();
    });
    this.append(open, dialog);
  }

  /** @param {import("./retailers.js").Brand} brand */
  #brandSection(brand) {
    const count = el("span", { className: "count" });
    const list = el("ul", { className: "stores" });
    const hint = el("p", { className: "hint" });
    const input = el("input", { type: "search", placeholder: "Ville, code postal ou nom", autocomplete: "off" });

    const chosen = () => this.#selection.filter(store => store.brand === brand.id);
    const showCount = () => {
      const total = chosen().length;
      count.textContent = total ? `${total} choisi${total > 1 ? "s" : ""}` : "";
    };

    // Chosen stores first, then the matches. Ticking a box does not redraw the list, so nothing moves under the pointer.
    const showList = () => {
      const selected = chosen();
      const found = searchStores(STORES, brand.id, input.value).slice(0, MAX_RESULTS);
      const stores = [...selected.filter(store => !found.some(match => match.id === store.id)), ...found];
      list.replaceChildren(...stores.map(store => {
        const box = el("input", { type: "checkbox", checked: selected.some(item => item.id === store.id) });
        box.addEventListener("change", () => {
          this.#selection = toggleStore(this.#selection, store);
          save(this.#selection);
          showCount();
        });
        return el("li", {}, el("label", {}, box,
          el("span", {}, el("strong", { textContent: store.name }), el("small", { textContent: `${store.postcode} ${store.city}` }))));
      }));
      hint.textContent = input.value.trim()
        ? (found.length ? "" : "Aucun magasin trouvé.")
        : (selected.length ? "" : "Aucun magasin choisi pour cette enseigne.");
    };

    input.addEventListener("input", showList);
    showCount();
    showList();
    return el("details", {},
      el("summary", {}, el("span", { textContent: brand.name }), count),
      el("label", { className: "search" }, "Rechercher un magasin", input),
      list, hint);
  }
}

customElements.define("pc-settings", Settings);
