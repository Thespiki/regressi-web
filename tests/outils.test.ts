import { describe, it, expect } from 'vitest';
import { interpole, penteLocale, unitePente } from '../src/app/graph/outils';

describe('outils du graphe', () => {
  const x = Float64Array.from({ length: 11 }, (_, i) => i * 0.1);
  it('pente exacte pour une parabole, y compris au bord', () => {
    const y = x.map((t) => 3 * t * t - 2 * t + 1);
    expect(penteLocale(x, y, 5)).toBeCloseTo(6 * 0.5 - 2, 10);
    expect(penteLocale(x, y, 0)).toBeCloseTo(-2, 10);
    expect(penteLocale(x, y, 10)).toBeCloseTo(4, 10);
  });
  it('interpolation et unités', () => {
    expect(interpole([0, 1, 2], [0, 10, 40], 1.5)).toBe(25);
    expect(interpole([0, 1, 2], [0, 10, 40], 3)).toBe(40);
    expect(unitePente('m', 's')).toBe('m/s');
    expect(unitePente('m/s', 's')).toBe('(m/s)/s');
    expect(unitePente('', 's')).toBe('1/s');
  });
});
