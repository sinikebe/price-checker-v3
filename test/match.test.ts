import { describe, expect, it } from 'vitest';
import { proposal, sorted, type Facts } from '../public/app/match.js';
import type { Offer, Results } from '../public/app/products.js';
import type { Rules, Sort } from '../public/app/rules.js';
import type { Shown } from '../public/app/selection.js';
import { storeId, type Store } from '../public/app/stores.js';

const shop = (brand: string, key: string): Store => ({ brand, key, name: `Magasin ${key}`, address: '1 rue Exemple 75001 Paris', channel: 'drive', distance_km: 2,
  identification: 'store_id', services: [], searched_from: '75001 Paris' });
const u = shop('coursesu', 'u1'), inter = shop('intermarche', 'i1');
const today = '2026-12-25T09:00:00.000Z';
/** A barcode for each name, the same in every store. */
const codes = new Map<string, string>();
const ean = (name: string) => codes.get(name) ?? codes.set(name, `30000000${String(codes.size + 1).padStart(5, '0')}`).get(name)!;
const offer = (name: string, more: Partial<Offer> = {}): Offer => ({ ean: ean(name), ean_options: [], reference: '', name, brand: '', quantity: '', url: `https://www.coursesu.com/p/${ean(name)}`,
  price: 2, available: true, unit_price_label: '4,00 €/kg', ...more });
const show = (store: Store, ...items: (string | Offer)[]): Shown => ({ store, result: { items: items.map(item => (typeof item === 'string' ? offer(item) : item)), partial: false, skipped: 0, catalogue: false, observedAt: today } satisfies Results });
const item = (name: string, ...words: string[]) => ({ name, words });
/** The names of each part, in its order. */
const parts = (name: string | ReturnType<typeof item>, shown: Shown[], facts?: Facts) => {
  const { main, more, away } = sorted(typeof name === 'string' ? item(name) : name, shown, facts);
  return [main, more, away].map(products => products.map(product => product.sales[0]!.offer.name));
};
const sure = (name: string, product: string, ...others: string[]) => parts(name, [show(u, product, ...others)])[0]!.includes(product);
/** Records of Open Food Facts by the name of the product. */
const records = (known: Record<string, string[] | 'absent' | 'unusable'>): Facts => code => {
  const [name] = [...codes].find(([, own]) => own === code) ?? [], answer = name === undefined ? undefined : known[name];
  return Array.isArray(answer) ? { nutriscore: null, nova: null, ecoscore: null, categories: answer, labels: [] } : answer;
};

describe('what names an article', () => {
  it('sets away what a shop shows besides it', () => {
    expect(parts('œufs', [show(u, 'Œufs frais', 'Beurre doux', 'Emmental râpé')])).toEqual([['Œufs frais'], [], ['Beurre doux', 'Emmental râpé']]);
  });
  it('reads words without their case, their accents, their ligatures or their plural', () => {
    for (const [asked, name] of [['oeufs', 'Œufs frais'], ['œufs', 'OEUFS FRAIS'], ['Œuf', 'Oeufs frais'], ['cafe', 'Café moulu'], ['café', 'CAFE MOULU'], ['gateau', 'Gâteaux secs'], ['yaourt', 'Yaourts nature']] as const)
      expect(sure(asked, name), `${asked}: ${name}`).toBe(true);
    // Not a word that only begins or ends like it.
    expect(parts('lait', [show(u, 'Laitue iceberg', 'Chocolaté')])[2]).toEqual(['Laitue iceberg', 'Chocolaté']);
  });
  it('wants every word that counts of what is asked, and none of the small ones', () => {
    expect(parts('jus d’orange', [show(u, 'Jus d\'orange sans pulpe', 'Jus orange', 'Jus de pomme', 'Oranges à jus', 'Orange')])).toEqual([['Jus d\'orange sans pulpe', 'Jus orange'], ['Oranges à jus'], ['Jus de pomme', 'Orange']]);
    expect(parts('le lait', [show(u, 'Lait entier')])[0]).toEqual(['Lait entier']);
  });
  it('takes no account of numbers and amounts, in what is asked nor in a name', () => {
    expect(parts('6 œufs', [show(u, '12 œufs frais', 'Œufs x6', '500g Œufs', '1,5 l Œufs liquides')])[0]).toHaveLength(4);
    expect(parts('lait 1 l', [show(u, 'Lait entier', 'Eau 1 l')])).toEqual([['Lait entier'], [], ['Eau 1 l']]);
  });
  it('finds by its digits an article that is made of digits only', () => {
    expect(parts('1664', [show(u, '1664 blonde 6x25cl', 'Bière 1664 blonde', 'Bière blonde 1,664 l', offer('Bière blonde', { brand: '1664' }), 'Bière 16 64')]))
      .toEqual([['1664 blonde 6x25cl', 'Bière blonde'], ['Bière 1664 blonde'], ['Bière blonde 1,664 l', 'Bière 16 64']]);
  });
  it('takes any of the other words of the item instead of its name', () => {
    expect(parts(item('fromage râpé', 'emmental râpé', 'gruyère'), [show(u, 'Emmental râpé', 'Fromage râpé', 'Gruyère suisse', 'Emmental en tranches', 'Comté')]))
      .toEqual([['Emmental râpé', 'Fromage râpé', 'Gruyère suisse'], [], ['Emmental en tranches', 'Comté']]);
  });
});

describe('an evident product', () => {
  it('has the article in the head of its name: what comes after « au », « goût », « pour »… only tells what is in it', () => {
    for (const name of ['Chocolat au lait', 'Biscuits aux œufs et au lait', 'Brioche à la crème et lait', 'Riz à l’eau ou lait', 'Dessert avec lait', 'Boisson sans lait', 'Bonbons goût lait', 'Glace saveur lait', 'Savon parfum lait',
      'Crème façon lait', 'Biberon pour lait', 'Café en lait', 'Thé, lait', 'Biscuit (lait)', 'Gâteau - lait', 'Biscuits fourrés lait', 'Céréales sauce lait'])
      expect(parts('lait', [show(u, name, 'Dessert lait')]), name).toEqual([['Dessert lait'], [name], []]);
  });
  it('begins with it: behind another word, the product is something else as long as one begins with it', () => {
    expect(parts('poulet', [show(u, 'Bouillon de poulet', 'Poulet fermier', 'Sandwich poulet')])).toEqual([['Poulet fermier'], ['Bouillon de poulet', 'Sandwich poulet'], []]);
    expect(parts('pain de mie', [show(u, 'Pain de mie complet', 'Grand pain de mie', 'Toasts de pain de mie')])).toEqual([['Pain de mie complet', 'Grand pain de mie'], ['Toasts de pain de mie'], []]);
  });
  it('begins with it as well when it begins with the first word asked and has the others in its head', () => {
    expect(parts('lait demi-écrémé', [show(u, 'Lait UHT demi-écrémé', 'Lait demi-écrémé', 'Lait bio demi écrémé 1 l', 'Lait UHT au goût demi-écrémé', 'Écrémé UHT lait demi', 'Lait, demi-écrémé', 'Boisson lait demi-écrémé')]))
      .toEqual([['Lait UHT demi-écrémé', 'Lait demi-écrémé', 'Lait bio demi écrémé 1 l'], ['Lait UHT au goût demi-écrémé', 'Écrémé UHT lait demi', 'Lait, demi-écrémé', 'Boisson lait demi-écrémé'], []]);
    expect(parts('lait bio', [show(u, 'Lait demi-écrémé bio', 'Yaourt au lait bio')])).toEqual([['Lait demi-écrémé bio'], ['Yaourt au lait bio'], []]);
  });
  it('begins with it when it begins with the very words asked, connecting words included', () => {
    for (const [asked, name, other] of [['sucre en poudre', 'Sucre en poudre 1 kg', 'Sucre blanc'], ['pâte à tartiner', 'Pâte à tartiner noisette', 'Pâte brisée'], ['pain au chocolat', 'Pains au chocolat x8', 'Pain complet'],
      ['riz au lait', 'Riz au lait vanille', 'Riz long'], ['fromage à raclette', 'Fromage à raclette en tranches', 'Fromage râpé'], ['sel et poivre', 'Sel et poivre', 'Sel fin'], ['croquettes pour chat', 'Croquettes pour chat stérilisé', 'Croquettes de poisson'],
      ['café en grains', 'Le café en grains', 'Café moulu']] as const)
      expect(parts(asked, [show(u, name, other)]), asked).toEqual([[name], [], [other]]);
    // Without them between the words, the name says the same; with others between, less surely.
    expect(parts('chocolat au lait', [show(u, 'Chocolat lait noisettes', 'Chocolat au lait', 'Chocolat noir au lait', 'Lait au chocolat', 'Chocolat noir')])).toEqual([['Chocolat lait noisettes', 'Chocolat au lait'], ['Chocolat noir au lait', 'Lait au chocolat'], ['Chocolat noir']]);
    expect(parts('pâtes à tartiner', [show(u, 'Pâte à tartiner', 'Pâtes à tartiner')])).toEqual([['Pâtes à tartiner'], ['Pâte à tartiner'], []]);
  });
  it('may begin by how it is packed or counted, or by a word of praise, but not by « petit »', () => {
    for (const name of ['Boîte de 6 œufs', 'Lot de 2 boîtes d’œufs', 'La douzaine d’œufs', 'Les œufs', 'Gros œufs', 'Bio œufs', 'Véritables œufs', 'Plateau 30 œufs']) expect(sure('œufs', name, 'Œufs frais'), name).toBe(true);
    expect(parts('beurre', [show(u, 'Petit beurre', 'Plaquette de beurre', 'Pur beurre')])).toEqual([['Plaquette de beurre', 'Pur beurre'], ['Petit beurre'], []]);
  });
  it('is a thing whatever its first word: a « sauce tomate » is a sauce', () => {
    expect(parts('sauce tomate', [show(u, 'Sauce tomate basilic', 'Pâtes sauce tomate', 'Tomates pelées')])).toEqual([['Sauce tomate basilic'], ['Pâtes sauce tomate'], ['Tomates pelées']]);
    expect(parts('sans gluten', [show(u, 'Sans gluten pain')])[0]).toEqual(['Sans gluten pain']);
  });
  it('is not a mix: « et », « & » or a comma right after the article makes it one', () => {
    expect(parts('poulet', [show(u, 'Poulet & riz', 'Poulet et légumes', 'Poulet, pâtes, courgettes', 'Poulet + frites', 'Poulet rôti')])).toEqual([['Poulet rôti'], ['Poulet & riz', 'Poulet et légumes', 'Poulet, pâtes, courgettes', 'Poulet + frites'], []]);
    // After another word, the article is said: what follows adds to it.
    expect(sure('poulet', 'Poulet rôti et doré', 'Poulet fermier')).toBe(true);
  });
  it('has the plural that was asked: « pâte à tartiner » is less sure for « pâtes » than « pâtes fraîches »', () => {
    expect(parts('pâtes', [show(u, 'Pâte à tartiner', 'Pâtes fraîches', 'PATES COMPLETES', 'Pâte brisée')])).toEqual([['Pâtes fraîches', 'PATES COMPLETES'], ['Pâte à tartiner', 'Pâte brisée'], []]);
    // A singular asks for both.
    expect(parts('yaourt', [show(u, 'Yaourts nature', 'Yaourt nature')])[0]).toEqual(['Yaourts nature', 'Yaourt nature']);
  });
  it('keeps « pâté » and « pâtes » apart when both are written with their accents, and only then', () => {
    expect(parts('pâtes', [show(u, 'Pâtés de campagne', 'Pâtes fraîches', 'PATES AUX OEUFS')])).toEqual([['Pâtes fraîches', 'PATES AUX OEUFS'], [], ['Pâtés de campagne']]);
    expect(parts('pates', [show(u, 'Pâtés de campagne', 'Pâtes fraîches')])[0]).toEqual(['Pâtés de campagne', 'Pâtes fraîches']);
    expect(parts('thé', [show(u, 'The vert', 'Thé noir', 'Thè glacé')])).toEqual([['The vert', 'Thé noir'], [], ['Thè glacé']]);
  });
  it('is read without its brand, wherever it stands in the name', () => {
    const named = (name: string, brand: string) => offer(name, { brand });
    expect(parts('beurre', [show(u, named('Ferme Exemple Beurre doux', 'Ferme Exemple'), named('Beurre moulé Ferme Exemple', 'FERME EXEMPLE'), named('Beurre Exemple demi-sel', 'Autre, Exemple'), 'Ferme Exemple Beurre salé')]))
      .toEqual([['Ferme Exemple Beurre doux', 'Beurre moulé Ferme Exemple', 'Beurre Exemple demi-sel'], ['Ferme Exemple Beurre salé'], []]);
    // The brand is not what the product is.
    expect(parts('beurre', [show(u, named('Biscuits Maison Beurre', 'Maison Beurre'), 'Beurre doux')])).toEqual([['Beurre doux'], [], ['Biscuits Maison Beurre']]);
  });
  it('may be asked by its brand, read at the head of the name', () => {
    const named = (name: string, brand: string) => offer(name, { brand });
    expect(parts('exemplo', [show(u, named('Pâte à tartiner', 'Exemplo'), named('Exemplo pâte à tartiner', 'Exemplo'), named('Biscuits Exemplo', 'Exemplo'), 'Pâte à tartiner noisette')]))
      .toEqual([['Pâte à tartiner', 'Exemplo pâte à tartiner', 'Biscuits Exemplo'], [], ['Pâte à tartiner noisette']]);
    // What is asked besides the brand is looked for in the name, as for any other product.
    expect(parts('exemplo cola zéro', [show(u, named('Exemplo-Cola zéro sucres 1,5 l', 'Exemplo-Cola'), named('Zéro sans caféine', 'Exemplo-Cola, Autre'), named('Soda goût zéro', 'Exemplo-Cola'), named('Soda', 'Exemplo-Cola'), 'Zéro déchet')]))
      .toEqual([['Exemplo-Cola zéro sucres 1,5 l', 'Zéro sans caféine'], ['Soda goût zéro'], ['Soda', 'Zéro déchet']]);
  });
  it('is evident as soon as one store names it clearly', () => {
    const butter = offer('Beurre doux'), { main } = sorted(item('beurre'), [show(u, { ...butter, name: 'Ferme Exemple, le beurre doux' }, 'Beurre salé'), show(inter, butter)]);
    expect(main.map(product => product.sales.length).sort()).toEqual([1, 2]);
  });
  it('is the least unsure when no name begins with the article, and it is a doubt', () => {
    const shown = [show(u, 'Bouillon de poulet', 'Sandwich au poulet', 'Riz')];
    expect(parts('poulet', shown)).toEqual([['Bouillon de poulet'], ['Sandwich au poulet'], ['Riz']]);
    expect(proposal(item('poulet'), shown)).toEqual({ references: [], doubt: true, count: 1 });
    expect(parts('tomates', [show(u, 'Tomate ronde', 'Sauce tomate')])).toEqual([['Tomate ronde'], ['Sauce tomate'], []]);
    // It is shown first, but never proposed: an « œuf surprise » is no egg.
    expect(proposal(item('tomates'), [show(u, 'Tomate', 'Sauce tomate')])).toEqual({ references: [], doubt: true, count: 1 });
    expect(proposal(item('tomate'), [show(u, 'Tomate', 'Sauce tomate')])).toMatchObject({ doubt: false, references: [{ name: 'Tomate' }] });
  });
});

describe('the records of Open Food Facts', () => {
  const milk = ['en:dairies', 'en:milks', 'en:uht-milks'], fresh = ['en:dairies', 'en:fresh-foods', 'en:milks'], coconut = ['en:plant-based-foods-and-beverages', 'en:plant-based-foods', 'en:dairies', 'en:coconut-milks'];
  const names = ['Lait entier', 'Lait demi-écrémé', 'Lait frais', 'Lait de coco', 'Lait fermenté'];
  it('set aside a product of another kind than most of the others, and no product without a record', () => {
    const facts = records({ 'Lait entier': milk, 'Lait demi-écrémé': milk, 'Lait frais': fresh, 'Lait de coco': coconut, 'Lait fermenté': 'absent' });
    expect(parts('lait', [show(u, ...names)], facts)).toEqual([['Lait entier', 'Lait demi-écrémé', 'Lait frais', 'Lait fermenté'], ['Lait de coco'], []]);
    expect(parts('lait', [show(u, ...names)])[0]).toEqual(names);
    for (const none of ['absent', 'unusable'] as const) expect(parts('lait', [show(u, ...names)], records(Object.fromEntries(names.map(name => [name, none]))))[0]).toEqual(names);
    expect(parts('lait', [show(u, ...names)], () => undefined)[0]).toEqual(names);
  });
  it('do not take for a kind a family that is too wide, nor a category that is not of their own list', () => {
    // « Dairies » is all that the coconut milk shares with the others above. Here they share a kind.
    expect(parts('lait', [show(u, ...names)], records({ 'Lait entier': milk, 'Lait demi-écrémé': milk, 'Lait frais': fresh, 'Lait de coco': ['en:plant-based-foods', 'en:milks'] }))[1]).toEqual([]);
    expect(parts('lait', [show(u, ...names)], records({ 'Lait entier': ['fr:laits', 'en:milks'], 'Lait demi-écrémé': ['fr:laits', 'en:milks'], 'Lait frais': fresh, 'Lait de coco': ['fr:laits', 'en:coconut-milks'] }))[1]).toEqual(['Lait de coco']);
    // A record that tells no kind is no record.
    expect(parts('lait', [show(u, ...names)], records({ 'Lait entier': milk, 'Lait demi-écrémé': milk, 'Lait frais': fresh, 'Lait de coco': ['en:dairies', 'fr:divers'] }))[1]).toEqual([]);
  });
  it('never make a product evident', () => {
    const facts = records({ 'Lait entier': milk, 'Lait demi-écrémé': milk, 'Lait frais': fresh, 'Boisson au lait': milk, 'Bouteille': milk });
    expect(parts('lait', [show(u, 'Lait entier', 'Lait demi-écrémé', 'Lait frais', 'Boisson au lait', 'Bouteille')], facts)).toEqual([['Lait entier', 'Lait demi-écrémé', 'Lait frais'], ['Boisson au lait'], ['Bouteille']]);
  });
  it('say nothing while fewer than three evident products have one', () => {
    expect(parts('lait', [show(u, 'Lait entier', 'Lait de coco', 'Lait frais')], records({ 'Lait entier': milk, 'Lait de coco': coconut }))[0]).toEqual(['Lait entier', 'Lait de coco', 'Lait frais']);
  });
  it('compare a product with those whose name is not tied to another word, when enough of them have a record', () => {
    const potato = ['en:potatoes'], apple = ['en:apples'];
    const facts = records({ 'Pommes de terre': potato, 'Pommes de terre nouvelles': potato, 'Pommes de terre à purée': potato, 'Pommes du verger': potato, 'Pommes golden': apple, 'Pommes gala': apple, 'Pommes bio': apple });
    // Four of the seven are potatoes, but the names that say « pommes » alone are apples.
    expect(parts('pommes', [show(u, 'Pommes de terre', 'Pommes de terre nouvelles', 'Pommes de terre à purée', 'Pommes du verger', 'Pommes golden', 'Pommes gala', 'Pommes bio')], facts))
      .toEqual([['Pommes golden', 'Pommes gala', 'Pommes bio'], ['Pommes de terre', 'Pommes de terre nouvelles', 'Pommes de terre à purée', 'Pommes du verger'], []]);
    // With two of them only, all the records count: the apples are the fewer.
    expect(parts('pommes', [show(u, 'Pommes de terre', 'Pommes de terre nouvelles', 'Pommes de terre à purée', 'Pommes golden', 'Pommes gala')], facts)[0]).toEqual(['Pommes de terre', 'Pommes de terre nouvelles', 'Pommes de terre à purée']);
  });
  it('set aside with it the products of the same name that have no record, when all those that have one are of another kind', () => {
    const facts = records({ 'Lait entier': milk, 'Lait demi-écrémé': milk, 'Lait frais': fresh, 'Lait de coco': coconut });
    const shown = [show(u, 'Lait entier', 'Lait demi-écrémé', 'Lait frais', 'Lait de coco', 'Lait de coco allégé', 'Lait coco', 'Lait d’amande', 'Lait')];
    expect(parts('lait', shown, facts)).toEqual([['Lait entier', 'Lait demi-écrémé', 'Lait frais', 'Lait d’amande', 'Lait'], ['Lait de coco', 'Lait de coco allégé', 'Lait coco'], []]);
    // One of that name is of the kind of the others: the name tells nothing.
    expect(parts('lait', shown, records({ 'Lait entier': milk, 'Lait demi-écrémé': milk, 'Lait frais': fresh, 'Lait de coco': coconut, 'Lait coco': milk }))[1]).toEqual(['Lait de coco']);
  });
  it('end in a doubt when they tell more products apart than together', () => {
    const facts = records({ 'Crème dessert': ['en:dairy-desserts'], 'Crème glacée': ['en:ice-creams'], 'Crème solaire': ['en:sunscreens'], 'Crème liquide': ['en:creams'] });
    const shown = [show(u, 'Crème dessert', 'Crème glacée', 'Crème solaire', 'Crème liquide', 'Crème épaisse')];
    expect(parts('crème', shown, facts)).toEqual([['Crème épaisse'], ['Crème dessert', 'Crème glacée', 'Crème solaire', 'Crème liquide'], []]);
    expect(proposal(item('crème'), shown, facts)).toEqual({ references: [], doubt: true, count: 1 });
    expect(proposal(item('crème'), [...shown, show(inter, 'Crème')], facts)).toEqual({ references: [], doubt: true, count: 2 });
    expect(proposal(item('crème'), [...shown, show(inter, 'Crème')])).toMatchObject({ doubt: false, count: 6, references: [{ name: 'Crème' }] });
    // Those that the names tie to another word do not make a doubt of the others, however many they are.
    const tied = records({ 'Lait entier': milk, 'Lait frais': fresh, 'Lait écrémé': milk, 'Lait de coco': coconut, 'Lait d’avoine': ['en:oat-milks'], 'Lait de soja': ['en:soy-milks'], 'Lait de riz': ['en:rice-milks'] });
    expect(proposal(item('lait'), [show(u, 'Lait entier', 'Lait frais', 'Lait écrémé', 'Lait de coco', 'Lait d’avoine', 'Lait de soja', 'Lait de riz')], tied)).toMatchObject({ doubt: false, count: 3 });
  });
});

describe('the evident products in order', () => {
  const kg = (name: string, price: number, each: string, more: Partial<Offer> = {}) => offer(name, { price, unit_price_label: each, ...more });
  it('go from the lowest price for a kilogram to the highest, by the unit of most of them, then the others', () => {
    const shown = [show(u, kg('Riz long', 3, '3,00 €/kg'), kg('Riz rond', 1, '2,00 €/kg'), kg('Riz en sachets', 2, '0,50 € la pièce'), kg('Riz vrac', 2, ''), kg('Riz thaï', 5, '2,50 €/kg')), show(inter, kg('Riz long', 1.5, '1,50 €/kg'))];
    const { main, unit } = sorted(item('riz'), shown);
    expect(main.map(product => product.sales[0]!.offer.name)).toEqual(['Riz long', 'Riz rond', 'Riz thaï', 'Riz en sachets', 'Riz vrac']);
    expect(unit).toBe('g');
    expect(sorted(item('riz'), [show(u, kg('Riz vrac', 2, ''))]).unit).toBeNull();
    expect(sorted(item('riz'), [show(u, 'Beurre')])).toEqual({ main: [], more: [], away: [expect.objectContaining({ id: `ean:0${ean('Beurre')}` })], out: [], unit: null, units: [], unknown: new Set() });
  });
  it('leave the others in the order of the stores', () => {
    expect(parts('riz', [show(u, 'Galettes de riz', 'Sel', 'Riz long', 'Lait de riz'), show(inter, 'Poivre', 'Vinaigre de riz')]).slice(1)).toEqual([['Galettes de riz', 'Lait de riz', 'Vinaigre de riz'], ['Sel', 'Poivre']]);
  });
});

describe('what the site proposes', () => {
  const kg = (name: string, price: number | null, each: string, more: Partial<Offer> = {}) => offer(name, { price, available: price !== null, unit_price_label: price === null ? '' : each, ...more });
  /** Records that tell the same kind of every product named. */
  const rice = (...names: string[]) => records(Object.fromEntries(names.map(name => [name, ['en:rices']])));
  const all = rice('Riz long', 'Riz rond', 'Riz vrac', 'Riz thaï');
  it('is, in each store, the evident product that costs the least for a kilogram, with the prices of every store that shows it', () => {
    const shown = [show(u, kg('Riz long', 3, '3,00 €/kg'), kg('Riz rond', 1, '2,00 €/kg'), kg('Riz thaï', 9, '9,00 €/kg'), kg('Galettes de riz', 1, '1,00 €/kg'), kg('Sel', 0.5, '0,50 €/kg')), show(inter, kg('Riz long', 1.5, '1,50 €/kg'), kg('Riz rond', 0.9, '1,80 €/kg'))];
    const { references, doubt, count } = proposal(item('riz'), shown, all);
    expect([doubt, count]).toEqual([false, 3]);
    expect(references).toEqual([
      { id: `ean:0${ean('Riz rond')}`, name: 'Riz rond', brand: '', quantity: '', prices: [
        { store: storeId(u), name: u.name, channel: 'drive', area: '', catalogue: false, price: 1, unit: '2,00 €/kg', url: `https://www.coursesu.com/p/${ean('Riz rond')}`, at: today },
        { store: storeId(inter), name: inter.name, channel: 'drive', area: '', catalogue: false, price: 0.9, unit: '1,80 €/kg', url: `https://www.coursesu.com/p/${ean('Riz rond')}`, at: today }] },
      { id: `ean:0${ean('Riz long')}`, name: 'Riz long', brand: '', quantity: '', prices: [expect.objectContaining({ store: storeId(u), price: 3 }), expect.objectContaining({ store: storeId(inter), price: 1.5 })] }]);
  });
  it('goes by the price to pay between two that cost the same for a kilogram', () => {
    expect(proposal(item('riz'), [show(u, kg('Riz long', 4, '2,00 €/kg'), kg('Riz rond', 1, '2,00 €/kg'), kg('Riz thaï', 9, '9,00 €/kg'))], all).references.map(r => r.name)).toEqual(['Riz rond']);
  });
  it('keeps one unit only, the one of most evident products: a store that does not say it has no proposal', () => {
    const shown = [show(u, kg('Œufs', 2, '0,33 € la pièce'), kg('Œufs x12', 3, '0,25 € la pièce'), kg('Œufs 500 g', 3, '9,00 €/kg')), show(inter, kg('Œufs 500 g', 2, '6,00 €/kg'), kg('Œufs 1 kg', 1, ''))];
    const { references, doubt } = proposal(item('œufs'), shown);
    expect(doubt).toBe(false);
    expect(references.map(r => [r.name, r.prices.map(p => p.price)])).toEqual([['Œufs x12', [3]]]);
  });
  it('never proposes a product that is not on sale, nor one without a price for a kilogram when others have one', () => {
    const shown = [show(u, kg('Riz long', null, ''), kg('Riz rond', 3, '3,00 €/kg'), kg('Riz vrac', 0.5, '')), show(inter, kg('Riz vrac', 0.4, ''), kg('Riz long', null, ''))];
    expect(proposal(item('riz'), shown, all)).toMatchObject({ doubt: false, count: 3, references: [{ name: 'Riz rond', prices: [{ price: 3 }] }] });
    expect(proposal(item('riz'), [show(u, kg('Riz', null, ''))])).toEqual({ references: [], doubt: false, count: 1 });
    // Even when the store still says what a kilogram of it would cost.
    expect(proposal(item('riz'), [show(u, offer('Riz', { price: null, available: false, unit_price_label: '0,10 €/kg' }), kg('Riz 1 kg', 3, '3,00 €/kg'))]).references.map(r => r.name)).toEqual(['Riz 1 kg']);
  });
  it('proposes a product without such a price when no evident product has one and it is the only evident one of its store', () => {
    const shown = [show(u, kg('Riz vrac', 2, ''), kg('Galettes de riz', 1, '1,00 €/kg')), show(inter, kg('Riz long', 1, 'le sachet'), kg('Riz rond', 2, ''))];
    expect(proposal(item('riz'), shown, all)).toMatchObject({ doubt: false, count: 3, references: [{ name: 'Riz vrac', prices: [{ price: 2, unit: '' }] }] });
    // Several that cannot be compared, and nothing else: to choose.
    expect(proposal(item('riz'), [shown[1]!, show(u, kg('Riz thaï', null, ''))], all)).toEqual({ references: [], doubt: true, count: 3 });
    expect(proposal(item('riz'), [show(inter, kg('Riz long', null, ''), kg('Riz rond', null, ''), kg('Riz thaï', null, ''))], all)).toEqual({ references: [], doubt: false, count: 3 });
    // The only safe one of a store that shows another evident product is not the only evident one.
    expect(proposal(item('riz'), [show(u, kg('Riz', 2, ''), kg('Riz de luxe', 1, ''))])).toEqual({ references: [], doubt: true, count: 2 });
  });
  it('proposes nothing in a doubt: nothing names the article, or nothing was shown', () => {
    expect(proposal(item('riz'), [show(u, 'Sel', 'Poivre')])).toEqual({ references: [], doubt: true, count: 0 });
    expect(proposal(item('riz'), [])).toEqual({ references: [], doubt: true, count: 0 });
    expect(proposal(item('12 kg'), [show(u, 'Riz long')])).toEqual({ references: [], doubt: true, count: 0 });
  });
  it('takes the products that the records set aside out of what it proposes', () => {
    const milk = ['en:milks'], shown = [show(u, kg('Lait entier', 1.2, '1,20 €/l'), kg('Lait frais', 1.5, '1,50 €/l'), kg('Lait écrémé', 1.3, '1,30 €/l'), kg('Lait ribot', 0.4, '1,00 €/l'))];
    expect(proposal(item('lait'), shown, records({ 'Lait entier': milk, 'Lait frais': milk, 'Lait écrémé': milk, 'Lait ribot': ['en:fermented-milks'] }))).toMatchObject({ doubt: false, count: 3, references: [{ name: 'Lait entier' }] });
    expect(proposal(item('lait'), shown, records({ 'Lait entier': milk, 'Lait frais': milk, 'Lait écrémé': milk, 'Lait ribot': milk })).references.map(r => r.name)).toEqual(['Lait ribot']);
  });
  it('never takes the word after the article for a detail when it makes another food of it, whatever the records say, unless it is asked', () => {
    const apples = ['en:apples'], shown = [show(u, kg('Pommes noisettes', 0.9, '0,90 €/kg'), kg('Pommes Gala', 2.5, '2,50 €/kg'), kg('Pommes Golden', 2.2, '2,20 €/kg'), kg('Pommes Fuji', 2.9, '2,90 €/kg'))];
    const all = records({ 'Pommes noisettes': apples, 'Pommes Gala': apples, 'Pommes Golden': apples, 'Pommes Fuji': apples });
    expect(proposal(item('pommes'), shown, all).references.map(r => r.name)).toEqual(['Pommes Golden']);
    expect(proposal(item('pommes noisettes'), shown, all).references.map(r => r.name)).toEqual(['Pommes noisettes']);
    const spreads = ['Pâte à tartiner noisettes cacao', 'Pâte à tartiner noisettes bio', 'Pâte à tartiner noisettes'], kind = ['en:hazelnut-spreads'];
    expect(proposal(item('pâte à tartiner'), [show(u, ...spreads.map((name, at) => kg(name, at + 4, `${at + 4},00 €/kg`)))], records(Object.fromEntries(spreads.map(name => [name, kind])))).doubt).toBe(false);
  });
  it('keeps the number that a retailer gives a product apart from the one of another', () => {
    const own = (price: number) => kg('Riz', price, `${price},00 €/kg`, { ean: '2000000000015' });
    expect(proposal(item('riz'), [show(u, own(2)), show(inter, own(3))]).references.map(r => [r.id, r.prices.map(p => p.price)])).toEqual([['coursesu:02000000000015', [2]], ['intermarche:02000000000015', [3]]]);
  });
});

describe('a product that is safe to propose', () => {
  const each = (name: string, price: number, more: Partial<Offer> = {}) => offer(name, { price, unit_price_label: `${price},00 €/kg`, ...more });
  /** What is proposed among these names, the first one being the cheapest. */
  const proposed = (asked: string, names: (string | Offer)[], facts?: Facts) => proposal(item(asked), [show(u, ...names.map((name, at) => (typeof name === 'string' ? each(name, at + 1) : name)))], facts);
  const kind = (tag: string, ...names: string[]) => Object.fromEntries(names.map(name => [name, [tag]]));
  it('begins with the article as it was asked: the singular where a plural was asked is shown, not proposed', () => {
    expect(proposed('pâtes', ['Pâte', 'Pâtes'])).toMatchObject({ doubt: false, references: [{ name: 'Pâtes' }] });
    expect(proposed('œufs', ['Œuf'])).toEqual({ references: [], doubt: true, count: 1 });
  });
  it('has no word after the article, or one that at least three names have: a lone name may be anything', () => {
    expect(proposed('sel', ['Sel régénérant', 'Sel fin', 'Sel'])).toMatchObject({ doubt: false, count: 3, references: [{ name: 'Sel' }] });
    expect(proposed('sel', ['Sel régénérant', 'Sel fin iodé', 'Sel fin', 'Sel fin de mer', 'Sel gros', 'Sel gros gris'])).toMatchObject({ doubt: false, references: [{ name: 'Sel fin iodé' }] });
    expect(proposed('sel', ['Sel régénérant', 'Sel fin', 'Sel fin iodé'])).toEqual({ references: [], doubt: true, count: 3 });
  });
  it('counts once a name that two stores show under two numbers', () => {
    const bare = (name: string, reference: string) => each(name, 1, { ean: '', reference });
    const shown = [show(u, 'Sel fin', 'Sel fin iodé'), show(shop('auchan', 'a1'), bare('Sel fin', 'C1'), bare('Sel fin iodé', 'C2'))];
    expect(proposal(item('sel'), shown)).toEqual({ references: [], doubt: true, count: 4 });
    expect(proposal(item('sel'), [...shown, show(inter, 'Sel fin gris')])).toMatchObject({ doubt: false, references: [{ name: 'Sel fin' }, { name: 'Sel fin' }, { name: 'Sel fin gris' }] });
  });
  it('is not tied to another word by « de », unless that word only says where it comes from', () => {
    expect(proposed('pommes', ['Pommes de terre', 'Pommes de terre nouvelles', 'Pommes de terre bio', 'Pommes'])).toMatchObject({ doubt: false, count: 4, references: [{ name: 'Pommes' }] });
    expect(proposed('pommes', ['Pommes de terre', 'Pommes de terre nouvelles', 'Pommes de terre bio'])).toEqual({ references: [], doubt: true, count: 3 });
    for (const name of ['Œufs de poules élevées en plein air', 'Œufs de la ferme', 'Œufs de nos régions', 'Œufs du pays', 'Œufs de France']) expect(proposed('œufs', [name, 'Œufs']).references[0]?.name, name).toBe(name);
    expect(proposed('œufs', ['Œufs de lompe', 'Œufs']).references[0]?.name).toBe('Œufs');
  });
  it('does not go on with what the thing is made into or served with', () => {
    expect(proposed('riz', ['Riz au lait', 'Riz au lait vanille', 'Riz au lait caramel', 'Riz en sachets', 'Riz'])).toMatchObject({ doubt: false, count: 5, references: [{ name: 'Riz' }] });
    // Unless that is what was asked.
    expect(proposed('riz au lait', ['Riz au lait', 'Riz'])).toMatchObject({ doubt: false, count: 1, references: [{ name: 'Riz au lait' }] });
  });
  it('has the accents that were asked: « The » may be an English word', () => {
    expect(proposed('thé', ['The Exemple Market', 'THE VERT', 'The noir', 'Thé'])).toMatchObject({ doubt: false, count: 4, references: [{ name: 'Thé' }] });
    expect(proposed('thé', ['The', 'Thé']).references.map(r => r.name)).toEqual(['Thé']);
    expect(proposed('the', ['The', 'Thé'])).toMatchObject({ references: [{ name: 'The' }] });
  });
  it('has no word of another aisle, unless the visitor wrote it', () => {
    for (const name of ['Sel lave-vaisselle', 'Sel linge', 'Sel moteur', 'Sel toilette', 'Sel corps', 'Sel cheveux', 'Sel visage', 'Sel douche', 'Sel (bain)', 'Sel solaire', 'Sel massage', 'Sel démaquillant', 'Sel nettoyant', 'Sel chien',
      'Sel chats', 'Sel animaux', 'Sel jouets', 'Sel bougie', 'Sel chocolat', 'Sel surprise', 'Sel bonbons'])
      expect(proposed('sel', [name, each(`${name} extra`, 1), each(`${name} plus`, 1), 'Sel']).references.map(r => r.name), name).toEqual(['Sel']);
    // Three names with the same word after the article are proposed otherwise.
    expect(proposed('sel', ['Sel fin', 'Sel fin extra', 'Sel fin plus', 'Sel']).references.map(r => r.name)).toEqual(['Sel fin']);
    expect(proposed('papier toilette', ['Papier toilette', 'Papier']).references[0]?.name).toBe('Papier toilette');
    expect(proposed('sel', [each('Sel fin', 1, { brand: 'Le Chat Exemple' }), 'Sel']).references).toHaveLength(1);
    expect(proposed('croquettes pour chat', ['Croquettes pour chat', 'Croquettes']).references[0]?.name).toBe('Croquettes pour chat');
  });
  it('is one that a record confirms, whatever its name', () => {
    const facts = records(kind('en:salts', 'Sel de Guérande', 'Sel gris de mer', 'Sel rose au poivre', 'Sel de bain'));
    expect(proposed('sel', ['Sel de Guérande', 'Sel gris de mer', 'Sel rose au poivre', 'Sel'], facts)).toMatchObject({ doubt: false, references: [{ name: 'Sel de Guérande' }] });
    // Fewer than three records confirm nothing.
    expect(proposed('sel', ['Sel de Guérande', 'Sel gris de mer', 'Sel'], facts).references[0]?.name).toBe('Sel');
    // What they set aside stays aside.
    expect(proposed('sel', ['Sel de bain', 'Sel de Guérande', 'Sel gris de mer', 'Sel rose au poivre'], records({ ...kind('en:salts', 'Sel de Guérande', 'Sel gris de mer', 'Sel rose au poivre'), 'Sel de bain': ['en:bath-salts'] })).references[0]?.name).toBe('Sel de Guérande');
  });
  it('is not one that the records do not know when they tell the kind of at least three others', () => {
    const known = kind('en:salts', 'Sel fin', 'Sel gris', 'Sel rose');
    expect(proposed('sel', ['Sel', 'Sel fin', 'Sel gris', 'Sel rose'], records({ ...known, Sel: 'absent' })).references[0]?.name).toBe('Sel fin');
    expect(proposed('sel', ['Sel', 'Sel fin', 'Sel gris', 'Sel rose'], records({ ...kind('en:salts', 'Sel fin', 'Sel gris'), Sel: 'absent' })).references[0]?.name).toBe('Sel');
    // A record that tells no kind is not one.
    expect(proposed('sel', ['Sel', 'Sel fin', 'Sel gris', 'Sel rose'], records({ ...known, Sel: ['en:groceries'] })).references[0]?.name).toBe('Sel');
  });
  it('may have no barcode, or records that are not there yet: its name is then read as without records, and with the confirmed ones', () => {
    const known = kind('en:salts', 'Sel fin', 'Sel gris', 'Sel rose');
    const bare = (name: string, price: number) => each(name, price, { ean: '', reference: `C${price}` }), auchan = shop('auchan', 'a1');
    for (const facts of [records({ ...known, Sel: 'unusable', 'Sel fin iodé': 'unusable', 'Sel marin': 'unusable' }), records(known)]) {
      expect(proposed('sel', ['Sel', 'Sel fin', 'Sel gris', 'Sel rose'], facts).references[0]?.name).toBe('Sel');
      // One confirmed product has the same word after the article: enough.
      expect(proposed('sel', ['Sel fin iodé', 'Sel fin', 'Sel gris', 'Sel rose'], facts).references[0]?.name).toBe('Sel fin iodé');
      expect(proposed('sel', ['Sel marin', 'Sel fin', 'Sel gris', 'Sel rose'], facts).references[0]?.name).toBe('Sel fin');
    }
    // The store without barcodes has its proposal among the ordinary names, and never asks for a record without one.
    const asked: string[] = [], facts: Facts = code => { asked.push(code); return records(known)(code); };
    const { references } = proposal(item('sel'), [show(u, 'Sel fin', 'Sel gris', 'Sel rose'), show(auchan, bare('Sel régénérant', 1), bare('Sel fin', 2), bare('Sel de bain', 3))], facts);
    expect(references.map(r => [r.id, r.name])).toEqual([[`ean:0${ean('Sel fin')}`, 'Sel fin'], ['auchan:C2', 'Sel fin']]);
    expect(asked).not.toContain('');
  });
  it('leaves a store without any out, and the others keep theirs; none anywhere is a doubt', () => {
    const shown = [show(u, 'Sel', 'Sel régénérant'), show(inter, 'Sel régénérant', 'Sel de bain')];
    expect(proposal(item('sel'), shown)).toMatchObject({ doubt: false, count: 3, references: [{ name: 'Sel', prices: [{ store: storeId(u) }] }] });
    expect(proposal(item('sel'), [shown[1]!])).toEqual({ references: [], doubt: true, count: 2 });
  });
});

describe('two products that two stores of one retailer give the same number', () => {
  it('are not one product in what the site proposes', () => {
    const own = { ean: '2000000000008' }, shown = [show(u, offer('Rôti de porc', { ...own, price: 9 })), show(shop('coursesu', 'u2'), offer('Tarte aux pommes', { ...own, price: 1 }))];
    expect(proposal(item('rôti de porc'), shown).references.map(({ name, prices }) => [name, prices.map(({ price }) => price)])).toEqual([['Rôti de porc', [9]]]);
  });
});

describe('what the visitor asks besides', () => {
  const kg = (name: string, price: number, each: number, more: Partial<Offer> = {}) => offer(name, { price, unit_price_label: `${each} €/kg`, ...more });
  const told = (known: Record<string, Partial<Exclude<ReturnType<Facts>, string | undefined>>>): Facts => code => {
    const [name] = [...codes].find(([, own]) => own === code) ?? [];
    return name !== undefined && known[name] ? { nutriscore: null, nova: null, ecoscore: null, categories: ['en:yogurts'], labels: [], ...known[name] } : 'absent';
  };
  const names = (products: readonly { sales: { offer: Offer }[] }[]) => products.map(product => product.sales[0]!.offer.name);
  const first = (rules: Rules, shown: Shown[], facts?: Facts, words: string[] = []) => proposal({ name: 'yaourt', words, rules }, shown, facts).references.map(({ name, prices }) => [name, prices.map(({ store }) => store)]);

  it('puts what has a banned word apart, and never proposes it', () => {
    const shown = [show(u, kg('Œufs de caille', 1, 1), kg('Œufs', 2, 4), 'Beurre')], eggs = { ...item('œufs'), rules: { banned: ['caille'] } };
    const { main, more, away, out } = sorted(eggs, shown);
    expect([main, more, away, out].map(names)).toEqual([['Œufs'], [], ['Beurre'], ['Œufs de caille']]);
    expect(proposal(eggs, shown).references.map(({ name }) => name)).toEqual(['Œufs']);
  });
  it('does not look for a name that is only a label, as long as there is a word', () => {
    const shown = [show(u, 'Goûter du soir', 'Yaourt nature')], unnamed = { unnamed: true } as const;
    expect(names(sorted({ name: 'goûter', words: ['yaourt'], rules: unnamed }, shown).main)).toEqual(['Yaourt nature']);
    expect(names(sorted({ name: 'goûter', words: [], rules: unnamed }, shown).main)).toEqual(['Goûter du soir']);
  });
  it('puts behind the others what nobody knows, and never proposes it', () => {
    const shown = [show(u, kg('Yaourt nature', 1, 1), kg('Yaourt brassé', 2, 2), kg('Yaourt sucré', 3, 3))], facts = told({ 'Yaourt brassé': { sugar: 4 }, 'Yaourt sucré': { sugar: 12 } });
    const { main, more, out, unknown } = sorted({ name: 'yaourt', words: [], rules: { most: { sugar: 5 } } }, shown, facts);
    expect([main, more, out, [...unknown]].map(names)).toEqual([['Yaourt brassé'], ['Yaourt nature'], ['Yaourt sucré'], ['Yaourt nature']]);
    expect(first({ most: { sugar: 5 } }, [show(u, kg('Yaourt nature', 1, 1))], facts)).toEqual([]);
  });
  it('sorts and proposes in the order asked for, one thing after the other', () => {
    const shown = [show(u, kg('Yaourt', 1, 4), kg('Yaourt nature', 3, 3), kg('Yaourt brassé', 2, 2), kg('Yaourt entier', 2, 1))];
    const facts = told({ Yaourt: { nutriscore: 'b' }, 'Yaourt nature': { nutriscore: 'a' }, 'Yaourt brassé': { nutriscore: 'a' } });
    const order = (...sort: Sort[]) => names(sorted({ name: 'yaourt', words: [], rules: { sort } }, shown, facts).main);
    expect(order('score', 'unit')).toEqual(['Yaourt brassé', 'Yaourt nature', 'Yaourt', 'Yaourt entier']);
    expect(order('price')[0]).toBe('Yaourt');
    expect(first({ sort: ['price'] }, shown)[0]![0]).toBe('Yaourt');
  });
  it('proposes the first product on screen when two units are in the order', () => {
    const shown = [show(u, kg('Yaourt nature', 1, 2), kg('Yaourt brassé', 1.5, 3), offer('Yaourt entier', { price: 4, unit_price_label: '1 € la pièce' }))];
    const facts = told({ 'Yaourt nature': {}, 'Yaourt brassé': {}, 'Yaourt entier': {} }), rules: Rules = { sort: ['unit', 'unit:piece'] };
    expect(names(sorted({ name: 'yaourt', words: [], rules }, shown, facts).main)[0]).toBe('Yaourt nature');
    expect(first(rules, shown, facts).map(([name]) => name)).toEqual(['Yaourt nature']);
    expect(first({ sort: ['unit:piece', 'unit'] }, shown, facts).map(([name]) => name)).toEqual(['Yaourt entier']);
  });
  it('settles what the order leaves equal as the screen does: a product without the usual unit comes after the others', () => {
    const shown = [show(u, kg('Yaourt nature', 1, 2), kg('Yaourt brassé', 1.5, 3), offer('Yaourt entier', { price: 1, unit_price_label: '1 € la pièce' }))];
    const facts = told({ 'Yaourt nature': { nutriscore: 'a' }, 'Yaourt brassé': { nutriscore: 'a' }, 'Yaourt entier': { nutriscore: 'a' } }), rules: Rules = { sort: ['score'] };
    expect(names(sorted({ name: 'yaourt', words: [], rules }, shown, facts).main)).toEqual(['Yaourt nature', 'Yaourt brassé', 'Yaourt entier']);
    expect(first(rules, shown, facts).map(([name]) => name)).toEqual(['Yaourt nature']);
    // Without any price for a unit, the one that costs the least comes first in both.
    const bare = [show(u, offer('Yaourt nature', { price: 3, unit_price_label: '' }), offer('Yaourt brassé', { price: 2, unit_price_label: '' }), offer('Yaourt entier', { price: 4, unit_price_label: '' }))];
    expect(names(sorted({ name: 'yaourt', words: [], rules }, bare, facts).main)[0]).toBe('Yaourt brassé');
    expect(first(rules, bare, facts).map(([name]) => name)).toEqual(['Yaourt brassé']);
  });
  it('proposes for each store the first one of its own, with the price of that store alone', () => {
    const both = { ean: ean('Yaourt nature') }, facts = told({ 'Yaourt nature': { nutriscore: 'b' }, 'Yaourt brassé': { nutriscore: 'a' }, 'Yaourt entier': { nutriscore: 'b' } });
    // The store that has the better one has the other too, for less: that is not what it is asked for there.
    const shown = [show(u, kg('Yaourt nature', 1, 1, both), kg('Yaourt brassé', 3, 3), kg('Yaourt entier', 4, 4)), show(inter, kg('Yaourt nature', 2, 2, both))];
    expect(first({ sort: ['score', 'unit'] }, shown, facts).sort()).toEqual([['Yaourt brassé', [storeId(u)]], ['Yaourt nature', [storeId(inter)]]]);
  });
});
