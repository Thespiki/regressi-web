import { describe, it, expect } from 'vitest';
import { Workspace } from '../src/core/calc/workspace';
import { newDoc, newGrandeur, newPage } from '../src/core/model';
import { readRw3 } from '../src/core/rw3/document';
import { AVEC_EXEMPLES, listExamples } from './examples';

/** Document avec t = 0..(n-1)·dt et les constantes expérimentales données */
function docT(n: number, dt: number, consts: Record<string, number>, memo: string[]) {
  const doc = newDoc();
  doc.variables.push(newGrandeur('t'));
  for (const c of Object.keys(consts)) doc.constantes.push(newGrandeur(c));
  const p = newPage(1, n);
  for (let i = 0; i < n; i++) p.valeurs[0][i] = i * dt;
  p.constValeurs = Object.values(consts);
  doc.pages.push(p);
  doc.memoGrandeurs = memo;
  return new Workspace(doc);
}

describe('équations différentielles du mémo', () => {
  it("y'=-y : exponentielle", () => {
    const ws = docT(101, 0.01, { y0: 1 }, ["y'=-y"]);
    expect(ws.erreurs).toEqual([]);
    const y = ws.colonne(0, ws.byName('y')!)!;
    const yp = ws.colonne(0, ws.byName("y'")!)!;
    expect(y[0]).toBe(1);
    // Regressi cumule les pas intermédiaires à l'ordre 1 (CalculDiff12) : précision d'environ h/3
    expect(Math.abs(y[100] / Math.exp(-1) - 1)).toBeLessThan(0.005);
    expect(Math.abs(yp[100] / Math.exp(-1) + 1)).toBeLessThan(0.005);
  });
  it('y"=-y : sinusoïde, écriture y" équivalente à y\'\'', () => {
    const ws = docT(629, 0.01, { y0: 1, "y'0": 0 }, ['y"=-y']);
    expect(ws.erreurs).toEqual([]);
    const y = ws.colonne(0, ws.byName('y')!)!;
    const ypp = ws.colonne(0, ws.byName("y''")!)!;
    for (const i of [100, 314, 628]) expect(y[i]).toBeCloseTo(Math.cos(i * 0.01), 4);
    expect(ypp[314]).toBeCloseTo(-Math.cos(3.14), 3);
  });
  it('système couplé déclaré dans n\'importe quel ordre', () => {
    const ws = docT(201, 0.01, { x0: 1, y0: 0 }, ["x'=-y", "y'=x"]);
    expect(ws.erreurs).toEqual([]);
    const x = ws.colonne(0, ws.byName('x')!)!;
    const y = ws.colonne(0, ws.byName('y')!)!;
    expect(Math.abs(x[200] - Math.cos(2))).toBeLessThan(0.01);
    expect(Math.abs(y[200] - Math.sin(2))).toBeLessThan(0.01);
    // à l'ordre 2, le schéma de Regressi est précis
    const ws2 = docT(201, 0.01, { x0: 1, "x'0": 0, y0: 0, "y'0": 1 }, ["x''=-x", "y''=-y"]);
    expect(ws2.colonne(0, ws2.byName('y')!)![200]).toBeCloseTo(Math.sin(2), 5);
  });
  it('valeur initiale absente : message', () => {
    const ws = docT(10, 0.1, {}, ["y'=-y"]);
    expect(ws.erreurs.map((e) => e.message)).toContain('Valeur initiale y0 non définie');
    expect(Number.isNaN(ws.colonne(0, ws.byName('y')!)![3])).toBe(true);
  });
  it("ligne « y''= » vide ignorée", () => {
    const ws = docT(10, 0.1, { y0: 1, "y'0": 0 }, ["y''=", "y''=-y"]);
    expect(ws.erreurs).toEqual([]);
  });
});

describe("méthode d'Euler", () => {
  it('x[i]=x[i-1]+… avec et sans valeur initiale', () => {
    const ws = docT(5, 1, {}, ['n=n[i-1]+1', 'c[i]=c[i-1]+t']);
    expect(ws.erreurs).toEqual([]);
    // n[0] : n[-1] non défini → 0 (comme Regressi), puis +1
    expect(Array.from(ws.colonne(0, ws.byName('n')!)!)).toEqual([0, 1, 2, 3, 4]);
    expect(Array.from(ws.colonne(0, ws.byName('c')!)!)).toEqual([0, 1, 3, 6, 10]);
  });
});

describe.skipIf(!AVEC_EXEMPLES)('exemples avec équations différentielles', () => {
  const ouvrir = (nom: string) => new Workspace(readRw3(listExamples().find((e) => e.name === nom)!.bytes).doc);
  it('oscillateur-Resistance-Negative et van-der-pol se compilent', () => {
    for (const n of ['oscillateur-Resistance-Negative.RW3', 'van-der-pol.rw3', 'planete.rw3', 'osscillation-forcee.rw3']) {
      const ws = ouvrir(n);
      expect(ws.erreurs, n).toEqual([]);
    }
  });
  it('planete : r reste fini et θ croît', () => {
    const ws = ouvrir('planete.rw3');
    const r = ws.colonne(0, ws.byName('r')!)!;
    const th = ws.colonne(0, ws.byName('θ')!)!;
    expect(Array.from(r).every(Number.isFinite)).toBe(true);
    expect(th[th.length - 1]).toBeGreaterThan(th[1]);
  });
});

describe('fichiers de J.-M. Millet (syntaxes de Regressi)', () => {
  it('Npoints : nombre de points de la page', () => {
    const ws = docT(6, 1, {}, ['u=stdev(t)/sqrt(Npoints)']);
    expect(ws.erreurs).toEqual([]);
    expect(ws.valeur(0, ws.byName('u')!)).toBeCloseTo(Math.sqrt(3.5) / Math.sqrt(6), 10);
  });
  it("Euler : z[0]=… puis z[i]=…, Δt, grandeur définie plus bas, vu[0] dans une expression, x'0=…", () => {
    const ws = docT(101, 0.01, {}, [
      "x'0=0.5_m/s", 'g=9.8', 'z[0]=0_m', 'vz[0]=0_m/s', 'az[0]=-g', 'k[0]=-2*vz[0]',
      'z[i]=z[i-1]+vz[i-1]*Δt', 'vz[i]=vz[i-1]+az[i-1]*Δt', 'az=-g-0.5*vz',
    ]);
    expect(ws.erreurs).toEqual([]);
    expect(ws.valeur(0, ws.byName("x'0")!)).toBe(0.5);
    const vz = ws.colonne(0, ws.byName('vz')!)!;
    const z = ws.colonne(0, ws.byName('z')!)!;
    let zz = 0, vv = 0;
    for (let i = 1; i <= 100; i++) {
      const a = -9.8 - 0.5 * vv;
      zz += vv * 0.01;
      vv += a * 0.01;
    }
    expect(vz[100]).toBeCloseTo(vv, 9);
    expect(z[100]).toBeCloseTo(zz, 9);
    expect(ws.valeur(0, ws.byName('k[0]')!)).toBe(-0);
  });
});
