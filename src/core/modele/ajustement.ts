/**
 * Ajustement des paramètres d'un ou plusieurs modèles par moindres carrés.
 * Port de TFgrapheVariab.EffectueModele (modele.pas) : Gauss-Newton avec
 * retour en arrière (défaut de Regressi) ou Levenberg-Marquardt (option),
 * inversion de Choleski de la matrice normale, incertitudes des paramètres.
 *
 * Différence assumée : les dérivées par rapport aux paramètres sont calculées
 * numériquement (différences centrées) au lieu d'être dérivées formellement.
 */
import { student95 } from './student';

export interface ModeleNumerique {
  /** Valeurs expérimentales aux points utilisés */
  y: Float64Array;
  /** Incertitudes sur y aux points (pour le χ²) ; NaN si inconnues */
  uy?: Float64Array;
  /** Calcule les valeurs du modèle aux mêmes points ; renvoie false si le calcul échoue */
  calcule(params: Float64Array, sortie: Float64Array): boolean;
  /** Indices des paramètres dont dépend ce modèle */
  depend: number[];
}

export interface OptionsAjustement {
  levenbergMarquardt?: boolean;
  /** Ajustement pondéré par les incertitudes (χ²) */
  chi2?: boolean;
  maxIterations?: number;
  /** Système différentiel couplé : divergence jugée sur la somme pondérée des écarts */
  systeme?: boolean;
}

export interface ResultatAjustement {
  ok: boolean;
  erreur?: string;
  /** Avertissement non bloquant (arrêt au bout de 32 itérations…) */
  avertissement?: string;
  params: Float64Array;
  incert: Float64Array; // incertitude-type
  incert95: Float64Array; // intervalle de confiance à 95 %
  covariance: number[][];
  /** par modèle */
  sigmaY: number[]; // écart-type données-modèle
  precision: number[]; // écart relatif sqrt(J/Σy²)
  chi2Relatif: number[];
  ddl: number[]; // nombre de points - nombre de paramètres
  iterations: number;
  stable: boolean;
}

export const ERREURS = {
  nombrePetit: 'Modélisation impossible : nombre de valeurs < nombre de paramètres',
  divergence: 'Divergence de la modélisation',
  timeOut: 'Arrêt de la modélisation au bout de 32 itérations',
  domaine: 'Erreur de domaine de définition',
};

const PREC_ABS_J = 0.001;
const PREC_REL = 0.001;
const PREC_ZERO = 1e-7;
const PREC_ABS_CHI2 = 0.1;
const LAMBDA_MIN = 1e-4;
const LAMBDA_MAX = 1e4;

/**
 * @param inverse paramètres manipulés sous la forme 1/p pendant la recherche (p au dénominateur)
 * @param ajuste  faux : calcule seulement l'écart (réglage manuel)
 */
export function ajuster(
  modeles: ModeleNumerique[],
  paramsInit: ArrayLike<number>,
  inverse: boolean[],
  ajuste: boolean,
  opts: OptionsAjustement = {},
): ResultatAjustement {
  const M = modeles.length;
  const P = paramsInit.length;
  const params = Float64Array.from(paramsInit);
  const libres = [...new Set(modeles.flatMap((m) => m.depend))].sort((a, b) => a - b);
  const L = libres.length;
  const res: ResultatAjustement = {
    ok: false, params, incert: new Float64Array(P).fill(NaN), incert95: new Float64Array(P).fill(NaN),
    covariance: [], sigmaY: Array(M).fill(NaN), precision: Array(M).fill(NaN), chi2Relatif: Array(M).fill(NaN),
    ddl: Array(M).fill(0), iterations: 0, stable: false,
  };

  // --- InitCalculJ -----------------------------------------------------------
  const sommeCarreY: number[] = [];
  const nbPoints: number[] = [];
  for (let m = 0; m < M; m++) {
    const y = modeles[m].y;
    let s = 0;
    for (let i = 0; i < y.length; i++) s += y[i] * y[i];
    const nParam = modeles[m].depend.length;
    if (y.length < 3 || y.length < nParam) return { ...res, erreur: ERREURS.nombrePetit };
    nbPoints[m] = Math.max(1, y.length - nParam);
    sommeCarreY[m] = s;
    res.ddl[m] = nbPoints[m];
  }
  const chi2Actif =
    !!opts.chi2 && modeles.every((m) => m.uy && Array.from(m.uy).some((u) => Number.isFinite(u) && u > 0));
  // pondération : deux modèles comptent autant quels que soient leurs ordres de grandeur
  const coeffJ = sommeCarreY.map((s) => (chi2Actif ? 1 : sommeCarreY[0] / s));
  if (!(sommeCarreY[0] > 1e-22 * modeles[0].y.length)) return { ...res, erreur: 'Valeurs toutes nulles : modélisation impossible' };

  const th = modeles.map((m) => new Float64Array(m.y.length));
  const thPlus = modeles.map((m) => new Float64Array(m.y.length));
  const thMoins = modeles.map((m) => new Float64Array(m.y.length));
  const jac = modeles.map((m) => libres.map(() => new Float64Array(m.y.length)));
  const poids = modeles.map((m) => {
    const w = new Float64Array(m.y.length);
    for (let i = 0; i < w.length; i++) {
      const u = m.uy?.[i];
      w[i] = u && Number.isFinite(u) && u > 0 ? 1 / (u * u) : m.y[i] !== 0 ? 1e6 / (m.y[i] * m.y[i]) : 0;
    }
    return w;
  });

  let J = new Float64Array(M);
  let chi2 = new Float64Array(M);
  let Jprec = Float64Array.from(sommeCarreY, (s) => 2 * s);
  let chi2Prec = Float64Array.from(nbPoints, (n) => n * 100);
  const derJ = new Float64Array(L);
  const der2J = libres.map(() => new Float64Array(L));
  let erreurCalcul = false;
  let stable = false;
  let diverge = false;
  let lambda = 0;
  let inc = new Float64Array(L);
  let inv: Float64Array[] = [];

  /** variable de recherche ↔ paramètre */
  const versVar = (k: number) => (inverse[k] ? 1 / params[k] : params[k]);
  const depuisVar = (k: number, v: number) => (params[k] = inverse[k] ? 1 / v : v);

  function calculJ(avecDerivee: boolean) {
    erreurCalcul = false;
    J = new Float64Array(M);
    chi2 = new Float64Array(M);
    derJ.fill(0);
    der2J.forEach((r) => r.fill(0));
    for (let m = 0; m < M; m++) {
      // calcule() laisse NaN au plus un point hors du domaine de définition, ignoré (PosErreurModele)
      if (!modeles[m].calcule(params, th[m])) {
        erreurCalcul = true;
        continue;
      }
      if (avecDerivee) {
        for (let a = 0; a < L; a++) {
          const k = libres[a];
          const dep = modeles[m].depend.includes(k);
          const col = jac[m][a];
          if (!dep) {
            col.fill(0);
            continue;
          }
          const v0 = versVar(k);
          const h = (Math.abs(v0) > 1e-300 ? Math.abs(v0) : 1) * 1e-6;
          depuisVar(k, v0 + h);
          const okP = modeles[m].calcule(params, thPlus[m]);
          depuisVar(k, v0 - h);
          const okM = modeles[m].calcule(params, thMoins[m]);
          depuisVar(k, v0);
          if (!okP || !okM) {
            erreurCalcul = true;
            col.fill(0);
            continue;
          }
          for (let i = 0; i < col.length; i++) {
            if (!Number.isFinite(th[m][i])) {
              col[i] = 0;
              continue;
            }
            col[i] = (thPlus[m][i] - thMoins[m][i]) / (2 * h);
            if (!Number.isFinite(col[i])) erreurCalcul = true;
          }
        }
      }
    }
    if (erreurCalcul) return;
    for (let m = 0; m < M; m++) {
      const y = modeles[m].y;
      for (let i = 0; i < y.length; i++) {
        if (!Number.isFinite(th[m][i])) continue;
        const ecart = th[m][i] - y[i];
        J[m] += ecart * ecart;
        let c = coeffJ[m];
        if (chi2Actif) {
          c = poids[m][i];
          chi2[m] += c * ecart * ecart;
        }
        if (avecDerivee) {
          for (let a = 0; a < L; a++) {
            const da = jac[m][a][i];
            derJ[a] += c * ecart * da;
            for (let b = 0; b <= a; b++) der2J[a][b] += c * jac[m][b][i] * da;
          }
        }
      }
    }
    for (let a = 0; a < L; a++) for (let b = 0; b < a; b++) der2J[b][a] = der2J[a][b];
    stable = true;
    diverge = false;
    for (let m = 0; m < M; m++) {
      res.precision[m] = Math.sqrt(J[m] / sommeCarreY[m]);
      if (chi2Actif) {
        res.chi2Relatif[m] = chi2[m] / nbPoints[m];
        const d = chi2[m] - chi2Prec[m];
        stable &&= Math.abs(d) < nbPoints[m] * PREC_REL || chi2[m] < nbPoints[m] * PREC_ABS_CHI2;
        diverge ||= d > chi2[m] * PREC_ZERO;
      } else {
        res.sigmaY[m] = Math.sqrt(J[m] / nbPoints[m]);
        const d = J[m] - Jprec[m];
        diverge ||= d > J[m] * PREC_ZERO;
        stable &&= Math.abs(d) < Jprec[m] * PREC_REL || res.precision[m] < PREC_ABS_J;
      }
    }
    // Modèles à paramètres communs (systèmes différentiels couplés) : le pas fait baisser la somme
    // pondérée, l'écart d'un des modèles peut augmenter un moment sans que ce soit une divergence.
    if (M > 1 && opts.systeme) {
      let somme = 0, delta = 0;
      for (let m = 0; m < M; m++) {
        const [v, prec] = chi2Actif ? [chi2[m], chi2Prec[m]] : [J[m] * coeffJ[m], Jprec[m] * coeffJ[m]];
        somme += v;
        delta += v - prec;
      }
      diverge = delta > somme * PREC_ZERO;
    }
  }

  /** Port de calculPrecision : Choleski de der2J·(1+λ), incertitudes, incréments. */
  function calculPrecision() {
    const U = libres.map(() => new Float64Array(L));
    const nul = new Array(L).fill(false);
    for (let i = 0; i < L; i++) {
      let v = der2J[i][i] * (1 + lambda);
      for (let k = 0; k < i; k++) v -= U[k][i] * U[k][i];
      if (!(v > 0) || nul[i]) {
        nul[i] = true;
        for (let l = 0; l < L; l++) U[i][l] = U[l][i] = 0;
        continue;
      }
      U[i][i] = Math.sqrt(v);
      for (let l = i + 1; l < L; l++) {
        let w = der2J[l][i];
        for (let k = 0; k < i; k++) w -= U[k][i] * U[k][l];
        U[i][l] = w / U[i][i];
      }
    }
    inv = libres.map(() => new Float64Array(L));
    for (let l = 0; l < L; l++) {
      const Y = new Float64Array(L);
      for (let i = 0; i < L; i++) {
        if (U[i][i] === 0) continue;
        let v = i === l ? 1 : 0;
        for (let k = 0; k < i; k++) v -= U[k][i] * Y[k];
        Y[i] = v / U[i][i];
      }
      for (let i = L - 1; i >= 0; i--) {
        let v = Y[i];
        for (let k = i + 1; k < L; k++) v -= U[i][k] * inv[l][k];
        inv[l][i] = U[i][i] === 0 ? 0 : v / U[i][i];
      }
    }
    inc = new Float64Array(L);
    for (let i = 0; i < L; i++) {
      for (let l = 0; l < L; l++) inc[i] -= inv[l][i] * derJ[l];
      if (!Number.isFinite(inc[i])) inc[i] = 0;
    }
  }

  function incertitudes() {
    for (let a = 0; a < L; a++) {
      const k = libres[a];
      let sigmaLoc = 0, coeff = 0, N = 0;
      for (let m = 0; m < M; m++) {
        if (!modeles[m].depend.includes(k)) continue;
        if (!chi2Actif) {
          sigmaLoc += (res.sigmaY[m] * coeffJ[m]) ** 2 * nbPoints[m];
          coeff += nbPoints[m] * coeffJ[m];
        }
        N += nbPoints[m];
      }
      sigmaLoc = chi2Actif ? 1 : Math.sqrt(sigmaLoc / coeff);
      let u = Math.sqrt(inv[a][a]) * sigmaLoc;
      if (inverse[k]) u *= params[k] * params[k]; // incertitude sur 1/p → sur p
      res.incert[k] = Number.isFinite(u) ? u : NaN;
      res.incert95[k] = res.incert[k] * student95(N);
    }
    res.covariance = libres.map((_, a) => libres.map((_, b) => (chi2Actif ? inv[a][b] : 0)));
  }

  function appliquer(signe: number, mu = 1) {
    for (let a = 0; a < L; a++) depuisVar(libres[a], versVar(libres[a]) + signe * mu * inc[a]);
  }

  // --- EffectueModele -------------------------------------------------------
  calculJ(ajuste);
  if (erreurCalcul) return { ...res, erreur: ERREURS.domaine };
  if (!ajuste) {
    res.ok = true;
    return res;
  }
  let sauve = Float64Array.from(params);
  const maxIt = opts.maxIterations ?? 32;
  let i1 = 0;

  if (opts.levenbergMarquardt) {
    lambda = 1e-3;
    do {
      i1++;
      Jprec = Float64Array.from(J);
      chi2Prec = Float64Array.from(chi2);
      calculPrecision();
      appliquer(+1);
      calculJ(true);
      if (diverge || erreurCalcul) {
        appliquer(-1);
        if (lambda < LAMBDA_MAX) lambda *= 10;
        else break;
        calculJ(true);
        stable = false;
        i1++;
      } else if (lambda > LAMBDA_MIN) lambda /= 10;
    } while (i1 <= maxIt && !stable);
    if (diverge) {
      params.set(sauve);
      if (!stable) {
        calculJ(true);
        return { ...res, erreur: ERREURS.divergence };
      }
    }
  } else {
    lambda = 0;
    do {
      i1++;
      Jprec = Float64Array.from(J);
      chi2Prec = Float64Array.from(chi2);
      calculPrecision();
      appliquer(+1);
      calculJ(true);
      let mu = 1, i2 = 0;
      while ((diverge || erreurCalcul) && i2 < 6) {
        i2++;
        mu /= 2;
        appliquer(-1, mu);
        calculJ(false);
      }
      if (diverge && (stable || i1 <= 1)) {
        params.set(sauve);
        calculJ(!stable);
        diverge = false;
        stable = true;
        i2 = 0;
      }
      if (erreurCalcul || diverge) {
        params.set(sauve);
        calculJ(true);
        return { ...res, erreur: erreurCalcul ? ERREURS.domaine : ERREURS.divergence };
      }
      sauve = Float64Array.from(params);
      if (i2 > 0 && !stable) {
        i1++;
        calculJ(true);
      }
    } while (i1 <= maxIt && !stable);
  }
  // matrice normale au point final
  const stableFin = stable;
  calculJ(true);
  lambda = 0;
  calculPrecision();
  incertitudes();
  res.iterations = i1;
  res.stable = stableFin;
  if (i1 > maxIt) res.avertissement = ERREURS.timeOut;
  res.ok = true;
  return res;
}
