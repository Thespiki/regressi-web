import { describe, it, expect } from 'vitest';
import { convertir, periodeMicro, ReceptionOscillo } from '../src/core/acquisition/oscillo';

describe('Oscilloscope Arduino', () => {
  it('période en µs (valeurPeriode)', () => {
    expect(periodeMicro('1 kHz')).toBe(1000);
    expect(periodeMicro('20 kHz')).toBe(50);
    expect(periodeMicro('500 Hz')).toBe(2000);
  });
  it('réception des lignes, lignes parasites ignorées', () => {
    const r = new ReceptionOscillo(2, 3);
    expect(r.ajouter('seuil franchi')).toBe(false);
    r.ajouter('0,512,100');
    r.ajouter('1000,600');
    r.ajouter('1000,600,110');
    r.ajouter('2000,700,120');
    expect(r.complete).toBe(true);
    expect(r.t).toEqual([0, 1000, 2000]);
    expect(r.voies[1]).toEqual([100, 110, 120]);
    expect(r.ajouter('3000,1,1')).toBe(false);
  });
  it('conversion des valeurs brutes', () => {
    const v = convertir('5*V/1023', [0, 1023]);
    expect(v[0]).toBe(0);
    expect(v[1]).toBeCloseTo(5);
    expect(Array.from(convertir('', [3, 4]))).toEqual([3, 4]);
    expect(() => convertir('5*W', [1])).toThrow();
  });
});
