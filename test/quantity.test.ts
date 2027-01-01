import { describe, expect, it } from 'vitest';
import { MOST, NEEDS, UNITS, amountLabel, contentOf, needLabel, packagesFor, readAmount, readPacks, readHolds, readNeed, readPieces, toAsk, typedAmount, type Need, type Unit } from '../public/app/quantity.js';
import type { Reference, SeenPrice } from '../public/app/selection.js';

const seen = (price: number | null, unit = '', store = 's1'): SeenPrice => ({ store, name: `Magasin ${store}`, channel: 'drive', area: '', catalogue: false, price, unit, at: '2026-12-22T10:00:00.000Z' });
const reference = (quantity: string, prices: SeenPrice[] = [], more: Partial<Reference> = {}): Reference => ({ id: 'ean:1', name: 'Produit', brand: '', quantity, prices, ...more });
const plain = (text: string) => text.replace(/\s/g, ' ');
const amount = (text: string) => { const read = readAmount(text); return read && [read.milli / 1000, read.unit, ...(read.about ? ['about'] : [])]; };

describe('reading a packaging text', () => {
  it('reads a weight or a volume, once or several times', () => {
    expect(Object.fromEntries(['470 g', '1kg', 'le pot de 470 g', 'la bouteille de 1,5 l', '4 pots de 125 g', 'lot de 4 x 125g', '125 g x 4', '75 cl', '2 dl', '500 mg', '2 sacs de 5 kg', 'lot de 2 sacs de 2,5 kg', 'sac de 5 kg', '6 × 1 L', 'pack de 6 bouteilles de 1,5 litre', 'environ 500 g'].map(text => [text, amount(text)]))).toEqual({
      '470 g': [470, 'g'], '1kg': [1000, 'g'], 'le pot de 470 g': [470, 'g'], 'la bouteille de 1,5 l': [1500, 'ml'], '4 pots de 125 g': [500, 'g'], 'lot de 4 x 125g': [500, 'g'],
      '125 g x 4': [500, 'g'], '75 cl': [750, 'ml'], '2 dl': [200, 'ml'], '500 mg': [0.5, 'g'], '2 sacs de 5 kg': [10_000, 'g'], 'lot de 2 sacs de 2,5 kg': [5000, 'g'], 'sac de 5 kg': [5000, 'g'], '6 × 1 L': [6000, 'ml'], 'pack de 6 bouteilles de 1,5 litre': [9000, 'ml'], 'environ 500 g': [500, 'g', 'about'] });
  });
  it('tells how many packs are multiplied, even when the weight is not exact', () => {
    for (const [text, count] of [['4 x 125 g environ', 4], ['environ 2 x 250 g', 2], ['125 g x 4', 4], ['4 pots de 125 g', 4], ['environ 500 g', 1]] as const) expect(readPacks(text)?.count, text).toBe(count);
    expect(readPieces('4 x 125 g environ')).toBeNull();
  });
  it('reads thousands that can only be thousands', () => {
    for (const text of ['1 000 g', '1\u00a0000\u00a0g', '1\u202f000 g', 'le sachet de 1 000 g']) expect(readAmount(text), text).toEqual({ unit: 'g', milli: 1_000_000, about: false });
    expect(readAmount('environ 1 000 g')).toEqual({ unit: 'g', milli: 1_000_000, about: true });
    expect(readAmount('2 050 g')?.milli).toBe(2_050_000);
    for (const text of ['lot de 2 125 g', 'pack de 6 075 cl']) expect(readAmount(text), text).toBeNull();
  });
  it('refuses a text that can be understood in two ways, or says more than an amount', () => {
    for (const text of ['', 'le kg', '75 lavages 1,5l', '4 fruits 500 g', '2x3x100g', '1 500 g', '1.500 g', '500 g + 20% offert', '800 g (440 g égoutté)', '0 g', '6 tranches 180 g', 'barquette de 400 - 500 g', '20 sacs de 30 l', '50 sachets de 1 l', 'lot de 2 sacs de 30 l', 'sacs 30 l x20', '30 L x 20', '1 l x 6']) expect(readAmount(text), text).toBeNull();
  });
  it('reads the number of pieces when one is written, and only one', () => {
    for (const [text, count] of [['12 œufs', 12], ['x12', 12], ['boîte de 12', 12], ['boîte de 6 œufs', 6], ['4 pots de 125 g', 4], ['pack de 6 bouteilles de 1,5 l', 6], ['6 tranches 180 g', 6], ['180 g (6 tranches)', 6], ['125 g x 4', 4], ['10 sachets', 10], ['20 sacs de 30 l', 20], ['la pièce', 1], ['1 pièce', 1]] as const) expect(readPieces(text), text).toBe(count);
    for (const text of ['470 g', 'la bouteille de 1,5 l', '12', '2 boîtes de 6 œufs', 'boîte de 30 lavages', '30 doses', 'x75 lavages', '5 céréales', '0 pièce', '1000 pièces']) expect(readPieces(text), text).toBeNull();
  });
});

describe('a count that is not certain', () => {
  it('is asked, never taken', () => {
    for (const text of ['12 + 4 rouleaux', '6+2 rouleaux offerts', '6 œufs + 2 offerts', 'boîte de 10 + 2 gratuits', '1 sachet de 10 madeleines', '1 pack de 6 yaourts', '2 paquets de 12 biscuits', '2 x 44 couches', 'lot de 2x6',
      '6 packs de 6 x 25 cl', '2 à 3 pièces', '2-3 pièces', '4/6 tranches', '1/2 pièce', '1 200 pièces', '33 x 33 cm', '20 serviettes 33 x 33 cm', 'barquette de 400 - 500 g', 'sachet de 500 - 600 g', 'environ 4 pièces', '4 pièces environ',
      'env. 6 tranches, 200 g', 'minimum 4 tranches', '1 paquet', '1 pot de 470 g', '1 x 500 g', 'x4 (dont 1 offert)', '3 plaquettes de 10', '4 tranches sur 8', '12 œufs de 53 à 63 g', '1 bidon 30 lavages']) {
      const content = contentOf(reference(text), 'piece');
      expect([readPieces(text), content.milli, toAsk(content)], text).toEqual([null, null, true]);
    }
  });
  it('is asked when the name says otherwise', () => {
    const named = (text: string, name: string, prices: SeenPrice[] = [seen(2, '')]) => contentOf(reference(text, prices, { name }), 'piece');
    for (const [text, name, proposal] of [['la pièce', 'Pack de 6 yaourts', 6], ['l’unité', 'Pains burger x4', 4], ['1 pièce', 'Boîte de 12 œufs', 12], ['la pièce', 'Pizza 4 fromages', null], ['la pièce', 'Pizza 26 cm', null], ['la pièce', 'Lot de 2 packs de 6 yaourts', null],
      ['le lot de 2', 'Boîte de 6 œufs', null], ['2 boîtes', 'Œufs x6', null], ['2 paquets', 'Papier toilette 12 rouleaux', null], ['2 packs', '6 yaourts nature', null], ['x2', '4 tranches de jambon lot de 2', null],
      ['le lot de 2', 'Papier toilette 12 maxi rouleaux', null], ['le lot de 2', 'Papier toilette 12 grand rouleau', null], ['2 paquets', '12 mini saucisses', null], ['le lot de 2', 'Rasoirs jetables 5+1', null], ['le lot de 2', 'Compotes 12 + 4 pomme', null], ['2 packs', 'Coca 1,5L (6)', null]] as const) {
      const content = named(text, name);
      expect([content.milli, toAsk(content), content.proposal], `${text}, ${name}`).toEqual([null, true, proposal]);
    }
    // The same number, or one that counts something else.
    for (const [text, name, count] of [['la pièce', 'Camembert 250 g', 1], ['12 rouleaux', 'Papier toilette 12 rouleaux 3 épaisseurs', 12], ['boîte de 6', 'Œufs calibre 53', 6], ['4 pots de 125 g', 'Yaourts 0% 4 x 125 g', 4], ['x20', 'Serviettes 33 x 33 cm', 20], ['x8', 'Pain aux 5 céréales', 8],
      ['x10', 'Café intensité 8 x10', 10], ['x44', 'Couches taille 4 x44', 44], ['6 œufs', 'Œufs calibre 53/63 moyens', 6], ['x12', 'Papier toilette 3 plis 12 rouleaux', 12], ['6 x 25 cl', '1664 bière blonde', 6]] as const)
      expect(named(text, name).milli, `${text}, ${name}`).toBe(count * 1000);
  });
  it('is taken all the same when the text says what the pieces are and their price agrees', () => {
    const named = (text: string, name: string, price: number, by: string) => contentOf(reference(text, [seen(price, by)], { name }), 'piece').milli;
    expect(named('12 rouleaux', 'Papier toilette 12 rouleaux = 24 standards', 6, '0,50 €/unité')).toBe(12_000);
    expect(named('12 rouleaux', 'Papier toilette 12 rouleaux = 24 standards', 6, '0,25 €/unité')).toBe(null);
    // Here the shop may price a box, a pack or a whole lot by the piece.
    for (const [text, name, price, by] of [['la pièce', 'Pack de 6 yaourts', 2, '2,00 €/pièce'], ['l’unité', 'Pains burger x4', 2, '2,00 €/unité'], ['le lot de 2', 'Boîte de 6 œufs', 3.6, '1,80 €/unité'], ['2 paquets', 'Papier toilette 12 rouleaux', 8, '4,00 €/unité'],
      ['2 pièces', '2 packs de 6 yaourts', 3.6, '1,80 €/pièce'], ['x2', 'Yaourts 6 x2', 3.6, '1,80 €/unité']] as const) expect(named(text, name, price, by), `${text}, ${name}`).toBe(null);
  });
  it('is proposed from the price when the text holds several numbers, not from the name', () => {
    const named = (text: string, name: string, prices: SeenPrice[] = []) => contentOf(reference(text, prices, { name }), 'piece').proposal;
    expect(named('12 + 4 rouleaux', 'Papier toilette 12 rouleaux', [seen(4.8, '0,30 €/pièce')])).toBe(16);
    expect(named('12 + 4 rouleaux', 'Papier toilette 12 rouleaux')).toBe(null);
    expect(named('2 x 44 couches', 'Couches lot de 2')).toBe(null);
    // One number on the packaging: it comes before that of the name.
    expect(named('6 œufs frais', 'Œufs x12')).toBe(6);
    expect(named('', 'Œufs x12')).toBe(12);
  });
  it('is not made vague by a word that only begins like one that is', () => {
    const named = (name: string, prices: SeenPrice[]) => contentOf(reference('', prices, { name }), 'piece').milli;
    expect(named('Mini babybel x12', [seen(3.6, '0,30 €/pièce')])).toBe(12_000);
    expect(named('Enveloppes lot de 50', [seen(5, '0,10 €/pièce')])).toBe(50_000);
    for (const name of ['Rouleaux mini 12 rouleaux', 'Rouleaux minimum x12', 'Rouleaux environ x12', 'Rouleaux gratuits x12', 'Rouleaux offerts x12']) expect(named(name, [seen(3.6, '0,30 €/pièce')]), name).toBe(null);
  });
  it('is proposed when it is the only number there is', () => {
    const proposed = (text: string, prices: SeenPrice[] = []) => contentOf(reference(text, prices), 'piece').proposal;
    expect(['environ 4 pièces', '4 tranches (plein air)', '1 pot de 470 g', '12 + 4 rouleaux', 'barquette de 400 - 500 g', '1 sachet de 10 madeleines', '33 x 33 cm'].map(text => proposed(text))).toEqual([4, 4, 1, null, null, null, null]);
    expect(proposed('12 + 4 rouleaux', [seen(4.8, '0,30 €/pièce')])).toBe(16);
  });
  it('stays a question when the name announces free pieces, even at a price that agrees', () => {
    const named = (name: string) => contentOf(reference('12 rouleaux', [seen(4.8, '0,40 €/pièce')], { name }), 'piece').milli;
    expect(named('Papier toilette 12 rouleaux = 24 standards')).toBe(12_000);
    for (const name of ['Papier toilette 12 rouleaux + 4 offerts', 'Papier toilette 12 rouleaux dont 4 gratuits']) expect(named(name), name).toBe(null);
  });
  it('stays a question when the price by the piece agrees with one of the numbers', () => {
    for (const [text, price, by, proposal] of [['12 + 4 rouleaux', 4.8, '0,40 €/pièce', 12], ['12 rouleaux + 4 offerts', 4.8, '0,40 €/pièce', 12], ['6 rouleaux + offerts', 3, '0,50 €/pièce', 6], ['2 à 3 pièces', 3, '1,00 €/pièce', 3],
      ['environ 4 pièces', 4, '1,00 €/pièce', 4], ['10 ou 11 œufs', 1.05, '0,10 €/pièce', 11], ['1 sachet de 10 madeleines', 2, '0,20 €/pièce', 10], ['2 x 44 couches', 20, '0,23 €/pièce', 87]] as const)
      expect(contentOf(reference(text, [seen(price, by)]), 'piece'), text).toMatchObject({ milli: null, proposal });
    // The only number there is, and the price agrees.
    expect(contentOf(reference('4 tranches (plein air)', [seen(2, '0,50 €/pièce')]), 'piece').milli).toBe(4000);
  });
});

describe('what a package holds', () => {
  const holds = (quantity: string, unit: Unit, prices: SeenPrice[] = [], more: Partial<Reference> = {}) => contentOf(reference(quantity, prices, more), unit);
  it('is the text of the packaging, when the unit price says the same or nothing', () => {
    expect(holds('470 g', 'g', [seen(1.25, '2,66 €/kg')])).toMatchObject({ milli: 470_000, said: false });
    expect(toAsk(holds('470 g', 'g', [seen(1.25, '2,66 €/kg'), seen(1.3, 'Prix choc', 's2')]))).toBe(false);
    expect(holds('environ 500 g', 'g', [seen(5, '9,50 €/kg')])).toMatchObject({ milli: 500_000, about: true });
    expect(holds('6 x 1 L', 'ml', [seen(6.6, '1.10 € / L')]).disputed.size).toBe(0);
  });
  it('is asked when a unit price says something else, for that store alone', () => {
    const content = holds('800 g', 'g', [seen(1.76, '4,00 €/kg'), seen(2, '2,50 €/kg', 's2')]);
    expect(toAsk(content)).toBe(true);
    expect([...content.disputed].map(([store, by]) => [store, Math.round(by / 1000)])).toEqual([['s1', 440]]);
    const need: Need = { amount: 1000, unit: 'g' };
    expect(packagesFor(need, content, seen(1.76, '4,00 €/kg'))).toBeNull();
    expect(packagesFor(need, content, seen(2, '2,50 €/kg', 's2'))).toMatchObject({ count: 2, cents: 400 });
  });
  it('allows for prices rounded to the cent, and for no more', () => {
    // 0,29 € at 0,19 €/L stands for 1,526 l: the rounding of such small prices explains it.
    expect(holds('1,5 l', 'ml', [seen(0.29, '0,19 €/L')]).disputed.size).toBe(0);
    // 5 % too much on large prices is another content.
    expect(Math.round(holds('950 g', 'g', [seen(10, '10,00 €/kg')]).disputed.get('s1')!)).toBe(1_000_000);
    expect(holds('470 g', 'g', [seen(1.25, '0,27 €/100 g')]).disputed.size).toBe(0);
    expect(Math.round(holds('800 g', 'g', [seen(1.25, '0,27 €/100 g')]).disputed.get('s1')! / 1000)).toBe(463);
  });
  it('allows a little more for "environ", not anything', () => {
    expect(holds('environ 500 g', 'g', [seen(5.4, '10,00 €/kg')]).disputed.size).toBe(0);
    expect(holds('500 g', 'g', [seen(5.4, '10,00 €/kg')]).disputed.size).toBe(1);
    expect(holds('environ 500 g', 'g', [seen(7, '10,00 €/kg')]).disputed.size).toBe(1);
  });
  it('is compared with the unit price of every store', () => {
    expect([...holds('470 g', 'g', [seen(1.25, '2,66 €/kg'), seen(1.76, '4,00 €/kg', 's2')]).disputed.keys()]).toEqual(['s2']);
  });
  it('multiplies a volume written before its count only when a unit price confirms it', () => {
    expect(holds('30 L x 20', 'ml', [seen(2, '')])).toMatchObject({ milli: null });
    expect(toAsk(holds('30 L x 20', 'ml', [seen(2, '')]))).toBe(true);
    expect(holds('1 L x 6', 'ml', [seen(6, '1,00 €/L')])).toMatchObject({ milli: 6_000_000 });
    expect(holds('30 L x 20', 'piece', [seen(2, '')]).milli).toBe(20_000);
  });
  it('takes a number out of a longer text or of the name only when a unit price confirms it', () => {
    expect(holds('75 lavages 1,5l', 'ml', [seen(9.9, '6,60 €/L')]).milli).toBe(1_500_000);
    expect(holds('', 'g', [seen(2.5, '5,00 €/kg')], { name: 'Muesli 5 céréales 500g' }).milli).toBe(500_000);
    expect(holds('', 'ml', [seen(6.6, '1,10 €/L')], { name: 'Lait 6x1L' }).milli).toBe(6_000_000);
    expect(holds('', 'piece', [seen(3.6, '0,30 €/pièce')], { name: 'Œufs plein air x12' }).milli).toBe(12_000);
    const alone = holds('75 lavages 1,5l', 'ml');
    expect([alone.milli, toAsk(alone)]).toEqual([null, true]);
  });
  it('is only estimated by the unit price when nothing is written, which is not enough', () => {
    const content = holds('', 'g', [seen(1.33, '2,66 €/kg')]);
    expect([content.milli, content.estimate, toAsk(content)]).toEqual([null, 500_000, true]);
  });
  it('is never converted from one unit to another', () => {
    expect(holds('1 l', 'g')).toMatchObject({ milli: null, other: 'ml' });
    expect(holds('', 'ml', [seen(2, '4 €/kg')])).toMatchObject({ milli: null, other: 'g' });
    expect(toAsk(holds('1 l', 'g'))).toBe(false);
  });
  it('is asked in pieces when no number is written, with one to confirm', () => {
    expect(holds('470 g', 'piece')).toMatchObject({ milli: null, proposal: 1 });
    expect(holds('300 g', 'piece', [], { name: 'Croissants 6 pièces 300g' })).toMatchObject({ milli: null, proposal: 6 });
    expect(holds('', 'piece', [seen(3.6, '0,30 €/pièce')])).toMatchObject({ milli: null, proposal: 12 });
    expect(holds('', 'piece')).toMatchObject({ milli: null, proposal: null });
    expect(holds('4 pots de 125 g', 'piece').milli).toBe(4000);
  });
  it('is what the visitor said, before anything read, each unit on its own', () => {
    const said = { holds: { g: 440 } };
    expect(holds('800 g', 'g', [seen(1.76, '4,00 €/kg'), seen(2, '2,50 €/kg', 's2')], said)).toMatchObject({ milli: 440_000, said: true, disputed: new Map() });
    expect(holds('1 l', 'g', [], said).milli).toBe(440_000);
    expect(holds('800 g', 'piece', [], said).milli).toBeNull();
  });
  it('ignores a unit price too coarse to tell anything', () => {
    expect(toAsk(holds('100 g', 'g', [seen(0.04, '0,40 €/kg')]))).toBe(false);
  });
});

describe('how many packages', () => {
  const bought = (wanted: Need & { unit: Unit }, quantity: string, price: number | null, more: Partial<Reference> = {}) => packagesFor(wanted, contentOf(reference(quantity, [], more), wanted.unit), seen(price));
  it('buys whole packages and counts what is paid', () => {
    expect(bought({ amount: 1000, unit: 'g' }, '470 g', 1.25)).toEqual({ count: 3, milli: 1_410_000, cents: 375 });
    expect(bought({ amount: 1000, unit: 'g' }, '4 pots de 125 g', 1.1)).toEqual({ count: 2, milli: 1_000_000, cents: 220 });
    expect(bought({ amount: 7, unit: 'piece' }, 'boîte de 6', 2.15)).toEqual({ count: 2, milli: 12_000, cents: 430 });
    expect(bought({ amount: 1, unit: 'ml' }, '1,5 l', 0.29)).toEqual({ count: 1, milli: 1_500_000, cents: 29 });
    // 0.1 + 0.2: whole numbers all along, no package too many.
    expect(bought({ amount: 900, unit: 'g' }, '0,3 kg', 0.1)).toEqual({ count: 3, milli: 900_000, cents: 30 });
  });
  it('says nothing rather than zero', () => {
    expect(bought({ amount: 1000, unit: 'g' }, '470 g', null)).toBeNull();
    expect(bought({ amount: 1000, unit: 'g' }, '', 1.25)).toBeNull();
    expect(bought({ amount: 1000, unit: 'g' }, '1 l', 1.25)).toBeNull();
    expect(packagesFor({ amount: 1000, unit: 'g' }, contentOf(reference('1 l'), 'ml'), seen(1))).toBeNull();
    expect(packagesFor({ amount: 1000, unit: 'g' }, null, seen(1))).toBeNull();
  });
  it('buys the number of packages asked for, whatever they hold', () => {
    expect(packagesFor({ amount: 3, unit: 'pack' }, null, seen(1.15))).toEqual({ count: 3, milli: null, cents: 345 });
    // Neither an unknown content nor a disputed one matters.
    expect(packagesFor({ amount: 2, unit: 'pack' }, contentOf(reference('', [seen(1.76, '4,00 €/kg')]), 'g'), seen(1.76, '4,00 €/kg'))).toMatchObject({ count: 2, cents: 352 });
    expect(packagesFor({ amount: 2, unit: 'pack' }, contentOf(reference('800 g', [seen(1.76, '4,00 €/kg')]), 'g'), seen(1.76, '4,00 €/kg'))).toMatchObject({ count: 2, cents: 352 });
    expect(packagesFor({ amount: 3, unit: 'pack' }, null, seen(null))).toBeNull();
  });
});

describe('the wanted quantity', () => {
  it('is a whole number within bounds, spaces allowed', () => {
    expect(typedAmount(' 1 000 ', 'g')).toEqual({ amount: 1000, refusal: '' });
    expect(typedAmount('  ', 'g')).toEqual({ amount: null, refusal: '' });
    expect(typedAmount('999', 'piece').amount).toBe(999);
    for (const [raw, unit] of [['1,5', 'g'], ['0', 'g'], ['-3', 'g'], ['1e3', 'g'], ['1000001', 'g'], ['1000', 'piece'], ['500 g', 'g'], ['٣', 'g']] as const) {
      expect(typedAmount(raw, unit), raw).toMatchObject({ amount: null });
      expect(plain(typedAmount(raw, unit).refusal), raw).toMatch(unit === 'piece' ? /de 1 à 999 pièces/ : /de 1 à 1 000 000 g/);
    }
  });
  it('may be a number of packages, 99 at most', () => {
    expect([typedAmount('2', 'pack'), typedAmount('99', 'pack')]).toEqual([{ amount: 2, refusal: '' }, { amount: 99, refusal: '' }]);
    for (const raw of ['100', '0', '1,5']) expect(plain(typedAmount(raw, 'pack').refusal), raw).toMatch(/de 1 à 99 paquets\.$/);
    expect(MOST.pack).toBe(99);
  });
  it('compares in three units only: packages are counted, never compared', () => {
    expect(UNITS).toEqual(['g', 'ml', 'piece']);
    expect(NEEDS).toEqual(['pack', 'g', 'ml', 'piece']);
    expect(readHolds({ pack: 2, g: 5 })).toEqual({ g: 5 });
  });
  it('is written in French', () => {
    expect([needLabel({ amount: 1000, unit: 'g' }), needLabel({ amount: 1, unit: 'piece' }), needLabel({ amount: 12, unit: 'piece' }), amountLabel(1500, 'ml')].map(plain)).toEqual(['1 kg', '1 pièce', '12 pièces', '1,5 ml']);
    expect([amountLabel(999_000, 'g'), amountLabel(1_250_000, 'g'), amountLabel(6_000_000, 'ml')].map(plain)).toEqual(['999 g', '1,25 kg', '6 l']);
    expect([needLabel({ amount: 1, unit: 'pack' }), needLabel({ amount: 2, unit: 'pack' })]).toEqual(['1\u00a0paquet', '2\u00a0paquets']);
  });
  it('is read back only when it is one', () => {
    expect(readNeed({ amount: 500, unit: 'g', cookie: 'private' })).toEqual({ amount: 500, unit: 'g' });
    expect(readNeed({ amount: 99, unit: 'pack' })).toEqual({ amount: 99, unit: 'pack' });
    expect(readNeed({ amount: 100, unit: 'pack' })).toBeUndefined();
    for (const value of [undefined, null, 500, {}, { amount: '500', unit: 'g' }, { amount: 1.5, unit: 'g' }, { amount: 0, unit: 'g' }, { amount: MOST.piece + 1, unit: 'piece' }, { amount: 5, unit: 'kg' }, { amount: 5, unit: 'constructor' }]) expect(readNeed(value)).toBeUndefined();
    expect(readHolds({ g: 500, ml: -1, piece: 6, kg: 1 })).toEqual({ g: 500, piece: 6 });
    for (const value of [undefined, null, [], {}, { g: 0 }, { g: '5' }]) expect(readHolds(value)).toBeUndefined();
  });
});
