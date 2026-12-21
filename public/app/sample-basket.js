// @ts-check
/* Mock data: an example basket shown in the cart of the home page, until baskets exist. Replace this file, nothing else. */

/** @typedef {{ id: string, icon: string, name: string, quantity: string }} BasketItem */

/** @type {readonly BasketItem[]} */
export const ITEMS = [
  { id: "baguette", icon: "🥖", name: "Baguette", quantity: "× 2" },
  { id: "lait", icon: "🥛", name: "Lait demi-écrémé", quantity: "6 × 1 L" },
  { id: "oeufs", icon: "🥚", name: "Œufs", quantity: "boîte de 12" },
  { id: "pommes", icon: "🍎", name: "Pommes", quantity: "1 kg" },
  { id: "pates", icon: "🍝", name: "Pâtes", quantity: "2 × 500 g" },
  { id: "fromage", icon: "🧀", name: "Emmental râpé", quantity: "200 g" },
  { id: "cafe", icon: "☕", name: "Café moulu", quantity: "250 g" },
  { id: "tomates", icon: "🍅", name: "Tomates", quantity: "500 g" },
];
