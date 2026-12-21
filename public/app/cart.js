// @ts-check
/* The cart of the home page, seen from behind its handle as when pushing it. Its handle turns the view
 * down onto what it holds, and back up. For now it holds an example basket. */
import { articleLabel } from "./basket.js";
import { el } from "./dom.js";
import { ITEMS } from "./sample-basket.js";

/** Looking into the cart has its own address, so the browser's back button looks up again. */
const HASH = "#panier";

class Cart extends HTMLElement {
  connectedCallback() {
    if (this.firstChild) return;

    const title = el("h2", { id: "cart-title", textContent: "Votre panier", tabIndex: -1 });
    const stores = el("button", { type: "button", className: "primary", textContent: "Choisir mes magasins" });
    stores.dataset.openSettings = "";
    const basket = el("div", { id: "cart-content", className: "basket", inert: true },
      el("div", { className: "basket-head" }, title, stores),
      el("p", { className: "basket-note", textContent: "Panier d'exemple. Composer le vôtre n'est pas encore possible." }),
      el("ul", { className: "cart-items" }, ...ITEMS.map(item => el("li", {},
        el("span", { className: "item-icon", ariaHidden: "true", textContent: item.icon }),
        el("span", { className: "item-name", textContent: item.name }),
        el("span", { className: "item-quantity", textContent: item.quantity })))),
      // The four wire sides. Seen from above they are edge-on, so they vanish when the view turns down.
      ...["far", "left", "right", "near"].map(side => el("div", { className: `cart-wall ${side}`, ariaHidden: "true" })));

    const action = el("span", { className: "cart-handle-action" });
    const handle = el("button", { type: "button", className: "cart-handle" },
      action, el("span", { className: "cart-handle-count", textContent: articleLabel(ITEMS.length) }));
    handle.setAttribute("aria-controls", basket.id);

    // While the cart is closed its content cannot be clicked, so the part in view gets its own target.
    // Pointer only: the handle is the control for keyboards and screen readers.
    const target = el("div", { className: "cart-target", ariaHidden: "true" });
    const cart = el("section", { className: "cart", ariaLabel: "Panier" },
      el("div", { className: "cart-ground", ariaHidden: "true" }), el("div", { className: "cart-view" }, basket), target, handle);

    // The page leaves room at its end for the part of the cart that stays in view: the cart lying back
    // and the products standing in it.
    const measure = () => {
      if (this.hasAttribute("open")) return;
      const tops = [basket, ...basket.querySelectorAll("li, .cart-wall")].map(part => part.getBoundingClientRect().top);
      const peek = Math.ceil(window.innerHeight - Math.min(...tops));
      document.documentElement.style.setProperty("--cart-peek", `${peek}px`);
    };

    let openedHere = false;
    let settling = 0;
    /** @param {boolean} moveFocus Not on page load: focus stays where the browser put it. */
    const show = (moveFocus = true) => {
      const open = location.hash === HASH;
      if (!open) openedHere = false;
      this.toggleAttribute("open", open);
      // Once the view has finished turning down, the content may scroll. Not before: scrolling flattens
      // the products that stand in the cart.
      window.clearTimeout(settling);
      this.removeAttribute("settled");
      if (open) settling = window.setTimeout(() => this.setAttribute("settled", ""), 600);
      document.documentElement.classList.toggle("looking-down", open);
      basket.inert = !open;
      handle.setAttribute("aria-expanded", String(open));
      action.textContent = open ? "Relever la tête" : "Regarder dans le panier";
      if (moveFocus) (open ? title : handle).focus({ preventScroll: true });
    };
    const lookDown = () => { openedHere = true; location.hash = HASH; };
    const lookUp = () => {
      if (openedHere) { history.back(); return; }
      // Arrived straight on the open cart: there is no earlier page of ours to go back to.
      history.replaceState(null, "", location.pathname + location.search);
      show();
    };

    handle.addEventListener("click", () => (this.hasAttribute("open") ? lookUp() : lookDown()));
    target.addEventListener("click", lookDown);
    this.addEventListener("keydown", event => { if (event.key === "Escape" && this.hasAttribute("open")) lookUp(); });
    window.addEventListener("hashchange", () => show());

    this.append(cart);
    show(false);
    measure();
    new ResizeObserver(measure).observe(document.documentElement);
    basket.addEventListener("transitionend", measure);
  }
}

customElements.define("pc-cart", Cart);
