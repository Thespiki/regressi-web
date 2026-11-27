/**
 * Fonctions de Regressi sans état : créneau, triangle, lois de probabilité…
 * Port de maths.pas (Creneau, Triangle, BitAleatoire, Cnp, Gauss, Poisson,
 * Binomial, BesselJ, PhaseModulo).
 */

export function creneau(t: number, f: number, rapportCyclique: number): number {
  let z = t * f;
  z -= Math.floor(z);
  return z < rapportCyclique ? 1 : -1;
}

export function triangle(t: number, f: number, rapportCyclique: number): number {
  let z = t * f;
  z -= Math.floor(z);
  const v = z < rapportCyclique ? -1 + (2 * z) / rapportCyclique : 1 - (2 * (z - rapportCyclique)) / (1 - rapportCyclique);
  return Number.isFinite(v) ? v : 0;
}

/** Bit aléatoire : nouveau tirage à chaque période (état global comme dans Regressi). */
let periodeCourante = NaN;
let bitCourant = 0;
export function bitAleatoire(t: number, periode: number, nombre: number): number {
  const maxi = 1 << nombre;
  const num = Math.round(t / periode) * maxi;
  if (num !== periodeCourante) {
    bitCourant = Math.trunc(Math.random() * maxi);
    periodeCourante = num;
  }
  return bitCourant;
}

export function cnp(n: number, p: number): number {
  if (n < p) [n, p] = [p, n];
  let c = 1;
  for (let m = 1; m <= p; m++) c = (c * (n - m + 1)) / m;
  return c;
}

export function gauss(x: number, moyenne: number, sigma: number): number {
  return (0.3989422804 * Math.exp(-(((x - moyenne) / sigma) ** 2) / 2)) / sigma;
}

export function poisson(x: number, moyenne: number): number {
  let ix = Math.round(x);
  if (ix < 0) ix = 0;
  if (ix === 0) return Math.exp(-moyenne);
  const facteur = Math.exp(-moyenne / ix) * moyenne;
  let z = facteur;
  for (let i = 2; i <= ix; i++) z = (z * facteur) / i;
  return z;
}

/** binom(x,n,p) de Regressi (n et p arrondis, comme l'original) */
export function binomial(a: number, n: number, m: number): number {
  if (m === 0) return Math.pow(1 - a / n, n - m);
  return Math.pow(a / n, m) * Math.pow(1 - a / n, n - m) * cnp(m, n);
}

export function phaseModulo(x: number, debut: number, fin: number): number {
  return x - (fin - debut) * Math.floor((x - debut) / (fin - debut));
}

function gammaDemi(n: number): number {
  // Γ(n+1/2)
  let g = Math.sqrt(Math.PI);
  for (let k = 0; k < n; k++) g *= k + 0.5;
  return g;
}

/** Fonction de Bessel J_n(x) par quadrature de Gauss à 12 points (BesselJ de maths.pas) */
export function besselJ(x: number, n: number): number {
  const xi = [0.1252334085, 0.367831499, 0.5873179543, 0.7699026742, 0.9041172564, 0.9815606342];
  const wi = [0.2491470458, 0.2334925365, 0.2031674267, 0.1600783285, 0.106939326, 0.0471753364];
  let nn = Math.round(n);
  let coeff = 1 / Math.sqrt(Math.PI);
  if (nn < 0) {
    nn = Math.abs(nn);
    if (Math.trunc(nn / 2) === 1) coeff = -coeff;
  }
  if (Math.abs(x) > 30 - 2 * nn) return 0;
  let f = 0;
  for (const signe of [1, -1]) {
    for (let i = 0; i < 6; i++) {
      const t = 0.5 + signe * xi[i] * 0.5;
      f += wi[i] * Math.cos(t * x) * Math.pow(1 - t * t, nn - 0.5);
    }
  }
  return ((coeff * f) / gammaDemi(nn)) * Math.pow(x / 2, nn);
}

/** VerifCreneau : creneau(f,r) → creneau(t,f,r) ; bruit( → noise( ; noise(a,b) → noise(a) */
export function verifCreneau(expression: string, premiereVariable: string | undefined): string {
  let e = expression.replace(/\bbruit\(/gi, 'noise(');
  e = e.replace(/\bnoise\(([^,()]*),[^()]*\)/gi, 'noise($1)');
  if (!premiereVariable) return e;
  return e.replace(/\b(creneau|triangle)\(([^()]*)\)/gi, (tout, nom: string, args: string) => {
    const parts = args.split(',');
    if (parts.length < 3 && parts[0].trim() !== premiereVariable) return `${nom}(${premiereVariable},${args})`;
    return tout;
  });
}
