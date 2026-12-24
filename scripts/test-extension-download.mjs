import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { TEST_PACKAGE } from '../public/app/tester-package.js';
import { addExtension } from './add-extension.mjs';

const site = fileURLToPath(new URL('../public', import.meta.url)), sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

test('the no-JS download is the exact package used by the connection test', () => {
  const html = readFileSync(join(site, 'tester-extension.html'), 'utf8'), zip = readFileSync(join(site, 'extension', TEST_PACKAGE.filename));
  const link = html.match(/<a\b[^>]*id="download-extension"[^>]*>/)?.[0];
  assert.ok(link, 'The download must work without JavaScript');
  assert.equal(link.match(/href="([^"]+)"/)?.[1], `/extension/${TEST_PACKAGE.filename}`);
  assert.equal(link.match(/download="([^"]+)"/)?.[1], TEST_PACKAGE.filename);
  assert.ok(html.includes(`Version ${TEST_PACKAGE.version} · ZIP de ${Math.round(zip.length / 1024)} Ko`));
  assert.equal(sha256(zip), TEST_PACKAGE.sha256);
  assert.equal(zip.length, TEST_PACKAGE.bytes);
  assert.equal(TEST_PACKAGE.filename, `price-checker-extension-${TEST_PACKAGE.version}-chromium-shared-${TEST_PACKAGE.revision.slice(0, 12)}.zip`);
  assert.equal(TEST_PACKAGE.origins.length, 2);
  for (const origin of TEST_PACKAGE.origins) assert.ok(html.includes(`href="${origin}/tester-extension"`));
  // Only installable packages, one per version.
  const versions = readdirSync(join(site, 'extension')).map(name => name.match(/^price-checker-extension-(\d+\.\d+\.\d+)-chromium-shared-[a-f0-9]{12}\.zip$/)?.[1]);
  assert.ok(!versions.includes(undefined) && new Set(versions).size === versions.length);
});

test('a tested package takes its place on the site, and nothing else does', t => {
  const root = mkdtempSync(join(tmpdir(), 'pc-extension-')), from = join(root, 'from'), to = join(root, 'public');
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(to, 'app'), { recursive: true }); cpSync(join(site, 'extension'), join(to, 'extension'), { recursive: true }); cpSync(join(site, 'tester-extension.html'), join(to, 'tester-extension.html'));
  const give = (version, zip, change = {}) => {
    const revision = sha256(zip).slice(0, 40), filename = `price-checker-extension-${version}-chromium-shared-${revision.slice(0, 12)}.zip`;
    rmSync(from, { recursive: true, force: true }); mkdirSync(from);
    writeFileSync(join(from, filename), zip); writeFileSync(join(from, filename.replace('.zip', '.json')), JSON.stringify({ schema: 2, version, revision, filename, sha256: sha256(zip), ...change }));
    return filename;
  };
  const first = Buffer.alloc(204800, 'a'), filename = give('99.0.0', first);
  assert.equal(addExtension(from, to), '99.0.0');
  assert.equal(addExtension(from, to), '99.0.0');
  const html = readFileSync(join(to, 'tester-extension.html'), 'utf8');
  assert.ok(html.includes(`href="/extension/${filename}" download="${filename}"`) && html.includes('Version 99.0.0 · ZIP de 200 Ko'));
  assert.ok(readFileSync(join(to, 'app/tester-package.js'), 'utf8').includes(`"sha256": "${sha256(first)}"`));
  // The version offered before stays on the site.
  assert.deepEqual(readdirSync(join(to, 'extension')).sort(), [...readdirSync(join(site, 'extension')), filename].sort());
  give('99.0.0', Buffer.from('b')); assert.throws(() => addExtension(from, to), /needs a new number/);
  give('99.0.1', first, { sha256: '0'.repeat(64) }); assert.throws(() => addExtension(from, to), /does not match/);
  give('99.0.1', first, { schema: 1 }); assert.throws(() => addExtension(from, to), /not the shared package/);
  give('99.0.1', first); writeFileSync(join(from, 'more.txt'), ''); assert.throws(() => addExtension(from, to), /nothing else/);
  assert.ok(!readdirSync(join(to, 'extension')).some(name => name.includes('99.0.1')));
});
