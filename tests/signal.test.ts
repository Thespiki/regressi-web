import { describe, it, expect } from 'vitest';
import { Workspace } from '../src/core/calc/workspace';
import { newDoc, newGrandeur, newPage } from '../src/core/model';
import {
  efficaceInstantanee, frequenceInstantanee, integraleMuette, moyCentree, moyGlissante, peigne, phaseContinue,
} from '../src/core/calc/signal';

function doc1(nom: string, n: number, f: (i: number) => number, memo: string[], degres = false) {
  const doc = newDoc();
  doc.angleEnDegre = degres;
  doc.variables.push(newGrandeur(nom));
  const p = newPage(1, n);
  for (let i = 0; i < n; i++) p.valeurs[0][i] = f(i);
  doc.pages.push(p);
  doc.memoGrandeurs = memo;
  return new Workspace(doc);
}
const col = (ws: Workspace, nom: string) => ws.colonne(0, ws.byName(nom)!)!;
const cst = (ws: Workspace, nom: string) => ws.valeur(0, ws.byName(nom)!);

describe('lissages', () => {
  it('moyenne glissante : réponse 1 à un échelon', () => {
    const y = Array.from({ length: 200 }, () => 1);
    const l = moyGlissante(y, 4);
    expect(l[0]).toBe(1);
    expect(l[199]).toBeCloseTo(1, 12);
    const e = moyGlissante([0, 1, 1, 1], 1);
    const a = Math.exp(-1);
    expect(e[1]).toBeCloseTo(1 - a, 12);
    expect(e[2]).toBeCloseTo((1 - a) + a * (1 - a), 12);
  });
  it('moyenne centrée sur 2·ordre+1 points, bords raccourcis', () => {
    const y = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
    const l = moyCentree(y, 2);
    // une droite est conservée loin des bords
    for (let j = 2; j <= 7; j++) expect(l[j]).toBeCloseTo(j, 12);
    expect(l[0]).toBeCloseTo((0 + 1 + 2) / 3, 12);
    expect(l[1]).toBeCloseTo((0 + 1 + 2 + 3) / 4, 12);
    expect(l[8]).toBeCloseTo((6 + 7 + 8 + 9) / 4, 12);
    expect(l[9]).toBeCloseTo((7 + 8 + 9) / 3, 12);
  });
});

describe('fréquence, valeur efficace, phase', () => {
  const N = 2000;
  const t = Float64Array.from({ length: N }, (_, i) => i / 10000);
  const y = t.map((x) => 3 * Math.sin(2 * Math.PI * 50 * x));
  it('fréquence instantanée', () => {
    const f = frequenceInstantanee(t, y);
    expect(f[N / 2]).toBeCloseTo(50, 6);
    expect(f[N - 1]).toBeCloseTo(50, 6);
  });
  it('valeur efficace instantanée', () => {
    const e = efficaceInstantanee(y);
    // fenêtre arrêtée à un échantillon près, comme dans Regressi
    expect(e[N / 2]).toBeCloseTo(3 / Math.SQRT2, 1);
  });
  it('phase continue', () => {
    const brut = [3, -3, -2.5];
    const c = phaseContinue(brut, 2 * Math.PI);
    expect(c[1]).toBeCloseTo(-3 + 2 * Math.PI, 12);
    expect(c[2]).toBeCloseTo(-2.5 + 2 * Math.PI, 12);
    expect(Array.from(phaseContinue([170, -170], 360))).toEqual([170, 190]);
  });
  it('peigne et intégrale à variable muette', () => {
    expect(peigne(0.5, 1.0, 0.01)).toBe(1);
    expect(peigne(0.5, 1.2, 0.01)).toBe(0);
    expect(integraleMuette((x) => x * x, 0, 3)).toBeCloseTo(9, 2);
    expect(integraleMuette(Math.sin, 0, Math.PI)).toBeCloseTo(2, 3);
  });
});

describe('fonctions rares dans le mémo', () => {
  it('lisseF, lisseC, freqInst, effInst, phaseC, tCorr, peigne, intgd', () => {
    const ws = doc1('t', 1000, (i) => i / 10000, [
      'y=2*sin(2*π*50*t)',
      'l=lisseC(y,3)',
      'g=lisseG(y)',
      'fi=freqInst(y)',
      'e=rmsInst(y,0)',
      'θ=2*π*50*t',
      'm=θ-2*π*int(θ/(2*π))',
      'c=phaseC(m)',
      'τ=tcorr(y)',
      'p=peigne(t,0.001)',
      'A=intgd(x,0,1,x^2)',
      'B=intgd(u,0,t,2*u)',
    ]);
    expect(ws.erreurs).toEqual([]);
    expect(col(ws, 'fi')[500]).toBeCloseTo(50, 5);
    expect(col(ws, 'e')[500]).toBeCloseTo(Math.SQRT2, 2);
    const c = col(ws, 'c');
    const th = col(ws, 'θ');
    for (let i = 0; i < 1000; i += 97) expect(c[i]).toBeCloseTo(th[i], 9);
    expect(col(ws, 'τ')[999]).toBeCloseTo(0.0999, 12);
    expect(col(ws, 'p')[10]).toBe(1);
    expect(col(ws, 'p')[11]).toBe(0);
    expect(cst(ws, 'A')).toBeCloseTo(1 / 3, 3);
    expect(col(ws, 'B')[500]).toBeCloseTo(0.05 * 0.05, 6);
    expect(col(ws, 'l').length).toBe(1000);
    expect(col(ws, 'g')[0]).toBe(0);
  });
  it('moyF et sommeF sur le spectre', () => {
    const ws = doc1('t', 1024, (i) => i / 1024, ['y=sin(2*π*8*t)', 'S=sommeF(y^2)', 'M=moyF(y^2)', 'F=sommeF(f*y)/sommeF(y)']);
    expect(ws.erreurs).toEqual([]);
    expect(cst(ws, 'S')).toBeGreaterThan(0);
    expect(cst(ws, 'M')).toBeCloseTo(cst(ws, 'S') / 1024, 12);
    // fréquence moyenne pondérée par l'amplitude : la raie à 8 Hz domine
    expect(cst(ws, 'F')).toBeCloseTo(8, 0);
  });
  it('erreurs : lissage non isolé, variable muette existante, page()', () => {
    const ws = doc1('t', 10, (i) => i, ['a=2*lisseC(t)', 'b=intgd(t,0,1,t)', 'c=page(1)']);
    expect(ws.erreurs.length).toBe(3);
  });
});

describe('boucles for du mémo', () => {
  it('bornes : entiers, Npoints, + et -', async () => {
    const { borneBoucle } = await import('../src/core/calc/workspace');
    expect(borneBoucle('1', 50)).toBe(1);
    expect(borneBoucle('Npoints-1', 50)).toBe(49);
    expect(borneBoucle('-(2+3)+10', 50)).toBe(5);
    expect(borneBoucle('2*3', 50)).toBeNaN();
  });
  it('la boucle limite le calcul des lignes récurrentes', () => {
    const ws = doc1('t', 10, (i) => i, [
      'for i:=1 to Npoints-5 do',
      'u[i]=u[i-1]+i',
      'end',
    ]);
    expect(ws.erreurs).toEqual([]);
    const u = col(ws, 'u');
    expect(Array.from(u.slice(0, 6))).toEqual([0, 1, 3, 6, 10, 15]);
    expect(u[6]).toBeNaN();
  });
  it('erreurs de syntaxe', () => {
    const ws = doc1('t', 10, (i) => i, ['for i=1 to 5', 'end', 'end']);
    expect(ws.erreurs.map((e) => e.message)).toEqual(['Syntaxe de boucle for i:=exp to exp do', 'end permis en fin de boucle', 'end permis en fin de boucle']);
  });
});
