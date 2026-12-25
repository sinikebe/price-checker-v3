import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { awaitRecordedVersion, buildSite } from './build-site.mjs';
import { writeManifest } from './sw-manifest.mjs';

const sha = 'a'.repeat(40);
const status = (version = '0.0.2') => ({ context: 'price-checker/version', state: 'success', description: `Version ${version}` });
const response = data => ({ ok: true, json: async () => data });

test('build waits for the exact commit version, including unchanged versions', async () => {
  let calls = 0, waits = 0;
  const version = await awaitRecordedVersion(sha, {
    request: async url => {
      assert.match(url, new RegExp(`/commits/${sha}/statuses`));
      calls++;
      return response(calls === 1 ? [{ context: 'other', state: 'success' }] : [status('0.0.1')]);
    },
    pause: async () => { waits++; },
  });
  assert.equal(version, '0.0.1');
  assert.equal(waits, 1);
});

test('missing, failed, malformed or rate-limited tracking never invents a deployed version', async () => {
  await assert.rejects(awaitRecordedVersion(sha, { request: async () => response([]), attempts: 1 }), /not finished/);
  await assert.rejects(awaitRecordedVersion(sha, { request: async () => response([{ ...status(), state: 'failure' }]) }), /tracking failed/);
  await assert.rejects(awaitRecordedVersion(sha, { request: async () => response([status('no-version')]) }), /Invalid recorded/);
  let waits = 0;
  await assert.rejects(awaitRecordedVersion(sha, { request: async () => ({ ok: false, status: 403 }), pause: async () => { waits++; }, attempts: 3 }), /HTTP 403/);
  await assert.rejects(awaitRecordedVersion(sha, { request: async () => { throw new Error('timed out'); }, pause: async () => { waits++; }, attempts: 3 }), /status: timed out/);
  await assert.rejects(awaitRecordedVersion(sha, { request: async () => response({ message: 'odd' }), attempts: 1 }), /unexpected answer/);
  assert.equal(waits, 4);
});

test('one refused or lost answer does not stop the build', async () => {
  const answers = [() => ({ ok: false, status: 403 }), () => { throw new Error('timed out'); }, () => response([]), () => response([status('0.0.3')])];
  let waits = 0;
  assert.equal(await awaitRecordedVersion(sha, { request: async () => answers.shift()(), pause: async () => { waits++; } }), '0.0.3');
  assert.equal(waits, 3);
});

test('both pages get the same static footer and offline version; rebuilds preserve sources', async t => {
  const root = mkdtempSync(join(tmpdir(), 'pc-site-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const source = join(root, 'public'), output = join(root, 'out'), footer = join(root, 'footer.html');
  mkdirSync(source);
  writeFileSync(footer, '<footer>Version {{VERSION}} <a href="/nouveautes">Nouveautés</a></footer>');
  const html = '<main>Bonjour</main><!-- site-footer -->';
  for (const page of ['index.html', 'nouveautes.html']) writeFileSync(join(source, page), html);
  writeFileSync(join(source, '_headers'), '/preview\n X-Robots-Tag: noindex');
  buildSite(source, output, footer, '0.0.2-b3');
  const firstManifest = await writeManifest(output);
  assert.ok(firstManifest.files.includes('/nouveautes'));
  for (const page of ['index.html', 'nouveautes.html']) {
    assert.match(readFileSync(join(output, page), 'utf8'), /<footer>Version 0\.0\.2-b3/);
    assert.equal(readFileSync(join(source, page), 'utf8'), html);
  }
  assert.equal(readFileSync(join(output, '_headers'), 'utf8'), readFileSync(join(source, '_headers'), 'utf8'));
  writeFileSync(join(output, 'obsolete.txt'), 'old');
  buildSite(source, output, footer, '0.0.3');
  const secondManifest = await writeManifest(output);
  assert.notEqual(firstManifest.version, secondManifest.version, 'a version-only change must update the offline copy');
  assert.equal(existsSync(join(output, 'obsolete.txt')), false);
  assert.match(readFileSync(join(output, 'index.html'), 'utf8'), /Version 0\.0\.3/);
  assert.throws(() => buildSite(source, output, footer, '<script>'), /Invalid display/);
  assert.throws(() => buildSite(source, source, footer, '0.0.3'), /separate/);
  assert.throws(() => buildSite(source, root, footer, '0.0.3'), /separate/);
  assert.throws(() => buildSite(source, join(source, 'nested'), footer, '0.0.3'), /separate/);
  writeFileSync(join(source, 'missing.html'), '<main>Missing footer</main>');
  assert.throws(() => buildSite(source, output, footer, '0.0.3'), /footer slot/);
});
