import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { TEST_PACKAGE } from '../public/app/tester-package.js';
import { assertApproval, assertPackage, needed, notes, readPackage, testedRun } from './publish-extension.mjs';

const zip = Buffer.from('a package'), filename = 'price-checker-extension-1.2.3-chromium-shared-aaaaaaaaaaaa.zip';
const details = { version: '1.2.3', revision: 'a'.repeat(40), origins: ['https://dev.example.invalid', 'https://example.invalid'], preview_domain: 'example.invalid', connector_id: 'basket_browser', filename, sha256: createHash('sha256').update(zip).digest('hex') };
const pack = { ...details, download_url: 'https://example.invalid/file.zip', bytes: zip.length };
const release = (tag, digest = `sha256:${pack.sha256}`) => ({ tag_name: tag, assets: [{ name: filename, digest }] });

test('a version is published once, and never with another file', () => {
  const tag = 'extension-test-1.2.3-shared-aaaaaaaaaaaa';
  assert.equal(needed(pack, []), true);
  assert.equal(needed(pack, [release('extension-test-1.2.30-shared-aaaaaaaaaaaa'), release('extension-test-1.2.2-shared-bbbbbbbbbbbb')]), true);
  assert.equal(needed(pack, [release(tag)]), false);
  assert.throws(() => needed(pack, [release(tag, 'sha256:other')]), /autre fichier/);
  assert.throws(() => needed(pack, [release('extension-test-1.2.3-shared-bbbbbbbbbbbb')]), /autre fichier/);
  assert.throws(() => needed(pack, [release(tag), release('extension-test-1.2.3-shared-bbbbbbbbbbbb')]), /autre fichier/);
});

test('nothing is published when nobody has to approve', () => {
  const protection_rules = [{ type: 'branch_policy' }, { type: 'required_reviewers', reviewers: [{ type: 'User' }] }];
  assertApproval({ protection_rules, deployment_branch_policy: { protected_branches: false, custom_branch_policies: true } });
  for (const deployment_branch_policy of [undefined, null, { protected_branches: true, custom_branch_policies: false }]) assert.throws(() => assertApproval({ protection_rules, deployment_branch_policy }), /branche dev/);
  for (const environment of [{}, { protection_rules: [] }, { protection_rules: [{ type: 'branch_policy' }] }, { protection_rules: [{ type: 'required_reviewers', reviewers: [] }] }]) assert.throws(() => assertApproval(environment), /approbation/);
});

test('the announced values are read, never run', () => {
  const source = readFileSync(new URL('../public/app/tester-package.js', import.meta.url), 'utf8');
  assert.deepEqual(readPackage(source), { ...TEST_PACKAGE });
  for (const changed of [`${source}console.log(1);`, `import './x.js';\n${source}`, source.replace('"version"', '...run(), "version"'), source.replace(/"0[.\d]+"/, 'process.version')]) assert.throws(() => readPackage(changed));
});

test('the package comes from the last push, once all its checks have passed', () => {
  const ok = { id: 7, status: 'completed', conclusion: 'success' };
  assert.equal(testedRun([ok], [ok, { ...ok, id: 8 }]), 7);
  assert.throws(() => testedRun([], []), /Aucun test/);
  assert.throws(() => testedRun([{ ...ok, conclusion: 'failure' }], []), /échoué/);
  assert.throws(() => testedRun([{ ...ok, status: 'in_progress', conclusion: null }], []), /pas terminés/);
  assert.throws(() => testedRun([ok], [ok, { ...ok, id: 8, conclusion: 'failure' }]), /échoué/);
});

test('only the announced package is accepted', t => {
  const root = mkdtempSync(join(tmpdir(), 'pc-package-')); t.after(() => rmSync(root, { recursive: true, force: true }));
  const description = join(root, filename.replace('.zip', '.json')), write = (data, bytes = zip) => { writeFileSync(description, JSON.stringify({ schema: 2, ...data })); writeFileSync(join(root, filename), bytes); };
  write(details); assert.deepEqual(assertPackage(pack, root), [join(root, filename), description]);
  for (const change of [{ version: '1.2.4' }, { revision: 'b'.repeat(40) }, { origins: ['https://other.invalid'] }, { extra: 'x' }, { schema: 3 }]) { write({ ...details, ...change }); assert.throws(() => assertPackage(pack, root), /celui annoncé/); }
  write(details, Buffer.from('b package')); assert.throws(() => assertPackage(pack, root), /empreinte/);
  write(details); writeFileSync(join(root, 'more.txt'), 'x'); assert.throws(() => assertPackage(pack, root), /fichiers différents/);
});

test('the notes carry the fingerprint, and the workflow keeps its locks', () => {
  assert.ok(notes(pack).includes(pack.sha256));
  const workflow = readFileSync(new URL('../.github/workflows/extension.yml', import.meta.url), 'utf8'), [before, after] = workflow.split('\n  publish:\n');
  assert.match(after, /\n {4}environment: extension\n/);
  assert.match(after, /^ {4}needs: check\n {4}if: needs\.check\.outputs\.needed == .true.\n/);
  assert.ok(!/secrets\.|contents: write/.test(before));
  assert.match(before, /\n {2}push:\n {4}branches: \[dev\]\n/);
  assert.ok(!/pull_request|workflow_dispatch/.test(workflow));
  assert.ok(!/['"]--target/.test(readFileSync(new URL('./publish-extension.mjs', import.meta.url), 'utf8')));
});
