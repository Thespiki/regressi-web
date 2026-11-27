/**
 * Transformée de Fourier de Regressi (fft.pas, algorithme de Claude Cance, groupe Evariste).
 * Port fidèle : mêmes normalisations (amplitudes crête, continu = moyenne), mêmes fenêtres,
 * interpolation linéaire sur 2^n points (ou complément par des zéros), et mêmes conventions
 * pour la transformée inverse (filtrage, harmoniques, corrélation, enveloppe).
 */
import { deriveeGauss } from '../calc/derivee';

export type Fenetre = 'rectangulaire' | 'hamming' | 'flattop' | 'blackman' | 'ajusteRect';
export type CalculFFT = 'spectre' | 'correlation' | 'enveloppe';

export const NOMS_FENETRES: Record<Fenetre, string> = {
  rectangulaire: 'Rectangulaire',
  hamming: 'Hamming',
  flattop: 'Flat top',
  blackman: 'Blackman',
  ajusteRect: 'Rectangulaire ajustée',
};

/** Taille des tableaux de Regressi (MaxVecteurDefaut, puissance de 2 ≥ nombre de mesures) */
export function nmesMax(nmes: number): number {
  return Math.max(2048, puiss2Sup(nmes));
}

export function puiss2Inf(n: number): number {
  let r = 1;
  while (r < n) r *= 2;
  if (r > n) r /= 2;
  return r;
}

export function puiss2Sup(n: number): number {
  let r = puiss2Inf(n);
  if (r < n) r *= 2;
  return r;
}

const COEFF_FENETRAGE: Partial<Record<Fenetre, number>> = { hamming: 1.852, blackman: 2.381, flattop: 4.638 };

interface Tables {
  tbi: Int32Array;
  wr: Float64Array;
  wi: Float64Array;
  kf: Float64Array;
}

/** InverserIndices / InverserIndicesInverse : facteurs de phase, fenêtre et permutation */
function tables(nb: number, fenetre: Fenetre, inverse: boolean): Tables {
  const tbi = new Int32Array(nb);
  const wr = new Float64Array(nb);
  const wi = new Float64Array(nb);
  const kf = new Float64Array(nb);
  const dpsn = ((inverse ? 2 : -2) * Math.PI) / nb;
  const dpsnF = (-2 * Math.PI) / nb;
  for (let i = 0; i < nb; i++) {
    wr[i] = Math.cos(dpsn * i);
    wi[i] = Math.sin(dpsn * i);
    switch (fenetre) {
      case 'hamming': kf[i] = 0.54 - 0.46 * Math.cos(i * dpsnF); break;
      case 'blackman': kf[i] = 0.42 - 0.5 * Math.cos(i * dpsnF) + 0.08 * Math.cos(2 * i * dpsnF); break;
      case 'flattop':
        kf[i] = 0.2156 - 0.416 * Math.cos(i * dpsnF) + 0.2781 * Math.cos(2 * i * dpsnF) - 0.0836 * Math.cos(3 * i * dpsnF)
          + 0.069 * Math.cos(4 * i * dpsnF);
        break;
      default: kf[i] = 1;
    }
  }
  for (let i = 0; i < nb; i++) tbi[i] = i;
  const r = Math.trunc(0.5 + Math.log(nb) / Math.LN2);
  for (let i = 0; i < nb; i++) {
    let k = 0;
    for (let j = 0; j < r; j++) if (i & (1 << (r - 1 - j))) k += 1 << j;
    if (k > i) {
      const t = tbi[k];
      tbi[k] = tbi[i];
      tbi[i] = t;
    }
  }
  return { tbi, wr, wi, kf };
}

/** Transformation proprement dite (tfd) : normalise → amplitudes (2/N), continu /2 */
function tfd(nb: number, xr: Float64Array, xi: Float64Array, normalise: boolean, t: Tables) {
  let nbbloc = nb;
  let tbloc = 1;
  const r = Math.trunc(0.5 + Math.log(nb) / Math.LN2);
  for (let i = 1; i <= r; i++) {
    tbloc *= 2;
    nbbloc = Math.trunc(nbbloc / 2);
    for (let j = 1; j <= nbbloc; j++) {
      const nombre0 = Math.trunc((Math.trunc(nb / nbbloc) - 1) / 2);
      let r0 = 0;
      for (let k0 = 0; k0 <= nombre0; k0++) {
        const k = k0 + (j - 1) * tbloc;
        const p0 = k + Math.trunc(tbloc / 2);
        const a = r0;
        const zr = xr[p0] * t.wr[a] - xi[p0] * t.wi[a];
        const zi = xr[p0] * t.wi[a] + xi[p0] * t.wr[a];
        xr[p0] = xr[k] - zr;
        xi[p0] = xi[k] - zi;
        xr[k] += zr;
        xi[k] += zi;
        r0 += nbbloc;
      }
    }
  }
  let c: number;
  if (normalise) {
    c = 2 / nb;
    xr[0] /= 2;
  } else c = 0.5;
  for (let i = 0; i < nb; i++) {
    xr[i] *= c;
    xi[i] *= c;
  }
}

/** CalculIntLineaire : NbreLisse points régulièrement espacés de X[debut] à X[fin] */
function interpolationLineaire(X: ArrayLike<number>, Y: ArrayLike<number>, debut: number, fin: number, n: number) {
  const xl = new Float64Array(n + 1);
  const yl = new Float64Array(n + 1);
  const pas = (X[fin] - X[debut]) / (n - 1);
  xl[0] = X[debut];
  yl[0] = Y[debut];
  yl[n - 1] = Y[fin];
  xl[n - 1] = X[fin];
  let ix = debut;
  for (let i = 1; i <= n - 2; i++) {
    const t = X[debut] + i * pas;
    xl[i] = t;
    while (t > X[ix + 1]) ix++;
    yl[i] = Y[ix] + ((t - X[ix]) * (Y[ix + 1] - Y[ix])) / (X[ix + 1] - X[ix]);
  }
  yl[n] = Y[fin] + (pas * (Y[fin - 1] - Y[fin])) / (X[fin - 1] - X[fin]);
  xl[n] = X[fin] + pas;
  return { xl, yl };
}

export interface Spectre {
  nbreF: number;
  periode: number;
  /** fréquences 0..nbreF/2 */
  f: Float64Array;
  xr: Float64Array;
  xi: Float64Array;
  /** amplitudes 0..nbreF/2 */
  xa: Float64Array;
  /** complément par des zéros (sinon interpolation) */
  zeroPadding: boolean;
  /** coefficient de la fenêtre (renormalisation), 1 en rectangulaire */
  coeffFenetrage: number;
  fenetre: Fenetre;
  /** signal échantillonné (fenêtré) */
  tLisse: Float64Array;
  xLisse: Float64Array;
}

/**
 * Fourier(Debut, Fin, Maxi…) : spectre des points debut..fin de X(T).
 * @param maxi taille maximale (NmesMax) : la corrélation double le nombre de points si possible
 */
export function fourier(
  debut: number, fin: number, maxi: number, T: ArrayLike<number>, X: ArrayLike<number>,
  calcul: CalculFFT, fenetre: Fenetre = 'rectangulaire', zeroPaddingPermis = false,
): Spectre {
  const nbre = fin - debut + 1;
  let periode = ((T[fin - 1] - T[debut]) / (fin - 1 - debut)) * nbre;
  let nbreF: number;
  let zeroPadding: boolean;
  let tLisse: Float64Array;
  let xLisse: Float64Array;
  if (calcul === 'correlation' || (calcul === 'spectre' && zeroPaddingPermis)) {
    // SetZero
    nbreF = puiss2Sup(nbre);
    if (calcul === 'correlation' && 2 * nbreF <= maxi) nbreF *= 2;
    const dt = periode / nbre;
    periode = nbreF * dt;
    tLisse = new Float64Array(nbreF + 1);
    xLisse = new Float64Array(nbreF + 1);
    for (let i = 0; i < nbre; i++) {
      xLisse[i] = X[i + debut];
      tLisse[i] = T[i + debut];
    }
    for (let i = nbre; i < nbreF; i++) tLisse[i] = tLisse[0] + i * dt;
    zeroPadding = true;
  } else {
    nbreF = puiss2Sup(nbre);
    const r = interpolationLineaire(T, X, debut, fin, nbreF);
    tLisse = r.xl;
    xLisse = r.yl;
    zeroPadding = false;
  }
  const t = tables(nbreF, fenetre, false);
  const xr = new Float64Array(nbreF);
  const xi = new Float64Array(nbreF);
  // fenetrer
  for (let j = 0; j < nbreF; j++) {
    const v = t.kf[j] * xLisse[j];
    xLisse[j] = v;
    xr[t.tbi[j]] = v;
  }
  const coeffFenetrage = COEFF_FENETRAGE[fenetre] ?? 1;
  if (fenetre !== 'rectangulaire' && fenetre !== 'ajusteRect') {
    for (let j = 0; j < nbreF; j++) {
      xr[j] *= coeffFenetrage;
      xLisse[j] *= coeffFenetrage;
    }
  }
  tfd(nbreF, xr, xi, true, t);
  if (zeroPadding) {
    const c = nbreF / nbre;
    for (let i = 0; i <= nbreF / 2; i++) {
      xr[i] *= c;
      xi[i] *= c;
    }
  }
  const df = 1 / periode;
  const f = new Float64Array(nbreF / 2 + 1);
  const xa = new Float64Array(nbreF / 2 + 1);
  for (let i = 0; i <= nbreF / 2; i++) {
    f[i] = i * df;
    xa[i] = Math.hypot(xr[i], xi[i]);
  }
  const s: Spectre = { nbreF, periode, f, xr, xi, xa, zeroPadding, coeffFenetrage, fenetre, tLisse, xLisse };
  if (fenetre === 'ajusteRect') corrigeAmplitude(s);
  return s;
}

/**
 * FourierInverse : signal aux instants T[0..nbre-1] à partir des coefficients xr, xi (nbreF points),
 * périodisé et interpolé linéairement. Pour 'spectre' et 'correlation', Regressi multiplie
 * toujours par nbre/nbreF (même après interpolation) : conservé à l'identique.
 */
export function fourierInverse(
  nbre: number, nbreF: number, debutFFT: number, periode: number, T: ArrayLike<number>,
  xr: ArrayLike<number>, xi: ArrayLike<number>, calcul: CalculFFT, fenetre: Fenetre = 'rectangulaire',
): Float64Array {
  const t = tables(nbreF, fenetre, true);
  const xxr = new Float64Array(nbreF);
  const xxi = new Float64Array(nbreF);
  // fenetrerInverse : continu doublé, permutation
  xxr[0] = 2 * xr[0];
  xxi[0] = 2 * xi[0];
  for (let j = 1; j < nbreF; j++) {
    xxr[t.tbi[j]] = xr[j];
    xxi[t.tbi[j]] = xi[j];
  }
  tfd(nbreF, xxr, xxi, false, t);
  const zeroPadding = calcul !== 'enveloppe';
  if (zeroPadding) {
    const c = nbre / nbreF;
    for (let i = 0; i < nbreF; i++) xxr[i] *= c;
  }
  if (fenetre !== 'rectangulaire' && fenetre !== 'ajusteRect') {
    const kf = tables(nbreF, fenetre, false).kf;
    const cf = COEFF_FENETRAGE[fenetre] ?? 1;
    for (let i = 0; i < nbreF; i++) xxr[i] = xxr[i] / kf[i] / cf;
  }
  const out = new Float64Array(nbre);
  const dt = periode / nbreF;
  for (let i = 0; i < nbre; i++) {
    let avant = Math.trunc((T[i] - T[debutFFT]) / dt);
    const ecart = T[i] - T[debutFFT] - avant * dt;
    avant %= nbreF;
    if (avant < 0) avant += nbreF;
    const apres = (avant + 1) % nbreF;
    out[i] = xxr[avant] + ((xxr[apres] - xxr[avant]) * ecart) / dt;
  }
  return out;
}

/** EnveloppeReelle : module du signal analytique (fréquences < fmax/8), plus le continu */
export function enveloppeReelle(
  nbre: number, nbreF: number, periode: number, T: ArrayLike<number>, xr: ArrayLike<number>, xi: ArrayLike<number>,
  zeroPadding: boolean,
): Float64Array {
  const xxr = Float64Array.from({ length: nbreF }, (_, i) => xr[i] ?? 0);
  const xxi = Float64Array.from({ length: nbreF }, (_, i) => xi[i] ?? 0);
  const continu = xxr[0];
  const n16 = Math.trunc(nbreF / 16);
  for (let i = 1; i < n16; i++) {
    xxr[i] *= 2;
    xxi[i] *= 2;
  }
  for (let i = n16; i < nbreF; i++) {
    xxr[i] = 0;
    xxi[i] = 0;
  }
  xxr[0] = 0;
  xxi[0] = 0;
  const t = tables(nbreF, 'rectangulaire', true);
  const ar = new Float64Array(nbreF);
  const ai = new Float64Array(nbreF);
  ar[0] = 2 * xxr[0];
  ai[0] = 2 * xxi[0];
  for (let j = 1; j < nbreF; j++) {
    ar[t.tbi[j]] = xxr[j];
    ai[t.tbi[j]] = xxi[j];
  }
  tfd(nbreF, ar, ai, false, t);
  if (zeroPadding) {
    const c = nbre / nbreF;
    for (let i = 0; i < nbreF / 2; i++) {
      ar[i] *= c;
      ai[i] *= c;
    }
  }
  const out = new Float64Array(nbre);
  const dt = periode / nbreF;
  for (let i = 0; i < nbre; i++) {
    let avant = Math.trunc((T[i] - T[0]) / dt);
    const ecart = T[i] - T[0] - avant * dt;
    avant %= nbreF;
    if (avant < 0) avant += nbreF;
    const apres = (avant + 1) % nbreF;
    const re = ar[avant] + ((ar[apres] - ar[avant]) * ecart) / dt;
    const im = ai[avant] + ((ai[apres] - ai[avant]) * ecart) / dt;
    out[i] = Math.hypot(re, im) + continu;
  }
  return out;
}

/** GetFondamental : indice de la raie fondamentale (en évitant de prendre un harmonique) */
export function getFondamental(nbre: number, xa: ArrayLike<number>): number {
  const a = (i: number) => xa[i] ?? 0;
  const affine = (i: number) => {
    if (i < 4) return i;
    let r = i;
    let maxi = a(i);
    for (let j = i - 3; j <= i + 3; j++) {
      if (a(j) > maxi) {
        r = j;
        maxi = a(j);
      }
    }
    return r;
  };
  let maxi = 0;
  const imax = Math.trunc(nbre / 4);
  const imin = Math.trunc(nbre / 64);
  let i0 = 1;
  for (let i = imin; i <= imax; i++) {
    if (a(i) > maxi) {
      maxi = a(i);
      i0 = i;
    }
  }
  const d = (x: number, k: number) => Math.trunc(x / k);
  if (i0 >= 2 && a(d(i0, 2)) + a(d(3 * i0, 2)) + a(d(5 * i0, 2)) > maxi / 2) i0 = affine(d(i0, 2));
  if (i0 >= 3 && a(d(i0, 3)) + a(d(2 * i0, 3)) + a(d(4 * i0, 3)) > maxi / 2) i0 = affine(d(i0, 3));
  if (i0 >= 4 && a(d(i0, 4)) + a(d(2 * i0, 4)) + a(d(3 * i0, 4)) > maxi / 2) i0 = affine(d(i0, 4));
  if (i0 >= imax) i0 = 1;
  return i0;
}

/**
 * CorrigeAmplitude (fenêtre « rectangulaire ajustée ») : remplace chaque pic, élargi par la
 * non-synchronisation, par la raie sinus cardinal dont il provient (fréquence et amplitude corrigées).
 */
function corrigeAmplitude(s: Spectre) {
  const { f: freq, xa: ampli, xr: Yr, xi: Yi } = s;
  const deltaF = freq[1];
  const imax = s.nbreF / 2 - 2;
  const sinCard = (x: number) => (Math.abs(x) < 1e-6 ? 1 : Math.sin(x) / x);
  let i0 = 0;
  do i0++;
  while (!(ampli[i0] > ampli[i0 - 1] || i0 >= imax));
  let valeurMax = 0;
  for (let i = i0; i <= imax; i++) if (ampli[i] > valeurMax) valeurMax = ampli[i];
  valeurMax /= 50;
  let maxA = 0;
  let iRef = i0;
  let j1 = i0;
  for (;;) {
    do j1++;
    while (!(j1 >= imax || (ampli[j1 + 1] < ampli[j1] && ampli[j1] > valeurMax)));
    if (j1 >= imax) break;
    let j2 = ampli[j1 - 1] > ampli[j1 + 1] ? j1 - 1 : j1 + 1;
    let F0 = 1 - ampli[j1] / (ampli[j2] + ampli[j1]);
    const A0 = ampli[j1] / sinCard(Math.PI * F0);
    let phase0 = Yr[j1] === 0 ? (Yi[j1] < 0 ? -Math.PI / 2 : Math.PI / 2) : Math.atan2(Yi[j1], Yr[j1]);
    if (j1 > j2) {
      phase0 += Math.PI * F0;
      F0 = j1 - F0;
    } else {
      phase0 -= Math.PI * F0;
      F0 = j1 + F0;
    }
    j2 = j1;
    do j2--;
    while (!(j2 <= 2 || ampli[j2] <= ampli[j2 - 1]));
    let j3 = j1;
    do j3++;
    while (!(j3 >= imax || ampli[j3] <= ampli[j3 + 1]));
    for (let i = j2; i <= j3; i++) {
      let arg = Math.PI * (F0 - i);
      const A = A0 * sinCard(arg);
      arg += phase0;
      Yr[i] -= A * Math.cos(arg);
      Yi[i] -= A * Math.sin(arg);
      ampli[i] = Math.hypot(Yr[i], Yi[i]);
      freq[i] = (F0 + i - j1) * deltaF;
      if (ampli[i] > maxA) {
        iRef = i;
        maxA = ampli[i];
      }
    }
    ampli[j1] = A0;
    Yr[j1] = A0 * Math.cos(phase0);
    Yi[j1] = A0 * Math.sin(phase0);
    freq[j1] = F0 * deltaF;
    if (A0 > maxA) {
      iRef = j1;
      maxA = A0;
    }
    j1 = j3;
  }
  s.periode = iRef / freq[iRef];
}

/** chercheMinMax : extrema (maxima ou minima) repérés par le changement de signe de la dérivée */
export function chercheMinMax(X: ArrayLike<number>, Y: ArrayLike<number>, n: number, envMax: boolean) {
  const yder = deriveeGauss(Array.prototype.slice.call(X, 0, n), Array.prototype.slice.call(Y, 0, n), 1);
  const xe: number[] = [];
  const ye: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const extremum = envMax ? yder[i] >= 0 && yder[i + 1] < 0 : yder[i] <= 0 && yder[i + 1] > 0;
    if (extremum) {
      const x = X[i] - (yder[i] * (X[i + 1] - X[i])) / (yder[i + 1] - yder[i]);
      xe.push(x);
      ye.push(Y[i] + ((x - X[i]) * (Y[i + 1] - Y[i])) / (X[i + 1] - X[i]));
    }
  }
  return { xe, ye };
}

/** Spline d'Akima (BuildAkimaSpline + BuildHermiteSpline) : coefficients c[0..3][i] */
function splineAkima(X: number[], Y: number[]): number[][] {
  const N = X.length;
  const diff = new Array(N).fill(0);
  const w = new Array(N).fill(0);
  for (let i = 0; i < N - 1; i++) diff[i] = (Y[i + 1] - Y[i]) / (X[i + 1] - X[i]);
  for (let i = 1; i < N - 1; i++) w[i] = Math.abs(diff[i] - diff[i - 1]);
  const D = new Array(N).fill(0);
  for (let i = 2; i <= N - 3; i++) {
    D[i] = Math.abs(w[i - 1]) + Math.abs(w[i + 1]) !== 0
      ? (w[i + 1] * diff[i - 1] + w[i - 1] * diff[i]) / (w[i + 1] + w[i - 1])
      : ((X[i + 1] - X[i]) * diff[i - 1] + (X[i] - X[i - 1]) * diff[i]) / (X[i + 1] - X[i - 1]);
  }
  // (pentes des extrémités non utilisées par chercheEnveloppe)
  const C = [0, 1, 2, 3].map(() => new Array(N).fill(0));
  for (let i = 0; i < N - 1; i++) {
    const d = X[i + 1] - X[i];
    C[0][i] = Y[i];
    C[1][i] = D[i];
    C[2][i] = (3 * (Y[i + 1] - Y[i]) - 2 * D[i] * d - D[i + 1] * d) / (d * d);
    C[3][i] = (2 * (Y[i] - Y[i + 1]) + D[i] * d + D[i + 1] * d) / (d * d * d);
  }
  return C;
}

/** chercheEnveloppe : spline d'Akima passant par les extrema, NaN hors de leur domaine */
export function chercheEnveloppe(X: ArrayLike<number>, n: number, xe: number[], ye: number[]): Float64Array {
  const env = new Float64Array(n).fill(NaN);
  const ne = xe.length;
  if (ne <= 3) return env;
  const C = splineAkima(xe, ye);
  let i = 0;
  while (i < n && X[i] < xe[2]) i++;
  let j = 2;
  while (i < n) {
    if (X[i] >= xe[j + 1]) {
      if (j < ne - 4) j++;
      else break;
    }
    const tt = X[i] - xe[j];
    let zz = 0;
    for (let k = 3; k >= 0; k--) zz = C[k][j] + zz * tt;
    env[i] = zz;
    i++;
  }
  return env;
}

/** GetMaxiFFT : amplitude du premier pic important (sans le continu) */
export function getMaxiFFT(nbre: number, xa: ArrayLike<number>): number {
  const a = (i: number) => xa[i] ?? 0;
  let idebut = 0;
  do idebut++;
  while (!(idebut > nbre || a(idebut) > a(idebut - 1)));
  let maxi = 0;
  for (let i = idebut; i < nbre; i++) if (a(i) > maxi) maxi = a(i);
  maxi /= 2;
  let i = idebut;
  const imax = Math.trunc(nbre / 3);
  do i++;
  while (!(i === imax || i > imax || a(i) > maxi));
  let i0 = i;
  maxi = a(i);
  let secondEssai = true;
  let termine = false;
  do {
    i++;
    if (a(i) > maxi) {
      i0 = i;
      maxi = a(i);
      secondEssai = true;
      termine = false;
    } else {
      termine = !secondEssai;
      secondEssai = false;
    }
  } while (!(i > imax || termine));
  if (i >= imax) i0 = 1;
  return a(i0);
}

/** Raies : maxima locaux au-dessus de precision × fondamental (RemplitColonne de graphfft.pas) */
export function chercheRaies(f: ArrayLike<number>, xa: ArrayLike<number>, nbre: number, precision = 0.005): { f: number; a: number }[] {
  const i0 = getFondamental(nbre, xa);
  const seuil = xa[i0] * precision;
  let ligne0 = Math.trunc(i0 / 8);
  if (ligne0 === 0) ligne0 = 1;
  const r: { f: number; a: number }[] = [];
  for (let k = ligne0 + 1; k <= nbre - 2; k++) {
    const z = xa[k];
    if (z > seuil && z > xa[k - 1] && z > xa[k + 1]) r.push({ f: f[k], a: z });
  }
  return r;
}
