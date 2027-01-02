import { describe, expect, it } from 'vitest';
import type { Facts } from '../public/app/off.js';
import type { Offer } from '../public/app/products.js';
import { MADES, bannedWords, comparing, heldLabel, judge, measures, readRules, rulesLabel, sortLabel, sortUnit, type Rules } from '../public/app/rules.js';

const facts = (more: Partial<Facts> = {}): Facts => ({ nutriscore: null, nova: null, ecoscore: null, categories: [], labels: [], ...more });
const says = (rules: Rules, name: string, answer?: Facts | 'absent' | 'unusable', brand = '') => judge(rules)([{ name, brand }], answer);
const out = (word: string, name: string, brand = '') => says({ banned: [word] }, name, undefined, brand) === 'out';

describe('a banned word', () => {
  it('puts aside the products that have it, whatever its case, accents, ligatures and plural', () => {
    for (const [word, name] of [['caille', 'Œufs de cailles x12'], ['Cailles', 'OEUFS DE CAILLE'], ['bœuf', 'Ravioli au boeuf'], ['pate', 'Pâté de campagne'], ['plein air', 'Œufs plein air'], ['1664', 'Bière 1664']] as const)
      expect(out(word, name), `${word}: ${name}`).toBe(true);
  });
  it('is a whole word, and several ones follow each other', () => {
    for (const [word, name] of [['caille', 'Fromage caillebotte'], ['plein air', 'Air frais, plein de goût'], ['pâtes', 'Pâté de campagne'], ['lait', 'Laitue']] as const) expect(out(word, name), `${word}: ${name}`).toBe(false);
  });
  it('is looked for in the brand too, and in the name that any store gives', () => {
    expect(out('Exemple', 'Lait entier', 'Exemple, Autre')).toBe(true);
    expect(judge({ banned: ['caille'] })([{ name: 'Œufs x12', brand: '' }, { name: 'Œufs de caille', brand: '' }], undefined)).toBe('out');
  });
  it('does not count after « sans », unless « sans » is banned with it', () => {
    for (const [word, name] of [['sucre', 'Yaourt sans sucre'], ['sucre', 'Compote sans sucres ajoutés'], ['sucre', 'Biscuit sans sel ni sucre'], ['palme', 'Pâte à tartiner sans huile de palme'], ['porc', 'Bonbons sans gélatine de porc']] as const) expect(out(word, name), `${word}: ${name}`).toBe(false);
    // « sans » counts for what it stands before, not for what follows.
    for (const [word, name] of [['porc', 'Saucisson sans nitrite de porc'], ['canard', 'Terrine sans conservateur de canard'], ['poulet', 'Bouillon sans gluten de poulet']] as const) expect(out(word, name), `${word}: ${name}`).toBe(true);
    expect(out('sucre', 'Biscuit sans huile de palme ni sucre')).toBe(false);
    for (const name of ['Coca-Cola Zéro sucres', 'Coca-Cola sans sucres', 'Jus sans ajout de sucre']) expect(out('sucre', name), name).toBe(false);
    for (const [word, name] of [['sucre', 'Sucre en poudre'], ['zéro', 'Coca-Cola Zéro'], ['citron', 'Soda zéro citron'], ['gras', 'Foie gras']] as const) expect(out(word, name), `${word}: ${name}`).toBe(true);
    expect(out('Pellegrino', 'San Pellegrino eau gazeuse')).toBe(true);
    expect(out('sans sucre', 'Yaourt sans sucre')).toBe(true);
    expect(out('sucre', 'Yaourt au sucre, sans colorant')).toBe(true);
  });
  it('is kept once, ten at most, and never without anything to compare', () => {
    expect(bannedWords(['caille', ' Cailles ', '', '!?', 3, 'x'.repeat(41), 'surprise'])).toEqual(['caille', 'surprise']);
    expect(bannedWords(Array.from({ length: 15 }, (_, at) => `mot${String.fromCharCode(97 + at)}`))).toHaveLength(10);
  });
});

describe('what a product is made of', () => {
  it('comes from its record', () => {
    expect(says({ made: ['bio'] }, 'Lait', facts({ labels: ['en:organic'] }))).toBe('fits');
    expect(says({ made: ['bio'] }, 'Lait', facts())).toBe('out');
    for (const [made, yes, no] of [['additifs', { additives: 0 }, { additives: 2 }], ['palme', { palm: false }, { palm: true }], ['transforme', { nova: 3 }, { nova: 4 }], ['vegan', { diet: 'vegan' }, { diet: 'vegetarian' }],
      ['vegetarien', { diet: 'maybe' }, { diet: 'neither' }]] as const) {
      expect(says({ made: [made] }, 'Biscuit', facts(yes)), made).toBe('fits');
      expect(says({ made: [made] }, 'Biscuit', facts(no)), made).toBe('out');
      expect(says({ made: [made] }, 'Biscuit', facts()), made).toBe('unknown');
    }
    expect(says({ made: ['vegan'] }, 'Biscuit', facts({ diet: 'maybe' }))).toBe('unknown');
  });
  it('comes from its name too, and is not guessed without either', () => {
    expect(says({ made: ['bio'] }, 'Lait BIO entier', 'absent')).toBe('fits');
    expect(says({ made: ['gluten'] }, 'Pâtes sans gluten', facts())).toBe('fits');
    for (const answer of ['absent', 'unusable', undefined] as const) for (const made of MADES) expect(says({ made: [made] }, 'Biscuit', answer)).toBe('unknown');
    expect(says({ made: ['bio'] }, 'Biologie pour tous', 'absent')).toBe('unknown');
    for (const [made, name] of [['vegetarien', 'Steak non végétarien'], ['bio', 'Lessive non-bio']] as const) expect(says({ made: [made] }, name, 'absent')).toBe('unknown');
  });
  it('has a limit for sugar, salt and fat, and one for the Nutri-Score', () => {
    expect([4.5, 5, 5.5].map(sugar => says({ most: { sugar: 5 } }, 'Yaourt', facts({ sugar })))).toEqual(['fits', 'fits', 'out']);
    expect(says({ most: { sugar: 0 } }, 'Yaourt', facts({ sugar: 0 }))).toBe('fits');
    expect((['a', 'b', 'c', null] as const).map(nutriscore => says({ score: 'b' }, 'Yaourt', facts({ nutriscore })))).toEqual(['fits', 'fits', 'out', 'unknown']);
  });
  it('is refused by what is known, whatever is not', () => {
    expect(says({ made: ['bio'], most: { sugar: 5 } }, 'Yaourt bio', facts({ sugar: 12 }))).toBe('out');
    expect(says({ score: 'a', most: { sugar: 5 } }, 'Yaourt', facts({ nutriscore: 'a' }))).toBe('unknown');
    expect(says({ banned: ['yaourt'], most: { sugar: 5 } }, 'Yaourt')).toBe('out');
  });
});

describe('the order', () => {
  const offer = (price: number | null, unit = '') => ({ offer: { available: price !== null, price, unit_price_label: unit } as Offer });
  const product = (name: string, price: number | null, unit: string, answer?: Facts) => ({ name, ...measures([offer(price, unit)], answer) });
  const all = [product('b dear', 3, '6 €/kg', facts({ nutriscore: 'b', sugar: 3 })), product('a dear', 4, '8 €/kg', facts({ nutriscore: 'a', sugar: 9 })), product('unknown', 1, '2 €/kg'),
    product('a cheap', 2, '4 €/kg', facts({ nutriscore: 'a', sugar: 4 })), product('a same', 1.5, '4 €/kg', facts({ nutriscore: 'a' }))];
  const names = (...sort: Parameters<typeof comparing>[0]) => [...all].sort(comparing(sort, 'g')).map(({ name }) => name);
  it('goes from one thing to the next between those that are equal, and puts last what is not known', () => {
    expect(names('score', 'unit', 'price')).toEqual(['a same', 'a cheap', 'a dear', 'b dear', 'unknown']);
    expect(names('sugar')).toEqual(['b dear', 'a cheap', 'a dear', 'unknown', 'a same']);
    expect(names('price')[0]).toBe('unknown');
  });
  it('compares the unit that was chosen, otherwise the one of most products', () => {
    const both = measures([offer(3, '6 €/kg'), offer(2, '0,50 €/pièce')], undefined), piece = measures([offer(9, '0,20 €/pièce')], undefined);
    expect(comparing(['unit:piece'], 'g')(both, piece)).toBe(1);
    expect(comparing(['unit'], 'g')(both, piece)).toBe(-1);
    expect([sortUnit({ sort: ['score', 'unit:piece'] }, 'g'), sortUnit({ sort: ['unit'] }, 'g'), sortUnit(undefined, null)]).toEqual(['piece', 'g', null]);
  });
  it('takes no account of what is not on sale', () => {
    expect(measures([offer(null, '1 €/kg'), offer(3, '6 €/kg')], undefined)).toMatchObject({ price: 3, units: new Map([['g', 6 / 1_000_000]]) });
  });
});

describe('rules that were saved or received', () => {
  it('are read again as they are written, and what is unreadable is left out alone', () => {
    const rules: Rules = { unnamed: true, banned: ['caille'], made: ['bio', 'gluten'], score: 'b', most: { sugar: 5.5, salt: 0 }, sort: ['score', 'unit:g', 'price'] };
    expect(JSON.stringify(readRules(JSON.parse(JSON.stringify(rules))))).toBe(JSON.stringify(rules));
    expect(readRules({ unnamed: 'yes', banned: 'caille', made: ['gluten', 'inconnu', 'bio', 'bio'], score: 'e', most: { sugar: -1, salt: '3', fat: 101 }, sort: ['couleur', 'price', 'price'], more: 1 })).toEqual({ made: ['bio', 'gluten'], sort: ['price'] });
    for (const nothing of [null, undefined, 3, [], {}, { banned: [] }, { most: {} }]) expect(readRules(nothing)).toBeUndefined();
  });
  it('are said in a line', () => {
    expect(rulesLabel({ banned: ['caille'], made: ['bio'], score: 'b', most: { sugar: 5.5 } })).toBe('Jamais «\u00a0caille\u00a0» · Bio · Nutri-Score B ou mieux · Sucres\u00a0: 5,5\u00a0g au plus');
    expect(rulesLabel(undefined)).toBe('');
    expect(sortLabel(['score', 'unit:g', 'price'])).toBe('Nutri-Score, puis prix au kilo, puis prix');
    expect([heldLabel({ sort: ['sugar'] }, facts({ sugar: 4, salt: 1 })), heldLabel({ most: { salt: 1 } }, facts({ sugar: 4, salt: 1 })), heldLabel({}, facts({ sugar: 4 }))]).toEqual(['Sucres\u00a04\u00a0g au plus', 'Sel\u00a01\u00a0g au plus', '']);
  });
});
