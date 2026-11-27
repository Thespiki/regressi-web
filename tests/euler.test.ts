import { describe, it, expect } from 'vitest';
import { Euler } from '../src/core/euler/euler';
import { Workspace } from '../src/core/calc/workspace';
import { newDoc, newGrandeur, newPage } from '../src/core/model';

function ws(f: (t: number) => number, n = 21, tmax = 2) {
  const doc = newDoc();
  doc.variables.push({ ...newGrandeur('t'), unite: 's' }, { ...newGrandeur('v'), unite: 'm/s' });
  const p = newPage(2, n);
  for (let i = 0; i < n; i++) {
    const t = (i * tmax) / (n - 1);
    p.valeurs[0][i] = t;
    p.valeurs[1][i] = f(t);
  }
  doc.pages.push(p);
  return new Workspace(doc);
}

describe("méthode d'Euler (graphe Euler)", () => {
  it('chute libre : paramètres créés, valeurs initiales = premières mesures', () => {
    const e = new Euler(ws((t) => 3 + 9.81 * t));
    expect(e.compiler(['t[i]=t[i-1]+Δt', 'v[i]=v[i-1]+g*Δt'], new Map([['g', 9.81]]), 0)).toBe(true);
    expect(e.params.map((p) => p.nom)).toEqual(['g', 't0', 'v0']);
    expect(e.params.find((p) => p.nom === 'v0')!.valeur).toBe(3);
    expect(e.params.find((p) => p.nom === 't0')!.valeur).toBe(0);
    const r = e.calculer(0, 16);
    expect(r.erreur).toBeUndefined();
    expect(r.deltat).toBeCloseTo(2 / 16, 12);
    expect(r.valeurs[0][16]).toBeCloseTo(2, 12);
    expect(r.valeurs[1][16]).toBeCloseTo(3 + 9.81 * 2, 10);
    expect(r.precision[1]).toBeLessThan(1e-12);
  });
  it('décroissance : erreur propre à la méthode, (1-Δt/τ)^N', () => {
    const e = new Euler(ws((t) => 5 * Math.exp(-t / 0.5)));
    e.compiler(['t[i]=t[i-1]+Δt', 'v[i]=v[i-1]-v[i-1]/τ*Δt'], new Map([['τ', 0.5]]), 0);
    const r = e.calculer(0, 8);
    expect(r.valeurs[1][8]).toBeCloseTo(5 * Math.pow(1 - 0.25 / 0.5, 8), 12);
    const fin = e.calculer(0, 1024);
    expect(fin.precision[1]).toBeLessThan(r.precision[1]);
  });
  it("l'ordre des lignes compte ; i est l'indice du pas", () => {
    const e = new Euler(ws((t) => t * t));
    e.compiler(['t[i]=t[i-1]+Δt', 'v[i]=i'], new Map(), 0);
    const r = e.calculer(0, 4);
    expect(Array.from(r.valeurs[1])).toEqual([0, 1, 2, 3, 4]);
  });
  it('erreurs', () => {
    const e = new Euler(ws((t) => t));
    expect(e.compiler(['w[i]=1'], new Map(), 0)).toBe(false);
    expect(e.erreurs[0].message).toMatch(/inconnue/);
  });
});
