import { describe, it, expect } from 'vitest';
import { calculStatistique, classesOccupees } from '../src/core/stat/statistique';

describe('statistique (statcalc.pas)', () => {
  it('position et dispersion', () => {
    const r = calculStatistique([3, 1, 2, 4, 5, 6, 7, 8, 9, 10], { mode: 'auto' });
    expect(r.ok).toBe(true);
    expect(r.moyenne).toBeCloseTo(5.5, 12);
    expect(r.mediane).toBe(5.5);
    expect(r.sigma).toBeCloseTo(3.0276503540974917, 12);
    expect(r.t95).toBeCloseTo((3.0276503540974917 * 2.2621571628) / Math.sqrt(10), 3);
    expect(r.dataInteger).toBe(true);
    const [a, b] = classesOccupees(r);
    const total = r.effectifs.slice(a, b + 1).reduce((x, y) => x + y, 0);
    expect(total).toBe(10);
  });
  it('nombre de classes imposé', () => {
    const v = Array.from({ length: 100 }, (_, i) => Math.sin(i) * 3 + 10.123);
    const r = calculStatistique(v, { mode: 'nombre', nbreClasse: 8 });
    const [a, b] = classesOccupees(r);
    expect(r.effectifs.slice(a, b + 1).reduce((x, y) => x + y, 0)).toBe(100);
    expect(b - a + 1).toBeLessThanOrEqual(9);
  });
  it('effectifs donnés', () => {
    const r = calculStatistique([1, 2, 3], { mode: 'effectif' }, [2, 5, 3]);
    expect(r.ntotal).toBe(10);
    expect(r.moyenne).toBeCloseTo(2.1, 12);
    expect(r.mediane).toBe(2);
  });
  it('cible et Z-score', () => {
    const r = calculStatistique([9.8, 9.9, 10.0, 10.1, 10.2], { mode: 'auto', cible: 10.5 });
    expect(r.zscore).toBeCloseTo(0.5 / (r.sigma / Math.sqrt(5)), 10);
  });
});
