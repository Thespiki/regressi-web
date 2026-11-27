import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { readRw3 } from '../src/core/rw3/document';
import { fusionnerDocument, importerTraitements } from '../src/core/pages';
import { variablesExp } from '../src/core/model';
import { Workspace } from '../src/core/calc/workspace';

const lire = (f: string) => readRw3(new Uint8Array(readFileSync('../sources/msi-extrait/Exemples/' + f))).doc;

describe('Fichier > Fusionner / Importer traitements', () => {
  it('fusionne un fichier avec lui-même : pages doublées, mêmes variables', () => {
    const a = lire('Magnum.rw3');
    const b = lire('Magnum.rw3');
    const n0 = a.pages.length;
    const nv = variablesExp(a).length;
    expect(fusionnerDocument(a, b)).toBe(n0);
    expect(a.pages.length).toBe(2 * n0);
    expect(variablesExp(a).length).toBe(nv);
    expect(Array.from(a.pages[n0].valeurs[1])).toEqual(Array.from(b.pages[0].valeurs[1].subarray(0, b.pages[0].nmes)));
    const ws = new Workspace(a);
    expect(ws.erreurs).toEqual([]);
  });

  it('fusionne deux fichiers différents : variables ajoutées, valeurs absentes = NaN', () => {
    const a = lire('Magnum.rw3');
    const b = lire('Bille.rw3');
    const noms = new Set(variablesExp(a).map((v) => v.nom));
    fusionnerDocument(a, b);
    for (const v of variablesExp(b)) expect(variablesExp(a).some((x) => x.nom === v.nom)).toBe(true);
    const nouvelle = variablesExp(a).findIndex((v) => !noms.has(v.nom));
    if (nouvelle >= 0) expect(Number.isNaN(a.pages[0].valeurs[nouvelle][0])).toBe(true);
    expect(() => new Workspace(a)).not.toThrow();
  });

  it('importe les traitements : lignes inconnues ajoutées après Ajout, modèle remplacé', () => {
    const b = lire('Magnum.rw3');
    const r = importerTraitements(['x=1'], ['ancien'], b);
    if (b.memoGrandeurs.some((l) => /=/.test(l) && !l.trim().startsWith("'"))) expect(r.memo).toContain("'Ajout");
    if (b.modelisation.some((l) => l.trim())) expect(r.modele).toEqual(b.modelisation);
    const r2 = importerTraitements(b.memoGrandeurs, [], b);
    expect(r2.memo).toEqual(b.memoGrandeurs);
  });
});
