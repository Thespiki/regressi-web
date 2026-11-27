/**
 * Moteur de calcul d'un document : compile le mémo « Grandeurs » et calcule
 * toutes les pages. Port simplifié de TFValeurs.CompileP (valeurs.pas) et
 * du calcul des pages (compile.pas / genere.pas).
 */
import { GenreCalcul, variablesExp, constantesExp, type RegressiDoc } from '../model';
import { compile, CompileError, type Compiled, type Genre, type Node, type SymbolRef, isLettre, isCaracGrandeur } from './compiler';
import { FONCTIONS, delphiRound, type AngleMode } from './mathfn';
import { deriveeGauss } from './derivee';
import { ecrireUnite, lireUnite, produit, uniteExpression, type Unite } from '../modele/unites';
import { integrerSysteme, type MembreSysteme } from './equadiff';

export type Kind = 'variable' | 'constante' | 'constanteGlb' | 'parametre';

export interface GrandeurRT {
  id: number;
  nom: string;
  unite: string;
  kind: Kind;
  /** Vrai si la grandeur est calculée par une expression du mémo */
  calculee: boolean;
  expression: string;
  compiled: Compiled | null;
  /** Indice dans doc.variables / doc.constantes / doc.parametres (-1 si créée par le mémo seulement) */
  indexDoc: number;
  /** Colonne dans page.valeurs pour une variable expérimentale */
  colExp: number;
  /** Ligne du mémo qui la définit */
  ligneMemo: number;
  /** Unité imposée (mémo « _unité » ou saisie), sinon déduite de l'expression */
  uniteImposee?: boolean;
  /** Expressions d'incertitude de type A et B (grandeurs expérimentales) */
  uA?: Compiled | null;
  uB?: Compiled | null;
  /** Équation différentielle y' = f ou y'' = f portée par la grandeur y (compiled = f) */
  diff?: { ordre: 1 | 2; idP1: number; idP2?: number };
  /** Dérivée y' ou y'' calculée par l'équation différentielle de la grandeur d'id deDiff */
  deDiff?: number;
  /** Méthode d'Euler : définition récurrente x[i] = f(x[i-1]…) */
  euler?: boolean;
}

/** Nom d'une grandeur avec x" écrit x'' */
export function normaliserNom(nom: string): string {
  return nom.replace(/"/g, "''");
}

export interface MemoErreur {
  ligne: number;
  message: string;
  pos: number;
  len: number;
}

export interface PageData {
  nmes: number;
  vars: Map<number, Float64Array>;
  consts: Map<number, number>;
  /** incertitudes-types (variables : par ligne ; constantes : une valeur) */
  incerts: Map<number, Float64Array>;
  incertsC: Map<number, number>;
}

export class Workspace {
  grandeurs: GrandeurRT[] = [];
  erreurs: MemoErreur[] = [];
  pages: PageData[] = [];
  /** Valeurs des constantes globales (indépendantes de la page) */
  constGlb = new Map<number, number>();
  angle: AngleMode;

  constructor(public doc: RegressiDoc) {
    this.angle = { degres: doc.angleEnDegre };
    this.rebuild();
  }

  // -------------------------------------------------------------------------
  get variables() {
    return this.grandeurs.filter((g) => g.kind === 'variable');
  }
  get constantes() {
    return this.grandeurs.filter((g) => g.kind === 'constante' || g.kind === 'constanteGlb');
  }
  get parametres() {
    return this.grandeurs.filter((g) => g.kind === 'parametre');
  }
  byName(nom: string) {
    return this.grandeurs.find((g) => g.nom === nom);
  }

  /** Reconstruit les grandeurs à partir du document, compile le mémo et calcule. */
  rebuild() {
    const doc = this.doc;
    this.angle.degres = doc.angleEnDegre;
    this.grandeurs = [];
    this.erreurs = [];
    let id = 0;
    const expCols = new Map(variablesExp(doc).map((v, i) => [v, i]));
    doc.variables.forEach((v, i) => {
      this.grandeurs.push({
        id: id++, nom: normaliserNom(v.nom), unite: v.unite, kind: 'variable',
        calculee: v.genreC !== GenreCalcul.experimentale && v.genreC !== GenreCalcul.texte,
        expression: '', compiled: null, indexDoc: i, colExp: expCols.get(v) ?? -1, ligneMemo: -1,
      });
    });
    const cexp = constantesExp(doc);
    doc.constantes.forEach((c, i) => {
      this.grandeurs.push({
        id: id++, nom: normaliserNom(c.nom), unite: c.unite, kind: 'constante', calculee: c.genreC !== GenreCalcul.experimentale,
        expression: '', compiled: null, indexDoc: i, colExp: cexp.indexOf(c), ligneMemo: -1,
      });
    });
    doc.parametres.forEach((p, i) => {
      this.grandeurs.push({
        id: id++, nom: p.nom, unite: p.unite, kind: 'parametre', calculee: false,
        expression: '', compiled: null, indexDoc: i, colExp: -1, ligneMemo: -1,
      });
    });
    this.compileMemo();
    this.compileIncertitudes();
    this.recalcule();
  }

  /** Expressions d'incertitude des grandeurs expérimentales (CompileIncertitude). */
  private compileIncertitudes() {
    const doc = this.doc;
    const ctx = {
      resolve: (s: string) => {
        const r = this.byName(s);
        return r ? this.symbolOf(r) : undefined;
      },
    };
    const comp = (e: string) => {
      if (!e || !e.trim()) return null;
      try {
        return compile(e, ctx);
      } catch {
        return null;
      }
    };
    for (const g of this.grandeurs) {
      if (g.calculee || g.indexDoc < 0) continue;
      const src = g.kind === 'variable' ? doc.variables[g.indexDoc] : g.kind === 'constante' ? doc.constantes[g.indexDoc] : undefined;
      if (!src) continue;
      g.uA = comp(src.incertA);
      g.uB = comp(src.incertB);
    }
  }

  private symbolOf(g: GrandeurRT): SymbolRef {
    const genre: Genre = g.kind === 'parametre' ? 'parametre' : g.kind;
    return { nom: g.nom, genre, id: g.id };
  }

  /** Port de CompileP / CompileLigneG */
  compileMemo() {
    const lignes = this.doc.memoGrandeurs;
    const definies = new Set<number>();
    // Grandeurs utilisables avant leur ligne : équations différentielles (systèmes couplés) et x[i]=
    const predeclarees = new Set<number>();
    const lignesDiff = new Map<number, { base: GrandeurRT; p1: GrandeurRT; p2?: GrandeurRT; ordre: 1 | 2 }>();
    const lignesEuler = new Map<number, GrandeurRT>();
    const lignesIgnorees = new Set<number>();
    const nouvelleId = () => (this.grandeurs.length ? Math.max(...this.grandeurs.map((x) => x.id)) + 1 : 0);
    const declarer = (nom: string, n: number): GrandeurRT | null => {
      const g = this.byName(nom);
      if (g) {
        if (!g.calculee || g.kind !== 'variable') {
          this.erreurs.push({ ligne: n, message: `${nom} existe déjà (grandeur expérimentale)`, pos: 0, len: nom.length });
          return null;
        }
        return g;
      }
      const ng: GrandeurRT = {
        id: nouvelleId(), nom, unite: '', kind: 'variable', calculee: true, expression: '', compiled: null,
        indexDoc: -1, colExp: -1, ligneMemo: n,
      };
      this.grandeurs.push(ng);
      return ng;
    };
    for (const g of this.grandeurs) {
      delete g.diff;
      delete g.deDiff;
      delete g.euler;
    }
    for (let n = 0; n < lignes.length; n++) {
      if (isLigneComment(lignes[n])) continue;
      const t = lignes[n].trim();
      const posEgal = t.indexOf('=');
      if (posEgal <= 0) continue;
      const nom = normaliserNom(t.slice(0, posEgal).trim());
      const md = /^(.+?)('{1,2})$/.exec(nom);
      const me = /^(.+?)\s*\[\s*i\s*\]$/.exec(nom);
      if (md && nomCorrect(md[1])) {
        let expr = t.slice(posEgal + 1);
        const us = expr.indexOf('_');
        if (us >= 0) expr = expr.slice(0, us);
        if (!expr.trim()) {
          lignesIgnorees.add(n); // « y''= » sans expression : ignorée
          continue;
        }
        const ordre = md[2].length as 1 | 2;
        const base = declarer(md[1], n);
        const p1 = base && declarer(md[1] + "'", n);
        const p2 = p1 && ordre === 2 ? declarer(md[1] + "''", n) : undefined;
        if (!base || !p1 || p2 === null) {
          lignesIgnorees.add(n);
          continue;
        }
        p1.deDiff = base.id;
        if (p2) p2.deDiff = base.id;
        for (const g of [base, p1, p2]) if (g) predeclarees.add(g.id);
        lignesDiff.set(n, { base, p1, p2, ordre });
      } else if (me && nomCorrect(me[1])) {
        const g = declarer(me[1], n);
        if (!g) {
          lignesIgnorees.add(n);
          continue;
        }
        predeclarees.add(g.id);
        lignesEuler.set(n, g);
      }
    }
    const compilerDans = (g: GrandeurRT, expr: string) =>
      compile(expr, {
        self: { nom: g.nom, genre: 'variable', id: g.id },
        resolve: (s) => {
          const r = this.byName(s);
          if (!r || r === g) return undefined;
          // une grandeur calculée n'est utilisable qu'après sa définition
          if (r.calculee && !definies.has(r.id) && !predeclarees.has(r.id)) return undefined;
          return this.symbolOf(r);
        },
      });
    for (let n = 0; n < lignes.length; n++) {
      const brute = lignes[n];
      if (isLigneComment(brute) || lignesIgnorees.has(n)) continue;
      const t = brute.trim();
      if (/^for\s/i.test(t) || /^end(\s|;|for|$)/i.test(t)) {
        this.erreurs.push({ ligne: n, message: 'Boucles « for » : pas encore disponibles dans la version web', pos: 0, len: t.length });
        continue;
      }
      const posEgal = t.indexOf('=');
      if (posEgal <= 0) continue; // valeur immédiate : affichée plus tard
      let nom = t.slice(0, posEgal).trim();
      let expr = t.slice(posEgal + 1);
      const ld = lignesDiff.get(n);
      if (ld) {
        let unite = '';
        const us = expr.indexOf('_');
        if (us >= 0) {
          unite = expr.slice(us + 1).trim();
          expr = expr.slice(0, us);
        }
        const { base, p1, p2, ordre } = ld;
        if (definies.has(base.id)) {
          this.erreurs.push({ ligne: n, message: `${base.nom} est défini deux fois`, pos: 0, len: nom.length });
          continue;
        }
        try {
          const compiled = compilerDans(p2 ?? p1, expr);
          base.compiled = compiled;
          base.expression = expr;
          base.ligneMemo = n;
          base.kind = 'variable';
          base.diff = { ordre, idP1: p1.id, idP2: p2?.id };
          for (const g of [p1, p2]) if (g) g.ligneMemo = n;
          if (unite) {
            base.unite = unite;
            base.uniteImposee = true;
          }
          // unités des dérivées : y/t, y/t²
          const t0 = this.grandeurs.find((g) => g.kind === 'variable');
          const uy = base.unite ? lireUnite(base.unite) : undefined;
          const ut = t0?.unite ? lireUnite(t0.unite) : undefined;
          if (uy && ut) {
            p1.unite = ecrireUnite(produit(uy, ut, -1));
            if (p2) p2.unite = ecrireUnite(produit(uy, ut, -2));
          }
          definies.add(base.id);
        } catch (e) {
          if (e instanceof CompileError) {
            this.erreurs.push({ ligne: n, message: e.message, pos: posEgal + 1 + e.pos, len: e.len });
          } else throw e;
        }
        continue;
      }
      const le = lignesEuler.get(n);
      if (le) nom = le.nom;
      if (!nomCorrect(nom)) {
        this.erreurs.push({ ligne: n, message: `Nom de grandeur incorrect : ${nom}`, pos: 0, len: nom.length });
        continue;
      }
      // unité après « _ »
      let unite = '';
      const us = expr.indexOf('_');
      if (us >= 0) {
        unite = expr.slice(us + 1).trim();
        expr = expr.slice(0, us);
      }
      let g = this.byName(nom);
      if (g && !g.calculee && g.kind !== 'variable' && g.kind !== 'constante') g = undefined;
      if (g && !g.calculee) {
        this.erreurs.push({ ligne: n, message: `${nom} existe déjà (grandeur expérimentale)`, pos: 0, len: nom.length });
        continue;
      }
      if (g && definies.has(g.id)) {
        this.erreurs.push({ ligne: n, message: `${nom} est défini deux fois`, pos: 0, len: nom.length });
        continue;
      }
      const nouvelle = !g;
      if (!g) {
        // Comme Regressi : la grandeur est créée avant la compilation (définitions récursives xn[i-1]).
        g = {
          id: nouvelleId(),
          nom, unite, kind: 'variable', calculee: true, expression: expr, compiled: null, indexDoc: -1, colExp: -1, ligneMemo: n,
        };
        this.grandeurs.push(g);
      }
      try {
        const compiled = compilerDans(g, expr);
        // x[i]= ou référence à x[i-k] dans sa propre définition : méthode d'Euler
        if (compiled.genre === 'variable' && (le || refIndexee(compiled.ast, g.id))) g.euler = true;
        g.expression = expr;
        g.compiled = compiled;
        g.ligneMemo = n;
        if (unite) {
          g.unite = unite;
          g.uniteImposee = true;
        } else {
          // unité déduite de l'expression (uniteker.pas)
          const connues = new Map<number, Unite>();
          for (const x of this.grandeurs) {
            if (x === g) continue;
            const u = x.calculee && x.unite === '' ? undefined : lireUnite(x.unite);
            if (u) connues.set(x.id, u);
          }
          const u = uniteExpression(compiled.ast, connues);
          if (u) g.unite = ecrireUnite(u);
        }
        g.kind = compiled.genre === 'variable' ? 'variable' : compiled.genre === 'constante' ? 'constante' : 'constanteGlb';
        definies.add(g.id);
      } catch (e) {
        if (nouvelle) this.grandeurs = this.grandeurs.filter((x) => x !== g);
        if (e instanceof CompileError) {
          this.erreurs.push({ ligne: n, message: e.message, pos: posEgal + 1 + e.pos, len: e.len });
        } else throw e;
      }
    }
    // Grandeurs calculées du fichier dont la définition a disparu du mémo
    this.grandeurs = this.grandeurs.filter(
      (g) => !g.calculee || g.compiled || (g.deDiff !== undefined && this.grandeurs.some((b) => b.id === g.deDiff && b.diff)),
    );
  }

  /** Résultats de calculs portant sur toute une colonne (dérivées…), par nœud et par page */
  private cacheSerie = new Map<Node, Map<number, Float64Array>>();

  private serieCache(n: Node, p: number, calcul: () => Float64Array): Float64Array {
    let m = this.cacheSerie.get(n);
    if (!m) this.cacheSerie.set(n, (m = new Map()));
    let v = m.get(p);
    if (!v) m.set(p, (v = calcul()));
    return v;
  }

  /** Calcule toutes les pages. */
  recalcule() {
    this.cacheSerie.clear();
    const doc = this.doc;
    this.pages = doc.pages.map((p) => {
      const data: PageData = { nmes: p.nmes, vars: new Map(), consts: new Map(), incerts: new Map(), incertsC: new Map() };
      for (const g of this.grandeurs) {
        if (g.kind === 'variable' && !g.calculee) {
          const col = g.colExp >= 0 ? p.valeurs[g.colExp] : undefined;
          data.vars.set(g.id, col ? Float64Array.from(col) : new Float64Array(p.nmes).fill(NaN));
        } else if (g.kind === 'constante' && !g.calculee && g.colExp >= 0) {
          data.consts.set(g.id, p.constValeurs[g.colExp] ?? NaN);
        } else if (g.kind === 'parametre') {
          data.consts.set(g.id, p.paramValeurs[g.indexDoc] ?? NaN);
          const u = p.paramIncert[g.indexDoc];
          if (Number.isFinite(u)) data.incertsC.set(g.id, u);
        }
      }
      return data;
    });
    // incertitudes des grandeurs expérimentales
    this.pages.forEach((data, pi) => {
      const p = doc.pages[pi];
      for (const g of this.grandeurs) {
        if (g.calculee) continue;
        if (g.kind === 'variable') {
          const col = new Float64Array(data.nmes).fill(NaN);
          let ok = false;
          if (g.uA || g.uB) {
            for (let i = 0; i < data.nmes; i++) {
              const a = g.uA ? this.evaluer(g.uA.ast, pi, i) : 0;
              const b = g.uB ? this.evaluer(g.uB.ast, pi, i) : 0;
              col[i] = Math.sqrt(a * a + b * b);
            }
            ok = true;
          } else if (g.colExp >= 0 && p.incertVar?.[g.colExp]) {
            const src = p.incertVar[g.colExp];
            col.set(src.subarray(0, data.nmes));
            ok = data.nmes > 0 && Array.from(col.subarray(0, Math.min(data.nmes, 100))).every(Number.isFinite);
          }
          if (ok) data.incerts.set(g.id, col);
        } else if (g.kind === 'constante') {
          let u = NaN;
          if (g.uA || g.uB) {
            const a = g.uA ? this.evaluer(g.uA.ast, pi, 0) : 0;
            const b = g.uB ? this.evaluer(g.uB.ast, pi, 0) : 0;
            u = Math.sqrt(a * a + b * b);
          } else if (g.colExp >= 0) u = p.constIncert?.[g.colExp] ?? NaN;
          if (Number.isFinite(u)) data.incertsC.set(g.id, u);
        }
      }
    });
    this.constGlb.clear();
    const calc = this.grandeurs.filter((g) => g.calculee && g.compiled).sort((a, b) => a.ligneMemo - b.ligneMemo);
    const systemeEuler = this.membresSysteme(calc, (g) => !!g.euler);
    const systemeDiff = this.membresSysteme(calc, (g) => !!g.diff);
    const faites = new Set<number>();
    for (const g of calc) {
      if (faites.has(g.id)) continue;
      for (const [sys, calculer] of [[systemeEuler, this.calculEuler], [systemeDiff, this.calculDiff]] as const) {
        if (!sys.some((m) => m.id === g.id)) continue;
        for (let p = 0; p < this.pages.length; p++) calculer.call(this, sys, p);
        for (const m of sys) faites.add(m.id);
      }
      if (faites.has(g.id)) continue;
      if (g.kind === 'constanteGlb') {
        const v = this.evaluer(g.compiled!.ast, 0, 0);
        this.constGlb.set(g.id, v);
        this.pages.forEach((d) => d.consts.set(g.id, v));
      }
      for (let p = 0; p < this.pages.length; p++) {
        const d = this.pages[p];
        if (g.kind === 'variable') {
          const col = new Float64Array(d.nmes);
          d.vars.set(g.id, col); // visible pendant le calcul (indices g[i-1])
          for (let i = 0; i < d.nmes; i++) col[i] = this.evaluer(g.compiled!.ast, p, i);
        } else if (g.kind === 'constante') {
          d.consts.set(g.id, this.evaluer(g.compiled!.ast, p, 0));
        }
        this.propagerIncertitude(g, p);
      }
    }
  }

  /**
   * Grandeurs calculées ensemble, ligne par ligne (ChercheEuler / ChercheSystDiff de gestVar.pas) :
   * le noyau (équations différentielles ou définitions d'Euler) et les fonctions qu'il utilise
   * qui dépendent de lui ou sont définies entre ses lignes. Ordre du mémo.
   */
  private membresSysteme(calc: GrandeurRT[], noyau: (g: GrandeurRT) => boolean): GrandeurRT[] {
    const membres = calc.filter((g) => g.kind === 'variable' && noyau(g));
    if (!membres.length) return [];
    const variab = new Set<number>();
    const depend = new Set<number>();
    const ajoute = (g: GrandeurRT) => {
      variab.add(g.id);
      if (g.diff) {
        variab.add(g.diff.idP1);
        if (g.diff.idP2 !== undefined) variab.add(g.diff.idP2);
      }
      for (const d of g.compiled!.depend) depend.add(d);
    };
    membres.forEach(ajoute);
    let modif = true;
    while (modif) {
      modif = false;
      const lignes = membres.map((m) => m.ligneMemo);
      const premiere = Math.min(...lignes);
      const derniere = Math.max(...lignes);
      for (const g of calc) {
        if (variab.has(g.id) || g.kind !== 'variable' || g.diff || g.euler || contientSerie(g.compiled!.ast)) continue;
        if (!depend.has(g.id)) continue;
        const lie = [...g.compiled!.depend].some((d) => variab.has(d));
        if (lie || (g.ligneMemo > premiere && g.ligneMemo < derniere)) {
          membres.push(g);
          ajoute(g);
          modif = true;
        }
      }
    }
    return membres.sort((a, b) => a.ligneMemo - b.ligneMemo);
  }

  /** Message signalé une seule fois sur la ligne du mémo */
  private signaler(ligne: number, message: string) {
    if (!this.erreurs.some((e) => e.ligne === ligne && e.message === message)) this.erreurs.push({ ligne, message, pos: 0, len: 0 });
  }

  /** Méthode d'Euler (CalculEuler) : calcul ligne par ligne, valeur non définie remplacée par 0. */
  private calculEuler(membres: GrandeurRT[], p: number) {
    const d = this.pages[p];
    const N = d.nmes;
    const debut = new Map<number, number>();
    for (const m of membres) {
      const col = new Float64Array(N).fill(NaN);
      d.vars.set(m.id, col);
      let i0 = 0;
      if (m.euler && N > 0) {
        const init = this.byName(m.nom + '[0]');
        if (init) {
          col[0] = this.symVal(init.id, p, 0);
          i0 = 1;
        } else col[0] = 0;
      }
      debut.set(m.id, i0);
    }
    for (let i = 0; i < N; i++) {
      for (const m of membres) {
        if (i < debut.get(m.id)!) continue;
        const z = this.evaluer(m.compiled!.ast, p, i);
        d.vars.get(m.id)![i] = Number.isNaN(z) ? 0 : z;
      }
    }
  }

  /** Équations différentielles (ChercheSystDiff + CalculDiff12) */
  private calculDiff(membres: GrandeurRT[], p: number) {
    const d = this.pages[p];
    const N = d.nmes;
    const t = this.grandeurs.find((g) => g.kind === 'variable');
    const ids: number[] = [];
    for (const m of membres) {
      ids.push(m.id);
      if (m.diff) {
        ids.push(m.diff.idP1);
        if (m.diff.idP2 !== undefined) ids.push(m.diff.idP2);
      }
    }
    for (const id of ids) d.vars.set(id, new Float64Array(N).fill(NaN));
    const tv = t ? d.vars.get(t.id) : undefined;
    if (!t || !tv || N === 0) return;
    const init = new Map<number, { y0: number; yp0: number }>();
    for (const m of membres) {
      if (!m.diff) continue;
      const lire = (nom: string) => {
        const c = this.byName(nom);
        return c && c.kind !== 'variable' ? this.symVal(c.id, p, 0) : NaN;
      };
      const y0 = lire(m.nom + '0');
      const yp0 = m.diff.ordre === 2 ? lire(m.nom + "'0") : 0;
      if (!Number.isFinite(y0)) {
        this.signaler(m.ligneMemo, `Valeur initiale ${m.nom}0 non définie`);
        return;
      }
      if (!Number.isFinite(yp0)) {
        this.signaler(m.ligneMemo, `Valeur initiale ${m.nom}'0 non définie`);
        return;
      }
      init.set(m.id, { y0, yp0 });
    }
    const sys: MembreSysteme[] = membres.map((m) => {
      const ast = m.compiled!.ast;
      const f = (courant: Map<number, number>, i: number) => this.evaluerAvec(ast, p, i, courant);
      if (m.diff) return { type: m.diff.ordre === 2 ? 'diff2' : 'diff1', id: m.id, idP1: m.diff.idP1, idP2: m.diff.idP2, f };
      return { type: 'fonction', id: m.id, f };
    });
    const res = integrerSysteme(sys, tv, t.id, N, init);
    for (const [id, col] of res.colonnes) d.vars.set(id, col);
  }

  /**
   * Incertitude d'une grandeur calculée par propagation au premier ordre :
   * u(f)² = Σ (∂f/∂xₖ · u(xₖ))², dérivées partielles numériques.
   * Comme Regressi, elle n'est définie que si toutes les grandeurs utilisées en ont une.
   */
  private propagerIncertitude(g: GrandeurRT, p: number) {
    const d = this.pages[p];
    const c = g.compiled!;
    if (contientSerie(c.ast)) return;
    const deps = [...c.depend].map((id) => this.grandeurs.find((x) => x.id === id)).filter((x): x is GrandeurRT => !!x && x !== g);
    const incertDe = (x: GrandeurRT, i: number): number => {
      const col = d.incerts.get(x.id);
      if (col) return col[i];
      const u = d.incertsC.get(x.id);
      return u === undefined ? NaN : u;
    };
    for (const x of deps) if (!d.incerts.has(x.id) && !d.incertsC.has(x.id)) return;
    const n = g.kind === 'variable' ? d.nmes : 1;
    const out = new Float64Array(n);
    const surch = new Map<number, number>();
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (const x of deps) {
        const u = incertDe(x, i);
        if (!(u > 0)) continue;
        const v = this.symVal(x.id, p, i);
        const h = (Math.abs(v) > 1e-300 ? Math.abs(v) : 1) * 1e-6;
        surch.clear();
        surch.set(x.id, v + h);
        const fp = this.evaluerAvec(c.ast, p, i, surch);
        surch.set(x.id, v - h);
        const fm = this.evaluerAvec(c.ast, p, i, surch);
        const der = (fp - fm) / (2 * h);
        s += (der * u) ** 2;
      }
      out[i] = Math.sqrt(s);
    }
    if (g.kind === 'variable') d.incerts.set(g.id, out);
    else d.incertsC.set(g.id, out[0]);
  }

  /** Incertitude-type de la grandeur g à la ligne i (NaN si non définie) */
  incertitude(p: number, g: GrandeurRT, i = 0): number {
    const d = this.pages[p];
    if (!d) return NaN;
    const col = d.incerts.get(g.id);
    if (col) return col[i] ?? NaN;
    return d.incertsC.get(g.id) ?? NaN;
  }

  colonneIncertitude(p: number, g: GrandeurRT): Float64Array | undefined {
    return this.pages[p]?.incerts.get(g.id);
  }

  /** Valeur d'une grandeur (colonne pour une variable, nombre sinon) */
  colonne(p: number, g: GrandeurRT): Float64Array | undefined {
    return this.pages[p]?.vars.get(g.id);
  }
  valeur(p: number, g: GrandeurRT): number {
    return this.pages[p]?.consts.get(g.id) ?? NaN;
  }

  // -------------------------------------------------------------------------
  // Évaluation (port de calculeLoc)
  // -------------------------------------------------------------------------

  evaluer(n: Node, p: number, i: number): number {
    const v = this.ev(n, p, i);
    return Number.isFinite(v) ? v : NaN;
  }

  /** Valeurs imposées pendant une évaluation (paramètres en cours d'ajustement, abscisse d'un tracé). */
  private surcharge: Map<number, number> | null = null;

  /** Évalue en remplaçant certaines grandeurs par des valeurs données. */
  evaluerAvec(n: Node, p: number, i: number, valeurs: Map<number, number>): number {
    const avant = this.surcharge;
    this.surcharge = valeurs;
    try {
      return this.evaluer(n, p, i);
    } finally {
      this.surcharge = avant;
    }
  }

  private symVal(id: number, p: number, i: number, indexee = false): number {
    // une valeur imposée vaut pour la ligne et la page courantes, pas pour x[i-1] ni a[2]
    if (this.surcharge && !indexee) {
      const v = this.surcharge.get(id);
      if (v !== undefined) return v;
    }
    const d = this.pages[p];
    if (!d) return NaN;
    const col = d.vars.get(id);
    if (col) return i >= 0 && i < col.length ? col[i] : NaN;
    const c = d.consts.get(id);
    if (c !== undefined) return c;
    return this.constGlb.get(id) ?? NaN;
  }

  private ev(n: Node, p: number, i: number): number {
    switch (n.k) {
      case 'num':
        return n.v;
      case 'ligne':
        return i;
      case 'sym':
        return this.symVal(n.s.id, p, i);
      case 'op': {
        const x = this.ev(n.l, p, i);
        if (!Number.isFinite(x)) return NaN;
        const y = this.ev(n.r, p, i);
        switch (n.op) {
          case '+': return x + y;
          case '-': return x - y;
          case '*': return x * y;
          case '/': return x / y;
          case '^': return Math.pow(x, y);
          case '=': return x === y ? 1 : -1;
          case '<': return x < y ? 1 : 0;
          case '>': return x > y ? 1 : 0;
          case '≤': return x <= y ? 1 : 0;
          case '≥': return x >= y ? 1 : 0;
        }
        if (!Number.isFinite(y)) return NaN;
        const xi = delphiRound(x) | 0;
        const yi = delphiRound(y) | 0;
        switch (n.op) {
          case 'O': return yi | xi;
          case 'A': return yi & xi;
          case 'X': return yi ^ xi;
          case 'N': return ~(yi & xi);
          case 'M': return yi === 0 ? NaN : xi % yi;
        }
        return NaN;
      }
      case 'fn': {
        const x = this.ev(n.a, p, i);
        if (!Number.isFinite(x)) return NaN;
        return FONCTIONS[n.name](x, this.angle);
      }
      case 'if':
        return this.ev(n.t, p, i) > 0 ? this.ev(n.p, p, i) : this.ev(n.n, p, i);
      case 'pw': {
        for (let k = 0; k < n.tests.length; k++) if (this.ev(n.tests[k], p, i) > 0) return this.ev(n.values[k], p, i);
        return this.ev(n.els, p, i);
      }
      case 'idx': {
        if (n.s.genre === 'variable') {
          const ligne = n.ligne ? delphiRound(this.ev(n.ligne, p, i)) : n.num;
          const page = n.page ? delphiRound(this.ev(n.page, p, i)) - 1 : p;
          return this.symVal(n.s.id, page, ligne, ligne !== i || page !== p);
        }
        const page = delphiRound(n.ligne ? this.ev(n.ligne, p, i) : n.num) - 1;
        if (page < 0 || page >= this.pages.length) return NaN;
        return this.symVal(n.s.id, page, 0, page !== p);
      }
      case 'incert': {
        const d = this.pages[p];
        const col = d?.incerts.get(n.s.id);
        if (col) return i >= 0 && i < col.length ? col[i] : NaN;
        return d?.incertsC.get(n.s.id) ?? NaN;
      }
      case 'glb':
        return this.evGlb(n, p, i);
    }
  }

  private serie(arg: Node, p: number): number[] {
    const d = this.pages[p];
    const out: number[] = [];
    for (let k = 0; k < (d?.nmes ?? 0); k++) {
      const v = this.ev(arg, p, k);
      if (Number.isFinite(v)) out.push(v);
    }
    return out;
  }

  private evGlb(n: Extract<Node, { k: 'glb' }>, p: number, i: number): number {
    const d = this.pages[p];
    if (!d) return NaN;
    switch (n.code) {
      case 'MIN': { const s = this.serie(n.arg!, p); return s.length ? Math.min(...s) : NaN; }
      case 'MAX': { const s = this.serie(n.arg!, p); return s.length ? Math.max(...s) : NaN; }
      case 'SOMME': return this.serie(n.arg!, p).reduce((a, b) => a + b, 0);
      case 'MOY': { const s = this.serie(n.arg!, p); return s.length ? s.reduce((a, b) => a + b, 0) / s.length : NaN; }
      case 'EFFTOUT': { const s = this.serie(n.arg!, p); return s.length ? Math.sqrt(s.reduce((a, b) => a + b * b, 0) / s.length) : NaN; }
      case 'STDEV': {
        const s = this.serie(n.arg!, p);
        if (s.length < 2) return NaN;
        const m = s.reduce((a, b) => a + b, 0) / s.length;
        return Math.sqrt(s.reduce((a, b) => a + (b - m) ** 2, 0) / (s.length - 1));
      }
      case 'DIFF': case 'DIFF2': {
        const x = d.vars.get(n.vx!.id);
        const y = d.vars.get(n.vy!.id);
        if (!x || !y) return NaN;
        const col = this.serieCache(n, p, () => {
          const deg = n.extra[0] ? this.ev(n.extra[0], p, 0) : undefined;
          const pts = n.extra[1] ? this.ev(n.extra[1], p, 0) : undefined;
          return deriveeGauss(x.subarray(0, d.nmes), y.subarray(0, d.nmes), n.code === 'DIFF' ? 1 : 2, deg, pts);
        });
        return i >= 0 && i < col.length ? col[i] : NaN;
      }
      case 'INTG': {
        const x = d.vars.get(n.vx!.id);
        if (!x) return NaN;
        let s = 0;
        for (let k = 1; k <= i && k < d.nmes; k++) {
          s += ((this.ev(n.arg!, p, k) + this.ev(n.arg!, p, k - 1)) / 2) * (x[k] - x[k - 1]);
        }
        return s;
      }
      case 'INTGDEF': {
        const x = d.vars.get(n.vx!.id);
        if (!x) return NaN;
        const a = this.ev(n.extra[0]!, p, i);
        const b = this.ev(n.extra[1]!, p, i);
        const lo = Math.min(a, b);
        const hi = Math.max(a, b);
        let s = 0;
        for (let k = 1; k < d.nmes; k++) {
          if (x[k - 1] >= lo && x[k] <= hi) s += ((this.ev(n.arg!, p, k) + this.ev(n.arg!, p, k - 1)) / 2) * (x[k] - x[k - 1]);
        }
        return a <= b ? s : -s;
      }
      case 'AIRE': {
        const x = d.vars.get(n.vx!.id);
        const y = d.vars.get(n.vy!.id);
        if (!x || !y) return NaN;
        let s = 0;
        for (let k = 1; k < d.nmes; k++) {
          if (Number.isFinite(y[k]) && Number.isFinite(y[k - 1])) s += ((y[k] + y[k - 1]) / 2) * (x[k] - x[k - 1]);
        }
        return s;
      }
      case 'PENTE': case 'ORIGINE': {
        const x = d.vars.get(n.vx!.id);
        const y = d.vars.get(n.vy!.id);
        if (!x || !y) return NaN;
        let sx = 0, sy = 0, sxx = 0, sxy = 0, m = 0;
        for (let k = 0; k < d.nmes; k++) {
          if (!Number.isFinite(x[k]) || !Number.isFinite(y[k])) continue;
          sx += x[k]; sy += y[k]; sxx += x[k] * x[k]; sxy += x[k] * y[k]; m++;
        }
        const den = m * sxx - sx * sx;
        const a = (m * sxy - sx * sy) / den;
        return n.code === 'PENTE' ? a : (sy - a * sx) / m;
      }
    }
    return NaN;
  }
}

export function isLigneComment(l: string): boolean {
  const t = l.trimStart();
  return t === '' || t[0] === "'" || t[0] === ';' || t[0] === '´';
}

function nomCorrect(s: string): boolean {
  if (!s || !isLettre(s[0])) return false;
  if (['j', 'π', 'Π', 'pi', 'Pi'].includes(s)) return false;
  if (s.toUpperCase() in FONCTIONS) return false;
  return Array.from(s).every((c) => isCaracGrandeur(c));
}

/** Vrai si l'expression contient la grandeur id suivie d'un indice (x[i-1]) */
function refIndexee(n: Node, id: number): boolean {
  switch (n.k) {
    case 'idx': return (n.s.id === id && n.s.genre === 'variable') || (!!n.ligne && refIndexee(n.ligne, id)) || (!!n.page && refIndexee(n.page, id));
    case 'op': return refIndexee(n.l, id) || refIndexee(n.r, id);
    case 'fn': return refIndexee(n.a, id);
    case 'if': return refIndexee(n.t, id) || refIndexee(n.p, id) || refIndexee(n.n, id);
    case 'pw': return n.tests.some((x) => refIndexee(x, id)) || n.values.some((x) => refIndexee(x, id)) || refIndexee(n.els, id);
    case 'glb': return (!!n.arg && refIndexee(n.arg, id)) || n.extra.some((x) => !!x && refIndexee(x, id));
    default: return false;
  }
}

/** Vrai si l'expression utilise plusieurs lignes (fonctions globales, indices) : pas de propagation simple. */
function contientSerie(n: Node): boolean {
  switch (n.k) {
    case 'glb': case 'idx': case 'ligne': return true;
    case 'op': return contientSerie(n.l) || contientSerie(n.r);
    case 'fn': return contientSerie(n.a);
    case 'if': return contientSerie(n.t) || contientSerie(n.p) || contientSerie(n.n);
    case 'pw': return n.tests.some(contientSerie) || n.values.some(contientSerie) || contientSerie(n.els);
    default: return false;
  }
}
