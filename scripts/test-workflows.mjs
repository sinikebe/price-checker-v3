import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

const DIRECTORY = '.github/workflows';

/** The lines of a workflow that YAML refuses: a text without quotes that holds a colon and a space, outside a block.
 * GitHub only says so once the file is merged, for a workflow that does not run on pull requests. */
function refused(text) {
  const lines = [];
  let block = -1;
  for (const [at, line] of text.split('\n').entries()) {
    const indent = line.search(/\S/);
    if (indent < 0 || (block >= 0 && indent > block)) continue;
    block = -1;
    const [, dash, value] = /^\s*(- )?[\w-]+:\s+(.*)$/.exec(line) ?? [];
    if (value === undefined) continue;
    if (/^[|>]/.test(value)) block = indent + (dash?.length ?? 0);
    else if (!/^['"[{#]/.test(value) && /:\s/.test(value.replace(/\s#.*$/, ''))) lines.push(at + 1);
  }
  return lines;
}

test('GitHub can read every workflow', () => {
  for (const file of readdirSync(DIRECTORY)) assert.deepEqual(refused(readFileSync(join(DIRECTORY, file), 'utf8')), [], file);
});

test('finds a text that needs quotes, and leaves blocks, quotes and comments alone', () => {
  assert.deepEqual(refused('steps:\n  - name: one\n    run: echo "a : b"\n  - run: echo a: b\n'), [3, 4]);
  assert.deepEqual(refused('steps:\n  - run: |\n      echo "a : b"\n    name: \'a: b\' # why: because\n  - uses: x@v4 # note: this\n    if: a == \'b\'\n'), []);
});
