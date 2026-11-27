import { describe, it, expect } from 'vitest';
import { valeursLigne } from '../src/app/acquisition/serie';
import { declenchement, frequenceWav, reechantillonner } from '../src/app/acquisition/son';

describe('acquisition', () => {
  it('lignes reçues de la carte', () => {
    expect(valeursLigne('2.51,23.4\r')).toEqual([2.51, 23.4]);
    expect(valeursLigne('1;2;3')).toEqual([1, 2, 3]);
    expect(valeursLigne('  4.5 ')).toEqual([4.5]);
    expect(valeursLigne('Start')).toEqual([]);
  });
  it('son : réduction de fréquence et déclenchement', () => {
    const x = Float32Array.from({ length: 100 }, (_, i) => i);
    const r = reechantillonner({ frequence: 44100, echantillons: x }, 11025);
    expect(r.frequence).toBe(11025);
    expect(Array.from(r.echantillons.slice(0, 3))).toEqual([0, 4, 8]);
    const y = new Float32Array(50);
    y[30] = -0.5;
    expect(declenchement(y, 0.2, 5)).toBe(25);
    expect(declenchement(y, 0.8, 5)).toBe(-1);
  });
  it('fréquence lue dans un en-tête WAV', () => {
    const b = new ArrayBuffer(44);
    const dv = new DataView(b);
    const w = (o: number, s: string) => [...s].forEach((c, i) => dv.setUint8(o + i, c.charCodeAt(0)));
    w(0, 'RIFF');
    w(8, 'WAVE');
    w(12, 'fmt ');
    dv.setUint32(16, 16, true);
    dv.setUint32(24, 22050, true);
    expect(frequenceWav(b)).toBe(22050);
    expect(frequenceWav(new ArrayBuffer(44))).toBe(0);
  });
});
