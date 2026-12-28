import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve, join, relative, isAbsolute, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseVersion, showVersion, taggedVersion } from './version.mjs';
import { writeManifest } from './sw-manifest.mjs';
import { addOffIndex, offSource } from './off-archive.mjs';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const REPOSITORY = 'sinikebe/price-checker-v3';

// Cloudflare starts on push, whereas the tag is recorded after the PR closes.
// The success status is written only after that tag has been published, including
// when a docs-only merge deliberately keeps its previous version.
export async function awaitRecordedVersion(sha, { request = fetch, pause = sleep, attempts = 18 } = {}) {
  if (!/^[a-f0-9]{40}$/.test(sha)) throw new Error('Invalid build commit');
  let problem = '';
  for (let attempt = 0; attempt < attempts; attempt++) {
    // The build shares its address with others: one refused or lost answer is not the end, the next one may come.
    /** @type {{context: string, state: string, description?: string}[]} */
    let statuses = [];
    problem = '';
    try {
      const response = await request(`https://api.github.com/repos/${REPOSITORY}/commits/${sha}/statuses?per_page=100`, {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'price-checker-build' },
        signal: AbortSignal.timeout(10_000),
      });
      const answer = response.ok ? await response.json() : null;
      if (Array.isArray(answer)) statuses = answer;
      else problem = response.ok ? 'unexpected answer' : `HTTP ${response.status}`;
    } catch (error) { problem = error instanceof Error ? error.message : 'no answer'; }
    const status = statuses.find(item => item.context === 'price-checker/version');
    if (status?.state === 'success') {
      const version = status.description?.match(/^Version (\d+\.\d+\.\d+)$/)?.[1];
      if (!version) throw new Error('Invalid recorded version');
      parseVersion(version);
      return version;
    }
    if (status && ['error', 'failure'].includes(status.state)) throw new Error('Version tracking failed');
    if (attempt + 1 < attempts) await pause(10_000);
  }
  if (problem) throw new Error(`Cannot read version status: ${problem}`);
  throw new Error('Version tracking is not finished; retry the build after the post-merge workflow succeeds.');
}

export function verifyRecordedVersion(version, sha, branch) {
  parseVersion(version);
  if (showVersion(branch, sha) !== version) throw new Error('Recorded version does not match the tags reachable from this commit');
}

/** The tags and the history of both channels. An interrupted download is started again, twice at most. */
async function fetchVersions(pause) {
  for (let left = 2; ; left--) {
    try {
      const shallow = git('rev-parse', '--is-shallow-repository') === 'true';
      git('fetch', '--tags', ...(shallow ? ['--unshallow'] : []), 'origin',
        '+refs/heads/main:refs/remotes/origin/main', '+refs/heads/dev:refs/remotes/origin/dev');
      return;
    } catch (error) {
      if (!left) throw error;
      await pause(5_000);
    }
  }
}

export async function siteVersion({ request = fetch, pause = sleep } = {}) {
  if (process.env.WORKERS_CI) await fetchVersions(pause);
  const sha = git('rev-parse', 'HEAD');
  const branch = process.env.WORKERS_CI_BRANCH || git('branch', '--show-current')
    || process.env.GITHUB_HEAD_REF || process.env.GITHUB_REF_NAME;
  if (!branch) throw new Error('Cannot determine build branch');
  if (process.env.WORKERS_CI_COMMIT_SHA && process.env.WORKERS_CI_COMMIT_SHA !== sha) throw new Error('Build commit does not match checkout');
  if (process.env.WORKERS_CI && ['dev', 'main'].includes(branch)) {
    // Most often its tag is already there: nothing to ask.
    let version = taggedVersion(branch, sha);
    if (!version) {
      version = await awaitRecordedVersion(sha, { request, pause });
      await fetchVersions(pause);
    }
    verifyRecordedVersion(version, sha, branch);
    return version;
  }
  return showVersion(branch, sha);
}

export function buildSite(source, output, footerPath, version) {
  if (!/^\d+\.\d+\.\d+(?:-b\d+)?$/.test(version)) throw new Error('Invalid display version');
  // Only an explicitly named, separate generated directory may be replaced.
  const contains = (parent, child) => {
    const path = relative(resolve(parent), resolve(child));
    return path === '' || (!path.startsWith(`..${sep}`) && path !== '..' && !isAbsolute(path));
  };
  if (contains(source, output) || contains(output, source)) throw new Error('Output must be separate from sources');
  const footer = readFileSync(footerPath, 'utf8').replaceAll('{{VERSION}}', version);
  rmSync(output, { recursive: true, force: true });
  mkdirSync(output, { recursive: true });
  cpSync(source, output, { recursive: true });
  for (const file of readdirSync(output, { recursive: true })) {
    if (!file.endsWith('.html')) continue;
    const path = join(output, file);
    const html = readFileSync(path, 'utf8');
    if (html.split('<!-- site-footer -->').length !== 2) throw new Error(`Missing or repeated footer slot: ${file}`);
    writeFileSync(path, html.replace('<!-- site-footer -->', footer));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const version = await siteVersion();
    buildSite('public', '.site', 'templates/footer.html', version);
    // The records of the products come with the site when they can be had; the site is deployed in any case.
    await addOffIndex('.site', offSource(process.env));
    await writeManifest('.site');
    console.log(`Site prepared: ${version}`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
