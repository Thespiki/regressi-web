/** Opérations sur les pages d'un document (menu Pages, Coller page). */
import { constantesExp, newGrandeur, newPage, variablesExp, type Page, type RegressiDoc } from './model';

function copiePage(p: Page): Page {
  return structuredClone(p);
}

/** Page vierge (Créer page vierge) : paramètres de modélisation repris de la page modèle */
export function pageVierge(doc: RegressiDoc, modele: number): Page {
  const p = newPage(variablesExp(doc).length, 0);
  p.constValeurs = constantesExp(doc).map(() => NaN);
  p.constIncert = constantesExp(doc).map(() => NaN);
  const m = doc.pages[modele];
  if (m) {
    p.paramValeurs = [...m.paramValeurs];
    p.paramIncert = m.paramIncert.map(() => NaN);
    p.paramStdev = m.paramStdev.map(() => NaN);
    p.texteConst = m.texteConst.map(() => '');
  }
  return p;
}

/** Ajoute une page après les autres et renvoie son indice */
export function ajouterPage(doc: RegressiDoc, p: Page): number {
  doc.pages.push(p);
  return doc.pages.length - 1;
}

export function recopierPage(doc: RegressiDoc, k: number): number {
  const p = copiePage(doc.pages[k]);
  p.commentaire = p.commentaire ? `${p.commentaire} (copie)` : 'copie';
  return ajouterPage(doc, p);
}

/** Page dont les variables expérimentales sont données (colonnes dans l'ordre de variablesExp) */
export function pageDepuisColonnes(doc: RegressiDoc, modele: number, colonnes: number[][]): Page {
  const p = pageVierge(doc, modele);
  const n = Math.max(0, ...colonnes.map((c) => c.length));
  p.nmes = n;
  p.valeurs = p.valeurs.map((_, j) => {
    const c = new Float64Array(n).fill(NaN);
    if (colonnes[j]) c.set(colonnes[j].slice(0, n));
    return c;
  });
  return p;
}

/** Supprime une page ; renvoie la page supprimée (pour « Annuler suppression ») */
export function supprimerPage(doc: RegressiDoc, k: number): Page | null {
  if (doc.pages.length <= 1 || k < 0 || k >= doc.pages.length) return null;
  return doc.pages.splice(k, 1)[0];
}

/** Trie les pages selon une valeur par page (constante ou paramètre) */
export function trierPages(doc: RegressiDoc, cle: (p: number) => number): number[] {
  const ordre = doc.pages.map((_, i) => i);
  const v = ordre.map(cle);
  ordre.sort((a, b) => {
    const x = v[a], y = v[b];
    if (!Number.isFinite(x)) return Number.isFinite(y) ? 1 : 0;
    if (!Number.isFinite(y)) return -1;
    return x - y;
  });
  doc.pages = ordre.map((i) => doc.pages[i]);
  return ordre;
}

/** GroupePage : les pages actives mises bout à bout dans une seule page */
export function grouperPages(doc: RegressiDoc): void {
  const actives = doc.pages.filter((p) => p.active);
  if (actives.length < 2) return;
  const n = actives.reduce((s, p) => s + p.nmes, 0);
  const g = copiePage(actives[0]);
  g.nmes = n;
  g.valeurs = g.valeurs.map((_, j) => {
    const c = new Float64Array(n);
    let k = 0;
    for (const p of actives) {
      c.set(p.valeurs[j].subarray(0, p.nmes), k);
      k += p.nmes;
    }
    return c;
  });
  g.incertVar = null;
  g.texteVar = [];
  g.commentaire = 'pages groupées';
  doc.pages = [g];
}

/** Ajoute une variable expérimentale (colonne de NaN sur chaque page) ; renvoie son indice de colonne */
export function ajouterVariableExp(doc: RegressiDoc, nom: string, unite = ''): number {
  doc.variables.push({ ...newGrandeur(nom), unite });
  for (const p of doc.pages) {
    p.valeurs.push(new Float64Array(p.nmes).fill(NaN));
    p.incertVar?.push(new Float64Array(p.nmes).fill(NaN));
  }
  return variablesExp(doc).length - 1;
}

/** Supprime une variable expérimentale et sa colonne sur chaque page */
export function supprimerVariableExp(doc: RegressiDoc, nom: string): void {
  const col = variablesExp(doc).findIndex((v) => v.nom === nom);
  if (col < 0) return;
  doc.variables = doc.variables.filter((v) => v !== variablesExp(doc)[col]);
  for (const p of doc.pages) {
    p.valeurs.splice(col, 1);
    p.incertVar?.splice(col, 1);
  }
}

/**
 * Pages > Nouvelle > Distribuer (pagedistrib.pas) : les variables non gardées deviennent chacune une page,
 * leurs valeurs passant dans une nouvelle variable ; les variables gardées sont recopiées sur chaque page.
 */
export function distribuerPages(doc: RegressiDoc, gardees: Set<string>, nomNouvelle: string): number {
  const exp = variablesExp(doc);
  if (gardees.size === exp.length || gardees.size === 0) gardees = new Set([exp[0].nom]);
  const aDistribuer = exp.map((v, k) => (gardees.has(v.nom) ? -1 : k)).filter((k) => k >= 0);
  const unite = exp[aDistribuer[0]]?.unite ?? '';
  const anciennes = doc.pages;
  const colNouvelle = ajouterVariableExp(doc, nomNouvelle, unite);
  const nouvelles: Page[] = [];
  for (const p of anciennes) {
    for (const k of aDistribuer) {
      const q = copiePage(p);
      q.valeurs[colNouvelle] = Float64Array.from(p.valeurs[k]);
      q.commentaire = `${p.commentaire ? p.commentaire + ' ' : ''}grandeur=${exp[k].nom}`;
      nouvelles.push(q);
    }
  }
  doc.pages = nouvelles;
  for (const k of aDistribuer) supprimerVariableExp(doc, exp[k].nom);
  return nouvelles.length;
}

/** Pages > Grouper colonnes (GroupePageColonnes) : les pages 2, 3… deviennent des colonnes x2, x3… de la page 1 */
export function grouperColonnes(doc: RegressiDoc): void {
  if (doc.pages.length < 2) return;
  const exp = variablesExp(doc);
  const p1 = doc.pages[0];
  for (let p = doc.pages.length - 1; p >= 1; p--) {
    const pg = doc.pages[p];
    exp.forEach((v, k) => {
      const col = ajouterVariableExp(doc, v.nom + (p + 1), v.unite);
      const c = p1.valeurs[col];
      for (let i = 0; i < Math.min(p1.nmes, pg.nmes); i++) c[i] = pg.valeurs[k][i];
    });
  }
  doc.pages = [p1];
}

/**
 * Pages > Rééchantillonner (pageechant.pas) sur une page : moins de points (un point sur N,
 * ou à pas régulier en gardant le premier et le dernier), ou plus de points (interpolation par sinus cardinal).
 */
export function reechantillonnerPage(p: Page, nouveau: number, unSurN = 0): void {
  const n = p.nmes;
  if (n < 2 || nouveau === n) return;
  if (nouveau < n || unSurN > 1) {
    let indices: number[];
    if (unSurN > 1) indices = Array.from({ length: Math.floor(n / unSurN) }, (_, j) => j * unSurN);
    else {
      const pas = Math.floor(n / nouveau) + 1;
      indices = [0];
      for (let j = pas; j <= n - pas; j++) if (j % pas === 0) indices.push(j);
      indices.push(n - 1);
    }
    p.valeurs = p.valeurs.map((c) => Float64Array.from(indices, (j) => c[j]));
    if (p.incertVar) p.incertVar = p.incertVar.map((c) => Float64Array.from(indices, (j) => c[j]));
    p.nmes = indices.length;
    return;
  }
  // SurEchantillon : abscisse interpolée linéairement, autres variables par sinus cardinal
  const pas0 = nouveau / n;
  const t0 = p.valeurs[0];
  const t: number[] = [t0[0]];
  let dv = 1;
  for (let i = 0; i < n - 1; i++) {
    dv = (t0[i + 1] - t0[i]) / pas0;
    for (let j = 1; j <= Math.floor(pas0); j++) t.push(t0[i] + j * dv);
  }
  for (let j = 1; j <= Math.floor(pas0); j++) t.push(t0[n - 1] + j * dv);
  const kmax = t.length;
  const pas = kmax / n;
  const MAX_FILTRE = 16;
  const sinc = (x: number) => (x === 0 ? 1 : Math.sin(x) / x);
  p.valeurs = p.valeurs.map((c, v) => {
    if (v === 0) return Float64Array.from(t);
    const out = new Float64Array(kmax);
    for (let i = 0; i < kmax; i++) {
      const j = Math.round(i / pas);
      const centre = i / pas - j;
      let s = 0;
      for (let k = -MAX_FILTRE; k <= MAX_FILTRE; k++) {
        const jk = j + k;
        if (jk < 0) continue;
        if (jk >= n) break;
        s += c[jk] * sinc(Math.PI * (centre - k));
      }
      out[i] = s;
    }
    return out;
  });
  p.incertVar = null;
  p.nmes = kmax;
}

/** Nom défini par une ligne de mémo « x=… », « x[i]=… », « x'=… » (sinon null) */
function nomDefini(ligne: string): string | null {
  const l = ligne.trim();
  if (l.startsWith("'")) return null;
  const e = l.indexOf('=');
  if (e <= 0) return null;
  return l.slice(0, e).replace(/[[('"].*$/, '').trim() || null;
}

/**
 * Fichier > Fusionner (AjouteFichier) : les pages d'un autre document sont ajoutées à la suite ;
 * les variables et constantes expérimentales sont reconnues par leur nom (créées si absentes),
 * les lignes du mémo qui définissent des grandeurs inconnues sont ajoutées. Renvoie le nombre de pages ajoutées.
 */
export function fusionnerDocument(doc: RegressiDoc, autre: RegressiDoc): number {
  const connus = new Set([...doc.variables, ...doc.constantes].map((g) => g.nom));
  for (const l of doc.memoGrandeurs) {
    const n = nomDefini(l);
    if (n) connus.add(n);
  }
  for (const v of variablesExp(autre)) {
    if (!doc.variables.some((x) => x.nom === v.nom)) ajouterVariableExp(doc, v.nom, v.unite);
  }
  const exp = variablesExp(doc);
  const expAutre = variablesExp(autre);
  const consts = constantesExp(doc);
  const constsAutre = constantesExp(autre);
  const ajout = autre.memoGrandeurs.filter((l) => {
    const n = nomDefini(l);
    return n !== null && !connus.has(n);
  });
  if (ajout.length) doc.memoGrandeurs = [...doc.memoGrandeurs, "'Ajout", ...ajout];
  let n = 0;
  for (const p of autre.pages) {
    const q = pageVierge(doc, doc.pages.length - 1);
    q.nmes = p.nmes;
    q.commentaire = p.commentaire;
    q.valeurs = exp.map((v) => {
      const k = expAutre.findIndex((x) => x.nom === v.nom);
      return k >= 0 && p.valeurs[k] ? Float64Array.from(p.valeurs[k].subarray(0, p.nmes)) : new Float64Array(p.nmes).fill(NaN);
    });
    q.constValeurs = consts.map((c) => {
      const k = constsAutre.findIndex((x) => x.nom === c.nom);
      return k >= 0 ? (p.constValeurs[k] ?? NaN) : NaN;
    });
    doc.pages.push(q);
    n++;
  }
  return n;
}

/**
 * Fichier > Importer traitements (LitCalcul) : les lignes du mémo d'un autre fichier qui définissent
 * des grandeurs encore inconnues sont ajoutées après « 'Ajout », et son modèle remplace le modèle courant.
 */
export function importerTraitements(memo: string[], modele: string[], autre: RegressiDoc): { memo: string[]; modele: string[] } {
  const connus = new Set<string>();
  for (const l of memo) {
    const n = nomDefini(l);
    if (n) connus.add(n);
  }
  const ajout = autre.memoGrandeurs.filter((l) => {
    const n = nomDefini(l);
    return n !== null && !connus.has(n);
  });
  const base = [...memo];
  while (base.length && base[base.length - 1].trim() === '') base.pop();
  return {
    memo: ajout.length ? [...base, "'Ajout", ...ajout] : memo,
    modele: autre.modelisation.some((l) => l.trim()) ? autre.modelisation : modele,
  };
}
