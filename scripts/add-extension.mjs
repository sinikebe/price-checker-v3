// Put a tested extension package on the site: `node scripts/add-extension.mjs <directory>`, with the ZIP and the
// JSON made by the private CI. Merging the result is all it takes to publish. See docs/extension-test.md.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/** @param {string} from The directory of the package. @param {string} site The directory `public`. */
export function addExtension(from, site) {
  const files = readdirSync(from).sort(), filename = files[1], zipped = filename?.endsWith('.zip');
  if (files.length !== 2 || !zipped || files[0] !== filename.replace(/zip$/, 'json')) throw new Error('Expected one ZIP and its JSON, nothing else.');
  const { schema, ...pack } = JSON.parse(readFileSync(join(from, files[0]), 'utf8')), zip = readFileSync(join(from, filename));
  if (schema !== 2 || pack.filename !== `price-checker-extension-${pack.version}-chromium-shared-${pack.revision.slice(0, 12)}.zip` || filename !== pack.filename) throw new Error('This is not the shared package.');
  if (createHash('sha256').update(zip).digest('hex') !== pack.sha256) throw new Error('The ZIP does not match its JSON.');
  const target = join(site, 'extension', filename);
  // A version is one file, for ever: visitors may still have the page that links to it.
  if (existsSync(target) ? !readFileSync(target).equals(zip) : readdirSync(join(site, 'extension')).some(name => name.startsWith(`price-checker-extension-${pack.version}-`))) throw new Error(`Version ${pack.version} is already on the site with another content: it needs a new number.`);
  const script = join(site, 'app/tester-package.js'), page = join(site, 'tester-extension.html');
  const html = readFileSync(page, 'utf8'), link = /(<a id="download-extension"[^>]* href=")[^"]*(" download=")[^"]*(")/, size = /Version [\d.]+ · ZIP de \d+ Ko/;
  if (!link.test(html) || !size.test(html)) throw new Error('The download link of the test page was not found.');
  writeFileSync(target, zip);
  writeFileSync(script, `// Public package metadata only, written by scripts/add-extension.mjs.\nexport const TEST_PACKAGE = Object.freeze(${JSON.stringify({ ...pack, bytes: zip.length }, null, 2)});\n`);
  writeFileSync(page, html.replace(link, `$1/extension/${filename}$2${filename}$3`).replace(size, `Version ${pack.version} · ZIP de ${Math.round(zip.length / 1024)} Ko`));
  return pack.version;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try { console.log(`Extension ${addExtension(process.argv[2] ?? '', 'public')} is on the site. Run npm test, then open the pull request.`); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
