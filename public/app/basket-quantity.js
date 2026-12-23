// @ts-check
/* The quantity wanted for an article, and what one package of each of its references holds, in the window of
 * that article. Nothing is saved when a field merely loses the focus: what depends on it would be redrawn under
 * the pointer of the visitor, who would miss the button being clicked. */
import { el } from './dom.js';
import { UNITS, amountLabel, isUnit, likelyUnit, needLabel, toAsk, typedAmount } from './quantity.js';

/** @typedef {import('./basket.js').Article} Article */
/** @typedef {import('./quantity.js').Unit} Unit */
/** @typedef {import('./selection.js').Reference} Reference */
/** Saves what was typed, and says why when it could not. `outdated` says that the visitor leaves it without validating
 * it, and that the value saved is newer. @typedef {(raw: string, unit: Unit, outdated: boolean) => string} Save */

const unitName = { g: 'g', ml: 'ml', piece: 'pièces' };
const perPackage = { g: 'Grammes par contenant', ml: 'Millilitres par contenant', piece: 'Pièces par contenant' };
/** What the unit price is given for. */
const per = { g: 'prix au kilo', ml: 'prix au litre', piece: 'prix à la pièce' };

/** What was typed, as the basket writes it: "1 000" is "1000". What is refused stays as it is.
 * @param {string} raw @param {string} unit */
const plain = (raw, unit) => String((isUnit(unit) ? typedAmount(raw, unit).amount : null) ?? raw.trim());

/** @param {string} id */
const field = id => el('input', { id, type: 'text', inputMode: 'numeric', autocomplete: 'off', enterKeyHint: 'done', maxLength: 12 });

/** The words under a field: always there, so that what they become is read out.
 * @param {HTMLInputElement} input @param {string} id @param {string} [question] The id of what the field answers. */
function words(input, id, question = '') {
  const element = el('p', { id, className: 'hint' });
  element.setAttribute('role', 'status');
  input.setAttribute('aria-describedby', `${question} ${id}`.trim());
  /** @param {string} text @param {boolean} [refused] */
  const say = (text, refused = false) => {
    if (element.textContent !== text) element.textContent = text;
    element.classList.toggle('refusal', refused);
    input.setAttribute('aria-invalid', String(refused));
  };
  return { element, say };
}

/** The quantity wanted for the article. @param {Save} save */
export function needForm(save) {
  const amount = field('article-amount'), unit = el('select', { id: 'article-unit', ariaLabel: 'Unité de la quantité voulue' });
  unit.append(...UNITS.map(value => el('option', { value, textContent: unitName[value] })));
  const button = el('button', { type: 'submit', className: 'secondary', textContent: 'Valider', ariaLabel: 'Valider la quantité voulue' });
  const { element: status, say } = words(amount, 'article-need');
  const element = el('form', { className: 'need' }, el('label', { htmlFor: amount.id, textContent: 'Quantité voulue' }),
    el('div', { className: 'amount' }, amount, unit, button), status);
  /** What the basket holds, in the words of the fields, and what is said of it. */
  let held = { amount: '', unit: '', said: '' };
  /** Whether the quantity saved changed while another one was being typed. */
  let moved = false;
  /** Something typed that is not saved yet. A unit alone says nothing. */
  const pending = () => plain(amount.value, unit.value) !== held.amount || (held.amount !== '' && unit.value !== held.unit);
  const fill = () => { amount.value = held.amount; unit.value = held.unit; moved = false; say(held.said); };
  const keep = (leaving = false) => {
    const chosen = unit.value;
    if (!pending() || !isUnit(chosen)) { say(held.said); return ''; }
    // Once saved, the article is shown again: `held` is then what was just typed.
    const outdated = leaving && moved, refusal = save(amount.value, chosen, outdated);
    // The number is right but the change was refused: leaving must not make it after all. A number typed for another
    // unit goes with it: "6 pièces" must not become 6 g.
    if (refusal && !outdated && held.amount && !typedAmount(amount.value, chosen).refusal) {
      if (chosen !== held.unit || !amount.value.trim()) amount.value = held.amount;
      unit.value = held.unit;
    }
    if (refusal) say(refusal, true); else fill();
    return refusal;
  };
  element.addEventListener('submit', event => {
    event.preventDefault();
    // The button rather than the field: a phone puts its keyboard away and shows the result.
    if (keep()) amount.focus(); else button.focus({ preventScroll: true });
  });
  unit.addEventListener('change', () => { if (amount.value.trim()) keep(); });
  // Back to what is saved: what is typed next is newer than it.
  amount.addEventListener('input', () => { if (!pending()) moved = false; });

  return {
    element,
    /** Saves what is being typed, when something is, as the visitor leaves it. */
    leave() { keep(true); },
    /** @param {Article} article @param {boolean} opening Whether what is being typed goes. */
    show(article, opening) {
      const typing = !opening && pending(), { need } = article, before = held;
      held = { amount: need ? String(need.amount) : '', unit: need?.unit ?? likelyUnit(article.references),
        said: need ? `Prix à payer pour ${needLabel(need)}, en contenants entiers. Lots et avantages de carte non comptés.`
          : 'Un nombre entier, pour savoir combien en acheter et à quel prix.' };
      const renewed = held.amount !== before.amount || held.unit !== before.unit;
      // Nothing new: a unit chosen before its number stays.
      if (opening || (!typing && renewed)) fill();
      // The prices below are those of the quantity held, whatever is being typed. A refusal stays as long as it is true.
      else if (isUnit(unit.value) && (renewed || !typedAmount(amount.value, unit.value).refusal)) say(held.said);
      // Without a quantity, the unit held is only the likely one.
      moved = pending() && (moved || (renewed && !!(held.amount || before.amount)));
    },
  };
}

let lines = 0;

/**
 * What one package of a reference holds: as the shops write it, as the visitor said it, or a question. The same line
 * is kept when the list around it is redrawn, with what is being typed in it.
 * @param {Unit} unit @param {Save} save An empty text goes back to what the shops write.
 */
export function contentLine(unit, save) {
  const id = `holds-${++lines}`;
  const said = el('span', { id: `${id}-said` }), change = el('button', { type: 'button', className: 'secondary', textContent: 'Modifier' });
  const input = field(id), button = el('button', { type: 'submit', className: 'secondary', textContent: 'Valider' });
  const { element: status, say } = words(input, `${id}-status`, said.id);
  const form = el('form', { id: `${id}-form` }, el('label', { htmlFor: id, textContent: perPackage[unit] }),
    el('div', { className: 'amount' }, input, button), status);
  const element = el('div', { className: 'content' }, el('p', {}, said, ' ', change), form);
  change.setAttribute('aria-controls', form.id);
  change.setAttribute('aria-describedby', said.id);
  /** @type {import('./quantity.js').Content | null} */
  let content = null;
  /** What the field held when it was filled in: anything else was typed. */
  let filled = '';
  /** The visitor's answer that is saved, and whether it changed while another one was being typed. */
  let answer = /** @type {number | null} */ (null), moved = false;
  let asked = false, editing = false;
  const arrange = () => {
    form.hidden = !asked && !editing;
    change.hidden = asked;
    change.setAttribute('aria-expanded', String(editing));
  };
  const pending = () => !form.hidden && plain(input.value, unit) !== filled;
  const fill = () => {
    if (!content) return;
    const { milli, said: theirs, proposal } = content;
    filled = String((asked && !theirs ? proposal : milli !== null && milli % 1000 === 0 ? milli / 1000 : null) ?? '');
    input.value = filled;
    moved = false;
    say(theirs ? 'Laissez vide pour revenir à ce qu’écrivent les magasins.' : asked && filled ? 'Proposé\u00a0: confirmez ou corrigez.' : 'À lire sur l’emballage.');
  };
  /** @returns {string} */
  const keep = (leaving = false) => {
    const refusal = save(input.value, unit, leaving && moved);
    if (refusal) say(refusal, true); else { editing = false; arrange(); fill(); }
    return refusal;
  };
  input.addEventListener('input', () => { if (!pending()) moved = false; });
  change.addEventListener('click', () => { editing = !editing; arrange(); fill(); if (editing) input.select(); });
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (asked && !input.value.trim()) say('Indiquez un nombre.', true);
    // A number that was proposed counts once it is confirmed, even as it is.
    else if ((asked || pending()) && !keep()) { change.focus({ preventScroll: true }); return; }
    else if (!asked && !pending()) { editing = false; arrange(); change.focus({ preventScroll: true }); return; }
    input.focus();
  });

  return {
    element,
    /** Where to go on from when the field that had the focus is hidden. */
    focus() { (change.hidden ? input : change).focus({ preventScroll: true }); },
    /** Saves what is being typed, when something is, as the visitor leaves it. */
    leave() { if (pending()) keep(true); },
    /** @param {Reference} reference @param {import('./quantity.js').Content} now What one package of it holds. */
    show(reference, now) {
      const typing = pending(), { milli, other, estimate, disputed } = now, before = answer;
      answer = now.said ? milli : null;
      content = now;
      asked = toAsk(now);
      /** @param {number} thousandths */
      const about = thousandths => `environ ${amountLabel(thousandths < 10_000 ? Math.max(1, Number(thousandths.toPrecision(2))) : Math.round(thousandths / 1000) * 1000, unit)}`;
      said.textContent = milli !== null && disputed.size
        ? `${[...disputed].map(([store, by]) => `Chez ${reference.prices.find(p => p.store === store)?.name}, le ${per[unit]} correspond à ${about(by)}`).join('. ')}, pas à ${amountLabel(milli, unit)}.`
        : milli !== null ? `Un contenant\u00a0: ${now.about ? 'environ ' : ''}${amountLabel(milli, unit)}${now.said ? ', d’après vous' : ''}`
        : other ? `Non calculé\u00a0: vendu en ${unitName[other]}, jamais converti en ${unitName[unit]}.`
        : unit === 'piece' ? 'Non calculé\u00a0: nombre de pièces à préciser.'
        : `Non calculé\u00a0: ${reference.quantity ? `« ${reference.quantity} » n’est pas assez clair.` : 'contenu non écrit.'}${estimate ? ` D’après le ${per[unit]}, ${about(estimate)}.` : ''}`;
      input.ariaLabel = `${perPackage[unit]}, ${reference.name}`;
      change.ariaLabel = `Modifier le contenu de ${reference.name}`;
      button.ariaLabel = `Valider le contenu de ${reference.name}`;
      arrange();
      moved = pending() && (moved || answer !== before);
      if (!typing) fill();
    },
  };
}
