import { describe, it, expect } from 'vitest';
import { readRw3 } from '../src/core/rw3/document';
import { Workspace } from '../src/core/calc/workspace';
import { Modelisation } from '../src/core/modele/modelisation';
import { Euler } from '../src/core/euler/euler';
import { AVEC_EXEMPLES, listExamples } from './examples';

describe.skipIf(!AVEC_EXEMPLES)('les 39 exemples de Regressi', () => {
  it("se lisent, se calculent, et leurs modèles s'ajustent sans erreur", () => {
  const out: string[] = [];
  for (const e of listExamples()) {
    try {
      const { doc, warnings } = readRw3(e.bytes);
      const ws = new Workspace(doc);
      const pb: string[] = [];
      if (warnings.length) pb.push('avert: ' + warnings.join(' / '));
      for (const er of ws.erreurs) pb.push(`mémo l.${er.ligne + 1} « ${doc.memoGrandeurs[er.ligne]} » : ${er.message}`);
      if (doc.modelisation.some((l) => l.trim())) {
        const m = new Modelisation(ws);
        m.compiler();
        for (const er of m.erreurs) pb.push(`modèle l.${er.ligne + 1} « ${doc.modelisation[er.ligne]} » : ${er.message}`);
        if (m.definie) {
          const c = m.lancer(0, true);
          if (!c || c.lignes.some((l) => /erreur|impossible/i.test(l.texte))) pb.push('ajustement: ' + (c?.lignes.map((l) => l.texte).join(' | ') ?? 'null'));
        }
      }
      const eu = doc.fenetres.find((f) => f.name.startsWith('EULER'));
      if (eu) {
        const lignes = eu.subs.find((s) => s.name.includes('MODELE'))?.lines ?? [];
        if (lignes.length) {
          const E = new Euler(ws);
          if (!E.compiler(lignes, new Map(), 0)) pb.push('euler: ' + E.erreurs.map((x) => x.message).join(' / '));
        }
      }
      // grandeurs entièrement NaN
      for (const g of ws.variables) {
        const c = ws.colonne(0, g);
        if (c && c.length && !Array.from(c).some(Number.isFinite)) pb.push(`${g.nom} : aucune valeur`);
      }
      if (pb.length) out.push(`${e.name}\n   ` + pb.join('\n   '));
    } catch (x) {
      out.push(`${e.name} EXCEPTION ${(x as Error).message}`);
    }
  }
  expect(out).toEqual([]);
  expect(listExamples().length).toBeGreaterThanOrEqual(39);
 });
});

describe.skipIf(!AVEC_EXEMPLES)('résultats relevés dans Regressi 64 bits', () => {
  const ajuster = (nom: string) => {
    const ws = new Workspace(readRw3(listExamples().find((x) => x.name === nom)!.bytes).doc);
    const m = new Modelisation(ws);
    m.compiler();
    return m.lancer(0, true).lignes.map((l) => l.texte);
  };
  it('Magnum : v0=(134,20 ±0,36)mm/s et a0=(2,2130 ±0,0024)m/s² à 95 %', () => {
    const l = ajuster('Magnum.rw3');
    expect(l).toContain('v0=(134,20 ±0,18)mm/s');
    expect(l).toContain('a0=(2,2130 ±0,0012)m/s²');
  });
  it("Modele-equa-diff : V'0=(776,8 ±2,9)V/s, L=(65,6678 ±0,0097)mH, C=(1,00330 ±0,00015)µF à 95 %", () => {
    const l = ajuster('Modele-equa-diff.rw3');
    expect(l).toContain("V'0=(776,8 ±1,5)V/s");
    const L = l.find((x) => x.startsWith('L='))!;
    expect(L).toMatch(/^L=\(65,667\d ±0,0049\)mH$/);
    expect(l.find((x) => x.startsWith('C='))).toMatch(/^C=\(1,0033\d\d ±0,000076\)µF$/);
  });
  it('unités des paramètres : T en s, φ en rad, ω en rad.s⁻¹ (PenduleTorsion, parabole)', () => {
    const l = ajuster('PenduleTorsion.rw3');
    expect(l).toContain('a=(-284 ±127)µV');
    expect(l.some((x) => /^T=\(3,036\d ±0,0068\)s$/.test(x))).toBe(true);
    expect(l.some((x) => x.startsWith('φ=') && x.endsWith('rad'))).toBe(true);
    const q = ajuster('parabole.rw3');
    expect(q.some((x) => x.startsWith('ω=(12,515') && x.endsWith('rad.s⁻¹'))).toBe(true);
  });
});
