/**
 * Compilateur d'expressions de Regressi.
 * Port de Tfonction.compileF (compile.pas) : même grammaire, mêmes priorités.
 *
 *   expression = [+|-|NOT] terme { (+|-|OR|XOR|AND|NAND|MOD) terme }
 *   terme      = facteur { (*|/) facteur }
 *   facteur    = element { ^ [+|-] element }
 *   element    = nombre[préfixe SI] | grandeur[ [indice] ] | fonction(expr)
 *              | IF(test, expr, expr) | PIECEWISE(test, expr, ..., expr) | (expr) | pi
 *   test       = expression [ (<|>|=|<=|>=) expression ]
 *
 * Le caractère « _ » termine l'expression (il introduit l'unité).
 */
import { FONCTIONS, FONCTIONS_ALEATOIRES, PREFIXES_SI } from './mathfn';

// ---------------------------------------------------------------------------
// Arbre
// ---------------------------------------------------------------------------

/** Genre d'une grandeur (TgenreGrandeur) — sert à décider variable / constante. */
export type Genre = 'variable' | 'constante' | 'constanteGlb' | 'parametre';

export interface SymbolRef {
  nom: string;
  genre: Genre;
  /** identifiant libre pour l'évaluateur */
  id: number;
}

export type Node =
  | { k: 'num'; v: number }
  | { k: 'sym'; s: SymbolRef }
  | { k: 'ligne' } // iLigne / i entre crochets
  | { k: 'npoints' } // Npoints : nombre de points de la page
  | { k: 'delta'; s: SymbolRef } // Δt : pas de la variable
  | { k: 'op'; op: string; l: Node; r: Node }
  | { k: 'fn'; name: string; a: Node; cplx?: boolean }
  | { k: 'j' } // racine de -1 (complexes)
  | { k: 'if'; t: Node; p: Node; n: Node }
  | { k: 'pw'; tests: Node[]; values: Node[]; els: Node }
  | { k: 'idx'; s: SymbolRef; ligne: Node | null; page: Node | null; num: number }
  | { k: 'incert'; s: SymbolRef }
  | { k: 'glb'; code: GlbCode; arg: Node | null; vx: SymbolRef | null; vy: SymbolRef | null; extra: (Node | null)[] };

export type GlbCode =
  | 'MIN' | 'MAX' | 'MOY' | 'SOMME' | 'STDEV' | 'EFFTOUT'
  | 'DIFF' | 'DIFF2' | 'INTG' | 'INTGDEF' | 'AIRE' | 'PENTE' | 'ORIGINE'
  | 'CRENEAU' | 'TRIANGLE' | 'BITRAND' | 'CNP' | 'BESSEL'
  | 'GAUSS' | 'BINOM' | 'POISSON' | 'MODUL'
  | 'INIT' | 'EFF' | 'FREQ' | 'PHASE' | 'POS' | 'SOLVE'
  | 'CORR' | 'ENV' | 'HARM' | 'FILTRE'
  | 'LISSEF' | 'LISSEC' | 'FREQINST' | 'EFFINST' | 'PHASEC' | 'TCORR'
  | 'MOYF' | 'SOMMEF' | 'INTGD' | 'PEIGNE';

/** Fréquence f, utilisable dans la fonction de transfert de filtre(x, G(f)) */
export const SYMBOLE_FREQUENCE: SymbolRef = { nom: 'f', genre: 'variable', id: 2_000_000 };
/** Variable muette de intgd(x, a, b, f(x)) (gMuette) */
export const ID_MUETTE = 2_000_001;
/** page(n) du calcul entre pages : symbole ID_PAGE + n */
export const ID_PAGE = 3_000_000;
/** Modes de env(x, mode) */
export const ENV_MODES = { MAX: 0, MIN: 1, FFT: 2, EQU: 3 } as const;

/** Modes de POS(x, équation, mode) et ENV */
export const POS_MODES = ['', 'UP', 'DOWN', 'MIN', 'MAX'] as const;

/** Noms de fonctions globales reconnus par Regressi (NomFonctionGlb) — pour signaler celles pas encore portées. */
const NOMS_GLB_REGRESSI = new Set([
  'MIN', 'POS', 'MOYP', 'MOY', 'MOYF', 'SOMME', 'SOMMEF', 'EFF', 'EFFTOUT', 'INIT', 'FREQ', 'FREQINST', 'EFFINST',
  'PHASE', 'STDEV', 'PENTE', 'ORIGINE', 'CNP', 'CRENEAU', 'TRIANGLE', 'BITRAND', 'FILTRE', 'ENV', 'HARM', 'CORR',
  'SOLVE', 'DIFF', 'DIFF2', 'AIRE', 'LISSEF', 'LISSEC', 'PAGE', 'TCORR', 'PHASEC', 'INTG', 'INTGD', 'POISSON',
  'GAUSS', 'BINOM', 'BESSEL', 'PEIGNE', 'MODUL', 'PYTHON', 'PYPARAM', 'MAX', 'MEAN', 'SUM', 'SUMF', 'MEANF',
]);
// MOYP (AVG) : CalculMoyenne de Regressi, identique à MOY ; RMS = EFF ; SLOPE/ORIGIN
const ALIAS_GLB: Record<string, GlbCode> = {
  MEAN: 'MOY', SUM: 'SOMME', MOYP: 'MOY', AVG: 'MOY', RMS: 'EFF', RMSALL: 'EFFTOUT', SLOPE: 'PENTE', ORIGIN: 'ORIGINE',
  BITALEA: 'BITRAND', LISSEG: 'LISSEF', LISSE: 'LISSEC', RMSINST: 'EFFINST', MEANF: 'MOYF', SUMF: 'SOMMEF',
};

export class CompileError extends Error {
  constructor(message: string, public pos: number, public len = 1) {
    super(message);
  }
}

// Messages d'erreur (constreg.pas)
const ER = {
  expressionVide: 'Expression vide',
  parO: 'Parenthèse ouvrante attendue',
  parF: 'Parenthèse fermante attendue',
  crochetF: 'Crochet fermant attendu',
  virgule: 'Virgule attendue',
  caracInterdit: 'Caractère interdit',
  nombre: 'Nombre incorrect',
  varInconnue: 'Grandeur inconnue : ',
  doubleOperateur: 'Deux opérateurs à la suite : ',
  xor: 'Opérateur interdit en dehors de IF',
  varAttendue: 'Variable attendue',
  reel: 'Complexes non permis ici',
  fonctNonCpx: 'Fonction non permise avec les complexes',
  isole: 'Cette fonction doit être seule dans l\'expression',
  exposantCpx: 'Exposant non entier avec les complexes',
  paramSolve: 'Syntaxe : solve(équation, mini, maxi)',
  pasEncore: "Fonction pas encore disponible dans la version web : ",
  muette: 'Nom interdit pour une variable muette (déjà existant)',
  page: 'Fonction page[n] non permise',
  trop: 'Expression trop complexe',
};

// ---------------------------------------------------------------------------
// Analyse lexicale (IdentSuivant)
// ---------------------------------------------------------------------------

const GRECQUE = 'αβγΓδΔεχζηθΘκλΛµμνξΞπΠρσΣτφΦχψΨωΩϕϑς';
export const isLettre = (c: string) => /[a-zA-Z]/.test(c) || (c.length === 1 && GRECQUE.includes(c));
export const isCaracGrandeur = (c: string) => isLettre(c) || c === '%' || /[0-9]/.test(c);
const MONO = new Set(['+', '-', '*', '/', '^', '(', ')', '.', ',', '>', '<', '=', '[', ']', '≤', '≥', '·', '•', '⋅', ';']);
const isMono = (c: string) => MONO.has(c);
const isDigit = (c: string) => c >= '0' && c <= '9';

// ---------------------------------------------------------------------------
// Contexte de compilation
// ---------------------------------------------------------------------------

export interface CompileContext {
  /** Recherche d'une grandeur ou d'un paramètre par son nom (sensible à la casse, comme Regressi). */
  resolve(nom: string): SymbolRef | undefined;
  /** Grandeur en cours de définition : utilisable seulement suivie de [ (ex. xn[i-1]) */
  self?: SymbolRef;
  /** Mode modélisation : un nom inconnu devient un nouveau paramètre. */
  creerParametre?(nom: string): SymbolRef;
  /** Nombres complexes permis sans abs/arg/re/im (définition de filtre) */
  complexePermis?: boolean;
  /** Calcul entre pages : page(n) permise */
  fonctionPage?: boolean;
  /** Dans une boucle « for i:=… », i seul désigne l'indice de ligne */
  indiceLibre?: boolean;
}

export interface Compiled {
  ast: Node;
  /** Grandeurs utilisées */
  depend: Set<number>;
  genre: Genre;
  aleatoire: boolean;
}

export function compile(expression: string, ctx: CompileContext): Compiled {
  // Le « _ » et la tabulation terminent l'expression (unité ensuite).
  let end = expression.length;
  for (let i = 0; i < expression.length; i++) {
    if (expression[i] === '_' || expression[i] === '\t') {
      end = i;
      break;
    }
  }
  const src = expression.slice(0, end);
  const chars = Array.from(src);
  let p = 0; // prochain caractère
  let cc = ''; // caractère courant
  let ident = '';
  let identPos = 0;
  let testEnCours = false;
  let dansCrochets = 0;
  let aleatoire = false;
  let dansSolve = 0;
  let dansFiltre = 0;
  let muette: SymbolRef | null = null;
  let profondeurGlb = 0;
  const depend = new Set<number>();

  const cur = (): string => cc;
  const csuivant = () => {
    cc = p < chars.length ? chars[p++] : '';
  };

  const identSuivant = () => {
    while (cc === ' ') csuivant();
    identPos = p - 1;
    if (cc === '') {
      ident = '';
      return;
    }
    if (isMono(cc)) {
      ident = cc;
      csuivant();
      if ((ident === '<' || ident === '>') && cc === '=') {
        ident = ident === '<' ? '≤' : '≥';
        csuivant();
      }
      return;
    }
    if (isLettre(cc)) {
      ident = '';
      while (cc !== '' && isCaracGrandeur(cc)) {
        ident += cc;
        csuivant();
      }
      // x' x'' x" : réservés aux équations différentielles
      for (let k = 0; k < 2 && cc === "'"; k++) {
        ident += cc;
        csuivant();
      }
      if (cc === '"') {
        // x" équivaut à x''
        ident += "''";
        csuivant();
      }
      return;
    }
    if (isDigit(cc) || cc === '.') {
      lireNombre();
      return;
    }
    if (cc === '$') {
      // opérateur logique entouré de $ (forme interne de Regressi)
      ident = '';
      csuivant();
      while (cur() !== '' && cur() !== '$') {
        ident += cc;
        csuivant();
      }
      ident = ident.toUpperCase();
      csuivant();
      return;
    }
    throw new CompileError(ER.caracInterdit, identPos);
  };

  const lireNombre = () => {
    let s = '';
    const lireEntier = () => {
      while (isDigit(cc)) {
        s += cc;
        csuivant();
      }
    };
    if (cc === '.') s += '0';
    else lireEntier();
    if (cc === '.') {
      s += cc;
      csuivant();
      lireEntier();
    }
    if (cc === 'e' || cc === 'E') {
      s += 'E';
      csuivant();
      if (cur() === '+' || cur() === '-') {
        s += cc;
        csuivant();
      }
      const avant = s.length;
      lireEntier();
      if (s.length === avant) s += '0'; // « 1.55E » toléré (présent dans un exemple officiel)
    } else if (cc in PREFIXES_SI) {
      const f = PREFIXES_SI[cc];
      csuivant();
      ident = String(Number(s) * f);
      return;
    }
    ident = s;
  };

  const getOperateur = (): string => {
    let op: string;
    if (ident.length === 1 && isMono(ident)) {
      op = ident === '·' || ident === '•' || ident === '⋅' ? '*' : ident;
    } else {
      const u = ident.toUpperCase();
      op = u === 'XOR' ? 'X' : u === 'AND' ? 'A' : u === 'OR' ? 'O' : u === 'MOD' ? 'M' : u === 'NAND' ? 'N' : '';
    }
    if (['<', '>', '≤', '≥'].includes(op) && !testEnCours) throw new CompileError(ER.xor, identPos);
    return op;
  };

  const isSuite = (c: string) => {
    if (ident === c) {
      identSuivant();
      return true;
    }
    return false;
  };
  const isVirgule = () => {
    if (ident === ',' || ident === ';') {
      identSuivant();
      return true;
    }
    return false;
  };
  const exigeParO = () => {
    if (!isSuite('(')) throw new CompileError(ER.parO, identPos);
  };
  const exigeParF = () => {
    if (!isSuite(')')) throw new CompileError(ER.parF, identPos);
  };
  const exigeVirgule = () => {
    if (!isVirgule()) throw new CompileError(ER.virgule, identPos);
  };

  let profondeur = 0;

  const E = (): Node => {
    if (isSuite('(')) {
      const n = testEnCours ? analyseTest() : analyseExpression();
      exigeParF();
      return n;
    }
    throw new CompileError(ident === '' ? ER.expressionVide : ER.caracInterdit, identPos);
  };

  const analyseTest = (): Node => {
    const t1 = analyseExpression();
    const c = ident;
    if (c === '<' || c === '>' || c === '=' || c === '≤' || c === '≥') {
      identSuivant();
      const t2 = analyseExpression();
      return { k: 'op', op: c, l: t1, r: t2 };
    }
    return t1;
  };

  const lireGrandeur = (): SymbolRef => {
    const s = ctx.resolve(ident);
    if (!s) throw new CompileError(ER.varAttendue, identPos, ident.length);
    depend.add(s.id);
    identSuivant();
    return s;
  };

  const chercheGrandeur = (): Node => {
    const nom = ident;
    const pos = identPos;
    if (nom === 'Npoints' && !ctx.resolve(nom)) {
      identSuivant();
      return { k: 'npoints' };
    }
    // Δt : pas de la variable t (simulation, méthode d'Euler)
    if (nom.length > 1 && nom[0] === 'Δ' && !ctx.resolve(nom)) {
      const b = ctx.resolve(nom.slice(1));
      if (b && b.genre === 'variable') {
        identSuivant();
        depend.add(b.id);
        return { k: 'delta', s: b };
      }
    }
    const avait = (x: SymbolRef) => depend.has(x.id);
    if (nom === 'iLigne' || (nom === 'i' && (dansCrochets > 0 || ctx.indiceLibre) && !ctx.resolve('i'))) {
      identSuivant();
      return { k: 'ligne' };
    }
    let s = muette && muette.nom === nom ? muette : ctx.resolve(nom);
    if (!s && ctx.self && ctx.self.nom === nom && (cc === '[' || cc === ')' || dansSolve > 0)) s = ctx.self;
    if (!s && dansFiltre > 0 && nom === SYMBOLE_FREQUENCE.nom) s = SYMBOLE_FREQUENCE;
    if (!s && ctx.creerParametre && !nom.includes("'")) s = ctx.creerParametre(nom);
    if (!s) throw new CompileError(ER.varInconnue + nom, pos, nom.length);
    const dejaDependant = avait(s);
    depend.add(s.id);
    identSuivant();
    if (ident === '[') {
      identSuivant();
      dansCrochets++;
      const e1 = analyseExpression();
      dansCrochets--;
      if (isSuite(']')) {
        // vu[0] : la valeur initiale définie par « vu[0]=… » (méthode d'Euler)
        const init = e1.k === 'num' && e1.v === 0 ? ctx.resolve(nom + '[0]') : undefined;
        if (init) {
          if (!dejaDependant) depend.delete(s.id);
          depend.add(init.id);
          return { k: 'sym', s: init };
        }
        if (s.genre === 'variable') {
          if (e1.k === 'num') return { k: 'idx', s, ligne: null, page: null, num: Math.round(e1.v) };
          return { k: 'idx', s, ligne: e1, page: null, num: 0 };
        }
        // constante ou paramètre : l'indice est un numéro de page
        if (e1.k === 'num') return { k: 'idx', s, ligne: null, page: null, num: e1.v };
        return { k: 'idx', s, ligne: e1, page: null, num: 0 };
      }
      if (isSuite(',')) {
        // g[page, ligne]
        dansCrochets++;
        const e2 = analyseExpression();
        dansCrochets--;
        if (!isSuite(']')) throw new CompileError(ER.crochetF, identPos);
        return { k: 'idx', s, ligne: e2, page: e1, num: 0 };
      }
      throw new CompileError(ER.crochetF, identPos);
    }
    return { k: 'sym', s };
  };

  const chercheFonctionGlb = (nomMaj: string): Node | null => {
    const code = ALIAS_GLB[nomMaj] ?? (nomMaj as GlbCode);
    const pos = identPos;
    switch (code) {
      case 'MIN': case 'MAX': case 'MOY': case 'SOMME': case 'STDEV': case 'EFFTOUT': {
        identSuivant();
        exigeParO();
        const a = analyseExpression();
        exigeParF();
        return { k: 'glb', code, arg: a, vx: null, vy: null, extra: [] };
      }
      case 'DIFF': case 'DIFF2': case 'AIRE': case 'PENTE': case 'ORIGINE': {
        identSuivant();
        exigeParO();
        const vy = lireGrandeur();
        exigeVirgule();
        const vx = lireGrandeur();
        const extra: (Node | null)[] = [];
        if ((code === 'DIFF' || code === 'DIFF2') && isSuite(',')) {
          // diff(y,x,degré,nombre de points)
          extra.push(analyseExpression());
          if (isSuite(',')) extra.push(analyseExpression());
        }
        exigeParF();
        return { k: 'glb', code, arg: null, vx, vy, extra };
      }
      case 'CRENEAU': case 'TRIANGLE': case 'BITRAND': case 'CNP': case 'BESSEL': {
        // creneau(t,f[,r]) triangle(t,f[,r]) bitrand(t,période[,bits]) cnp(n,p) bessel(n,x)
        identSuivant();
        exigeParO();
        const a = analyseExpression();
        exigeVirgule();
        const b = analyseExpression();
        let c: Node | null = null;
        if ((code === 'CRENEAU' || code === 'TRIANGLE' || code === 'BITRAND') && isVirgule()) c = analyseExpression();
        exigeParF();
        if (code === 'BITRAND') aleatoire = true;
        return { k: 'glb', code, arg: a, vx: null, vy: null, extra: [b, c] };
      }
      case 'GAUSS': case 'BINOM': case 'POISSON': case 'MODUL': {
        // gauss(x,moyenne,σ) binom(x,n,p) poisson(x,moyenne) modul(x,début,fin)
        identSuivant();
        exigeParO();
        const x = analyseExpression();
        exigeVirgule();
        const a = analyseExpression();
        let b: Node | null = null;
        if (code !== 'POISSON') {
          exigeVirgule();
          b = analyseExpression();
        }
        exigeParF();
        return { k: 'glb', code, arg: x, vx: null, vy: null, extra: [a, b] };
      }
      case 'INIT': case 'EFF': case 'FREQ': {
        // init(x) eff(x) freq(x[,seuil])
        identSuivant();
        exigeParO();
        const vx = lireGrandeur();
        const extra: (Node | null)[] = [];
        if (code === 'FREQ' && isVirgule()) extra.push(analyseExpression());
        exigeParF();
        return { k: 'glb', code, arg: null, vx, vy: null, extra };
      }
      case 'PHASE': {
        // phase(y,x[,seuil]) : y par rapport à x
        identSuivant();
        exigeParO();
        const vy = lireGrandeur();
        exigeVirgule();
        const vx = lireGrandeur();
        const extra: (Node | null)[] = [];
        if (isSuite(',')) extra.push(analyseExpression());
        exigeParF();
        return { k: 'glb', code, arg: null, vx, vy, extra };
      }
      case 'POS': {
        // pos(x, équation[, up|down|min|max])
        identSuivant();
        exigeParO();
        const vx = lireGrandeur();
        exigeVirgule();
        let eq = analyseExpression();
        if (isSuite('=')) eq = { k: 'op', op: '-', l: eq, r: analyseExpression() };
        let mode = 0;
        if (isVirgule()) {
          const m = ident.toUpperCase();
          mode = m === 'UP' ? 1 : m === 'DOWN' ? 2 : m === 'MIN' || m === 'MINI' ? 3 : m === 'MAX' || m === 'MAXI' ? 4 : -1;
          if (mode < 0) throw new CompileError('Syntaxe : pos(x, équation, up|down|min|max)', identPos, ident.length);
          identSuivant();
        }
        exigeParF();
        return { k: 'glb', code, arg: eq, vx, vy: null, extra: [{ k: 'num', v: mode }] };
      }
      case 'SOLVE': {
        // solve(expression [= expression] [, mini, maxi]) : valeur de la grandeur définie qui annule l'expression
        identSuivant();
        exigeParO();
        dansSolve++;
        let eq = analyseExpression();
        if (isSuite('=')) eq = { k: 'op', op: '-', l: eq, r: analyseExpression() };
        dansSolve--;
        let mini: Node | null = null;
        let maxi: Node | null = null;
        if (isSuite(',')) {
          mini = analyseExpression();
          if (!isSuite(',')) throw new CompileError(ER.paramSolve, identPos);
          maxi = analyseExpression();
        }
        exigeParF();
        if (!ctx.self) throw new CompileError(ER.paramSolve, pos, 5);
        return { k: 'glb', code, arg: eq, vx: null, vy: ctx.self, extra: [mini, maxi] };
      }
      case 'CORR': {
        // corr(y,x) : intercorrélation (autocorrélation si y=x)
        identSuivant();
        exigeParO();
        const vy = lireGrandeur();
        exigeVirgule();
        const vx = lireGrandeur();
        exigeParF();
        return { k: 'glb', code, arg: null, vx, vy, extra: [] };
      }
      case 'ENV': {
        // env(x) env(x,max|min|fft) env(x, équation)
        identSuivant();
        exigeParO();
        const vx = lireGrandeur();
        let mode: number = ENV_MODES.MAX;
        let eq: Node | null = null;
        if (isVirgule()) {
          const m = ident.toUpperCase();
          if ((m === 'MAX' || m === 'MAXI' || m === 'MIN' || m === 'MINI' || m === 'FFT') && !ctx.resolve(ident)) {
            mode = m === 'FFT' ? ENV_MODES.FFT : m.startsWith('MIN') ? ENV_MODES.MIN : ENV_MODES.MAX;
            identSuivant();
          } else {
            eq = analyseExpression();
            if (isSuite('=')) eq = { k: 'op', op: '-', l: eq, r: analyseExpression() };
            mode = ENV_MODES.EQU;
          }
        }
        exigeParF();
        return { k: 'glb', code, arg: eq, vx, vy: null, extra: [{ k: 'num', v: mode }] };
      }
      case 'HARM': {
        // harm(x, premier, dernier) : harmoniques de rang premier à dernier
        identSuivant();
        exigeParO();
        const vx = lireGrandeur();
        exigeVirgule();
        const a = analyseExpression();
        exigeVirgule();
        const b = analyseExpression();
        exigeParF();
        return { k: 'glb', code, arg: null, vx, vy: null, extra: [a, b] };
      }
      case 'FILTRE': {
        // filtre(x, G(f)) : filtrage de x ; filtre(G(f)) : réponse impulsionnelle du filtre
        identSuivant();
        exigeParO();
        let vx: SymbolRef | null = null;
        // « filtre(x, … » : x suivi d'une virgule
        let k = p - 1;
        while (k < chars.length && chars[k] !== ',' && chars[k] !== '(' && chars[k] !== ')') k++;
        if (chars[k] === ',' && ctx.resolve(ident)) {
          vx = lireGrandeur();
          exigeVirgule();
        }
        dansFiltre++;
        const g = analyseExpression();
        dansFiltre--;
        exigeParF();
        return { k: 'glb', code, arg: g, vx, vy: null, extra: [] };
      }
      case 'LISSEF': case 'LISSEC': {
        // lisseF(x[, ordre]) lisseC(x[, ordre])
        identSuivant();
        exigeParO();
        const vx = lireGrandeur();
        const extra: (Node | null)[] = [isVirgule() ? analyseExpression() : null];
        exigeParF();
        return { k: 'glb', code, arg: null, vx, vy: null, extra };
      }
      case 'FREQINST': case 'EFFINST': case 'PHASEC': case 'TCORR': {
        // freqInst(x[, seuil]) effInst(x[, seuil]) phaseC(x) tCorr(x)
        identSuivant();
        exigeParO();
        const vx = lireGrandeur();
        const extra: (Node | null)[] = [];
        if ((code === 'FREQINST' || code === 'EFFINST') && isVirgule()) extra.push(analyseExpression());
        exigeParF();
        return { k: 'glb', code, arg: null, vx, vy: null, extra };
      }
      case 'MOYF': case 'SOMMEF': {
        // moyF(expression de f et des amplitudes du spectre)
        identSuivant();
        exigeParO();
        dansFiltre++;
        const a = analyseExpression();
        dansFiltre--;
        exigeParF();
        return { k: 'glb', code, arg: a, vx: null, vy: null, extra: [] };
      }
      case 'INTGD': {
        // intgd(x, a, b, f(x)) : x variable muette
        identSuivant();
        exigeParO();
        if (!ident || !isLettre(ident[0]) || ctx.resolve(ident)) throw new CompileError(ER.muette, identPos, Math.max(1, ident.length));
        const sauve = muette;
        const m: SymbolRef = { nom: ident, genre: 'constanteGlb', id: ID_MUETTE };
        identSuivant();
        exigeVirgule();
        const a = analyseExpression();
        exigeVirgule();
        const b = analyseExpression();
        exigeVirgule();
        muette = m;
        try {
          const f = analyseExpression();
          exigeParF();
          return { k: 'glb', code, arg: f, vx: null, vy: null, extra: [a, b] };
        } finally {
          muette = sauve;
        }
      }
      case 'PEIGNE': {
        // peigne(t, Δt)
        identSuivant();
        exigeParO();
        const t = analyseExpression();
        exigeVirgule();
        const dt = analyseExpression();
        exigeParF();
        return { k: 'glb', code, arg: t, vx: null, vy: null, extra: [dt] };
      }
      case 'INTG' as GlbCode: {
        identSuivant();
        exigeParO();
        const f = analyseExpression();
        exigeVirgule();
        const vx = lireGrandeur();
        if (isVirgule()) {
          const a = analyseExpression();
          exigeVirgule();
          const b = analyseExpression();
          exigeParF();
          return { k: 'glb', code: 'INTGDEF', arg: f, vx, vy: null, extra: [a, b] };
        }
        exigeParF();
        return { k: 'glb', code: 'INTG', arg: f, vx, vy: null, extra: [] };
      }
    }
    if (nomMaj === 'PAGE') {
      // page(n) : valeur de la grandeur sur la page n (Pages > Calculer page)
      if (!ctx.fonctionPage) throw new CompileError(ER.page, pos, 4);
      identSuivant();
      exigeParO();
      const e = analyseExpression();
      exigeParF();
      if (e.k !== 'num' || !(e.v >= 1)) throw new CompileError('page(n) : n doit être un numéro de page', pos, 4);
      const n = Math.round(e.v);
      return { k: 'sym', s: { nom: 'page' + n, genre: 'constanteGlb', id: ID_PAGE + n } };
    }
    if (NOMS_GLB_REGRESSI.has(nomMaj)) throw new CompileError(ER.pasEncore + nomMaj, pos, nomMaj.length);
    return null;
  };

  const analyseElement = (): Node => {
    if (++profondeur > 400) throw new CompileError(ER.trop, identPos);
    try {
      if (ident === '') throw new CompileError(ER.expressionVide, identPos);
      if (isLettre(ident[0])) {
        if (ident === 'π' || ident === 'Π' || ident === 'pi' || ident === 'Pi') {
          identSuivant();
          return { k: 'num', v: Math.PI };
        }
        if (ident === 'j' && !ctx.resolve('j')) {
          identSuivant();
          return { k: 'j' };
        }
        const maj = ident.toUpperCase();
        // d(y)/d(x)
        if (ident === 'd' && cc === '(' && !ctx.resolve('d')) {
          identSuivant();
          exigeParO();
          const vy = lireGrandeur();
          exigeParF();
          if (!isSuite('/')) throw new CompileError(ER.virgule, identPos);
          if (!isSuite('d')) throw new CompileError(ER.virgule, identPos);
          exigeParO();
          const vx = lireGrandeur();
          exigeParF();
          return { k: 'glb', code: 'DIFF', arg: null, vx, vy, extra: [] };
        }
        if (ident === 'u' && cc === '(') {
          identSuivant();
          exigeParO();
          const n = analyseExpression();
          exigeParF();
          if (n.k !== 'sym') throw new CompileError('Syntaxe : u(grandeur)', identPos);
          return { k: 'incert', s: n.s };
        }
        // Regressi exige « nom( » ; on tolère « nom (x) » (ex. « not (x) » dans un exemple officiel)
        let k = p - 1;
        while (k < chars.length && chars[k] === ' ') k++;
        const parSuit = chars[k] === '(';
        if (parSuit && maj in FONCTIONS) {
          identSuivant();
          if (FONCTIONS_ALEATOIRES.has(maj)) aleatoire = true;
          const a = E();
          return { k: 'fn', name: maj, a };
        }
        if (parSuit || cc === '') {
          const g = chercheFonctionGlb(maj);
          if (g) return g;
        }
        if (maj === 'IF' || maj === 'SI') {
          identSuivant();
          exigeParO();
          const sauve = testEnCours;
          testEnCours = true;
          const t = analyseTest();
          testEnCours = sauve;
          exigeVirgule();
          const pp = analyseExpression();
          exigeVirgule();
          const nn = analyseExpression();
          exigeParF();
          return { k: 'if', t, p: pp, n: nn };
        }
        if (maj === 'PIECEWISE') {
          identSuivant();
          exigeParO();
          const tests: Node[] = [];
          const values: Node[] = [];
          for (;;) {
            const sauve = testEnCours;
            testEnCours = true;
            const t = analyseTest();
            testEnCours = sauve;
            if (ident === ')') {
              // dernier élément : le « sinon »
              identSuivant();
              return { k: 'pw', tests, values, els: t };
            }
            exigeVirgule();
            const v = analyseExpression();
            tests.push(t);
            values.push(v);
            exigeVirgule();
          }
        }
        return chercheGrandeur();
      }
      if (isDigit(ident[0]) || ident[0] === '.') {
        const v = Number(ident);
        if (!Number.isFinite(v)) throw new CompileError(ER.nombre, identPos);
        identSuivant();
        return { k: 'num', v };
      }
      return E();
    } finally {
      profondeur--;
    }
  };

  const analyseFacteur = (): Node => {
    let n = analyseElement();
    while (getOperateur() === '^') {
      identSuivant();
      let signe = '+';
      const c = getOperateur();
      if (c === '+' || c === '-') {
        signe = c;
        identSuivant();
      }
      let e = analyseElement();
      if (signe === '-') e = e.k === 'num' ? { k: 'num', v: -e.v } : { k: 'fn', name: 'OPP', a: e };
      n = e.k === 'num' && e.v === 2 ? { k: 'fn', name: 'SQR', a: n } : { k: 'op', op: '^', l: n, r: e };
    }
    return n;
  };

  const analyseTerme = (): Node => {
    let n = analyseFacteur();
    let c = getOperateur();
    while (c === '*' || c === '/') {
      identSuivant();
      const c2 = getOperateur();
      if (['+', '-', '*', '/', ',', '=', '>', '<'].includes(c2)) throw new CompileError(ER.doubleOperateur + c + c2, identPos);
      const r = analyseFacteur();
      n = { k: 'op', op: c, l: n, r };
      c = getOperateur();
    }
    return n;
  };

  const analyseExpression = (): Node => {
    let c = getOperateur();
    if (c === '+' || c === '-' || c === 'N') identSuivant();
    else c = '+';
    let n = analyseTerme();
    if (c === '-') n = n.k === 'num' ? { k: 'num', v: -n.v } : { k: 'fn', name: 'OPP', a: n };
    else if (c === 'N') n = { k: 'fn', name: 'NOT', a: n };
    c = getOperateur();
    while (['+', '-', 'O', 'X', 'A', 'M', 'N'].includes(c)) {
      identSuivant();
      const r = analyseTerme();
      n = { k: 'op', op: c, l: n, r };
      c = getOperateur();
    }
    return n;
  };

  // --- départ
  if (src.trim() === '') throw new CompileError(ER.expressionVide, 0);
  csuivant();
  identSuivant();
  const ast = analyseExpression();
  if (ident !== '') throw new CompileError(ER.caracInterdit + ' : ' + ident, identPos, ident.length);
  verifierComplexes(ast, !!ctx.complexePermis);
  verifierIsolees(ast);
  return { ast, depend, genre: genreDe(ast), aleatoire };
}

/** Vrai si le sous-arbre contient j */
export function contientJ(n: Node): boolean {
  switch (n.k) {
    case 'j': return true;
    case 'op': return contientJ(n.l) || contientJ(n.r);
    // abs, arg, re, im rendent un réel
    case 'fn': return !FONCTIONS_REEL.has(n.name) && contientJ(n.a);
    case 'if': return contientJ(n.t) || contientJ(n.p) || contientJ(n.n);
    case 'pw': return n.tests.some(contientJ) || n.values.some(contientJ) || contientJ(n.els);
    case 'glb': return (!!n.arg && contientJ(n.arg)) || n.extra.some((x) => !!x && contientJ(x));
    case 'idx': return (!!n.ligne && contientJ(n.ligne)) || (!!n.page && contientJ(n.page));
    default: return false;
  }
}

/** Fonctions calculées sur toute la colonne par Fourier : seules dans l'expression (erFonctionGlbIsole) */
export const GLB_ISOLEES = new Set<GlbCode>(['CORR', 'ENV', 'HARM', 'FILTRE', 'LISSEF', 'LISSEC']);

function verifierIsolees(ast: Node) {
  const voir = (n: Node, racine: boolean) => {
    if (n.k === 'glb' && GLB_ISOLEES.has(n.code) && !racine) throw new CompileError(ER.isole, 0);
    switch (n.k) {
      case 'op': voir(n.l, false); voir(n.r, false); return;
      case 'fn': voir(n.a, false); return;
      case 'if': voir(n.t, false); voir(n.p, false); voir(n.n, false); return;
      case 'pw': n.tests.forEach((x) => voir(x, false)); n.values.forEach((x) => voir(x, false)); voir(n.els, false); return;
      case 'glb': if (n.arg) voir(n.arg, false); n.extra.forEach((x) => x && voir(x, false)); return;
    }
  };
  voir(ast, true);
}

/** Fonctions calculables sur un complexe (TransformeComplexe) */
const FONCTIONS_CPX = new Set(['OPP', 'SQR', 'SQRT', 'INV', 'EXP']);
/** Fonctions qui rendent un réel à partir d'un complexe */
const FONCTIONS_REEL = new Set(['ABS', 'ARG', 'RE', 'IM']);

/**
 * Comme Regressi, un complexe n'est permis que sous abs, arg, re ou im
 * (ou dans une définition de filtre) ; marque ces fonctions pour l'évaluation complexe.
 */
function verifierComplexes(ast: Node, permis: boolean) {
  const voir = (n: Node, cpx: boolean) => {
    switch (n.k) {
      case 'j':
        if (!cpx) throw new CompileError(ER.reel, 0);
        return;
      case 'op':
        if (cpx && n.op === '^' && contientJ(n.l) && (n.r.k !== 'num' || contientJ(n.r))) throw new CompileError(ER.exposantCpx, 0);
        if (cpx && !['+', '-', '*', '/', '^'].includes(n.op) && (contientJ(n.l) || contientJ(n.r))) throw new CompileError(ER.fonctNonCpx, 0);
        voir(n.l, cpx);
        voir(n.r, cpx);
        return;
      case 'fn':
        if (FONCTIONS_REEL.has(n.name) && contientJ(n.a)) {
          n.cplx = true;
          voir(n.a, true);
          return;
        }
        if (contientJ(n.a) && !(cpx && FONCTIONS_CPX.has(n.name))) throw new CompileError(cpx ? ER.fonctNonCpx : ER.reel, 0);
        voir(n.a, cpx);
        return;
      case 'if': voir(n.t, false); voir(n.p, cpx); voir(n.n, cpx); return;
      case 'pw': n.tests.forEach((x) => voir(x, false)); n.values.forEach((x) => voir(x, cpx)); voir(n.els, cpx); return;
      case 'glb': if (n.arg) voir(n.arg, n.code === 'FILTRE'); n.extra.forEach((x) => x && voir(x, false)); return;
      case 'idx': if (n.ligne) voir(n.ligne, false); if (n.page) voir(n.page, false); return;
    }
  };
  voir(ast, permis);
}

/** Port de Tfonction.genreFonction : variable > constante (par page) > constante globale. */
export function genreDe(n: Node): Genre {
  const max = (...g: Genre[]): Genre =>
    g.includes('variable') ? 'variable' : g.some((x) => x === 'constante' || x === 'parametre') ? 'constante' : 'constanteGlb';
  switch (n.k) {
    case 'num': case 'j': return 'constanteGlb';
    case 'ligne': return 'variable';
    case 'npoints': case 'delta': return 'constante';
    case 'sym': return n.s.genre === 'parametre' ? 'constante' : n.s.genre;
    case 'incert': return n.s.genre === 'parametre' ? 'constante' : n.s.genre;
    case 'op': return max(genreDe(n.l), genreDe(n.r));
    case 'fn': return genreDe(n.a);
    case 'if': return max(genreDe(n.t), genreDe(n.p), genreDe(n.n));
    case 'pw': return max(...n.tests.map(genreDe), ...n.values.map(genreDe), genreDe(n.els));
    case 'idx':
      if (n.s.genre === 'variable') return n.ligne ? max('constante', genreDe(n.ligne)) : 'constante';
      return 'constanteGlb';
    case 'glb':
      switch (n.code) {
        case 'MIN': case 'MAX': case 'MOY': case 'SOMME': case 'STDEV': case 'EFFTOUT': {
          const g = n.arg ? genreDe(n.arg) : 'constanteGlb';
          return g === 'variable' ? 'constante' : 'constanteGlb';
        }
        case 'DIFF': case 'DIFF2': case 'INTG': case 'CORR': case 'ENV': case 'HARM': case 'FILTRE': return 'variable';
        case 'LISSEF': case 'LISSEC': case 'FREQINST': case 'EFFINST': case 'PHASEC': case 'TCORR': return 'variable';
        case 'INTGDEF': return 'constante';
        case 'CRENEAU': case 'TRIANGLE': case 'BITRAND': case 'CNP': case 'BESSEL': case 'INTGD': case 'PEIGNE':
        case 'GAUSS': case 'BINOM': case 'POISSON': case 'MODUL':
          return max(...[n.arg, ...n.extra].filter((x): x is Node => !!x).map(genreDe));
        case 'SOLVE': {
          // la grandeur définie (inconnue) ne compte pas
          const sans = (m: Node): Genre[] => {
            if (m.k === 'sym' && m.s.id === n.vy!.id) return [];
            switch (m.k) {
              case 'op': return [...sans(m.l), ...sans(m.r)];
              case 'fn': return sans(m.a);
              case 'if': return [...sans(m.t), ...sans(m.p), ...sans(m.n)];
              default: return [genreDe(m)];
            }
          };
          return max('constanteGlb', ...[n.arg!, ...n.extra.filter((x): x is Node => !!x)].flatMap(sans));
        }
        default: return 'constante';
      }
  }
}
