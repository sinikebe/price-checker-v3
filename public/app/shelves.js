// @ts-check
/* The products page: facing the shelves. One gondola per department, its products standing on the
 * shelves, each with its label on the shelf edge. Typing keeps only what matches. For now the shelves
 * hold an example catalogue. */
import { el } from "./dom.js";
import "./header.js";
import { countProducts, searchProducts, resultLabel } from "./products.js";
import { DEPARTMENTS, EXAMPLES, PRODUCTS } from "./sample-products.js";

/** @typedef {import("./products.js").Gondola} Gondola */

/** The search is part of the address, so a reload or a shared link shows the same shelves. */
const PARAM = "q";
const MAX_QUERY = 80;
/** How long after the last keystroke the address follows, in milliseconds: browsers refuse an address that changes too often. */
const ADDRESS_DELAY = 300;

/** @param {Gondola} gondola */
function stocked({ department, products }) {
  const sign = el("h2", { className: "gondola-sign", id: `rayon-${department.id}`, textContent: department.name });
  const shelf = el("ul", { className: "shelf" }, ...products.map(product => el("li", { className: "product" },
    el("span", { className: "product-icon", ariaHidden: "true", textContent: product.icon }),
    el("span", { className: "product-label" }, el("span", { className: "product-text" },
      el("strong", { textContent: product.name }), el("br"),
      el("span", { className: "product-pack", textContent: product.packaging }))))));
  // Said out loud: some screen readers stop announcing a list once its bullets are styled away.
  shelf.setAttribute("role", "list");
  const section = el("section", { className: "gondola" }, sign, shelf);
  section.setAttribute("aria-labelledby", sign.id);
  return section;
}

/** @param {() => void} showAll */
function empty(showAll) {
  const all = el("button", { type: "button", className: "secondary", textContent: "Voir tous les rayons" });
  all.addEventListener("click", showAll);
  return el("section", { className: "gondola" },
    el("h2", { className: "gondola-sign", textContent: "Rayon vide" }),
    el("div", { className: "shelf shelf-empty" },
      el("p", { textContent: "Rien ne correspond sur ces étagères. Essayez un autre mot, ou le nom d'un rayon." }),
      all));
}

class Shelves extends HTMLElement {
  connectedCallback() {
    if (this.firstChild) return;

    const asked = new URLSearchParams(location.search).get(PARAM) ?? "";
    const input = el("input", {
      // Cut by characters, so half an emoji is not left at the end.
      type: "search", id: "product-search", name: PARAM, value: [...asked].slice(0, MAX_QUERY).join(""), maxLength: MAX_QUERY,
      placeholder: `${EXAMPLES.join(", ")}…`, autocomplete: "off", enterKeyHint: "search",
    });
    const form = el("form", { className: "product-search" },
      el("label", { htmlFor: input.id, textContent: "Produit ou rayon" }), input);
    form.setAttribute("role", "search");
    const status = el("p", { className: "shelves-status" });
    status.setAttribute("role", "status");
    const gondolas = el("div", { className: "gondolas" });

    const show = () => {
      const found = searchProducts(DEPARTMENTS, PRODUCTS, input.value);
      status.textContent = resultLabel(countProducts(found), input.value);
      gondolas.replaceChildren(...(found.length ? found.map(stocked) : [empty(showAll)]));
    };
    const remember = () => {
      const url = new URL(location.href);
      const query = input.value.trim();
      if (query) url.searchParams.set(PARAM, query); else url.searchParams.delete(PARAM);
      // A browser may still refuse: the shelves do not depend on the address.
      try { history.replaceState(history.state, "", url); } catch { /* The address keeps the previous search. */ }
    };
    let remembering = 0;
    const search = () => {
      show();
      window.clearTimeout(remembering);
      remembering = window.setTimeout(remember, ADDRESS_DELAY);
      // Typed with the shelves scrolled away: bring the first results back under the search field.
      const hidden = status.getBoundingClientRect().top - form.getBoundingClientRect().bottom;
      if (hidden < 0) window.scrollBy(0, hidden);
    };
    // A search that is settled goes to the address at once, without waiting for the pause.
    const settle = () => { window.clearTimeout(remembering); remember(); };
    const showAll = () => { input.value = ""; search(); settle(); input.focus(); };

    input.addEventListener("input", search);
    // The shelves already follow what is typed: validating puts the phone keyboard away.
    form.addEventListener("submit", event => { event.preventDefault(); settle(); input.blur(); });

    this.append(form, status, gondolas);
    show();
    // The address says more than the field could keep: make them agree.
    if (asked !== input.value) remember();
  }
}

customElements.define("pc-shelves", Shelves);
