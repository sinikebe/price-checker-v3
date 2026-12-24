// Put a tested extension package on the site: `node scripts/add-extension.mjs <package.zip>`, with the ZIP made by
// the private CI. Merging the result is all it takes to publish. See docs/extension-test.md.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { inflateRawSync } from 'node:zlib';

/** One text file of a ZIP. @param {Buffer} zip @param {string} name */
function readEntry(zip, name) {
  const end = zip.lastIndexOf('PK\x05\x06', undefined, 'latin1');
  if (end < 0) throw new Error('This is not a ZIP.');
  for (let left = zip.readUInt16LE(end + 10), at = zip.readUInt32LE(end + 16); left > 0; left--) {
    const next = at + 46 + zip.readUInt16LE(at + 28);
    if (zip.toString('utf8', at + 46, next) === name) {
      const local = zip.readUInt32LE(at + 42), start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const bytes = zip.subarray(start, start + zip.readUInt32LE(at + 20));
      return (zip.readUInt16LE(at + 10) ? inflateRawSync(bytes) : bytes).toString('utf8');
    }
    at = next + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  throw new Error(`${name} is missing from the package.`);
}

/** What a package says of itself, checked, field by field: the result is written into the pages. @param {Buffer} zip */
export function readPackage(zip) {
  const { schema, version, revision, origins, preview_domain, connector_id, filename } = JSON.parse(readEntry(zip, 'paquet.json'));
  /** @param {unknown} value @param {RegExp} shape */
  const is = (value, shape) => typeof value === 'string' && shape.test(value);
  if (schema !== 2 || !is(version, /^\d+\.\d+\.\d+$/) || !is(revision, /^[a-f0-9]{40}$/) || !is(connector_id, /^[a-z_]+$/) || !is(preview_domain, /^[a-z0-9.-]+$/) ||
      !Array.isArray(origins) || origins.length !== 2 || !origins.every(origin => is(origin, /^https:\/\/[a-z0-9.-]+$/)) ||
      filename !== `price-checker-extension-${version}-chromium-shared-${revision.slice(0, 12)}.zip`) throw new Error('This is not the shared package.');
  if (JSON.parse(readEntry(zip, 'extension/manifest.json')).version !== version) throw new Error('The extension inside has another version.');
  return { version, revision, origins, preview_domain, connector_id, filename, sha256: createHash('sha256').update(zip).digest('hex'), bytes: zip.length };
}

/** Nothing is written unless everything is right. @param {string} from The ZIP. @param {string} site The directory `public`. */
export function addExtension(from, site) {
  const zip = readFileSync(from), pack = readPackage(zip), { version, filename } = pack, target = join(site, 'extension', filename);
  // A version is one file, for ever: visitors may still have the page that links to it.
  if (existsSync(target) ? !readFileSync(target).equals(zip) : readdirSync(join(site, 'extension')).some(name => name.startsWith(`price-checker-extension-${version}-`))) throw new Error(`Version ${version} is already on the site with another content: it needs a new number.`);
  const page = join(site, 'tester-extension.html'), html = readFileSync(page, 'utf8');
  const link = /(<a id="download-extension"[^>]* href=")[^"]*(" download=")[^"]*(")/, size = /Version [\d.]+ · ZIP de \d+ Ko/;
  if (!link.test(html) || !size.test(html)) throw new Error('The download link of the test page was not found.');
  writeFileSync(target, zip);
  writeFileSync(join(site, 'app/tester-package.js'), `// Public package metadata only, written by scripts/add-extension.mjs.\nexport const TEST_PACKAGE = Object.freeze(${JSON.stringify(pack, null, 2)});\n`);
  writeFileSync(page, html.replace(link, `$1/extension/${filename}$2${filename}$3`).replace(size, `Version ${version} · ZIP de ${Math.round(zip.length / 1024)} Ko`));
  return pack;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const { version, sha256 } = addExtension(process.argv[2] ?? '', 'public');
    console.log(`Extension ${version} is on the site. Compare its SHA-256 with the one of the private CI:\n${sha256}`);
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
