/**
 * Moteur de calcul d'un document : compile le mémo « Grandeurs » et calcule
 * toutes les pages. Port simplifié de TFValeurs.CompileP (valeurs.pas) et
 * du calcul des pages (compile.pas / genere.pas).
 */
import { GenreCalcul, variablesExp, constantesExp, type RegressiDoc } from '../model';
import { compile, CompileError, type Compiled, type Genre, type Node, type SymbolRef, isLettre, isCaracGrandeur } from './compiler';
import { FONCTIONS, delphiRound, type AngleMode } from './mathfn';
import { deriveeGauss } from './derivee';
import { ecrireUnite, lireUnite, uniteExpression, type Unite } from '../modele/unites';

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
        id: id++, nom: v.nom, unite: v.unite, kind: 'variable',
        calculee: v.genreC !== GenreCalcul.experimentale && v.genreC !== GenreCalcul.texte,
        expression: '', compiled: null, indexDoc: i, colExp: expCols.get(v) ?? -1, ligneMemo: -1,
      });
    });
    const cexp = constantesExp(doc);
    doc.constantes.forEach((c, i) => {
      this.grandeurs.push({
        id: id++, nom: c.nom, unite: c.unite, kind: 'constante', calculee: c.genreC !== GenreCalcul.experimentale,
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
    for (let n = 0; n < lignes.length; n++) {
      const brute = lignes[n];
      if (isLigneComment(brute)) continue;
      const t = brute.trim();
      if (/^for\s/i.test(t) || /^end(\s|;|for|$)/i.test(t)) {
        this.erreurs.push({ ligne: n, message: 'Boucles « for » : pas encore disponibles dans la version web', pos: 0, len: t.length });
        continue;
      }
      const posEgal = t.indexOf('=');
      if (posEgal <= 0) continue; // valeur immédiate : affichée plus tard
      let nom = t.slice(0, posEgal).trim();
      let expr = t.slice(posEgal + 1);
      if (/['"]$/.test(nom) || /\[\s*\d\s*\]$/.test(nom) || /\[i\]$/.test(nom)) {
        this.erreurs.push({
          ligne: n, message: 'Équations différentielles et méthode d\'Euler : pas encore disponibles dans la version web',
          pos: 0, len: nom.length,
        });
        continue;
      }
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
          id: this.grandeurs.length ? Math.max(...this.grandeurs.map((x) => x.id)) + 1 : 0,
          nom, unite, kind: 'variable', calculee: true, expression: expr, compiled: null, indexDoc: -1, colExp: -1, ligneMemo: n,
        };
        this.grandeurs.push(g);
      }
      try {
        const self = g;
        const compiled = compile(expr, {
          self: { nom: self.nom, genre: 'variable', id: self.id },
          resolve: (s) => {
            const r = this.byName(s);
            if (!r || r === self) return undefined;
            // une grandeur calculée n'est utilisable qu'après sa définition
            if (r.calculee && !definies.has(r.id)) return undefined;
            return this.symbolOf(r);
          },
        });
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
    this.grandeurs = this.grandeurs.filter((g) => !g.calculee || g.compiled);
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
    for (const g of calc) {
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

  private symVal(id: number, p: number, i: number): number {
    if (this.surcharge) {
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
          return this.symVal(n.s.id, page, ligne);
        }
        const page = delphiRound(n.ligne ? this.ev(n.ligne, p, i) : n.num) - 1;
        if (page < 0 || page >= this.pages.length) return NaN;
        return this.symVal(n.s.id, page, 0);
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
