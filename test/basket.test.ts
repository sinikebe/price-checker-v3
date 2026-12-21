import { describe, expect, it } from "vitest";
import { articleLabel } from "../public/app/basket.js";
import { ITEMS } from "../public/app/sample-basket.js";

describe("what the cart says it holds", () => {
  it("counts articles in French, singular and plural", () => {
    expect(articleLabel(1)).toBe("1 article");
    expect(articleLabel(8)).toBe("8 articles");
  });

  it("says when there is nothing", () => {
    expect(articleLabel(0)).toBe("vide");
  });
});

describe("the example basket", () => {
  it("gives every product a unique id, a name, a picture and a quantity", () => {
    expect(new Set(ITEMS.map(item => item.id)).size).toBe(ITEMS.length);
    for (const item of ITEMS) {
      expect(item.name.trim(), item.id).not.toBe("");
      expect(item.icon.trim(), item.id).not.toBe("");
      expect(item.quantity.trim(), item.id).not.toBe("");
    }
  });
});
