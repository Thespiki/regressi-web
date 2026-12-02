/** Outils du graphe (réticules, tangentes) : calculs indépendants de l'affichage. */
import type { Courbe, Repere } from './plot';

/** Point de mesure le plus proche du pointeur (distance à l'écran), toutes courbes confondues */
export function pointProche(courbes: Courbe[], r: Repere, px: number, py: number, maxPx = Infinity): { k: number; i: number } | null {
  let best: { k: number; i: number } | null = null;
  let dmin = maxPx * maxPx;
  courbes.forEach((c, k) => {
    const n = Math.min(c.x.length, c.y.length);
    for (let i = 0; i < n; i++) {
      if (!Number.isFinite(c.x[i]) || !Number.isFinite(c.y[i])) continue;
      const dx = r.versEcranX(c.x[i]) - px, dy = r.versEcranYc(c.y[i], c) - py;
      const d = dx * dx + dy * dy;
      if (d < dmin) {
        dmin = d;
        best = { k, i };
      }
    }
  });
  return best;
}

/**
 * Pente au point i : moindres carrés d'un polynôme du second degré sur les points voisins
 * (2 de chaque côté, moins au bord), la dérivée étant prise au point lui-même.
 */
export function penteLocale(x: ArrayLike<number>, y: ArrayLike<number>, i: number, demiLargeur = 2): number {
  const n = Math.min(x.length, y.length);
  const pts: [number, number][] = [];
  for (let j = Math.max(0, i - demiLargeur); j <= Math.min(n - 1, i + demiLargeur); j++) {
    if (Number.isFinite(x[j]) && Number.isFinite(y[j])) pts.push([x[j] - x[i], y[j]]);
  }
  if (pts.length < 2) return NaN;
  if (pts.length === 2) return (pts[1][1] - pts[0][1]) / (pts[1][0] - pts[0][0]);
  // Équations normales pour y = a + b·u + c·u²
  let s0 = 0, s1 = 0, s2 = 0, s3 = 0, s4 = 0, t0 = 0, t1 = 0, t2 = 0;
  for (const [u, v] of pts) {
    s0++; s1 += u; s2 += u * u; s3 += u ** 3; s4 += u ** 4;
    t0 += v; t1 += u * v; t2 += u * u * v;
  }
  const det3 = (m: number[][]) =>
    m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const M = [[s0, s1, s2], [s1, s2, s3], [s2, s3, s4]];
  const D = det3(M);
  if (pts.length === 3 || Math.abs(D) < 1e-300) {
    // trois points (ou dégénéré) : pente de la parabole passant par eux, ou différence centrée
    if (Math.abs(D) < 1e-300) {
      const a = pts[0], b = pts[pts.length - 1];
      return (b[1] - a[1]) / (b[0] - a[0]);
    }
  }
  const Mb = [[s0, t0, s2], [s1, t1, s3], [s2, t2, s4]];
  return det3(Mb) / D;
}

/** Valeur interpolée linéairement d'une courbe (abscisses quelconques) en x */
export function interpole(X: ArrayLike<number>, Y: ArrayLike<number>, x: number): number {
  let best = NaN, dmin = Infinity;
  const n = Math.min(X.length, Y.length);
  for (let i = 0; i + 1 < n; i++) {
    const a = X[i], b = X[i + 1];
    if (!Number.isFinite(a) || !Number.isFinite(b) || !Number.isFinite(Y[i]) || !Number.isFinite(Y[i + 1])) continue;
    if ((x - a) * (x - b) <= 0 && a !== b) return Y[i] + ((Y[i + 1] - Y[i]) * (x - a)) / (b - a);
    const d = Math.min(Math.abs(x - a), Math.abs(x - b));
    if (d < dmin) {
      dmin = d;
      best = Math.abs(x - a) < Math.abs(x - b) ? Y[i] : Y[i + 1];
    }
  }
  return best;
}

/** Unité d'une pente (UniteDerivee) */
export function unitePente(uy: string, ux: string): string {
  if (!uy && !ux) return '';
  const p = (u: string) => (/[/·*]/.test(u) ? `(${u})` : u);
  if (!ux) return uy;
  return `${uy ? p(uy) : '1'}/${p(ux)}`;
}
