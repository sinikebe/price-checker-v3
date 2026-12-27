/* Puts the index of Open Food Facts records next to the site, in <site>/off/, so that pages look products up on the
 * device. The index is made elsewhere and published as one archive: see docs/open-food-facts.md.
 * The site is deployed without it rather than not at all: every failure here is said and the build goes on. */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { OFF_FORMAT } from '../public/app/off-format.js';

/** Where the archive is published, named after its format: a site takes the one it can read. A plain download: nothing
 * is asked of the GitHub API. */
export const OFF_ARCHIVE = `https://github.com/sinikebe/price-checker-v3/releases/download/donnees-off/off-index-${OFF_FORMAT}.tar.gz`;
/** Cloudflare serves no file above 25 MiB. */
const MAX_FILE = 25 * 1024 * 1024;
const MAX_ARCHIVE = 100 * 1024 * 1024;

/**
 * What the build was asked for: OFF_INDEX names an archive (address or file) or a directory that holds an index.
 * Without it, only a build on Cloudflare takes the published archive; `OFF_INDEX=` there takes none.
 * @param {NodeJS.ProcessEnv} env @returns {string} Empty when no index is wanted.
 */
export function offSource(env) {
  return env.OFF_INDEX ?? (env.WORKERS_CI ? OFF_ARCHIVE : '');
}

/** @param {string} url @returns {Promise<Buffer>} */
async function download(url, { request = fetch, pause = sleep, attempts = 7 } = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await request(url, { headers: { 'User-Agent': 'price-checker-build' }, signal: AbortSignal.timeout(60_000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length > MAX_ARCHIVE) throw new Error('archive too large');
      return bytes;
    } catch (error) {
      if (attempt >= attempts) throw error;
      // The archive is missing for a few seconds while a new one replaces it: the attempts cover about a minute.
      await pause(10_000);
    }
  }
}

/**
 * The files of a sound index, or an error that says what is wrong with it: its format, a part that is missing, too large
 * or not what its name says, or a file that the index does not name.
 * @param {string} directory @returns {string[]} Paths relative to it.
 */
export function checkOffIndex(directory) {
  /** @param {string} file */
  const plain = file => { const at = join(directory, file); return existsSync(at) && lstatSync(at).isFile() && statSync(at).size <= MAX_FILE; };
  if (!plain('index.json')) throw new Error('index.json is missing or too large');
  const index = JSON.parse(readFileSync(join(directory, 'index.json'), 'utf8'));
  if (index?.v !== OFF_FORMAT) throw new Error('unknown format');
  if (!Array.isArray(index.files) || !index.files.length) throw new Error('index.json names no part');
  const parts = new Set();
  for (const file of index.files) {
    const name = file?.name;
    if (typeof name !== 'string' || !/^\d+-[0-9a-f]{12}\.json$/.test(name) || parts.has(name)) throw new Error('index.json names a part wrongly');
    if (typeof file.from !== 'string' || !/^\d{13}$/.test(file.from)) throw new Error(`${name} has no first barcode`);
    if (!plain(`p/${name}`)) throw new Error(`${name} is missing or too large`);
    const hash = createHash('sha256').update(readFileSync(join(directory, 'p', name))).digest('hex');
    if (!name.endsWith(`-${hash.slice(0, 12)}.json`)) throw new Error(`${name} is not what its name says`);
    parts.add(name);
  }
  const licence = existsSync(join(directory, 'LICENCE.txt')) ? ['LICENCE.txt'] : [];
  if (licence.length && !plain('LICENCE.txt')) throw new Error('LICENCE.txt cannot be served');
  const others = [...readdirSync(directory).filter(name => !['index.json', 'p', ...licence].includes(name)), ...readdirSync(join(directory, 'p')).filter(name => !parts.has(name)).map(name => `p/${name}`)];
  if (others.length) throw new Error(`unexpected file: ${others[0]}`);
  return ['index.json', ...licence, ...[...parts].map(name => `p/${name}`)];
}

/**
 * @param {string} site The prepared site. @param {string} source An address or a file of the archive, a directory, or nothing.
 * @param {{request?: typeof fetch, pause?: (ms: number) => Promise<unknown>, attempts?: number, log?: (line: string) => void}} [options]
 * @returns {Promise<boolean>} Whether the site has the index.
 */
export async function addOffIndex(site, source, { log = console.log, ...network } = {}) {
  rmSync(join(site, 'off'), { recursive: true, force: true });
  if (!source) return false;
  const work = mkdtempSync(join(tmpdir(), 'pc-off-'));
  try {
    let directory = source;
    if (/^https?:\/\//.test(source) || !statSync(source).isDirectory()) {
      const archive = /^https?:\/\//.test(source) ? join(work, 'off-index.tar.gz') : source;
      if (archive !== source) writeFileSync(archive, await download(source, network));
      directory = join(work, 'index');
      mkdirSync(directory);
      execFileSync('tar', ['-xzf', archive, '-C', directory], { stdio: 'pipe' });
    }
    // Checked first, then copied file by file: nothing but what the index names reaches the site.
    const files = checkOffIndex(directory);
    mkdirSync(join(site, 'off', 'p'), { recursive: true });
    for (const file of files) copyFileSync(join(directory, file), join(site, 'off', file));
    log(`Open Food Facts index: ${files.length - 1 - Number(files.includes('LICENCE.txt'))} parts, built ${JSON.parse(readFileSync(join(site, 'off', 'index.json'), 'utf8')).built ?? 'at an unknown date'}`);
    return true;
  } catch (error) {
    rmSync(join(site, 'off'), { recursive: true, force: true });
    log(`WARNING: the site is prepared WITHOUT the Open Food Facts index (${source}): ${error instanceof Error ? error.message.split('\n')[0] : 'unknown error'}. Products will show no record until the next build.`);
    return false;
  } finally { rmSync(work, { recursive: true, force: true }); }
}
