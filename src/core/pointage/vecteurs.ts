/**
 * Vecteurs vitesse et accélération sur une trajectoire y(x) (option « Vecteurs » du graphe de
 * Regressi) : dérivées centrées, comme on les construit au lycée,
 * v(i) = (M(i+1) − M(i−1)) / (t(i+1) − t(i−1)) et a(i) = (v(i+1) − v(i−1)) / (t(i+1) − t(i−1)).
 * Les valeurs non calculables (extrémités) valent NaN.
 */
export function deriveeCentree(t: ArrayLike<number>, x: ArrayLike<number>): Float64Array {
  const n = Math.min(t.length, x.length);
  const d = new Float64Array(n).fill(NaN);
  for (let i = 1; i < n - 1; i++) {
    const dt = t[i + 1] - t[i - 1];
    if (dt !== 0) d[i] = (x[i + 1] - x[i - 1]) / dt;
  }
  return d;
}

export function vecteursCinematiques(t: ArrayLike<number>, x: ArrayLike<number>, y: ArrayLike<number>) {
  const vx = deriveeCentree(t, x), vy = deriveeCentree(t, y);
  return { vx, vy, ax: deriveeCentree(t, vx), ay: deriveeCentree(t, vy) };
}
