import { describe, it, expect } from 'vitest';
import { newDoc, newGrandeur, newPage, constantesExp, variablesExp } from '../src/core/model';
import {
  ajouterConstanteExp, permuterVariablesExp, rendreContinue, supprimerConstanteExp, supprimerLignes, trierLignesPage,
} from '../src/core/pages';
import { Workspace } from '../src/core/calc/workspace';

function doc3() {
  const d = newDoc();
  d.variables = [newGrandeur('t'), newGrandeur('x')];
  const p = newPage(2, 4);
  p.valeurs = [Float64Array.from([3, 1, 2, 0]), Float64Array.from([30, 10, 20, 0])];
  d.pages = [p];
  return d;
}

describe('Fenêtre Grandeurs : opérations du tableau', () => {
  it('supprime des lignes', () => {
    const d = doc3();
    supprimerLignes(d.pages[0], 1, 2);
    expect(d.pages[0].nmes).toBe(2);
    expect(Array.from(d.pages[0].valeurs[1])).toEqual([30, 0]);
  });

  it('trie les lignes selon une clé', () => {
    const d = doc3();
    trierLignesPage(d.pages[0], d.pages[0].valeurs[0]);
    expect(Array.from(d.pages[0].valeurs[0])).toEqual([0, 1, 2, 3]);
    expect(Array.from(d.pages[0].valeurs[1])).toEqual([0, 10, 20, 30]);
  });

  it('permute deux variables expérimentales', () => {
    const d = doc3();
    permuterVariablesExp(d, 0, 1);
    expect(variablesExp(d).map((v) => v.nom)).toEqual(['x', 't']);
    expect(d.pages[0].valeurs[0][0]).toBe(30);
  });

  it('rend continu un angle (sauts de 2π)', () => {
    const d = doc3();
    d.pages[0].valeurs[1] = Float64Array.from([3, 3.1, -3.1, -3.0]);
    rendreContinue(d, 1, 2 * Math.PI);
    const v = d.pages[0].valeurs[1];
    expect(v[2]).toBeCloseTo(-3.1 + 2 * Math.PI);
    expect(v[3]).toBeCloseTo(-3.0 + 2 * Math.PI);
  });

  it('ajoute puis supprime une constante expérimentale', () => {
    const d = doc3();
    ajouterConstanteExp(d, 'm', 'kg');
    d.pages[0].constValeurs[0] = 0.5;
    const ws = new Workspace(d);
    expect(ws.valeur(0, ws.byName('m')!)).toBe(0.5);
    supprimerConstanteExp(d, 'm');
    expect(constantesExp(d).length).toBe(0);
    expect(d.pages[0].constValeurs.length).toBe(0);
  });
});
