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

const estNombre = (s: string, virgule: boolean) => Number.isFinite(lireValeur(s, virgule));

/** Nom de grandeur valide pour Regressi (lettre puis lettres, chiffres, _) */
export function nomValide(brut: string, k: number, pris: Set<string>): string {
  let s = brut.trim().replace(/^"(.*)"$/, '$1').trim();
  s = s.replace(/[\s.-]+/g, '_');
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
  if (m && m[1]) return [m[1], m[2]];
  m = /^([^/]+)\/\s*(.+)$/.exec(t);
  if (m) return [m[1].trim(), m[2].trim()];
  return [t, ''];
}

/**
 * Lit un tableau : séparateur tabulation, point-virgule, virgule ou espaces ; en-tête facultatif
 * (noms, puis unités éventuelles) ; les lignes de valeurs commencent à la première ligne numérique.
 */
export function lireTableau(texte: string, transpose = false): Tableau {
  let lignes = texte.replace(/^﻿/, '').split(/\r\n|\r|\n/);
  while (lignes.length && lignes[lignes.length - 1].trim() === '') lignes.pop();
  const brut = lignes.join('\n');
  let sep: string | RegExp;
  if (brut.includes('\t')) sep = '\t';
  else if (brut.includes(';')) sep = ';';
  else if (brut.includes(',')) {
    // « 0,04 0,125 » : virgules décimales et espaces entre colonnes
    const ligneNum = lignes.find((l) => /^\s*[+-]?[\d.,]/.test(l)) ?? '';
    const mots = ligneNum.trim().split(/\s+/);
    sep = mots.length > 1 && mots.every((m) => estNombre(m, true)) ? /\s+/ : ',';
  } else sep = /\s+/;
  const virgule = sep !== ',';
  let cellules = lignes.map((l) => (sep instanceof RegExp ? l.trim().split(sep) : l.split(sep)));
  if (transpose) {
    const n = Math.max(...cellules.map((c) => c.length));
    cellules = Array.from({ length: n }, (_, j) => cellules.map((c) => c[j] ?? ''));
  }
  const numerique = (c: string[]) => c.some((x) => x.trim() !== '') && c.every((x) => x.trim() === '' || estNombre(x, virgule));
  let d = cellules.findIndex(numerique);
  if (d < 0) return { noms: [], unites: [], colonnes: [] };
  let nCol = 0;
  for (let i = d; i < cellules.length && numerique(cellules[i]); i++) {
    const c = cellules[i];
    let k = c.length;
    while (k > 0 && c[k - 1].trim() === '') k--;
    nCol = Math.max(nCol, k);
  }
  // En-tête : dernières lignes non numériques avant les valeurs
  const entete = cellules.slice(0, d).filter((c) => c.some((x) => x.trim() !== ''));
  let noms: string[] = [];
  let unites: string[] = [];
  if (entete.length >= 2 && entete[entete.length - 2].filter((x) => x.trim()).length >= Math.min(2, nCol)) {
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
  for (let i = d; i < cellules.length; i++) {
    const c = cellules[i];
    if (!numerique(c)) {
      if (c.every((x) => x.trim() === '')) break; // ligne vide : fin des valeurs (constantes ensuite)
      continue;
    }
    for (let j = 0; j < nCol; j++) res.colonnes[j].push(lireValeur(c[j] ?? '', virgule));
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
