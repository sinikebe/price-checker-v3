// @ts-check
/* Mock data: an example catalogue shown on the shelves of the products page, until real products can be
 * searched. Generic products, without brand or price. Replace this file, nothing else. */

/** @typedef {import("./products.js").Department} Department */
/** @typedef {import("./products.js").Product} Product */

/** In the order the visitor walks past them. @type {readonly Department[]} */
export const DEPARTMENTS = [
  { id: "fruits-legumes", name: "Fruits et légumes" },
  { id: "cremerie", name: "Crèmerie" },
  { id: "boulangerie", name: "Boulangerie" },
  { id: "epicerie-salee", name: "Épicerie salée" },
  { id: "epicerie-sucree", name: "Épicerie sucrée" },
  { id: "boissons", name: "Boissons" },
  { id: "entretien", name: "Hygiène et entretien" },
];

/** Searches that find something, given as a hint in the search field. @type {readonly string[]} */
export const EXAMPLES = ["lait", "pâtes", "boissons"];

/** @type {readonly Product[]} */
export const PRODUCTS = [
  { id: "pommes", department: "fruits-legumes", icon: "🍎", name: "Pommes", packaging: "1 kg" },
  { id: "bananes", department: "fruits-legumes", icon: "🍌", name: "Bananes", packaging: "1 kg" },
  { id: "oranges", department: "fruits-legumes", icon: "🍊", name: "Oranges", packaging: "filet de 2 kg" },
  { id: "citrons", department: "fruits-legumes", icon: "🍋", name: "Citrons", packaging: "filet de 500 g" },
  { id: "poires", department: "fruits-legumes", icon: "🍐", name: "Poires", packaging: "1 kg" },
  { id: "raisin", department: "fruits-legumes", icon: "🍇", name: "Raisin blanc", packaging: "500 g" },
  { id: "tomates", department: "fruits-legumes", icon: "🍅", name: "Tomates", packaging: "500 g" },
  { id: "carottes", department: "fruits-legumes", icon: "🥕", name: "Carottes", packaging: "1 kg" },
  { id: "pommes-de-terre", department: "fruits-legumes", icon: "🥔", name: "Pommes de terre", packaging: "filet de 2,5 kg" },
  { id: "oignons", department: "fruits-legumes", icon: "🧅", name: "Oignons jaunes", packaging: "filet de 1 kg" },
  { id: "concombre", department: "fruits-legumes", icon: "🥒", name: "Concombre", packaging: "la pièce" },
  { id: "laitue", department: "fruits-legumes", icon: "🥬", name: "Laitue", packaging: "la pièce" },

  { id: "lait", department: "cremerie", icon: "🥛", name: "Lait demi-écrémé", packaging: "1 L" },
  { id: "beurre", department: "cremerie", icon: "🧈", name: "Beurre doux", packaging: "250 g" },
  { id: "emmental", department: "cremerie", icon: "🧀", name: "Emmental râpé", packaging: "200 g" },
  { id: "oeufs", department: "cremerie", icon: "🥚", name: "Œufs", packaging: "boîte de 12" },
  { id: "yaourts", department: "cremerie", icon: "🥣", name: "Yaourts nature", packaging: "4 × 125 g" },

  { id: "baguette", department: "boulangerie", icon: "🥖", name: "Baguette", packaging: "la pièce" },
  { id: "pain-de-mie", department: "boulangerie", icon: "🍞", name: "Pain de mie", packaging: "500 g" },
  { id: "croissants", department: "boulangerie", icon: "🥐", name: "Croissants", packaging: "sachet de 6" },
  { id: "crepes", department: "boulangerie", icon: "🥞", name: "Crêpes", packaging: "sachet de 8" },

  { id: "spaghetti", department: "epicerie-salee", icon: "🍝", name: "Pâtes spaghetti", packaging: "500 g" },
  { id: "riz", department: "epicerie-salee", icon: "🍚", name: "Riz long", packaging: "1 kg" },
  { id: "tomates-pelees", department: "epicerie-salee", icon: "🥫", name: "Tomates pelées", packaging: "boîte de 400 g" },
  { id: "mais", department: "epicerie-salee", icon: "🌽", name: "Maïs doux", packaging: "boîte de 300 g" },
  { id: "thon", department: "epicerie-salee", icon: "🐟", name: "Thon au naturel", packaging: "boîte de 140 g" },
  { id: "huile", department: "epicerie-salee", icon: "🌻", name: "Huile de tournesol", packaging: "1 L" },
  { id: "sel", department: "epicerie-salee", icon: "🧂", name: "Sel fin", packaging: "1 kg" },
  { id: "cacahuetes", department: "epicerie-salee", icon: "🥜", name: "Cacahuètes grillées", packaging: "250 g" },

  { id: "cafe", department: "epicerie-sucree", icon: "☕", name: "Café moulu", packaging: "250 g" },
  { id: "chocolat", department: "epicerie-sucree", icon: "🍫", name: "Chocolat noir", packaging: "100 g" },
  { id: "miel", department: "epicerie-sucree", icon: "🍯", name: "Miel", packaging: "pot de 500 g" },
  { id: "biscuits", department: "epicerie-sucree", icon: "🍪", name: "Biscuits au beurre", packaging: "200 g" },
  { id: "confiture", department: "epicerie-sucree", icon: "🍓", name: "Confiture de fraises", packaging: "pot de 370 g" },
  { id: "avoine", department: "epicerie-sucree", icon: "🌾", name: "Flocons d'avoine", packaging: "500 g" },

  { id: "eau", department: "boissons", icon: "💧", name: "Eau de source", packaging: "6 × 1,5 L" },
  { id: "jus-orange", department: "boissons", icon: "🧃", name: "Jus d'orange", packaging: "1 L" },
  { id: "the", department: "boissons", icon: "🍵", name: "Thé vert", packaging: "25 sachets" },
  { id: "limonade", department: "boissons", icon: "🥤", name: "Limonade", packaging: "1,5 L" },
  { id: "sirop", department: "boissons", icon: "🌿", name: "Sirop de menthe", packaging: "75 cl" },

  { id: "papier-toilette", department: "entretien", icon: "🧻", name: "Papier toilette", packaging: "6 rouleaux" },
  { id: "savon", department: "entretien", icon: "🧼", name: "Savon", packaging: "pain de 100 g" },
  { id: "liquide-vaisselle", department: "entretien", icon: "🧴", name: "Liquide vaisselle", packaging: "500 ml" },
  { id: "eponges", department: "entretien", icon: "🧽", name: "Éponges", packaging: "lot de 3" },
  { id: "lessive", department: "entretien", icon: "🧺", name: "Lessive", packaging: "1,5 L" },
];
