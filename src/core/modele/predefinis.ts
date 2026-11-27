/**
 * Modèles prédéfinis (bouton « Modèles ») et initialisation automatique de
 * leurs paramètres à partir des données. Port de TmodeleGr.Init et
 * TmodeleGr.InitialiseParametre (modelegr.pas).
 */

export type GenreModele =
  | 'lineaire' | 'affine' | 'parabole' | 'echelon' | 'radio' | 'puissance'
  | 'sinus' | 'sinusAmorti' | 'qualite' | 'sinusDiverge'
  | 'gauss' | 'lorentz' | 'logistique' | 'sigmoide' | 'michaelis' | 'doubleExp';

export interface ModelePredefini {
  genre: GenreModele;
  titre: string;
  aide: string;
  groupe: 'Classiques' | 'Oscillations' | 'Spéciales';
}

export const MODELES_PREDEFINIS: ModelePredefini[] = [
  { genre: 'affine', titre: 'Affine', aide: 'y=a*x+b', groupe: 'Classiques' },
  { genre: 'lineaire', titre: 'Linéaire', aide: 'y=a*x', groupe: 'Classiques' },
  { genre: 'parabole', titre: 'Parabole', aide: 'y=a+b*x+c*x^2', groupe: 'Classiques' },
  { genre: 'echelon', titre: 'Exponentielle (charge)', aide: 'y=A*(1-exp(-t/τ))', groupe: 'Classiques' },
  { genre: 'radio', titre: 'Exponentielle (décharge)', aide: 'y=A*exp(-t/τ)', groupe: 'Classiques' },
  { genre: 'puissance', titre: 'Puissance', aide: 'y=A*x^n', groupe: 'Classiques' },
  { genre: 'sinus', titre: 'Sinusoïde', aide: 'y=a+b*sin(2π*t/T+φ)', groupe: 'Oscillations' },
  { genre: 'sinusAmorti', titre: 'Amorties (période)', aide: 'y=a+b*sin(2π*t/T+φ)*exp(-t/τ)', groupe: 'Oscillations' },
  { genre: 'qualite', titre: 'Amorties (pulsation)', aide: 'y=a+b*sin(ω₀t√(1-λ²)+φ)*exp(-λω₀t)', groupe: 'Oscillations' },
  { genre: 'sinusDiverge', titre: 'Oscillations divergentes', aide: 'y=a+b*sin(2π*t/T+φ)*exp(t/τ)', groupe: 'Oscillations' },
  { genre: 'gauss', titre: 'Gauss', aide: 'y=A*exp(-((x-x0)/σ)^2/2)', groupe: 'Spéciales' },
  { genre: 'lorentz', titre: 'Lorentz', aide: 'y=A/((x-x0)^2+(Γ/2)^2)', groupe: 'Spéciales' },
  { genre: 'logistique', titre: 'Logistique', aide: 'y=y0/(1+exp((xm-x)/Δx))', groupe: 'Spéciales' },
  { genre: 'sigmoide', titre: 'Sigmoïde', aide: 'y=ymin+(ymax-ymin)/(1+(x/x0)^n)', groupe: 'Spéciales' },
  { genre: 'michaelis', titre: 'Michaelis', aide: 'y=Vm*S/(KM+S)', groupe: 'Spéciales' },
  { genre: 'doubleExp', titre: 'Deux exp.', aide: 'y=y0*(1+…exp(-x/τ1)…exp(-x/τ2))', groupe: 'Spéciales' },
];

export interface Expression {
  /** lignes du modèle (la première est ajustée, les suivantes « := » sont superposées) */
  lignes: string[];
  /** noms des paramètres dans l'ordre de l'initialisation */
  noms: string[];
  /** le modèle impose les radians */
  radians?: boolean;
}

/**
 * Construit l'expression d'un modèle prédéfini (TmodeleGr.Init).
 * @param existe vrai si le nom est déjà celui d'une grandeur
 */
export function expressionModele(genre: GenreModele, nX: string, nY: string, existe: (nom: string) => boolean, degres: boolean, cosinus = false): Expression {
  const nom = (n: string) => (existe(n) ? (existe(n + '1') ? n + '11' : n + '1') : n);
  const tau = nom('τ');
  const phi = nom('φ');
  const a = nom('a'), b = nom('b'), c = nom('c');
  const tour = degres ? '360' : '2*pi';
  const sinus = cosinus ? 'cos' : 'sin';
  const d = nY + '=';
  switch (genre) {
    case 'lineaire': return { lignes: [`${d}${a}*${nX}`], noms: [a] };
    case 'affine': return { lignes: [`${d}${a}*${nX}+${b}`], noms: [a, b] };
    case 'puissance': return { lignes: [`${d}${a}*${nX}^${b}`], noms: [a, b] };
    case 'parabole': return { lignes: [`${d}${a}+${b}*${nX}+${c}*${nX}^2`], noms: [a, b, c] };
    case 'michaelis': return { lignes: [`${d}Vm*${nX}/(KM+${nX})`], noms: ['Vm', 'KM'] };
    case 'sinus':
    case 'sinusAmorti':
    case 'sinusDiverge': {
      const T = nom('T');
      let e = `${d}${a}+${b}*${sinus}(${tour}*${nX}/${T}+${phi})`;
      if (genre !== 'sinus') e += `*exp(${genre === 'sinusAmorti' ? '-' : ''}${nX}/${tau})`;
      const lignes = [e];
      if (genre === 'sinusAmorti') lignes.push(`${nY}(${nX}):=${a}+${b}*exp(-${nX}/${tau})`, `${nY}(${nX}):=${a}-${b}*exp(-${nX}/${tau})`);
      if (genre === 'sinusDiverge') lignes.push(`${nY}(${nX}):=${a}+${b}*exp(${nX}/${tau})`, `${nY}(${nX}):=${a}-${b}*exp(${nX}/${tau})`);
      return { lignes, noms: genre === 'sinus' ? [a, b, T, phi] : [a, b, T, phi, tau] };
    }
    case 'qualite': {
      const w0 = nom('ω0'), l = 'λ';
      return {
        lignes: [
          `${d}${a}+${b}*${sinus}(${w0}*${nX}*sqrt(1-${l}^2)+${phi})*exp(-${l}*${w0}*${nX})`,
          `${nY}(${nX}):=${a}+${b}*exp(-${l}*${w0}*${nX})`,
          `${nY}(${nX}):=${a}-${b}*exp(-${l}*${w0}*${nX})`,
        ],
        noms: [a, b, w0, l, phi],
        radians: true,
      };
    }
    case 'sigmoide': {
      const ymin = nY + 'min', ymax = nY + 'max', x0 = nX + '0';
      return { lignes: [`${d}${ymin}+(${ymax}-${ymin})/(1+(${nX}/${x0})^${b})`], noms: [ymin, ymax, x0, b] };
    }
    case 'gauss': {
      const A = nom('A'), x0 = nX + '0', s = nom('σ');
      return { lignes: [`${d}${A}*exp(-((${nX}-${x0})/${s})^2/2)`], noms: [A, x0, s] };
    }
    case 'lorentz': {
      const A = nom('A'), x0 = nX + '0', G = nom('Γ');
      return { lignes: [`${d}${A}/((${nX}-${x0})^2+(${G}/2)^2)`], noms: [A, x0, G] };
    }
    case 'echelon':
      // la forme définitive (a*(1-exp) ou a+b*exp) est choisie par l'initialisation
      return { lignes: [`${d}${a}*(1-exp(-${nX}/${tau}))`, `${nY}(${nX}):=${a}`, `${nY}(${nX}):=${a}*${nX}/${tau}`], noms: [a, tau] };
    case 'radio':
      return { lignes: [`${d}${a}*exp(-${nX}/${tau})`, `${nY}(${nX}):=${a}*(1-${nX}/${tau})`], noms: [a, tau] };
    case 'logistique': {
      const y0 = nY + '0', xm = nX + 'm', dx = 'Δ' + nX;
      return { lignes: [`${d}${y0}/(1+exp((${xm}-${nX})/${dx}))`], noms: [y0, xm, dx] };
    }
    case 'doubleExp': {
      const y0 = nY + '0', t1 = tau + '1', t2 = tau + '2';
      return {
        lignes: [`${d}${y0}*(1+exp(-${nX}/${t1})*${t1}/(${t2}-${t1})+exp(-${nX}/${t2})*${t2}/(${t1}-${t2}))`],
        noms: [y0, t1, t2],
      };
    }
  }
}

/** Résolution d'un système linéaire (matrice augmentée n×(n+1)) par Gauss. */
function resoudre(s: number[][]): number[] {
  const n = s.length;
  for (let k = 0; k < n; k++) {
    let piv = k;
    for (let i = k + 1; i < n; i++) if (Math.abs(s[i][k]) > Math.abs(s[piv][k])) piv = i;
    [s[k], s[piv]] = [s[piv], s[k]];
    for (let i = k + 1; i < n; i++) {
      const f = s[i][k] / s[k][k];
      for (let j = k; j <= n; j++) s[i][j] -= f * s[k][j];
    }
  }
  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let v = s[i][n];
    for (let j = i + 1; j < n; j++) v -= s[i][j] * x[j];
    x[i] = v / s[i][i];
  }
  return x;
}

/** Droite des moindres carrés y = p0 + p1·x sur des points (éventuellement transformés). */
function droite(xs: number[], ys: number[]): [number, number] {
  let n = 0, sx = 0, sxx = 0, sy = 0, sxy = 0;
  for (let i = 0; i < xs.length; i++) {
    const x = xs[i], y = ys[i];
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    n++; sx += x; sxx += x * x; sy += y; sxy += x * y;
  }
  const r = resoudre([[n, sx, sy], [sx, sxx, sxy]]);
  return [r[0], r[1]];
}

export interface Initialisation {
  valeurs: number[];
  /** pour « echelon » : lignes définitives du modèle */
  lignes?: string[];
  noms?: string[];
}

/**
 * Valeurs initiales des paramètres d'après les points (X, Y) entre les bornes.
 * Renvoie null si l'allure des données ne correspond pas au modèle.
 */
export function initialiser(genre: GenreModele, X: number[], Y: number[], degres: boolean, expr: Expression, cosinus = false): Initialisation | null {
  const pts = X.map((x, i) => [x, Y[i]]).filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
  const x = pts.map((p) => p[0]), y = pts.map((p) => p[1]);
  const N = x.length;
  if (N < 3) return null;
  const fin = N - 1;
  const milieu = Math.floor(N / 2);
  let minY = y[0], maxY = y[0], posMin = 0, posMax = 0;
  for (let i = 1; i < N; i++) {
    if (y[i] > maxY) { maxY = y[i]; posMax = i; }
    else if (y[i] < minY) { minY = y[i]; posMin = i; }
  }
  const angle = (r: number) => (degres ? (r * 180) / Math.PI : r);
  try {
    switch (genre) {
      case 'affine': {
        const [b, a] = droite(x, y);
        return { valeurs: [a, b] };
      }
      case 'lineaire': {
        let s = 0, n = 0;
        for (let i = 0; i < N; i++) if (x[i] !== 0) { s += y[i] / x[i]; n++; }
        return { valeurs: [s / n] };
      }
      case 'puissance': {
        const [l0, n] = droite(x.map(Math.log), y.map(Math.log));
        return { valeurs: [Math.exp(l0), n] };
      }
      case 'parabole': {
        const P = [N, 0, 0, 0, 0];
        const S = [0, 0, 0];
        for (let i = 0; i < N; i++) {
          let l = x[i];
          for (let k = 1; k <= 4; k++) { P[k] += l; l *= x[i]; }
          l = y[i];
          for (let k = 0; k < 3; k++) { S[k] += l; l *= x[i]; }
        }
        const m = [0, 1, 2].map((k) => [P[k], P[k + 1], P[k + 2], S[k]]);
        return { valeurs: resoudre(m) };
      }
      case 'michaelis': {
        const [a1, a2] = droite(x.map((v) => 1 / v), y.map((v) => 1 / v));
        const a = 1 / a1;
        return { valeurs: [a, a2 * a] };
      }
      case 'sinus':
      case 'sinusAmorti':
      case 'qualite': {
        let y0 = genre === 'sinus' ? (maxY + minY) / 2 : y.reduce((s, v) => s + v, 0) / N;
        const a = (maxY - minY) / 2;
        let i = 0;
        do i++; while (!((y[i - 1] - y0) * (y[i + 1] - y0) <= 0 || i > milieu));
        if (i > milieu) return null;
        const pente = y[i + 1] - y[i - 1];
        const iDebut = i;
        do i++; while (!(i > fin - 4 || Math.abs(y[i] - y0) > a / 3));
        let zero = 0;
        do {
          i++;
          zero = (y[i - 1] - y0) * (y[i + 1] - y0);
        } while (!(zero <= 0 || i >= fin - 1));
        if (!(zero < 0)) return null;
        const periode = 2 * (x[i] - x[iDebut]);
        let phase = x[iDebut] / periode;
        phase -= Math.floor(phase);
        if (pente < 0) phase += 0.5;
        if (cosinus) phase += 0.25;
        phase = phase < 0.5 ? -2 * Math.PI * phase : 2 * Math.PI * (1 - phase);
        phase = angle(phase);
        const v = [y0, a, periode, phase];
        if (genre === 'sinus') return { valeurs: v };
        // amorti : constante de temps d'après deux extremums successifs
        let i1 = 0;
        let dav = 0, dap = 0;
        do {
          i1++;
          dav = y[i1] - y[i1 - 1];
          dap = y[i1 + 1] - y[i1];
        } while (!(i1 === fin - 3 || dav * dap <= 0));
        let i2 = i1;
        const t2 = x[i1] + periode / 2;
        do i2++; while (!(i2 === fin - 2 || x[i2] > t2));
        do {
          i2++;
          dav = y[i2] - y[i2 - 1];
          dap = y[i2 + 1] - y[i2];
        } while (!(i2 === fin - 1 || dav * dap <= 0));
        const tauV = (x[i2] - x[i1]) / Math.log(Math.abs((y[i1] - y0) / (y[i2] - y0)));
        const demi = degres ? 180 : Math.PI;
        const xs2 = periode * (1 / 4 - phase / 2 / demi);
        v[1] = v[1] * Math.exp(xs2 / tauV);
        if (genre === 'sinusAmorti') return { valeurs: [...v, tauV] };
        // pulsation propre et facteur d'amortissement (radians imposés)
        const w0 = (2 * Math.PI) / periode;
        const lambda = 1 / w0 / tauV;
        const ph = degres ? (v[3] * Math.PI) / 180 : v[3];
        y0 = v[0];
        return { valeurs: [y0, v[1], w0, lambda, ph] };
      }
      case 'sinusDiverge': {
        const y0 = y.reduce((s, v) => s + v, 0) / N;
        const ampl = (maxY - minY) / 2;
        // période : deux passages successifs par la valeur moyenne en fin d'enregistrement
        let i = fin;
        do i--; while (!((y[i - 1] - y0) * (y[i + 1] - y0) <= 0 || i <= milieu));
        if (i <= milieu) return null;
        const iDebut = i;
        while (i > 0 && Math.abs(y[i] - y0) < ampl / 2) i--;
        if (i <= 3) return null;
        do i--; while (!((y[i - 1] - y0) * (y[i + 1] - y0) <= 0 || i === 0));
        if (i <= 0) return null;
        const periode = 2 * Math.abs(x[i] - x[iDebut]);
        let phase = x[i] / periode;
        phase -= Math.floor(phase);
        phase = angle(-2 * Math.PI * phase);
        const maxLocal = (d: number, f: number): [number, number] => {
          let m = Math.abs(y[d] - y0), t = x[d];
          for (let k = d + 1; k <= f; k++) if (Math.abs(y[k] - y0) > m) { m = Math.abs(y[k] - y0); t = x[k]; }
          return [t, m];
        };
        const n6 = Math.floor(N / 6);
        const [t1, v1] = maxLocal(4 * n6, 5 * n6);
        const [t2, v2] = maxLocal(n6, 2 * n6);
        const tauV = (t2 - t1) / Math.log(v2 / v1);
        return { valeurs: [y0, v1 * Math.exp(-t1 / tauV), periode, phase, tauV] };
      }
      case 'sigmoide': {
        const ref = y[0] + (y[fin] - y[0]) / 2;
        const signe = y[fin] - y[0];
        let i = 0;
        while (i < fin && (y[i] - ref) * signe < 0) i++;
        const x0 = x[i];
        const n3 = Math.floor(N / 3);
        const [, pente] = droite(x.slice(n3, N - n3), y.slice(n3, N - n3));
        return { valeurs: [y[0], y[fin], x0, (pente * 4 * x0) / (y[0] - y[fin])] };
      }
      case 'logistique': {
        let ref = (y[0] + y[fin]) / 2;
        const signe = y[fin] - y[0];
        let i = 0;
        while (i < fin && (y[i] - ref) * signe < 0) i++;
        const y0 = signe > 0 ? y[fin] : y[0];
        const xm = x[i];
        ref = (signe > 0 ? 0.731 : 0.269) * y0;
        while (i < fin && (y[i] - ref) * signe < 0) i++;
        const j = i;
        ref = (signe > 0 ? 0.269 : 0.731) * y0;
        while (i > 0 && (y[i] - ref) * signe > 0) i--;
        return { valeurs: [y0, xm, (x[j] - x[i]) / 2] };
      }
      case 'echelon': {
        let a: number, b: number;
        if (posMin < posMax) { a = maxY; b = minY - maxY; }
        else { a = minY; b = maxY - minY; }
        let i = 0;
        const ref = a + b * Math.exp(-1);
        const init = y[0] - ref;
        do i++; while (!(i === fin || (y[i] - ref) * init < 0));
        const tauV = x[i] - x[0];
        if (Math.abs(a + b) < (Math.abs(a) + Math.abs(b)) / 64) return { valeurs: [a, tauV] };
        // a+b*exp(-t/τ)
        const [l0] = expr.lignes;
        const nY = l0.slice(0, l0.indexOf('='));
        const nX = /exp\(-([^/]+)\//.exec(l0)![1];
        const [na, ntau] = expr.noms;
        const nb = na === 'a' ? 'b' : na.replace('a', 'b');
        return {
          valeurs: [a, b, tauV],
          noms: [na, nb, ntau],
          lignes: [`${nY}=${na}+${nb}*exp(-${nX}/${ntau})`, `${nY}(${nX}):=${na}+${nb}*(1-${nX}/${ntau})`],
        };
      }
      case 'radio': {
        const a = Math.abs(minY) > Math.abs(maxY) ? minY : maxY;
        const seuil = Math.abs(a / Math.E);
        let i = 0;
        do i++; while (!(i === fin || Math.abs(y[i]) < seuil));
        if (Math.abs(y[0]) < Math.abs(y[fin])) return null;
        return { valeurs: [a, x[i] - x[0]] };
      }
      case 'gauss': {
        const s = maxY * Math.exp(-0.5);
        let i = posMax;
        do i++; while (!(i >= fin || y[i] < s));
        return { valeurs: [maxY, x[posMax], x[i] - x[posMax]] };
      }
      case 'lorentz': {
        const s = maxY / 2;
        let i = posMax;
        do i++; while (!(i >= fin || y[i] < s));
        const G = 2 * (x[i] - x[posMax]);
        return { valeurs: [(maxY * G * G) / 4, x[posMax], G] };
      }
      case 'doubleExp': {
        const montee = y[fin] > y[0];
        const y0 = montee ? y[fin] : y[0];
        // temps caractéristiques approchés : passage à 20 % et 60 % de la valeur finale
        const passe = (f: number) => {
          let k = 0;
          while (k < fin && Math.abs(y[k]) < f * Math.abs(y0)) k++;
          return x[k] - x[0];
        };
        const t1 = passe(0.2) || (x[fin] - x[0]) / 10;
        let t2 = passe(0.6) || (x[fin] - x[0]) / 3;
        if (Math.abs(t2 - t1) < 1e-12 * Math.abs(t1)) t2 = 2 * t1;
        return { valeurs: [y0, t1, t2] };
      }
    }
  } catch {
    return null;
  }
  return null;
}
