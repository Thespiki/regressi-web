import { describe, it, expect } from 'vitest';
import { readRw3 } from '../src/core/rw3/document';
import { Workspace } from '../src/core/calc/workspace';
import { Modelisation } from '../src/core/modele/modelisation';
import { ajuster } from '../src/core/modele/ajustement';
import { paramEtPrecision, formatValeurEtUnite } from '../src/core/modele/affichage';
import { lireUnite, ecrireUnite } from '../src/core/modele/unites';
import { student95, pStudent } from '../src/core/modele/student';
import { AVEC_EXEMPLES, listExamples } from './examples';
import { newDoc, newGrandeur, newPage } from '../src/core/model';

describe('ajustement numérique', () => {
  it('droite exacte', () => {
    const x = [0, 1, 2, 3, 4, 5];
    const y = Float64Array.from(x, (v) => 2 * v + 1 + (v % 2 ? 0.01 : -0.01));
    const r = ajuster([{ y, depend: [0, 1], calcule: (p, o) => { x.forEach((v, i) => (o[i] = p[0] * v + p[1])); return true; } }], [1, 1], [false, false], true);
    expect(r.ok).toBe(true);
    expect(r.params[0]).toBeCloseTo(2, 2);
    expect(r.params[1]).toBeCloseTo(1, 1);
    expect(r.incert[0]).toBeGreaterThan(0);
  });
  it('exponentielle avec paramètre inverse', () => {
    const t = Array.from({ length: 40 }, (_, i) => i * 0.01);
    const y = Float64Array.from(t, (v) => 4 * Math.exp(-v / 0.1));
    const r = ajuster([{ y, depend: [0, 1], calcule: (p, o) => { t.forEach((v, i) => (o[i] = p[0] * Math.exp(-v / p[1]))); return true; } }], [2, 0.25], [false, true], true);
    expect(r.ok).toBe(true);
    expect(r.params[0]).toBeCloseTo(4, 4);
    expect(r.params[1]).toBeCloseTo(0.1, 5);
  });
});

describe('affichage', () => {
  it('ParamEtPrecision (2 chiffres significatifs sur l\'incertitude)', () => {
    expect(paramEtPrecision('a', 4.01377419215087, 0.0136879961672627, 'V', true, true)).toBe('a=(4,014 ±0,014)V');
    expect(paramEtPrecision('τ', 0.0988546209947354, 5.01698390062154e-4, 's', true, true)).toBe('τ=(98,85 ±0,50)ms');
    expect(paramEtPrecision('k', 1234.6, 12, '', false, true)).toBe('k=(1,235 ±0,012)10³ S.I.');
  });
  it('valeur et unité', () => {
    expect(formatValeurEtUnite(0.0123, 'V')).toBe('12,30 mV');
    expect(formatValeurEtUnite(3, 's')).toBe('3 s');
  });
  it('unités', () => {
    expect(ecrireUnite(lireUnite('m.s-2')!)).toBe('m/s²');
    expect(ecrireUnite(lireUnite('1/s')!)).toBe('1/s');
  });
  it('Student', () => {
    expect(student95(49)).toBeCloseTo(2.01, 2);
    expect(pStudent(10, 2.228)).toBeCloseTo(0.05, 3);
  });
});

describe.skipIf(!AVEC_EXEMPLES)('modélisation des exemples', () => {
  it('Charge-Condensateur : V(t)=a*exp(-t/τ) comme Regressi', () => {
    const ex = listExamples().find((e) => e.name === 'Charge-Condensateur.rw3')!;
    const doc = readRw3(ex.bytes).doc;
    const ref = [...doc.pages[0].paramValeurs];
    const refIncert = [...doc.pages[0].paramIncert];
    const ws = new Workspace(doc);
    const mod = new Modelisation(ws);
    expect(mod.compiler()).toBe(true);
    expect(mod.modeles).toHaveLength(1);
    expect(mod.superposes).toHaveLength(1);
    expect(mod.parametres.map((p) => p.nom)).toEqual(['a', 'τ']);
    expect(mod.parametres.map((p) => p.unite)).toEqual(['V', 's']);
    // départ « à froid » comme un nouvel essai
    doc.pages[0].paramValeurs = [NaN, NaN];
    const c = mod.lancer(0, true);
    expect(c.erreur).toBeUndefined();
    const [a, tau] = doc.pages[0].paramValeurs;
    expect(a).toBeCloseTo(ref[0], 5);
    expect(tau / ref[1]).toBeCloseTo(1, 5);
    expect(doc.pages[0].paramIncert[0] / refIncert[0]).toBeCloseTo(1, 2);
    expect(doc.pages[0].paramIncert[1] / refIncert[1]).toBeCloseTo(1, 2);
    console.log(c.lignes.map((l) => l.texte).join('\n'));
  });
});

describe('modélisation par équation différentielle', () => {
  function docTY(n: number, dt: number, f: (t: number) => number, uniteY = 'V') {
    const doc = newDoc();
    const t = newGrandeur('t');
    t.unite = 's';
    const y = newGrandeur('y');
    y.unite = uniteY;
    doc.variables.push(t, y);
    const p = newPage(2, n);
    for (let i = 0; i < n; i++) {
      p.valeurs[0][i] = i * dt;
      p.valeurs[1][i] = f(i * dt);
    }
    doc.pages.push(p);
    return doc;
  }
  it("y'=-y/τ : τ ajusté, y(0) pris dans les mesures", () => {
    const doc = docTY(60, 0.01, (t) => 3 * Math.exp(-t / 0.2));
    const mod = new Modelisation(new Workspace(doc));
    expect(mod.compiler(["y'=-y/τ"])).toBe(true);
    expect(mod.parametres.map((p) => p.nom)).toEqual(['τ']);
    expect(mod.parametres[0].unite).toBe('s');
    mod.setValeurParam(0, mod.parametres[0], 0.1);
    const c = mod.lancer(0, true);
    expect(c.erreur).toBeUndefined();
    expect(doc.pages[0].paramValeurs[0]).toBeCloseTo(0.2, 5);
    expect(c.theorique[0][59]).toBeCloseTo(3 * Math.exp(-0.59 / 0.2), 4);
  });
  it('y"(t)=-ω²y : paramètre y\'0 créé, ω ajusté', () => {
    const doc = docTY(200, 0.02, (t) => Math.cos(2 * t + 0.3));
    const mod = new Modelisation(new Workspace(doc));
    expect(mod.compiler(['y"(t)=-ω^2*y'])).toBe(true);
    expect(mod.parametres.map((p) => p.nom)).toEqual(["y'0", 'ω']);
    // Regressi nomme l'unité déduite d'après ses dimensions (UniteConnue : Hz avant s)
    expect(mod.parametres.map((p) => p.unite)).toEqual(['V/s', 'Hz']);
    mod.setValeurParam(0, mod.parametres[0], 0);
    mod.setValeurParam(0, mod.parametres[1], 1.8);
    const c = mod.lancer(0, true);
    expect(c.erreur).toBeUndefined();
    const [yp0, w] = doc.pages[0].paramValeurs;
    // arrêt de Regressi : |ΔJ| < 0,1 % ou précision relative < 0,001
    expect(w).toBeCloseTo(2, 3);
    expect(yp0).toBeCloseTo(-2 * Math.sin(0.3), 2);
  });
});

describe('modèle différentiel couplé (chute du bouchon, J.-M. Millet)', () => {
  it("x''=-k·√(x'²+y'²)·x' ; y''=-k·√(x'²+y'²)·y'-g : résolu en système, paramètres retrouvés", () => {
    const vrai = { k: 0.075, g: 9.87, vx: 12.4, vy: 9.3 };
    // trajectoire de référence : Runge-Kutta à pas fin
    const n = 69, dt = 1 / 30, sous = 200;
    const T: number[] = [], X: number[] = [], Y: number[] = [];
    let s = [1.1, 6.2, vrai.vx, vrai.vy];
    const f = (u: number[]) => {
      const v = Math.hypot(u[2], u[3]);
      return [u[2], u[3], -vrai.k * v * u[2], -vrai.k * v * u[3] - vrai.g];
    };
    for (let i = 0; i < n; i++) {
      T.push(8 + i * dt); X.push(s[0]); Y.push(s[1]);
      for (let j = 0; j < sous; j++) {
        const h = dt / sous;
        const k1 = f(s), k2 = f(s.map((v, q) => v + (h / 2) * k1[q])), k3 = f(s.map((v, q) => v + (h / 2) * k2[q])), k4 = f(s.map((v, q) => v + h * k3[q]));
        s = s.map((v, q) => v + (h / 6) * (k1[q] + 2 * k2[q] + 2 * k3[q] + k4[q]));
      }
    }
    const doc = newDoc();
    doc.variables = ['t', 'x', 'y'].map((nom) => newGrandeur(nom));
    const p = newPage(3, n);
    [T, X, Y].forEach((c, j) => p.valeurs[j].set(c));
    doc.pages = [p];
    const ws = new Workspace(doc);
    const m = new Modelisation(ws);
    expect(m.compiler(["x''=-k*sqrt(x'^2+y'^2)*x'", "y''=-k*sqrt(x'^2+y'^2)*y'-g"])).toBe(true);
    const depart: Record<string, number> = { k: 0.06, g: 9.5, "x'0": 12, "y'0": 8.6 };
    for (const g of m.parametres) m.setValeurParam(0, g, depart[g.nom]);
    const r = m.lancer(0, true);
    expect(r.erreur).toBeUndefined();
    const val = (nom: string) => m.valeurParam(0, m.parametres.find((g) => g.nom === nom)!);
    expect(val('g')).toBeCloseTo(vrai.g, 3);
    expect(val('k')).toBeCloseTo(vrai.k, 4);
    expect(val("x'0")).toBeCloseTo(vrai.vx, 2);
  });
});
