/**
 * Fonctions mathématiques de Regressi (port de maths.pas / AdresseFonction dans compile.pas).
 * Les fonctions trigonométriques tiennent compte du mode degrés.
 */

export interface AngleMode {
  degres: boolean;
}

/** Arrondi Delphi `round` : au pair le plus proche pour les demis (arrondi bancaire). */
export function delphiRound(x: number): number {
  if (!Number.isFinite(x)) return NaN;
  const f = Math.floor(x);
  const d = x - f;
  if (d > 0.5) return f + 1;
  if (d < 0.5) return f;
  return f % 2 === 0 ? f : f + 1;
}

const toRad = (m: AngleMode, x: number) => (m.degres ? (x * Math.PI) / 180 : x);
const fromRad = (m: AngleMode, x: number) => (m.degres ? (x * 180) / Math.PI : x);

/** Lanczos (précision double) pour gamma. */
function gamma(x: number): number {
  if (x < 0.5) return Math.PI / (Math.sin(Math.PI * x) * gamma(1 - x));
  const g = 7;
  const c = [
    0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
    -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6,
    1.5056327351493116e-7,
  ];
  x -= 1;
  let a = c[0];
  const t = x + g + 0.5;
  for (let i = 1; i < g + 2; i++) a += c[i] / (x + i);
  return Math.sqrt(2 * Math.PI) * Math.pow(t, x + 0.5) * Math.exp(-t) * a;
}

/** Fonction d'erreur (Abramowitz-Stegun 7.1.26 amélioré par développement en série pour |x|<2). */
export function erf(x: number): number {
  const ax = Math.abs(x);
  if (ax < 2) {
    // série de Taylor : précise pour |x| < 2
    let sum = x;
    let term = x;
    const x2 = x * x;
    for (let n = 1; n < 60; n++) {
      term *= -x2 / n;
      const add = term / (2 * n + 1);
      sum += add;
      if (Math.abs(add) < 1e-17 * Math.abs(sum)) break;
    }
    return (2 / Math.sqrt(Math.PI)) * sum;
  }
  // fraction continue pour erfc
  const t = 1 / (1 + 0.5 * ax);
  const y =
    t *
    Math.exp(
      -ax * ax - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 +
        t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))),
    );
  return x >= 0 ? 1 - y : y - 1;
}

/** Tirage gaussien (randG de Delphi). */
export function randG(mean: number, sd: number): number {
  let u = 0;
  let v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

const XI = [0.2386191861, 0.6612093865, 0.9324695142, -0.2386191861, -0.6612093865, -0.9324695142];
const WI = [0.467913934, 0.360761573, 0.1713244924, 0.467913934, 0.360761573, 0.1713244924];

export type Fn1 = (x: number, m: AngleMode) => number;

/** Fonctions à un argument, par nom (en majuscules), dans l'ordre de NomFonction. */
export const FONCTIONS: Record<string, Fn1> = {
  ABS: (x) => Math.abs(x),
  SIGN: (x) => (x >= 0 ? 1 : -1),
  ECH: (x) => (x >= 0 ? 1 : 0),
  OPP: (x) => -x,
  INV: (x) => 1 / x,
  ATAN: (x, m) => fromRad(m, Math.atan(x)),
  INT: (x) => Math.floor(x),
  CEIL: (x) => Math.ceil(x),
  FLOOR: (x) => Math.floor(x),
  FRAC: (x) => {
    const z = x - Math.trunc(x);
    return x >= 0 || z === 0 ? z : z + 1;
  },
  ROUND: (x) => delphiRound(x),
  SQR: (x) => x * x,
  SQRT: (x) => Math.sqrt(x),
  EXP: (x) => Math.exp(x),
  LN: (x) => Math.log(x),
  LOG: (x) => Math.log10(x),
  SIN: (x, m) => Math.sin(toRad(m, x)),
  COS: (x, m) => Math.cos(toRad(m, x)),
  TAN: (x, m) => Math.tan(toRad(m, x)),
  SINC: (x, m) => {
    const r = toRad(m, x);
    return Math.abs(r) < 1e-6 ? 1 : Math.sin(r) / r;
  },
  SC1: (x, m) => {
    const r = toRad(m, x);
    return Math.abs(r) < 1e-6 ? 0 : (r * Math.cos(r) - Math.sin(r)) / (r * r);
  },
  J1C: (x, m) => {
    const r = toRad(m, x);
    if (Math.abs(r) > 15) return 0;
    let f = 0;
    for (let i = 0; i < 6; i++) {
      const t = 0.5 + XI[i] * 0.5;
      f += WI[i] * Math.cos(t * r) * Math.sqrt(1 - t * t);
    }
    return f / Math.PI;
  },
  J1C1: (x, m) => {
    const r = toRad(m, x);
    if (Math.abs(r) > 15) return 0;
    let f = 0;
    for (let i = 0; i < 6; i++) {
      const t = 0.5 + XI[i] * 0.5;
      f += WI[i] * Math.cos(t * r) * Math.pow(1 - t * t, 1.5);
    }
    return (-f * r) / Math.PI / 3;
  },
  ERF: (x) => erf(x),
  RAND: (x) => x * Math.random(),
  ASIN: (x, m) => {
    const v = Math.asin(x);
    return fromRad(m, Number.isNaN(v) ? (delphiRound(x) === 1 ? Math.PI / 2 : -Math.PI / 2) : v);
  },
  ACOS: (x, m) => {
    const v = Math.acos(x);
    return fromRad(m, Number.isNaN(v) ? (x < 0 ? -Math.PI / 2 : Math.PI / 2) : v);
  },
  GAMMA: (x) => gamma(x),
  FACT: (x) => gamma(x + 1),
  NOISE: (x) => randG(0, x),
  CH: (x) => Math.cosh(x),
  SH: (x) => Math.sinh(x),
  TH: (x) => Math.tanh(x),
  NOT: (x) => (delphiRound(x) === 0 ? 1 : 0),
  ATH: (x) => Math.atanh(x),
  ACH: (x) => Math.acosh(x),
  ASH: (x) => Math.asinh(x),
  RE: (x) => x,
  IM: () => NaN,
  ARG: (x, m) => (x < 0 ? (m.degres ? 180 : Math.PI) : 0),
  DEGDEC: (alpha) => {
    const neg = alpha < 0;
    alpha = Math.abs(alpha);
    const deg = Math.trunc(alpha);
    alpha = (alpha - deg) * 100;
    let minute = Math.trunc(alpha);
    if (minute > 60) return NaN;
    alpha = (alpha - minute) * 100;
    let seconde = delphiRound(alpha);
    if (seconde > 98) {
      minute += 1;
      seconde = 0;
    } else if (seconde > 60) return NaN;
    const r = deg + minute / 60 + seconde / 3600;
    return neg ? -r : r;
  },
};

/** Fonctions dont le résultat dépend du hasard (bouton « Recalculer »). */
export const FONCTIONS_ALEATOIRES = new Set(['RAND', 'NOISE']);

/** Préfixes SI acceptés juste après un nombre (caracPrefixeSI). */
export const PREFIXES_SI: Record<string, number> = {
  y: 1e-24, z: 1e-21, a: 1e-18, f: 1e-15, p: 1e-12, n: 1e-9, 'µ': 1e-6, 'μ': 1e-6, m: 1e-3,
  k: 1e3, M: 1e6, G: 1e9, T: 1e12, P: 1e15, E: 1e18, Z: 1e21, Y: 1e24,
};
