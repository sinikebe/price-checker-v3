// @ts-check
import { TEST_PACKAGE } from './tester-package.js';
import { probe, resultState, diagnostic } from './extension-probe.js';

/** @typedef {import('./extension-probe.js').ProbeState} ProbeState */
/** @typedef {import('./extension-probe.js').ExtensionInfo} ExtensionInfo */

const button = /** @type {HTMLButtonElement} */ (document.querySelector('#check-extension'));
const status = /** @type {HTMLParagraphElement} */ (document.querySelector('#extension-status'));
const details = /** @type {HTMLElement} */ (document.querySelector('#extension-details'));
const report = /** @type {HTMLTextAreaElement} */ (document.querySelector('#extension-report'));
const copy = /** @type {HTMLButtonElement} */ (document.querySelector('#copy-report'));
const copied = /** @type {HTMLElement} */ (document.querySelector('#copy-status'));

const messages = /** @type {Record<ProbeState, string>} */ ({
  connected: 'Extension connectée : le paquet prévu répond correctement.',
  'different-package': 'Une autre version du paquet répond. Installez le ZIP fourni pour cette campagne, puis rechargez cette page.',
  multiple: 'Plusieurs réponses reçues. Gardez une seule extension Price Checker active, puis rechargez cette page.',
  incompatible: 'Une extension répond, mais son format est incompatible. Installez le ZIP fourni puis rechargez cette page.',
  absent: 'Aucune réponse. Vérifiez que l’extension et le mode développeur sont activés, puis rechargez cette page après l’installation.',
  'wrong-site': 'Ce ZIP est prévu pour le site de dev indiqué ci-dessous. Ouvrez la page de test sur ce site pour vérifier la connexion.',
  error: 'Le test n’a pas pu être lancé. Rechargez cette page puis réessayez.',
});

/** @param {ProbeState} state @param {ExtensionInfo[]} [replies] */
function render(state, replies = []) {
  status.textContent = messages[state];
  status.dataset.state = state;
  details.replaceChildren();
  if (replies.length === 1) {
    const info = replies[0];
    const version = document.createElement('p');
    version.textContent = `Version détectée : ${info.version} · révision ${info.revision.slice(0, 12)}`;
    const capabilities = document.createElement('p');
    capabilities.textContent = `Fonctions annoncées — recherche de produits : ${info.search.join(', ') || 'aucune'} ; recherche de magasins : ${info.stores.join(', ') || 'aucune'}.`;
    details.append(version, capabilities);
  }
  report.value = diagnostic(state, replies, TEST_PACKAGE);
  report.closest('details')?.removeAttribute('hidden');
  copied.textContent = '';
}

const filename = document.querySelector('#package-filename');
if (filename) filename.textContent = TEST_PACKAGE.filename;
const site = /** @type {HTMLAnchorElement} */ (document.querySelector('#test-site'));
site.href = TEST_PACKAGE.origin + '/tester-extension';
site.textContent = TEST_PACKAGE.origin + '/tester-extension';

if (location.origin !== TEST_PACKAGE.origin) {
  button.disabled = true;
  render('wrong-site');
} else {
  button.disabled = false;
  button.addEventListener('click', async () => {
    button.disabled = true;
    status.textContent = 'Vérification en cours…';
    delete status.dataset.state;
    details.replaceChildren();
    report.value = '';
    report.closest('details')?.setAttribute('hidden', '');
    try {
      const result = await probe(window);
      render(resultState(result.replies, result.invalid, TEST_PACKAGE), result.replies);
    } catch { render('error'); }
    finally { button.disabled = false; }
  });
}

copy.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(report.value);
    copied.textContent = 'Diagnostic copié.';
  } catch {
    report.focus(); report.select();
    copied.textContent = 'Copie automatique indisponible. Le texte est sélectionné : copiez-le avec Ctrl+C ou Cmd+C.';
  }
});
