/* Writes the offline manifest after footer insertion. The version only changes when
 * a file of the site changes, and that change is what makes browsers propose the update. */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { OUTPUT, manifestFor } from "./site-files.mjs";

export async function writeManifest(root) {
  const entries = readdirSync(root, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => {
      const path = join(entry.parentPath, entry.name);
      return { file: relative(root, path).split(sep).join("/"), bytes: new Uint8Array(readFileSync(path)) };
    });

  const manifest = await manifestFor(entries);
  writeFileSync(join(root, OUTPUT), `self.PRECACHE = ${JSON.stringify(manifest)};\n`);
  console.log(`${OUTPUT}: version ${manifest.version}, ${manifest.files.length} files`);
  return manifest;
}
