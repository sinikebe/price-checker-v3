import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { TEST_PACKAGE } from '../public/app/tester-package.js';
import { addExtension, readPackage } from './add-extension.mjs';

const site = fileURLToPath(new URL('../public', import.meta.url));

test('the no-JS download is the exact package used by the connection test', () => {
  const html = readFileSync(join(site, 'tester-extension.html'), 'utf8');
  const link = html.match(/<a\b[^>]*id="download-extension"[^>]*>/)?.[0];
  assert.ok(link, 'The download must work without JavaScript');
  assert.equal(link.match(/href="([^"]+)"/)?.[1], `/extension/${TEST_PACKAGE.filename}`);
  assert.equal(link.match(/download="([^"]+)"/)?.[1], TEST_PACKAGE.filename);
  assert.ok(html.includes(`Version ${TEST_PACKAGE.version} · ZIP de ${Math.round(TEST_PACKAGE.bytes / 1024)} Ko`));
  assert.deepEqual({ ...TEST_PACKAGE }, readPackage(readFileSync(join(site, 'extension', TEST_PACKAGE.filename))));
  for (const origin of TEST_PACKAGE.origins) assert.ok(html.includes(`href="${origin}/tester-extension"`));
});

test('the site holds one package per version, and none was ever replaced', () => {
  const names = readdirSync(join(site, 'extension')), versions = names.map(name => {
    const pack = readPackage(readFileSync(join(site, 'extension', name)));
    assert.equal(pack.filename, name);
    return pack.version;
  });
  assert.equal(new Set(versions).size, versions.length);
  // Every file each version ever had, whatever its name, deletions aside.
  const history = execFileSync('git', ['log', '-m', '--full-history', '--no-renames', '--no-abbrev', '--raw', '--format=', '--', 'public/extension'], { cwd: join(site, '..'), encoding: 'utf8' });
  const contents = new Map();
  for (const [, blob, path] of history.matchAll(/^:\d+ \d+ [a-f0-9]+ ([a-f0-9]+) \w+\t(.+)$/gm)) {
    const version = path.split('-')[3];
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
