import { describe, expect, it } from "vitest";
import { countProducts, resultLabel, searchProducts, type Department, type Product } from "../public/app/products.js";
import { DEPARTMENTS, EXAMPLES, PRODUCTS } from "../public/app/sample-products.js";
import { normalize } from "../public/app/text.js";

const departments: Department[] = [
  { id: "frais", name: "Crèmerie" },
  { id: "sec", name: "Épicerie salée et sucrée" },
  { id: "vide", name: "Surgelés" },
];

const products: Product[] = [
  { id: "lait", department: "frais", icon: "🥛", name: "Lait demi-écrémé", packaging: "1 L" },
  { id: "oeufs", department: "frais", icon: "🥚", name: "Œufs", packaging: "boîte de 12" },
  { id: "huile", department: "sec", icon: "🌻", name: "Huile d'olive", packaging: "75 cl" },
  { id: "riz", department: "sec", icon: "🍚", name: "Riz au lait", packaging: "1 kg" },
  { id: "the", department: "sec", icon: "🍵", name: "Thé vert", packaging: "25 sachets" },
  { id: "sirop", department: "sec", icon: "🌿", name: "Sirop de menthe", packaging: "75 cl" },
];

/** What a search finds, as "department: product, product". */
function found(query: string) {
  return searchProducts(departments, products, query)
    .map(gondola => `${gondola.department.id}: ${gondola.products.map(product => product.id).join(", ")}`);
}

describe("comparing what is typed with names", () => {
  it("ignores case, accents, ligatures and curly apostrophes", () => {
    expect(normalize("  BesanÇon ")).toBe("besancon");
    expect(normalize("Œufs")).toBe("oeufs");
    expect(normalize("d\u2019olive")).toBe("d'olive");
  });
});

describe("searching products", () => {
  it("shows every department that has products for an empty query, in the order of the store", () => {
    expect(found("")).toEqual(["frais: lait, oeufs", "sec: huile, riz, the, sirop"]);
    expect(found("   ")).toEqual(found(""));
  });

  it("finds by name whatever the accents, ligatures and apostrophes typed", () => {
    expect(found("ecreme")).toEqual(["frais: lait"]);
    expect(found("OEUFS")).toEqual(["frais: oeufs"]);
    expect(found("d\u2019olive")).toEqual(["sec: huile"]);
  });

  it("matches the start of words, not their middle", () => {
    expect(found("the")).toEqual(["sec: the"]);
    expect(found("ment")).toEqual(["sec: sirop"]);
    expect(found("oli")).toEqual(["sec: huile"]);
  });

  it("finds a name whether it is typed in the singular or the plural", () => {
    expect(found("oeuf")).toEqual(["frais: oeufs"]);
    expect(found("laits")).toEqual(["frais: lait", "sec: riz"]);
    expect(found("huiles d'olives")).toEqual(["sec: huile"]);
    expect(found("sirops")).toEqual(["sec: sirop"]);
  });

  it("does not turn a word still being typed into the start of another", () => {
    expect(found("sirs")).toEqual([]);
    expect(found("laix")).toEqual([]);
  });

  it("finds a department by its full name, linking words included", () => {
    expect(found("Épicerie salée et sucrée")).toEqual(["sec: huile, riz, the, sirop"]);
    expect(found("epicerie sucree")).toEqual(["sec: huile, riz, the, sirop"]);
  });

  it("finds nothing for a query that holds no word", () => {
    expect(found("?")).toEqual([]);
    expect(found("🍎")).toEqual([]);
    expect(found(" .* ")).toEqual([]);
  });

  it("keeps the products of every department that match, grouped by department", () => {
    expect(found("lait")).toEqual(["frais: lait", "sec: riz"]);
  });

  it("finds a whole department by its name", () => {
    expect(found("cremerie")).toEqual(["frais: lait, oeufs"]);
  });

  it("requires every word, in the name or the department", () => {
    expect(found("epicerie riz")).toEqual(["sec: riz"]);
    expect(found("lait olive")).toEqual([]);
  });

  it("leaves out a product whose department is unknown", () => {
    const stray: Product = { id: "x", department: "ailleurs", icon: "❓", name: "Lait", packaging: "1 L" };
    expect(searchProducts(departments, [stray], "lait")).toEqual([]);
  });

  it("counts what the gondolas hold", () => {
    expect(countProducts(searchProducts(departments, products, ""))).toBe(6);
    expect(countProducts([])).toBe(0);
  });
});

describe("what is said about a search", () => {
  it("counts products in French, singular and plural", () => {
    expect(resultLabel(45, "")).toBe("45 produits d'exemple en rayon");
    expect(resultLabel(1, "")).toBe("1 produit d'exemple en rayon");
  });

  it("repeats what was asked, without the spaces around it", () => {
    expect(resultLabel(2, "  lait ")).toBe("2 produits pour «\u00a0lait\u00a0»");
    expect(resultLabel(0, "xyz")).toBe("Aucun produit pour «\u00a0xyz\u00a0»");
  });
});

describe("the example catalogue", () => {
  it("gives every product a unique id, a picture, a name and a packaging", () => {
    expect(new Set(PRODUCTS.map(product => product.id)).size).toBe(PRODUCTS.length);
    for (const product of PRODUCTS) {
      expect(product.icon.trim(), product.id).not.toBe("");
      expect(product.name.trim(), product.id).not.toBe("");
      expect(product.packaging.trim(), product.id).not.toBe("");
    }
  });

  it("finds something for each search it gives as a hint", () => {
    for (const example of EXAMPLES) {
      expect(countProducts(searchProducts(DEPARTMENTS, PRODUCTS, example)), example).toBeGreaterThan(0);
    }
  });

  it("puts every product in a department, and leaves no department empty", () => {
    expect(new Set(DEPARTMENTS.map(department => department.id)).size).toBe(DEPARTMENTS.length);
    const shown = searchProducts(DEPARTMENTS, PRODUCTS, "");
    expect(countProducts(shown)).toBe(PRODUCTS.length);
    expect(shown.map(gondola => gondola.department.id)).toEqual(DEPARTMENTS.map(department => department.id));
  });
});
