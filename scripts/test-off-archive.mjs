import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildSite } from './build-site.mjs';
import { OFF_ARCHIVE, addOffIndex, checkOffIndex, offSource } from './off-archive.mjs';
import { writeManifest } from './sw-manifest.mjs';

/** A small made-up index, in the published format. @param {string} directory @param {string[]} parts The text of each part. */
function makeIndex(directory, parts = ['{"v":1,"e":[3000000000014],"c":[0],"l":[0],"s":"b","n":"-","g":"-","tags":[],"lists":[[]]}', '{"v":1,"e":[],"c":[],"l":[],"s":"","n":"","g":"","tags":[],"lists":[[]]}']) {
  mkdirSync(join(directory, 'p'), { recursive: true });
  const files = parts.map((text, i) => {
    const name = `${i}-${createHash('sha256').update(text).digest('hex').slice(0, 12)}.json`;
    writeFileSync(join(directory, 'p', name), text);
    return { name, from: i ? '5000000000000' : '0000000000000', products: 1, bytes: Buffer.byteLength(text) };
  });
  writeFileSync(join(directory, 'index.json'), JSON.stringify({ v: 1, built: '2026-12-27', files }));
  writeFileSync(join(directory, 'LICENCE.txt'), 'ODbL 1.0');
  return files.map(file => file.name);
}

/** @param {import('node:test').TestContext} t */
function workspace(t) {
  const root = mkdtempSync(join(tmpdir(), 'pc-off-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const index = join(root, 'index'), site = join(root, 'site'), archive = join(root, 'off-index.tar.gz');
  const names = makeIndex(index);
  execFileSync('tar', ['-czf', archive, '-C', index, '.']);
  mkdirSync(site);
  /** @type {string[]} */
  const lines = [];
  return { root, index, site, archive, names, lines, log: (/** @type {string} */ line) => { lines.push(line); } };
}

test('only a build on Cloudflare takes the published archive, unless OFF_INDEX names another or none', () => {
  assert.equal(offSource({}), '');
  assert.equal(offSource({ WORKERS_CI: '1' }), OFF_ARCHIVE);
  assert.equal(offSource({ WORKERS_CI: '1', OFF_INDEX: '' }), '');
  assert.equal(offSource({ OFF_INDEX: '/tmp/index' }), '/tmp/index');
  assert.match(OFF_ARCHIVE, /^https:\/\/github\.com\/[^/]+\/[^/]+\/releases\/download\/donnees-off\/off-index-1\.tar\.gz$/);
});

test('without a source nothing is asked and the site has no index', async t => {
  const { site, log, lines } = workspace(t);
  mkdirSync(join(site, 'off'));
  assert.equal(await addOffIndex(site, '', { request: () => assert.fail('no download'), log }), false);
  assert.equal(existsSync(join(site, 'off')), false);
  assert.deepEqual(lines, []);
});

test('the index of a directory or of an archive is checked and put in off/', async t => {
  const { site, index, archive, names, log, lines } = workspace(t);
  for (const source of [index, archive]) {
    assert.equal(await addOffIndex(site, source, { log }), true);
    assert.deepEqual(readdirSync(join(site, 'off')).sort(), ['LICENCE.txt', 'index.json', 'p']);
    assert.deepEqual(readdirSync(join(site, 'off', 'p')).sort(), [...names].sort());
    assert.equal(readFileSync(join(site, 'off', 'index.json'), 'utf8'), readFileSync(join(index, 'index.json'), 'utf8'));
    assert.match(lines.at(-1) ?? '', /^Open Food Facts index: 2 parts, built 2026-12-27$/);
  }
});

test('the archive is downloaded with a few attempts', async t => {
  const { site, archive, log } = workspace(t);
  let calls = 0, waits = 0, waited = 0;
  const request = async (/** @type {string} */ url) => {
    assert.equal(url, 'https://example.test/off-index.tar.gz');
    if (++calls === 1) throw new Error('timed out');
    return calls === 2 ? new Response('busy', { status: 503 }) : new Response(readFileSync(archive));
  };
  assert.equal(await addOffIndex(site, 'https://example.test/off-index.tar.gz', { request, pause: async (/** @type {number} */ ms) => { waits++; waited += ms; }, log }), true);
  assert.equal(calls, 3);
  assert.equal(waits, 2);
  assert.equal(waited, 20_000);
  assert.equal(existsSync(join(site, 'off', 'index.json')), true);
});

test('an archive that cannot be had or is not sound is said, and the site goes without it', async t => {
  const { root, site, index, archive, names, log, lines } = workspace(t);
  /** @param {string} source @param {RegExp} why @param {object} [network] */
  const refused = async (source, why, network = {}) => {
    mkdirSync(join(site, 'off'), { recursive: true });
    assert.equal(await addOffIndex(site, source, { log, pause: async () => {}, ...network }), false);
    assert.equal(existsSync(join(site, 'off')), false, 'nothing of it is served');
    assert.match(lines.at(-1) ?? '', /^WARNING: the site is prepared WITHOUT the Open Food Facts index/);
    assert.match(lines.at(-1) ?? '', why);
  };
  let calls = 0;
  await refused('https://example.test/a.tar.gz', /HTTP 404/, { request: async () => { calls++; return new Response('', { status: 404 }); } });
  assert.equal(calls, 7);
  await refused('https://example.test/a.tar.gz', /lost/, { request: async () => { throw new Error('lost'); }, attempts: 1 });
  await refused(join(root, 'nowhere'), /ENOENT/);
  // Cut short while it was downloaded.
  const cut = join(root, 'cut.tar.gz');
  writeFileSync(cut, readFileSync(archive).subarray(0, 100));
  await refused(cut, /./);
  await refused('https://example.test/a.tar.gz', /./, { request: async () => new Response('<html>Not an archive</html>') });

  /** A copy of the index with one thing wrong. @param {(directory: string) => void} damage @param {RegExp} why */
  const damaged = async (damage, why) => {
    const copy = mkdtempSync(join(root, 'damaged-'));
    makeIndex(copy);
    damage(copy);
    assert.throws(() => checkOffIndex(copy), why);
    await refused(copy, why);
  };
  const edit = (/** @type {string} */ directory, /** @type {(index: any) => void} */ change) => {
    const index = JSON.parse(readFileSync(join(directory, 'index.json'), 'utf8'));
    change(index);
    writeFileSync(join(directory, 'index.json'), JSON.stringify(index));
  };
  await damaged(directory => edit(directory, index => { index.v = 2; }), /unknown format/);
  await damaged(directory => edit(directory, index => { index.files = []; }), /names no part/);
  await damaged(directory => edit(directory, index => { index.files[0].name = '../index.json'; }), /names a part wrongly/);
  await damaged(directory => edit(directory, index => { index.files[1] = index.files[0]; }), /names a part wrongly/);
  await damaged(directory => edit(directory, index => { delete index.files[0].from; }), /no first barcode/);
  await damaged(directory => writeFileSync(join(directory, 'index.json'), '{"v":1,'), /JSON/);
  await damaged(directory => rmSync(join(directory, 'index.json')), /index\.json is missing/);
  await damaged(directory => rmSync(join(directory, 'p', names[1])), /is missing or too large/);
  await damaged(directory => writeFileSync(join(directory, 'p', names[0]), '{"v":1,"e":[]}'), /not what its name says/);
  await damaged(directory => writeFileSync(join(directory, 'p', '9-0123456789ab.json'), '{}'), /unexpected file: p\/9-/);
  await damaged(directory => writeFileSync(join(directory, 'notes.html'), '<p>'), /unexpected file: notes\.html/);
  // Cloudflare serves no file above 25 MiB.
  const large = mkdtempSync(join(root, 'large-'));
  makeIndex(large, ['{"v":1}' + ' '.repeat(25 * 1024 * 1024)]);
  await refused(large, /is missing or too large/);
  assert.deepEqual(checkOffIndex(index).sort(), ['LICENCE.txt', 'index.json', ...names.map(name => `p/${name}`)].sort());
});

test('the index changes neither the offline list nor the version of the site', async t => {
  const { root, site, index, log } = workspace(t);
  const source = join(root, 'public'), footer = join(root, 'footer.html');
  mkdirSync(source);
  writeFileSync(footer, '<footer>{{VERSION}}</footer>');
  writeFileSync(join(source, 'index.html'), '<main>Bonjour</main><!-- site-footer -->');
  buildSite(source, site, footer, '0.0.1');
  const without = await writeManifest(site);
  assert.equal(await addOffIndex(site, index, { log }), true);
  const withIndex = await writeManifest(site);
  assert.deepEqual(withIndex, without);
  assert.equal(readFileSync(join(site, 'sw-manifest.js'), 'utf8').includes('off/'), false);
  // Another index, another day.
  rmSync(join(index, 'p'), { recursive: true });
  makeIndex(index, ['{"v":1,"e":[],"c":[],"l":[],"s":"","n":"","g":"","tags":["en:teas"],"lists":[[]]}']);
  assert.equal(await addOffIndex(site, index, { log }), true);
  assert.deepEqual(await writeManifest(site), without);
  // A build starts from nothing: an index that could not be had leaves none of a former build.
  buildSite(source, site, footer, '0.0.1');
  assert.equal(existsSync(join(site, 'off')), false);
});
