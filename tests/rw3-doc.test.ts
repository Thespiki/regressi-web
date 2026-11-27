import { describe, it, expect } from 'vitest';
import { readRw3, writeRw3 } from '../src/core/rw3/document';
import { variablesExp } from '../src/core/model';
import { AVEC_EXEMPLES, listExamples } from './examples';

const examples = listExamples();

function normalize(doc: any) {
  // Comparaison profonde avec les Float64Array convertis et NaN rendus comparables.
  return JSON.parse(
    JSON.stringify(doc, (_k, v) => {
      if (v instanceof Float64Array) return Array.from(v, (x) => (Number.isNaN(x) ? 'NaN' : x));
      if (typeof v === 'number' && Number.isNaN(v)) return 'NaN';
      return v;
    }),
  );
}

describe.skipIf(!AVEC_EXEMPLES)('document Regressi', () => {
  let identiques = 0;
  for (const ex of examples) {
    it(`${ex.name} : lecture puis réécriture sans perte`, () => {
      const { doc } = readRw3(ex.bytes);
      expect(doc.variables.length).toBeGreaterThan(0);
      expect(doc.pages.length).toBeGreaterThan(0);
      for (const p of doc.pages) {
        expect(p.valeurs.length).toBe(variablesExp(doc).length);
        for (const c of p.valeurs) expect(c.length).toBe(p.nmes);
      }
      const bytes2 = writeRw3(doc);
      const { doc: doc2 } = readRw3(bytes2);
      expect(normalize(doc2)).toEqual(normalize(doc));
      if (Buffer.from(bytes2).equals(Buffer.from(ex.bytes))) identiques++;
    });
  }
  it('bilan', () => {
    console.log(`Fichiers réécrits à l'octet près par le modèle : ${identiques}/${examples.length}`);
  });
});

describe.skipIf(!AVEC_EXEMPLES)('Charge-Condensateur.rw3', () => {
  it('contenu attendu', () => {
    const ex = examples.find((e) => e.name === 'Charge-Condensateur.rw3')!;
    const { doc } = readRw3(ex.bytes);
    expect(doc.variables.map((v) => v.nom)).toEqual(['t', 'VA', 'V']);
    expect(doc.variables.map((v) => v.unite)).toEqual(['s', 'V', '']);
    expect(doc.variables[0].incertA).toBe('30µ');
    expect(doc.parametres.map((p) => p.nom)).toEqual(['a', 'τ']);
    expect(doc.modelisation[0]).toBe('V(t)=a*exp(-t/τ)');
    expect(doc.memoGrandeurs).toContain('V=Max(VA)-VA');
    const p = doc.pages[0];
    expect(p.nmes).toBe(51);
    expect(p.valeurs[1][3]).toBeCloseTo(1.0015);
    expect(p.paramValeurs[0]).toBeCloseTo(4.01377419215087);
  });
});
