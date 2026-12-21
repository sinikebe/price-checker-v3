// @ts-check
/* Mock data: fictional brands and stores, until real retailers are plugged in. Replace this file, nothing else. */

/** @typedef {{ id: string, name: string }} Brand */

/** @type {readonly Brand[]} */
export const BRANDS = [
  { id: "alpha", name: "Marché Alpha" },
  { id: "beta", name: "Hyper Bêta" },
  { id: "gamma", name: "Drive Gamma" },
];

/** @type {readonly import("./stores.js").Store[]} */
export const STORES = [
  { id: "alpha-1", brand: "alpha", name: "Marché Alpha Part-Dieu", city: "Lyon", postcode: "69003" },
  { id: "alpha-2", brand: "alpha", name: "Marché Alpha Croix-Rousse", city: "Lyon", postcode: "69004" },
  { id: "alpha-3", brand: "alpha", name: "Marché Alpha Bastille", city: "Paris", postcode: "75011" },
  { id: "alpha-4", brand: "alpha", name: "Marché Alpha Capitole", city: "Toulouse", postcode: "31000" },
  { id: "alpha-5", brand: "alpha", name: "Marché Alpha Battant", city: "Besançon", postcode: "25000" },
  { id: "alpha-6", brand: "alpha", name: "Marché Alpha Vieux-Port", city: "Marseille", postcode: "13001" },

  { id: "beta-1", brand: "beta", name: "Hyper Bêta Rive Gauche", city: "Paris", postcode: "75013" },
  { id: "beta-2", brand: "beta", name: "Hyper Bêta Atlantique", city: "Nantes", postcode: "44000" },
  { id: "beta-3", brand: "beta", name: "Hyper Bêta Grand Stade", city: "Lille", postcode: "59000" },
  { id: "beta-4", brand: "beta", name: "Hyper Bêta Confluence", city: "Lyon", postcode: "69002" },
  { id: "beta-5", brand: "beta", name: "Hyper Bêta Les Quais", city: "Bordeaux", postcode: "33000" },
  { id: "beta-6", brand: "beta", name: "Hyper Bêta Châteaucreux", city: "Saint-Étienne", postcode: "42000" },

  { id: "gamma-1", brand: "gamma", name: "Drive Gamma Nord", city: "Rennes", postcode: "35000" },
  { id: "gamma-2", brand: "gamma", name: "Drive Gamma Meinau", city: "Strasbourg", postcode: "67000" },
  { id: "gamma-3", brand: "gamma", name: "Drive Gamma Odysseum", city: "Montpellier", postcode: "34000" },
  { id: "gamma-4", brand: "gamma", name: "Drive Gamma Presqu'île", city: "Grenoble", postcode: "38000" },
  { id: "gamma-5", brand: "gamma", name: "Drive Gamma Gerland", city: "Lyon", postcode: "69007" },
  { id: "gamma-6", brand: "gamma", name: "Drive Gamma Nation", city: "Paris", postcode: "75012" },
];
