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
