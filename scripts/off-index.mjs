/* The index of Open Food Facts that the site looks products up in: what the open export says of the products sold in France, in a
 * few static files. Made by .github/workflows/off-index.yml, described in docs/open-food-facts.md.
 *   node scripts/off-index.mjs build <export: https address or .csv.gz file> <output directory> [<index.json of the published index>]
 *   node scripts/off-index.mjs due <index.json of the published index, or a file that does not exist>
 *   node scripts/off-index.mjs format */
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { pathToFileURL } from 'node:url';
import { createGunzip } from 'node:zlib';
import { HELD, MADE_OF, OFF_FORMAT, gramsSign } from '../public/app/off-format.js';

/** The shape of the files, also in the names under which they are published: the site of dev and the one of main may each read their own.
 * Raising it makes a new index at the next merge. One number for this script, the build of the site and its pages. */
export const FORMAT = OFF_FORMAT;
/** Few enough files to fetch, each small enough not to hold up a phone while it is read. */
const PARTS = 16;
const DAYS = 30;
const COLUMNS = ['code', 'countries_tags', 'categories_tags', 'labels_tags', 'nutriscore_grade', 'nova_group', 'environmental_score_grade',
  'sugars_100g', 'salt_100g', 'fat_100g', 'additives_n', 'ingredients_analysis_tags'];
/** The columns of a part with one character a product, in the order that `readExport` writes them. They are named in index.json: a published
 * index that lacks some is made again, and a page that finds one missing knows nothing of it, so the format stays the same. */
const SIGNS = ['s', 'n', 'g', HELD.sugar.column, HELD.salt.column, HELD.fat.column, MADE_OF.additives, MADE_OF.palm, MADE_OF.diet];
/** The labels that someone chooses a product on. */
const LABELS = new Set(['en:organic', 'fr:label-rouge', 'en:pdo', 'en:pgi', 'en:fair-trade', 'en:vegetarian', 'en:vegan', 'en:no-gluten', 'en:no-lactose', 'en:made-in-france', 'en:msc', 'en:free-range']);
/** What the analysis of its ingredients says of a product: whether it has palm oil, and who may eat it. What may be is a yes for palm oil, and
 * says nothing of a diet. @param {string[]} tags */
function analysed(tags) {
  const has = name => tags.includes(`en:${name}`);
  return (has('palm-oil') || has('may-contain-palm-oil') ? 'y' : has('palm-oil-free') ? 'n' : '-') + (has('vegan') ? 'v' : has('non-vegetarian') ? 'n' : has('vegetarian') ? (has('non-vegan') ? 'g' : 'm') : '-');
}
/** One character a grade. */
const ENVIRONMENT = { 'a-plus': 'A', a: 'a', b: 'b', c: 'c', d: 'd', e: 'e', f: 'f' };
/** What a sound export holds at the very least, and the least share of the products kept that has each thing. In December 2026:
 * 4,986,676 products, 588,139 of them kept, 97 % with a category, 72 % a Nutri-Score, 54 % a NOVA group, 68 % an environmental score.
 * In January 2027: sugar and fat 83 %, salt 80 %, additives 54 %, and 48 % something that the analysis of the ingredients says. */
export const LEAST = { rows: 4_500_000, products: 500_000, categories: 0.85, nutriscore: 0.5, nova: 0.4, environment: 0.4, sugar: 0.6, salt: 0.6, fat: 0.6, additives: 0.35, analysis: 0.3 };
const LICENCE = `Index tiré d’Open Food Facts (https://world.openfoodfacts.org), © ses contributeurs.
Base de données sous licence ODbL 1.0 : https://opendatacommons.org/licenses/odbl/1-0/
Contenu sous licence DbCL 1.0 : https://opendatacommons.org/licenses/dbcl/1-0/

Extrait des produits vendus en France, fabriqué par scripts/off-index.mjs dans
https://github.com/sinikebe/price-checker-v3 et diffusé sous la même licence ODbL 1.0.
`;

/** A code with 13 digits, or null for what is not an EAN or is a number that a shop gives itself. @param {string} code */
export function ean13(code) {
  if (!/^(?:\d{8}|\d{13})$/.test(code)) return null;
  if (code.length === 8 ? /^[02]/.test(code) : /^(?:02|04|2)/.test(code)) return null;
  return code.padStart(13, '0');
}

/** Gives each distinct text a number, in the order they come. */
function numbered() {
  /** @type {Map<string, number>} */
  const known = new Map();
  return { names: () => [...known.keys()], of: name => { let id = known.get(name); if (id === undefined) known.set(name, id = known.size); return id; } };
}

/** Reads the export line by line. Only the cells of use become texts: the whole does not fit in memory.
 * @param {AsyncIterable<Buffer>} chunks Of the unpacked export. */
export async function readExport(chunks) {
  /** @type {Map<string, {categories: number, labels: number, grades: string}>} */
  const products = new Map();
  const tags = numbered(), lists = numbered();
  /** @type {number[] | null} */
  let at = null;
  let width = 0, rows = 0, broken = 0;
  const list = names => lists.of(names.map(tags.of).join(','));
  /** @param {Buffer} line */
  const read = line => {
    const ends = [];
    for (let tab = line.indexOf(9); tab >= 0; tab = line.indexOf(9, tab + 1)) ends.push(tab);
    ends.push(line.length);
    /** @param {number} column */
    const cell = column => line.toString('utf8', column ? ends[column - 1] + 1 : 0, ends[column]);
    if (!at) {
      const names = ends.map((_, column) => cell(column).trim());
      at = COLUMNS.map(name => names.indexOf(name));
      const missing = COLUMNS.filter((_, i) => at[i] < 0);
      if (missing.length) throw new Error(`The export has no column ${missing.join(', ')}`);
      width = names.length;
      return;
    }
    rows++;
    if (ends.length !== width) { broken++; return; }
    const [code, countries, categories, labels, nutriscore, nova, environment, sugar, salt, fat, additives, analysis] = at;
    if (!cell(countries).split(',').includes('en:france')) return;
    const ean = ean13(cell(code));
    if (!ean) return;
    const own = cell(categories).split(',').filter(Boolean), score = cell(nutriscore), group = cell(nova);
    const grades = (/^[a-e]$/.test(score) ? score : '-') + (/^[1-4]$/.test(group) ? group : '-') + (ENVIRONMENT[cell(environment)] ?? '-');
    /** @param {number} column @param {readonly number[]} steps */
    const grams = (column, steps) => { const text = cell(column); return text ? gramsSign(Number(text), steps) : '-'; };
    const count = cell(additives), made = grams(sugar, HELD.sugar.steps) + grams(salt, HELD.salt.steps) + grams(fat, HELD.fat.steps)
      + (/^\d+$/.test(count) ? String(Math.min(9, Number(count))) : '-') + analysed(cell(analysis).split(','));
    // Neither a category nor a score: nothing to look it up for.
    if (!own.length && grades.startsWith('--')) return;
    products.set(ean, { categories: list(own), labels: list(cell(labels).split(',').filter(tag => LABELS.has(tag))), grades: grades + made });
  };
  /** @type {Buffer[]} The start of a line whose end is in the next chunk. */
  let started = [];
  for await (const chunk of chunks) {
    let from = 0;
    for (let end = chunk.indexOf(10); end >= 0; end = chunk.indexOf(10, from)) {
      const rest = chunk.subarray(from, end);
      read(started.length ? Buffer.concat([...started, rest]) : rest);
      started = [];
      from = end + 1;
    }
    if (from < chunk.length) started.push(Buffer.from(chunk.subarray(from)));
  }
  if (started.length) read(Buffer.concat(started));
  return { products, tags: tags.names(), lists: lists.names().map(ids => (ids ? ids.split(',').map(Number) : [])), rows, broken };
}

/** An export that is cut short, or that lost one of the things we read in it, must not replace a sound index.
 * @param {Pick<Awaited<ReturnType<typeof readExport>>, 'products' | 'lists' | 'rows' | 'broken'>} read
 * @param {unknown} [published] The index.json of the index it would replace: the number of products hardly changes in a month. */
export function refuse({ products, lists, rows, broken }, published, least = LEAST) {
  const former = Number(/** @type {{products?: unknown} | null | undefined} */ (published)?.products) || 0;
  const columns = ['nutriscore', 'nova', 'environment', 'sugar', 'salt', 'fat', 'additives'], said = Object.fromEntries(['categories', ...columns, 'analysis'].map(name => [name, 0]));
  for (const { categories, grades } of products.values()) {
    if (lists[categories].length) said.categories++;
    columns.forEach((name, at) => { if (grades[at] !== '-') said[name]++; });
    if (grades.slice(columns.length) !== '--') said.analysis++;
  }
  const poor = Object.keys(said).filter(name => said[name] < products.size * least[name]);
  if (rows < least.rows || products.size < Math.max(least.products, former * 0.9) || broken > rows / 100 || poor.length)
    throw new Error(`Export refused: ${rows} products read, ${broken} unreadable, ${products.size} kept (${former} before)${poor.length ? `, too few with ${poor.join(', ')}` : ''}`);
}

/** The files of the index: products in the order of their codes, cut in equal parts. Each part stands on its own, one column for each
 * thing it says, with its tags and its lists of tags written once.
 * @param {Awaited<ReturnType<typeof readExport>>} read @param {string} built The day, as 2026-12-27.
 * @returns {Map<string, Buffer>} */
export function indexFiles({ products, tags, lists, rows }, built, parts = PARTS) {
  const sorted = [...products].sort(([a], [b]) => (a < b ? -1 : 1)), size = Math.ceil(sorted.length / parts) || 1;
  /** @type {Map<string, Buffer>} */
  const out = new Map();
  const files = [];
  for (let start = 0; start < sorted.length; start += size) {
    const some = sorted.slice(start, start + size), tag = numbered(), list = numbered();
    const local = id => list.of(lists[id].map(one => tag.of(tags[one])).join(','));
    // The labels first: they have few lists, which get the short numbers, and most products have the same one.
    const l = some.map(([, { labels }]) => local(labels));
    let last = 0;
    const part = { v: FORMAT, e: some.map(([ean]) => { const more = Number(ean) - last; last = Number(ean); return more; }),
      c: some.map(([, { categories }]) => local(categories)), l,
      ...Object.fromEntries(SIGNS.map((name, sign) => [name, some.map(([, { grades }]) => grades[sign]).join('')])) };
    const bytes = Buffer.from(JSON.stringify({ ...part, tags: tag.names(), lists: list.names().map(ids => (ids ? ids.split(',').map(Number) : [])) }));
    // Named after what it holds: a part never changes, and a new index never mixes with the former one.
    const name = `${files.length}-${createHash('sha256').update(bytes).digest('hex').slice(0, 12)}.json`;
    out.set(`p/${name}`, bytes);
    files.push({ name, from: start ? some[0][0] : '0'.repeat(13), products: some.length, bytes: bytes.length });
  }
  out.set('index.json', Buffer.from(JSON.stringify({ v: FORMAT, built, source: 'https://world.openfoodfacts.org/data', license: 'https://opendatacommons.org/licenses/odbl/1-0/', rows, products: sorted.length, signs: SIGNS.join(''), files })));
  out.set('LICENCE.txt', Buffer.from(LICENCE));
  return out;
}

/** Whether to make the index again: there is none, it is old, it has another shape, or it lacks a column. @param {unknown} published Its index.json. */
export function due(published, now = Date.now()) {
  const { v, built, signs } = /** @type {{v?: unknown, built?: unknown, signs?: unknown}} */ (published ?? {}), day = Date.parse(String(built));
  return v !== FORMAT || signs !== SIGNS.join('') || Number.isNaN(day) || now - day >= DAYS * 86_400_000;
}

/** @param {string} from @returns {Promise<Readable>} */
async function open(from) {
  if (!from.startsWith('https://')) return createReadStream(from, { highWaterMark: 1 << 20 });
  const response = await fetch(from, { headers: { 'User-Agent': 'off-index-build/1.0' } });
  if (!response.ok || !response.body) throw new Error(`Cannot download the export: HTTP ${response.status}`);
  return Readable.fromWeb(/** @type {import('node:stream/web').ReadableStream} */ (response.body));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [command, from, output, former] = process.argv.slice(2);
  /** @param {string | undefined} file The index.json of the published index; null when there is none or when it is damaged. */
  const published = file => { try { return file && existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null; } catch { return null; } };
  try {
    if (command === 'format') console.log(FORMAT);
    else if (command === 'due' && from) console.log(due(published(from)));
    else if (command === 'build' && from && output) {
      let read;
      await pipeline(await open(from), createGunzip({ chunkSize: 1 << 20 }), async chunks => { read = await readExport(chunks); });
      refuse(read, published(former));
      const files = indexFiles(read, new Date().toISOString().slice(0, 10));
      mkdirSync(join(output, 'p'), { recursive: true });
      for (const [name, bytes] of files) writeFileSync(join(output, name), bytes);
      console.log(`${read.products.size} products kept out of ${read.rows}, ${read.broken} unreadable, ${files.size - 2} parts, ${(files.values().reduce((sum, bytes) => sum + bytes.length, 0) / 1e6).toFixed(1)} MB, ${Math.round(process.resourceUsage().maxRSS / 1024)} MB of memory`);
    } else throw new Error('Usage: off-index.mjs build <export> <output directory> [<index.json>] | due <index.json> | format');
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
