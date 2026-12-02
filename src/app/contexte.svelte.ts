/**
 * Contexte d'une fenêtre graphique avec modélisation : graphe des variables (page courante)
 * ou graphe des paramètres (graphpar.pas : un point par page, modélisation « globale »).
 */
import { untrack } from 'svelte';
import { app } from './state.svelte';
import { lireConfigGraphe } from './graph/config';
import { newDoc, newGrandeur, newPage, type RegressiDoc } from '../core/model';
import { Workspace, type GrandeurRT } from '../core/calc/workspace';
import { Modelisation, type CalculPage } from '../core/modele/modelisation';

export interface ContexteGraphe {
  readonly parametres: boolean;
  readonly ws: Workspace | null;
  readonly modele: Modelisation | null;
  texteModele: string;
  readonly calculModele: CalculPage | null;
  traceAuto: boolean;
  axeX: string;
  axesY: string[];
  voletModele: boolean;
  afficheIncert: boolean;
  /** Superposition des pages actives (graphe des variables) */
  superposePages: boolean;
  readonly page: number;
  /** lu par les vues pour se redessiner */
  readonly version: number;
  rafraichir(): void;
  /** reconstruit tout de suite les données d'un contexte qui en garde une copie (graphe des paramètres) */
  actualiser?(): void;
  compilerModele(): void;
  lancerModele(ajuste: boolean): void;
  /** axes initiaux (à l'ouverture d'un fichier) */
  initialiserAxes(): void;
}

/** Graphe des variables : délègue à l'état global (fichier, page courante, modélisation de la page). */
let docAxes: unknown = null;
export const ctxVariables: ContexteGraphe = {
  parametres: false,
  get ws() { return app.ws; },
  get modele() { return app.modele; },
  get texteModele() { return app.texteModele; },
  set texteModele(v) { app.texteModele = v; },
  get calculModele() { return app.calculModele; },
  get traceAuto() { return app.traceAuto; },
  set traceAuto(v) { app.traceAuto = v; },
  get axeX() { return app.axeX; },
  set axeX(v) { app.axeX = v; },
  get axesY() { return app.axesY; },
  set axesY(v) { app.axesY = v; },
  get voletModele() { return app.voletModele; },
  set voletModele(v) { app.voletModele = v; },
  get afficheIncert() { return app.afficheIncert; },
  set afficheIncert(v) { app.afficheIncert = v; },
  get superposePages() { return app.superposePages; },
  set superposePages(v) {
    app.superposePages = v;
    // option 7 de la section GRAPHE VAR, pour l'enregistrement
    const o = app.doc?.fenetres.find((f) => f.name.startsWith('GRAPHE VAR'))?.subs.find((x) => x.name === 'OPTIONS');
    if (o && o.lines.length > 6) o.lines[6] = v ? '1' : '0';
    app.modifie = true;
  },
  get page() { return app.page; },
  get version() { return app.version; },
  rafraichir: () => app.version++,
  compilerModele: () => app.compilerModele(),
  lancerModele: (a: boolean) => app.lancerModele(a),
  initialiserAxes() {
    const ws = app.ws, doc = app.doc;
    if (!ws || !doc || docAxes === doc) return;
    docAxes = doc;
    const cfg = lireConfigGraphe(doc.fenetres).filter((c) => ws.byName(c.x) && ws.byName(c.y));
    const vars = ws.variables;
    app.axeX = cfg[0]?.x ?? vars[0]?.nom ?? '';
    app.axesY = cfg.length ? [...new Set(cfg.map((c) => c.y))] : vars[1] ? [vars[1].nom] : [];
    app.voletModele = doc.modelisation.some((l) => l.trim() !== '');
    const o = doc.fenetres.find((f) => f.name.startsWith('GRAPHE VAR'))?.subs.find((x) => x.name === 'OPTIONS')?.lines;
    app.superposePages = !!o && (o[6] ?? '0').trim() !== '0' && doc.pages.length > 1;
  },
};

/** Grandeurs portées sur le graphe des paramètres : constantes et paramètres de modélisation */
function grandeursParam(ws: Workspace): GrandeurRT[] {
  return ws.grandeurs.filter((g) => g.kind === 'constante' || g.kind === 'parametre' || g.kind === 'constanteGlb');
}

/**
 * Graphe des paramètres : un document dérivé dont la page unique a une ligne par page du
 * fichier, et dont les variables sont les constantes et les paramètres. Ses paramètres de
 * modélisation sont les paramètres « globaux » du fichier (NOM GLB, MODELEGLB).
 */
class ContexteParam implements ContexteGraphe {
  readonly parametres = true;
  ws = $state.raw<Workspace | null>(null);
  modele = $state.raw<Modelisation | null>(null);
  texteModele = $state('');
  calculModele = $state.raw<CalculPage | null>(null);
  traceAuto = $state(true);
  axeX = $state('');
  axesY = $state<string[]>([]);
  voletModele = $state(false);
  afficheIncert = $state(false);
  superposePages = false;
  readonly page = 0;
  private v = $state(0);
  private docSource: RegressiDoc | null = null;
  private signature = '';

  get version() {
    return this.v + app.version;
  }

  rafraichir() {
    this.v++;
  }

  /** Reconstruit ou met à jour les données à partir du fichier ; appelé quand app.version change. */
  actualiser() {
    untrack(() => this.actualiserInterne());
  }

  private actualiserInterne() {
    const src = app.ws, doc = app.doc;
    if (!src || !doc) {
      this.ws = null;
      this.modele = null;
      return;
    }
    const gs = grandeursParam(src);
    const nP = doc.pages.length;
    const signature = gs.map((g) => `${g.nom}/${g.unite}`).join(';') + '|' + nP + '|' + doc.angleEnDegre;
    const nouveauFichier = this.docSource !== doc;
    if (nouveauFichier || signature !== this.signature || !this.ws) {
      this.docSource = doc;
      this.signature = signature;
      const d = newDoc();
      d.angleEnDegre = doc.angleEnDegre;
      d.variables = gs.map((g) => ({ ...newGrandeur(g.nom), unite: g.unite }));
      d.parametres = doc.parametresGlb.map((p) => ({ nom: p.nom, unite: '' }));
      const page = newPage(gs.length, nP);
      page.paramValeurs = doc.parametresGlb.map((p) => p.valeur);
      d.pages = [page];
      d.modelisation = nouveauFichier ? (doc.modeleGlb ?? []) : this.texteModele.split(/\r?\n/);
      d.fenetres = [];
      this.remplir(d, gs);
      const ws = new Workspace(d);
      const m = new Modelisation(ws);
      if (nouveauFichier) {
        this.texteModele = d.modelisation.join('\n');
        this.voletModele = d.modelisation.some((l) => l.trim() !== '');
        const existe = (n: string) => gs.some((g) => g.nom === n);
        const cfg = lireConfigGraphe(doc.fenetres, 'GRAPHE CONST').filter((c) => existe(c.x) && existe(c.y));
        this.axeX = cfg[0]?.x ?? gs[0]?.nom ?? '';
        this.axesY = cfg.length ? [...new Set(cfg.map((c) => c.y))] : gs[1] ? [gs[1].nom] : [];
        this.calculModele = null;
      } else {
        this.axeX = gs.some((g) => g.nom === this.axeX) ? this.axeX : (gs[0]?.nom ?? '');
        this.axesY = this.axesY.filter((n) => gs.some((g) => g.nom === n));
      }
      this.ws = ws;
      this.modele = m;
      if (this.texteModele.trim()) {
        m.compiler(this.texteModele.split(/\r?\n/));
        if (m.definie) this.calculModele = m.lancer(0, false);
      }
    } else {
      this.remplir(this.ws.doc, gs);
      this.ws.recalcule();
      if (this.modele?.definie) this.calculModele = this.modele.lancer(0, false);
    }
    this.v++;
  }

  private remplir(d: RegressiDoc, gs: GrandeurRT[]) {
    const src = app.ws!;
    const page = d.pages[0];
    gs.forEach((g, k) => {
      for (let p = 0; p < page.nmes; p++) page.valeurs[k][p] = src.valeur(p, g);
    });
  }

  initialiserAxes() {
    this.actualiser();
  }

  /** Paramètres globaux et modèle recopiés dans le fichier (pour l'enregistrement). */
  private sauver() {
    const doc = app.doc, ws = this.ws;
    if (!doc || !ws) return;
    const lignes = this.texteModele.split(/\r?\n/);
    while (lignes.length && lignes[lignes.length - 1].trim() === '') lignes.pop();
    doc.modeleGlb = lignes.length ? lignes : null;
    const vals = ws.doc.pages[0].paramValeurs;
    doc.parametresGlb = ws.doc.parametres.map((p, i) => ({ nom: p.nom, valeur: vals[i] ?? NaN }));
    app.modifie = true;
  }

  compilerModele() {
    const m = this.modele;
    if (!m) return;
    m.compiler(this.texteModele.split(/\r?\n/));
    if (!m.definie) {
      this.calculModele = null;
    } else {
      const lineaire = m.modeles.every((x) => m.estLineaire(x));
      this.calculModele = m.lancer(0, lineaire);
    }
    this.sauver();
    this.v++;
  }

  lancerModele(ajuste: boolean) {
    const m = this.modele;
    if (!m) return;
    if (!m.definie) {
      this.compilerModele();
      if (!m.definie) return;
    }
    this.calculModele = m.lancer(0, ajuste);
    if (ajuste) this.sauver();
    this.v++;
  }
}

export const ctxParametres = new ContexteParam();

/**
 * Second graphe des variables (menu Graphes : « 2ième graphe à côté / en-dessous ») :
 * mêmes données et même page que le premier, axes propres, sans volet de modélisation.
 */
class ContexteSecond implements ContexteGraphe {
  readonly parametres = false;
  axeX = $state('');
  axesY = $state<string[]>([]);
  afficheIncert = $state(false);
  private docAxes: unknown = null;
  get ws() { return app.ws; }
  get modele() { return app.modele; }
  get texteModele() { return app.texteModele; }
  set texteModele(v) { app.texteModele = v; }
  get calculModele() { return app.calculModele; }
  get traceAuto() { return app.traceAuto; }
  set traceAuto(v) { app.traceAuto = v; }
  get voletModele() { return false; }
  set voletModele(_v) { /* pas de modélisation sur le second graphe */ }
  get superposePages() { return app.superposePages; }
  set superposePages(v) { ctxVariables.superposePages = v; }
  get page() { return app.page; }
  get version() { return app.version; }
  rafraichir() { app.version++; }
  compilerModele() { app.compilerModele(); }
  lancerModele(a: boolean) { app.lancerModele(a); }
  initialiserAxes() {
    const ws = app.ws, doc = app.doc;
    if (!ws || !doc) return;
    const noms = ws.variables.map((g) => g.nom);
    if (this.docAxes === doc && noms.includes(this.axeX)) return;
    this.docAxes = doc;
    // abscisse du premier graphe, ordonnée non tracée sur le premier
    this.axeX = noms.includes(app.axeX) ? app.axeX : (noms[0] ?? '');
    const libre = noms.find((n) => n !== this.axeX && !app.axesY.includes(n));
    this.axesY = libre ? [libre] : noms.filter((n) => n !== this.axeX).slice(0, 1);
  }
}

export const ctxSecond = new ContexteSecond();
