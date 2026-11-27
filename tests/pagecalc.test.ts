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
