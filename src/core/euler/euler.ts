/**
 * Méthode d'Euler pas à pas (graphEuler.pas, systdiff.pas : ModeleEuler).
 *
 * Lignes du type « v[i]=v[i-1]+g*Δt » : chaque grandeur modélisée est recalculée à chaque pas,
 * dans l'ordre des lignes (une ligne voit la nouvelle valeur des lignes précédentes). La valeur
 * initiale est le paramètre « v0 » créé automatiquement (ou une grandeur v0 existante, auquel cas
 * Regressi prend la première mesure). Les autres noms inconnus deviennent des paramètres.
 */
import { compile, CompileError, isCaracGrandeur, type Node, type SymbolRef } from '../calc/compiler';
import { isLigneComment, type GrandeurRT, type Workspace } from '../calc/workspace';

export const ID_INDICE = 3_000_000;
export const ID_DELTAT = 3_000_001;
export const NBRE_PAS_MIN = 4;
export const NBRE_PAS_MAX = 1024;
export const NBRE_PAS_DEFAUT = 16;

export interface ParamEuler {
  nom: string;
  id: number;
  valeur: number;
  unite: string;
  /** paramètre « valeur initiale » de cette grandeur */
  initiale?: GrandeurRT;
}

export interface ModeleEuler {
  ligne: number;
  enTete: string;
  y: GrandeurRT;
  ast: Node;
  /** paramètre valeur initiale, sinon première mesure */
  init: ParamEuler | null;
}

export interface ResultatEuler {
  /** valeurs aux N+1 instants de calcul, par modèle */
  valeurs: Float64Array[];
  /** valeurs du modèle aux instants de mesure (interpolées) */
  theoriques: Float64Array[];
  /** écart relatif données-modèle, par modèle */
  precision: number[];
  nbrePas: number;
  deltat: number;
  erreur?: string;
}

export interface ErreurEuler {
  ligne: number;
  message: string;
}

/** Remplace les références indexées aux grandeurs modélisées (v[i-1], v[i]) par leur valeur courante. */
function etatCourant(n: Node, etats: Set<number>): Node {
  switch (n.k) {
    case 'idx':
      if (etats.has(n.s.id)) return { k: 'sym', s: n.s };
      return { ...n, ligne: n.ligne && etatCourant(n.ligne, etats), page: n.page && etatCourant(n.page, etats) };
    case 'op':
      return { ...n, l: etatCourant(n.l, etats), r: etatCourant(n.r, etats) };
    case 'fn':
      return { ...n, a: etatCourant(n.a, etats) };
    case 'if':
      return { ...n, t: etatCourant(n.t, etats), p: etatCourant(n.p, etats), n: etatCourant(n.n, etats) };
    case 'pw':
      return {
        ...n, tests: n.tests.map((x) => etatCourant(x, etats)), values: n.values.map((x) => etatCourant(x, etats)),
        els: etatCourant(n.els, etats),
      };
    case 'glb':
      return { ...n, arg: n.arg && etatCourant(n.arg, etats), extra: n.extra.map((x) => x && etatCourant(x, etats)) };
    default:
      return n;
  }
}

export class Euler {
  modeles: ModeleEuler[] = [];
  params: ParamEuler[] = [];
  erreurs: ErreurEuler[] = [];

  constructor(public ws: Workspace) {}

  get temps(): GrandeurRT | undefined {
    return this.ws.variables[0];
  }

  /** Nom du pas de calcul : Δ suivi du nom de la première variable (Δt) */
  get nomDeltat(): string {
    return 'Δ' + (this.temps?.nom ?? 't');
  }

  get definie() {
    return this.modeles.length > 0 && this.erreurs.length === 0;
  }

  /**
   * Compile les lignes ; les valeurs des paramètres sont reprises par nom dans `anciennes`.
   * Les valeurs initiales nouvellement créées valent la première mesure de la page `page`.
   */
  compiler(lignes: string[], anciennes: Map<string, number>, page: number): boolean {
    this.modeles = [];
    this.params = [];
    this.erreurs = [];
    const ws = this.ws;
    const nomDt = this.nomDeltat;
    const creer = (nom: string, initiale?: GrandeurRT): ParamEuler => {
      let p = this.params.find((x) => x.nom === nom);
      if (!p) {
        let valeur = anciennes.get(nom) ?? NaN;
        if (!Number.isFinite(valeur) && initiale) valeur = ws.colonne(page, initiale)?.[0] ?? NaN;
        if (!Number.isFinite(valeur)) valeur = 1;
        p = { nom, id: -1 - this.params.length, valeur, unite: initiale?.unite ?? '', initiale };
        this.params.push(p);
      } else if (initiale && !p.initiale) {
        p.initiale = initiale;
        p.unite = initiale.unite;
      }
      return p;
    };
    const symbole = (p: ParamEuler): SymbolRef => ({ nom: p.nom, genre: 'parametre', id: p.id });
    // Grandeurs modélisées : elles sont connues avant la compilation des expressions.
    const lus: { ligne: number; texte: string; enTete: string; y: GrandeurRT; expr: string; posEgal: number }[] = [];
    lignes.forEach((brute, n) => {
      if (this.erreurs.length) return;
      const t = brute.trim();
      if (t === '' || isLigneComment(brute) || t.includes(':=')) return;
      const posEgal = t.indexOf('=');
      if (posEgal < 0) {
        this.erreurs.push({ ligne: n, message: 'Signe = absent' });
        return;
      }
      let i = 0;
      while (i < posEgal && isCaracGrandeur(t[i])) i++;
      const nom = t.slice(0, i);
      const reste = t.slice(i, posEgal).trim();
      if (reste !== '' && reste.replace(/\s/g, '') !== '[i]') {
        this.erreurs.push({ ligne: n, message: `Syntaxe : ${nom}[i]=…` });
        return;
      }
      const y = ws.byName(nom);
      // « a=2 » : un paramètre n'est pas une ligne de modèle (LigneModele)
      if (!y || y.kind === 'parametre') {
        if (!y) this.erreurs.push({ ligne: n, message: `Grandeur inconnue : ${nom}` });
        return;
      }
      if (y.kind !== 'variable') {
        this.erreurs.push({ ligne: n, message: `${nom} n'est pas une variable` });
        return;
      }
      if (lus.some((l) => l.y === y)) {
        this.erreurs.push({ ligne: n, message: `${nom} est déjà modélisée` });
        return;
      }
      lus.push({ ligne: n, texte: t, enTete: t.slice(0, posEgal).trim(), y, expr: t.slice(posEgal + 1), posEgal });
    });
    if (this.erreurs.length) return false;
    const etats = new Set(lus.map((l) => l.y.id));
    for (const l of lus) {
      let compiled;
      try {
        compiled = compile(l.expr, {
          resolve: (s) => {
            if (s === 'i') return { nom: 'i', genre: 'constante', id: ID_INDICE };
            if (s === nomDt) return { nom: s, genre: 'constante', id: ID_DELTAT };
            const p = this.params.find((x) => x.nom === s);
            if (p) return symbole(p);
            const g = ws.byName(s);
            if (!g || g.kind === 'parametre') return undefined;
            return { nom: g.nom, genre: g.kind, id: g.id };
          },
          creerParametre: (nom) => symbole(creer(nom)),
        });
      } catch (e) {
        if (e instanceof CompileError) {
          this.erreurs.push({ ligne: l.ligne, message: e.message });
          return false;
        }
        throw e;
      }
      this.modeles.push({ ligne: l.ligne, enTete: l.enTete, y: l.y, ast: etatCourant(compiled.ast, etats), init: null });
    }
    // Valeurs initiales (IndexGrandeurInitiale) : y0 existante, sinon paramètre créé
    for (const m of this.modeles) {
      const nomInit = m.y.nom + '0';
      const g = ws.byName(nomInit);
      if (g && g.kind !== 'parametre') continue; // grandeur expérimentale : première mesure
      m.init = creer(nomInit, m.y);
    }
    if (this.params.length > 6) {
      this.erreurs.push({ ligne: 0, message: 'Plus de six paramètres ou variables' });
      return false;
    }
    if (this.modeles.filter((m) => m.init).length > 3) {
      this.erreurs.push({ ligne: 0, message: 'Plus de trois variables' });
      return false;
    }
    if (this.params.filter((p) => !p.initiale).length > 3) {
      this.erreurs.push({ ligne: 0, message: 'Plus de trois paramètres' });
      return false;
    }
    return true;
  }

  /** Valeurs initiales égales aux premières mesures (bouton à côté de chaque valeur initiale) */
  initialiser(page: number, p?: ParamEuler) {
    for (const q of this.params) {
      if (!q.initiale || (p && p !== q)) continue;
      const v = this.ws.colonne(page, q.initiale)?.[0];
      if (v !== undefined && Number.isFinite(v)) q.valeur = v;
    }
  }

  /** ModeleEuler + CalculJ */
  calculer(page: number, nbrePas: number): ResultatEuler {
    const ws = this.ws;
    const N = Math.max(NBRE_PAS_MIN, Math.min(NBRE_PAS_MAX, Math.round(nbrePas)));
    const T = this.temps ? ws.colonne(page, this.temps) : undefined;
    const nmes = ws.doc.pages[page]?.nmes ?? 0;
    const M = this.modeles.length;
    const res: ResultatEuler = {
      valeurs: this.modeles.map(() => new Float64Array(N + 1).fill(NaN)),
      theoriques: this.modeles.map(() => new Float64Array(nmes).fill(NaN)),
      precision: this.modeles.map(() => NaN),
      nbrePas: N,
      deltat: NaN,
    };
    if (!T || nmes < 2 || M === 0) return res;
    const dt = (T[nmes - 1] - T[0]) / N;
    res.deltat = dt;
    const surcharge = new Map<number, number>();
    for (const p of this.params) surcharge.set(p.id, p.valeur);
    surcharge.set(ID_DELTAT, dt);
    surcharge.set(ID_INDICE, 0);
    this.modeles.forEach((m, k) => {
      const v0 = m.init ? m.init.valeur : (ws.colonne(page, m.y)?.[0] ?? NaN);
      res.valeurs[k][0] = v0;
      surcharge.set(m.y.id, v0);
    });
    let erreur: string | undefined;
    for (let i = 1; i <= N && !erreur; i++) {
      surcharge.set(ID_INDICE, i);
      for (let k = 0; k < M; k++) {
        const v = ws.evaluerAvec(this.modeles[k].ast, page, 0, surcharge);
        if (!Number.isFinite(v)) {
          erreur = `Erreur de domaine de définition (${this.modeles[k].enTete}, i=${i})`;
          break;
        }
        res.valeurs[k][i] = v;
        surcharge.set(this.modeles[k].y.id, v);
      }
    }
    if (erreur) {
      res.erreur = erreur;
      return res;
    }
    // Valeurs aux instants de mesure : interpolation le long du modèle du temps
    const kT = this.modeles.findIndex((m) => m.y === this.temps);
    if (kT < 0) {
      res.erreur = `Il faut une ligne ${this.temps?.nom ?? 't'}[i]=… pour comparer aux mesures`;
      return res;
    }
    const yT = res.valeurs[kT];
    for (let k = 0; k < M; k++) res.theoriques[k][0] = res.valeurs[k][0];
    let j = 0;
    for (let i = 1; i < nmes; i++) {
      const t = T[i];
      while (yT[j] < t && j < N) j++;
      const jj = Math.max(j, 1);
      const coeff = (yT[jj] - t) / (yT[jj] - yT[jj - 1]);
      res.theoriques[kT][i] = t;
      for (let k = 0; k < M; k++) {
        if (k !== kT) res.theoriques[k][i] = res.valeurs[k][jj - 1] * coeff + res.valeurs[k][jj] * (1 - coeff);
      }
    }
    // Écart relatif données-modèle (PrecisionModele)
    this.modeles.forEach((m, k) => {
      const Y = ws.colonne(page, m.y);
      if (!Y) return;
      let J = 0, S = 0;
      for (let i = 0; i < nmes; i++) {
        if (!Number.isFinite(Y[i])) continue;
        S += Y[i] * Y[i];
        const e = res.theoriques[k][i] - Y[i];
        if (Number.isFinite(e)) J += e * e;
      }
      res.precision[k] = Math.sqrt(J / S);
    });
    return res;
  }
}
