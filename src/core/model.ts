/**
 * Modèle de données d'un document Regressi.
 * Correspond aux structures de `compile.pas` / `regutil.pas`.
 */
import type { Rw3Section } from './rw3/sections';

/** TgenreCalcul (compile.pas) — l'ordre des valeurs est celui du fichier .rw3 */
export enum GenreCalcul {
  experimentale = 0, fonction, derivee, deriveeSeconde, lissageCentre, freqInst,
  phaseContinue, equation, diff1, diff2, filtrage, definitionFiltre, retardCorr,
  enveloppe, harmonique, correlation, integrale, aAffecter, forward, texte,
  euler, decalage, pythonVar, pythonConst, lissageGlissant, rmsInst,
}

/** TnombreFormat */
export enum NombreFormat {
  fDefaut = 0, fExponent, fFixed, fLongueDuree, fDateTime, fDate, fTime, fDegreMinute, fBinary, fHexa,
}

/** TmodeAcquisition / NomModeAcq */
export const NOM_MODE_ACQ = [
  'CLAVIER', 'FICHIER', 'EXTERNE', 'PRESSE-PAPIER', 'RS232', 'SIMULATION', 'VIDEO', 'SON',
  'CHRONOPHOTO', 'COURBES', 'ARDUINO', 'OSCILLOARDUINO',
] as const;

/** TgenreMecanique */
export enum GenreMecanique { position = 0, vitesse, acceleration, initial }

export interface Grandeur {
  nom: string;
  unite: string;
  genreC: GenreCalcul;
  format: NombreFormat;
  precision: number;
  /** « Signification » (commentaire) */
  signif: string;
  /** Expression de l'incertitude de type A / B */
  incertA: string;
  incertB: string;
  affSignif: boolean;
  largeur?: number;
  uniteGraphe: string;
  meca: GenreMecanique;
  nomVarPosition: string;
}

export function newGrandeur(nom: string, genreC = GenreCalcul.experimentale): Grandeur {
  return {
    nom, unite: '', genreC, format: NombreFormat.fDefaut, precision: 6, signif: '',
    incertA: '', incertB: '', affSignif: false, uniteGraphe: '', meca: GenreMecanique.position,
    nomVarPosition: '',
  };
}

export interface Parametre { nom: string; unite: string }
export interface ParametreGlb { nom: string; valeur: number }
export interface ConstTexte { nom: string; signif: string }

export interface StatPage {
  donnees: number[];
  /** OPTSTAT : classe, écart, début, cible, nombre de classes (null = auto) */
  options: number[] | null;
}

export interface Repere { valeur: number; texte: string }

export interface Page {
  commentaire: string;
  nmes: number;
  /** Valeurs des variables expérimentales, une colonne par variable (dans l'ordre de `variablesExp`) */
  valeurs: Float64Array[];
  valeursPython: Float64Array[];
  texteVar: string[][];
  incertVar: Float64Array[] | null;
  constValeurs: number[];
  constIncert: number[];
  pyConstValeurs: number[];
  texteConst: string[];
  active: boolean;
  experimentale: boolean;
  stat: StatPage | null;
  modelePage: string[];
  bornesFFT: [number, number] | null;
  paramValeurs: number[];
  paramIncert: number[];
  paramStdev: number[];
  debut: number[];
  fin: number[];
  bitmap: string;
  indicateur: number | null;
  equivalences: string[];
  reperes: Repere[];
  /** Sous-sections non reconnues, réécrites telles quelles */
  autres: Rw3Section[];
}

export function newPage(nbVarExp: number, nmes = 0): Page {
  return {
    commentaire: '', nmes,
    valeurs: Array.from({ length: nbVarExp }, () => new Float64Array(nmes).fill(NaN)),
    valeursPython: [], texteVar: [], incertVar: null,
    constValeurs: [], constIncert: [], pyConstValeurs: [], texteConst: [],
    active: true, experimentale: true, stat: null, modelePage: [], bornesFFT: null,
    paramValeurs: [], paramIncert: [], paramStdev: [], debut: [], fin: [],
    bitmap: '', indicateur: null, equivalences: [], reperes: [], autres: [],
  };
}

export interface RegressiDoc {
  enTete: string;
  /** Toutes les variables (expérimentales et calculées), dans l'ordre du fichier */
  variables: Grandeur[];
  /** Constantes (expérimentales et calculées) */
  constantes: Grandeur[];
  constTexte: ConstTexte[];
  parametres: Parametre[];
  parametresGlb: ParametreGlb[];
  grandeurTri: string;
  dosage: [number, number] | null;
  panelConst: string[];
  angleEnDegre: boolean;
  fftPeriodique: boolean;
  uniteSI: boolean;
  ellipse: boolean;
  chi2: boolean;
  triData: boolean;
  logBox: boolean | null;
  pagesIndep: boolean | null;
  memoGrandeurs: string[];
  memoPython: string[] | null;
  modelisation: string[];
  modeleGlb: string[] | null;
  acquisition: { mode: string; exe: string; autres: string[] };
  /** Configuration des fenêtres (GRAPHE VAR, FOURIER…) : interprétée par chaque fenêtre */
  fenetres: Rw3Section[];
  /** Sections de 1er niveau non reconnues, conservées */
  autres: Rw3Section[];
  pages: Page[];
}

export function newDoc(): RegressiDoc {
  return {
    enTete: 'EVARISTE REGRESSI WINDOWS 1.0',
    variables: [], constantes: [], constTexte: [], parametres: [], parametresGlb: [],
    grandeurTri: '', dosage: null, panelConst: [],
    angleEnDegre: false, fftPeriodique: true, uniteSI: false, ellipse: false, chi2: false,
    triData: false, logBox: null, pagesIndep: null,
    memoGrandeurs: [], memoPython: null, modelisation: [], modeleGlb: null,
    acquisition: { mode: 'CLAVIER', exe: '', autres: [] },
    fenetres: [], autres: [], pages: [],
  };
}

/** Variables dont les valeurs sont stockées dans le fichier (VALEUR VAR). */
export function variablesExp(doc: RegressiDoc): Grandeur[] {
  return doc.variables.filter((v) => v.genreC === GenreCalcul.experimentale);
}
export function variablesTexte(doc: RegressiDoc): Grandeur[] {
  return doc.variables.filter((v) => v.genreC === GenreCalcul.texte);
}
export function variablesPython(doc: RegressiDoc): Grandeur[] {
  return doc.variables.filter((v) => v.genreC === GenreCalcul.pythonVar);
}
export function constantesExp(doc: RegressiDoc): Grandeur[] {
  return doc.constantes.filter((v) => v.genreC === GenreCalcul.experimentale);
}
export function constantesPython(doc: RegressiDoc): Grandeur[] {
  return doc.constantes.filter((v) => v.genreC === GenreCalcul.pythonConst);
}
