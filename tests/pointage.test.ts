import { describe, it, expect } from 'vitest';
import { cadenceDepuisInstants, documentPointage, echelle, tableauPointage, versPhysique, type Repere } from '../src/core/pointage/pointage';
import { writeRw3, readRw3 } from '../src/core/rw3/document';

const rep = (o: Partial<Repere> = {}): Repere => ({
  origine: { x: 100, y: 400 }, angle: 0, trigo: true,
  etalon: [{ x: 0, y: 0 }, { x: 200, y: 0 }], longueur: 1, unite: 'm', ...o,
});

describe('Pointage vidéo', () => {
  it('échelle et coordonnées, axe y vers le haut', () => {
    const r = rep();
    expect(echelle(r)).toBeCloseTo(0.005);
    const p = versPhysique(r, { x: 300, y: 200 });
    expect(p.x).toBeCloseTo(1);
    expect(p.y).toBeCloseTo(1);
    const q = versPhysique(rep({ trigo: false }), { x: 300, y: 200 });
    expect(q.y).toBeCloseTo(-1);
  });

  it('axes tournés (plan incliné)', () => {
    // axe x incliné de 30° vers le haut de l'image : angle image = -30°
    const r = rep({ angle: -Math.PI / 6 });
    const d = 200;
    const p = versPhysique(r, { x: 100 + d * Math.cos(Math.PI / 6), y: 400 - d * Math.sin(Math.PI / 6) });
    expect(p.x).toBeCloseTo(1);
    expect(p.y).toBeCloseTo(0);
  });

  it('tableau : un point, deux points, origine mobile', () => {
    const r = rep();
    const lignes = [0, 1, 2].map((k) => ({ t: 0.5 + k / 25, image: k, points: [{ x: 100 + 20 * k, y: 400 - 10 * k }, { x: 100, y: 400 }] }));
    const t1 = tableauPointage(r, { nPoints: 1, origineMobile: false, lignes }, { incertPixels: 2, obturateurMs: 0, hauteurImage: 480, nomFichier: 'v.mp4' });
    expect(t1.noms).toEqual(['t', 'x', 'y']);
    expect(t1.colonnes[0][0]).toBe(0);
    expect(t1.colonnes[0][2]).toBeCloseTo(0.08);
    expect(t1.colonnes[1][2]).toBeCloseTo(0.2);
    expect(t1.colonnes[2][1]).toBeCloseTo(0.05);
    expect(t1.incertitudes![1]).toBeCloseTo(0.01);
    const t2 = tableauPointage(r, { nPoints: 2, origineMobile: false, lignes }, { incertPixels: 0, obturateurMs: 0, hauteurImage: 480, nomFichier: '' });
    expect(t2.noms).toEqual(['t', 'x1', 'y1', 'x2', 'y2']);
    const t3 = tableauPointage(r, { nPoints: 1, origineMobile: true, lignes: lignes.map((l) => ({ ...l, points: [l.points[1], l.points[0]] })) }, { incertPixels: 0, obturateurMs: 0, hauteurImage: 480, nomFichier: '' });
    expect(t3.noms).toEqual(['t', 'xO', 'yO', 'x', 'y']);
    expect(t3.colonnes[3][1]).toBeCloseTo(0.1);
  });

  it('document : graphe y(x) orthonormé, relu après enregistrement', () => {
    const lignes = [0, 1, 2, 3].map((k) => ({ t: k / 30, image: k, points: [{ x: 100 + 20 * k, y: 400 - 10 * k }] }));
    const doc = documentPointage(rep(), { nPoints: 1, origineMobile: false, lignes }, { incertPixels: 1, obturateurMs: 0, hauteurImage: 480, nomFichier: 'chute.mp4' });
    const relu = readRw3(writeRw3(doc)).doc;
    expect(relu.variables.map((v) => v.nom)).toEqual(['t', 'x', 'y']);
    const g = relu.fenetres.find((f) => f.name.startsWith('GRAPHE VAR'))!;
    expect(g.subs.find((s) => s.name === 'Y')!.lines).toEqual(['y']);
    expect(g.subs.find((s) => s.name === 'ORTHO')!.lines).toEqual(['1']);
    expect(relu.pages[0].incertVar?.[1][0]).toBeCloseTo(0.005);
  });

  it('cadence détectée', () => {
    expect(cadenceDepuisInstants([0, 1 / 30, 2 / 30, 3 / 30, 4 / 30])).toBe(30);
    expect(cadenceDepuisInstants([0, 0.04, 0.08, 0.12])).toBe(25);
    expect(cadenceDepuisInstants([0, 1])).toBeNull();
  });
});

import { luminance, suivreCible, superposerImage } from '../src/core/pointage/suivi';

describe('Pointage : suivi automatique', () => {
  const W = 120, H = 90;
  const image = (cx: number, cy: number) => {
    const d = new Uint8ClampedArray(W * H * 4).fill(30);
    for (let y = cy - 4; y <= cy + 4; y++) for (let x = cx - 4; x <= cx + 4; x++) {
      const j = (y * W + x) * 4;
      d[j] = 250; d[j + 1] = 200; d[j + 2] = 40;
    }
    return d;
  };
  it('retrouve une cible déplacée', () => {
    const a = luminance(image(40, 30), W, H), b = luminance(image(52, 37), W, H);
    const p = suivreCible(a, b, W, H, { x: 40, y: 30 }, 8, 20);
    expect(p).toEqual({ x: 52, y: 37, ecart: 0 });
  });
  it('chronophotographie : la cible de chaque image est recopiée', () => {
    const fond = new Uint8ClampedArray(W * H * 4).fill(30);
    const comp = Uint8ClampedArray.from(fond);
    superposerImage(comp, fond, image(20, 20));
    superposerImage(comp, fond, image(80, 60));
    expect(comp[(20 * W + 20) * 4]).toBe(250);
    expect(comp[(60 * W + 80) * 4]).toBe(250);
    expect(comp[(40 * W + 50) * 4]).toBe(30);
  });
});

import { vecteursCinematiques } from '../src/core/pointage/vecteurs';

describe('Pointage : vecteurs vitesse et accélération', () => {
  it('chute parabolique : v et a exacts aux points intérieurs', () => {
    const t = Array.from({ length: 8 }, (_, i) => i * 0.04);
    const x = t.map((s) => 2 * s), y = t.map((s) => 1 - 4.9 * s * s);
    const { vx, vy, ax, ay } = vecteursCinematiques(t, x, y);
    expect(Number.isNaN(vx[0])).toBe(true);
    expect(vx[3]).toBeCloseTo(2, 10);
    expect(vy[3]).toBeCloseTo(-9.8 * t[3], 10);
    expect(Number.isNaN(ax[1])).toBe(true);
    expect(ax[3]).toBeCloseTo(0, 10);
    expect(ay[3]).toBeCloseTo(-9.8, 8);
  });
});

import { profilIntensite } from '../src/core/pointage/profil';

describe('Image : profil d\'intensité', () => {
  // franges verticales : intensité (1 + cos(2πx/10))/2 en gris
  const W = 60, H = 20;
  const rgba = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const v = Math.round(255 * (1 + Math.cos((2 * Math.PI * x) / 10)) / 2), j = (y * W + x) * 4;
    rgba[j] = rgba[j + 1] = rgba[j + 2] = v;
    rgba[j + 3] = 255;
  }
  it('horizontal, avec moyenne et échelle', () => {
    const p = profilIntensite(rgba, W, H, { x: 50, y: 10 }, { x: 0, y: 10 }, 3, 1, 0.5);
    expect(p.position.length).toBe(51);
    expect(p.position[10]).toBeCloseTo(5, 10);
    expect(p.L[0]).toBeCloseTo(1, 2);
    expect(p.L[5]).toBeCloseTo(0, 2);
    expect(p.R[10]).toBeCloseTo(1, 2);
  });
  it('oblique : distance réelle le long du segment', () => {
    const p = profilIntensite(rgba, W, H, { x: 0, y: 0 }, { x: 10, y: 10 });
    expect(p.position.length).toBe(11);
    expect(p.position[10]).toBeCloseTo(Math.hypot(10, 10), 10);
  });
});

import { cadenceDepuisJournal } from '../src/app/pointage/conversion';

describe('Pointage : cadence lue par ffmpeg', () => {
  it('fps, sinon tbr', () => {
    expect(cadenceDepuisJournal('  Stream #0:0[0x1](und): Video: hevc (Main), yuv420p, 1920x1080, 23001 kb/s, 239.76 fps, 240 tbr, 600 tbn')).toBeCloseTo(239.76, 5);
    expect(cadenceDepuisJournal('  Stream #0:0: Video: mpeg4 (XVID), yuv420p, 640x480, 30 tbr, 30 tbn')).toBe(30);
    expect(cadenceDepuisJournal('rien')).toBeNull();
  });
});

import { texteTableau } from '../src/core/pointage/pointage';
import { lireTableau } from '../src/core/io/texte';

describe('Pointage : copie du tableau', () => {
  const t = { noms: ['t', 'x', 'y'], unites: ['s', 'm', 'm'], colonnes: [[0, 0.04], [0.1234567891, 1.5], [-2, 3e-5]] };
  it('se recolle dans Regressi (tabulations, virgule décimale)', () => {
    const r = lireTableau(texteTableau(t));
    expect(r.noms).toEqual(['t', 'x', 'y']);
    expect(r.unites).toEqual(['s', 'm', 'm']);
    expect(r.colonnes[1][0]).toBeCloseTo(0.1234568, 7);
    expect(r.colonnes[2][1]).toBeCloseTo(3e-5, 12);
  });
  it('donne un CSV « ; »', () => {
    expect(texteTableau(t, ';').split('\r\n')[2]).toBe('0;0,1234568;-2');
  });
});
