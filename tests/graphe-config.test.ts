import { describe, it, expect } from 'vitest';
import { ecrireConfigGraphe, lireConfigGraphe, lireOptionsGraphe, MONDE_DROITE, MONDE_GAUCHE, OG_GRILLE, OG_MEME_ZERO, TRACE_LIGNE, TRACE_POINT } from '../src/app/graph/config';
import { makeSection, type Rw3Section } from '../src/core/rw3/sections';

describe('Graphe : section GRAPHE VAR', () => {
  // Extrait d'un fichier enregistré par Regressi : X1(t) et Y1(t) en lignes, grille et zéros identiques
  const fichier = (): Rw3Section[] => [
    makeSection('£', 'GRAPHE VAR', [], [
      makeSection('&', 'LIGNE', ['0', '0']),
      makeSection('&', 'COULEUR', ['0', '16711680']),
      makeSection('&', 'MOTIF', ['0', '1']),
      makeSection('&', 'X', ['t', 't']),
      makeSection('&', 'Y', ['X1', 'Y1']),
      makeSection('&', 'TRACE', ['1', '1']),
      makeSection('&', 'OPTIONS', ['9', '2', '1', '3', '3', '0', '0', '0', '0', '-1', '0', '0', '5', '0', '1', '1', '1', '0', '0', '32', '32', '1', ' 0.00000000000000E+0000']),
    ]),
  ];
  it('lit les courbes et les options comme Regressi (TRACE 1 = ligne)', () => {
    const f = fichier();
    const c = lireConfigGraphe(f);
    expect(c.map((k) => `${k.y}(${k.x})`)).toEqual(['X1(t)', 'Y1(t)']);
    expect(c[0].trace & TRACE_LIGNE).toBeTruthy();
    expect(c[0].trace & TRACE_POINT).toBeFalsy();
    const o = lireOptionsGraphe(f);
    expect(o.options).toBe(OG_GRILLE | OG_MEME_ZERO);
    expect(o.dimPoint).toBe(3);
    expect(o.epaisseur).toBe(1);
  });
  it('réécrit les courbes en gardant les autres options', () => {
    const f = fichier();
    const opt = { options: OG_GRILLE, dimPoint: 4, epaisseur: 2, gradX: 0, gradY: 1, gradD: 0, zeroX: true, zeroY: false, zeroD: true, ordreLissage: 5 };
    ecrireConfigGraphe(f, [{ x: 'X1', y: 'Y1', couleur: 255, ligne: 0, trace: TRACE_LIGNE | TRACE_POINT, motif: 5, monde: MONDE_GAUCHE }], opt);
    const c = lireConfigGraphe(f);
    expect(c).toEqual([{ x: 'X1', y: 'Y1', couleur: 255, ligne: 0, trace: 3, motif: 5, monde: MONDE_GAUCHE }]);
    const o = f[0].subs.find((s) => s.name === 'OPTIONS')!;
    expect(o.lines[0]).toBe('1');
    expect(o.lines[22]).toBe(' 0.00000000000000E+0000');
    expect(o.rawHeader).toBe('&23 OPTIONS');
    // le zéro de l'axe Y en graduation log. n'a pas de sens : il est enregistré à 0
    expect(lireOptionsGraphe(f)).toEqual({ ...opt, zeroY: false });
    expect(f[0].subs.find((s) => s.name === 'GRADUATION')!.lines).toEqual(['0', '1', '0']);
    expect(f[0].subs.find((s) => s.name === 'ZERO')!.lines).toEqual(['1', '0', '1']);
  });
  it("lit l'axe de chaque courbe (MONDE) et le zéro inclus par défaut", () => {
    const f = fichier();
    f[0].subs.push(makeSection('&', 'MONDE', ['1', '2']));
    expect(lireConfigGraphe(f).map((k) => k.monde)).toEqual([MONDE_GAUCHE, MONDE_DROITE]);
    const o = lireOptionsGraphe(f);
    expect([o.zeroX, o.zeroY, o.zeroD]).toEqual([true, true, true]);
  });
});
