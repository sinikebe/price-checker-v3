/* Writes public/sw-manifest.js: the list of files the service worker keeps offline, and a version derived
 * from their contents. Wrangler runs it before each deploy (see "build" in wrangler.jsonc). The version only
 * changes when a file of the site changes, and that change is what makes browsers propose the update. */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { assetUrl } from "./site-files.mjs";

const root = fileURLToPath(new URL("../public/", import.meta.url));
const files = readdirSync(root, { recursive: true, withFileTypes: true })
  .filter(entry => entry.isFile())
  .map(entry => relative(root, join(entry.parentPath, entry.name)).split(sep).join("/"))
  .sort();

const hash = createHash("sha256");
const urls = [];
for (const file of files) {
  const url = assetUrl(file);
  if (url === null) continue;
  hash.update(file).update("\0").update(readFileSync(join(root, file))).update("\0");
  urls.push(url);
}

const manifest = { version: hash.digest("hex").slice(0, 16), files: urls };
writeFileSync(join(root, "sw-manifest.js"), `self.PRECACHE = ${JSON.stringify(manifest)};\n`);
console.log(`sw-manifest.js: version ${manifest.version}, ${urls.length} files`);
