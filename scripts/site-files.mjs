// @ts-check
/* Which files of public/ the service worker keeps for offline use, at which address each one is served,
 * and the version of the whole. No file access here, so it can be tested on its own. */

/** The generated list itself: neither kept offline nor part of the version it carries. */
export const OUTPUT = "sw-manifest.js";

/** The index of Open Food Facts records, added to the prepared site (scripts/off-archive.mjs). It is neither kept offline
 * with the site nor part of its version: a new index must not propose an update, and pages keep it themselves, once
 * (public/app/off.js). */
const RECORDS = "off/";

/** Files that are not part of the offline copy: the service worker and Cloudflare's own files. The packages of
 * the extension are left out too, below: nobody needs them to use the site. */
const NOT_KEPT = new Set(["sw.js", OUTPUT, "_headers", "_redirects"]);

/**
 * The address of a file of public/, as Cloudflare serves it, or null if it is not kept offline.
 * Pages are served without ".html": index.html at "/", panier.html at "/panier", aide/index.html at "/aide/".
 * @param {string} file Path relative to public/, with forward slashes.
 * @returns {string | null}
 */
export function assetUrl(file) {
  if (NOT_KEPT.has(file) || file.startsWith("extension/") || file.startsWith(RECORDS) || file.split("/").some(part => part.startsWith("."))) return null;
  if (file === "index.html") return "/";
  if (file.endsWith("/index.html")) return "/" + file.slice(0, -"index.html".length);
  if (file.endsWith(".html")) return "/" + file.slice(0, -".html".length);
  return "/" + file;
}

/** @param {ArrayBuffer} buffer */
function hex(buffer) {
  return [...new Uint8Array(buffer)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * The list of addresses kept offline and the version of the site.
 *
 * The version covers every file of public/, including those that are not kept offline (sw.js, _headers):
 * a change to any of them must reach visitors too. It does not depend on the order of the entries, nor on
 * the index of records under off/.
 *
 * Refuses what would make the list name an address the server does not answer, because a single such
 * address stops every browser from making its copy: an .assetsignore file, and names that an address
 * cannot carry as they are.
 * @param {{ file: string, bytes: Uint8Array }[]} entries Every file of public/, path relative to it with forward slashes.
 * @returns {Promise<{ version: string, files: string[] }>}
 */
export async function manifestFor(entries) {
  const sorted = entries.filter(entry => entry.file !== OUTPUT && !entry.file.startsWith(RECORDS)).sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
  const lines = [];
  const files = [];
  for (const { file, bytes } of sorted) {
    if (file === ".assetsignore") throw new Error("public/.assetsignore is not supported: the offline list would name files that are not served.");
    if (!/^[A-Za-z0-9._/-]+$/.test(file)) throw new Error(`public/${file}: use only letters, digits, ".", "_", "-" and "/" in file names.`);
    lines.push(file + "\0" + hex(await crypto.subtle.digest("SHA-256", /** @type {BufferSource} */ (bytes))));
    const url = assetUrl(file);
    if (url !== null) files.push(url);
  }
  const version = hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(lines.join("\n")))).slice(0, 16);
  return { version, files };
}
