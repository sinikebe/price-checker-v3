import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { TEST_PACKAGE } from '../public/app/tester-package.js';
import { addExtension, addFirefoxExtension, FIREFOX_UPDATES, readFirefoxPackage, readPackage } from './add-extension.mjs';

const site = fileURLToPath(new URL('../public', import.meta.url));

test('the fallback ZIP downloads without JavaScript and matches the expected package', () => {
  const html = readFileSync(join(site, 'tester-extension.html'), 'utf8');
  const link = html.match(/<a\b[^>]*id="download-extension"[^>]*>/)?.[0];
  assert.ok(link, 'The download must work without JavaScript');
  assert.equal(link.match(/href="([^"]+)"/)?.[1], `/extension/${TEST_PACKAGE.filename}`);
  assert.equal(link.match(/download="([^"]+)"/)?.[1], TEST_PACKAGE.filename);
  assert.ok(html.includes(`Version ${TEST_PACKAGE.version} · ZIP de ${Math.round(TEST_PACKAGE.bytes / 1024)} Ko`));
  assert.deepEqual({ ...TEST_PACKAGE }, readPackage(readFileSync(join(site, 'extension', TEST_PACKAGE.filename))));
});

test('the site holds one package per version, and none was ever replaced', () => {
  const names = readdirSync(join(site, 'extension')).filter(name => name !== 'firefox.json'), versions = names.map(name => {
    const firefox = name.endsWith('.xpi'), pack = (firefox ? readFirefoxPackage : readPackage)(readFileSync(join(site, 'extension', name)));
    assert.equal(pack.filename, name);
    return `${pack.version} ${firefox}`;
  });
  assert.equal(new Set(versions).size, versions.length);
  // Every file each version ever had, whatever its name, deletions aside.
  const history = execFileSync('git', ['log', '-m', '--full-history', '--no-renames', '--no-abbrev', '--raw', '--format=', '--', 'public/extension', ':!public/extension/firefox.json'], { cwd: join(site, '..'), encoding: 'utf8' });
  const contents = new Map();
  for (const [, blob, path] of history.matchAll(/^:\d+ \d+ [a-f0-9]+ ([a-f0-9]+) \w+\t(.+)$/gm)) {
    const version = path.split('-').slice(3, 5).join(' ');
    if (!/^0+$/.test(blob)) contents.set(version, (contents.get(version) ?? new Set()).add(blob));
  }
  assert.ok(contents.size || execFileSync('git', ['ls-files', 'public/extension'], { cwd: join(site, '..'), encoding: 'utf8' }) === '');
  for (const [version, blobs] of contents) assert.equal(blobs.size, 1, `Version ${version} was replaced: a correction takes a new number`);
});

/** A ZIP without compression. @param {Record<string, string>} files */
function zipOf(files) {
  const parts = [], index = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const local = Buffer.alloc(30), central = Buffer.alloc(46), bytes = Buffer.from(text);
    local.write('PK\x03\x04', 'latin1'); local.writeUInt16LE(name.length, 26);
    central.write('PK\x01\x02', 'latin1'); central.writeUInt32LE(bytes.length, 20); central.writeUInt16LE(name.length, 28); central.writeUInt32LE(at, 42);
    parts.push(local, Buffer.from(name), bytes); index.push(central, Buffer.from(name)); at += 30 + name.length + bytes.length;
  }
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 'latin1'); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, ...index, end]);
}

test('a tested package takes its place on the site, and nothing else does', t => {
  const root = mkdtempSync(join(tmpdir(), 'pc-extension-')), to = join(root, 'public'), from = join(root, 'package.zip');
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(to, 'app'), { recursive: true });
  for (const part of ['extension', 'tester-extension.html', 'app/tester-package.js']) cpSync(join(site, part), join(to, part), { recursive: true });
  const { sha256: _, bytes: __, ...known } = TEST_PACKAGE;
  /** @param {string} version @param {Record<string, unknown>} [change] @param {string} [inside] */
  const give = (version, change = {}, inside = version) => {
    const pack = { schema: 2, ...known, version, filename: `price-checker-extension-${version}-chromium-shared-${known.revision.slice(0, 12)}.zip`, ...change };
    writeFileSync(from, zipOf({ 'LISEZ-MOI.txt': 'x'.repeat(204800), 'extension/manifest.json': JSON.stringify({ version: inside }), 'paquet.json': JSON.stringify(pack) }));
    return pack.filename;
  };
  const state = () => JSON.stringify([readdirSync(join(to, 'extension')), readFileSync(join(to, 'tester-extension.html'), 'utf8'), readFileSync(join(to, 'app/tester-package.js'), 'utf8')]);
  const before = state();

  const filename = give('99.0.0', { repository: 'not for the site' });
  addExtension(from, to);
  const html = readFileSync(join(to, 'tester-extension.html'), 'utf8'), script = readFileSync(join(to, 'app/tester-package.js'), 'utf8');
  assert.ok(html.includes(`href="/extension/${filename}" download="${filename}"`) && html.includes('Version 99.0.0 · ZIP de 201 Ko'));
  assert.ok(script.includes(`"sha256": "${readPackage(readFileSync(from)).sha256}"`) && !script.includes('not for the site'));

  const after = state();
  addExtension(from, to);
  assert.equal(state(), after);
  /** @param {RegExp} why */
  const refused = why => { assert.throws(() => addExtension(from, to), why); assert.equal(state(), after); };
  give('99.0.0', { connector_id: 'other' }); refused(/needs a new number/);
  give('99.0.1', {}, '99.0.0'); refused(/another version/);
  give('99.0.1-rc1'); refused(/not the shared package/);
  give('99.0.1', { origins: ['https://a.example', 'https://b.example" onclick="'] }); refused(/not the shared package/);
  give('99.0.1', { filename }); refused(/not the shared package/);
  writeFileSync(from, zipOf({ 'extension/manifest.json': '{}' })); refused(/missing/);
  writeFileSync(from, ''); refused(/not a ZIP/);

  // The version offered before is still there: going back to it takes its own file.
  addExtension(join(to, 'extension', TEST_PACKAGE.filename), to);
  rmSync(join(to, 'extension', filename));
  assert.equal(state(), before);
});

test('the page and the updates of Firefox lead to the signed package that the site holds', () => {
  const folder = join(site, 'extension'), link = readFileSync(join(site, 'tester-extension.html'), 'utf8').match(/<a id="install-firefox"[^>]* href="\/extension\/([^"]+)"/)?.[1];
  assert.equal(readdirSync(folder).some(name => name.endsWith('.xpi') || name === 'firefox.json'), !!link);
  if (!link) return;
  const { id, version, sha256, filename } = readFirefoxPackage(readFileSync(join(folder, link)));
  assert.equal(filename, link);
  assert.deepEqual(JSON.parse(readFileSync(join(folder, 'firefox.json'), 'utf8')), { addons: { [id]: { updates: [{ version, update_link: new URL(link, FIREFOX_UPDATES).href, update_hash: 'sha256:' + sha256 }] } } });
});

test('only a package signed for Firefox takes its place on the site', t => {
  const root = mkdtempSync(join(tmpdir(), 'pc-firefox-')), to = join(root, 'public'), from = join(root, 'package.xpi');
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(to); for (const part of ['extension', 'tester-extension.html']) cpSync(join(site, part), join(to, part), { recursive: true });
  /** @param {string} version @param {Record<string, unknown>} [gecko] @param {Record<string, string>} [files] */
  const give = (version, gecko = {}, files = { 'META-INF/mozilla.rsa': 'signed' }) => writeFileSync(from, zipOf({ ...files, 'instance.js': `x({"revision":"${'b'.repeat(40)}"})`,
    'manifest.json': JSON.stringify({ version, browser_specific_settings: { gecko: { id: 'test@client.example', strict_min_version: '140.0', update_url: FIREFOX_UPDATES, ...gecko } } }) }));
  const state = () => JSON.stringify([readdirSync(join(to, 'extension')).map(name => [name, readFileSync(join(to, 'extension', name), 'base64')]), readFileSync(join(to, 'tester-extension.html'), 'utf8')]);
  for (const version of ['98.0.0', '99.0.0']) {
    give(version); const { sha256 } = addFirefoxExtension(from, to), filename = `price-checker-extension-${version}-firefox-shared-${'b'.repeat(12)}.xpi`, html = readFileSync(join(to, 'tester-extension.html'), 'utf8');
    assert.deepEqual(html.match(/href="[^"]+\.xpi"/g), [`href="/extension/${filename}"`]);
    assert.ok(html.includes('id="download-extension"'));
    assert.deepEqual(JSON.parse(readFileSync(join(to, 'extension/firefox.json'), 'utf8')).addons['test@client.example'].updates, [{ version, update_link: `https://dev.price-checker.siniverse.cc/extension/${filename}`, update_hash: 'sha256:' + sha256 }]);
  }
  const after = state(); addFirefoxExtension(from, to); assert.equal(state(), after);
  /** @param {RegExp} why */
  const refused = why => { assert.throws(() => addFirefoxExtension(from, to), why); assert.equal(state(), after); };
  give('99.0.0', { strict_min_version: '141.0' }); refused(/needs a new number/);
  give('99.0.1', {}, {}); refused(/META-INF\/mozilla.rsa is missing/);
  give('99.0.1', { update_url: 'https://elsewhere.example/firefox.json' }); refused(/not the shared package of Firefox/);
  give('99.0.1', { id: 'a"b' }); refused(/not the shared package of Firefox/);
  give('99.0.1-rc1'); refused(/not the shared package of Firefox/);
});
