import { describe, expect, it } from 'vitest';
import { proposal, sorted, type Facts } from '../public/app/match.js';
import type { Offer, Results } from '../public/app/products.js';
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
    expect(sorted(item('12'), [show(u, '12 œufs frais')], undefined).away).toHaveLength(1);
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
    expect(parts('pain de mie', [show(u, 'Pain de mie complet', 'Grand pain de mie', 'Pain complet de mie', 'Toasts de pain de mie')])).toEqual([['Pain de mie complet', 'Grand pain de mie'], ['Pain complet de mie', 'Toasts de pain de mie'], []]);
  });
  it('may begin by how it is packed or counted, or by a word of praise, but not by « petit »', () => {
    for (const name of ['Boîte de 6 œufs', 'Lot de 2 boîtes d’œufs', 'La douzaine d’œufs', 'Les œufs', 'Gros œufs', 'Bio œufs', 'Véritables œufs', 'Plateau 30 œufs']) expect(sure('œufs', name, 'Œufs frais'), name).toBe(true);
    expect(parts('beurre', [show(u, 'Petit beurre', 'Plaquette de beurre', 'Pur beurre')])).toEqual([['Plaquette de beurre', 'Pur beurre'], ['Petit beurre'], []]);
  });
  it('is a thing whatever its first word: a « sauce tomate » is a sauce', () => {
    expect(parts('sauce tomate', [show(u, 'Sauce tomate basilic', 'Pâtes sauce tomate')])).toEqual([['Sauce tomate basilic'], ['Pâtes sauce tomate'], []]);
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
    // The singular where a plural was asked begins with it all the same: no doubt.
    expect(parts('tomates', [show(u, 'Tomate ronde', 'Sauce tomate')])).toEqual([['Tomate ronde'], ['Sauce tomate'], []]);
    expect(proposal(item('tomates'), [show(u, 'Tomate ronde', 'Sauce tomate')])).toMatchObject({ doubt: false, references: [{ name: 'Tomate ronde' }] });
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
    expect(proposal(item('crème'), shown)).toMatchObject({ doubt: false, count: 5 });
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
    expect(sorted(item('riz'), [show(u, 'Beurre')])).toEqual({ main: [], more: [], away: [expect.objectContaining({ id: `ean:0${ean('Beurre')}` })], unit: null });
  });
  it('leave the others in the order of the stores', () => {
    expect(parts('riz', [show(u, 'Galettes de riz', 'Sel', 'Riz long', 'Lait de riz'), show(inter, 'Poivre', 'Vinaigre de riz')]).slice(1)).toEqual([['Galettes de riz', 'Lait de riz', 'Vinaigre de riz'], ['Sel', 'Poivre']]);
  });
});

describe('what the site proposes', () => {
  const kg = (name: string, price: number | null, each: string, more: Partial<Offer> = {}) => offer(name, { price, available: price !== null, unit_price_label: price === null ? '' : each, ...more });
  it('is, in each store, the evident product that costs the least for a kilogram, with the prices of every store that shows it', () => {
    const shown = [show(u, kg('Riz long', 3, '3,00 €/kg'), kg('Riz rond', 1, '2,00 €/kg'), kg('Galettes de riz', 1, '1,00 €/kg'), kg('Sel', 0.5, '0,50 €/kg')), show(inter, kg('Riz long', 1.5, '1,50 €/kg'), kg('Riz rond', 0.9, '1,80 €/kg'))];
    const { references, doubt, count } = proposal(item('riz'), shown);
    expect([doubt, count]).toEqual([false, 2]);
    expect(references).toEqual([
      { id: `ean:0${ean('Riz rond')}`, name: 'Riz rond', brand: '', quantity: '', prices: [
        { store: storeId(u), name: u.name, channel: 'drive', area: '', catalogue: false, price: 1, unit: '2,00 €/kg', url: `https://www.coursesu.com/p/${ean('Riz rond')}`, at: today },
        { store: storeId(inter), name: inter.name, channel: 'drive', area: '', catalogue: false, price: 0.9, unit: '1,80 €/kg', url: `https://www.coursesu.com/p/${ean('Riz rond')}`, at: today }] },
      { id: `ean:0${ean('Riz long')}`, name: 'Riz long', brand: '', quantity: '', prices: [expect.objectContaining({ store: storeId(u), price: 3 }), expect.objectContaining({ store: storeId(inter), price: 1.5 })] }]);
  });
  it('goes by the price to pay between two that cost the same for a kilogram', () => {
    expect(proposal(item('riz'), [show(u, kg('Riz long', 4, '2,00 €/kg'), kg('Riz rond', 1, '2,00 €/kg'))]).references.map(r => r.name)).toEqual(['Riz rond']);
  });
  it('keeps one unit only, the one of most evident products: a store that does not say it has no proposal', () => {
    const shown = [show(u, kg('Œufs frais x6', 2, '0,33 € la pièce'), kg('Œufs frais x12', 3, '0,25 € la pièce'), kg('Œufs bio', 3, '9,00 €/kg')), show(inter, kg('Œufs bio', 2, '6,00 €/kg'), kg('Œufs fermiers', 1, ''))];
    const { references, doubt } = proposal(item('œufs'), shown);
    expect(doubt).toBe(false);
    expect(references.map(r => [r.name, r.prices.map(p => p.price)])).toEqual([['Œufs frais x12', [3]]]);
  });
  it('never proposes a product that is not on sale, nor one without a price for a kilogram when others have one', () => {
    const shown = [show(u, kg('Riz long', null, ''), kg('Riz rond', 3, '3,00 €/kg'), kg('Riz vrac', 0.5, '')), show(inter, kg('Riz vrac', 0.4, ''), kg('Riz long', null, ''))];
    expect(proposal(item('riz'), shown)).toMatchObject({ doubt: false, count: 3, references: [{ name: 'Riz rond', prices: [{ price: 3 }] }] });
    expect(proposal(item('riz'), [show(u, kg('Riz long', null, ''))])).toEqual({ references: [], doubt: false, count: 1 });
    // Even when the store still says what a kilogram of it would cost.
    expect(proposal(item('riz'), [show(u, offer('Riz long', { price: null, available: false, unit_price_label: '0,10 €/kg' }), kg('Riz rond', 3, '3,00 €/kg'))]).references.map(r => r.name)).toEqual(['Riz rond']);
  });
  it('proposes a product without such a price when no evident product has one and it is the only evident one of its store', () => {
    const shown = [show(u, kg('Riz vrac', 2, ''), kg('Galettes de riz', 1, '1,00 €/kg')), show(inter, kg('Riz long', 1, 'le sachet'), kg('Riz rond', 2, ''))];
    expect(proposal(item('riz'), shown)).toMatchObject({ doubt: false, count: 3, references: [{ name: 'Riz vrac', prices: [{ price: 2, unit: '' }] }] });
    // Several that cannot be compared, and nothing else: to choose.
    expect(proposal(item('riz'), [shown[1]!])).toEqual({ references: [], doubt: true, count: 2 });
    expect(proposal(item('riz'), [show(inter, kg('Riz long', null, ''), kg('Riz rond', null, ''))])).toEqual({ references: [], doubt: false, count: 2 });
  });
  it('proposes nothing in a doubt: nothing names the article, or nothing was shown', () => {
    expect(proposal(item('riz'), [show(u, 'Sel', 'Poivre')])).toEqual({ references: [], doubt: true, count: 0 });
    expect(proposal(item('riz'), [])).toEqual({ references: [], doubt: true, count: 0 });
    expect(proposal(item('12'), [show(u, 'Riz long')])).toEqual({ references: [], doubt: true, count: 0 });
  });
  it('takes the products that the records set aside out of what it proposes', () => {
    const milk = ['en:milks'], shown = [show(u, kg('Lait entier', 1.2, '1,20 €/l'), kg('Lait frais', 1.5, '1,50 €/l'), kg('Lait écrémé', 1.3, '1,30 €/l'), kg('Lait de coco', 0.4, '1,00 €/l'))];
    expect(proposal(item('lait'), shown).references.map(r => r.name)).toEqual(['Lait de coco']);
    expect(proposal(item('lait'), shown, records({ 'Lait entier': milk, 'Lait frais': milk, 'Lait écrémé': milk, 'Lait de coco': ['en:coconut-milks'] }))).toMatchObject({ doubt: false, count: 3, references: [{ name: 'Lait entier' }] });
  });
  it('keeps the number that a retailer gives a product apart from the one of another', () => {
    const own = (price: number) => kg('Riz vrac', price, `${price},00 €/kg`, { ean: '2000000000015' });
    expect(proposal(item('riz'), [show(u, own(2)), show(inter, own(3))]).references.map(r => [r.id, r.prices.map(p => p.price)])).toEqual([['coursesu:02000000000015', [2]], ['intermarche:02000000000015', [3]]]);
  });
});
