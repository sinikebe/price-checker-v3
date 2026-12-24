// Publish the extension package announced by public/app/tester-package.js, exactly as the private CI tested it.
// Run by .github/workflows/extension.yml only, after the owner's approval. See docs/extension-test.md.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const ARTIFACT = 'extension-chrome-edge-shared', ENVIRONMENT = 'extension';
/** Read as data, never run: this file changes at each version, and the job holds a token. */
export function readPackage(source) {
  const values = source.match(/^(?:\/\/[^\n]*\n)*export const TEST_PACKAGE = Object\.freeze\((\{[^()]*\})\);\s*$/)?.[1];
  if (!values) throw new Error('`tester-package.js` ne doit contenir que des valeurs.');
  return JSON.parse(values);
}
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const tagOf = pack => `extension-test-${pack.version}-shared-${pack.revision.slice(0, 12)}`;
const run = (...args) => execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 1 << 26 });

/** False when this exact package is already online. One version is one file: anything else is refused. */
export function needed(pack, releases) {
  const online = releases.filter(release => release.tag_name.startsWith(`extension-test-${pack.version}-`));
  if (!online.length) return true;
  const asset = online.find(release => release.tag_name === tagOf(pack))?.assets.find(({ name }) => name === pack.filename);
  if (online.length > 1 || asset?.digest !== `sha256:${pack.sha256}`) throw new Error(`La version ${pack.version} est déjà publiée avec un autre fichier : changer de numéro de version.`);
  return false;
}

/** Without these rules the job would publish by itself, or from any branch. */
export function assertApproval(environment) {
  if (!environment.protection_rules?.some(rule => rule.type === 'required_reviewers' && rule.reviewers?.length)) throw new Error(`L’environnement « ${ENVIRONMENT} » n’exige l’approbation de personne : rien n’est publié.`);
  if (!environment.deployment_branch_policy?.custom_branch_policies) throw new Error(`L’environnement « ${ENVIRONMENT} » n’est pas réservé à la branche dev : rien n’est publié.`);
}

/** The last push of the private branch must have passed every check. */
export function testedRun(runs, siblings) {
  const [last] = runs;
  if (!last) throw new Error('Aucun test de l’extension trouvé sur la branche dev.');
  if ([last, ...siblings].some(({ status, conclusion }) => status !== 'completed' || conclusion !== 'success')) throw new Error('Les derniers tests de l’extension ne sont pas terminés, ou ont échoué.');
  return last.id;
}

/** The two files, nothing else, and exactly what the merged pull request announces. */
export function assertPackage(pack, directory) {
  const description = pack.filename.replace(/\.zip$/, '.json');
  if (!isDeepStrictEqual(readdirSync(directory).sort(), [description, pack.filename].sort())) throw new Error('Le paquet testé n’est pas celui annoncé : fichiers différents.');
  const { schema, ...details } = JSON.parse(readFileSync(join(directory, description), 'utf8')), zip = readFileSync(join(directory, pack.filename));
  const { download_url, bytes, ...announced } = pack;
  if (schema !== 2 || !isDeepStrictEqual(details, { ...announced }) || zip.length !== bytes || sha256(zip) !== pack.sha256) throw new Error('Le paquet testé n’est pas celui annoncé : version, origines, taille ou empreinte différentes.');
  return [pack.filename, description].map(name => join(directory, name));
}

export const notes = pack => `Paquet de test ${pack.version} pour Chrome et Edge sur ordinateur.

Installation : page « Tester l’extension » du site. Ce qui change : page « Nouveautés ».

SHA-256 : \`${pack.sha256}\`
`;

async function main(command, directory) {
  const pack = readPackage(readFileSync(new URL('../public/app/tester-package.js', import.meta.url), 'utf8')), repository = process.env.GITHUB_REPOSITORY, tag = tagOf(pack);
  const api = path => JSON.parse(run('api', path)), say = text => appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
  if (command === 'check') {
    const wanted = needed(pack, api(`repos/${repository}/releases?per_page=100`));
    if (wanted) assertApproval(api(`repos/${repository}/environments/${ENVIRONMENT}`));
    appendFileSync(process.env.GITHUB_OUTPUT, `needed=${wanted}\n`);
    say(wanted ? `**Extension ${pack.version}** à approuver : \`${pack.filename}\`, SHA-256 \`${pack.sha256}\`.` : `L’extension ${pack.version} est déjà en ligne : rien à publier.`);
  } else if (command === 'fetch') {
    const source = process.env.SOURCE_REPOSITORY;
    if (!source || !process.env.GH_TOKEN) throw new Error('Réglage manquant dans l’environnement : CONNECTORS_REPOSITORY ou CONNECTORS_ACTIONS_TOKEN.');
    const runs = api(`repos/${source}/actions/workflows/extension.yml/runs?branch=dev&event=push&per_page=1`).workflow_runs;
    const siblings = runs.length ? api(`repos/${source}/actions/runs?branch=dev&event=push&head_sha=${runs[0].head_sha}&per_page=100`).workflow_runs : [];
    run('run', 'download', String(testedRun(runs, siblings)), '--repo', source, '--name', ARTIFACT, '--dir', directory);
    assertPackage(pack, directory);
  } else if (command === 'publish') {
    // No --target: the job's token may not tag a commit whose workflows differ from the default branch.
    run('release', 'create', tag, ...assertPackage(pack, directory), '--repo', repository, '--title', `Extension de test ${pack.version}`, '--notes', notes(pack), '--prerelease', '--latest=false');
    const reply = await fetch(pack.download_url);
    if (!reply.ok || sha256(Buffer.from(await reply.arrayBuffer())) !== pack.sha256) throw new Error('Publié, mais le fichier en ligne n’est pas lisible ou n’a pas la bonne empreinte.');
    say(`Extension ${pack.version} publiée et vérifiée : ${pack.download_url}`);
  } else throw new Error('Commande attendue : check, fetch ou publish.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(...process.argv.slice(2)).catch(error => { console.error(`::error::${error.message}`); process.exitCode = 1; });
