import { describe, it, expect } from 'vitest';
import { compile, CompileError } from '../src/core/calc/compiler';
import { Workspace } from '../src/core/calc/workspace';
import { readRw3 } from '../src/core/rw3/document';
import { delphiRound } from '../src/core/calc/mathfn';
import { AVEC_EXEMPLES, listExamples } from './examples';
import { newDoc, newPage } from '../src/core/model';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** Évalue une expression sans grandeur. */
function val(expr: string, degres = false): number {
  const doc = newDoc();
  doc.pages.push(newPage(0, 1));
  doc.angleEnDegre = degres;
  const ws = new Workspace(doc);
  const c = compile(expr, { resolve: () => undefined });
  return ws.evaluer(c.ast, 0, 0);
}

describe('compilateur d\'expressions', () => {
  it('priorités et opérateurs', () => {
    expect(val('1+2*3')).toBe(7);
    expect(val('2^3^2')).toBe(64); // gauche à droite, comme Regressi
    expect(val('-2^2')).toBe(-4);
    expect(val('2^-1')).toBe(0.5);
    expect(val('7 mod 3')).toBe(1);
    expect(val('10/4')).toBe(2.5);
  });
  it('nombres avec préfixe SI', () => {
    expect(val('30µ')).toBeCloseTo(30e-6);
    expect(val('2k+1')).toBe(2001);
    expect(val('5m')).toBeCloseTo(0.005);
    expect(val('1.5E3')).toBe(1500);
  });
  it('fonctions', () => {
    expect(val('sqrt(16)')).toBe(4);
    expect(val('SQR(3)')).toBe(9);
    expect(val('ln(exp(2))')).toBeCloseTo(2);
    expect(val('log(1000)')).toBeCloseTo(3);
    expect(val('cos(pi)')).toBeCloseTo(-1);
    expect(val('sin(90)', true)).toBeCloseTo(1);
    expect(val('int(-1.5)')).toBe(-2);
    expect(val('ech(0)')).toBe(1);
    expect(val('fact(5)')).toBeCloseTo(120);
  });
  it('IF et PIECEWISE', () => {
    expect(val('if(2>1,10,20)')).toBe(10);
    expect(val('si(2<1,10,20)')).toBe(20);
    expect(val('piecewise(1>2,1,3>2,2,3)')).toBe(2);
    expect(val('piecewise(1>2,1,3<2,2,3)')).toBe(3);
  });
  it('arrondi Delphi (au pair)', () => {
    expect(delphiRound(2.5)).toBe(2);
    expect(delphiRound(3.5)).toBe(4);
    expect(val('round(-0.5)') === 0).toBe(true);
    expect(val('round(-1.5)')).toBe(-2);
  });
  it('erreurs', () => {
    expect(() => compile('2*', { resolve: () => undefined })).toThrow(CompileError);
    expect(() => compile('(1+2', { resolve: () => undefined })).toThrow(/Parenthèse/);
    expect(() => compile('x+1', { resolve: () => undefined })).toThrow(/inconnue/);
    expect(() => compile('1<2', { resolve: () => undefined })).toThrow();
  });
  it("l'unité après _ est ignorée par le calcul", () => {
    expect(val('9.81_m/s2')).toBe(9.81);
  });
});

describe.skipIf(!AVEC_EXEMPLES)('calcul des exemples', () => {
  it('Charge-Condensateur : V = Max(VA) - VA', () => {
    const ex = listExamples().find((e) => e.name === 'Charge-Condensateur.rw3')!;
    const ws = new Workspace(readRw3(ex.bytes).doc);
    expect(ws.erreurs).toEqual([]);
    const VA = ws.byName('VA')!;
    const V = ws.byName('V')!;
    expect(V.kind).toBe('variable');
    const va = ws.colonne(0, VA)!;
    const v = ws.colonne(0, V)!;
    const max = Math.max(...va);
    expect(v[0]).toBeCloseTo(max - va[0], 12);
    expect(v[50]).toBeCloseTo(max - va[50], 12);
  });

  it('bilan des mémos des 39 exemples', () => {
    const lignes: string[] = [];
    let ok = 0;
    for (const ex of listExamples()) {
      const ws = new Workspace(readRw3(ex.bytes).doc);
      if (ws.erreurs.length === 0) ok++;
      for (const e of ws.erreurs) lignes.push(`${ex.name} l.${e.ligne + 1}: ${e.message}`);
    }
    const rapport = `Mémos compilés sans erreur : ${ok}/${listExamples().length}\n` + lignes.join('\n') + '\n';
    writeFileSync(resolve(__dirname, '../rapport-memos.txt'), rapport, 'utf8');
    expect(ok).toBeGreaterThan(0);
  });
});

import { deriveeGauss } from '../src/core/calc/derivee';
describe('dérivée de Regressi (polynôme glissant)', () => {
  it('exacte pour un polynôme de degré 2, extrémités comprises', () => {
    const t = Array.from({ length: 12 }, (_, i) => 1000 + i * 0.37);
    const y = t.map((v) => 3 * v * v - 2 * v + 1);
    const d = deriveeGauss(t, y, 1);
    t.forEach((v, i) => expect(d[i]).toBeCloseTo(6 * v - 2, 4));
    const d2 = deriveeGauss(t, y, 2);
    d2.forEach((v) => expect(v).toBeCloseTo(6, 4));
  });
  it('ignore les valeurs manquantes', () => {
    const t = [0, 1, 2, NaN, 4, 5, 6, 7];
    const y = t.map((v) => 2 * v);
    const d = deriveeGauss(t, y, 1);
    expect(Number.isNaN(d[3])).toBe(true);
    expect(d[5]).toBeCloseTo(2, 10);
  });
});
