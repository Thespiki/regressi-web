/**
 * Dérivées numériques de Regressi (maths.pas : DeriveeGauss, DeriveeSecondeGauss).
 * Sur une fenêtre glissante de NbrePointDer points, on ajuste un polynôme de
 * degré degreDer par moindres carrés et on prend sa dérivée au point central.
 * Aux extrémités, le polynôme de la première (dernière) fenêtre est prolongé.
 * Le calcul est fait en abscisses centrées (même résultat, meilleure précision).
 */

export const DERIVEE_DEFAUT = { degre: 2, points: 5 };
const MAX_POINTS = 41;

/** GetParamDerivee + verifDerivee */
export function parametresDerivee(N: number, degre?: number, points?: number, seconde = false): { degre: number; points: number } | null {
  let d = degre !== undefined && Number.isFinite(degre) ? Math.round(degre) : DERIVEE_DEFAUT.degre;
  if (d > 3 || d < 1) d = DERIVEE_DEFAUT.degre;
  let n = points !== undefined && Number.isFinite(points) ? Math.round(points) : DERIVEE_DEFAUT.points;
  if (n % 2 === 0) n++;
  if (n > MAX_POINTS) n = DERIVEE_DEFAUT.points;
  if (d === 1 && n < 3) n = 3;
  if (d === 2 && n < 5) n = 5;
  if (d === 3 && n < 7) n = 7;
  if (seconde) {
    if (d < 2) d = 2;
    if (n < 5) n = 5;
  }
  if (N < n) {
    do n -= 2;
    while (!(N >= n || n <= 3));
    if (N < n) return null;
  }
  if (d === 2 && n < 5) d = 1;
  if (d === 3 && n < 7) d = 2;
  if (seconde && d < 2) return null;
  return { degre: d, points: n };
}

/** Coefficients b0..b3 du polynôme ajusté sur X[a..b], en (x - c). */
function ajustePolynome(X: ArrayLike<number>, Y: ArrayLike<number>, a: number, b: number, c: number, degre: number): number[] | null {
  const ordre = degre + 1;
  const P = new Array(2 * degre + 1).fill(0);
  const S = new Array(ordre).fill(0);
  for (let j = a; j <= b; j++) {
    const x = X[j] - c;
    let l = 1;
    for (let k = 0; k <= 2 * degre; k++) {
      P[k] += l;
      if (k < ordre) S[k] += l * Y[j];
      l *= x;
    }
  }
  const A = Array.from({ length: ordre }, (_, i) => [...Array.from({ length: ordre }, (_, j) => P[i + j]), S[i]]);
  for (let k = 0; k < ordre; k++) {
    let piv = k;
    for (let i = k + 1; i < ordre; i++) if (Math.abs(A[i][k]) > Math.abs(A[piv][k])) piv = i;
    [A[k], A[piv]] = [A[piv], A[k]];
    if (A[k][k] === 0) return null;
    for (let i = k + 1; i < ordre; i++) {
      const f = A[i][k] / A[k][k];
      for (let j = k; j <= ordre; j++) A[i][j] -= f * A[k][j];
    }
  }
  const r = new Array(4).fill(0);
  for (let i = ordre - 1; i >= 0; i--) {
    let v = A[i][ordre];
    for (let j = i + 1; j < ordre; j++) v -= A[i][j] * r[j];
    r[i] = v / A[i][i];
  }
  return r;
}

/**
 * Dérivée (première ou seconde) de Y par rapport à X ; les points où X ou Y
 * n'est pas défini sont ignorés (comme calculDerivee de gestVar.pas).
 */
export function deriveeGauss(X: ArrayLike<number>, Y: ArrayLike<number>, ordreDerivee: 1 | 2, degre?: number, points?: number): Float64Array {
  const n = X.length;
  const out = new Float64Array(n).fill(NaN);
  const idx: number[] = [];
  for (let i = 0; i < n; i++) if (Number.isFinite(X[i]) && Number.isFinite(Y[i])) idx.push(i);
  const xs = idx.map((i) => X[i]);
  const ys = idx.map((i) => Y[i]);
  const N = idx.length;
  const prm = parametresDerivee(N, degre, points, ordreDerivee === 2);
  if (!prm) return out;
  const { degre: d, points: np } = prm;
  const demi = Math.floor(np / 2);
  const valeur = (coef: number[] | null, x: number) => {
    if (!coef) return NaN;
    return ordreDerivee === 1 ? coef[1] + x * (2 * coef[2] + 3 * coef[3] * x) : 2 * coef[2] + 6 * coef[3] * x;
  };
  for (let j = demi; j <= N - demi - 1; j++) {
    const c = xs[j];
    const coef = ajustePolynome(xs, ys, j - demi, j + demi, c, d);
    out[idx[j]] = valeur(coef, 0);
    if (j === demi) for (let k = 0; k < demi; k++) out[idx[k]] = valeur(coef, xs[k] - c);
    if (j === N - demi - 1) for (let k = N - demi; k < N; k++) out[idx[k]] = valeur(coef, xs[k] - c);
  }
  return out;
}
