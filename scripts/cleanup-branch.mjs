import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

export function cleanupBranch({ branch, sha, remote }) {
  if (['main', 'dev'].includes(branch)) return 'permanent_branch';
  if (!branch || !/^[a-f0-9]{40}$/.test(sha) || !remote) throw new Error('Branch, expected SHA and remote are required.');
  const ref = `refs/heads/${branch}`;
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  git('check-ref-format', ref);
  const tip = () => git('ls-remote', '--refs', '--', remote, ref).split('\t')[0];
  const before = tip();
  if (!before) return 'already_deleted';
  if (before !== sha) return 'new_commits_preserved';
  try {
    // The server checks the expected SHA atomically, including a push racing with this job.
    git('push', `--force-with-lease=${ref}:${sha}`, '--', remote, `:${ref}`);
    return 'deleted';
  } catch (error) {
    const after = tip();
    if (!after) return 'already_deleted';
    if (after !== sha) return 'new_commits_preserved';
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const { values } = parseArgs({ options: { branch: { type: 'string' }, sha: { type: 'string' }, remote: { type: 'string' } } });
    console.log(cleanupBranch(values));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
