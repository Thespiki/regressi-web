/**
 * Port de CalculBSpline (Bspline.pas) : courbe de lissage « Lissage » du graphe.
 * B-spline d'approximation (polynômes de Bernstein, nœuds uniformes) : la courbe ne passe pas
 * par les points mais les lisse, d'autant plus que l'ordre est grand (3 à 7).
 */
export const ORDRE_MIN_SPLINE = 3;
export const ORDRE_MAX_SPLINE = 7;
const NMAX = 1024;

/** Points de la B-spline des points (X[i], Y[i]) ; null si trop peu ou trop de points (Regressi trace alors des segments) */
export function bSpline(X: ArrayLike<number>, Y: ArrayLike<number>, ordreDemande: number): { x: Float64Array; y: Float64Array } | null {
  const ordre = Math.min(ORDRE_MAX_SPLINE, Math.max(ORDRE_MIN_SPLINE, Math.round(ordreDemande) || ORDRE_MIN_SPLINE));
  const N = X.length;
  if (N <= ordre || N >= NMAX / 2) return null;
  // nœuds xi[1..N+ordre]
  const xi = new Float64Array(N + ORDRE_MAX_SPLINE + 3);
  for (let i = ordre + 1; i <= ordre + N; i++) xi[i] = i > N ? N + 1 - ordre : i - ordre;
  const Nij = Array.from({ length: ordre + 1 }, () => new Float64Array(N + ORDRE_MAX_SPLINE + 3));
  const pas = (N + 1 - ordre) / NMAX;
  const xs = new Float64Array(NMAX + 1);
  const ys = new Float64Array(NMAX + 1);
  xs[0] = X[0];
  ys[0] = Y[0];
  let ix = ordre;
  for (let nspl = 1; nspl < NMAX; nspl++) {
    const t = nspl * pas;
    while (t > xi[ix + 1]) ix++;
    for (let j = 1; j <= ordre; j++) Nij[j].fill(0);
    Nij[1][ix] = 1;
    const d = xi[ix + 1] - xi[ix];
    if (d !== 0) {
      Nij[2][ix] = (t - xi[ix]) / d;
      Nij[2][ix - 1] = (xi[ix + 1] - t) / d;
    }
    for (let j = 3; j <= ordre; j++) {
      for (let k = ix - j + 1; k <= ix; k++) {
        let e1 = xi[k + j - 1] - xi[k];
        if (e1 !== 0) e1 = ((t - xi[k]) * Nij[j - 1][k]) / e1;
        let e2 = xi[k + j] - xi[k + 1];
        if (e2 !== 0) e2 = ((xi[k + j] - t) * Nij[j - 1][k + 1]) / e2;
        Nij[j][k] = e1 + e2;
      }
    }
    let xx = 0, yy = 0;
    for (let k = 0; k < N; k++) {
      xx += X[k] * Nij[ordre][k + 1];
      yy += Y[k] * Nij[ordre][k + 1];
    }
    xs[nspl] = xx;
    ys[nspl] = yy;
  }
  xs[NMAX] = X[N - 1];
  ys[NMAX] = Y[N - 1];
  return { x: xs, y: ys };
}
