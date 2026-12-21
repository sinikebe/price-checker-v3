// @ts-check
/* The cart of the home page, seen from behind its handle as when pushing it. Its handle turns the view
 * down onto what it holds, and back up. For now it holds an example basket. */
import { articleLabel } from "./basket.js";
import { el } from "./dom.js";
import "./header.js";
import { ITEMS } from "./sample-basket.js";

/** Looking into the cart has its own address, so the browser's back button looks up again. */
const HASH = "#panier";
/** How long the view takes to turn, in milliseconds. It does not turn for who asked for less motion. */
const TURN = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 600;

class Cart extends HTMLElement {
  connectedCallback() {
    if (this.firstChild) return;

    const title = el("h2", { id: "cart-title", textContent: "Panier d'exemple", tabIndex: -1 });
    const stores = el("button", { type: "button", className: "primary", textContent: "Choisir mes magasins" });
    stores.dataset.openSettings = "";
    const items = el("ul", { className: "cart-items" }, ...ITEMS.map(item => el("li", {},
      el("span", { className: "item-icon", ariaHidden: "true", textContent: item.icon }),
      el("span", { className: "item-name", textContent: item.name }),
      el("span", { className: "item-quantity", textContent: item.quantity }))));
    // Said out loud: some screen readers stop announcing a list once its bullets are styled away.
    items.setAttribute("role", "list");
    const basket = el("div", { id: "cart-content", className: "basket", inert: true },
      el("div", { className: "basket-head" }, title, stores),
      el("p", { className: "basket-note", textContent: "Composer votre propre panier n'est pas encore possible." }),
      items,
      // The four wire sides, standing on the edges of the cart. They fade out when the view turns down.
      ...["far", "left", "right", "near"].map(side => el("div", { className: `cart-wall ${side}`, ariaHidden: "true" })));

    const action = el("span", { className: "cart-handle-action" });
    const handle = el("button", { type: "button", className: "cart-handle" },
      action, el("span", { className: "cart-handle-count", textContent: `${articleLabel(ITEMS.length)} d'exemple` }));
    handle.setAttribute("aria-controls", basket.id);

    // While the cart is closed its content cannot be clicked, so the part in view gets its own target.
    // Pointer only: the handle is the control for keyboards and screen readers.
    const target = el("div", { className: "cart-target", ariaHidden: "true" });
    const cart = el("section", { className: "cart", ariaLabel: "Panier" },
      el("div", { className: "cart-ground", ariaHidden: "true" }), el("div", { className: "cart-view" }, basket), target, handle);

    // The page leaves room at its end for the part of the closed cart that stays in view: the cart
    // lying back and the products standing in it or, on a short window, its handle alone.
    const measure = () => {
      if (this.hasAttribute("open")) return;
      const tops = [handle, basket, ...basket.querySelectorAll("li, .cart-wall")]
        .filter(part => part.getClientRects().length)
        .map(part => part.getBoundingClientRect().top);
      const peek = Math.ceil(window.innerHeight - Math.min(...tops));
      document.documentElement.style.setProperty("--cart-peek", `${peek}px`);
    };

    let leaving = false;
    let turning = 0;
    /** @param {boolean} moveFocus Not on page load: focus stays where the browser put it. */
    const show = (moveFocus = true) => {
      const open = location.hash === HASH;
      const changed = open !== this.hasAttribute("open");
      leaving = false;
      this.toggleAttribute("open", open);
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

    this.append(cart);
    show(false);
    measure();
    // The window changes, in width or in height alone, or the text of the page changes size. A change
    // of height can make the cart lie flatter: it is measured again once it has stopped moving.
    window.addEventListener("resize", measure);
    new ResizeObserver(measure).observe(document.documentElement);
    basket.addEventListener("transitionend", measure);
  }
}

customElements.define("pc-cart", Cart);
