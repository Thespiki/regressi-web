import { describe, it, expect } from 'vitest';
import { fourier, fourierInverse, getFondamental } from '../src/core/fourier/fft';
import { Workspace } from '../src/core/calc/workspace';
import { newDoc, newGrandeur, newPage } from '../src/core/model';
import { readRw3 } from '../src/core/rw3/document';
import { AVEC_EXEMPLES, listExamples } from './examples';

const N = 256;
const dt = 1e-4;
const T = Float64Array.from({ length: N }, (_, i) => i * dt);

describe('FFT de Regressi', () => {
  it('amplitude crête et continu (synchronisé)', () => {
    // 8 périodes exactes : f = 8/(N·dt)
    const f0 = 8 / (N * dt);
    const X = T.map((t) => 0.5 + 2 * Math.cos(2 * Math.PI * f0 * t));
    const s = fourier(0, N - 1, 2048, T, X, 'spectre');
    expect(s.nbreF).toBe(256);
    expect(s.f[8]).toBeCloseTo(f0, 6);
    expect(s.xa[0]).toBeCloseTo(0.5, 2);
    expect(s.xa[8]).toBeGreaterThan(1.9);
    expect(getFondamental(s.nbreF, s.xa)).toBe(8);
  });
  it('fenêtre rectangulaire ajustée : amplitude et fréquence corrigées', () => {
    const f0 = 8.37 / (N * dt);
    const X = T.map((t) => 3 * Math.sin(2 * Math.PI * f0 * t));
    const s = fourier(0, N - 1, 2048, T, X, 'spectre', 'ajusteRect');
    const k = s.xa.indexOf(Math.max(...s.xa.subarray(1)));
    expect(s.xa[k]).toBeCloseTo(3, 1);
    expect(s.f[k] / f0).toBeCloseTo(1, 2);
  });
  it('aller-retour', () => {
    const X = T.map((t) => Math.sin(2 * Math.PI * 312.5 * t) + 0.3);
    const s = fourier(0, N - 1, 2048, T, X, 'spectre');
    const y = fourierInverse(N, s.nbreF, 0, s.periode, T, s.xr, s.xi, 'spectre');
    for (const i of [0, 17, 100, 200]) expect(y[i]).toBeCloseTo(X[i], 2);
  });
});

function ws1(memo: string[], f: (t: number) => number = () => 0) {
  const doc = newDoc();
  doc.variables.push(newGrandeur('t'), newGrandeur('s'));
  const p = newPage(2, N);
  for (let i = 0; i < N; i++) {
    p.valeurs[0][i] = T[i];
    p.valeurs[1][i] = f(T[i]);
  }
  doc.pages.push(p);
  doc.memoGrandeurs = memo;
  return new Workspace(doc);
}
const col = (ws: Workspace, nom: string) => ws.colonne(0, ws.byName(nom)!)!;

describe('fonctions de Fourier du mémo', () => {
  it('harm : fondamental d\'un créneau = 4/π', () => {
    const ws = ws1(['y=creneau(t,312.5,0.5)', 'h=harm(y,1,1)']);
    expect(ws.erreurs).toEqual([]);
    const h = col(ws, 'h');
    const max = Math.max(...h);
    expect(max).toBeCloseTo(4 / Math.PI, 1);
  });
  it('corr : autocorrélation normalisée à 1 en 0, cosinus', () => {
    const ws = ws1(['y=sin(2*π*312.5*t)', 'c=corr(y,y)']);
    expect(ws.erreurs).toEqual([]);
    const c = col(ws, 'c');
    expect(c[0]).toBeCloseTo(1, 10);
    // période 32 points : demi-période → -1 environ (moins le recouvrement partiel)
    expect(c[16]).toBeLessThan(-0.8);
    expect(c[32]).toBeGreaterThan(0.8);
  });
  it('env : enveloppe d\'une oscillation amortie', () => {
    const ws = ws1(['y=exp(-t/0.01)*cos(2*π*500*t)', 'e=env(y)', 'ef=env(y,fft)']);
    expect(ws.erreurs).toEqual([]);
    const e = col(ws, 'e');
    expect(e[100]).toBeCloseTo(Math.exp(-100 * dt / 0.01), 1);
  });
  it('filtre : passe-bas du premier ordre sur un créneau', () => {
    const ws = ws1(['a=creneau(t,312.5,0.5)', 'b=filtre(a,1/(1+j*f/100000))', 'c=filtre(a,1/(1+j*f/10))']);
    expect(ws.erreurs).toEqual([]);
    const a = col(ws, 'a'), b = col(ws, 'b'), c = col(ws, 'c');
    // fréquence de coupure élevée : signal presque inchangé ; très basse : presque plus d'alternatif
    expect(Math.abs(b[8] - a[8])).toBeLessThan(0.2);
    expect(Math.max(...c.subarray(40, 200)) - Math.min(...c.subarray(40, 200))).toBeLessThan(0.1);
  });
  it('fonction isolée', () => {
    const ws = ws1(['y=sin(t)', 'c=2*corr(y,y)']);
    expect(ws.erreurs[0]?.message).toMatch(/seule/);
  });
});

describe.skipIf(!AVEC_EXEMPLES)('exemples', () => {
  it('filtre, harmonique, autocorrelation, correlation, oscillateurs-couples, phase', () => {
    for (const n of ['filtre.rw3', 'harmonique.rw3', 'autocorrelation.rw3', 'correlation.rw3', 'oscillateurs-couples.rw3', 'phase.rw3']) {
      const ws = new Workspace(readRw3(listExamples().find((e) => e.name === n)!.bytes).doc);
      expect(ws.erreurs, n).toEqual([]);
    }
  });
});
