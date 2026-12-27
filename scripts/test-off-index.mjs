import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import { FORMAT, due, ean13, indexFiles, readExport, refuse } from './off-index.mjs';

// Invented products. The columns are not in the order of the script, and one of them is of no use to it.
const HEADER = ['code', 'product_name', 'nova_group', 'nutriscore_grade', 'environmental_score_grade', 'countries_tags', 'labels_tags', 'categories_tags'];
const row = (code, { name = 'Exemple', nova = '', nutriscore = '', environment = '', countries = 'en:france', labels = '', categories = '' } = {}) =>
  [code, name, nova, nutriscore, environment, countries, labels, categories].join('\t');
const EXPORT = [HEADER.join('\t'),
  row('3000000000021', { nova: '4', nutriscore: 'd', environment: 'a-plus', labels: 'en:organic,en:green-dot', categories: 'en:dairies,en:milks' }),
  row('3000000000014', { name: 'Œufs à l’été', nutriscore: 'a', countries: 'en:belgium,en:france', categories: 'en:eggs' }),
  row('30000014', { categories: 'en:dairies,en:milks' }),
  row('3000000000038', { nutriscore: 'unknown', nova: 'unknown', environment: 'not-applicable' }),
  row('3000000000045', { categories: 'en:eggs', countries: 'en:spain' }),
  row('3000000000052', { categories: 'en:eggs', countries: 'en:france-antarctica' }),
  row('2000000000015', { categories: 'en:eggs' }), row('0200000000011', { categories: 'en:eggs' }), row('20000011', { categories: 'en:eggs' }), row('12', { categories: 'en:eggs' }),
  'a line\tcut short'].join('\n');
/** The export in pieces of any size: a line, or a letter of several bytes, may be cut anywhere. */
async function* pieces(text, size) { const bytes = Buffer.from(text); for (let at = 0; at < bytes.length; at += size) yield bytes.subarray(at, at + size); }
/** What an index says, product by product. */
function said(files) {
  const { files: parts } = JSON.parse(files.get('index.json')), out = {};
  for (const { name } of parts) {
    const part = JSON.parse(files.get(`p/${name}`)), words = id => part.lists[id].map(tag => part.tags[tag]);
    let ean = 0;
    part.e.forEach((more, i) => { ean += more; out[String(ean).padStart(13, '0')] = [words(part.c[i]), words(part.l[i]), part.s[i] + part.n[i] + part.g[i]]; });
  }
  return out;
}
const EXPECTED = {
  '0000030000014': [['en:dairies', 'en:milks'], [], '---'],
  '3000000000014': [['en:eggs'], [], 'a--'],
  '3000000000021': [['en:dairies', 'en:milks'], ['en:organic'], 'd4A'],
};

test('keeps the products sold in France that have a barcode and something to say, wherever the export is cut', async () => {
  for (const size of [1, 7, 64, 100_000]) {
    for (const text of [EXPORT, EXPORT + '\n']) {
      const read = await readExport(pieces(text, size));
      assert.deepEqual([read.rows, read.broken], [11, 1]);
      assert.deepEqual(said(indexFiles(read, '2026-12-27')), EXPECTED);
    }
  }
});

test('an index is the same whatever the number of its parts, each named after what it holds', async () => {
  const read = await readExport(pieces(EXPORT, 50));
  for (const parts of [1, 2, 3, 16]) {
    const files = indexFiles(read, '2026-12-27', parts), index = JSON.parse(files.get('index.json'));
    assert.deepEqual(said(files), EXPECTED);
    assert.deepEqual([index.v, index.built, index.products, index.files.length], [FORMAT, '2026-12-27', 3, Math.min(parts, 3)]);
    assert.deepEqual([...files.keys()].sort(), ['LICENCE.txt', 'index.json', ...index.files.map(({ name }) => `p/${name}`)].sort());
    let from = '';
    for (const file of index.files) {
      const bytes = files.get(`p/${file.name}`);
      assert.equal(file.name.replace(/^\d+-|\.json$/g, ''), createHash('sha256').update(bytes).digest('hex').slice(0, 12));
      assert.equal(file.bytes, bytes.length);
      assert.ok(file.from > from);
      from = file.from;
    }
    assert.equal(index.files[0].from, '0000000000000');
  }
});

test('leaves out what is not a barcode, and the numbers that a shop gives itself', () => {
  assert.equal(ean13('3000000000014'), '3000000000014');
  assert.equal(ean13('30000014'), '0000030000014');
  for (const code of ['', '12', '300000000001', '03000000000014', 'abcdefgh', '2000000000015', '0200000000011', '0400000000011', '20000011', '02000001']) assert.equal(ean13(code), null, code);
});

test('refuses an export that changed or is cut short', async () => {
  await assert.rejects(readExport(pieces(EXPORT.replace('nova_group', 'nova'), 50)), /no column nova_group/);
  const sound = { products: { size: 588_139 }, rows: 4_986_676, broken: 3 };
  refuse(sound);
  for (const change of [{ rows: 3_000_000 }, { products: { size: 1000 } }, { broken: 60_000 }]) assert.throws(() => refuse({ ...sound, ...change }), /Export refused/);
});

test('is due when there is no index, after 30 days, or in another shape', () => {
  const now = Date.parse('2026-12-27T12:00:00Z');
  assert.equal(due({ v: FORMAT, built: '2026-12-27' }, now), false);
  assert.equal(due({ v: FORMAT, built: '2026-11-28' }, now), false);
  for (const published of [null, {}, [], 'x', { v: FORMAT }, { v: FORMAT, built: 'soon' }, { v: FORMAT, built: '2026-11-27' }, { v: FORMAT + 1, built: '2026-12-27' }]) assert.equal(due(published, now), true, JSON.stringify(published));
});

test('the command writes nothing from an export that it refuses, and says when an index is due', () => {
  const root = mkdtempSync(join(tmpdir(), 'off-index-')), run = (...args) => spawnSync(process.execPath, ['scripts/off-index.mjs', ...args], { encoding: 'utf8' });
  try {
    writeFileSync(join(root, 'export.csv.gz'), gzipSync(EXPORT));
    writeFileSync(join(root, 'cut.csv.gz'), gzipSync(EXPORT).subarray(0, 200));
    for (const [name, why] of [['export', /Export refused/], ['cut', /unexpected end of file/]]) {
      const { status, stderr } = run('build', join(root, `${name}.csv.gz`), join(root, 'out'));
      assert.equal(status, 1);
      assert.match(stderr, why);
    }
    assert.deepEqual(readdirSync(root).sort(), ['cut.csv.gz', 'export.csv.gz']);
    writeFileSync(join(root, 'index.json'), 'damaged');
    for (const name of ['index.json', 'none.json']) assert.equal(run('due', join(root, name)).stdout, 'true\n');
    writeFileSync(join(root, 'index.json'), JSON.stringify({ v: FORMAT, built: new Date().toISOString().slice(0, 10) }));
    assert.equal(execFileSync(process.execPath, ['scripts/off-index.mjs', 'due', join(root, 'index.json')], { encoding: 'utf8' }), 'false\n');
    assert.equal(run('build').status, 1);
    assert.ok(readFileSync('.github/workflows/off-index.yml', 'utf8').includes('scripts/off-index.mjs build'));
  } finally { rmSync(root, { recursive: true, force: true }); }
});
