import { describe, expect, it } from "vitest";
import { assetUrl, manifestFor } from "../scripts/site-files.mjs";

const bytes = (text: string) => new TextEncoder().encode(text);
const site = () => [
  { file: "index.html", bytes: bytes("<h1>home</h1>") },
  { file: "style.css", bytes: bytes("body {}") },
  { file: "app/pwa.js", bytes: bytes("// pwa") },
  { file: "sw.js", bytes: bytes("// worker") },
  { file: "_headers", bytes: bytes("/*\n  X-Test: 1") },
];

describe("the address of each file kept offline", () => {
  it("drops the .html ending of pages", () => {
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

  it("leaves the service worker, its list, Cloudflare's files, hidden files and packages out of the copy", () => {
    for (const file of ["sw.js", "sw-manifest.js", "_headers", "_redirects", ".well-known/x", "app/.DS_Store", "extension/package.zip"]) {
      expect(assetUrl(file)).toBeNull();
    }
  });
});

describe("the generated list", () => {
  it("lists the addresses kept offline and a 16-character version", async () => {
    const manifest = await manifestFor(site());
    expect(manifest.files).toEqual(["/app/pwa.js", "/", "/style.css"]);
    expect(manifest.version).toMatch(/^[0-9a-f]{16}$/);
  });

  it("gives the same version whatever the order of the files", async () => {
    expect(await manifestFor(site().reverse())).toEqual(await manifestFor(site()));
  });

  it("ignores its own previous output", async () => {
    const again = [...site(), { file: "sw-manifest.js", bytes: bytes("self.PRECACHE = {};") }];
    expect(await manifestFor(again)).toEqual(await manifestFor(site()));
  });

  it("changes version when any file changes, kept offline or not", async () => {
    const { version } = await manifestFor(site());
    for (const changed of ["style.css", "sw.js", "_headers"]) {
      const edited = site().map(entry => (entry.file === changed ? { ...entry, bytes: bytes("changed") } : entry));
      expect((await manifestFor(edited)).version, changed).not.toBe(version);
    }
    const renamed = site().map(entry => (entry.file === "style.css" ? { ...entry, file: "site.css" } : entry));
    expect((await manifestFor(renamed)).version).not.toBe(version);
  });

  it("refuses what would list an address the server does not answer", async () => {
    await expect(manifestFor([...site(), { file: ".assetsignore", bytes: bytes("drafts/") }])).rejects.toThrow(".assetsignore");
    for (const file of ["a#b.js", "a?b.js", "100%.css", "mon fichier.css", "café.html"]) {
      await expect(manifestFor([...site(), { file, bytes: bytes("x") }]), file).rejects.toThrow("file names");
    }
  });
});

describe("the index of Open Food Facts records", () => {
  const records = [
    { file: "off/index.json", bytes: bytes('{"v":1}') },
    { file: "off/p/0-0123456789ab.json", bytes: bytes('{"v":1,"e":[]}') },
    { file: "off/LICENCE.txt", bytes: bytes("ODbL") },
  ];

  it("is not kept offline with the site", async () => {
    for (const { file } of records) expect(assetUrl(file)).toBeNull();
    expect((await manifestFor([...site(), ...records])).files).toEqual((await manifestFor(site())).files);
  });

  it("does not change the version: a new index never proposes an update", async () => {
    const { version } = await manifestFor(site());
    expect((await manifestFor([...site(), ...records])).version).toBe(version);
    const changed = records.map(entry => ({ ...entry, bytes: bytes("another day") }));
    expect((await manifestFor([...site(), ...changed])).version).toBe(version);
  });
});
