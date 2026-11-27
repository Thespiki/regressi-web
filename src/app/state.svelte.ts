/**
 * État global de l'application (équivalent des variables globales de regmain.pas).
 */
import { newDoc, newGrandeur, newPage, type Page, type RegressiDoc } from '../core/model';
import {
  ajouterPage, distribuerPages, fusionnerDocument, grouperColonnes, importerTraitements, grouperPages, pageDepuisColonnes, pageVierge, recopierPage, reechantillonnerPage, supprimerPage, trierPages,
} from '../core/pages';
import { colonnesPourDocument, documentDepuisTableau, lireTableau } from '../core/io/texte';
import { Workspace } from '../core/calc/workspace';
import { readRw3, writeRw3 } from '../core/rw3/document';
import { Modelisation, type CalculPage } from '../core/modele/modelisation';
import { calculerPage, type CalculPageMode } from '../core/pagecalc';
import { prefs, lireSauvegarde, sauvegarder } from './preferences.svelte';

export type Fenetre = 'grandeurs' | 'graphe' | 'fourier' | 'statistique' | 'grapheParam' | 'grapheEuler' | 'graphe3D';
/** Seconde fenêtre affichée dans une mosaïque (Fenêtre > mosaïque) */
export type OngletGrandeurs = 'parametres' | 'tableau' | 'expressions';

class AppState {
  doc = $state.raw<RegressiDoc | null>(null);
  ws = $state.raw<Workspace | null>(null);
  /** Incrémenté à chaque modification des données : les vues se redessinent. */
  version = $state(0);
  nomFichier = $state('');
  page = $state(0);
  fenetre = $state<Fenetre>('grandeurs');
  fenetre2 = $state<Fenetre>('graphe');
  onglet = $state<OngletGrandeurs>('tableau');
  modifie = $state(false);
  message = $state<{ texte: string; type: 'info' | 'erreur' } | null>(null);
  memoTexte = $state('');
  /** Modélisation (fenêtre Graphe) */
  modele = $state.raw<Modelisation | null>(null);
  texteModele = $state('');
  calculModele = $state.raw<CalculPage | null>(null);
  traceAuto = $state(true);
  /** Axes du graphe des variables */
  axeX = $state('');
  axesY = $state<string[]>([]);
  /** Volet de modélisation ouvert */
  voletModele = $state(false);
  /** Barres d'incertitude sur le graphe */
  afficheIncert = $state(false);
  /** Handle du fichier ouvert (File System Access API) pour « Enregistrer » sans redemander. */
  fileHandle: FileSystemFileHandle | null = null;

  get titre() {
    const base = 'Pointage – Traitement de données';
    return this.nomFichier ? `${base} [${this.nomFichier}${this.modifie ? ' *' : ''}]` : base;
  }

  charger(doc: RegressiDoc, nom: string) {
    this.doc = doc;
    this.ws = new Workspace(doc);
    this.nomFichier = nom;
    this.message = null;
    this.page = 0;
    this.modifie = false;
    this.memoTexte = doc.memoGrandeurs.join('\n');
    this.modele = this.nouvelleModelisation(this.ws);
    this.texteModele = doc.modelisation.join('\n');
    this.calculModele = null;
    if (doc.modelisation.some((l) => l.trim() !== '')) {
      this.modele.compiler();
      if (this.modele.definie) this.calculModele = this.modele.lancer(0, false);
    }
    this.fenetre = 'grandeurs';
    this.onglet = this.ws.erreurs.length ? 'expressions' : 'tableau';
    this.version++;
    if (this.ws.erreurs.length) {
      const e = this.ws.erreurs[0];
      this.info(`Ligne ${e.ligne + 1} du mémo : ${e.message}`, 'erreur');
    }
  }

  ouvrirOctets(bytes: Uint8Array, nom: string) {
    try {
      const { doc, warnings } = readRw3(bytes);
      this.charger(doc, nom);
      if (warnings.length) this.info(warnings.join(' ; '));
    } catch (e) {
      this.info((e as Error).message, 'erreur');
    }
  }

  nouveauClavier(noms: { nom: string; unite: string }[]) {
    const doc = newDoc();
    doc.variables = noms.map((n) => ({ ...newGrandeur(n.nom), unite: n.unite }));
    doc.pages = [newPage(noms.length, 0)];
    doc.fenetres = [];
    this.charger(doc, 'sans nom.rw3');
    this.fileHandle = null;
    this.modifie = true;
  }

  /** Recompile le mémo (bouton « Mise à jour », F2 dans la fenêtre Grandeurs). */
  miseAJour() {
    if (!this.doc) return;
    this.doc.memoGrandeurs = this.memoTexte.split(/\r?\n/);
    this.ws!.rebuild();
    this.synchroniserVariablesDoc();
    if (this.modele?.modeles.length || this.modele?.erreurs.length) this.modele.compiler(this.texteModele.split(/\r?\n/));
    this.modifie = true;
    this.version++;
    if (this.ws!.erreurs.length) {
      const e = this.ws!.erreurs[0];
      this.info(`Ligne ${e.ligne + 1} : ${e.message}`, 'erreur');
    } else this.message = null;
  }

  /** Les grandeurs calculées créées par le mémo deviennent des variables du document (pour l'enregistrement). */
  private synchroniserVariablesDoc() {
    const doc = this.doc!;
    const ws = this.ws!;
    for (const g of ws.grandeurs) {
      if (!g.calculee || g.kind !== 'variable') continue;
      if (!doc.variables.some((v) => v.nom === g.nom)) {
        doc.variables.push({ ...newGrandeur(g.nom, 1), unite: g.unite });
      }
    }
    // variables calculées dont la définition a disparu
    doc.variables = doc.variables.filter((v) => v.genreC === 0 || v.genreC === 19 || ws.byName(v.nom));
  }

  /** Saisie d'une valeur expérimentale dans le tableau. */
  setValeur(page: number, col: number, ligne: number, v: number) {
    const p = this.doc!.pages[page];
    if (ligne >= p.nmes) {
      const n = ligne + 1;
      p.valeurs = p.valeurs.map((c) => {
        const nc = new Float64Array(n).fill(NaN);
        nc.set(c);
        return nc;
      });
      p.nmes = n;
    }
    p.valeurs[col][ligne] = v;
    this.ws!.recalcule();
    this.modifie = true;
    this.version++;
  }

  octetsAEnregistrer(): Uint8Array {
    this.doc!.memoGrandeurs = this.memoTexte.split(/\r?\n/);
    const lignesModele = this.texteModele.split(/\r?\n/);
    while (lignesModele.length && lignesModele[lignesModele.length - 1].trim() === '') lignesModele.pop();
    this.doc!.modelisation = lignesModele;
    return writeRw3(this.doc!);
  }

  /** Compile le modèle (bouton ✓) ; un modèle linéaire est ajusté aussitôt, comme dans Regressi. */
  compilerModele() {
    const m = this.modele;
    if (!m) return;
    const lignes = this.texteModele.split(/\r?\n/);
    m.compiler(lignes);
    this.modifie = true;
    if (!m.definie) {
      this.calculModele = null;
      this.version++;
      return;
    }
    const lineaire = m.modeles.every((x) => m.estLineaire(x));
    this.calculModele = m.lancer(this.page, lineaire);
    this.version++;
  }

  /** Ajuster (true) ou simple tracé avec les valeurs actuelles des paramètres (false). */
  lancerModele(ajuste: boolean) {
    const m = this.modele;
    if (!m) return;
    if (!m.definie) {
      this.compilerModele();
      if (!m.definie) return;
    }
    this.calculModele = m.lancer(this.page, ajuste);
    if (ajuste) this.modifie = true;
    this.version++;
  }

  // -------------------------------------------------------------------------
  // Pages et tableaux de texte
  // -------------------------------------------------------------------------

  /** Dernière page supprimée (Edition > Annuler suppression) */
  private pageSupprimee: { page: Page; indice: number } | null = null;

  /** Après un changement de la liste des pages : recalcul complet. */
  private pagesModifiees(page: number) {
    this.ws!.rebuild();
    this.page = Math.max(0, Math.min(page, this.doc!.pages.length - 1));
    if (this.modele?.modeles.length) {
      this.modele.compiler(this.texteModele.split(/\r?\n/));
      if (this.modele.definie) this.calculModele = this.modele.lancer(this.page, false);
    }
    this.modifie = true;
    this.version++;
  }

  nouvellePageVierge() {
    if (!this.doc) return;
    this.pagesModifiees(ajouterPage(this.doc, pageVierge(this.doc, this.page)));
    this.fenetre = 'grandeurs';
    this.onglet = 'tableau';
  }

  recopierPageCourante() {
    if (!this.doc) return;
    this.pagesModifiees(recopierPage(this.doc, this.page));
  }

  supprimerPageCourante() {
    if (!this.doc) return;
    const k = this.page;
    const p = supprimerPage(this.doc, k);
    if (!p) {
      this.info('Impossible de supprimer la seule page', 'erreur');
      return;
    }
    this.pageSupprimee = { page: p, indice: k };
    this.pagesModifiees(k);
    this.info(`Page ${k + 1} supprimée (Edition > Annuler suppression pour la rétablir)`);
  }

  annulerSuppression() {
    const s = this.pageSupprimee;
    if (!this.doc || !s) {
      this.info('Rien à rétablir', 'erreur');
      return;
    }
    this.doc.pages.splice(Math.min(s.indice, this.doc.pages.length), 0, s.page);
    this.pageSupprimee = null;
    this.pagesModifiees(s.indice);
  }

  /** Pages > Nouvelle > Calculer page ; renvoie un message d'erreur, ou null si la page est créée */
  calculerNouvellePage(mode: CalculPageMode, expression: string): string | null {
    if (!this.doc || !this.ws) return 'Pas de document';
    const r = calculerPage(this.doc, this.ws, mode, expression);
    if (typeof r === 'string') return r;
    this.pagesModifiees(ajouterPage(this.doc, r));
    this.info(`Page ${this.page + 1} calculée : ${r.commentaire}`);
    return null;
  }

  /** Fichier > Fusionner : pages d'un autre fichier .rw3 (ou d'un tableau .txt/.csv) ajoutées à la suite */
  fusionner(octets: Uint8Array, nom: string, texte: (b: Uint8Array) => string) {
    if (!this.doc) return this.ouvrirOctets(octets, nom);
    try {
      this.doc.memoGrandeurs = this.memoTexte.split(/\r?\n/);
      const autre = /\.(txt|csv|dat|tsv)$/i.test(nom) ? documentDepuisTableau(lireTableau(texte(octets))) : readRw3(octets).doc;
      const debut = this.doc.pages.length;
      const n = fusionnerDocument(this.doc, autre);
      this.memoTexte = this.doc.memoGrandeurs.join('\n');
      this.synchroniserApresVariables();
      this.pagesModifiees(debut);
      this.info(`${n} page(s) ajoutée(s) depuis ${nom}`);
    } catch (e) {
      this.info((e as Error).message, 'erreur');
    }
  }

  /** Fichier > Importer traitements : expressions et modèle d'un autre fichier .rw3 */
  importerTraitementsDe(octets: Uint8Array, nom: string) {
    if (!this.doc) return this.ouvrirOctets(octets, nom);
    try {
      const { memo, modele } = importerTraitements(this.memoTexte.split(/\r?\n/), this.texteModele.split(/\r?\n/), readRw3(octets).doc);
      this.memoTexte = memo.join('\n');
      this.texteModele = modele.join('\n');
      this.miseAJour();
      this.fenetre = 'grandeurs';
      this.onglet = 'expressions';
      this.info(`Traitements importés depuis ${nom}`);
    } catch (e) {
      this.info((e as Error).message, 'erreur');
    }
  }

  /** Modélisation avec les options choisies dans Options (incertitude, chiffres significatifs, Levenberg-Marquardt) */
  private nouvelleModelisation(ws: Workspace): Modelisation {
    const m = new Modelisation(ws);
    m.options.incertitude = prefs.p.incertitude;
    m.options.chiffresSignif = prefs.p.chiffresSignif;
    m.options.levenbergMarquardt = prefs.p.levenbergMarquardt;
    return m;
  }

  /** Options > OK : options du document (angle) et options globales */
  appliquerOptions(angleEnDegre: boolean) {
    if (this.modele) {
      this.modele.options.incertitude = prefs.p.incertitude;
      this.modele.options.chiffresSignif = prefs.p.chiffresSignif;
      this.modele.options.levenbergMarquardt = prefs.p.levenbergMarquardt;
    }
    if (!this.doc || !this.ws) return;
    const modifie = this.modifie || this.doc.angleEnDegre !== angleEnDegre;
    this.doc.angleEnDegre = angleEnDegre;
    this.ws.rebuild();
    if (this.texteModele.trim()) this.compilerModele();
    this.modifie = modifie;
    this.version++;
  }

  /** Edition > Réinitialisation (RazItem) : mise à jour des calculs, puis paramètres et modèle remis à zéro */
  reinitialiser(razParam: boolean, razModele: boolean) {
    if (!this.doc) return;
    this.miseAJour();
    const m = this.modele;
    if (razParam && m) {
      this.doc.pages.forEach((_, p) => m.parametres.forEach((g) => m.setValeurParam(p, g, m.ordreDeGrandeur(g, p))));
    }
    this.calculModele = null;
    if (razModele) {
      this.texteModele = '';
      this.modele = this.nouvelleModelisation(this.ws!);
    }
    this.modifie = true;
    this.version++;
  }

  /** Edition > Récupération sauvegarde auto. (RecupItem) */
  recupererSauvegarde(): boolean {
    const s = lireSauvegarde();
    if (!s) {
      this.info('Pas de sauvegarde automatique dans ce navigateur', 'erreur');
      return false;
    }
    const quand = new Date(s.date).toLocaleString('fr-FR');
    if (!confirm(`Récupérer « ${s.nom} » sauvegardé automatiquement le ${quand} ?`)) return false;
    this.ouvrirOctets(s.octets, s.nom);
    this.fileHandle = null;
    this.modifie = true;
    return true;
  }

  /** Sauvegarde automatique du document modifié (SauveEtatCourant) */
  sauvegardeAuto() {
    if (!this.doc || !this.modifie || !prefs.p.sauvegardeAuto) return;
    try {
      sauvegarder(this.nomFichier || 'sans nom.rw3', this.octetsAEnregistrer());
    } catch {
      /* sans conséquence */
    }
  }

  /** Pages > Nouvelle > Distribuer */
  distribuer(gardees: Set<string>, nomNouvelle: string) {
    if (!this.doc) return;
    const n = distribuerPages(this.doc, gardees, nomNouvelle);
    this.synchroniserApresVariables();
    this.info(`${n} pages créées`);
  }

  /** Pages > Grouper colonnes */
  grouperEnColonnes() {
    if (!this.doc) return;
    grouperColonnes(this.doc);
    this.synchroniserApresVariables();
  }

  /** Pages > Rééchantillonner (page courante) */
  reechantillonner(nouveau: number, unSurN: number) {
    if (!this.doc) return;
    reechantillonnerPage(this.doc.pages[this.page], nouveau, unSurN);
    this.pagesModifiees(this.page);
  }

  /** Pages > Sélectionner : pages actives (superposition, statistiques entre pages, groupement) */
  selectionnerPages(actives: boolean[]) {
    if (!this.doc) return;
    this.doc.pages.forEach((p, k) => (p.active = actives[k] ?? p.active));
    this.modifie = true;
    this.version++;
  }

  /** Après ajout ou suppression de variables expérimentales : le mémo est recompilé */
  private synchroniserApresVariables() {
    this.ws = new Workspace(this.doc!);
    this.modele = this.nouvelleModelisation(this.ws);
    if (this.texteModele.trim()) this.modele.compiler(this.texteModele.split(/\r?\n/));
    this.calculModele = null;
    this.axeX = '';
    this.axesY = [];
    this.pagesModifiees(0);
  }

  grouperLesPages() {
    if (!this.doc) return;
    if (this.doc.pages.filter((p) => p.active).length < 2) {
      this.info('Il faut au moins deux pages', 'erreur');
      return;
    }
    grouperPages(this.doc);
    this.pagesModifiees(0);
  }

  trierLesPages(nom: string) {
    const ws = this.ws, doc = this.doc;
    const g = ws?.byName(nom);
    if (!ws || !doc || !g) return;
    const valeurs = doc.pages.map((_, p) => ws.valeur(p, g));
    const courante = doc.pages[this.page];
    trierPages(doc, (p) => valeurs[p]);
    this.pagesModifiees(doc.pages.indexOf(courante));
  }

  /** Nouveau document à partir d'un tableau de texte (presse-papiers, .txt, .csv) */
  nouveauDepuisTexte(texte: string, nom: string, transpose = false) {
    try {
      const doc = documentDepuisTableau(lireTableau(texte, transpose));
      this.charger(doc, nom);
      this.fileHandle = null;
      this.modifie = true;
      this.onglet = 'tableau';
    } catch (e) {
      this.info((e as Error).message, 'erreur');
    }
  }

  /** Coller page : nouvelle page avec les colonnes du presse-papiers (reconnues par nom, sinon dans l'ordre) */
  collerPage(texte: string) {
    if (!this.doc) return this.nouveauDepuisTexte(texte, 'presse-papiers.rw3');
    const t = lireTableau(texte);
    const cols = t.colonnes.length ? colonnesPourDocument(this.doc, t) : null;
    if (!cols) {
      this.info('Les colonnes collées ne correspondent pas aux variables du fichier', 'erreur');
      return;
    }
    this.pagesModifiees(ajouterPage(this.doc, pageDepuisColonnes(this.doc, this.page, cols)));
    this.info(`Page ${this.page + 1} ajoutée (${cols[0]?.length ?? 0} lignes)`);
  }

  info(texte: string, type: 'info' | 'erreur' = 'info') {
    this.message = { texte, type };
  }
}

export const app = new AppState();
