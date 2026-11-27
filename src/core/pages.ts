/** Opérations sur les pages d'un document (menu Pages, Coller page). */
import { constantesExp, newPage, variablesExp, type Page, type RegressiDoc } from './model';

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
