/**
 * État global de l'application (équivalent des variables globales de regmain.pas).
 */
import { constantesExp, newDoc, newGrandeur, newPage, type Page, type RegressiDoc } from '../core/model';
import {
  ajouterConstanteExp, ajouterPage, ajouterVariableExp, distribuerPages, permuterVariablesExp, rendreContinue, supprimerConstanteExp, supprimerLignes, supprimerVariableExp, trierLignesPage, fusionnerDocument, grouperColonnes, importerTraitements, grouperPages, pageDepuisColonnes, pageVierge, recopierPage, reechantillonnerPage, supprimerPage, trierPages,
} from '../core/pages';
import { colonnesPourDocument, documentDepuisTableau, lireTableau } from '../core/io/texte';
import { Workspace } from '../core/calc/workspace';
import { readRw3, writeRw3 } from '../core/rw3/document';
import { Modelisation, type CalculPage } from '../core/modele/modelisation';
import { calculerPage, type CalculPageMode } from '../core/pagecalc';
import { prefs, lireSauvegarde, oublierSauvegarde, sauvegarder } from './preferences.svelte';
import { confirmer } from './questions.svelte';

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
  /** Sablier : message affiché pendant un calcul long (gros fichier, ajustement) */
  occupe = $state<string | null>(null);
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
  /** Pages actives superposées sur le graphe des variables */
  superposePages = $state(false);
  /** Menu Graphes du graphe des variables : second graphe, résidus, identification des pages */
  nGraphes = $state<'un' | 'cote' | 'dessous'>('un');
  residus = $state(false);
  /** « Modèle en titre du graphe » : cadre avec le modèle et la valeur des paramètres */
  modeleEnTitre = $state(false);
  identifierPages = $state(false);
  vecteurVitesse = $state(false);
  /** Fenêtre de pointage vidéo ou de lecture d'intensité d'une image, avec le fichier à ouvrir */
  module = $state<{ genre: 'image'; fichier: File | null } | null>(null);
  /** Pointage vidéo : reste ouvert (caché) quand on revient à Regressi */
  pointage = $state<{ fichier: File | null; visible: boolean } | null>(null);

  /** Ouvre le pointage, ou le ramène s'il est caché ; avec une vidéo, la charge */
  ouvrirPointage(fichier: File | null = null, visible = true) {
    if (this.pointage && !fichier) this.pointage.visible = visible;
    else this.pointage = { fichier, visible };
  }
  vecteurAcceleration = $state(false);
  /** Handle du fichier ouvert (File System Access API) pour « Enregistrer » sans redemander. */
  fileHandle: FileSystemFileHandle | null = null;

  get titre() {
    const base = 'Regressi';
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

  /** Affiche le sablier, laisse le navigateur le dessiner, puis lance le calcul. */
  async sablier<T>(message: string, f: () => T | Promise<T>): Promise<T> {
    this.occupe = message;
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
    try {
      return await f();
    } finally {
      this.occupe = null;
    }
  }

  /** Ajuster (true) ou simple tracé avec les valeurs actuelles des paramètres (false). */
  lancerModele(ajuste: boolean) {
    const m = this.modele;
    if (!m) return;
    if (!m.definie) {
      this.compilerModele();
      if (!m.definie) return;
    }
    // ajustement long (beaucoup de points, équations différentielles) : sablier
    const n = this.doc?.pages[this.page]?.nmes ?? 0;
    const lourd = ajuste && !this.occupe && (n * m.modeles.length > 3000 || (m.modeles.some((x) => x.ordre > 0) && n > 30));
    if (lourd) {
      void this.sablier('Ajustement en cours…', () => this.lancerModeleMaintenant(m, ajuste));
      return;
    }
    this.lancerModeleMaintenant(m, ajuste);
  }

  private lancerModeleMaintenant(m: Modelisation, ajuste: boolean) {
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
    this.annulation = null;
    this.pagesModifiees(k);
    this.info(`Page ${k + 1} supprimée (Edition > Annuler suppression pour la rétablir)`);
  }

  annulerSuppression() {
    const a = this.annulation;
    if (a && this.doc) {
      this.annulation = null;
      const { doc } = readRw3(a.octets);
      const f = this.fenetre, o = this.onglet, nom = this.nomFichier, h = this.fileHandle;
      const memoEtait = this.message;
      this.charger(doc, nom);
      this.fenetre = f;
      this.onglet = o;
      this.fileHandle = h;
      this.page = Math.min(a.page, doc.pages.length - 1);
      this.modifie = true;
      if (!memoEtait || memoEtait.type !== 'erreur') this.message = null;
      return;
    }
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

  /**
   * Bouton « Angles » du tableau et de la modélisation (TrigoBtnClick / ChangeAngle) :
   * une seule confirmation, puis tout est recalculé. Renvoie faux si abandon.
   */
  async basculerAngle(): Promise<boolean> {
    if (!this.doc || !this.ws) return false;
    if (!(await confirmer(this.doc.angleEnDegre ? 'Passer les angles en radians ?' : 'Passer les angles en degrés ?', { ok: 'Oui', annuler: 'Non' }))) return false;
    if (!this.doc || !this.ws) return false;
    this.doc.angleEnDegre = !this.doc.angleEnDegre;
    this.ws.rebuild();
    if (this.texteModele.trim()) this.compilerModele();
    this.modifie = true;
    this.version++;
    return true;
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
  async recupererSauvegarde(): Promise<boolean> {
    const s = lireSauvegarde();
    if (!s) {
      this.info('Pas de sauvegarde automatique dans ce navigateur', 'erreur');
      return false;
    }
    const quand = new Date(s.date).toLocaleString('fr-FR');
    if (!(await confirmer(`Récupérer « ${s.nom} » sauvegardé automatiquement le ${quand} ?`, { ok: 'Récupérer' }))) return false;
    this.ouvrirOctets(s.octets, s.nom);
    this.fileHandle = null;
    this.modifie = true;
    return true;
  }

  /** Fichier > Fermer : retour à l'écran d'accueil (la reprise automatique est oubliée) */
  async fermerDocument() {
    if (this.modifie && !(await confirmer('Le document a été modifié et pas enregistré. Le fermer quand même ?', { ok: 'Fermer sans enregistrer', danger: true }))) return;
    this.doc = null;
    this.ws = null;
    this.nomFichier = '';
    this.fileHandle = null;
    this.modifie = false;
    oublierSauvegarde();
  }

  /** Au chargement de la page : reprend le document de la session précédente, sans question */
  restaurerSession() {
    const s = lireSauvegarde();
    if (!s?.session || !prefs.p.sauvegardeAuto) return;
    try {
      this.ouvrirOctets(s.octets, s.nom);
      this.fileHandle = null;
      this.modifie = !!s.modifie;
      this.info(`Travail repris : ${s.nom}`);
    } catch {
      /* sauvegarde illisible : on démarre normalement */
    }
  }

  /** Sauvegarde automatique du document ouvert (SauveEtatCourant), reprise au rechargement */
  sauvegardeAuto() {
    if (!this.doc || !prefs.p.sauvegardeAuto) return;
    // au-delà de la place du navigateur (≈ 5 Mo) : inutile de fabriquer le fichier toutes les minutes
    const taille = this.doc.pages.reduce((s, p) => s + p.nmes * p.valeurs.length * 24, 0);
    if (taille > 3.5e6) return;
    try {
      sauvegarder(this.nomFichier || 'sans nom.rw3', this.octetsAEnregistrer(), this.modifie);
    } catch {
      /* sans conséquence */
    }
  }

  // -------------------------------------------------------------------------
  // Fenêtre Grandeurs : boutons du tableau et des paramètres (valeurs.pas)

  /** Dernière opération annulable (PileSauvegarde) : document avant l'opération */
  annulation: { libelle: string; octets: Uint8Array; page: number } | null = null;

  private instantane(libelle: string) {
    if (!this.doc) return;
    this.annulation = { libelle, octets: this.octetsAEnregistrer(), page: this.page };
    this.pageSupprimee = null;
  }

  /** Recrée le calcul après un changement de structure, sans toucher aux axes ni à la page */
  private recalculerStructure() {
    const page = this.page;
    this.ws = new Workspace(this.doc!);
    this.modele = this.nouvelleModelisation(this.ws);
    if (this.texteModele.trim()) this.modele.compiler(this.texteModele.split(/\r?\n/));
    this.calculModele = null;
    this.page = Math.min(page, this.doc!.pages.length - 1);
    this.modifie = true;
    this.version++;
    if (this.ws.erreurs.length) {
      const e = this.ws.erreurs[0];
      this.info(`Ligne ${e.ligne + 1} du mémo : ${e.message}`, 'erreur');
    }
  }

  /** Nom de grandeur correct et libre (NomCorrect) ; renvoie un message d'erreur ou null */
  verifierNom(nom: string): string | null {
    if (!/^[\p{L}µ][\p{L}\p{N}µ]*$/u.test(nom)) return 'Nom incorrect : une lettre suivie de lettres ou de chiffres';
    if (this.ws?.byName(nom)) return `« ${nom} » existe déjà`;
    if (['i', 'pi', 'page', 'npoints', 'e'].includes(nom.toLowerCase())) return `« ${nom} » est un nom réservé`;
    return null;
  }

  /** Bouton Ajouter (NewVarDlg) ; renvoie un message d'erreur ou null */
  ajouterGrandeur(o: {
    genre: 'variable' | 'constante' | 'calculee' | 'derivee' | 'integrale' | 'lissage';
    nom: string; unite: string; signif: string; expression?: string; x?: string; y?: string; ordre?: number;
  }): string | null {
    if (!this.doc || !this.ws) return 'Pas de document';
    const nom = o.nom.trim();
    const e = this.verifierNom(nom);
    if (e) return e;
    const unite = o.unite.trim();
    const memo = this.memoTexte.split(/\r?\n/);
    while (memo.length && memo[memo.length - 1].trim() === '') memo.pop();
    const avecUnite = (l: string) => (unite ? `${l}_${unite}` : l);
    switch (o.genre) {
      case 'variable':
      case 'constante':
        this.instantane(`Annuler l'ajout de ${nom}`);
        if (o.signif.trim()) memo.push(`'${nom}=${o.signif.trim()}`);
        if (o.genre === 'variable') ajouterVariableExp(this.doc, nom, unite);
        else ajouterConstanteExp(this.doc, nom, unite);
        this.memoTexte = memo.join('\n');
        this.doc.memoGrandeurs = memo;
        this.recalculerStructure();
        this.onglet = o.genre === 'variable' ? 'tableau' : 'parametres';
        return null;
      case 'calculee':
        if (!o.expression?.trim()) return 'Expression vide';
        memo.push(avecUnite(`${nom}=${o.expression.trim()}`));
        break;
      case 'derivee':
        memo.push(avecUnite(`${nom}=diff(${o.y},${o.x})`));
        break;
      case 'integrale':
        if (!o.expression?.trim()) return 'Expression vide';
        memo.push(avecUnite(`${nom}=intg(${o.expression.trim()},${o.x})`));
        break;
      case 'lissage':
        memo.push(`${nom}=lisseC(${o.y},${o.ordre ?? 2})`);
        break;
    }
    if (o.signif.trim()) memo.push(`'${nom}=${o.signif.trim()}`);
    const avant = this.memoTexte;
    this.memoTexte = memo.join('\n');
    this.miseAJour();
    const err = this.ws.erreurs.find((x) => x.ligne >= memo.length - (o.signif.trim() ? 2 : 1));
    if (err) {
      this.memoTexte = avant;
      this.miseAJour();
      return err.message;
    }
    return null;
  }

  /** Sup. colonne / Supprimer (oSuppression) : grandeur expérimentale ; les grandeurs calculées s'enlèvent du mémo */
  supprimerGrandeur(nom: string) {
    if (!this.doc) return;
    const g = this.ws?.byName(nom);
    if (!g) return;
    if (g.kind !== 'variable' && g.kind !== 'constante') {
      this.info(`${nom} n'est pas une grandeur expérimentale`, 'erreur');
      return;
    }
    if (g.calculee) {
      this.info(`${nom} est calculée : effacez sa ligne dans l'onglet Expressions`, 'erreur');
      this.onglet = 'expressions';
      return;
    }
    this.instantane(`Annuler la suppression de ${nom}`);
    if (g.kind === 'variable') supprimerVariableExp(this.doc, nom);
    else supprimerConstanteExp(this.doc, nom);
    this.recalculerStructure();
    this.info(`${nom} supprimée (Edition > Annuler suppression pour la rétablir)`);
  }

  /** Sup. ligne (DelSelectItemClick) : lignes debut..fin de la page courante */
  supprimerLignesPage(debut: number, fin: number) {
    if (!this.doc) return;
    this.instantane('Annuler la suppression des points');
    supprimerLignes(this.doc.pages[this.page], debut, fin);
    this.ws!.recalcule();
    this.modifie = true;
    this.version++;
  }

  /** RàZ : supprime toutes les données de la page courante */
  viderPage() {
    if (!this.doc) return;
    this.instantane('Annuler la remise à zéro');
    const p = this.doc.pages[this.page];
    supprimerLignes(p, 0, p.nmes - 1);
    this.ws!.recalcule();
    this.modifie = true;
    this.version++;
  }

  /** Trier (TrierVariables) : lignes de toutes les pages par valeurs croissantes ; une variable expérimentale passe en tête */
  trierLignes(nom: string) {
    const doc = this.doc, ws = this.ws;
    const g = ws?.byName(nom);
    if (!doc || !ws || !g || g.kind !== 'variable') return;
    this.instantane('Annuler le tri');
    if (!g.calculee && g.colExp > 0) permuterVariablesExp(doc, 0, g.colExp);
    doc.pages.forEach((p, k) => {
      const cle = ws.pages[k]?.vars.get(g.id);
      if (cle) trierLignesPage(p, Float64Array.from(cle.subarray(0, p.nmes)));
    });
    doc.grandeurTri = g.calculee ? nom : '';
    this.recalculerStructure();
  }

  /** Continuité (oPhase) : variable expérimentale rendue continue, sinon nouvelle grandeur phaseC(x) */
  rendreContinu(nom: string) {
    const doc = this.doc, ws = this.ws;
    const g = ws?.byName(nom);
    if (!doc || !ws || !g || g.kind !== 'variable') return;
    if (!g.calculee) {
      this.instantane('Annuler la continuité');
      rendreContinue(doc, g.colExp, doc.angleEnDegre ? 360 : 2 * Math.PI);
      ws.recalcule();
      this.modifie = true;
      this.version++;
      return;
    }
    let n = nom + 'C';
    while (ws.byName(n)) n += 'C';
    this.memoTexte = this.memoTexte.replace(/\s*$/, '') + `\n${n}=phaseC(${nom})`;
    this.miseAJour();
  }

  /**
   * Outil « Origine abscisse » (WmRegOrigine) : décale l'abscisse de la page courante de x0,
   * ou crée la constante Δx (valeur x0 sur la page) et la grandeur x0=x-Δx
   */
  changerOrigine(nomX: string, x0: number, creer: boolean) {
    const doc = this.doc, ws = this.ws;
    const g = ws?.byName(nomX);
    if (!doc || !ws || !g || g.kind !== 'variable') return;
    if (!creer) {
      if (g.calculee) {
        this.info(`${nomX} est calculée : utilisez « Crée ${nomX}0 »`, 'erreur');
        return;
      }
      this.instantane("Annuler le changement d'origine");
      const p = doc.pages[this.page];
      const v = p.valeurs[g.colExp];
      for (let i = 0; i < p.nmes; i++) v[i] -= x0;
      ws.recalcule();
      this.modifie = true;
      this.version++;
      return;
    }
    this.instantane("Annuler le changement d'origine");
    const delta = 'Δ' + nomX;
    if (!ws.byName(delta)) ajouterConstanteExp(doc, delta, g.unite);
    const k = constantesExp(doc).findIndex((c) => c.nom === delta);
    if (k >= 0) doc.pages[this.page].constValeurs[k] = x0;
    // x0, ou x00… si x0 est déjà une autre grandeur (constante t0 de Magnum par exemple)
    let nouveau = nomX + '0';
    while (ws.byName(nouveau) && ws.byName(nouveau)!.expression !== `${nomX}-${delta}`) nouveau += '0';
    if (!ws.byName(nouveau)) this.memoTexte = this.memoTexte.replace(/\s*$/, '') + `\n${nouveau}=${nomX}-${delta}`;
    doc.memoGrandeurs = this.memoTexte.split(/\r?\n/);
    this.recalculerStructure();
    this.info(`${delta} = ${x0.toPrecision(4).replace('.', ',')} sur la page ${this.page + 1} ; ${nouveau}=${nomX}-${delta}`);
  }

  /** Saisie de l'incertitude-type d'une variable expérimentale */
  setIncertitude(page: number, col: number, ligne: number, u: number) {
    const p = this.doc!.pages[page];
    if (!p.incertVar) p.incertVar = p.valeurs.map(() => new Float64Array(p.nmes).fill(NaN));
    while (p.incertVar.length < p.valeurs.length) p.incertVar.push(new Float64Array(p.nmes).fill(NaN));
    if (p.incertVar[col].length < p.nmes) {
      const c = new Float64Array(p.nmes).fill(NaN);
      c.set(p.incertVar[col]);
      p.incertVar[col] = c;
    }
    p.incertVar[col][ligne] = u;
    this.ws!.recalcule();
    this.modifie = true;
    this.version++;
  }

  /** Saisie d'une constante expérimentale (onglet Paramètres) */
  setConstante(page: number, col: number, v: number, incertitude = false) {
    const p = this.doc!.pages[page];
    if (incertitude) {
      while (p.constIncert.length <= col) p.constIncert.push(NaN);
      p.constIncert[col] = v;
    } else p.constValeurs[col] = v;
    this.ws!.recalcule();
    this.modifie = true;
    this.version++;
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

  /**
   * Fin d'une acquisition (FormDDE.ImporteDonnees / AjouteDonnees) : nouvelle page si le document
   * ouvert a les mêmes variables, sinon nouveau document
   */
  recevoirAcquisition(t: { noms: string[]; unites: string[]; colonnes: number[][] }, nom: string) {
    const exp = this.doc ? this.doc.variables.filter((v) => v.genreC === 0) : [];
    const memes = !!this.doc && exp.length === t.noms.length && exp.every((v) => t.noms.includes(v.nom));
    const cols = memes ? colonnesPourDocument(this.doc!, t) : null;
    if (this.doc && cols) {
      this.pagesModifiees(ajouterPage(this.doc, pageDepuisColonnes(this.doc, this.page, cols)));
      this.info(`Acquisition ajoutée en page ${this.page + 1}`);
    } else {
      this.charger(documentDepuisTableau(t), nom);
      this.fileHandle = null;
      this.modifie = true;
    }
    this.fenetre = 'graphe';
  }

  /** Document lu dans un fichier d'un autre format (éphémérides…) */
  recevoirFichier(doc: RegressiDoc, nom: string) {
    this.charger(doc, nom);
    this.fileHandle = null;
    this.modifie = true;
    this.fenetre = 'graphe';
  }

  /** Mesures du pointage vidéo : page ajoutée si mêmes variables, sinon nouveau document */
  recevoirDocument(nouveau: RegressiDoc, nom: string) {
    const exp = this.doc ? this.doc.variables.filter((v) => v.genreC === 0) : [];
    const noms = nouveau.variables.map((v) => v.nom);
    const memes = !!this.doc && exp.length === noms.length && exp.every((v) => noms.includes(v.nom));
    if (this.doc && memes) {
      const src = nouveau.pages[0];
      const cols = exp.map((v) => Array.from(src.valeurs[noms.indexOf(v.nom)]));
      const p = pageDepuisColonnes(this.doc, this.page, cols);
      if (src.incertVar?.length) p.incertVar = exp.map((v) => src.incertVar![noms.indexOf(v.nom)]);
      this.pagesModifiees(ajouterPage(this.doc, p));
      this.info(`Mesures ajoutées en page ${this.page + 1}`);
    } else {
      this.charger(nouveau, nom);
      this.fileHandle = null;
      this.modifie = true;
    }
    this.fenetre = 'graphe';
  }

  /** Les informations disparaissent seules ; les erreurs restent jusqu'au clic sur OK. */
  info(texte: string, type: 'info' | 'erreur' = 'info') {
    this.message = { texte, type };
    clearTimeout(this.minuterieMessage);
    if (type === 'info') {
      const duree = Math.min(8000, 3000 + texte.length * 40);
      this.minuterieMessage = setTimeout(() => {
        if (this.message?.texte === texte && this.message.type === 'info') this.message = null;
      }, duree);
    }
  }
  private minuterieMessage: ReturnType<typeof setTimeout> | undefined;
}

export const app = new AppState();
