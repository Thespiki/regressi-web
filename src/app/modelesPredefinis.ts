/**
 * Application d'un modèle prédéfini au graphe (TFgrapheVariab.setModeleGr) :
 * utilisée par le dialogue « Définition d'une modélisation » et par le menu rapide du bouton Modèles.
 */
import { app } from './state.svelte';
import type { ContexteGraphe } from './contexte.svelte';
import { expressionModele, initialiser, type GenreModele } from '../core/modele/predefinis';

export interface OptionsPredefini {
  /** abscisse et ordonnée modélisées */
  nX: string;
  nY: string;
  /** ajouter au modèle existant (sinon le remplacer) */
  ajout?: boolean;
  cosinus?: boolean;
}

/** Applique le modèle ; renvoie un message d'erreur, ou '' si tout s'est bien passé */
export function appliquerPredefini(ctx: ContexteGraphe, genre: GenreModele, o: OptionsPredefini): string {
  const ws = ctx.ws, m = ctx.modele;
  const doc = ws?.doc;
  if (!ws || !doc || !m) return 'Pas de données';
  const { nX, nY } = o;
  const ajout = !!o.ajout;
  if (!nX || !nY || !ws.byName(nX) || !ws.byName(nY)) return "Choisissez d'abord l'abscisse et l'ordonnée du graphe";
  const existant = m.definie ? m.modeles.length : 0;
  // un modèle ajouté prend d'autres noms de paramètres (a1, τ1…)
  const pris = (n: string) => {
    const g = ws.byName(n);
    if (g && g.kind !== 'parametre') return true;
    return ajout && m.parametres.some((p) => p.nom === n);
  };
  const expr = expressionModele(genre, nX, nY, pris, doc.angleEnDegre, !!o.cosinus);
  if (expr.radians && doc.angleEnDegre) {
    doc.angleEnDegre = false;
    ws.rebuild();
  }
  const d = ws.pages[ctx.page];
  const X = Array.from(d?.vars.get(ws.byName(nX)!.id) ?? []);
  const Y = Array.from(d?.vars.get(ws.byName(nY)!.id) ?? []);
  const init = initialiser(genre, X, Y, doc.angleEnDegre, expr, !!o.cosinus);
  const nouvelles = init?.lignes ?? expr.lignes;
  const noms = init?.noms ?? expr.noms;
  const actuelles = ctx.texteModele.split(/\r?\n/).filter((l) => l.trim() !== '');
  const lignes = ajout ? [...actuelles, ...nouvelles] : nouvelles;
  // valeurs des paramètres déjà ajustés, gardées en cas d'ajout
  const anciens = ajout ? m.parametres.map((p) => ({ nom: p.nom, v: m.valeurParam(ctx.page, p) })) : [];
  ctx.texteModele = lignes.join('\n');
  ctx.voletModele = true;
  m.compiler(lignes);
  if (!m.definie) {
    ctx.rafraichir();
    return '';
  }
  const n = doc.pages[ctx.page].nmes;
  m.modeles.forEach((_, k) => {
    if (!ajout || k >= existant) m.setBornes(ctx.page, k, 0, n - 1);
  });
  for (const a of anciens) {
    const g = m.parametres.find((p) => p.nom === a.nom);
    if (g && Number.isFinite(a.v)) m.setValeurParam(ctx.page, g, a.v);
  }
  if (init) {
    noms.forEach((nom, k) => {
      const g = m.parametres.find((p) => p.nom === nom);
      if (g && Number.isFinite(init.valeurs[k])) m.setValeurParam(ctx.page, g, init.valeurs[k]);
    });
    ctx.lancerModele(true);
  } else {
    app.info("L'allure des données ne correspond pas à ce modèle : ajustez les paramètres à la main", 'erreur');
    ctx.lancerModele(false);
  }
  app.modifie = true;
  return '';
}
