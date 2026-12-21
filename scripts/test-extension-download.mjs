import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { TEST_PACKAGE } from '../public/app/tester-package.js';

test('the no-JS download points to the exact package used by the connection test', () => {
  const html = readFileSync(new URL('../public/tester-extension.html', import.meta.url), 'utf8');
  const link = html.match(/<a\b[^>]*id="download-extension"[^>]*>/)?.[0];
  assert.ok(link, 'The download must work without JavaScript');
  assert.equal(link.match(/href="([^"]+)"/)?.[1], TEST_PACKAGE.download_url);
  assert.equal(link.match(/download="([^"]+)"/)?.[1], TEST_PACKAGE.filename);
  const url = new URL(TEST_PACKAGE.download_url);
  assert.equal(url.origin, 'https://github.com');
  assert.equal(url.pathname, `/sinikebe/price-checker-v3/releases/download/extension-test-${TEST_PACKAGE.version}-shared-${TEST_PACKAGE.revision.slice(0, 12)}/${TEST_PACKAGE.filename}`);
  assert.equal(TEST_PACKAGE.origins.length, 2);
  for (const origin of TEST_PACKAGE.origins) assert.ok(html.includes(`href="${origin}/tester-extension"`));
  assert.equal(url.search, '');
  assert.equal(url.hash, '');
  assert.match(TEST_PACKAGE.sha256, /^[a-f0-9]{64}$/);
  assert.ok(Number.isSafeInteger(TEST_PACKAGE.bytes) && TEST_PACKAGE.bytes > 0);
});
