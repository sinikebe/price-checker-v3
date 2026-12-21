/* Which files of public/ the service worker keeps for offline use, and at which address each one is served. */

/** Files that are not part of the offline copy: the service worker itself, its generated list, and Cloudflare's own files. */
const EXCLUDED = new Set(["sw.js", "sw-manifest.js", "_headers", "_redirects", ".assetsignore"]);

/**
 * The address of a file of public/, as Cloudflare serves it, or null if it is not kept offline.
 * Pages are served without ".html": index.html at "/", panier.html at "/panier", aide/index.html at "/aide/".
 * @param {string} file Path relative to public/, with forward slashes.
 * @returns {string | null}
 */
export function assetUrl(file) {
  if (EXCLUDED.has(file) || file.split("/").some(part => part.startsWith("."))) return null;
  if (file === "index.html") return "/";
  if (file.endsWith("/index.html")) return "/" + file.slice(0, -"index.html".length);
  if (file.endsWith(".html")) return "/" + file.slice(0, -".html".length);
  return "/" + file;
}
