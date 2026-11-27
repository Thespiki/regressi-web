/**
 * Pages > Nouvelle > Calculer page (pagecalc.pas) : nouvelle page dont chaque variable expérimentale
 * est la somme, la moyenne, le maximum, le minimum ou l'écart-type des pages expérimentales,
 * ou une expression de page(1), page(2)… Les pages sont interpolées linéairement sur les abscisses
 * de la première page, dans la zone commune à toutes.
 */
import { compile, CompileError, ID_PAGE, type Node } from './calc/compiler';
import type { Workspace } from './calc/workspace';
import { pageVierge } from './pages';
import { variablesExp, type Page, type RegressiDoc } from './model';

export const CALCULS_PAGE = ['Somme', 'Moyenne', 'Maximum', 'Minimum', 'Écart-type', 'Autres…'] as const;
export type CalculPageMode = 0 | 1 | 2 | 3 | 4 | 5;

/** Pages (indices à partir de 0) utilisées par une expression : page(n) */
function pagesDe(n: Node, out: Set<number>): void {
  switch (n.k) {
    case 'sym':
      if (n.s.id > ID_PAGE && n.s.id < ID_PAGE + 100000) out.add(n.s.id - ID_PAGE - 1);
      return;
    case 'op': pagesDe(n.l, out); pagesDe(n.r, out); return;
    case 'fn': pagesDe(n.a, out); return;
    case 'if': pagesDe(n.t, out); pagesDe(n.p, out); pagesDe(n.n, out); return;
    case 'pw': n.tests.forEach((x) => pagesDe(x, out)); n.values.forEach((x) => pagesDe(x, out)); pagesDe(n.els, out); return;
    case 'glb': if (n.arg) pagesDe(n.arg, out); n.extra.forEach((x) => x && pagesDe(x, out)); return;
  }
}

/** Compile l'expression d'une page calculée ; lève CompileError */
export function compilerExpressionPage(texte: string, ws: Workspace): { ast: Node; pages: number[] } {
  const c = compile(texte.replace(/,/g, '.'), {
    fonctionPage: true,
    resolve: (nom) => {
      const g = ws.byName(nom);
      return g && g.kind === 'constanteGlb' ? { nom: g.nom, genre: 'constanteGlb', id: g.id } : undefined;
    },
  });
  const s = new Set<number>();
  pagesDe(c.ast, s);
  return { ast: c.ast, pages: [...s].sort((a, b) => a - b) };
}

/**
 * Calcule la nouvelle page (sans l'ajouter). Renvoie un message d'erreur en cas d'échec.
 * L'expression est évaluée avec page(n) = valeur interpolée de la variable sur la page n.
 */
export function calculerPage(doc: RegressiDoc, ws: Workspace, mode: CalculPageMode, expression = ''): Page | string {
  let pages: number[];
  let ast: Node | null = null;
  if (mode === 5) {
    try {
      ({ ast, pages } = compilerExpressionPage(expression, ws));
    } catch (e) {
      return e instanceof CompileError ? e.message : String(e);
    }
    if (pages.some((p) => p < 0 || p >= doc.pages.length)) return `Il n'y a que ${doc.pages.length} pages`;
    if (pages.length === 0) return 'Expression sans page(n)';
  } else pages = doc.pages.map((p, k) => (p.experimentale ? k : -1)).filter((k) => k >= 0);
  if (pages.length === 0) return 'Pas de page expérimentale';

  // pages triées selon la première variable (tri)
  const tries = new Map<number, { x: Float64Array; cols: Float64Array[] }>();
  for (const p of pages) {
    const pg = doc.pages[p];
    const ordre = Array.from({ length: pg.nmes }, (_, i) => i).filter((i) => Number.isFinite(pg.valeurs[0][i]));
    ordre.sort((a, b) => pg.valeurs[0][a] - pg.valeurs[0][b]);
    tries.set(p, {
      x: Float64Array.from(ordre, (i) => pg.valeurs[0][i]),
      cols: pg.valeurs.map((c) => Float64Array.from(ordre, (i) => c[i])),
    });
  }
  let mini = -Infinity, maxi = Infinity;
  for (const { x } of tries.values()) {
    if (x.length === 0) return 'Page vide';
    mini = Math.max(mini, x[0]);
    maxi = Math.min(maxi, x[x.length - 1]);
  }
  if (maxi < mini) return 'Pas de zone commune aux pages';
  const premiere = tries.get(pages[0])!;
  const t = Array.from(premiere.x).filter((v) => v >= mini && v <= maxi);
  const n = t.length;

  // interpolation linéaire de chaque page sur les abscisses communes
  const interpole = (p: number, col: number): Float64Array => {
    const { x, cols } = tries.get(p)!;
    const y = cols[col];
    const out = new Float64Array(n);
    let j = 0;
    for (let i = 0; i < n; i++) {
      while (j < x.length - 1 && x[j] < t[i]) j++;
      if (j === 0 || x[j] === x[j - 1]) out[i] = y[j];
      else out[i] = y[j] + ((t[i] - x[j]) * (y[j] - y[j - 1])) / (x[j] - x[j - 1]);
    }
    return out;
  };

  const nv = variablesExp(doc).length;
  const page = pageVierge(doc, pages[0]);
  page.nmes = n;
  page.experimentale = false;
  page.valeurs = Array.from({ length: nv }, () => new Float64Array(n).fill(NaN));
  page.valeurs[0].set(t);
  const N = pages.length;
  for (let g = 1; g < nv; g++) {
    const Y = pages.map((p) => interpole(p, g));
    const col = page.valeurs[g];
    for (let i = 0; i < n; i++) {
      let z = mode === 2 ? -Infinity : mode === 3 ? Infinity : 0;
      let z2 = 0;
      if (mode === 5) {
        const m = new Map<number, number>();
        pages.forEach((p, k) => m.set(ID_PAGE + p + 1, Y[k][i]));
        z = ws.evaluerAvec(ast!, 0, i, m);
      } else {
        for (const y of Y) {
          const v = y[i];
          if (mode === 0 || mode === 1) z += v;
          else if (mode === 2) z = Math.max(z, v);
          else if (mode === 3) z = Math.min(z, v);
          else {
            z += v;
            z2 += v * v;
          }
        }
        if (mode === 1) z /= N;
        else if (mode === 4) z = N > 1 ? Math.sqrt(Math.max(0, (z2 - (z * z) / N) / (N - 1))) : NaN;
      }
      col[i] = z;
    }
  }
  page.commentaire = mode === 5 ? expression : `${CALCULS_PAGE[mode]}(1..${Math.max(...pages) + 1})`;
  return page;
}
