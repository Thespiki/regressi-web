/**
 * Traitements de colonnes de Regressi : lissages (u_Bspline.pas : MoyGlissante, MoyCentree),
 * fréquence et valeur efficace instantanées, phase continue (u_gestVar.pas), peigne (u_maths.pas).
 */

/** Ordre de lissage par défaut (OrdreFiltrage) et maximal (OrdreMaxMoy) */
export const ORDRE_FILTRAGE = 2;
const ORDRE_MAX_MOY = 32;

function bornerOrdre(ordre: number): number {
  if (!Number.isFinite(ordre)) return ORDRE_FILTRAGE;
  return Math.min(ORDRE_MAX_MOY, Math.max(1, Math.round(ordre)));
}

/**
 * lisseF(x, ordre) : filtre passe-bas du premier ordre (moyenne glissante exponentielle),
 * réponse 1 à une entrée 1. (Le RemoveGlitche de Regressi est sans effet sur le résultat.)
 */
export function moyGlissante(y: ArrayLike<number>, ordre: number, n = y.length): Float64Array {
  const out = new Float64Array(n);
  if (n === 0) return out;
  const a = Math.exp(-1 / bornerOrdre(ordre));
  out[0] = y[0];
  for (let j = 1; j < n; j++) out[j] = y[j] * (1 - a) + a * out[j - 1];
  return out;
}

/** lisseC(x, ordre) : moyenne centrée sur 2·ordre+1 points, raccourcie aux bords. */
export function moyCentree(y: ArrayLike<number>, ordre: number, n = y.length): Float64Array {
  const out = new Float64Array(n);
  let o = bornerOrdre(ordre);
  // Regressi lit au-delà des mesures si la colonne est trop courte : on réduit l'ordre
  o = Math.min(o, Math.floor((n - 1) / 2));
  if (o < 1) {
    for (let j = 0; j < n; j++) out[j] = y[j];
    return out;
  }
  for (let j = 0; j <= o; j++) {
    let s = 0;
    for (let k = 0; k <= j + o; k++) s += y[k];
    out[j] = s / (j + o + 1);
  }
  const coeff = 1 / (2 * o + 1);
  for (let j = o + 1; j <= n - o - 1; j++) out[j] = out[j - 1] + (y[j + o] - y[j - o - 1]) * coeff;
  for (let j = 0; j < o; j++) {
    const idx = j + n - o;
    let s = 0;
    for (let k = idx - o; k < n; k++) s += y[k];
    out[idx] = s / (2 * o - j);
  }
  return out;
}

/** Seuil automatique de freqInst et effInst : milieu, ou zéro pour un signal alternatif */
function seuilAuto(y: ArrayLike<number>, n: number): number {
  let ymin = y[0];
  let ymax = y[0];
  for (let i = 1; i < n; i++) {
    if (y[i] > ymax) ymax = y[i];
    else if (y[i] < ymin) ymin = y[i];
  }
  let seuil = (ymax + ymin) / 2;
  if (ymin * ymax < 0 && seuil < (ymax - ymin) / 32) seuil = 0;
  return seuil;
}

/** Premier passage du seuil vers le haut (indice du point au-dessus) */
function premierPassage(y: ArrayLike<number>, n: number, seuil: number): number {
  let i = 0;
  let di = y[0];
  let trouve: boolean;
  do {
    i++;
    const prec = di;
    di = y[i];
    trouve = di >= seuil && prec < seuil;
  } while (!trouve && i < n - 1);
  return i;
}

/** freqInst(x[, seuil]) : inverse de la durée de chaque période (calculFreqInst) */
export function frequenceInstantanee(t: ArrayLike<number>, y: ArrayLike<number>, seuilDonne?: number, n = y.length): Float64Array {
  const out = new Float64Array(n).fill(NaN);
  if (n < 3) return out;
  const seuil = seuilDonne !== undefined && Number.isFinite(seuilDonne) ? seuilDonne : seuilAuto(y, n);
  const passage = (i: number) => t[i] - ((t[i] - t[i - 1]) * (y[i] - seuil)) / (y[i] - y[i - 1]);
  let i = premierPassage(y, n, seuil);
  let freq = 0;
  let iDebut = 0;
  let tStart = passage(i);
  while (i < n - 8) {
    i += 3; // « hystérésis » temporelle
    while (i <= n - 6 && y[i] >= seuil) i++;
    i += 3;
    while (i < n - 2 && y[i] < seuil) i++;
    if (y[i] >= seuil) {
      const tCourant = passage(i);
      freq = 1 / (tCourant - tStart);
      for (let j = iDebut; j < i; j++) out[j] = freq;
      iDebut = i;
      tStart = tCourant;
    }
  }
  for (let j = iDebut; j < n; j++) out[j] = freq;
  return out;
}

/** effInst(x[, seuil]) : valeur efficace sur chaque période (calculRMSInst) */
export function efficaceInstantanee(y: ArrayLike<number>, seuilDonne?: number, n = y.length): Float64Array {
  const out = new Float64Array(n).fill(NaN);
  if (n < 3) return out;
  const seuil = seuilDonne !== undefined && Number.isFinite(seuilDonne) ? seuilDonne : seuilAuto(y, n);
  let somme = 0;
  let iDebut = n > 15 ? 15 : n - 1;
  for (let i = 0; i <= iDebut; i++) somme += (y[i] - seuil) ** 2;
  somme = Math.sqrt(somme / (iDebut + 1));
  let i = premierPassage(y, n, seuil);
  iDebut = 0;
  while (i < n - 8) {
    const hyster = somme / 10;
    i += 2;
    while (i <= n - 6 && y[i] < seuil + hyster) i++;
    while (i <= n - 6 && y[i] >= seuil) i++;
    i += 2;
    while (i <= n - 6 && y[i] > seuil - hyster) i++;
    while (i < n - 2 && y[i] < seuil) i++;
    if (y[i] >= seuil) {
      somme = 0;
      for (let j = iDebut; j < i; j++) somme += y[j] * y[j];
      somme = Math.sqrt(somme / (i - iDebut));
      for (let j = iDebut; j < i; j++) out[j] = somme;
      iDebut = i;
    }
  }
  for (let j = iDebut; j < n; j++) out[j] = somme;
  return out;
}

/** phaseC(x) : supprime les sauts de 2π (360°) entre points successifs (CalculPhaseContinue) */
export function phaseContinue(y: ArrayLike<number>, deuxPi: number, n = y.length): Float64Array {
  const out = Float64Array.from({ length: n }, (_, i) => y[i]);
  for (let i = 1; i < n; i++) out[i] = out[i] - Math.round((out[i] - out[i - 1]) / deuxPi) * deuxPi;
  return out;
}

/** peigne(t, Δt) : 1 aux multiples de Δt (à la précision près), 0 ailleurs */
export function peigne(dt: number, t: number, precision: number): number {
  const n = Math.round(t / dt);
  return Math.abs(t - n * dt) < precision ? 1 : 0;
}

/** intgd(x, a, b, f(x)) : trapèzes en doublant le nombre d'intervalles (CalcIntegraleMuette) */
export function integraleMuette(f: (x: number) => number, a: number, b: number): number {
  let deltax = (b - a) / 2;
  let sigma = f(a) + f(b) + 2 * f((a + b) / 2);
  sigma = (deltax * sigma) / 2;
  let jmax = 1;
  let deltaSigma: number;
  do {
    jmax *= 2;
    deltax /= 2;
    let x = a + deltax;
    let s = 0;
    for (let j = 1; j <= jmax; j++) {
      s += f(x);
      x += 2 * deltax;
    }
    s *= deltax;
    deltaSigma = Math.abs(s - sigma / 2);
    sigma = sigma / 2 + s;
    if (!Number.isFinite(sigma)) return NaN;
  } while (!(deltaSigma < sigma / 1000) && jmax <= 100);
  return sigma;
}
