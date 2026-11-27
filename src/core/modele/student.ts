/** Loi de Student (maths.pas : Student95 ; fspec.pas : PStudent). */

const TABLE95 = [12.71, 4.3, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.16, 2.145, 2.131, 2.12, 2.11, 2.101, 2.093, 2.086];
const TABLE99 = [63.65, 9.925, 5.841, 4.604, 4.032, 3.707, 3.499, 3.355, 3.25, 3.169, 3.106, 3.055, 3.012, 2.977, 2.947, 2.921, 2.898, 2.878, 2.861, 2.845];

/** Coefficient de Student pour un intervalle de confiance à 95 % (ddl degrés de liberté). */
export function student95(ddl: number): number {
  if (ddl < 1) return 0;
  if (ddl <= 20) return TABLE95[ddl - 1];
  return ((4.5082 / ddl + 2.309) / ddl + 2.4033) / ddl + 1.96;
}

export function student99(ddl: number): number {
  if (ddl < 1) return 0;
  if (ddl <= 20) return TABLE99[ddl - 1];
  return ((29.769 / ddl + 4.0933) / ddl + 5.1992) / ddl + 2.576;
}

function lnGamma(x: number): number {
  const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
  let y = x;
  const tmp = x + 5.5 - (x + 0.5) * Math.log(x + 5.5);
  let ser = 1.000000000190015;
  for (const ci of c) ser += ci / ++y;
  return -tmp + Math.log((2.5066282746310005 * ser) / x);
}

function betaCF(a: number, b: number, x: number): number {
  const EPS = 3e-16, FPMIN = 1e-300;
  let c = 1, d = 1 - ((a + b) * x) / (a + 1);
  if (Math.abs(d) < FPMIN) d = FPMIN;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= 300; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((a - 1 + m2) * (a + m2));
    d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d; h *= d * c;
    aa = (-(a + m) * (a + b + m) * x) / ((a + m2) * (a + 1 + m2));
    d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  return h;
}

/** Fonction bêta incomplète régularisée I_x(a,b). */
export function betaIncomplete(a: number, b: number, x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(lnGamma(a + b) - lnGamma(a) - lnGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  return x < (a + 1) / (a + b + 2) ? (bt * betaCF(a, b, x)) / a : 1 - (bt * betaCF(b, a, 1 - x)) / b;
}

/** Prob(|t| ≥ |x|) pour une loi de Student à nu degrés de liberté. */
export function pStudent(nu: number, x: number): number {
  if (nu < 1 || !Number.isFinite(x)) return NaN;
  return betaIncomplete(nu / 2, 0.5, nu / (nu + x * x));
}

/** Prob(|U| ≥ |x|) pour une loi normale centrée réduite (fspec.pas : PNorm). */
export function pNorm(x: number): number {
  return 1 - erfLoc(Math.abs(x) / Math.SQRT2);
}

function erfLoc(x: number): number {
  // Abramowitz-Stegun 7.1.26 raffiné par la série pour les petites valeurs
  if (x < 2) {
    let s = 0, t = x, n = 0;
    while (Math.abs(t) > 1e-17 * Math.abs(s) || n === 0) {
      s += t / (2 * n + 1);
      n++;
      t *= (-x * x) / n;
      if (n > 200) break;
    }
    return (2 / Math.sqrt(Math.PI)) * s;
  }
  // fraction continue pour erfc
  let f = 0;
  for (let k = 60; k >= 1; k--) f = (k / 2) / (x + f);
  return 1 - Math.exp(-x * x) / Math.sqrt(Math.PI) / (x + f);
}

function cnp(n: number, p: number): number {
  if (p < 0 || p > n) return 0;
  let r = 1;
  for (let k = 1; k <= p; k++) r = (r * (n - p + k)) / k;
  return r;
}

/** Test des suites de Wald-Wolfowitz (maths.pas : pValue_Wald). */
export function pValueWald(r: number, n1: number, n2: number): number {
  const er = (2 * n1 * n2) / (n1 + n2) + 1;
  if ((n1 > 10 && n2 > 10) || n1 + n2 > 20) {
    const sigma = Math.sqrt(((er - 1) * (er - 2)) / (n1 + n2 - 1));
    return pNorm((r - er) / sigma);
  }
  const total = cnp(n1 + n2, n1);
  const pPaire = (u: number) => {
    u = Math.floor(u / 2);
    return (2 * cnp(n1 - 1, u - 1) * cnp(n2 - 1, u - 1)) / total;
  };
  const pImpaire = (u: number) => {
    u = Math.floor(u / 2);
    return (cnp(n1 - 1, u - 1) * cnp(n2 - 1, u) + cnp(n1 - 1, u) * cnp(n2 - 1, u - 1)) / total;
  };
  const p = (v: number) => (v % 2 ? pImpaire(v) : pPaire(v));
  const vinf = Math.floor(er - Math.abs(r - er));
  const vsup = Math.ceil(er + Math.abs(r - er));
  const rmax = n1 < n2 ? 2 * n1 + 1 : 2 * n2 + 1;
  let pi = 0, ps = 0;
  for (let v = 2; v <= vinf; v++) pi += p(v);
  for (let v = vsup; v <= rmax; v++) ps += p(v);
  return pi + ps;
}
