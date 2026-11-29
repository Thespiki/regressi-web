import { describe, it, expect } from 'vitest';
import { colonnesPourDocument, documentDepuisTableau, exporterLatex, exporterPython, exporterTableur, lireTableau, decoderTexte } from '../src/core/io/texte';
import { grouperPages, pageDepuisColonnes, recopierPage, supprimerPage } from '../src/core/pages';
import { Workspace } from '../src/core/calc/workspace';
import { readRw3, writeRw3 } from '../src/core/rw3/document';

describe('lecture de tableaux', () => {
  it('tabulations, noms et unités (copie depuis un tableur, décimales à virgule)', () => {
    const t = lireTableau('t\tx\ns\tm\n0\t1,5\n0,1\t2,5\n');
    expect(t.noms).toEqual(['t', 'x']);
    expect(t.unites).toEqual(['s', 'm']);
    expect(t.colonnes).toEqual([[0, 0.1], [1.5, 2.5]]);
  });
  it('CSV anglais à virgules, unités entre parenthèses', () => {
    const t = lireTableau('time (s),position x (m)\n0,1.5\n0.1,2.5e-1\n');
    expect(t.noms).toEqual(['time', 'position_x']);
    expect(t.unites).toEqual(['s', 'm']);
    expect(t.colonnes[1]).toEqual([1.5, 0.25]);
  });
  it('CSV français à points-virgules, sans en-tête', () => {
    const t = lireTableau('0;1,5\n1;2,5\n2;;\n');
    expect(t.noms).toEqual(['X1', 'X2']);
    expect(t.colonnes[1][2]).toBeNaN();
  });
  it('espaces et virgules décimales ; Tracker (nom de l’objet puis noms)', () => {
    expect(lireTableau('0,04 0\n0,08 0,125').colonnes).toEqual([[0.04, 0.08], [0, 0.125]]);
    const t = lireTableau('mass A\nt\tx\ty\n0\t1\t2\n');
    expect(t.noms).toEqual(['t', 'x', 'y']);
  });
  it('CSV à virgules et cellules entre guillemets à virgule décimale, remarque finale', () => {
    const t = lireTableau('Spectrum,Time (days),Vr= c.z (km/s)\n1,0,"17,35"\n2,"0,97","27,5"\n,,where,"l=588,9nm"\n');
    expect(t.noms).toEqual(['Spectrum', 'Time', 'Vr']);
    expect(t.unites).toEqual(['', 'days', 'km/s']);
    expect(t.colonnes).toEqual([[1, 2], [0, 0.97], [17.35, 27.5]]);
  });
  it('description de l’appareil avant l’en-tête (tabulations), date et heure en secondes', () => {
    const k = lireTableau('6\t4004\t0.000\tµkat\n\nHeure\tLongueur\n18/11/11 16:03:13\t525\n\nTemps [s]\tAbsorption\n0\t-0,036\n30\t0,431\n60\t0,361\n');
    expect(k.noms).toEqual(['Temps', 'Absorption']);
    expect(k.colonnes[1]).toEqual([-0.036, 0.431, 0.361]);
    const v = lireTableau('heure de début: 12-01-2016 15:49:00\n"Courant (A) Max: 1,005\t Min: 0,121"\n""\nTemps enreg.,Courant (A)\n"12-01-2016 15:59:00","0,792"\n"12-01-2016 16:01:30","0,791"\n');
    expect(v.noms).toEqual(['Temps_enreg', 'Courant']);
    expect(v.unites).toEqual(['s', 'A']);
    expect(v.colonnes).toEqual([[0, 150], [0.792, 0.791]]);
  });
  it('texte UTF-16 (export de spectrophotomètre)', () => {
    const s = 't\tA\n0\t1,5\n';
    const b = new Uint8Array(2 + s.length * 2);
    b[0] = 0xff; b[1] = 0xfe;
    for (let i = 0; i < s.length; i++) b[2 + 2 * i] = s.charCodeAt(i);
    expect(lireTableau(decoderTexte(b)).colonnes).toEqual([[0], [1.5]]);
  });
  it('CSV horizontal (transposé)', () => {
    const t = lireTableau('t;0;1;2\nx;5;6;7\n', true);
    expect(t.noms).toEqual(['t', 'x']);
    expect(t.colonnes[1]).toEqual([5, 6, 7]);
  });
});

describe('documents, pages et exportations', () => {
  const doc = () => documentDepuisTableau(lireTableau('t\tv\ns\tm/s\n0\t1\n1\t3\n2\t5\n'));
  it('document créé, enregistrable et relu', () => {
    const d = doc();
    const relu = readRw3(writeRw3(d)).doc;
    expect(relu.variables.map((v) => v.nom)).toEqual(['t', 'v']);
    expect(Array.from(relu.pages[0].valeurs[1])).toEqual([1, 3, 5]);
  });
  it('coller une page : colonnes reconnues par nom, recopier, supprimer, grouper', () => {
    const d = doc();
    const cols = colonnesPourDocument(d, lireTableau('v\tt\n7\t3\n'))!;
    d.pages.push(pageDepuisColonnes(d, 0, cols));
    expect(Array.from(d.pages[1].valeurs[0])).toEqual([3]);
    recopierPage(d, 1);
    expect(d.pages.length).toBe(3);
    expect(supprimerPage(d, 2)).not.toBeNull();
    grouperPages(d);
    expect(d.pages.length).toBe(1);
    expect(Array.from(d.pages[0].valeurs[1])).toEqual([1, 3, 5, 7]);
    new Workspace(d);
  });
  it('exportations', () => {
    const d = doc();
    d.memoGrandeurs = ['a=v*2'];
    const ws = new Workspace(d);
    const csv = exporterTableur(ws, 0, 'csv');
    expect(csv.split('\r\n')[0]).toBe('t,v,a');
    expect(csv.split('\r\n')[3]).toBe('1,3,6');
    expect(exporterTableur(ws, 0, 'csv', true).split('\r\n')[2]).toBe('0;1;2');
    const py = exporterPython(ws, 0);
    expect(py).toContain('vList=[1,3,5]');
    expect(py).toContain('# a=v*2');
    const tex = exporterLatex(ws, 0);
    expect(tex).toContain('$t$ (s) & $v$ (m/s) & $a$');
    expect(tex).toContain('$1$ & $3$ & $6$ \\\\');
  });
});
