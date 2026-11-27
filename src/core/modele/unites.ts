/**
 * Algèbre des unités (version simplifiée de uniteker.pas) : suffisante pour
 * déduire l'unité des paramètres d'un modèle à partir de celles des grandeurs.
 * Une unité est un produit de symboles élevés à une puissance entière :
 * "m/s2", "m.s-1", "kg·m²/s²", "V", "Ω"…
 */
import type { Node } from '../calc/compiler';

export type Unite = Map<string, number>;

const SUP: Record<string, string> = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', '⁻': '-', '⁺': '+' };
const VERS_SUP: Record<string, string> = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '-': '⁻' };

/** Analyse une unité ; renvoie undefined si elle n'est pas reconnue. */
export function lireUnite(texte: string): Unite | undefined {
  let s = texte.trim();
  const u: Unite = new Map();
  if (s === '' || s === '1' || s === '-') return u;
  s = s.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺]/g, (c) => SUP[c]);
  let signe = 1;
  let i = 0;
  if (s.startsWith('1/')) {
    signe = -1;
    i = 2;
  }
  while (i < s.length) {
    const c = s[i];
    if (c === '/') {
      signe = -1;
      i++;
      continue;
    }
    if (c === '.' || c === '·' || c === '*' || c === ' ' || c === '×') {
      i++;
      continue;
    }
    if (c === '(' || c === ')') {
      i++;
      continue;
    }
    const m = /^([A-Za-zµΩ°%Ͱ-Ͽ']+)([-+]?\d+)?/.exec(s.slice(i));
    if (!m) return undefined;
    const sym = m[1];
    const e = (m[2] ? parseInt(m[2], 10) : 1) * signe;
    u.set(sym, (u.get(sym) ?? 0) + e);
    i += m[0].length;
  }
  for (const [k, v] of u) if (v === 0) u.delete(k);
  return u;
}

export function produit(a: Unite, b: Unite, eb = 1): Unite {
  const r = new Map(a);
  for (const [k, v] of b) {
    const n = (r.get(k) ?? 0) + v * eb;
    if (n === 0) r.delete(k);
    else r.set(k, n);
  }
  return r;
}

export function puissance(a: Unite, n: number): Unite | undefined {
  const r: Unite = new Map();
  for (const [k, v] of a) {
    const e = v * n;
    if (!Number.isInteger(e)) return undefined;
    if (e !== 0) r.set(k, e);
  }
  return r;
}

export function egales(a: Unite, b: Unite): boolean {
  if (a.size !== b.size) return false;
  for (const [k, v] of a) if (b.get(k) !== v) return false;
  return true;
}

const exposant = (n: number) => (n === 1 ? '' : String(n).replace(/./g, (c) => VERS_SUP[c] ?? c));

/** Écrit une unité comme Regressi : "m/s²", "1/s", "V.A"… */
export function ecrireUnite(u: Unite): string {
  const num = [...u].filter(([, v]) => v > 0);
  const den = [...u].filter(([, v]) => v < 0);
  const f = (l: [string, number][], s = 1) => l.map(([k, v]) => k + exposant(v * s)).join('.');
  if (den.length === 0) return f(num);
  return (num.length ? f(num) : '1') + '/' + f(den, -1);
}

const SANS_DIMENSION = new Set([
  'EXP', 'LN', 'LOG', 'SIN', 'COS', 'TAN', 'ASIN', 'ACOS', 'ATAN', 'CH', 'SH', 'TH', 'ACH', 'ASH', 'ATH', 'ERF', 'SINC', 'GAMMA', 'FACT',
]);

/**
 * Déduit l'unité des paramètres pour que « attendue = expression ».
 * @param connues unités des grandeurs (par id de symbole) ; enrichi des paramètres trouvés
 * @param inconnus ids des paramètres dont l'unité est à trouver
 */
export function deduireUnites(expr: Node, attendue: Unite | undefined, connues: Map<number, Unite>, inconnus: Set<number>): void {
  const unite = (n: Node): Unite | undefined => {
    switch (n.k) {
      case 'num': return new Map();
      case 'sym': return connues.get(n.s.id);
      case 'op': {
        const a = unite(n.l), b = unite(n.r);
        switch (n.op) {
          case '+': case '-': return a ?? b;
          case '*': return a && b ? produit(a, b) : undefined;
          case '/': return a && b ? produit(a, b, -1) : undefined;
          case '^': return a && n.r.k === 'num' ? puissance(a, n.r.v) : undefined;
          default: return new Map();
        }
      }
      case 'fn': {
        if (n.name === 'SQR') { const a = unite(n.a); return a && puissance(a, 2); }
        if (n.name === 'SQRT') { const a = unite(n.a); return a && puissance(a, 0.5); }
        if (n.name === 'ABS' || n.name === 'OPP' || n.name === 'INT' || n.name === 'ROUND' || n.name === 'CEIL' || n.name === 'FLOOR') return unite(n.a);
        if (n.name === 'INV') { const a = unite(n.a); return a && puissance(a, -1); }
        return new Map();
      }
      default: return undefined;
    }
  };
  const fixer = (n: Node, u: Unite | undefined) => {
    if (!u) return;
    switch (n.k) {
      case 'sym':
        if (inconnus.has(n.s.id) && !connues.has(n.s.id)) connues.set(n.s.id, u);
        return;
      case 'op':
        switch (n.op) {
          case '+': case '-':
            fixer(n.l, u);
            fixer(n.r, u);
            return;
          case '*': {
            const a = unite(n.l), b = unite(n.r);
            if (a && !b) fixer(n.r, produit(u, a, -1));
            else if (b && !a) fixer(n.l, produit(u, b, -1));
            return;
          }
          case '/': {
            const a = unite(n.l), b = unite(n.r);
            if (b && !a) fixer(n.l, produit(u, b));
            else if (a && !b) fixer(n.r, produit(a, u, -1));
            return;
          }
          case '^':
            if (n.r.k === 'num' && n.r.v !== 0) fixer(n.l, puissance(u, 1 / n.r.v));
            else fixer(n.r, new Map());
            return;
        }
        return;
      case 'fn':
        if (n.name === 'SQR') fixer(n.a, puissance(u, 0.5));
        else if (n.name === 'SQRT') fixer(n.a, puissance(u, 2));
        else if (n.name === 'INV') fixer(n.a, puissance(u, -1));
        else if (n.name === 'ABS' || n.name === 'OPP') fixer(n.a, u);
        else if (SANS_DIMENSION.has(n.name)) fixer(n.a, new Map());
        return;
      case 'if':
        fixer(n.p, u);
        fixer(n.n, u);
        return;
    }
  };
  // Arguments des fonctions transcendantes : sans dimension, quel que soit le contexte
  const parcourir = (n: Node) => {
    if (n.k === 'fn') {
      if (SANS_DIMENSION.has(n.name)) fixer(n.a, new Map());
      parcourir(n.a);
    } else if (n.k === 'op') {
      parcourir(n.l);
      parcourir(n.r);
    }
  };
  for (let passe = 0; passe < 4; passe++) {
    const avant = connues.size;
    fixer(expr, attendue);
    parcourir(expr);
    if (connues.size === avant) break;
  }
}

/**
 * Unité d'une expression (grandeur calculée sans unité indiquée), comme le
 * fait Regressi pour remplir automatiquement la colonne des unités.
 * Renvoie undefined si elle ne peut pas être déterminée.
 */
export function uniteExpression(n: Node, unites: Map<number, Unite>): Unite | undefined {
  const u = (x: Node | null): Unite | undefined => (x ? uniteExpression(x, unites) : undefined);
  const s = (r: { id: number } | null): Unite | undefined => (r ? unites.get(r.id) : undefined);
  switch (n.k) {
    case 'num': return new Map();
    case 'ligne': return new Map();
    case 'sym': case 'idx': case 'incert': return unites.get(n.s.id);
    case 'op': {
      const a = u(n.l), b = u(n.r);
      switch (n.op) {
        case '+': case '-':
          if (a && b && !egales(a, b)) return n.l.k === 'num' ? b : n.r.k === 'num' ? a : undefined;
          return a ?? b;
        case '*': return a && b ? produit(a, b) : undefined;
        case '/': return a && b ? produit(a, b, -1) : undefined;
        case '^': return a && n.r.k === 'num' ? puissance(a, n.r.v) : a && a.size === 0 ? a : undefined;
        default: return new Map();
      }
    }
    case 'fn': {
      const a = u(n.a);
      switch (n.name) {
        case 'SQR': return a && puissance(a, 2);
        case 'SQRT': return a && puissance(a, 0.5);
        case 'INV': return a && puissance(a, -1);
        case 'ABS': case 'OPP': case 'INT': case 'ROUND': case 'CEIL': case 'FLOOR': case 'FRAC': case 'RE': case 'IM': return a;
        case 'SIGN': case 'NOT': return new Map();
        default: return new Map();
      }
    }
    case 'if': return u(n.p) ?? u(n.n);
    case 'pw': return u(n.values[0] ?? null) ?? u(n.els);
    case 'glb':
      switch (n.code) {
        case 'MIN': case 'MAX': case 'MOY': case 'SOMME': case 'STDEV': return u(n.arg);
        case 'EFFTOUT': return new Map();
        case 'DIFF': { const y = s(n.vy), x = s(n.vx); return y && x ? produit(y, x, -1) : undefined; }
        case 'DIFF2': { const y = s(n.vy), x = s(n.vx); return y && x ? produit(y, x, -2) : undefined; }
        case 'INTG': case 'INTGDEF': { const y = u(n.arg), x = s(n.vx); return y && x ? produit(y, x) : undefined; }
        case 'AIRE': { const y = s(n.vy), x = s(n.vx); return y && x ? produit(y, x) : undefined; }
        case 'PENTE': { const y = s(n.vy), x = s(n.vx); return y && x ? produit(y, x, -1) : undefined; }
        case 'ORIGINE': return s(n.vy);
        case 'LISSEF': case 'LISSEC': case 'EFFINST': case 'PHASEC': return s(n.vx);
        case 'PEIGNE': return new Map();
      }
      return undefined;
  }
}
