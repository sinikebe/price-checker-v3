import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { affectsProduct, nextVersion, parseVersion, recordVersion, showVersion, taggedVersion } from './version.mjs';
import { siteVersion, verifyRecordedVersion } from './build-site.mjs';

test('dev increments patch, main increments minor, major is explicit on main', () => {
  assert.equal(nextVersion('0.2.8', 'dev', ['src/index.ts']), '0.2.9');
  assert.equal(nextVersion('0.2.9', 'main', ['public/index.html']), '0.3.0');
  assert.equal(nextVersion('0.3.2', 'main', [], ['version:major']), '1.0.0');
  assert.throws(() => nextVersion('0.3.2', 'dev', [], ['version:major']));
  assert.throws(() => nextVersion('0.3.2', 'feature', ['src/index.ts']));
  for (const invalid of ['01.0.0', '1.2', '1.2.3-beta', '1.2.-1']) assert.throws(() => parseVersion(invalid));
});

test('docs/tests do not release; delivered files and dependencies do, including deletions', () => {
  for (const path of ['README.md', 'AGENTS.md', 'docs/plan.md', 'test/health.test.ts', '.github/workflows/ci.yml', 'scripts/test-version.mjs']) assert.equal(affectsProduct(path), false, path);
  for (const path of ['public/readme.md', 'public/style.css', 'src/old.ts', 'package-lock.json', 'wrangler.jsonc']) assert.equal(affectsProduct(path), true, path);
  assert.equal(nextVersion('0.1.1', 'dev', ['test/health.test.ts']), null);
  assert.equal(nextVersion('0.1.1', 'dev', [], ['version:force']), '0.1.2');
  assert.equal(nextVersion('0.1.1', 'dev', ['src/index.ts'], ['version:skip', 'version:force']), null);
});

test('Git history records actual commits, handles retries and rejects stale events', async t => {
  const previous = process.cwd(), root = mkdtempSync(join(tmpdir(), 'pc-version-'));
  t.after(() => { process.chdir(previous); rmSync(root, { recursive: true, force: true }); });
  process.chdir(root);
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'dev');
  git('config', 'user.name', 'Version test'); git('config', 'user.email', 'test@example.invalid');
  let count = 0;
  function commit() {
    writeFileSync('example.txt', String(count++)); git('add', 'example.txt'); git('commit', '-qm', 'test');
    return git('rev-parse', 'HEAD');
  }
  function event(sha, branch = 'dev', labels = []) {
    return { pull_request: { merged: true, merge_commit_sha: sha, base: { ref: branch }, labels: labels.map(name => ({ name })) } };
  }
  const first = commit();
  assert.throws(() => recordVersion({ pull_request: { merged: false } }, ['src/index.ts']), /merged pull request/);
  assert.equal(showVersion('dev'), '0.0.0');
  const old = event(first);
  assert.equal(recordVersion(old, ['src/index.ts']).version, '0.0.1');
  assert.equal(recordVersion(old, ['src/index.ts']).tag, '');
  assert.equal(taggedVersion('dev', first), '0.0.1');
  assert.equal(taggedVersion('main', first), '', 'a dev tag does not name a main release');
  assert.throws(() => taggedVersion('dev', 'HEAD'), /Invalid commit/);
  const missed = commit();
  assert.equal(taggedVersion('dev', missed), '', 'a commit without its own tag has to be asked for');
  const latest = commit();
  assert.equal(recordVersion(event(latest), ['public/index.html']).version, '0.0.2');
  git('checkout', '-q', missed);
  assert.throws(() => recordVersion(event(missed), ['src/index.ts']), /newer merge/);
  git('checkout', '-q', first);
  assert.equal(recordVersion(old, ['src/index.ts']).version, '0.0.1');
  assert.equal(showVersion('dev'), '0.0.1', 'a future tag must not change an old checkout');
  assert.doesNotThrow(() => verifyRecordedVersion('0.0.1', first, 'dev'));
  assert.throws(() => verifyRecordedVersion('0.0.2', first, 'dev'), /does not match/);
  assert.equal(showVersion('main'), '0.0.0', 'a dev tag must not become a main release');
  git('checkout', '-q', 'dev');
  const stable = commit();
  assert.equal(recordVersion(event(stable, 'main'), ['src/index.ts']).version, '0.1.0');
  assert.equal(showVersion('main'), '0.1.0');
  assert.equal(showVersion('main', first), '0.0.0', 'a main tag on a descendant is not deployed in an older commit');
  const doc = commit();
  assert.equal(recordVersion(event(doc), ['README.md']).tag, '');
  git('checkout', '-qb', 'feature'); commit();
  assert.equal(showVersion('feature'), '0.1.0-b1');
  assert.throws(() => recordVersion(event(first), ['src/index.ts']), /exact merged commit/);
  git('checkout', '--detach', '-q');
  const saved = {};
  for (const key of ['WORKERS_CI', 'WORKERS_CI_BRANCH', 'WORKERS_CI_COMMIT_SHA', 'GITHUB_HEAD_REF']) {
    saved[key] = process.env[key]; delete process.env[key];
  }
  try {
    process.env.GITHUB_HEAD_REF = 'feature';
    assert.equal(await siteVersion(), '0.1.0-b1', 'GitHub PR checks use a detached checkout');
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});

test('the workflow CLI accounts for renamed files and refuses incomplete pagination', t => {
  const previous = process.cwd(), root = mkdtempSync(join(tmpdir(), 'pc-version-cli-'));
  t.after(() => { process.chdir(previous); rmSync(root, { recursive: true, force: true }); });
  process.chdir(root);
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'dev'); git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.invalid');
  writeFileSync('file.txt', 'test'); git('add', 'file.txt'); git('commit', '-qm', 'test');
  const event = { pull_request: { merged: true, merge_commit_sha: git('rev-parse', 'HEAD'), base: { ref: 'dev' }, changed_files: 2, labels: [] } };
  writeFileSync('event.json', JSON.stringify(event));
  writeFileSync('files.json', JSON.stringify([[{ filename: 'docs/old.md', previous_filename: 'public/old.md' }]]));
  const args = [fileURLToPath(new URL('./version.mjs', import.meta.url)), 'record', '--event', 'event.json', '--files', 'files.json', '--output', 'result.txt'];
  assert.throws(() => execFileSync(process.execPath, args, { stdio: 'pipe' }), /Incomplete PR file list/);
  assert.equal(git('tag', '--list'), '');
  event.pull_request.changed_files = 1; writeFileSync('event.json', JSON.stringify(event));
  assert.equal(JSON.parse(execFileSync(process.execPath, args, { encoding: 'utf8' })).tag, 'suivi-version/0.0.1');
  assert.equal(JSON.parse(execFileSync(process.execPath, args, { encoding: 'utf8' })).tag, '');
});
