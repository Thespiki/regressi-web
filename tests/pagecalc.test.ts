import { describe, it, expect } from 'vitest';
import { Workspace } from '../src/core/calc/workspace';
import { newDoc, newGrandeur, newPage } from '../src/core/model';
import { calculerPage } from '../src/core/pagecalc';

function doc2() {
  const doc = newDoc();
  doc.variables.push(newGrandeur('t'), newGrandeur('y'));
  const p1 = newPage(2, 5);
  const p2 = newPage(2, 4);
  for (let i = 0; i < 5; i++) {
    p1.valeurs[0][i] = i;
    p1.valeurs[1][i] = 2 * i;
  }
  for (let i = 0; i < 4; i++) {
    p2.valeurs[0][i] = 0.5 + i;
    p2.valeurs[1][i] = 10;
  }
  doc.pages.push(p1, p2);
  return { doc, ws: new Workspace(doc) };
}

describe('calcul entre pages', () => {
  it('moyenne sur la zone commune, interpolée sur la première page', () => {
    const { doc, ws } = doc2();
    const p = calculerPage(doc, ws, 1);
    if (typeof p === 'string') throw new Error(p);
    expect(Array.from(p.valeurs[0])).toEqual([1, 2, 3]);
    expect(Array.from(p.valeurs[1])).toEqual([6, 7, 8]);
    expect(p.experimentale).toBe(false);
    expect(p.commentaire).toBe('Moyenne(1..2)');
  });
  it('max, min, écart-type', () => {
    const { doc, ws } = doc2();
    const mx = calculerPage(doc, ws, 2) as never as { valeurs: Float64Array[] };
    expect(Array.from(mx.valeurs[1])).toEqual([10, 10, 10]);
    const mn = calculerPage(doc, ws, 3) as never as { valeurs: Float64Array[] };
    expect(Array.from(mn.valeurs[1])).toEqual([2, 4, 6]);
    const et = calculerPage(doc, ws, 4) as never as { valeurs: Float64Array[] };
    expect(et.valeurs[1][0]).toBeCloseTo(Math.sqrt(32), 12);
  });
  it('expression de page(n)', () => {
    const { doc, ws } = doc2();
    const p = calculerPage(doc, ws, 5, 'page(2)-page(1)');
    if (typeof p === 'string') throw new Error(p);
    expect(Array.from(p.valeurs[1])).toEqual([8, 6, 4]);
    expect(calculerPage(doc, ws, 5, 'page(3)')).toMatch(/2 pages/);
    expect(calculerPage(doc, ws, 5, 'y')).toBeTypeOf('string');
  });
});

describe('opérations sur les pages', () => {
  it('distribuer : chaque variable non gardée devient une page', async () => {
    const { distribuerPages } = await import('../src/core/pages');
    const { variablesExp } = await import('../src/core/model');
    const doc = newDoc();
    doc.variables.push(newGrandeur('t'), newGrandeur('u1'), newGrandeur('u2'));
    const p = newPage(3, 3);
    for (let i = 0; i < 3; i++) {
      p.valeurs[0][i] = i;
      p.valeurs[1][i] = 10 + i;
      p.valeurs[2][i] = 20 + i;
    }
    doc.pages.push(p);
    expect(distribuerPages(doc, new Set(['t']), 'u')).toBe(2);
    expect(variablesExp(doc).map((v) => v.nom)).toEqual(['t', 'u']);
    expect(Array.from(doc.pages[1].valeurs[1])).toEqual([20, 21, 22]);
    expect(doc.pages[0].commentaire).toBe('grandeur=u1');
  });
  it('grouper colonnes', async () => {
    const { grouperColonnes } = await import('../src/core/pages');
    const { variablesExp } = await import('../src/core/model');
    const { doc } = doc2();
    grouperColonnes(doc);
    expect(doc.pages.length).toBe(1);
    expect(variablesExp(doc).map((v) => v.nom)).toEqual(['t', 'y', 't2', 'y2']);
    expect(Array.from(doc.pages[0].valeurs[3])).toEqual([10, 10, 10, 10, NaN]);
  });
  it('rééchantillonner', async () => {
    const { reechantillonnerPage } = await import('../src/core/pages');
    const p = newPage(2, 9);
    for (let i = 0; i < 9; i++) {
      p.valeurs[0][i] = i;
      p.valeurs[1][i] = Math.sin(i / 3);
    }
    const q = structuredClone(p);
    reechantillonnerPage(q, 0, 3);
    expect(Array.from(q.valeurs[0])).toEqual([0, 3, 6]);
    const r = structuredClone(p);
    reechantillonnerPage(r, 18, 0);
    // comme Regressi (SurEchantillon) : 1 + 9 × 2 points, le dernier intervalle prolongé
    expect(r.nmes).toBe(19);
    expect(r.valeurs[0][2]).toBeCloseTo(1, 12);
    expect(r.valeurs[1][2]).toBeCloseTo(Math.sin(1 / 3), 1);
  });
});
