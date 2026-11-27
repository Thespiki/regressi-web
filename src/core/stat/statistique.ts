/**
 * Statistique d'une série (statcalc.pas, TcalculStatistique) : paramètres de position
 * et de dispersion, histogramme par classes (automatique, nombre ou amplitude imposés,
 * effectifs ou fréquences donnés).
 */
import { student95, student99 } from '../modele/student';

export type ModeClasses = 'auto' | 'nombre' | 'amplitude' | 'effectif' | 'frequence';

export const MAX_HISTO = 256;
export const MAX_NBRE_CLASSE = 32;

export interface OptionsStat {
  mode: ModeClasses;
  nbreClasse?: number;
  /** amplitude et début des classes (mode « amplitude ») */
  ecart?: number;
  debut?: number;
  cible?: number;
  ecartTypeCible?: number;
}

export interface ResultatStat {
  ok: boolean;
  erreur?: string;
  mode: ModeClasses;
  /** données triées */
  donnees: number[];
  effectif: number[];
  nbre: number;
  ntotal: number;
  min: number;
  max: number;
  moyenne: number;
  mediane: number;
  sigma: number;
  sigmaMoyenne: number;
  t95: number;
  t99: number;
  ecartMoyen: number;
  zscore: number;
  cible: number;
  dataInteger: boolean;
  /** histogramme : classe i entre bornes[i-1] et bornes[i] (classes 1..MAX_HISTO) */
  bornes: number[];
  effectifs: number[];
  moyennesClasses: number[];
  pourCent: number[];
  nbreClasse: number;
  ecartDist: number;
  debutDist: number;
  maxDist: number;
}

const dix = (k: number) => Math.pow(10, k);

export function calculStatistique(valeurs: ArrayLike<number>, opts: OptionsStat, effectifsDonnes?: ArrayLike<number>): ResultatStat {
  const paires: [number, number][] = [];
  for (let i = 0; i < valeurs.length; i++) {
    const v = valeurs[i];
    const e = effectifsDonnes ? effectifsDonnes[i] : 1;
    if (Number.isFinite(v) && Number.isFinite(e)) paires.push([v, e]);
  }
  paires.sort((a, b) => a[0] - b[0]);
  const donnees = paires.map((p) => p[0]);
  const effectif = paires.map((p) => p[1]);
  const N = donnees.length;
  const r: ResultatStat = {
    ok: N > 2, mode: opts.mode, donnees, effectif, nbre: N, ntotal: N,
    min: donnees[0], max: donnees[N - 1], moyenne: 0, mediane: donnees[0], sigma: 0, sigmaMoyenne: 0,
    t95: NaN, t99: NaN, ecartMoyen: NaN, zscore: NaN, cible: opts.cible ?? NaN, dataInteger: false,
    bornes: [], effectifs: [], moyennesClasses: [], pourCent: [], nbreClasse: 0, ecartDist: NaN, debutDist: NaN, maxDist: 0,
  };
  if (!r.ok) return r;
  let mode = opts.mode;
  if (mode === 'nombre' && (opts.nbreClasse ?? 0) > MAX_NBRE_CLASSE) mode = 'auto';
  if (mode === 'effectif') {
    // TestEffectif : effectifs entiers, valeurs distinctes
    const entiers = effectif.every((e) => Math.abs(e - Math.round(e)) < 1e-9);
    const distinctes = donnees.every((v, i) => i === 0 || v !== donnees[i - 1]);
    if (!entiers || !distinctes) mode = 'frequence';
  }
  if (mode === 'frequence') {
    const total = effectif.reduce((a, b) => a + b, 0);
    if (!(Math.abs(total - 1) < 0.01 || Math.abs(total - 100) < 1)) {
      return { ...r, ok: false, erreur: 'Les fréquences doivent avoir pour somme 1 ou 100 %' };
    }
  }
  r.mode = mode;
  const taille = Math.max(MAX_HISTO, N) + 1;
  r.bornes = new Array(taille).fill(0);
  r.effectifs = new Array(taille).fill(0);
  r.moyennesClasses = new Array(taille).fill(0);
  r.pourCent = new Array(taille).fill(0);

  if (mode === 'effectif') {
    // CalculStatEffectif + CalculDistEffectif
    let s = 0, s2 = 0, nt = 0;
    for (let i = 0; i < N; i++) {
      nt += Math.round(effectif[i]);
      s += effectif[i] * donnees[i];
      s2 += effectif[i] * donnees[i] ** 2;
      r.effectifs[i] = effectif[i];
      r.bornes[i] = donnees[i];
      r.moyennesClasses[i] = donnees[i];
      if (effectif[i] > r.maxDist) r.maxDist = Math.ceil(effectif[i]);
    }
    r.ntotal = nt;
    for (let i = 0; i < N; i++) r.pourCent[i] = (100 * effectif[i]) / nt;
    const milieu = Math.trunc(nt / 2);
    let i = 0, n = 0;
    for (;;) {
      n += Math.round(effectif[i]);
      if (n >= milieu) {
        r.mediane = donnees[i];
        break;
      }
      i++;
    }
    r.sigma = Math.sqrt((s2 - (s * s) / nt) / (nt - 1));
    r.sigmaMoyenne = r.sigma / Math.sqrt(nt);
    r.moyenne = s / nt;
    r.t99 = (r.sigma * student99(nt - 1)) / Math.sqrt(nt);
    r.t95 = (r.sigma * student95(nt - 1)) / Math.sqrt(nt);
    r.nbreClasse = N;
    r.ecartDist = (r.max - r.min) / (N - 1);
    r.debutDist = donnees[0];
    return r;
  }
  if (mode === 'frequence') {
    // CalculStatFrequence + CalculDistFrequence
    let s = 0, s2 = 0;
    for (let i = 0; i < N; i++) {
      s += effectif[i] * donnees[i];
      s2 += effectif[i] * donnees[i] ** 2;
    }
    const total = effectif.reduce((a, b) => a + b, 0);
    r.ntotal = 1;
    if (Math.abs(total - 100) < 1) {
      s /= 100;
      s2 /= 100;
      r.ntotal = 100;
    }
    r.moyenne = s;
    r.sigma = Math.sqrt(s2 - s * s);
    r.sigmaMoyenne = r.sigma / Math.sqrt(N);
    r.t99 = 3 * r.sigma;
    r.t95 = 2 * r.sigma;
    r.mediane = r.moyenne;
    r.nbreClasse = N;
    r.ecartDist = (r.max - r.min) / (N - 1);
    r.debutDist = donnees[0];
    for (let i = 0; i < N; i++) {
      r.effectifs[i] = effectif[i];
      r.bornes[i] = donnees[i];
      r.moyennesClasses[i] = donnees[i];
      if (effectif[i] > r.maxDist) r.maxDist = effectif[i];
      r.pourCent[i] = (100 * effectif[i]) / r.ntotal;
    }
    return r;
  }

  // CalculStat
  r.dataInteger = donnees.every((v) => Math.abs(v - Math.round(v)) < 1e-9);
  const milieu = Math.trunc(N / 2);
  r.mediane = N % 2 === 1 ? donnees[milieu] : (donnees[milieu] + donnees[milieu - 1]) / 2;
  let s = 0, s2 = 0;
  for (const v of donnees) {
    s += v;
    s2 += v * v;
  }
  r.sigma = Math.sqrt((s2 - (s * s) / N) / (N - 1));
  r.sigmaMoyenne = r.sigma / Math.sqrt(N);
  r.moyenne = s / N;
  r.t99 = (r.sigma * student99(N - 1)) / Math.sqrt(N);
  r.t95 = (r.sigma * student95(N - 1)) / Math.sqrt(N);
  r.ecartMoyen = donnees.reduce((a, v) => a + Math.abs(v - r.moyenne), 0) / N;
  if (Number.isFinite(r.cible)) {
    r.zscore = Math.abs(r.cible - r.moyenne) / Math.sqrt((opts.ecartTypeCible ?? 0) ** 2 + r.sigmaMoyenne ** 2);
  }

  // CalculDist
  let ecart: number;
  let debut: number;
  const arrondi = (e: number) => {
    const k = Math.floor(Math.log10(Math.abs(e)));
    return e * dix(k) < 4 ? dix(2 - k) : dix(1 - k);
  };
  if (mode === 'nombre') {
    let nc = opts.nbreClasse ?? 0;
    if (nc < 2) nc = MAX_NBRE_CLASSE / 2;
    if (nc > MAX_NBRE_CLASSE) nc = MAX_NBRE_CLASSE;
    r.nbreClasse = nc;
    ecart = (r.max - r.min) / (nc - 1);
    const C = arrondi(ecart);
    ecart = Math.floor(ecart * C) / C;
    const M = Math.round(r.min * C) / C;
    debut = M - ecart / nc / 2;
  } else if (mode === 'amplitude' && opts.ecart && opts.ecart > 0) {
    ecart = opts.ecart;
    debut = opts.debut !== undefined && Number.isFinite(opts.debut) ? opts.debut : Math.floor(r.min / ecart) * ecart;
  } else {
    ecart = r.sigma / 2;
    if (ecart > 2) ecart = Math.trunc(ecart);
    const C = arrondi(ecart);
    ecart = Math.floor(ecart * C) / C;
    const M = Math.round(r.moyenne * C) / C;
    debut = M - ecart / 2 - ecart * (MAX_HISTO / 2);
    if (ecart >= 2) debut = Math.round(debut);
  }
  if (!(ecart > 0)) {
    // toutes les valeurs égales
    ecart = Math.abs(r.moyenne) > 0 ? Math.abs(r.moyenne) / 10 : 1;
    debut = r.moyenne - ecart / 2 - ecart * (MAX_HISTO / 2);
  }
  if (r.dataInteger) debut = Math.ceil(debut) - 0.5;
  r.ecartDist = ecart;
  r.debutDist = debut;
  for (let i = 0; i <= MAX_HISTO; i++) r.bornes[i] = debut + ecart * i;
  let i = 0;
  for (const v of donnees) {
    let trouve = v <= r.bornes[i];
    while (i < MAX_HISTO && !trouve) {
      i++;
      trouve = v <= r.bornes[i];
    }
    if (trouve) {
      r.effectifs[i]++;
      r.moyennesClasses[i] += v;
    }
  }
  if (mode !== 'nombre') {
    let a = 0;
    while (a < MAX_HISTO && r.effectifs[a] === 0) a++;
    let b = MAX_HISTO;
    while (b > 0 && r.effectifs[b] === 0) b--;
    r.nbreClasse = Math.max(3, b - a + 1);
  }
  r.maxDist = 0;
  r.pourCent[0] = (100 * r.effectifs[0]) / r.ntotal;
  for (let k = 1; k <= MAX_HISTO; k++) {
    r.moyennesClasses[k] = r.effectifs[k] > 0 ? r.moyennesClasses[k] / r.effectifs[k] : (r.bornes[k - 1] + r.bornes[k]) / 2;
    if (r.effectifs[k] > r.maxDist) r.maxDist = Math.round(r.effectifs[k]);
    r.pourCent[k] = (100 * r.effectifs[k]) / r.ntotal;
  }
  if (r.maxDist < 0.2 * N && mode !== 'amplitude') r.maxDist = Math.ceil(0.2 * N);
  return r;
}

/** Première et dernière classe non vides (1..MAX_HISTO) */
export function classesOccupees(r: ResultatStat): [number, number] {
  let a = 1;
  while (a < MAX_HISTO && r.effectifs[a] === 0) a++;
  let b = MAX_HISTO;
  while (b > a && r.effectifs[b] === 0) b--;
  return [a, b];
}
