// @ts-check
import { TEST_PACKAGE } from './tester-package.js';
import { probe, resultState, diagnostic, siteKind } from './extension-probe.js';

/** @typedef {import('./extension-probe.js').ProbeState} ProbeState */
/** @typedef {import('./extension-probe.js').ExtensionInfo} ExtensionInfo */

const button = /** @type {HTMLButtonElement} */ (document.querySelector('#check-extension'));
const status = /** @type {HTMLParagraphElement} */ (document.querySelector('#extension-status'));
const details = /** @type {HTMLElement} */ (document.querySelector('#extension-details'));
const report = /** @type {HTMLTextAreaElement} */ (document.querySelector('#extension-report'));
const copy = /** @type {HTMLButtonElement} */ (document.querySelector('#copy-report'));
const copied = /** @type {HTMLElement} */ (document.querySelector('#copy-status'));

const messages = /** @type {Record<ProbeState, string>} */ ({
  connected: 'Extension connectée. La version de test répond correctement.',
  compatible: 'Extension connectée. La mémorisation des recherches marchandes est disponible.',
  'different-package': 'Une autre version de Price Checker répond. Vérifiez la version installée, puis rechargez cette page.',
  multiple: 'Plusieurs réponses reçues. Gardez une seule extension Price Checker active, puis rechargez cette page.',
  incompatible: 'Une extension répond, mais son format est incompatible. Installez l’extension indiquée sur cette page, puis rechargez-la.',
  absent: 'Aucune réponse. Vérifiez que l’extension est activée. Sur une prévisualisation, autorisez aussi cette adresse dans le menu de l’extension, puis rechargez cette page.',
  'wrong-site': 'Cette adresse n’est pas prise en charge par ce paquet. Utilisez dev, prod ou une prévisualisation Price Checker autorisée.',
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

const storeInstall = /** @type {HTMLElement} */ (document.querySelector('#store-install'));
const zipInstall = /** @type {HTMLDetailsElement} */ (document.querySelector('#zip-install'));
storeInstall.hidden = location.origin !== 'https://dev.price-checker.siniverse.cc';
zipInstall.open = storeInstall.hidden;
const kind = siteKind(location.origin, TEST_PACKAGE);
const preview = /** @type {HTMLElement} */ (document.querySelector('#preview-address'));
if (kind === 'preview') {
  preview.hidden = false;
  const address = /** @type {HTMLElement} */ (document.querySelector('#preview-origin'));
  address.textContent = location.origin;
}

if (kind === 'unsupported') {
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
