import { describe, it, expect } from 'vitest';
import { Workspace } from '../src/core/calc/workspace';
import { newDoc, newGrandeur, newPage } from '../src/core/model';
import { readRw3 } from '../src/core/rw3/document';
import { verifCreneau } from '../src/core/calc/fonctionsGlb';
import { AVEC_EXEMPLES, listExamples } from './examples';

/** Document à une variable x = f(i) et un mémo */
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

describe('créneau, triangle et syntaxe ancienne', () => {
  it('creneau(f,r) devient creneau(t,f,r)', () => {
    expect(verifCreneau('creneau(1000,0.5)', 't')).toBe('creneau(t,1000,0.5)');
    expect(verifCreneau('creneau(t,1000)', 't')).toBe('creneau(t,1000)');
    expect(verifCreneau('2*bruit(0.1)', 't')).toBe('2*noise(0.1)');
  });
  it('valeurs', () => {
    const ws = doc1('t', 8, (i) => i / 8, ['c=creneau(1,0.25)', 'tr=triangle(t,1,0.5)']);
    expect(ws.erreurs).toEqual([]);
    expect(Array.from(col(ws, 'c'))).toEqual([1, 1, -1, -1, -1, -1, -1, -1]);
    expect(col(ws, 'tr')[0]).toBe(-1);
    expect(col(ws, 'tr')[2]).toBeCloseTo(0);
    expect(col(ws, 'tr')[4]).toBeCloseTo(1);
  });
});

describe('fonctions de probabilité', () => {
  it('gauss, poisson, cnp, modul', () => {
    const ws = doc1('x', 3, (i) => i, ['g=gauss(x,0,1)', 'p=poisson(x,2)', 'c=cnp(5,2)', 'm=modul(x+7,0,5)']);
    expect(ws.erreurs).toEqual([]);
    expect(col(ws, 'g')[0]).toBeCloseTo(1 / Math.sqrt(2 * Math.PI), 8);
    expect(col(ws, 'p')[2]).toBeCloseTo(2 * Math.exp(-2), 10);
    expect(cst(ws, 'c')).toBe(10);
    expect(col(ws, 'm')[1]).toBe(3);
  });
  it('bessel J0 et J1', () => {
    const ws = doc1('x', 3, (i) => i, ['b0=bessel(0,x)', 'b1=bessel(1,x)']);
    // quadrature de Regressi : imprécise pour n=0 (intégrande infinie en 1), on garde ses valeurs
    expect(col(ws, 'b0')[1]).toBeCloseTo(0.7651976866, 1);
    expect(col(ws, 'b1')[2]).toBeCloseTo(0.5767248078, 3);
  });
});

describe('fonctions sur un signal', () => {
  const N = 1000;
  const memo = ['y=2*sin(2*π*5*t)', 'z=2*sin(2*π*5*t-π/2)', 'E=eff(y)', 'F=freq(y)', 'φ=phase(z,y)', 'I=init(y)', 'P=pos(t,y=1,up)', 'M=moyp(y)'];
  it('eff, freq, phase, init, pos, moyp', () => {
    const ws = doc1('t', N, (i) => i / 1000, memo);
    expect(ws.erreurs).toEqual([]);
    expect(cst(ws, 'E')).toBeCloseTo(Math.SQRT2, 2);
    expect(cst(ws, 'F')).toBeCloseTo(5, 2);
    expect(cst(ws, 'φ')).toBeCloseTo(Math.PI / 2, 1);
    expect(cst(ws, 'I')).toBe(0);
    expect(cst(ws, 'P')).toBeCloseTo(1 / 60, 2);
    expect(Math.abs(cst(ws, 'M'))).toBeLessThan(0.05);
  });
});

describe('solve', () => {
  it('racine par Newton, avec bornes', () => {
    const ws = doc1('a', 4, (i) => i + 1, ['x=solve(x^2-a)', 'y=solve(y^3=8,0,5)']);
    expect(ws.erreurs).toEqual([]);
    const x = col(ws, 'x');
    // arrêt de Regressi : f² < 1e-8·|x|
    for (let i = 0; i < 4; i++) expect(Math.abs(x[i])).toBeCloseTo(Math.sqrt(i + 1), 4);
    expect(cst(ws, 'y')).toBeCloseTo(2, 4);
  });
});

describe('complexes', () => {
  it('abs, arg, re, im', () => {
    const ws = doc1('x', 3, (i) => [0.1, 1, 10][i], ['G=1/abs(1+j*x)', 'φ=-arg(1+j*x)', 'R=re(1/(1+j*x))', 'I=im(1/(1+j*x))', 'φ2=arg(1/(1+j*x)^3)']);
    expect(ws.erreurs).toEqual([]);
    expect(col(ws, 'G')[1]).toBeCloseTo(1 / Math.SQRT2, 10);
    expect(col(ws, 'φ')[1]).toBeCloseTo(-Math.PI / 4, 10);
    expect(col(ws, 'R')[1]).toBeCloseTo(0.5, 10);
    expect(col(ws, 'I')[1]).toBeCloseTo(-0.5, 10);
    // comme Regressi : arg non ramené dans ]-π, π]
    expect(col(ws, 'φ2')[2]).toBeCloseTo(-3 * Math.atan(10), 10);
  });
  it('complexe hors de abs/arg/re/im refusé', () => {
    const ws = doc1('x', 3, (i) => i, ['G=1+j*x']);
    expect(ws.erreurs[0]?.message).toBe('Complexes non permis ici');
  });
});

describe.skipIf(!AVEC_EXEMPLES)('exemples', () => {
  it('Filtre-Bode, diode, pulse, logique se compilent', () => {
    for (const n of ['Filtre-Bode.rw3', 'diode.rw3', 'pulse.rw3', 'logique.rw3']) {
      const ws = new Workspace(readRw3(listExamples().find((e) => e.name === n)!.bytes).doc);
      expect(ws.erreurs, n).toEqual([]);
    }
  });
});
