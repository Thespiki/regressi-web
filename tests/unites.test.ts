import { describe, it, expect } from 'vitest';
import { readRw3 } from '../src/core/rw3/document';
import { Workspace } from '../src/core/calc/workspace';
import { AVEC_EXEMPLES, listExamples } from './examples';

describe.skipIf(!AVEC_EXEMPLES)('unités et incertitudes', () => {
  it('Charge-Condensateur : unité de V déduite, incertitude de VA', () => {
    const doc = readRw3(listExamples().find((e) => e.name === 'Charge-Condensateur.rw3')!.bytes).doc;
    const ws = new Workspace(doc);
    console.log(ws.grandeurs.map((g) => `${g.nom}[${g.unite}]`).join(' '), doc.memoGrandeurs);
    const VA = ws.byName('VA')!;
    expect(ws.incertitude(0, VA, 0)).toBeCloseTo((ws.colonne(0, VA)![0] + 5) / 256, 10);
    const t = ws.byName('t')!;
    expect(ws.incertitude(0, t, 3)).toBeCloseTo(30e-6, 12);
  });
});

describe('unités déduites nommées comme Regressi', () => {
  it('Ω.s devient H, s/Ω devient F, 1/s devient Hz', async () => {
    const { nommerUnite, lireUnite } = await import('../src/core/modele/unites');
    expect(nommerUnite(lireUnite('Ω.s')!)).toBe('H');
    expect(nommerUnite(lireUnite('s/Ω')!)).toBe('F');
    expect(nommerUnite(lireUnite('1/s')!)).toBe('Hz');
    expect(nommerUnite(lireUnite('kg.m/s2')!)).toBe('N');
    expect(nommerUnite(lireUnite('m/s')!)).toBe('m/s');
    expect(nommerUnite(lireUnite('mm/s')!)).toBe('mm/s');
  });
  it('préfixe sur une unité composée déduite seulement', async () => {
    const { paramEtPrecision } = await import('../src/core/modele/affichage');
    expect(paramEtPrecision('v0', 0.1342, 0.00018, 'm/s', true, true, 'eduscol', true)).toBe('v0=(134,20 ±0,18)mm/s');
    expect(paramEtPrecision('v0', 0.1342, 0.00018, 'm/s', true, true, 'eduscol', false)).toBe('v0=(134,20 ±0,18)10⁻³ m/s');
  });
});
