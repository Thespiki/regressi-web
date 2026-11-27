/**
 * État global de l'application (équivalent des variables globales de regmain.pas).
 */
import { newDoc, newGrandeur, newPage, type RegressiDoc } from '../core/model';
import { Workspace } from '../core/calc/workspace';
import { readRw3, writeRw3 } from '../core/rw3/document';
import { Modelisation, type CalculPage } from '../core/modele/modelisation';

export type Fenetre = 'grandeurs' | 'graphe' | 'fourier' | 'statistique' | 'grapheParam' | 'grapheEuler' | 'graphe3D';
export type OngletGrandeurs = 'parametres' | 'tableau' | 'expressions';

class AppState {
  doc = $state.raw<RegressiDoc | null>(null);
  ws = $state.raw<Workspace | null>(null);
  /** Incrémenté à chaque modification des données : les vues se redessinent. */
  version = $state(0);
  nomFichier = $state('');
  page = $state(0);
  fenetre = $state<Fenetre>('grandeurs');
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
    this.page = 0;
    this.modifie = false;
    this.memoTexte = doc.memoGrandeurs.join('\n');
    this.modele = new Modelisation(this.ws);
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

  info(texte: string, type: 'info' | 'erreur' = 'info') {
    this.message = { texte, type };
  }
}

export const app = new AppState();
