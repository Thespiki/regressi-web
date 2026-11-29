/**
 * Tableaux de valeurs en texte (regdde.pas) : presse-papiers, fichiers .txt / .csv,
 * exportations tableur, Python et LaTeX.
 */
import { newDoc, newGrandeur, newPage, variablesExp, type RegressiDoc } from '../model';
import type { Workspace } from '../calc/workspace';
import { isCaracGrandeur, isLettre } from '../calc/compiler';

export interface Tableau {
  noms: string[];
  unites: string[];
  colonnes: number[][];
}

/** Nombre écrit avec un point ou une virgule décimale ; vide ou illisible → NaN */
export function lireValeur(s: string, virguleDecimale: boolean): number {
  let t = s.trim().replace(/^"(.*)"$/, '$1').replace(/ /g, '').replace(/ /g, '');
  if (t === '') return NaN;
  if (virguleDecimale) t = t.replace(',', '.');
  if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(t)) return NaN;
  return Number(t);
}


/** Nom de grandeur valide pour Regressi (lettre puis lettres, chiffres, _) */
export function nomValide(brut: string, k: number, pris: Set<string>): string {
  let s = brut.trim().replace(/^"(.*)"$/, '$1').trim();
  s = s.replace(/[\s.-]+/g, '_').replace(/_+$/, '');
  s = [...s].filter((c) => isCaracGrandeur(c) || c === '_' || c === "'").join('');
  if (!s || !isLettre(s[0])) s = s ? 'X' + s : 'X' + (k + 1);
  let n = s, i = 2;
  while (pris.has(n)) n = s + i++;
  pris.add(n);
  return n;
}

/** « t (s) », « t/s », « t [s] » → nom et unité */
function separerUnite(s: string): [string, string] {
  const t = s.trim().replace(/^"(.*)"$/, '$1').trim();
  let m = /^(.*?)\s*[([]\s*([^)\]]*)\s*[)\]]$/.exec(t);
  // « Vr= c.z (km/s) » : le nom est avant le signe égal
  if (m && m[1]) return [m[1].split('=')[0], m[2]];
  if (t.includes('=')) return [t.split('=')[0], ''];
  m = /^([^/]+)\/\s*(.+)$/.exec(t);
  if (m) return [m[1].trim(), m[2].trim()];
  return [t, ''];
}

/** Texte d'un fichier : UTF-16 (BOM ou un octet nul sur deux), UTF-8, sinon Windows-1252 */
export function decoderTexte(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  const n = Math.min(bytes.length, 400) & ~1;
  let pairs = 0, impairs = 0;
  for (let i = 0; i < n; i += 2) {
    if (bytes[i] === 0) pairs++;
    if (bytes[i + 1] === 0) impairs++;
  }
  if (n >= 4 && impairs > n / 4 && pairs === 0) return new TextDecoder('utf-16le').decode(bytes);
  if (n >= 4 && pairs > n / 4 && impairs === 0) return new TextDecoder('utf-16be').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

/** Découpe une ligne en respectant les guillemets (« "17,35" » reste une seule cellule) */
function decouper(l: string, sep: string): string[] {
  const res: string[] = [];
  let cell = '', guillemets = false;
  for (let i = 0; i < l.length; i++) {
    const c = l[i];
    if (guillemets) {
      if (c !== '"') cell += c;
      else if (l[i + 1] === '"') { cell += '"'; i++; }
      else guillemets = false;
    } else if (c === '"' && cell.trim() === '') { cell = ''; guillemets = true; }
    else if (c === sep) { res.push(cell); cell = ''; }
    else cell += c;
  }
  res.push(cell);
  return res;
}

const RE_DATE = /^(\d{1,4})[-/.](\d{1,2})[-/.](\d{1,4})(?:[ T]+(\d{1,2}):(\d{2})(?::(\d{2}(?:[.,]\d+)?))?)?$/;
const RE_HEURE = /^(\d{1,2}):(\d{2})(?::(\d{2}(?:[.,]\d+)?))?$/;

/** Date et/ou heure (« 12-01-2016 15:49:00 », « 2016-01-12 », « 15:49:00 ») en secondes, sinon NaN */
export function lireDateHeure(s: string): number {
  const t = s.trim().replace(/^"(.*)"$/, '$1').trim();
  const sec = (x: string | undefined) => Number((x ?? '0').replace(',', '.'));
  let m = RE_HEURE.exec(t);
  if (m) return Number(m[1]) * 3600 + Number(m[2]) * 60 + sec(m[3]);
  m = RE_DATE.exec(t);
  if (!m) return NaN;
  // jour/mois/année (usage français) ou année-mois-jour
  const [a, mo, j] = m[1].length === 4 ? [m[1], m[2], m[3]] : [m[3], m[2], m[1]];
  let an = Number(a);
  if (a.length <= 2) an += an < 70 ? 2000 : 1900;
  if (Number(mo) < 1 || Number(mo) > 12 || Number(j) < 1 || Number(j) > 31) return NaN;
  return Date.UTC(an, Number(mo) - 1, Number(j), Number(m[4] ?? 0), Number(m[5] ?? 0)) / 1000 + sec(m[6]);
}

/**
 * Lit un tableau : séparateur tabulation, point-virgule, virgule (cellules entre guillemets
 * permises) ou espaces ; en-tête facultatif. Les valeurs sont le plus grand bloc de lignes
 * numériques : description de l'appareil avant, remarques après, sont ignorées. Une colonne de
 * dates / heures devient une durée en secondes depuis la première ligne. En-tête facultatif
 * (noms, puis unités éventuelles) ; les lignes de valeurs commencent à la première ligne numérique.
 */
export function lireTableau(texte: string, transpose = false): Tableau {
  const lignes = texte.replace(/^﻿/, '').split(/\r\n|\r|\n/);
  while (lignes.length && lignes[lignes.length - 1].trim() === '') lignes.pop();
  const virgule = true; // les cellules sont découpées : une virgule restante est décimale
  const vide = (x: string) => x.trim() === '' || x.trim() === '""';
  const valeur = (x: string) => {
    const v = lireValeur(x, virgule);
    return Number.isFinite(v) ? v : lireDateHeure(x);
  };
  const numerique = (c: string[]) => c.some((x) => !vide(x)) && c.every((x) => vide(x) || Number.isFinite(valeur(x)));
  const largeur = (c: string[]) => {
    let k = c.length;
    while (k > 0 && vide(c[k - 1])) k--;
    return k;
  };
  const decouperTout = (sep: string | RegExp, max = lignes.length) => {
    let c = lignes.slice(0, max).map((l) => (sep instanceof RegExp ? l.trim().split(sep) : decouper(l, sep)));
    // « 0,04 0,125 » coupé aux virgules : « 04 0 » n'est pas un nombre (espaces entre colonnes)
    if (sep === ',') c = c.map((x) => x.map((y) => (/\d\s+\d/.test(y.trim()) && !Number.isFinite(lireDateHeure(y)) ? '?' + y : y)));
    if (transpose) {
      const n = Math.max(...c.map((x) => x.length));
      c = Array.from({ length: n }, (_, j) => c.map((x) => x[j] ?? ''));
    }
    return c;
  };
  // Séparateur : celui qui donne le plus grand bloc de valeurs (lignes × colonnes) ;
  // les lignes de description de l'appareil, avant, ne comptent pas.
  // Choisi sur les 3000 premières lignes (gros fichiers d'acquisition).
  const echantillon = transpose ? lignes.length : Math.min(lignes.length, 3000);
  let meilleur = { score: 0, sep: '\t' as string | RegExp, debut: -1 };
  for (const sep of ['\t', ';', ',', /\s+/]) {
    if (typeof sep === 'string' && !lignes.slice(0, echantillon).some((l) => l.includes(sep))) continue;
    const cellules = decouperTout(sep, echantillon);
    for (let i = 0; i < cellules.length; ) {
      if (!numerique(cellules[i])) { i++; continue; }
      let j = i, n = 0;
      while (j < cellules.length && numerique(cellules[j])) n = Math.max(n, largeur(cellules[j++]));
      if ((j - i) * n > meilleur.score) meilleur = { score: (j - i) * n, sep, debut: i };
      i = j;
    }
  }
  const d = meilleur.debut;
  if (d < 0) return { noms: [], unites: [], colonnes: [] };
  const cellules = decouperTout(meilleur.sep);
  // Lignes de valeurs, lues une seule fois : jusqu'à la première ligne vide, lignes non numériques sautées
  const dates = new Set<number>();
  const rangs: number[][] = [];
  let nCol = 0, enTete = true;
  for (let i = d; i < cellules.length; i++) {
    const c = cellules[i];
    if (c.every(vide)) break; // ligne vide : fin des valeurs (constantes ensuite)
    const v: number[] = [];
    let ok = true;
    for (let j = 0; j < c.length && ok; j++) {
      const x = c[j];
      if (vide(x)) { v.push(NaN); continue; }
      let z = lireValeur(x, virgule);
      if (!Number.isFinite(z)) {
        z = lireDateHeure(x);
        if (Number.isFinite(z)) dates.add(j);
        else ok = false;
      }
      v.push(z);
    }
    if (!ok) { enTete = false; continue; }
    if (enTete) nCol = Math.max(nCol, largeur(c));
    rangs.push(v);
  }
  // En-tête : lignes non vides juste avant les valeurs (après la dernière ligne vide)
  let e = d;
  while (e > 0 && cellules[e - 1].some((x) => !vide(x))) e--;
  const entete = cellules.slice(e, d);
  let noms: string[] = [];
  let unites: string[] = [];
  if (entete.length >= 2 && entete[entete.length - 2].filter((x) => !vide(x)).length >= Math.min(2, nCol)) {
    noms = entete[entete.length - 2];
    unites = entete[entete.length - 1];
    // une seule ligne de noms si la dernière ressemble à des noms avec unités intégrées
    if (unites.some((u) => /\S\s*[([].*[)\]]\s*$/.test(u))) {
      noms = unites;
      unites = [];
    }
  } else if (entete.length >= 1) noms = entete[entete.length - 1];
  const pris = new Set<string>();
  const res: Tableau = { noms: [], unites: [], colonnes: [] };
  for (let j = 0; j < nCol; j++) {
    const [n, u] = separerUnite(noms[j] ?? '');
    res.noms.push(nomValide(n, j, pris));
    res.unites.push((unites[j] ?? '').trim().replace(/^"(.*)"$/, '$1') || u);
    res.colonnes.push([]);
  }
  for (const v of rangs) for (let j = 0; j < nCol; j++) res.colonnes[j].push(v[j] ?? NaN);
  // dates / heures : durée en secondes depuis la première ligne
  for (const j of dates) {
    const t0 = res.colonnes[j].find((v) => Number.isFinite(v)) ?? 0;
    res.colonnes[j] = res.colonnes[j].map((v) => v - t0);
    res.unites[j] = 's';
  }
  return res;
}

/** Nouveau document à partir d'un tableau (Fichier > Nouveau > Presse-papiers, ouverture .txt/.csv) */
export function documentDepuisTableau(t: Tableau): RegressiDoc {
  if (t.noms.length === 0) throw new Error('Aucune valeur numérique trouvée');
  const doc = newDoc();
  doc.variables = t.noms.map((nom, j) => ({ ...newGrandeur(nom), unite: t.unites[j] ?? '' }));
  const n = Math.max(...t.colonnes.map((c) => c.length));
  const p = newPage(t.noms.length, n);
  t.colonnes.forEach((c, j) => p.valeurs[j].set(c));
  doc.pages = [p];
  doc.fenetres = [];
  doc.acquisition = { mode: 'CLAVIER', exe: '', autres: [] };
  return doc;
}

/**
 * Colonnes du tableau rangées dans l'ordre des variables expérimentales du document :
 * par nom si possible, sinon par position. null si les colonnes ne correspondent pas.
 */
export function colonnesPourDocument(doc: RegressiDoc, t: Tableau): number[][] | null {
  const exp = variablesExp(doc);
  const parNom = exp.map((v) => t.noms.indexOf(v.nom));
  if (parNom.every((k) => k >= 0)) return parNom.map((k) => t.colonnes[k]);
  if (t.colonnes.length >= exp.length) return exp.map((_, j) => t.colonnes[j]);
  return null;
}

const point = (x: number) => (Number.isFinite(x) ? String(x) : '');

/** Variables (expérimentales et calculées) de la page, dans l'ordre du tableau */
function variablesPage(ws: Workspace) {
  return ws.variables.filter((g) => !!g);
}

/** ExporteFichierTableur : en-tête noms + unités, valeurs de la page courante */
export function exporterTableur(ws: Workspace, page: number, format: 'csv' | 'txt', virguleDecimale = false): string {
  const vars = variablesPage(ws);
  const sep = format === 'txt' ? '\t' : virguleDecimale ? ';' : ',';
  const fmt = (x: number) => (virguleDecimale && format === 'csv' ? point(x).replace('.', ',') : point(x));
  const lignes = [vars.map((g) => g.nom).join(sep), vars.map((g) => g.unite).join(sep)];
  const n = ws.doc.pages[page]?.nmes ?? 0;
  const cols = vars.map((g) => ws.colonne(page, g));
  for (let i = 0; i < n; i++) lignes.push(cols.map((c) => fmt(c?.[i] ?? NaN)).join(sep));
  return lignes.join('\r\n') + '\r\n';
}

/** ExportePython : listes numpy des variables expérimentales, expressions des calculées en commentaire */
export function exporterPython(ws: Workspace, page: number): string {
  const out = ['#!/usr/bin/env python3', '# -*- coding: utf-8 -*-', 'import numpy as np', '', ''];
  const n = ws.doc.pages[page]?.nmes ?? 0;
  const liste = (nom: string, v: ArrayLike<number>) => {
    let s = nom + 'List=[';
    for (let i = 0; i < n; i++) {
      s += (Number.isFinite(v[i]) ? String(v[i]) : 'np.nan') + (i < n - 1 ? ',' : ']');
      if (i % 11 === 10 && i < n - 1) s += '\n';
    }
    if (n === 0) s += ']';
    return s;
  };
  for (const g of ws.variables) {
    const incert = ws.colonneIncertitude(page, g);
    if (!g.calculee) {
      if (g.unite) out.push(`# Unité de ${g.nom}=${g.unite}`);
      const c = ws.colonne(page, g);
      if (!c) continue;
      out.push(liste(g.nom, c), `${g.nom}=np.array(${g.nom}List)`, '');
    } else {
      out.push(`# ${g.nom}=${g.expression}`);
    }
    if (incert) {
      out.push(`# Incertitudes sur ${g.nom}`, liste('u' + g.nom, incert), `u${g.nom}=np.array(u${g.nom}List)`, '');
    }
  }
  return out.join('\n') + '\n';
}

const latexNom = (s: string) => s.replace(/([_%&#$])/g, '\\$1');

/** Tableau LaTeX (tabular) des variables de la page courante */
export function exporterLatex(ws: Workspace, page: number, chiffres = 4): string {
  const vars = variablesPage(ws);
  const n = ws.doc.pages[page]?.nmes ?? 0;
  const cols = vars.map((g) => ws.colonne(page, g));
  const nombre = (x: number) => {
    if (!Number.isFinite(x)) return '';
    const s = x.toPrecision(chiffres);
    const m = /^(-?[\d.]+)e([+-]\d+)$/.exec(s);
    const v = m ? `${m[1]}\\times 10^{${Number(m[2])}}` : String(Number(s));
    return `$${v.replace('.', '{,}')}$`;
  };
  const out = [
    '\\begin{tabular}{|' + vars.map(() => 'c|').join('') + '}',
    '\\hline',
    vars.map((g) => `$${latexNom(g.nom)}$` + (g.unite ? ` (${latexNom(g.unite)})` : '')).join(' & ') + ' \\\\',
    '\\hline',
  ];
  for (let i = 0; i < n; i++) out.push(cols.map((c) => nombre(c?.[i] ?? NaN)).join(' & ') + ' \\\\');
  out.push('\\hline', '\\end{tabular}');
  return out.join('\n') + '\n';
}
