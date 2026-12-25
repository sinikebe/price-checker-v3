import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const PREFIX = 'suivi-version/';
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const compare = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
export function parseVersion(text) {
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(text)) throw new Error(`Invalid version: ${text}`);
  const parts = text.split('.').map(Number);
  if (!parts.every(Number.isSafeInteger)) throw new Error('Version number too large');
  return parts;
}
function versions(...filters) {
  return git('tag', '--list', ...filters, `${PREFIX}*`).split('\n').filter(Boolean)
    .map(tag => ({ tag, parts: parseVersion(tag.slice(PREFIX.length)) }))
    .sort((a, b) => compare(a.parts, b.parts));
}
function history() {
  if (git('rev-parse', '--is-shallow-repository') === 'true') throw new Error('Fetch the complete Git history and tags first.');
  return versions();
}
export function affectsProduct(path) {
  // Everything in public/ is served, including Markdown and licences.
  if (/^(public|src)\//.test(path)) return true;
  if (/^(docs?|tests?|\.github|\.codex|\.agents|\.claude)\//.test(path)) return false;
  if (/\.(md|markdown|rst|adoc)$/i.test(path)) return false;
  if (/^(\.gitignore|\.gitattributes|\.editorconfig|LICENSE)$/.test(path) || /^scripts\/test-[^/]+\.mjs$/.test(path)) return false;
  return true;
}
export function nextVersion(current, branch, files, labels = []) {
  if (!['main', 'dev'].includes(branch)) throw new Error('Only main and dev record versions.');
  if (labels.includes('version:skip')) return null;
  const major = labels.includes('version:major');
  if (major && branch !== 'main') throw new Error('A major version requires an explicit decision on main.');
  if (!major && !labels.includes('version:force') && !files.some(affectsProduct)) return null;
  const [a, b, c] = parseVersion(current);
  const next = major ? [a + 1, 0, 0] : branch === 'main' ? [a, b + 1, 0] : [a, b, c + 1];
  return parseVersion(next.join('.')).join('.');
}
export function showVersion(branch, ref = 'HEAD') {
  if (ref !== 'HEAD' && !/^[a-f0-9]{40}$/.test(ref)) throw new Error('Invalid commit');
  history();
  const reachable = versions('--merged', ref);
  const current = (branch === 'main' ? reachable.filter(item => item.parts[2] === 0) : reachable).at(-1)?.parts ?? [0, 0, 0];
  if (branch === 'main') return current.join('.');
  if (branch === 'dev') return current.join('.');
  const bases = git('for-each-ref', '--format=%(objectname)',
    'refs/heads/dev', 'refs/heads/main', 'refs/remotes/origin/dev', 'refs/remotes/origin/main').split('\n').filter(Boolean);
  if (!bases.length) throw new Error('Fetch main or dev before displaying a work branch version.');
  const count = git('rev-list', '--count', '--first-parent', ref, '--not', ...bases, '--');
  return `${current.join('.')}-b${count}`;
}
const inChannel = branch => item => branch === 'main' ? item.parts[2] === 0 : item.parts[2] > 0;
/** The version whose tag is on this very commit, or ''. A documentation-only merge has none: it keeps the former version. */
export function taggedVersion(branch, commit) {
  if (!/^[a-f0-9]{40}$/.test(commit)) throw new Error('Invalid commit');
  return versions('--points-at', commit).filter(inChannel(branch)).at(-1)?.parts.join('.') ?? '';
}
export function recordVersion(event, files) {
  const pr = event.pull_request;
  if (!pr?.merged) throw new Error('A merged pull request is required.');
  const branch = pr.base.ref;
  if (!['main', 'dev'].includes(branch)) throw new Error('Unsupported target branch');
  const commit = pr.merge_commit_sha;
  if (!/^[a-f0-9]{40}$/.test(commit) || git('rev-parse', 'HEAD') !== commit) throw new Error('Checkout the exact merged commit first.');
  if (!Array.isArray(files) || !files.every(path => typeof path === 'string')) throw new Error('Invalid changed files');
  const all = history();
  const existing = taggedVersion(branch, commit);
  if (existing) return { version: existing, tag: '', reason: 'already_recorded' };
  const current = all.at(-1)?.parts.join('.') ?? '0.0.0';
  const version = nextVersion(current, branch, files, (pr.labels ?? []).map(label => label.name));
  if (!version) return { version: showVersion(branch, commit), tag: '', reason: 'unchanged' };
  const latest = all.filter(inChannel(branch)).at(-1);
  if (latest) {
    const ancestor = spawnSync('git', ['merge-base', '--is-ancestor', commit, latest.tag]);
    if (ancestor.status === 0) throw new Error('A newer merge is already versioned; reconcile this delayed event manually.');
    if (ancestor.status !== 1) throw new Error('Cannot verify version ancestry.');
  }
  const tag = PREFIX + version;
  git('tag', tag, commit);
  return { version, tag, reason: 'merged' };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const { values, positionals } = parseArgs({ allowPositionals: true, options: {
      branch: { type: 'string' }, ref: { type: 'string' }, event: { type: 'string' }, files: { type: 'string' }, output: { type: 'string' },
    } });
    if (positionals[0] === 'show') {
      const branch = values.branch || git('branch', '--show-current');
      if (!branch) throw new Error('Specify --branch for a detached checkout.');
      console.log(showVersion(branch, values.ref));
    } else if (positionals[0] === 'record') {
      const event = JSON.parse(readFileSync(values.event, 'utf8'));
      // gh api --paginate --slurp produces an array of pages. Include both sides of renames.
      const pages = JSON.parse(readFileSync(values.files, 'utf8'));
      const files = pages.flat().flatMap(file => [file.filename, file.previous_filename].filter(Boolean));
      if (pages.flat().length !== event.pull_request.changed_files) throw new Error('Incomplete PR file list; refusing to guess the release scope.');
      const result = recordVersion(event, files);
      if (values.output) appendFileSync(values.output, Object.entries(result).map(([key, value]) => `${key}=${value}\n`).join(''));
      console.log(JSON.stringify(result));
    } else throw new Error('Use show or record.');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
