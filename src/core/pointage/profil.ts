/**
 * Lecture d'intensité lumineuse le long d'un segment d'une image (fenêtre « Image » de Regressi,
 * interfMain.pas : figures d'interférences, de diffraction). On avance d'un pixel selon l'axe
 * principal du segment ; la moyenne se fait sur ±demiLargeur pixels selon l'autre axe.
 */
import type { Pt } from './pointage';

export interface Profil {
  /** Distance au début du segment (en unités de l'échelle, ou en pixels) */
  position: number[];
  /** Intensité (luminance 0..1, puissance gamma) et composantes 0..1 */
  L: number[];
  R: number[];
  V: number[];
  B: number[];
}

export function profilIntensite(
  rgba: Uint8ClampedArray, w: number, h: number, p1: Pt, p2: Pt, demiLargeur = 0, gamma = 1, dimPixel = 1,
): Profil {
  const a = { x: Math.round(p1.x), y: Math.round(p1.y) }, b = { x: Math.round(p2.x), y: Math.round(p2.y) };
  const selonX = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
  // on parcourt dans le sens croissant de l'axe principal, comme Regressi
  const [d, f] = (selonX ? a.x <= b.x : a.y <= b.y) ? [a, b] : [b, a];
  const n = selonX ? f.x - d.x : f.y - d.y;
  const pente = n === 0 ? 0 : selonX ? (f.y - d.y) / n : (f.x - d.x) / n;
  const out: Profil = { position: [], L: [], R: [], V: [], B: [] };
  for (let i = 0; i <= n; i++) {
    const xi = selonX ? d.x + i : d.x + Math.round(i * pente);
    const yi = selonX ? d.y + Math.round(i * pente) : d.y + i;
    let r = 0, g = 0, bl = 0, l = 0, k = 0;
    for (let e = -demiLargeur; e <= demiLargeur; e++) {
      const x = selonX ? xi : xi + e, y = selonX ? yi + e : yi;
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      const j = (y * w + x) * 4;
      r += rgba[j];
      g += rgba[j + 1];
      bl += rgba[j + 2];
      l += (0.299 * rgba[j] + 0.587 * rgba[j + 1] + 0.114 * rgba[j + 2]) / 255;
      k++;
    }
    out.position.push(dimPixel * Math.hypot(xi - d.x, yi - d.y));
    out.L.push(k ? Math.pow(l / k, gamma) : NaN);
    out.R.push(k ? r / 255 / k : NaN);
    out.V.push(k ? g / 255 / k : NaN);
    out.B.push(k ? bl / 255 / k : NaN);
  }
  return out;
}
