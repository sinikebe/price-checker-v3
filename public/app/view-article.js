// @ts-check
/* One article of the list: the products that suit it, cheapest first, to tick. What the site proposes is ticked already; the first
 * tick of the visitor makes it their choice. The quantity wanted, other words to try and the name are changed here too. */
import { el, place } from './dom.js';
import { MAX_NAME, MAX_WORDS, addWord, choose, itemName, itemWord, named, removeItem, removeWord, renameItem, setHolds, setNeed } from './items.js';
import { CHOICES, CHOICE_NAME, PER, arrange, asReferences, following, needFields, referenceLine, renamed, typedNeed } from './product-line.js';
import { WHY, columnsOf, credit, found, onWidth, productList, progress, roomy, searching, steady, unanswered, write } from './product-list.js';
import { amountLabel, contentOf, toAsk, typedAmount } from './quantity.js';
import { MAX_REFERENCES, keyOf } from './selection.js';
import { ignoreSecondTap } from './steps-view.js';
import { pricesGiven } from './view-share.js';
import { some } from './words.js';

/** @typedef {import('./items.js').Item} Item */
/** @typedef {import('./selection.js').Reference} Reference */
/** @typedef {import('./quantity.js').Unit} Unit */
/** @typedef {import('./product-line.js').Choice} Choice */

const ASKED = { g: 'Combien de grammes dans un paquet\u00a0?', ml: 'Combien de millilitres dans un paquet\u00a0?', piece: 'Combien de pièces dans un paquet\u00a0?' };
const COUNTED = { g: 'grammes', ml: 'millilitres', piece: 'pièces' };
let questions = 0;

/** What its box is known by. @param {Reference} reference */
const tickOf = reference => keyOf(reference.id, reference.name);

/** @param {HTMLElement} node @param {string} role */
const role = (node, role) => { node.setAttribute('role', role); return node; };

/**
 * What one package of a ticked product holds, when the quantity wanted needs it and the stores do not say it clearly: one question.
 * Once answered, the answer stays in a line, and can be corrected.
 * @param {Unit} unit @param {(amount: number | null) => void} save Null goes back to what the stores write.
 */
function holdsLine(unit, save) {
  const id = `article-holds-${++questions}`;
  const said = el('span', { id: `${id}-said` }), change = el('button', { type: 'button', className: 'plain', textContent: 'Corriger' });
  const input = el('input', { id, type: 'text', inputMode: 'numeric', autocomplete: 'off', enterKeyHint: 'done', maxLength: 9 }), ok = el('button', { type: 'submit', className: 'secondary', textContent: 'OK' });
  const status = role(el('p', { className: 'hint' }), 'status');
  const form = el('form', { className: 'field' }, el('label', { htmlFor: id, textContent: ASKED[unit] }), el('div', {}, input, ok), status);
  const answer = el('p', { className: 'hint' }, said, ' ', change), element = el('div', { className: 'article-holds' }, answer, form);
  input.setAttribute('aria-describedby', `${said.id}`);
  /** @type {import('./quantity.js').Content | null} */
  let content = null;
  /** What the field held when it was filled in, and whether the visitor asked to correct the answer. */
  let filled = '', editing = false, refocus = false;
  form.addEventListener('submit', event => {
    event.preventDefault();
    const { amount, refusal } = typedAmount(input.value, unit);
    if (refusal || (amount === null && !content?.said)) { write(status, refusal || 'Écrivez un nombre.'); input.setAttribute('aria-invalid', 'true'); input.focus(); return; }
    input.removeAttribute('aria-invalid');
    save(amount);
    write(status, ''); editing = false; refocus = true; filled = '\u0000';
  });
  change.addEventListener('click', () => { editing = true; filled = '\u0000'; if (content) show('', content); input.focus(); input.select(); });
  /** @param {string} name The product. @param {import('./quantity.js').Content} now */
  const show = (name, now) => {
    content = now;
    const asked = toAsk(now) || editing, { milli, other, estimate, proposal } = now;
    if (name) { input.setAttribute('aria-label', `${ASKED[unit]} ${name}`); change.setAttribute('aria-label', `Corriger ce que contient un paquet de ${name}`); }
    write(said, now.said && milli !== null ? `Un paquet\u00a0: ${amountLabel(milli, unit)}, d’après vous.`
      : other ? `Vendu ${PER[other]}\u00a0: pas compté en ${COUNTED[unit]}.`
      : now.disputed.size ? 'Les magasins ne disent pas tous la même chose.'
      : estimate ? `D’après le prix ${PER[unit]}\u00a0: environ ${amountLabel(Math.max(1000, Math.round(estimate / 1000) * 1000), unit)}.` : '');
    form.hidden = !asked; change.hidden = !now.said || editing; answer.hidden = !said.textContent; element.hidden = form.hidden && answer.hidden;
    // What is being typed stays.
    if (input.value === filled || filled === '\u0000') { filled = String((now.said && milli !== null ? milli / 1000 : null) ?? proposal ?? (milli !== null && milli % 1000 === 0 ? milli / 1000 : '')); input.value = filled; }
    if (refocus) { refocus = false; if (!change.hidden) change.focus({ preventScroll: true }); }
  };
  return { element, show };
}

/** @param {import('./session.js').Session} session @param {import('./app.js').Go} go @param {import('./view-share.js').Sharing} sharing
 * @returns {import('./app.js').View} */
export function make(session, go, sharing) {
  /** The article shown, and what this visit of it holds. */
  let id = '';
  /** @type {import('./product-line.js').Placed | null} */
  let placed = null;
  let sorting = '', enriched = '', refusal = '', said = '', renaming = false, opened = false;
  /** The unit the visitor typed the quantity in, and what the field was last filled with. @type {Choice | undefined} */
  let chosen;
  let filled = '';
  /** The products ticked during this visit, by `tickOf`: unticked, one that no store shows any more stays on screen. @type {Map<string, Reference>} */
  const remembered = new Map();
  /** What is on screen. @type {ReturnType<typeof found> | null} */
  let now = null;
  /** @type {Map<string, ReturnType<typeof holdsLine>>} */
  let questions = new Map();

  const back = el('a', { className: 'plain article-back', href: '/' }, '‹\u00a0Ma liste');
  const title = el('h1', { tabIndex: -1 }), lead = el('p', { className: 'lead' }), state = role(el('p', { className: 'lead' }), 'status');
  const missing = el('button', { type: 'button', className: 'plain', textContent: 'Chercher les prix manquants', hidden: true });
  /** One tap for who is happy with what the site proposes. */
  const accept = el('button', { type: 'button', className: 'plain', textContent: 'Garder ce qui est proposé', hidden: true });
  const top = el('div', { className: 'article-top' }, lead, state, accept, missing);

  const amount = el('input', { id: 'article-amount', type: 'text', inputMode: 'decimal', autocomplete: 'off', enterKeyHint: 'done', maxLength: 12 });
  const unit = el('select', { id: 'article-unit' }, ...CHOICES.map(value => el('option', { value, textContent: CHOICE_NAME[value] })));
  const needSaid = role(el('p', { className: 'hint', id: 'article-need-said' }), 'status');
  const need = el('form', { className: 'article-need' }, el('label', { htmlFor: amount.id, textContent: 'Quantité' }), amount, unit, needSaid);
  unit.setAttribute('aria-label', 'Unité de la quantité');
  amount.setAttribute('aria-describedby', needSaid.id);

  const told = role(el('p', { className: 'hint' }), 'status');
  const list = productList({ tick: (line, box) => tick(line.id, box) });

  const wordsTitle = el('summary', {}), wordList = el('ul', { className: 'article-words' }), word = el('input', { id: 'article-word', type: 'text', maxLength: 100, autocomplete: 'off', enterKeyHint: 'search' });
  const wordLabel = el('label', { htmlFor: word.id }), wordAdd = el('button', { type: 'submit', className: 'secondary', textContent: 'Chercher ce mot' });
  const wordSaid = role(el('p', { className: 'hint', id: 'article-word-said' }), 'status');
  const wordForm = el('form', { id: 'article-word-form', className: 'field' }, wordLabel, el('div', {}, word, wordAdd), wordSaid);
  const words = el('details', { className: 'article-fold' }, wordsTitle, wordList, wordForm);
  role(wordList, 'list');
  word.setAttribute('aria-describedby', wordSaid.id);

  const rename = el('button', { type: 'button', className: 'plain', textContent: 'Renommer' }), remove = el('button', { type: 'button', className: 'plain', textContent: 'Retirer de ma liste' });
  const name = el('input', { id: 'article-name', type: 'text', maxLength: MAX_NAME, autocomplete: 'off', enterKeyHint: 'done' }), nameSaid = role(el('p', { className: 'hint', id: 'article-name-said' }), 'status');
  const nameForm = el('form', { id: 'article-name-form', className: 'field', hidden: true }, el('label', { htmlFor: name.id, textContent: 'Nom de l’article' }),
    el('div', {}, name, el('button', { type: 'submit', className: 'secondary', textContent: 'Enregistrer' })), nameSaid);
  rename.setAttribute('aria-controls', nameForm.id); rename.setAttribute('aria-expanded', 'false');
  name.setAttribute('aria-describedby', nameSaid.id);
  const tools = el('div', { className: 'article-tools' }, rename, remove);
  const source = credit();
  const element = el('div', { className: 'article-view' }, back, title, top, need, told, list.element, words, tools, nameForm, source);

  const next = el('a', { className: 'primary' }), search = el('button', { type: 'button', className: 'primary', textContent: 'Chercher les prix' });
  const tryWord = el('button', { type: 'submit', className: 'primary', textContent: 'Chercher ce mot' }), stores = el('a', { className: 'primary', href: '#magasins', textContent: 'Choisir mes magasins' });
  const home = el('a', { className: 'secondary', href: '/' });
  tryWord.setAttribute('form', wordForm.id);
  const bar = el('div', {}, next, search, tryWord, stores, home);

  const current = () => session.items.find(item => item.id === id);
  const still = steady(element);
  /** @param {string} message */
  const say = message => { said = message; };

  /** Asks the stores for this article. @param {Item} item */
  const ask = async item => {
    refusal = '';
    if (!session.stores.length) { go('magasins'); return; }
    const why = await session.search({ items: [item] });
    // What is missing is given where the stores are chosen.
    if (why === 'stores') { go('magasins'); return; }
    if (id === item.id) { refusal = WHY[why] ?? ''; update(); }
  };
  for (const button of [search, missing]) button.addEventListener('click', event => {
    const item = current();
    if (!item) return;
    // The button goes away: the focus goes to what says where the search is.
    ignoreSecondTap(event); title.focus({ preventScroll: true });
    void ask(item);
  });

  // The quantity wanted. It is saved when the field is left or Enter is pressed, and also when the visitor goes on without
  // leaving it: some browsers leave the focus in a field while a link or a button is pressed.
  /** @param {Item} item */
  const typed = item => { const read = typedNeed(amount.value, /** @type {Choice} */ (unit.value)); return { ...read, same: !read.refusal && (read.need?.amount === item.need?.amount && read.need?.unit === item.need?.unit) }; };
  /** @param {string} text @param {boolean} [refused] */
  const sayNeed = (text, refused = false) => { write(needSaid, text); if (refused) amount.setAttribute('aria-invalid', 'true'); else amount.removeAttribute('aria-invalid'); };
  /** @param {Item} item */
  const fill = item => {
    const fields = needFields(item.need, chosen);
    amount.value = filled = fields.amount; unit.value = chosen = fields.choice;
    amount.placeholder = fields.choice === 'pack' ? '1' : '';
  };
  const keepNeed = () => {
    const item = current();
    if (!item) return;
    const { need: wanted, choice, refusal: why, same } = typed(item);
    if (why) { sayNeed(why, true); return; }
    chosen = choice;
    if (!same) session.change(items => setNeed(items, item.id, wanted));
    sayNeed('');
    fill({ ...item, need: wanted ?? undefined });
  };
  need.addEventListener('submit', event => { event.preventDefault(); keepNeed(); });
  amount.addEventListener('change', keepNeed);
  unit.addEventListener('change', () => { chosen = /** @type {Choice} */ (unit.value); amount.placeholder = chosen === 'pack' ? '1' : ''; if (amount.value.trim()) keepNeed(); });
  /** What is typed and not saved yet is saved as the visitor goes on. */
  const leave = () => { if (amount.value !== filled && element.isConnected) keepNeed(); };
  document.addEventListener('click', ({ target }) => { if (!(target instanceof Node) || !need.contains(target)) leave(); }, true);
  for (const type of ['hashchange', 'popstate', 'pagehide']) addEventListener(type, leave);

  /** The products the visitor wants, after a box changed. @param {string} product What a tick keeps. @param {HTMLInputElement} box */
  const tick = (product, box) => {
    const item = current();
    if (!item || !now) return;
    // What the site proposes is not ticked: the first tick makes a choice of its own.
    const own = item.chosen ? item.references : [], ids = new Set(own.map(tickOf));
    // Two products that a retailer gives one number: only one of them can be kept.
    const number = now.products.get(product)?.id ?? remembered.get(product)?.id, twin = box.checked ? own.find(reference => reference.id === number && tickOf(reference) !== product) : undefined;
    if (twin) ids.delete(tickOf(twin));
    if (!box.checked) ids.delete(product);
    else if (ids.size >= MAX_REFERENCES) { box.checked = false; say(`${MAX_REFERENCES} produits cochés\u00a0: c’est le plus possible.`); update(); return; }
    else ids.add(product);
    // What the stores show now is kept with its prices of today; what they do not show any more, as it was.
    const fresh = new Map(asReferences([...now.products.values()].filter(shown => ids.has(shown.key)), now.shown).map(reference => [tickOf(reference), reference]));
    const before = new Set(own.map(tickOf)), back = remembered.get(product);
    const references = [...own.filter(reference => ids.has(tickOf(reference))).map(reference => fresh.get(tickOf(reference)) ?? reference),
      ...[...fresh.values()].filter(reference => !before.has(tickOf(reference))), ...(back && ids.has(product) && !before.has(product) && !fresh.has(product) ? [back] : [])];
    session.change(items => choose(items, item.id, references));
    say(twin ? `«\u00a0${twin.name}\u00a0» n’est plus coché\u00a0: les magasins donnent le même numéro aux deux produits.` : !references.length ? 'Plus rien de coché\u00a0: le site propose de nouveau.' : !item.chosen ? 'C’est noté\u00a0: seuls vos choix comptent.' : '');
  };
  accept.addEventListener('click', event => {
    const item = current();
    if (!item || item.chosen || !item.references.length) return;
    ignoreSecondTap(event);
    session.change(items => choose(items, item.id, item.references));
    say('C’est noté.'); title.focus({ preventScroll: true });
  });

  // Other words to try for the same article.
  /** @param {string} text @param {boolean} [refused] */
  const sayWord = (text, refused = false) => { write(wordSaid, text); if (refused) word.setAttribute('aria-invalid', 'true'); else word.removeAttribute('aria-invalid'); };
  wordForm.addEventListener('submit', event => {
    event.preventDefault();
    const item = current(), tried = itemWord(word.value);
    if (!item) return;
    if (!tried) { sayWord('Écrivez un mot d’au moins deux caractères.', true); word.focus(); return; }
    const list = session.change(items => addWord(items, item.id, tried)), changed = list.find(other => other.id === item.id);
    if (!changed || changed.words.length === item.words.length) { sayWord(item.words.length >= MAX_WORDS ? `${MAX_WORDS} autres mots au plus.` : `«\u00a0${tried}\u00a0» est déjà cherché pour cet article.`, true); word.focus(); return; }
    word.value = '';
    sayWord(session.running ? `«\u00a0${tried}\u00a0» ajouté. Il sera cherché à la prochaine recherche.` : `«\u00a0${tried}\u00a0» ajouté.`);
    if (!session.running) void ask(changed);
  });
  /** @param {Item} item */
  const drawWords = item => {
    const lines = new Map([...wordList.children].map(line => [/** @type {HTMLElement} */ (line).dataset.word, /** @type {HTMLElement} */ (line)]));
    place(wordList, item.words.map(text => {
      const known = lines.get(text);
      if (known) return known;
      const out = el('button', { type: 'button', className: 'plain', textContent: 'Retirer' }), line = el('li', {}, el('span', { textContent: text }), out);
      out.setAttribute('aria-label', `Retirer le mot «\u00a0${text}\u00a0»`);
      line.dataset.word = text;
      out.addEventListener('click', () => {
        const at = [...wordList.children].indexOf(line);
        session.change(items => removeWord(items, id, text));
        sayWord(`«\u00a0${text}\u00a0» retiré.`);
        // To the word that takes its place, or to the field.
        queueMicrotask(() => /** @type {HTMLElement} */ (wordList.children[at]?.querySelector('button') ?? (wordForm.hidden ? wordsTitle : word)).focus());
      });
      return line;
    }));
    wordList.hidden = !item.words.length;
    wordForm.hidden = item.words.length >= MAX_WORDS;
    write(wordsTitle, item.words.length ? `Autres mots (${item.words.length})` : 'Autres mots');
  };

  // The name.
  /** @param {boolean} open */
  const naming = open => { renaming = open; nameForm.hidden = !open; rename.setAttribute('aria-expanded', String(open)); };
  rename.addEventListener('click', () => {
    const item = current();
    if (!item) return;
    naming(!renaming); write(nameSaid, '');
    if (renaming) { name.value = item.name; name.focus(); name.select(); }
  });
  nameForm.addEventListener('submit', event => {
    event.preventDefault();
    const item = current(), wanted = itemName(name.value);
    if (!item) return;
    const why = !wanted ? 'Écrivez au moins deux caractères.' : named(session.items, wanted, item.id) ? `«\u00a0${wanted}\u00a0» est déjà dans la liste.` : '';
    if (why) { write(nameSaid, why); name.setAttribute('aria-invalid', 'true'); name.focus(); return; }
    name.removeAttribute('aria-invalid');
    if (wanted !== item.name) session.change(items => renameItem(items, item.id, wanted));
    if (wanted !== item.name) say(`Renommé en «\u00a0${wanted}\u00a0».`);
    naming(false); rename.focus();
    update();
  });
  remove.addEventListener('click', () => {
    const item = current(), at = session.items.findIndex(other => other.id === id);
    if (!item) return;
    session.change(items => removeItem(items, item.id));
    // The list says it, and offers to put it back.
    Object.assign(session, { removed: { item, at } });
    go('');
  });

  /** @param {Item} item @param {ReadonlySet<string>} ids The products ticked. @param {ReadonlyMap<string, import('./product-line.js').Line>} lines */
  const asking = (item, ids, lines) => {
    /** @type {typeof questions} */
    const kept = new Map();
    /** @type {Map<string, HTMLElement>} */
    const under = new Map();
    const { need: wanted } = item;
    if (!wanted || wanted.unit === 'pack') { questions = kept; return under; }
    const by = wanted.unit;
    for (const line of lines.values()) {
      const reference = item.references.find(other => tickOf(other) === line.id);
      if (!reference || !ids.has(line.id)) continue;
      const content = contentOf(reference, by), key = `${by} ${line.key}`, known = questions.get(key);
      if (!known && !toAsk(content) && !content.said && !content.other) continue;
      const question = known ?? holdsLine(by, held => { session.change(items => setHolds(items, id, reference.id, by, held)); });
      question.show(line.name, content);
      kept.set(key, question); under.set(line.key, question.element);
    }
    questions = kept;
    return under;
  };

  const draw = () => {
    const item = current(), columns = !!document.querySelector('main[data-columns]');
    for (const node of [need, told, list.element, words, tools]) node.hidden = !item;
    if (!item) {
      // Somebody who shares the list took it out: the focus does not stay on what goes away.
      if (title.textContent !== 'Article retiré' && (element.contains(document.activeElement) || bar.contains(document.activeElement))) title.focus({ preventScroll: true });
      write(title, 'Article retiré'); write(lead, 'Cet article n’est plus dans votre liste.'); write(state, ''); lead.hidden = false;
      accept.hidden = missing.hidden = source.hidden = next.hidden = search.hidden = tryWord.hidden = stores.hidden = true; naming(false);
      home.hidden = false; home.className = 'primary'; write(home, 'Revenir à ma liste');
      return;
    }
    now = found(session, item);
    const { shown, unit: by, names, lines, keys } = now, busy = searching(session, item), products = lines.size;
    // What the visitor ticked and no store shows now is still theirs: it stays, as it was last seen.
    for (const reference of item.references) remembered.set(tickOf(reference), reference);
    const on = new Set([...now.products.values()].map(product => product.key)), ids = new Set(item.references.map(tickOf));
    // On screen under the number of a retailer, and named by its EAN since then: it is the same product, in the same place.
    /** @type {Map<string, string>} */
    const coded = new Map([...now.products.values()].flatMap(({ key, id, sales }) => (id.startsWith('ean:') ? sales.flatMap(({ store, offer }) => (offer.reference ? [/** @type {const} */ ([`${store.brand}:${offer.reference}`, key])] : [])) : [])));
    for (const number of [...coded.keys(), ...item.references.flatMap(({ numbers = [] }) => numbers)]) if (on.has(number) || ids.has(number)) coded.delete(number); else remembered.delete(number);
    if (placed && coded.size) placed = renamed(placed, coded);
    const kept = [...remembered.values()].filter(reference => !on.has(tickOf(reference))).map(reference => referenceLine(reference, names, by));
    const all = new Map([...lines, ...kept.map(line => /** @type {const} */ ([line.key, line]))]);
    const frozen = busy && !!placed && placed.top.length + placed.rest.length + placed.away.length > 0;
    const order = JSON.stringify([keys, kept.map(line => line.key), frozen]);
    if (order !== sorting) {
      sorting = order;
      placed = arrange(placed, { ...keys, kept: kept.map(line => line.key) }, new Set([...all.values()].filter(line => ids.has(line.id)).map(line => line.key)), frozen);
    }
    const seen = JSON.stringify(shown.map(({ store, result }) => [store.key, result.observedAt, result.items.length]));
    if (seen !== enriched) { enriched = seen; session.enrich(shown); }

    write(title, item.name);
    const unread = !shown.length, nothing = !unread && !products && !busy, noStores = !session.stores.length;
    write(lead, noStores ? 'Choisissez vos magasins pour voir les prix.' : unread ? (!session.recalled || busy ? '' : item.references.length ? 'Derniers prix connus.' : pricesGiven(session, sharing) ? 'Pas encore de prix ici. Si un autre appareil l’a déjà cherché, le produit est peut-être à choisir là-bas.' : 'Les prix ne sont pas encore cherchés.')
      : nothing ? `Rien trouvé dans ${some(shown.length, 'magasin')}.` : !products ? ''
      : `Du moins cher ${by ? `${PER[by]} ` : ''}au plus cher. Cochez tout ce qui vous va.`);
    const failed = unanswered(session), full = ids.size >= MAX_REFERENCES ? `${MAX_REFERENCES} produits cochés\u00a0: c’est le plus possible.` : '';
    write(state, busy ? `${progress(session)}${products ? ' Vous pouvez déjà cocher.' : ''}` : [refusal, failed].filter(Boolean).join(' '));
    lead.hidden = busy;
    accept.hidden = item.chosen || !item.references.length;
    missing.hidden = busy || !!session.running || unread || nothing || noStores || session.todo([item]) === 0;
    write(missing, shown.length < session.stores.length ? 'Chercher les prix manquants' : 'Mettre à jour les prix');
    write(told, said || full);

    if (!need.contains(document.activeElement) && amount.value === filled) fill(item);
    const stand = columnsOf(session, shown, kept);
    list.show({ lines: all, placed: placed ?? { top: [], rest: [], away: [] }, columns: stand, table: roomy(element, stand),
      ticked: ids, proposed: !item.chosen, name: item.name, under: asking(item, ids, all) });

    drawWords(item);
    // Nothing found: the way out is another word, and it is there without being looked for.
    if (nothing && !opened) words.open = true;
    opened = nothing;
    write(wordLabel, nothing ? 'Essayer un autre mot' : 'Ajouter un mot à chercher aussi');
    word.placeholder = nothing ? '' : 'Par exemple une marque';
    const trying = nothing && !wordForm.hidden;
    wordAdd.hidden = trying;
    if (trying && !wordSaid.textContent) write(wordSaid, 'Les autres articles ne changent pas.');
    source.hidden = ![...all.values()].some(line => line.score);

    const after = following(session.items, item.id), asks = unread && !busy && !noStores && session.recalled;
    stores.hidden = !noStores; search.hidden = !asks; tryWord.hidden = !trying || noStores;
    next.hidden = !after || noStores || asks || trying;
    if (after) { write(next, `Suivant\u00a0: ${after.name}`); next.href = `#article=${encodeURIComponent(after.id)}`; }
    // The list stands beside the article on a wide window.
    home.hidden = columns;
    home.className = [next, search, tryWord, stores].every(other => other.hidden) ? 'primary' : trying ? 'secondary' : 'secondary article-home';
    write(home, trying ? 'Garder sans prix' : 'Revenir à ma liste');
  };
  const update = () => still(draw);
  // What stands beside the view, and how wide it is, change what it shows.
  const watch = new MutationObserver(() => update());
  let watched = false;
  onWidth(element, update);

  return {
    element, bar, update,
    title: () => current()?.name ?? 'Article retiré',
    open(param) {
      leave();
      id = param; placed = null; sorting = enriched = refusal = said = ''; chosen = undefined; opened = false; now = null;
      remembered.clear(); questions = new Map(); list.fold(); naming(false);
      words.open = false; word.value = ''; sayWord(''); sayNeed(''); write(nameSaid, '');
      const item = current();
      if (item) fill(item);
      const main = watched ? null : element.closest('main');
      if (main) { watched = true; watch.observe(main, { attributes: true, attributeFilter: ['data-columns'] }); }
      draw();
    },
  };
}
