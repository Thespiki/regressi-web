import { describe, it, expect } from 'vitest';
import { bSpline } from '../src/core/calc/bspline';

describe('Lissage (CalculBSpline de Regressi)', () => {
  it('extrémités conservées, droite reproduite, bruit atténué', () => {
    const X = Array.from({ length: 21 }, (_, i) => i);
    const d = bSpline(X, X.map((x) => 2 * x + 1), 3)!;
    expect(d.x.length).toBe(1025);
    expect(d.y[0]).toBe(1);
    expect(d.y[1024]).toBe(41);
    for (let k = 0; k <= 1024; k += 97) expect(d.y[k]).toBeCloseTo(2 * d.x[k] + 1, 9);
    const bruit = X.map((x) => (x % 2 ? 1 : -1));
    const l = bSpline(X, bruit, 5)!;
    const milieu = Array.from(l.y.slice(200, 824));
    expect(Math.max(...milieu.map(Math.abs))).toBeLessThan(0.5);
  });
  it('trop peu de points : pas de lissage', () => {
    expect(bSpline([0, 1, 2], [0, 1, 0], 3)).toBeNull();
  });
});
