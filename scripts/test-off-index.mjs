import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import { FORMAT, LEAST, due, ean13, indexFiles, readExport, refuse } from './off-index.mjs';

// Invented products. The columns are not in the order of the script, and one of them is of no use to it.
const HEADER = ['code', 'product_name', 'nova_group', 'nutriscore_grade', 'environmental_score_grade', 'countries_tags', 'labels_tags', 'categories_tags', 'sugars_100g', 'salt_100g', 'fat_100g', 'additives_n', 'ingredients_analysis_tags'];
const row = (code, { name = 'Exemple', nova = '', nutriscore = '', environment = '', countries = 'en:france', labels = '', categories = '', sugar = '', salt = '', fat = '', additives = '', analysis = '' } = {}) =>
  [code, name, nova, nutriscore, environment, countries, labels, categories, sugar, salt, fat, additives, analysis].join('\t');
const EXPORT = [HEADER.join('\t'),
  row('3000000000021', { nova: '4', nutriscore: 'd', environment: 'a-plus', labels: 'en:organic,en:green-dot', categories: 'en:dairies,en:milks', sugar: '4.8', salt: '0.1', fat: '1.5', additives: '0', analysis: 'en:palm-oil-free,en:non-vegan,en:vegetarian' }),
  row('3000000000014', { name: 'Œufs à l’été', nutriscore: 'a', countries: 'en:belgium,en:france', categories: 'en:eggs' }),
  row('30000014', { categories: 'en:dairies,en:milks' }),
  row('3000000000038', { nutriscore: 'unknown', nova: 'unknown', environment: 'not-applicable' }),
  row('3000000000045', { categories: 'en:eggs', countries: 'en:spain' }),
  row('3000000000052', { categories: 'en:eggs', countries: 'en:france-antarctica' }),
  row('2000000000015', { categories: 'en:eggs' }), row('0200000000011', { categories: 'en:eggs' }), row('20000011', { categories: 'en:eggs' }), row('12', { categories: 'en:eggs' }),
  // Only an environmental score, which is not worth an entry; a line cut short; a line with a cell too many.
  row('3000000000069', { environment: 'b' }), 'a line\tcut short', row('3000000000076', { categories: 'en:eggs' }) + '\tmore'].join('\n');
/** The export in pieces of any size: a line, or a letter of several bytes, may be cut anywhere. */
async function* pieces(text, size) { const bytes = Buffer.from(text); for (let at = 0; at < bytes.length; at += size) yield bytes.subarray(at, at + size); }
const SIGNS = [...'snguofapw'], NONE = '------';
/** What an index says, product by product. */
function said(files) {
  const { files: parts } = JSON.parse(files.get('index.json')), out = {};
  for (const { name } of parts) {
    const part = JSON.parse(files.get(`p/${name}`)), words = id => part.lists[id].map(tag => part.tags[tag]);
    let ean = 0;
    part.e.forEach((more, i) => { ean += more; out[String(ean).padStart(13, '0')] = [words(part.c[i]), words(part.l[i]), SIGNS.map(sign => part[sign][i]).join('')]; });
  }
  return out;
}
const EXPECTED = {
  '0000030000014': [['en:dairies', 'en:milks'], [], '---' + NONE],
  '3000000000014': [['en:eggs'], [], 'a--' + NONE],
  '3000000000021': [['en:dairies', 'en:milks'], ['en:organic'], 'd4AA130ng'],
};

test('keeps the products sold in France that have a barcode and something to say, wherever the export is cut', async () => {
  for (const size of [1, 7, 64, 100_000]) {
    for (const text of [EXPORT, EXPORT + '\n']) {
      const read = await readExport(pieces(text, size));
      assert.deepEqual([read.rows, read.broken], [13, 2]);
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

test('reads every grade and every label that it keeps, and has one entry for a code that comes twice', async () => {
  const labels = 'en:organic,fr:label-rouge,en:pdo,en:pgi,en:fair-trade,en:vegetarian,en:vegan,en:no-gluten,en:no-lactose,en:made-in-france,en:msc,en:free-range';
  const lines = [HEADER.join('\t'), row('3000000000014', { nutriscore: 'a' })];
  for (const [i, nutriscore] of [...'abcde'].entries()) lines.push(row(`310000000000${i}`, { nutriscore, nova: String(i % 4 + 1), labels }));
  for (const [i, environment] of ['a-plus', ...'abcdef'].entries()) lines.push(row(`320000000000${i}`, { environment, nova: '1' }));
  lines.push(row('3000000000014', { nutriscore: 'b', categories: 'en:eggs' }));
  const read = await readExport(pieces(lines.join('\n'), 90)), found = said(indexFiles(read, '2026-12-27'));
  assert.equal(read.products.size, 13);
  assert.deepEqual(found['3000000000014'], [['en:eggs'], [], 'b--' + NONE]);
  assert.deepEqual([...'01234'].map(i => found[`310000000000${i}`][2].slice(0, 3)), ['a1-', 'b2-', 'c3-', 'd4-', 'e1-']);
  assert.deepEqual([...'0123456'].map(i => found[`320000000000${i}`][2].slice(0, 3)), ['-1A', '-1a', '-1b', '-1c', '-1d', '-1e', '-1f']);
  assert.deepEqual(found['3100000000000'][1], labels.split(','));
});

test('reads what a product holds and what its ingredients are, and leaves unknown what is not said or cannot be', async () => {
  const cases = [[{ sugar: '0', salt: '0', fat: '100' }, '00s', '---'], [{ sugar: '5.01', salt: '0.25', fat: '11.5' }, 'B3M', '---'], [{ sugar: '-1', salt: '120', fat: 'beaucoup' }, '---', '---'],
    [{ additives: '3' }, '---', '3--'], [{ additives: '24' }, '---', '9--'], [{ additives: 'unknown' }, '---', '---'],
    [{ analysis: 'en:palm-oil,en:non-vegan,en:non-vegetarian' }, '---', '-yn'], [{ analysis: 'en:may-contain-palm-oil,en:vegan,en:vegetarian' }, '---', '-yv'],
    [{ analysis: 'en:palm-oil-content-unknown,en:vegan-status-unknown,en:vegetarian' }, '---', '--m'], [{ analysis: 'en:palm-oil-free,en:maybe-vegan,en:maybe-vegetarian' }, '---', '-n-']];
  const code = at => `31000000000${String(at).padStart(2, '0')}`, lines = [HEADER.join('\t'), ...cases.map(([cells], at) => row(code(at), { nova: '1', ...cells }))];
  const found = said(indexFiles(await readExport(pieces(lines.join('\n'), 90)), '2026-12-27'));
  for (const [at, [cells, held, made]] of cases.entries()) assert.equal(found[code(at)][2], `-1-${held}${made}`, JSON.stringify(cells));
});

test('leaves out what is not a barcode, and the numbers that a shop gives itself', () => {
  assert.equal(ean13('3000000000014'), '3000000000014');
  assert.equal(ean13('30000014'), '0000030000014');
  for (const code of ['', '12', '300000000001', '03000000000014', 'abcdefgh', '2000000000015', '0200000000011', '0400000000011', '20000011', '02000001']) assert.equal(ean13(code), null, code);
});

test('refuses an export that changed or is cut short', async () => {
  await assert.rejects(readExport(pieces(EXPORT.replace('nova_group', 'nova'), 50)), /no column nova_group/);
  // As many products of each kind as the real export had, for a hundred of them.
  const sound = (change = {}) => {
    const { count = 100, categories = 97, nutriscore = 72, nova = 54, environment = 68, sugar = 83, salt = 80, fat = 83, additives = 54, analysis = 48, ...rest } = change;
    const products = new Map(Array.from({ length: count }, (_, i) => [String(i), { categories: i < categories ? 1 : 0, labels: 0, grades: (i < nutriscore ? 'a' : '-') + (i < nova ? '1' : '-') + (i < environment ? 'a' : '-') + [sugar, salt, fat, additives].map(held => (i < held ? '1' : '-')).join('') + (i < analysis ? '-v' : '--') }]));
    return { products, lists: [[], [0]], rows: 900, broken: 3, ...rest };
  };
  const least = { rows: 800, products: 80, categories: 0.85, nutriscore: 0.5, nova: 0.4, environment: 0.4, sugar: 0.6, salt: 0.6, fat: 0.6, additives: 0.35, analysis: 0.3 };
  for (const published of [undefined, null, {}, { products: 'many' }, { products: 105 }]) refuse(sound(), published, least);
  for (const change of [{ rows: 799 }, { count: 79 }, { broken: 10 }, { categories: 80 }, { nutriscore: 0 }, { nova: 0 }, { environment: 0 }, { sugar: 0 }, { salt: 0 }, { fat: 0 }, { additives: 0 }, { analysis: 0 }]) assert.throws(() => refuse(sound(change), null, least), /Export refused/, JSON.stringify(change));
  assert.throws(() => refuse(sound(), { products: 120 }, least), /120 before/);
  // The real threshold: the export of December 2026 cut at four million products still held 555,104 to keep.
  refuse({ ...sound(), rows: 4_986_676 }, null, { ...LEAST, products: 80 });
  assert.throws(() => refuse({ ...sound(), rows: 4_000_000 }, null, { ...LEAST, products: 80 }), /Export refused/);
});

test('the floors stay close under what the real export holds', () => {
  // The export of 27 December 2026. A floor above would refuse it; one far below would let a damaged export through.
  const real = { rows: 4_986_676, products: 588_139, categories: 0.97, nutriscore: 0.72, nova: 0.54, environment: 0.68, sugar: 0.833, salt: 0.805, fat: 0.835, additives: 0.543, analysis: 0.485 };
  assert.deepEqual(Object.keys(LEAST).sort(), Object.keys(real).sort());
  for (const [name, value] of Object.entries(real)) {
    assert.ok(LEAST[name] <= value, `${name}: the real export would be refused`);
    assert.ok(LEAST[name] >= value * (value > 1 ? 0.8 : 0.55), `${name}: the floor is far below what the export holds`);
  }
});

test('is due when there is no index, after 30 days, in another shape, or without a column of today', () => {
  const now = Date.parse('2026-12-27T12:00:00Z'), signs = SIGNS.join('');
  assert.equal(due({ v: FORMAT, signs, built: '2026-12-27' }, now), false);
  assert.equal(due({ v: FORMAT, signs, built: '2026-11-28' }, now), false);
  for (const published of [null, {}, [], 'x', { v: FORMAT, signs }, { v: FORMAT, signs, built: 'soon' }, { v: FORMAT, signs, built: '2026-11-27' }, { v: FORMAT + 1, signs, built: '2026-12-27' },
    { v: FORMAT, built: '2026-12-27' }, { v: FORMAT, signs: 'sng', built: '2026-12-27' }]) assert.equal(due(published, now), true, JSON.stringify(published));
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
    // The published index is given to the check: what it held is in what the refusal says.
    writeFileSync(join(root, 'published.json'), JSON.stringify({ v: FORMAT, built: '2026-12-27', products: 120 }));
    const against = run('build', join(root, 'export.csv.gz'), join(root, 'out'), join(root, 'published.json'));
    assert.equal(against.status, 1);
    assert.match(against.stderr, /3 kept \(120 before\)/);
    assert.match(run('build', join(root, 'export.csv.gz'), join(root, 'out')).stderr, /3 kept \(0 before\)/);
    rmSync(join(root, 'published.json'));
    assert.deepEqual(readdirSync(root).sort(), ['cut.csv.gz', 'export.csv.gz']);
    writeFileSync(join(root, 'index.json'), 'damaged');
    for (const name of ['index.json', 'none.json']) assert.equal(run('due', join(root, name)).stdout, 'true\n');
    writeFileSync(join(root, 'index.json'), JSON.stringify({ v: FORMAT, signs: SIGNS.join(''), built: new Date().toISOString().slice(0, 10) }));
    assert.equal(execFileSync(process.execPath, ['scripts/off-index.mjs', 'due', join(root, 'index.json')], { encoding: 'utf8' }), 'false\n');
    assert.equal(run('format').stdout, `${FORMAT}\n`);
    assert.equal(run('build').status, 1);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
