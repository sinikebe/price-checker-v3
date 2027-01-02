// @ts-check
/* « Partager la liste » and « Rejoindre une liste »: one link, without any account. What leaves the device is said before it leaves. The
 * sync itself is in `sharing.js`: nothing here knows how it works. */
import { el } from './dom.js';
import { ignoreSecondTap } from './steps-view.js';
import { some } from './words.js';

/** @typedef {ReturnType<typeof import('./sharing.js').makeSharing>} Sharing */

/** Where a shared list is, in a few words. @type {Record<Sharing['state'], string>} */
const STATES = {
  off: '', connecting: 'Connexion…', synced: 'À jour', sending: 'Envoi…', offline: 'Hors connexion\u00a0: vos changements partiront au retour du réseau',
  full: 'En pause jusqu’à demain\u00a0: vos changements partiront alors', many: 'Plus de 100 articles\u00a0: les derniers ne sont pas partagés',
  ended: 'Partage arrêté\u00a0: cette liste est votre copie',
};
/** @param {Sharing} sharing */
export const shareState = sharing => (sharing.unsent ? `${some(sharing.unsent, 'article')} non partagé${sharing.unsent > 1 ? 's' : ''}\u00a0: modifiez-${sharing.unsent > 1 ? 'les' : 'le'} pour réessayer` : STATES[sharing.state]);
/** What is worth saying aloud: what waits or stops, not each change that leaves. @param {Sharing} sharing */
export const shareAlert = sharing => (['offline', 'full', 'many', 'ended'].includes(sharing.state) ? shareState(sharing) : '');
/** What is set aside, or will be, in a few words. @param {{articles: number, stores: number} | null} waiting */
export const whatWaits = waiting => (waiting ? [waiting.articles || !waiting.stores ? some(waiting.articles, 'article') : '', waiting.stores ? some(waiting.stores, 'magasin') : ''].filter(Boolean).join(', ') : '');
/** Whether the prices here come from another device of a shared list: nothing was searched on this one, and an article without any
 * price may be waiting for a choice over there. @param {import('./session.js').Session} session @param {Sharing} sharing */
export const pricesGiven = (session, sharing) => isShared(sharing) && session.items.some(({ id, references }) => references.some(({ prices }) => prices.length) && !session.found.get(id));
/** Whether a list is followed here. @param {Sharing} sharing */
export const isShared = sharing => sharing.state !== 'off' && sharing.state !== 'ended';
/** Why a list could not be shared. @type {Record<string, string>} */
const WHY = {
  offline: 'Pas de connexion Internet. Réessayez une fois en ligne.', full: 'Le partage a atteint sa limite pour aujourd’hui. Réessayez demain\u00a0: votre liste reste ici.',
  unsaved: 'Votre navigateur n’enregistre rien ici\u00a0: vous ne pourriez plus arrêter le partage.',
  failed: 'Le partage ne répond pas. Réessayez dans un moment\u00a0: votre liste reste ici.',
};
const GONE = 'Ce lien ne marche plus\u00a0: le partage a été arrêté, ou le lien est incomplet. Demandez-en un nouveau.';

/** @param {string} text @param {Partial<HTMLButtonElement>} [more] */
const button = (text, more = {}) => el('button', { type: 'button', className: 'secondary', textContent: text, ...more });
/** @param {HTMLElement} node @param {string} text */
const put = (node, text) => { if (node.textContent !== text) node.textContent = text; };
const backToList = () => el('a', { className: 'plain where-back', href: '/' }, el('span', { ariaHidden: 'true', textContent: '‹\u00a0' }), 'Ma liste');

/** @param {import('./session.js').Session} session @param {import('./app.js').Go} go @param {Sharing} sharing @returns {import('./app.js').View} */
export function make(session, go, sharing) {
  const title = el('h1', { tabIndex: -1 }), lead = el('p', { className: 'lead' }), said = el('p', {});
  said.setAttribute('role', 'status');
  const about = el('dl', { className: 'share-about' }, el('dt', { textContent: 'Partagé' }), el('dd', { textContent: 'Les articles et leurs réglages (mots bannis, composition voulue et ses limites, ordre des produits), les quantités, les produits retenus avec leurs prix, vos magasins et ce qui est pris.' }),
    el('dt', { textContent: 'Jamais partagé' }), el('dd', { textContent: 'L’adresse que vous tapez pour chercher vos magasins.' }));
  const kept = el('p', { className: 'hint', textContent: 'Vos magasins, et votre commune s’ils livrent, montrent à peu près où vous habitez\u00a0: ne donnez le lien qu’à des proches. La liste est gardée sur le serveur de Price Checker, qui peut la lire, et effacée après 90 jours sans usage.' });
  const field = el('input', { id: 'share-link', type: 'text', readOnly: true }), link = el('div', { className: 'field' }, el('label', { htmlFor: field.id, textContent: 'Lien de la liste' }), field);
  const warn = el('p', { className: 'hint', textContent: 'Toute personne qui a ce lien peut lire et modifier la liste, avec ses prix et ses magasins.' });
  const end = button('', { className: 'plain' }), asked = el('p', { tabIndex: -1 }), yes = button(''), no = button('Annuler');
  const sure = el('div', { className: 'card warn', hidden: true }, asked, el('div', { className: 'actions' }, yes, no));
  const former = el('div', { className: 'card' }), formerSaid = el('p', {}), restore = button('Retrouver cette liste');
  former.append(formerSaid, restore);
  const element = el('div', {}, backToList(), title, lead, said, link, warn, about, kept, former, end, sure);
  const create = button('Créer le lien', { className: 'primary' }), send = button('Envoyer le lien', { className: 'primary' }), copy = button('Copier le lien');
  const bar = el('div', {}, create, send, copy);
  let busy = false, stopping = false, message = '';

  const update = () => {
    const { state, mine, link: address, former: count } = sharing, on = isShared(sharing);
    put(title, on ? 'Liste partagée' : 'Partager la liste');
    put(lead, on ? `${some(session.items.length, 'article')} · ${shareState(sharing)}` : 'Un lien, sans compte. Toute personne qui l’a voit la liste et peut la modifier.');
    put(said, message || (state === 'ended' ? 'Le partage est arrêté. Vous gardez une copie de la liste.' : '')); said.hidden = !said.textContent;
    link.hidden = warn.hidden = !on; about.hidden = kept.hidden = on;
    if (field.value !== address) field.value = address;
    end.hidden = !on || !sure.hidden || stopping; put(end, mine ? 'Arrêter le partage' : 'Quitter le partage');
    if (!on) sure.hidden = true;
    put(asked, mine ? 'Arrêter le partage pour tout le monde\u00a0? Le lien ne marchera plus. Chacun garde une copie de la liste.' : 'Quitter le partage\u00a0? Vous gardez une copie de la liste. Les autres continuent.');
    put(yes, mine ? 'Arrêter pour tous' : 'Quitter');
    former.hidden = on || !count; put(formerSaid, `Votre liste d’avant le partage (${whatWaits(count)}) est toujours sur cet appareil. Elle prendra la place de celle-ci.`);
    create.hidden = on; create.disabled = busy; put(create, busy ? 'Création du lien…' : 'Créer le lien');
    send.hidden = !on || !navigator.share; copy.hidden = !on; copy.className = send.hidden ? 'primary' : 'secondary';
  };
  /** @param {string} text */
  const say = text => { message = text; update(); };

  create.addEventListener('click', async event => {
    ignoreSecondTap(event); busy = true; say('');
    const why = await sharing.create();
    busy = false; say(why ? WHY[why] ?? WHY.failed : 'Le lien est prêt\u00a0: envoyez-le à qui fait les courses avec vous.');
    if (!why && element.isConnected) { title.focus({ preventScroll: true }); scrollTo({ top: 0, behavior: 'instant' }); }
  });
  // The visitor may close the choice of an application: nothing is to be said then.
  send.addEventListener('click', () => { void navigator.share({ title: 'Liste de courses', url: sharing.link }).catch(() => {}); });
  copy.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(sharing.link); say('Lien copié.'); } catch { field.focus(); field.select(); say('Copiez le lien sélectionné.'); }
  });
  field.addEventListener('focus', () => field.select());
  end.addEventListener('click', event => { ignoreSecondTap(event); sure.hidden = false; update(); asked.focus(); });
  no.addEventListener('click', event => { ignoreSecondTap(event); sure.hidden = true; update(); end.focus(); });
  yes.addEventListener('click', async event => {
    ignoreSecondTap(event); sure.hidden = true; title.focus({ preventScroll: true });
    const { mine } = sharing;
    if (mine) { stopping = true; say('Arrêt du partage…'); }
    const why = mine ? await sharing.stop() : '';
    stopping = false;
    if (!mine) sharing.leave();
    say(why ? (why === 'offline' ? 'Il faut être en ligne pour arrêter le partage. Réessayez une fois connecté.' : why === 'full' ? 'Le partage a atteint sa limite pour aujourd’hui\u00a0: arrêtez-le demain.' : 'Le partage n’a pas pu être arrêté. Réessayez dans un moment.') : `${mine ? 'Le partage est arrêté' : 'Vous avez quitté le partage'}. Vous gardez une copie de la liste.`);
  });
  restore.addEventListener('click', event => { ignoreSecondTap(event); sharing.restore(); go(''); });

  return { element, bar, title: () => title.textContent ?? '', open() { message = ''; sure.hidden = true; update(); }, update };
}

/** The page of a link that was received. @param {import('./session.js').Session} session @param {import('./app.js').Go} go @param {Sharing} sharing
 * @returns {import('./app.js').View} */
export function makeJoin(session, go, sharing) {
  const title = el('h1', { tabIndex: -1, textContent: 'Rejoindre une liste partagée' }), lead = el('p', { className: 'lead' }), own = el('p', {}), warn = el('p', { className: 'hint', textContent: 'Tout ce que vous y changez change aussi chez les autres, magasins compris.' });
  lead.setAttribute('role', 'status');
  const element = el('div', {}, backToList(), title, lead, own, warn), join = button('Rejoindre', { className: 'primary' }), again = button('Réessayer'), mine = el('a', { className: 'primary', href: '#partage', textContent: 'Voir mon partage' }), home = el('a', { className: 'secondary', href: '/', textContent: 'Garder ma liste' });
  const bar = el('div', {}, join, mine, again, home);
  /** The key of the link. It leaves the address at once, so that neither a screenshot nor a copied address gives it. The browser may
   * have written the link in its history before: a page cannot prevent that. */
  let key = '';
  /** `none`: no link was opened here, or it was opened too long ago. @type {'looking' | 'joining' | {articles: number, stores: readonly string[]} | 'gone' | 'offline' | 'failed' | 'none'} */
  let known = 'looking';

  const update = () => {
    const ready = typeof known === 'object', waits = sharing.aside, count = session.items.length, same = !!key && sharing.link.endsWith(key), own1 = ready && !same && isShared(sharing) && sharing.mine;
    put(lead, known === 'looking' ? 'Lecture de la liste…' : known === 'joining' ? 'Un instant…' : typeof known === 'object' ? (same ? 'Vous suivez déjà cette liste.' : known.articles ? `${some(known.articles, 'article')} dans cette liste.${known.stores.length ? ` ${known.stores.length > 1 ? 'Magasins' : 'Magasin'}\u00a0: ${known.stores.length > 3 ? `${known.stores.slice(0, 2).join(', ')} et ${known.stores.length - 2} autres` : known.stores.join(', ')}.` : ''}` : 'Cette liste est encore vide.') : known === 'gone' ? GONE : known === 'none' ? 'Ouvrez de nouveau le lien que vous avez reçu.' : WHY[known]);
    own.hidden = !ready || same || (!waits && !isShared(sharing));
    // Only this device can stop the share it created: it must not lose the means to.
    put(own, own1 ? 'Vous partagez déjà votre propre liste. Arrêtez d’abord ce partage pour rejoindre celle-ci.' : isShared(sharing) ? 'Vous quitterez la liste partagée que vous suivez en ce moment.'
      : `Votre liste (${whatWaits(waits)}) sera mise de côté sur cet appareil. Vous pourrez la retrouver en quittant le partage.`);
    warn.hidden = !ready || same || own1;
    mine.hidden = !own1; join.hidden = !ready || own1; put(join, same ? 'Voir la liste' : 'Rejoindre'); again.hidden = known !== 'offline' && known !== 'failed';
    put(home, count && ready && !same ? 'Garder ma liste' : 'Aller à ma liste'); home.hidden = known === 'joining' || same;
  };
  const look = async () => {
    const asked = key;
    if (!asked) { known = 'none'; update(); return; }
    // The list that is followed here already is known without the network.
    if (sharing.link.endsWith(asked)) { known = { articles: session.items.length, stores: [] }; update(); return; }
    known = 'looking'; update();
    const found = asked.length === 32 ? await sharing.peek(asked) : 'gone';
    if (asked === key && known === 'looking') { known = found; update(); }
  };
  again.addEventListener('click', event => { ignoreSecondTap(event); title.focus({ preventScroll: true }); void look(); });
  join.addEventListener('click', async event => {
    ignoreSecondTap(event);
    if (!sharing.link.endsWith(key)) {
      known = 'joining'; update();
      const why = await sharing.join(key);
      if (why) { known = why; update(); title.focus({ preventScroll: true }); return; }
    }
    // The visitor may have gone elsewhere while the list was read.
    if (element.isConnected) go('');
  });
  return { element, bar, title: () => title.textContent ?? '', update, open(param) {
    // A messaging application may take the sign after a link for a part of it. The state of the page survives a reload.
    if (param) { key = /^[A-Za-z0-9_-]{32}(?![A-Za-z0-9_-])/.exec(param)?.[0] ?? 'cut'; history.replaceState({ key }, '', '#rejoindre'); } else key = typeof history.state?.key === 'string' ? history.state.key : '';
    void look();
  } };
}
