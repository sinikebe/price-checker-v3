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
  ended: 'Partage arrêté\u00a0: cette liste est votre copie', elsewhere: 'Suivie dans un autre onglet',
};
/** @param {Sharing} sharing */
export const shareState = sharing => STATES[sharing.state];
/** Why a list could not be shared. @type {Record<string, string>} */
const WHY = {
  offline: 'Pas de connexion Internet. Réessayez une fois en ligne.', full: 'Le partage a atteint sa limite pour aujourd’hui. Réessayez demain\u00a0: votre liste reste ici.',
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
  const about = el('dl', { className: 'share-about' }, el('dt', { textContent: 'Partagé' }), el('dd', { textContent: 'Les articles, les quantités, les produits que vous avez choisis et ce qui est pris.' }),
    el('dt', { textContent: 'Jamais partagé' }), el('dd', { textContent: 'Les prix, vos magasins et votre commune.' }));
  const kept = el('p', { className: 'hint', textContent: 'La liste est alors gardée sur le serveur de Price Checker, qui peut la lire. Elle y est effacée après 90 jours sans usage.' });
  const field = el('input', { id: 'share-link', type: 'text', readOnly: true }), link = el('div', { className: 'field' }, el('label', { htmlFor: field.id, textContent: 'Lien de la liste' }), field);
  const warn = el('p', { className: 'hint', textContent: 'Toute personne qui a ce lien peut lire et modifier la liste.' });
  const end = button('', { className: 'plain' }), asked = el('p', { tabIndex: -1 }), yes = button(''), no = button('Annuler');
  const sure = el('div', { className: 'card warn', hidden: true }, asked, el('div', { className: 'actions' }, yes, no));
  const former = el('div', { className: 'card' }), formerSaid = el('p', {}), restore = button('Retrouver cette liste');
  former.append(formerSaid, restore);
  const element = el('div', {}, backToList(), title, lead, said, link, warn, about, kept, former, end, sure);
  const create = button('Créer le lien', { className: 'primary' }), send = button('Envoyer le lien', { className: 'primary' }), copy = button('Copier le lien');
  const bar = el('div', {}, create, send, copy);
  let busy = false, message = '';

  const update = () => {
    const { state, mine, link: address, former: count } = sharing, on = state !== 'off' && state !== 'ended';
    put(title, on ? 'Liste partagée' : 'Partager la liste');
    put(lead, on ? `${some(session.items.length, 'article')} · ${shareState(sharing)}` : 'Un lien, sans compte. Toute personne qui l’a voit la liste et peut la modifier.');
    put(said, message || (state === 'ended' ? 'Le partage est arrêté. Vous gardez une copie de la liste.' : '')); said.hidden = !said.textContent;
    link.hidden = warn.hidden = !on; about.hidden = kept.hidden = on;
    if (field.value !== address) field.value = address;
    end.hidden = !on || !sure.hidden; put(end, mine ? 'Arrêter le partage' : 'Quitter le partage');
    if (!on) sure.hidden = true;
    put(asked, mine ? 'Arrêter le partage pour tout le monde\u00a0? Le lien ne marchera plus. Chacun garde une copie de la liste.' : 'Quitter le partage\u00a0? Vous gardez une copie de la liste. Les autres continuent.');
    put(yes, mine ? 'Arrêter pour tous' : 'Quitter');
    former.hidden = on || !count; put(formerSaid, `Votre liste d’avant le partage (${some(count, 'article')}) est toujours sur cet appareil.`);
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
    const why = mine ? await sharing.stop() : '';
    if (!mine) sharing.leave();
    say(why ? (why === 'offline' ? 'Il faut être en ligne pour arrêter le partage. Réessayez une fois connecté.' : 'Le partage n’a pas pu être arrêté. Réessayez dans un moment.') : `${mine ? 'Le partage est arrêté' : 'Vous avez quitté le partage'}. Vous gardez une copie de la liste.`);
  });
  restore.addEventListener('click', event => { ignoreSecondTap(event); sharing.restore(); go(''); });

  return { element, bar, title: () => title.textContent ?? '', open() { message = ''; sure.hidden = true; update(); }, update };
}

/** The page of a link that was received. @param {import('./session.js').Session} session @param {import('./app.js').Go} go @param {Sharing} sharing
 * @returns {import('./app.js').View} */
export function makeJoin(session, go, sharing) {
  const title = el('h1', { tabIndex: -1, textContent: 'Rejoindre une liste partagée' }), lead = el('p', { className: 'lead' }), own = el('p', {}), warn = el('p', { className: 'hint', textContent: 'Tout ce que vous y changez change aussi chez les autres. Vos prix et vos magasins restent sur cet appareil.' });
  lead.setAttribute('role', 'status');
  const element = el('div', {}, backToList(), title, lead, own, warn), join = button('Rejoindre', { className: 'primary' }), again = button('Réessayer'), home = el('a', { className: 'secondary', href: '/', textContent: 'Garder ma liste' });
  const bar = el('div', {}, join, again, home);
  /** The key of the link. It leaves the address at once: neither the history nor a screenshot has to show it. */
  let key = '';
  /** @type {'looking' | 'joining' | number | 'gone' | 'offline' | 'failed'} */
  let known = 'looking';

  const update = () => {
    const ready = typeof known === 'number', count = session.items.length, same = !!key && sharing.link.endsWith(key);
    put(lead, known === 'looking' ? 'Lecture de la liste…' : known === 'joining' ? 'Un instant…' : typeof known === 'number' ? (same ? 'Vous suivez déjà cette liste.' : known ? `${some(known, 'article')} dans cette liste.` : 'Cette liste est encore vide.') : known === 'gone' ? GONE : WHY[known]);
    own.hidden = !ready || same || !count;
    put(own, sharing.state === 'off' || sharing.state === 'ended' ? `Votre liste actuelle (${some(count, 'article')}) est mise de côté sur cet appareil. Vous pourrez la retrouver en quittant le partage.` : 'Vous quitterez la liste partagée que vous suivez en ce moment.');
    warn.hidden = !ready || same;
    join.hidden = !ready; put(join, same ? 'Voir la liste' : 'Rejoindre'); again.hidden = known !== 'offline' && known !== 'failed';
    put(home, count && ready && !same ? 'Garder ma liste' : 'Aller à ma liste'); home.hidden = known === 'joining' || same;
  };
  const look = async () => {
    const mine = key;
    known = 'looking'; update();
    const found = /^[A-Za-z0-9_-]{32}$/.test(mine) ? await sharing.peek(mine) : 'gone';
    if (mine === key && known === 'looking') { known = found; update(); }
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
    if (param) { key = param; history.replaceState(null, '', '#rejoindre'); }
    if (!key) { known = 'gone'; update(); return; }
    void look();
  } };
}
