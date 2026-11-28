import { describe, it, expect } from 'vitest';
import { cadenceMoyenne, cadenceVariable, instantsDepuisMoov, instantsVideo } from '../src/core/pointage/instants';

// Construction d'un MP4 minimal : seules les boîtes lues par le pointage
const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const txt = (s: string) => [...s].map((c) => c.charCodeAt(0));
const boite = (type: string, ...contenu: number[][]) => {
  const c = contenu.flat();
  return [...u32(8 + c.length), ...txt(type), ...c];
};
const plein = (type: string, version: number, corps: number[]) => boite(type, [version, 0, 0, 0], corps);
const hdlr = (h: string) => plein('hdlr', 0, [...u32(0), ...txt(h), ...u32(0), ...u32(0), ...u32(0), 0]);
const mdhd = (echelle: number) => plein('mdhd', 0, [...u32(0), ...u32(0), ...u32(echelle), ...u32(0), 0, 0, 0, 0]);
const stts = (e: [number, number][]) => plein('stts', 0, [...u32(e.length), ...e.flatMap(([n, d]) => [...u32(n), ...u32(d)])]);
const ctts = (e: [number, number][]) => plein('ctts', 0, [...u32(e.length), ...e.flatMap(([n, d]) => [...u32(n), ...u32(d)])]);
const piste = (h: string, echelle: number, tables: number[][]) =>
  boite('trak', boite('mdia', mdhd(echelle), hdlr(h), boite('minf', boite('stbl', ...tables))));

describe('Pointage : instant réel de chaque image (MP4 / MOV)', () => {
  it('cadence variable de téléphone : durées lues image par image', () => {
    // piste son d'abord (ignorée), puis vidéo : 3 images de 1/30 s puis 2 images de 1/20 s
    const moov = boite('moov', piste('soun', 48000, [stts([[100, 1024]])]), piste('vide', 30000, [stts([[3, 1000], [2, 1500]])]));
    const t = instantsDepuisMoov(new Uint8Array(moov))!;
    expect(t).toHaveLength(5);
    [0, 1 / 30, 2 / 30, 3 / 30, 3 / 30 + 0.05].forEach((x, i) => expect(t[i]).toBeCloseTo(x, 12));
    expect(cadenceVariable(t)).toBe(true);
  });

  it('cadence constante : t = numéro ÷ cadence, et cadence moyenne exacte', () => {
    const moov = boite('moov', piste('vide', 240, [stts([[241, 1]])]));
    const t = instantsDepuisMoov(new Uint8Array(moov))!;
    expect(t[120]).toBeCloseTo(0.5, 12);
    expect(cadenceVariable(t)).toBe(false);
    expect(cadenceMoyenne(t)).toBeCloseTo(240, 9);
  });

  it('images B (ctts) : instants remis dans l’ordre d’affichage', () => {
    const moov = boite('moov', piste('vide', 30, [stts([[4, 1]]), ctts([[1, 1], [1, 3], [1, 0], [1, 0]])]));
    expect(instantsDepuisMoov(new Uint8Array(moov))).toEqual([0, 1 / 30, 2 / 30, 3 / 30].map((x, i) => (i === 0 ? 0 : x)));
  });

  it('lit seulement la boîte moov d’un fichier, même placée après les données', async () => {
    const fichier = new Uint8Array([...boite('ftyp', txt('isom')), ...boite('mdat', new Array(5000).fill(7)), ...boite('moov', piste('vide', 25, [stts([[50, 1]])]))]);
    const t = await instantsVideo(new Blob([fichier]));
    expect(t).toHaveLength(50);
    expect(t![49]).toBeCloseTo(49 / 25, 12);
    expect(await instantsVideo(new Blob([new Uint8Array(100)]))).toBeNull();
  });
});
