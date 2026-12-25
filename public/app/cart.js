// @ts-check
/* The cart of the home page, seen from behind its handle as when pushing it. Its handle turns the view
 * down onto what it holds, and back up. It holds the basket saved on the device. */
import { BASKET_KEY, articleAddress, articleLabel, putBack, referenceLabel, removeArticle, removeReferenceOf, renameArticle, setHolds, setNeed } from "./basket.js";
import { articleSheet, undoLine } from "./basket-article.js";
import { basketReadable, changeBasket, savedBasket } from "./basket-store.js";
import { totalsPanel } from "./basket-totals.js";
import { el } from "./dom.js";
import "./header.js";
import { needLabel, typedAmount } from "./quantity.js";
import { UNTICKED_KEY } from "./split.js";
import { STORAGE_KEY, parseSelection } from "./stores.js";

/** @typedef {import("./basket.js").Basket} Basket */

/** Looking into the cart has its own address, so the browser's back button looks up again. */
const HASH = "#panier";
/** How long the view takes to turn, in milliseconds. It does not turn for who asked for less motion. */
const TURN = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 600;
/** The room each side of the cart takes for the prices of the stores to stand there, in the size of the text. */
const SIDE = 14, SIDE_HEIGHT = 20;
const REFUSED = "Enregistrement refusé par le navigateur. Le panier n’a pas changé.";
const GONE = "Le panier a changé dans un autre onglet. Cette action n’a rien modifié.";
const FULL = "Rien n’a été rétabli : il n’y a plus de place dans le panier ou dans cet article.";

function chosenStores() {
  try { return parseSelection(localStorage.getItem(STORAGE_KEY)); } catch { return []; }
}

class Cart extends HTMLElement {
  connectedCallback() {
    if (this.firstChild) return;

    const title = el("h2", { id: "cart-title", textContent: "Votre panier", tabIndex: -1 });
    const search = el("a", { className: "primary", href: "/produits", textContent: "Rechercher des produits" });
    // The other way to fill an empty basket.
    const write = el("a", { className: "secondary", href: "/liste", textContent: "Écrire une liste de courses" });
    const note = el("p", { className: "basket-note" });
    const items = el("ul", { className: "cart-items" });
    // Said out loud: some screen readers stop announcing a list once its bullets are styled away.
    items.setAttribute("role", "list");
    /** The last removal: from which article, what was said and what undoes it, until the next one.
     * @type {{id: string, said: string, how: ((basket: Basket) => Basket) | null}} */
    let last = { id: "", said: "", how: null };
    const undo = undoLine("cart-undone", () => { restore(); if (undo.button.hidden) title.focus(); });
    const totals = totalsPanel(title);
    const basket = el("div", { id: "cart-content", className: "basket", inert: true },
      el("div", { className: "basket-head" }, title, el("span", { className: "actions" }, search, write)), totals.element, note, undo.element, items);
    const bed = el("div", { className: "cart-bed" }, basket,
      // The four wire sides, standing on the edges of the cart. They fade out when the view turns down.
      ...["far", "left", "right", "near"].map(side => el("div", { className: `cart-wall ${side}`, ariaHidden: "true" })));

    const action = el("span", { className: "cart-handle-action" }), count = el("span", { className: "cart-handle-count" });
    const handle = el("button", { type: "button", className: "cart-handle" },
      action, count);
    handle.setAttribute("aria-controls", basket.id);

    // While the cart is closed its content cannot be clicked, so the part in view gets its own target.
    // Pointer only: the handle is the control for keyboards and screen readers.
    const target = el("div", { className: "cart-target", ariaHidden: "true" });
    const cart = el("section", { className: "cart", ariaLabel: "Panier" },
      el("div", { className: "cart-ground", ariaHidden: "true" }), el("div", { className: "cart-view" }, bed), target, handle);

    // The page leaves room at its end for the part of the closed cart that stays in view: the cart
    // lying back and the products standing in it or, on a short window, its handle alone.
    const measure = () => {
      if (this.hasAttribute("open")) return;
      const tops = [handle, bed, ...bed.querySelectorAll("li, .cart-wall")]
        .filter(part => part.getClientRects().length)
        .map(part => part.getBoundingClientRect().top);
      const peek = Math.ceil(window.innerHeight - Math.min(...tops));
      document.documentElement.style.setProperty("--cart-peek", `${peek}px`);
    };

    let stores = chosenStores();
    /** The prices of the stores stand beside the cart if they fit there, and otherwise in it, above its articles. */
    const settle = () => {
      if (!this.hasAttribute("open")) return;
      const size = parseFloat(getComputedStyle(document.documentElement).fontSize);
      totals.place(bed.offsetLeft, bed.offsetLeft >= SIDE * size && bed.offsetHeight >= SIDE_HEIGHT * size);
    };
    // They only show while looking into the cart, and are only worked out then.
    const compare = () => { if (this.hasAttribute("open")) { settle(); totals.show(articles, stores); } };

    let leaving = false;
    let turning = 0;
    /** @param {boolean} moveFocus Not on page load: focus stays where the browser put it. */
    const show = (moveFocus = true) => {
      const open = location.hash === HASH;
      const changed = open !== this.hasAttribute("open");
      leaving = false;
      this.toggleAttribute("open", open);
      // An article is opened from the cart: it does not stay above the page once the cart is closed.
      if (!open) sheet.element.close();
      // Once the view has turned down, the content may scroll. Not before: scrolling flattens the
      // products that stand in the cart. Once it has turned back up, the room the cart takes is measured
      // again: the window may have changed while it was open.
      window.clearTimeout(turning);
      this.removeAttribute("settled");
      turning = window.setTimeout(open ? () => this.setAttribute("settled", "") : measure, TURN);
      document.documentElement.classList.toggle("looking-down", open);
      basket.inert = !open;
      // What the open cart hides is out of reach as well as out of sight.
      for (const hidden of /** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll("main, .site-footer"))) hidden.inert = open;
      compare();
      handle.setAttribute("aria-expanded", String(open));
      action.textContent = open ? "Relever la tête" : "Regarder dans le panier";
      if (moveFocus && changed) (open ? title : handle).focus({ preventScroll: true });
    };

    // Looking down adds an entry of ours to the history, and looking up goes back to the one before it,
    // even after a reload. An address opened straight on the cart has no entry of ours to go back to.
    const lookDown = () => {
      if (location.hash === HASH) return;
      history.pushState({ cart: true }, "", HASH);
      show();
    };
    const lookUp = () => {
      if (leaving) return;
      if (history.state?.cart) { leaving = true; history.back(); return; }
      history.replaceState(null, "", location.pathname + location.search);
      show();
    };

    handle.addEventListener("click", event => {
      // The second click of a double click would undo the first.
      if (event.detail > 1) return;
      if (this.hasAttribute("open")) lookUp(); else lookDown();
    });
    target.addEventListener("click", lookDown);
    // Escape looks up from anywhere on the page, unless it is closing a dialog opened above the cart.
    document.addEventListener("keydown", event => {
      if (event.key === "Escape" && this.hasAttribute("open") && !document.querySelector("dialog[open]")) lookUp();
    });
    window.addEventListener("hashchange", () => show());
    window.addEventListener("popstate", () => show());

    const sheet = articleSheet({
      rename: (id, name) => { change(id, all => renameArticle(all, id, name)); },
      need: (id, raw, unit) => typed(raw, unit, (all, amount) => setNeed(all, id, amount === null ? null : { amount, unit })),
      holds: (id, reference, raw, unit) => typed(raw, unit, (all, amount) => setHolds(all, id, reference, unit, amount)),
      lost: refused => tell(`${refused.map(({ typed, name }) => `« ${typed} » n’a pas été gardé pour « ${name} ».`).join(" ")} ${[...new Set(refused.map(({ why }) => why))].join(" ")}`),
      removeReference: (id, reference) => {
        const at = articles.findIndex(a => a.id === id), article = articles[at], gone = article?.references.find(r => r.id === reference);
        if (article && gone) change(id, all => removeReferenceOf(all, id, reference), `« ${gone.name} » retirée de « ${article.name} ».`, all => putBack(all, article, at));
      },
      removeArticle: id => {
        const at = articles.findIndex(a => a.id === id), article = articles[at];
        // Closed first: what is said behind an open window is not read out.
        sheet.show(null);
        if (article) change(id, all => removeArticle(all, id), `« ${article.name} » supprimé du panier.`, all => putBack(all, article, at));
      },
      undo: () => restore(),
    });
    /** @type {Basket} */
    let articles = [];
    /** The article last opened, to come back to its case. */
    let opened = "";
    /** @param {Basket} next */
    const hold = next => {
      articles = next;
      count.textContent = articleLabel(articles.length);
      write.hidden = !!articles.length;
      note.textContent = articles.length ? "Touchez un article pour revoir sa recherche et changer ce qui est coché. Le bouton «\u00a0Modifier\u00a0» ouvre ses prix, sa quantité et son nom, et permet de le supprimer."
        : !basketReadable() ? "Le panier enregistré sur cet appareil ne peut pas être lu."
        : "Votre panier est vide. Cochez des produits dans la recherche, puis ajoutez-les au panier.";
      const active = items.contains(document.activeElement) ? /** @type {HTMLElement} */ (document.activeElement) : null;
      items.replaceChildren(...articles.map(article => {
        // The search it comes from, as it was left. The rest of the article is one button away.
        const link = el("a", { className: "cart-item", href: articleAddress(article), draggable: false },
          el("span", { className: "item-icon", ariaHidden: "true", textContent: "📦" }),
          el("span", { className: "item-name", textContent: article.name }),
          // On a narrow case, the unit may go under the number.
          ...(article.need ? [el("span", { className: "item-need", textContent: needLabel(article.need).replace("\u00a0", " ") })] : []),
          el("span", { className: "item-quantity", textContent: referenceLabel(article.references.length) }));
        const button = el("button", { type: "button", className: "secondary item-edit", textContent: "Modifier", ariaLabel: `Modifier ${article.name}` });
        for (const control of [link, button]) control.dataset.article = article.id;
        button.addEventListener("click", () => {
          const now = articles.find(a => a.id === article.id);
          if (!now) return;
          opened = now.id;
          if (!last.how) last = { id: "", said: "", how: null };
          sheet.open(now, stores);
          tell();
        });
        return el("li", {}, link, button);
      }));
      if (active) [.../** @type {NodeListOf<HTMLElement>} */ (items.querySelectorAll(active.localName))].find(control => control.dataset.article === active.dataset.article)?.focus({ preventScroll: true });
      if (sheet.id) sheet.show(articles.find(a => a.id === sheet.id) ?? null);
      compare();
      measure();
    };
    /** Says the last removal, or why something could not be done, in the cart and in the article it is about.
     * @param {string} [refusal] */
    const tell = (refusal = "") => {
      const here = last.id === sheet.id;
      undo.say(refusal || last.said, !!last.how);
      sheet.undo.say(refusal || (here ? last.said : ""), here && !!last.how);
    };
    /** Changes the saved basket and shows it. @param {(basket: Basket) => Basket} how @param {string} [otherwise] Said when it
     * changes nothing. @returns {string} Why it was not done, if it was not. */
    const apply = (how, otherwise = GONE) => {
      let done = false;
      const { basket: next, saved } = changeBasket(all => { const after = how(all); done = after !== all; return after; });
      hold(next);
      return !saved ? REFUSED : done ? "" : otherwise;
    };
    /** Without a message, nothing is said and the last removal can still be undone.
     * @param {string} id @param {(basket: Basket) => Basket} how @param {string} [message]
     * @param {((basket: Basket) => Basket) | null} [undoing] @param {string} [otherwise] Said when it changes nothing. */
    const change = (id, how, message = "", undoing = null, otherwise = GONE) => {
      const refusal = apply(how, otherwise);
      if (!refusal && message) last = { id, said: message, how: undoing };
      tell(refusal);
    };
    /** Saves a number typed in an article, which says itself why it is refused.
     * @param {string} raw @param {import("./quantity.js").Unit} unit @param {(basket: Basket, amount: number | null) => Basket} how
     * @returns {string} */
    const typed = (raw, unit, how) => {
      const { amount, refusal: wrong } = typedAmount(raw, unit);
      if (wrong) return wrong;
      const refusal = apply(all => how(all, amount));
      // Saved: an earlier refusal is over. Refused because the article is gone: it is closed, so the cart says it.
      if (!refusal || !sheet.id) tell(refusal);
      return refusal;
    };
    const restore = () => { if (last.how) change(last.id, last.how, "Rétabli.", null, FULL); };
    // Closing an article leaves the visitor on its case, or on what undoes its removal.
    sheet.element.addEventListener("close", () => {
      if (!this.hasAttribute("open")) { handle.focus({ preventScroll: true }); return; }
      const its = [...items.querySelectorAll("button")].find(button => button.dataset.article === opened);
      (its ?? (undo.button.hidden ? title : undo.button)).focus();
    });
    // Changed in another tab, or by another page of this tab before coming back to this one.
    const reread = () => {
      const open = sheet.id;
      hold(savedBasket());
      // Said before the last removal, which can still be undone.
      if (open && !sheet.id) undo.say(`L’article ouvert a été retiré dans un autre onglet. ${last.how ? last.said : ""}`.trim(), !!last.how);
    };

    this.append(cart, sheet.element);
    hold(savedBasket());
    show(false);
    measure();
    window.addEventListener("storage", event => {
      if (event.key === STORAGE_KEY || event.key === null) stores = chosenStores();
      if (event.key === BASKET_KEY || event.key === null) reread(); else if (event.key === STORAGE_KEY || event.key === UNTICKED_KEY) compare();
    });
    window.addEventListener("stores-changed", event => { if (event instanceof CustomEvent) { stores = parseSelection(JSON.stringify(event.detail)); compare(); } });
    // The page may have stayed open for days: ages are worked out again when the visitor comes back to it.
    document.addEventListener("visibilitychange", () => { if (!document.hidden) compare(); });
    window.addEventListener("pageshow", event => { if (event.persisted) { stores = chosenStores(); reread(); } });
    // The window changes, in width or in height alone, or the text of the page changes size. A change
    // of height can make the cart lie flatter: it is measured again once it has stopped moving.
    const resized = () => { settle(); measure(); };
    window.addEventListener("resize", resized);
    new ResizeObserver(resized).observe(document.documentElement);
    bed.addEventListener("transitionend", measure);
  }
}

customElements.define("pc-cart", Cart);
