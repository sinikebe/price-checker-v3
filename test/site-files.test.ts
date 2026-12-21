import { describe, expect, it } from "vitest";
import { assetUrl } from "../scripts/site-files.mjs";

describe("the files kept offline", () => {
  it("serves pages without their .html ending", () => {
    expect(assetUrl("index.html")).toBe("/");
    expect(assetUrl("panier.html")).toBe("/panier");
    expect(assetUrl("aide/index.html")).toBe("/aide/");
    expect(assetUrl("aide/contact.html")).toBe("/aide/contact");
  });

  it("keeps other files at their own address", () => {
    expect(assetUrl("style.css")).toBe("/style.css");
    expect(assetUrl("app/settings.js")).toBe("/app/settings.js");
    expect(assetUrl("icons/icon-192.png")).toBe("/icons/icon-192.png");
    expect(assetUrl("manifest.webmanifest")).toBe("/manifest.webmanifest");
  });

  it("leaves out the service worker, its list, and files that are not served", () => {
    for (const file of ["sw.js", "sw-manifest.js", "_headers", "_redirects", ".assetsignore", ".well-known/x", "app/.DS_Store"]) {
      expect(assetUrl(file)).toBeNull();
    }
  });
});
