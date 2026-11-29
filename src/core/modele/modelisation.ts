/**
 * Modélisation d'une page : compilation des lignes « y(x)=expression »,
 * gestion des paramètres, ajustement et résultats affichés.
 * Port de CompileModele / ConstruitModele / LanceModele / MajResultat
 * (modele.pas, graphvar.pas) et Tmodele.CompileM (compile.pas).
 */
import { compile, CompileError, isCaracGrandeur, type Node, type SymbolRef } from '../calc/compiler';
import { isLigneComment, normaliserNom, type GrandeurRT, type PageData, type Workspace } from '../calc/workspace';
import { ajuster, type ModeleNumerique, type OptionsAjustement, type ResultatAjustement } from './ajustement';
import { chainePrec, formatNomEtUnite, paramEtPrecision, PRECISION_MAX_PARAM, type ChiffresSignif } from './affichage';
import { pStudent, pValueWald } from './student';
import { nmesMax } from '../fourier/fft';
import { deduireUnites, egales, lireUnite, nommerUnite, produit, type Unite } from './unites';

export interface ModeleCompile {
  ligne: number;
  texte: string;
  enTete: string; // « V(t) »
  y: GrandeurRT;
  x: GrandeurRT;
  ast: Node;
  /** ids des paramètres utilisés */
  params: number[];
  /** ajusté (=) ou superposé (:=) */
  ajuste: boolean;
  /** équation différentielle y'=f (1) ou y''=f (2), 0 sinon */
  ordre: 0 | 1 | 2;
  /** identifiant interne de y' dans l'expression */
  idYp?: number;
  /** y(début) : paramètre ou constante, sinon valeur expérimentale de y au début */
  y0?: GrandeurRT;
  /** y'(début) (ordre 2) */
  yp0?: GrandeurRT;
}

/** Identifiants internes des dérivées y' des équations différentielles (hors grandeurs du Workspace) */
const ID_DERIVEE = 1_000_000;

export interface LigneResultat {
  texte: string;
  couleur: 'noir' | 'rouge' | 'bleu' | number;
  info?: string;
}

export interface OptionsModelisation extends OptionsAjustement {
  incertitude: 'type' | '95' | 'les deux';
  chiffresSignif: ChiffresSignif;
  ecartRelatif: boolean; // modelePourCent
  coeffCorrel: boolean;
  pValeur: boolean;
  /** équation différentielle : y(début) ajusté comme paramètre (ajusteOrigine) */
  ajusteOrigine: boolean;
}

export const OPTIONS_DEFAUT: OptionsModelisation = {
  levenbergMarquardt: false,
  chi2: false,
  incertitude: 'type',
  chiffresSignif: 'eduscol',
  ecartRelatif: false,
  coeffCorrel: false,
  pValeur: false,
  ajusteOrigine: false,
};

export interface ErreurModele {
  ligne: number;
  message: string;
  pos: number;
  len: number;
}

/** État du dernier calcul sur une page */
export interface CalculPage {
  page: number;
  ajuste: boolean;
  resultat: ResultatAjustement | null;
  /** valeurs théoriques aux points de chaque modèle ajusté */
  theorique: Float64Array[];
  lignes: LigneResultat[];
  erreur?: string;
}

const COULEURS_MODELE = [0xff0000, 0x008000, 0x800080, 0x808000, 0x008080, 0x000080];

export class Modelisation {
  modeles: ModeleCompile[] = [];
  superposes: ModeleCompile[] = [];
  erreurs: ErreurModele[] = [];
  /** ids des paramètres manipulés sous forme 1/p */
  inverses = new Set<number>();
  /** paramètres dont l'unité a pu être déduite (éventuellement sans dimension) */
  unitesDeduites = new Set<number>();
  sinusoides: { amplitude: number; phase: number; periode: number | null; cosinus: boolean }[] = [];
  options: OptionsModelisation = { ...OPTIONS_DEFAUT };
  calcul: CalculPage | null = null;

  constructor(public ws: Workspace) {}

  get doc() {
    return this.ws.doc;
  }

  get definie() {
    return this.modeles.length > 0 && this.erreurs.length === 0;
  }

  /** Paramètres (grandeurs du Workspace) dans l'ordre du document */
  get parametres(): GrandeurRT[] {
    return this.ws.parametres.sort((a, b) => a.indexDoc - b.indexDoc);
  }

  // -------------------------------------------------------------------------
  // Compilation (CompileModele + CompileM)
  // -------------------------------------------------------------------------

  compiler(lignes: string[] = this.doc.modelisation): boolean {
    this.doc.modelisation = [...lignes];
    this.erreurs = [];
    this.modeles = [];
    this.superposes = [];
    this.calcul = null;

    // 1. Repérer les paramètres dans l'ordre d'apparition (ils sont recréés à chaque compilation).
    const noms: string[] = [];
    const nomsParam = new Set(this.doc.parametres.map((p) => p.nom));
    const passe1 = this.analyserLignes(lignes, (nom) => {
      if (!noms.includes(nom)) noms.push(nom);
      return { nom, genre: 'parametre', id: -1 - noms.indexOf(nom) };
    }, nomsParam);
    if (!passe1) return false;

    // 2. Mettre les paramètres du document à jour (valeurs reprises par nom).
    this.synchroniserParametres(noms);

    // 3. Compilation définitive avec les vrais identifiants.
    this.erreurs = [];
    const ok = this.analyserLignes(lignes, undefined, new Set());
    if (!ok) return false;
    // système différentiel couplé : chaque solution dépend de tous les paramètres du système
    const sys = this.modeles.length > 1 ? this.systeme(this.modeles[0]) : [];
    if (sys.length > 1) {
      const tous = [...new Set(sys.flatMap((m) => m.params))];
      for (const m of sys) m.params = tous;
    }
    this.deduireUnitesParametres();
    this.reperesInverses();
    this.reperesSinusoides();
    return true;
  }

  private analyserLignes(lignes: string[], creer: ((nom: string) => SymbolRef) | undefined, ignorer: Set<string>): boolean {
    this.modeles = [];
    this.superposes = [];
    // y' de chaque modèle différentiel, utilisables dans les autres équations du système
    const derivees = new Map<string, number>();
    lignes.forEach((brute, n) => {
      const t = brute.trim();
      if (isLigneComment(brute) || t.includes(':=')) return;
      const m = /^([^(=:'"[]+)(['"]+)/.exec(t);
      if (m && t.indexOf('=') > m[0].length - 1) derivees.set(normaliserNom(m[1].trim() + "'"), ID_DERIVEE + 2 * n);
    });
    lignes.forEach((brute, n) => {
      if (this.erreurs.length) return;
      if (isLigneComment(brute) || brute.trim() === '') return;
      const t = brute.trim();
      const superpose = t.includes(':=');
      const posEgal = superpose ? t.indexOf(':=') : t.indexOf('=');
      if (posEgal < 0) {
        this.erreurs.push({ ligne: n, message: 'Signe = absent', pos: 0, len: t.length });
        return;
      }
      // nom de la grandeur modélisée
      let i = 0;
      while (i < t.length && !'(=:\'"['.includes(t[i])) i++;
      const nomY = t.slice(0, i).trim();
      // « a=2 » : réglage d'un paramètre existant, ignoré (TypeDeLigne → commentaire)
      if (!superpose && (ignorer.has(nomY) || this.ws.byName(nomY)?.kind === 'parametre')) return;
      const yG = this.ws.byName(nomY);
      const resteBrut = t.slice(i, posEgal);
      if (/\[i\]/.test(resteBrut)) {
        this.erreurs.push({
          ligne: n, message: "Modèle incorrect : un modèle x[i]=… par la méthode d'Euler se traite dans la fenêtre Graphe Euler", pos: 0, len: posEgal,
        });
        return;
      }
      // y'(t)= ou y"(t)= : équation différentielle (CompileM)
      let ordre = 0;
      for (const c of resteBrut) ordre += c === "'" ? 1 : c === '"' ? 2 : 0;
      const reste = resteBrut.replace(/['"]/g, '');
      if (ordre > 2) {
        this.erreurs.push({ ligne: n, message: "Équation différentielle d'ordre supérieur à 2", pos: 0, len: posEgal });
        return;
      }
      if (!yG || yG.kind !== 'variable') {
        this.erreurs.push({ ligne: n, message: `Grandeur inconnue : ${nomY}`, pos: 0, len: nomY.length });
        return;
      }
      let xG: GrandeurRT | undefined;
      const mX = /^\(([^)]*)\)/.exec(reste);
      if (mX) {
        xG = this.ws.byName(mX[1].trim());
        if (!xG || xG.kind !== 'variable') {
          this.erreurs.push({ ligne: n, message: `Grandeur inconnue : ${mX[1]}`, pos: i + 1, len: mX[1].length });
          return;
        }
      }
      const premiere = this.ws.grandeurs.find((g) => g.kind === 'variable');
      const idYp = ID_DERIVEE + 2 * n;
      let y0: GrandeurRT | undefined;
      let yp0: GrandeurRT | undefined;
      if (ordre > 0) {
        if ((xG && xG !== premiere) || yG === premiere) {
          this.erreurs.push({
            ligne: n, message: `Équation différentielle : la variable doit être ${premiere?.nom ?? 'la première variable'}`, pos: 0, len: posEgal,
          });
          return;
        }
        xG = premiere;
        // valeurs initiales (IndexGrandeurInitiale) : grandeur existante, sinon paramètre créé
        const initiale = (nomI: string): GrandeurRT | undefined => {
          const g = this.ws.byName(nomI);
          if (g && g.kind !== 'parametre') return g;
          if (creer) {
            creer(nomI);
            return undefined;
          }
          return g;
        };
        if (!superpose ? this.options.ajusteOrigine : true) y0 = initiale(yG.nom + '0');
        if (ordre === 2) yp0 = initiale(yG.nom + "'0");
      }
      const expr = t.slice(posEgal + (superpose ? 2 : 1));
      let compiled;
      try {
        compiled = compile(expr, {
          resolve: (s) => {
            if (ordre > 0 && normaliserNom(s) === yG.nom + "'") return { nom: s, genre: 'variable', id: idYp };
            // système couplé : y' d'un autre modèle différentiel (x''=-k*sqrt(x'^2+y'^2)*x')
            const autre = ordre > 0 ? derivees.get(normaliserNom(s)) : undefined;
            if (autre !== undefined) return { nom: s, genre: 'variable', id: autre };
            const g = this.ws.byName(s);
            if (!g) return undefined;
            if (creer && g.kind === 'parametre') return undefined; // recréé dans l'ordre d'apparition
            return { nom: g.nom, genre: g.kind, id: g.id };
          },
          creerParametre: creer,
        });
      } catch (e) {
        if (e instanceof CompileError) {
          this.erreurs.push({ ligne: n, message: e.message, pos: posEgal + 1 + e.pos, len: e.len });
          return;
        }
        throw e;
      }
      if (!xG) {
        // première variable dont dépend l'expression, sinon première variable ≠ y
        xG =
          this.ws.grandeurs.find((g) => g.kind === 'variable' && g !== yG && compiled.depend.has(g.id)) ??
          this.ws.grandeurs.find((g) => g.kind === 'variable' && g !== yG);
      }
      if (!xG) {
        this.erreurs.push({ ligne: n, message: "Pas de variable pour l'abscisse du modèle", pos: 0, len: t.length });
        return;
      }
      const params = [...compiled.depend].filter((id) => id < 0 || this.ws.grandeurs.find((g) => g.id === id)?.kind === 'parametre');
      for (const g of [y0, yp0]) if (g?.kind === 'parametre' && !params.includes(g.id)) params.unshift(g.id);
      const m: ModeleCompile = {
        ligne: n, texte: t, enTete: t.slice(0, posEgal).trim(), y: yG, x: xG, ast: compiled.ast, params, ajuste: !superpose,
        ordre: ordre as 0 | 1 | 2, idYp: ordre > 0 ? idYp : undefined, y0, yp0,
      };
      (superpose ? this.superposes : this.modeles).push(m);
    });
    return this.erreurs.length === 0;
  }

  /** Comme Regressi : la liste des paramètres suit l'ordre d'apparition ; valeurs reprises par nom. */
  private synchroniserParametres(noms: string[]) {
    const doc = this.doc;
    const anciens = doc.parametres.map((p) => p.nom);
    const identique = anciens.length === noms.length && anciens.every((n, i) => n === noms[i]);
    if (identique) return;
    const unites = new Map(doc.parametres.map((p) => [p.nom, p.unite]));
    doc.parametres = noms.map((nom) => ({ nom, unite: unites.get(nom) ?? '' }));
    for (const page of doc.pages) {
      const remap = (vals: number[]) => noms.map((nom) => {
        const k = anciens.indexOf(nom);
        return k >= 0 ? (vals[k] ?? NaN) : NaN;
      });
      page.paramValeurs = remap(page.paramValeurs);
      page.paramIncert = remap(page.paramIncert);
      page.paramStdev = remap(page.paramStdev);
    }
    this.ws.rebuild();
  }

  private deduireUnitesParametres() {
    const connues = new Map<number, Unite>();
    const angle = this.ws.angle.degres ? '°' : 'rad';
    for (const g of this.ws.grandeurs) {
      if (g.kind === 'parametre') continue;
      // une grandeur calculée sans unité indiquée a une unité inconnue (pas forcément sans dimension)
      if (g.unite === '' && g.calculee) continue;
      const u = lireUnite(g.unite);
      if (u) connues.set(g.id, u);
    }
    const inconnus = new Set(this.parametres.map((p) => p.id));
    for (const m of [...this.modeles, ...this.superposes]) {
      const uy = connues.get(m.y.id);
      const ux = connues.get(m.x.id);
      if (m.ordre > 0) {
        // y' = y/t, y'' = y/t² ; y0 a l'unité de y, y'0 celle de y'
        const up = uy && ux ? produit(uy, ux, -1) : undefined;
        if (up) connues.set(m.idYp!, up);
        for (const [g, u] of [[m.y0, uy], [m.yp0, up]] as const) {
          if (g && u && inconnus.has(g.id)) {
            connues.set(g.id, u);
            inconnus.delete(g.id);
          }
        }
        deduireUnites(m.ast, uy && ux ? produit(uy, ux, -m.ordre) : undefined, connues, inconnus, angle);
      } else deduireUnites(m.ast, uy, connues, inconnus, angle);
    }
    this.unitesDeduites.clear();
    for (const p of this.parametres) {
      const u = connues.get(p.id);
      if (u) {
        this.unitesDeduites.add(p.id);
        p.unite = nommerUnite(u);
        this.doc.parametres[p.indexDoc].unite = p.unite;
      }
    }
  }

  /** SetParamInverse : p n'apparaît qu'en diviseur (x/τ) → recherche sur 1/p, plus stable. */
  private reperesInverses() {
    this.inverses.clear();
    const diviseur = new Map<number, boolean>();
    const voir = (n: Node, enDiviseur: boolean) => {
      switch (n.k) {
        case 'sym':
          if (this.parametres.some((p) => p.id === n.s.id)) diviseur.set(n.s.id, (diviseur.get(n.s.id) ?? true) && enDiviseur);
          return;
        case 'op':
          voir(n.l, false);
          voir(n.r, n.op === '/');
          return;
        case 'fn': voir(n.a, false); return;
        case 'if': voir(n.t, false); voir(n.p, false); voir(n.n, false); return;
        case 'pw': n.tests.forEach((x) => voir(x, false)); n.values.forEach((x) => voir(x, false)); voir(n.els, false); return;
      }
    };
    for (const m of this.modeles) if (m.ordre === 0) voir(m.ast, false);
    for (const [id, d] of diviseur) if (d) this.inverses.add(id);
  }

  /** SetSinusoide : y=a+b*sin(2*pi*t/T+phi) → amplitude, phase, période à normaliser après ajustement. */
  private reperesSinusoides() {
    this.sinusoides = [];
    for (const m of this.modeles) {
      if (m.ordre > 0) continue;
      const e = m.texte.slice(m.texte.indexOf('=') + 1);
      const E = e.toUpperCase();
      let pos = E.indexOf('*SIN(');
      let cosinus = false;
      if (pos < 0) {
        pos = E.indexOf('*COS(');
        cosinus = pos >= 0;
      }
      if (pos <= 0) continue;
      let k = pos - 1;
      let nomA = '';
      while (k >= 0 && isCaracGrandeur(e[k])) nomA = e[k--] + nomA;
      const amp = this.parametres.find((p) => p.nom === nomA);
      if (!amp) continue;
      let prof = 0, fin = pos + 4;
      for (let j = pos + 4; j < e.length; j++) {
        if (e[j] === '(') prof++;
        if (e[j] === ')') {
          prof--;
          if (prof === 0) {
            fin = j;
            break;
          }
        }
      }
      const arg = e.slice(pos + 5, fin);
      let ps = arg.indexOf('+');
      if (ps < 0) ps = arg.indexOf('-');
      if (ps < 0) continue;
      let nomP = '';
      for (let j = ps + 1; j < arg.length && isCaracGrandeur(arg[j]); j++) nomP += arg[j];
      const phase = this.parametres.find((p) => p.nom === nomP);
      if (!phase) continue;
      const x = m.x.nom;
      let periode: GrandeurRT | undefined;
      const mT = new RegExp(`${x}/([\\w\\u0370-\\u03FF']+)`).exec(arg) ?? new RegExp(`([\\w\\u0370-\\u03FF']+)\\*${x}\\b`).exec(arg);
      if (mT) periode = this.parametres.find((p) => p.nom === mT[1]);
      periode ??= this.parametres.find((p) => p !== amp && p !== phase && /^[TtFfωΩ]/.test(p.nom));
      this.inverses.delete(phase.id);
      if (periode) this.inverses.delete(periode.id);
      this.sinusoides.push({ amplitude: amp.id, phase: phase.id, periode: periode?.id ?? null, cosinus });
    }
  }

  // -------------------------------------------------------------------------
  // Calcul (LanceModele / EffectueModele)
  // -------------------------------------------------------------------------

  /** Bornes du modèle m sur la page (DEBUT / FIN du fichier) */
  bornes(p: number, m: number): [number, number] {
    const page = this.doc.pages[p];
    const n = page.nmes;
    let d = page.debut[m] ?? 0;
    let f = page.fin[m] ?? n - 1;
    if (!Number.isFinite(d) || d < 0 || d >= n) d = 0;
    if (!Number.isFinite(f) || f < 0 || f >= n) f = n - 1;
    if (f < d) [d, f] = [f, d];
    return [d, f];
  }

  setBornes(p: number, m: number, d: number, f: number) {
    const page = this.doc.pages[p];
    page.debut[m] = Math.min(d, f);
    page.fin[m] = Math.max(d, f);
  }

  /** Points utilisés par un modèle : x et y définis entre les bornes. */
  points(p: number, mi: number): number[] {
    const m = this.modeles[mi];
    const [d, f] = this.bornes(p, mi);
    const X = this.ws.colonne(p, m.x)!;
    const Y = this.ws.colonne(p, m.y)!;
    const r: number[] = [];
    for (let i = d; i <= f; i++) if (Number.isFinite(X?.[i]) && Number.isFinite(Y?.[i])) r.push(i);
    return r;
  }

  valeurParam(p: number, g: GrandeurRT): number {
    return this.doc.pages[p].paramValeurs[g.indexDoc] ?? NaN;
  }

  setValeurParam(p: number, g: GrandeurRT, v: number) {
    this.doc.pages[p].paramValeurs[g.indexDoc] = v;
  }

  /** VerifParametres : valeur initiale = page précédente, première page, ou ordre de grandeur. */
  verifierParametres(p: number) {
    const pages = this.doc.pages;
    for (const g of this.parametres) {
      let v = pages[p].paramValeurs[g.indexDoc];
      if (!Number.isFinite(v) && p > 0) v = pages[p - 1].paramValeurs[g.indexDoc];
      if (!Number.isFinite(v)) v = pages[0].paramValeurs[g.indexDoc];
      if (!Number.isFinite(v)) v = this.ordreDeGrandeur(g, p);
      pages[p].paramValeurs[g.indexDoc] = v;
    }
  }

  /** Tgrandeur.OrdreDeGrandeur : moyenne des |valeurs| de la première grandeur de même unité. */
  ordreDeGrandeur(param: GrandeurRT, p: number): number {
    const u = lireUnite(param.unite);
    if (!u || param.unite === '') return 1;
    for (const g of this.ws.grandeurs) {
      if (g.kind === 'parametre') continue;
      const ug = lireUnite(g.unite);
      if (!ug || !egales(u, ug)) continue;
      if (g.kind === 'variable') {
        const col = this.ws.colonne(p, g);
        if (!col || col.length === 0) continue;
        let s = 0;
        for (const v of col) if (Number.isFinite(v)) s += Math.abs(v);
        const r = s / col.length;
        if (Number.isFinite(r) && r !== 0) return r;
      } else {
        let s = 0;
        for (let k = 0; k < this.doc.pages.length; k++) s += Math.abs(this.ws.valeur(k, g));
        const r = s / this.doc.pages.length;
        if (Number.isFinite(r) && r !== 0) return r;
      }
    }
    return 1;
  }

  private valeursParams(p: number): Float64Array {
    return Float64Array.from(this.parametres, (g) => this.valeurParam(p, g));
  }

  /** Valeur d'un modèle en un point i de la page, éventuellement pour une abscisse imposée. */
  evaluer(m: ModeleCompile, p: number, i: number, params?: ArrayLike<number>, x?: number): number {
    if (m.ordre > 0) return this.solutionDiff(m, p, params)[i] ?? NaN;
    const s = new Map<number, number>();
    const ps = this.parametres;
    ps.forEach((g, k) => s.set(g.id, params ? params[k] : this.valeurParam(p, g)));
    if (x !== undefined) s.set(m.x.id, x);
    return this.ws.evaluerAvec(m.ast, p, i, s);
  }

  /** Dernière solution calculée par modèle différentiel (même page, mêmes paramètres et mêmes données) */
  private cacheDiff = new Map<ModeleCompile, { page: PageData; cle: string; bornes: string; y: Float64Array[] }>();

  /**
   * Solution d'une équation différentielle entre les bornes du modèle (NaN ailleurs).
   * Port de EquationDiff1 / EquationDiff2 (systdiff.pas) : Runge-Kutta d'ordre 4 partant du début,
   * un pas par intervalle à l'ordre 1, jusqu'à 10 sous-pas à l'ordre 2 (NmesMax / nombre d'intervalles) ; les autres variables
   * de l'équation prennent la valeur du point de mesure le plus proche (SetTemps).
   */
  /**
   * Modèles résolus ensemble (IsModeleSysteme) : plusieurs équations différentielles du même ordre,
   * sur des grandeurs différentes, sans autre modèle (x''=f(x',y') ; y''=g(x',y')).
   */
  private systeme(m: ModeleCompile): ModeleCompile[] {
    if (m.ordre === 0 || !this.modeles.includes(m)) return [m];
    const diff = this.modeles.filter((x) => x.ordre > 0);
    if (diff.length < 2 || diff.length !== this.modeles.length || diff.some((x) => x.ordre !== m.ordre)) return [m];
    if (new Set(diff.map((x) => x.y.id)).size !== diff.length) return [m];
    return diff;
  }

  solutionDiff(m: ModeleCompile, p: number, params?: ArrayLike<number>): Float64Array {
    const sys = this.systeme(m);
    const k = sys.indexOf(m);
    const ps = this.parametres;
    const vals = Array.from(ps, (g, j) => (params ? params[j] : this.valeurParam(p, g)));
    const mi = this.modeles.indexOf(sys[0]);
    const n = this.doc.pages[p].nmes;
    const [d, f] = mi >= 0 ? this.bornes(p, mi) : [0, n - 1];
    const page = this.ws.pages[p];
    const cle = vals.join(',');
    const bornes = d + ':' + f;
    const c = this.cacheDiff.get(sys[0]);
    if (c && c.page === page && c.cle === cle && c.bornes === bornes && c.y.length === sys.length) return c.y[k];
    const outs = sys.map(() => new Float64Array(n).fill(NaN));
    this.cacheDiff.set(sys[0], { page, cle, bornes, y: outs });
    const T = this.ws.colonne(p, m.x);
    const Ys = sys.map((x) => this.ws.colonne(p, x.y));
    if (!T || Ys.some((y) => !y) || f <= d) return outs[k];
    const s = new Map<number, number>();
    ps.forEach((g, j) => s.set(g.id, vals[j]));
    const valeurDe = (g: GrandeurRT | undefined, defaut: number) => {
      if (!g) return defaut;
      if (g.kind === 'parametre') return s.get(g.id) ?? NaN;
      return g.kind === 'variable' ? (this.ws.colonne(p, g)?.[d] ?? NaN) : this.ws.valeur(p, g);
    };
    const ordre = m.ordre;
    let y = sys.map((x, j) => valeurDe(x.y0, Ys[j]![d]));
    let yp = sys.map((x) => (ordre === 2 ? valeurDe(x.yp0, NaN) : NaN));
    // SetTemps : ligne de mesure la plus proche de t (abscisses supposées régulières)
    const t0 = T[0], tN = T[n - 1];
    const ligne = (t: number) => {
      let i = Math.round(((n - 1) * (t - t0)) / (tN - t0));
      if (!(i >= 0)) i = 0;
      else if (i >= n) i = n - 1;
      return i;
    };
    const F = (t: number, yy: number[], yyp: number[]) => {
      s.set(m.x.id, t);
      sys.forEach((x, j) => {
        s.set(x.y.id, yy[j]);
        s.set(x.idYp!, yyp[j]);
      });
      const l = ligne(t);
      return sys.map((x) => this.ws.evaluerAvec(x.ast, p, l, s));
    };
    const plus = (a: number[], h: number, b: number[]) => a.map((v, j) => v + h * b[j]);
    const rk = (a: number[], b1: number[], b2: number[], b3: number[], b4: number[], h2: number) =>
      a.map((v, j) => v + (h2 * (b1[j] + 2 * b2[j] + 2 * b3[j] + b4[j])) / 3);
    sys.forEach((_, j) => (outs[j][d] = y[j]));
    if (ordre === 1) {
      for (let i = d; i < f; i++) {
        const t = T[i];
        const h2 = (T[i + 1] - t) / 2;
        const k1 = F(t, y, yp);
        const k2 = F(t + h2, plus(y, h2, k1), yp);
        const k3 = F(t + h2, plus(y, h2, k2), yp);
        const k4 = F(t + 2 * h2, plus(y, 2 * h2, k3), yp);
        y = rk(y, k1, k2, k3, k4, h2);
        sys.forEach((_, j) => (outs[j][i + 1] = y[j]));
      }
      return outs[k];
    }
    // ordre 2 : sous-pas (GetNbre avec NmesMax, taille des tableaux : 2048 au moins, puissance de 2)
    const nbre = f - d;
    const tailleMax = nmesMax(Math.max(0, ...this.ws.pages.map((x) => x.nmes)));
    const pas = Math.min(10, Math.max(1, Math.floor(tailleMax / nbre)));
    const total = nbre * pas;
    const X = new Float64Array(total + 1);
    for (let i = d; i < f; i++) {
      const h = (T[i + 1] - T[i]) / pas;
      for (let j = 0; j < pas; j++) X[j + (i - d) * pas] = T[i] + j * h;
    }
    X[total] = T[f];
    for (let i = 0; i < total; i++) {
      const t = X[i];
      const h2 = (X[i + 1] - t) / 2;
      // Calc : (valeur, dérivée) à chaque étape
      const a1 = F(t, y, yp);
      const y2 = plus(y, h2, yp), yp2 = plus(yp, h2, a1);
      const a2 = F(t + h2, y2, yp2);
      const y3 = plus(y, h2, yp2), yp3 = plus(yp, h2, a2);
      const a3 = F(t + h2, y3, yp3);
      const y4 = plus(y, 2 * h2, yp3), yp4 = plus(yp, 2 * h2, a3);
      const a4 = F(t + 2 * h2, y4, yp4);
      y = rk(y, yp, yp2, yp3, yp4, h2);
      yp = rk(yp, a1, a2, a3, a4, h2);
      if ((i + 1) % pas === 0) sys.forEach((_, j) => (outs[j][d + (i + 1) / pas] = y[j]));
    }
    return outs[k];
  }

  /** Lance la modélisation de la page p (ajuste = bouton « Ajuster »). */
  lancer(p: number, ajuste: boolean): CalculPage {
    const calcul: CalculPage = { page: p, ajuste, resultat: null, theorique: [], lignes: [] };
    this.calcul = calcul;
    if (!this.definie) {
      calcul.erreur = this.erreurs[0]?.message ?? 'Pas de modèle';
      return calcul;
    }
    this.verifierParametres(p);
    const ps = this.parametres;
    const idx = new Map(ps.map((g, k) => [g.id, k]));
    const inverse = ps.map((g) => this.inverses.has(g.id));

    // Modèles indépendants (aucun paramètre commun) : ajustés séparément (EffectueModeleMono)
    const groupes: number[][] = [];
    this.modeles.forEach((m, mi) => {
      const g = groupes.find((gr) => gr.some((k) => this.modeles[k].params.some((id) => m.params.includes(id))));
      if (g) g.push(mi);
      else groupes.push([mi]);
    });

    const params = this.valeursParams(p);
    let dernier: ResultatAjustement | null = null;
    const agrege: ResultatAjustement = {
      ok: true, params, incert: new Float64Array(ps.length).fill(NaN), incert95: new Float64Array(ps.length).fill(NaN), covariance: [],
      sigmaY: [], precision: [], chi2Relatif: [], ddl: [], iterations: 0, stable: true,
    };
    for (const groupe of groupes) {
      const nums: ModeleNumerique[] = groupe.map((mi) => {
        const m = this.modeles[mi];
        const pts = this.points(p, mi);
        const Y = this.ws.colonne(p, m.y)!;
        const incY = this.incertitudes(p, m.y);
        return {
          y: Float64Array.from(pts, (i) => Y[i]),
          uy: incY ? Float64Array.from(pts, (i) => incY[i]) : undefined,
          depend: m.params.map((id) => idx.get(id)!).filter((k) => k !== undefined),
          calcule: (pr, out) => {
            // Comme Regressi (calculFonction) : une erreur de calcul est permise, le point est ignoré
            let erreurs = 0;
            for (let j = 0; j < pts.length; j++) {
              const v = this.evaluer(m, p, pts[j], pr);
              if (!Number.isFinite(v)) {
                if (++erreurs > 1) return false;
                out[j] = NaN;
              } else out[j] = v;
            }
            return true;
          },
        };
      });
      const systeme = groupe.length > 1 && this.systeme(this.modeles[groupe[0]]).length > 1;
      const r = ajuster(nums, params, inverse, ajuste, { ...this.options, systeme });
      dernier = r;
      params.set(r.params);
      groupe.forEach((mi, j) => {
        agrege.sigmaY[mi] = r.sigmaY[j];
        agrege.precision[mi] = r.precision[j];
        agrege.chi2Relatif[mi] = r.chi2Relatif[j];
        agrege.ddl[mi] = r.ddl[j];
      });
      for (const k of new Set(nums.flatMap((n) => n.depend))) {
        agrege.incert[k] = r.incert[k];
        agrege.incert95[k] = r.incert95[k];
      }
      agrege.iterations = Math.max(agrege.iterations, r.iterations);
      agrege.stable &&= r.stable;
      if (!r.ok) {
        agrege.ok = false;
        agrege.erreur = r.erreur;
        break;
      }
      if (r.avertissement) agrege.avertissement = r.avertissement;
    }
    if (ajuste && agrege.ok) this.normaliserSinusoides(params);
    agrege.params = params;
    calcul.resultat = agrege;
    if (!agrege.ok) {
      calcul.erreur = agrege.erreur;
      if (dernier) this.majTheorique(calcul, p);
      calcul.lignes = this.lignesResultat(calcul, p);
      return calcul;
    }
    // Enregistrement dans la page (VALEUR / INCERT / STDEV PARAM)
    const page = this.doc.pages[p];
    ps.forEach((g, k) => {
      page.paramValeurs[g.indexDoc] = params[k];
      if (ajuste) {
        page.paramIncert[g.indexDoc] = agrege.incert[k];
        page.paramStdev[g.indexDoc] = agrege.incert95[k];
      }
    });
    this.ws.recalcule(); // grandeurs du mémo qui utilisent les paramètres
    this.majTheorique(calcul, p);
    calcul.lignes = this.lignesResultat(calcul, p);
    return calcul;
  }

  private incertitudes(p: number, g: GrandeurRT): Float64Array | undefined {
    return this.ws.colonneIncertitude(p, g);
  }

  private majTheorique(calcul: CalculPage, p: number) {
    calcul.theorique = this.modeles.map((m) => {
      const n = this.doc.pages[p].nmes;
      const t = new Float64Array(n).fill(NaN);
      const [d, f] = this.bornes(p, this.modeles.indexOf(m));
      for (let i = d; i <= f; i++) t[i] = this.evaluer(m, p, i);
      return t;
    });
  }

  private normaliserSinusoides(params: Float64Array) {
    const k = (id: number) => this.parametres.findIndex((g) => g.id === id);
    const demiTour = this.doc.angleEnDegre ? 180 : Math.PI;
    const versRad = this.doc.angleEnDegre ? Math.PI / 180 : 1;
    for (const s of this.sinusoides) {
      const a = k(s.amplitude), ph = k(s.phase), T = s.periode === null ? -1 : k(s.periode);
      if (params[a] < 0) {
        params[a] = -params[a];
        params[ph] += demiTour;
      }
      if (T >= 0 && params[T] < 0) params[ph] = s.cosinus ? -params[ph] : -params[ph] + demiTour;
      const r = params[ph] * versRad;
      params[ph] = Math.atan2(Math.sin(r), Math.cos(r)) / versRad;
      if (T >= 0) params[T] = Math.abs(params[T]);
    }
  }

  // -------------------------------------------------------------------------
  // Résultats (MajResultat)
  // -------------------------------------------------------------------------

  private lignesResultat(calcul: CalculPage, p: number): LigneResultat[] {
    const L: LigneResultat[] = [];
    const r = calcul.resultat;
    const o = this.options;
    let couleur: LigneResultat['couleur'] = 'noir';
    const ajoute = (texte: string, info?: string) => L.push({ texte, couleur, info });
    if (calcul.erreur) {
      couleur = 'rouge';
      ajoute(calcul.erreur);
      return L;
    }
    if (!r) return L;
    const multi = this.modeles.length > 1;
    const coul = (mi: number): LigneResultat['couleur'] => (multi ? COULEURS_MODELE[mi % COULEURS_MODELE.length] : 'noir');
    const chi2 = !!o.chi2 && r.chi2Relatif.some((c) => Number.isFinite(c));
    if (o.ecartRelatif) {
      couleur = 'noir';
      ajoute('Ecart relatif données-modèle ');
      this.modeles.forEach((m, mi) => {
        couleur = coul(mi);
        ajoute('  ' + m.enTete + ' : ' + chainePrec(r.precision[mi]));
      });
    }
    if (!chi2) {
      couleur = 'noir';
      ajoute('Ecart-type données-modèle ');
      this.modeles.forEach((m, mi) => {
        couleur = coul(mi);
        ajoute(formatNomEtUnite(m.y.nom, r.sigmaY[mi], m.y.unite));
      });
    }
    this.modeles.forEach((m, mi) => {
      couleur = coul(mi);
      if (chi2) ajoute('Chi2/(N-p)=' + r.chi2Relatif[mi].toPrecision(3).replace('.', ','), 'Devrait être proche de 1');
      else if (o.coeffCorrel && this.estLineaire(m)) {
        const c = this.correlation(p, mi);
        ajoute('Coeff. corrélation r=' + c.toFixed(5).replace('.', ','));
        ajoute('Coeff. détermination r²=' + (c * c).toFixed(5).replace('.', ','));
      }
    });
    if (calcul.ajuste) {
      const ps = this.parametres;
      const ligneParam = (k: number, type: boolean) => {
        const g = ps[k];
        const u = type ? r.incert[k] : r.incert95[k];
        return paramEtPrecision(g.nom, r.params[k], u, g.unite, g.unite !== '' || this.unitesDeduites.has(g.id), true, o.chiffresSignif, this.unitesDeduites.has(g.id));
      };
      if (o.incertitude !== 'type') {
        couleur = 'noir';
        ajoute('Intervalle de confiance à 95%');
        ps.forEach((_, k) => {
          ajoute(ligneParam(k, false));
          if (Math.abs(r.incert95[k] / r.params[k]) < PRECISION_MAX_PARAM) {
            couleur = 'rouge';
            ajoute('Marche trop bien ?');
            couleur = 'noir';
          }
        });
      }
      if (!o.pValeur) {
        couleur = 'rouge';
        const ddl = (r.ddl[0] ?? 1) - 1;
        ps.forEach((g, k) => {
          const z = Math.abs(r.params[k] / r.incert[k]);
          const test = pStudent(ddl, z);
          if (test > 0.05) ajoute(g.nom + '=0 ?', `H0 : ${g.nom}=0\nProba(modélisation|H0) = ${chainePrec(test)}`);
          else if (test === 0 && z < 1) ajoute(g.nom + '=0 ?', `${g.nom} : incertitude>valeur !`);
        });
      }
      if (o.incertitude !== '95') {
        couleur = 'noir';
        ajoute('Incertitude-type');
        ps.forEach((_, k) => {
          ajoute(ligneParam(k, true));
          if (Math.abs(r.incert[k] / r.params[k]) < PRECISION_MAX_PARAM) {
            couleur = 'rouge';
            ajoute('Marche trop bien ?');
            couleur = 'noir';
          }
        });
      }
      // VerifAleatoire : répartition des résidus (test des suites de Wald-Wolfowitz)
      this.modeles.forEach((m, mi) => {
        const [d, f] = this.bornes(p, mi);
        if (!(f < d + 256 && f > d + 8)) return;
        const Y = this.ws.colonne(p, m.y)!;
        const th = calcul.theorique[mi];
        let runs = 0, npos = 0, nneg = 0, prev = true;
        for (let i = d; i <= f; i++) {
          if (!Number.isFinite(Y[i]) || !Number.isFinite(th[i])) continue;
          const neg = th[i] < Y[i];
          if (neg) {
            nneg++;
            if (i > d && !prev) runs++;
          } else {
            npos++;
            if (i > d && prev) runs++;
          }
          prev = neg;
        }
        runs++;
        const probleme = runs < 2 || nneg < 2 || npos < 2 || pValueWald(runs, nneg, npos) < 0.05;
        if (probleme) {
          couleur = 'rouge';
          ajoute('Résidus aléatoires ?', 'Répartition "particulière" des résidus');
        }
      });
    } else {
      couleur = 'rouge';
      ajoute("Résultat d'un réglage manuel");
      ajoute('des paramètres. Pour optimiser,');
      ajoute('cliquer sur ajuster');
    }
    if (r.avertissement) {
      couleur = 'rouge';
      ajoute(r.avertissement);
    }
    return L;
  }

  estLineaire(m: ModeleCompile): boolean {
    return m.ordre === 0 && m.ast.k === 'op' && (m.ast.op === '+' || m.ast.op === '*') && m.params.length <= 2;
  }

  private correlation(p: number, mi: number): number {
    const m = this.modeles[mi];
    const X = this.ws.colonne(p, m.x)!, Y = this.ws.colonne(p, m.y)!;
    const pts = this.points(p, mi);
    let sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0;
    for (const i of pts) {
      sx += X[i]; sy += Y[i]; sxx += X[i] * X[i]; syy += Y[i] * Y[i]; sxy += X[i] * Y[i];
    }
    const n = pts.length;
    return (n * sxy - sx * sy) / Math.sqrt((n * sxx - sx * sx) * (n * syy - sy * sy));
  }
}
