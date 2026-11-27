/**
 * Lecture / écriture d'un document Regressi (.rw3).
 * Port de `filerw3U.pas` (LitFichierWin / EcritFichierWin).
 */
import {
  GenreCalcul, GenreMecanique, newDoc, newGrandeur, newPage,
  variablesExp, variablesTexte, variablesPython, constantesExp, constantesPython,
  type Grandeur, type Page, type RegressiDoc,
} from '../model';
import { decodeRw3, encodeRw3, type Rw3Encoding } from './charset';
import { makeSection, parseSections, serializeSections, type Rw3Raw, type Rw3Section } from './sections';
import { formatDelphiFloat, parseDelphiFloat, readNumberLine, splitValues } from './numbers';

/** Fenêtres dont la configuration est stockée dans le fichier, dans l'ordre d'écriture de Regressi. */
const WINDOW_ORDER = ['FOURIER', 'FenetreTxt', 'GRAPHE VAR', 'EULER', 'GRAPHE CONST', 'STATISTIQUE'];

function isWindowSection(name: string): boolean {
  return (
    name.startsWith('GRAPHE') || name.startsWith('FOURIER') || name.startsWith('STATISTIQUE') ||
    name.startsWith('EULER') || name.includes('FenetreTxt')
  );
}

const toInt = (s: string | undefined, def = 0) => {
  const n = parseInt((s ?? '').trim(), 10);
  return Number.isFinite(n) ? n : def;
};
const toBool = (s: string | undefined) => (s ?? '').length > 0 && s![0] !== '0';

// ---------------------------------------------------------------------------
// Lecture
// ---------------------------------------------------------------------------

export interface ReadResult {
  doc: RegressiDoc;
  encoding: Rw3Encoding;
  warnings: string[];
}

export function readRw3(bytes: Uint8Array): ReadResult {
  const { text, encoding } = decodeRw3(bytes);
  const raw = parseSections(text);
  if (!raw.header.includes('REGRESSI WINDOWS')) {
    throw new Error("Ce fichier n'est pas un fichier Regressi (.rw3)");
  }
  const { doc, warnings } = readRaw(raw);
  return { doc, encoding, warnings };
}

export function readRaw(raw: Rw3Raw): { doc: RegressiDoc; warnings: string[] } {
  const doc = newDoc();
  doc.enTete = raw.header;
  const warnings: string[] = [];

  // Les sections d'en-tête sont lues avant les pages (les pages en dépendent).
  for (const s of raw.sections) {
    if (s.name.startsWith('PAGE')) continue;
    readHeaderSection(doc, s);
  }
  for (const s of raw.sections) {
    if (s.name.startsWith('PAGE')) doc.pages.push(readPage(doc, s, warnings));
  }
  return { doc, warnings };
}

function setForVariables(doc: RegressiDoc, lines: string[], fn: (g: Grandeur, l: string) => void, constantes = false) {
  const list = constantes ? doc.constantes : doc.variables;
  lines.forEach((l, i) => {
    if (i < list.length) fn(list[i], l);
  });
}

function readHeaderSection(doc: RegressiDoc, s: Rw3Section) {
  const n = s.name;
  const L = s.lines;
  const has = (k: string) => n.includes(k);

  if (isWindowSection(n)) {
    doc.fenetres.push(s);
    return;
  }
  if (has('NOM')) {
    if (has('CONST')) {
      doc.constantes = L.map((nom) => newGrandeur(nom));
      return;
    }
    if (has('VAR')) {
      doc.variables = L.map((nom) => {
        if (nom === "Longueur d''onde") nom = 'λ';
        if (nom === '%') nom = 'T';
        return newGrandeur(nom);
      });
      return;
    }
    if (has('PARAM')) {
      doc.parametres = L.map((nom) => ({ nom, unite: '' }));
      return;
    }
    if (has('GLB')) {
      doc.parametresGlb = L.map((nom) => ({ nom, valeur: NaN }));
      return;
    }
    if (has('TC')) {
      doc.constTexte = L.map((nom) => ({ nom, signif: '' }));
      return;
    }
    doc.autres.push(s);
    return;
  }
  if (has('MECA') && has('VAR')) {
    setForVariables(doc, L, (g, l) => {
      g.meca = toInt(l[0]) as GenreMecanique;
      if (g.meca > GenreMecanique.position) g.nomVarPosition = l.slice(2);
    });
    return;
  }
  if (has('GENRE')) {
    if (has('VAR')) {
      setForVariables(doc, L, (g, l) => {
        let genre = toInt(l);
        // Regressi : « pour régler le pb de décalage intempestif de g_texte »
        if (Math.abs(genre - GenreCalcul.texte) < 2) genre = GenreCalcul.texte;
        g.genreC = genre;
      });
      return;
    }
    if (has('CONST')) {
      setForVariables(doc, L, (g, l) => (g.genreC = toInt(l)), true);
      return;
    }
    doc.autres.push(s);
    return;
  }
  if (has('LARGEUR')) {
    if (has('VAR')) setForVariables(doc, L, (g, l) => (g.largeur = toInt(l)));
    else doc.autres.push(s);
    return;
  }
  if (has('UNITE')) {
    if (has('CONST')) {
      const cst = constantesExp(doc);
      L.forEach((l, i) => cst[i] && (cst[i].unite = l));
    } else if (has('VAR')) setForVariables(doc, L, (g, l) => (g.unite = l));
    else if (has('PARAM')) L.forEach((l, i) => doc.parametres[i] && (doc.parametres[i].unite = l));
    else if (has('GRAPHE')) setForVariables(doc, L, (g, l) => (g.uniteGraphe = l));
    else doc.autres.push(s);
    return;
  }
  if (has('FORMAT')) {
    if (has('CONST')) {
      const cst = constantesExp(doc);
      L.forEach((l, i) => cst[i] && (cst[i].format = toInt(l)));
    } else if (has('VAR')) setForVariables(doc, L, (g, l) => (g.format = toInt(l)));
    else doc.autres.push(s);
    return;
  }
  if (has('AFF')) {
    if (has('CONST')) {
      const cst = constantesExp(doc);
      L.forEach((l, i) => cst[i] && (cst[i].affSignif = l !== '0'));
    } else if (has('VAR')) setForVariables(doc, L, (g, l) => (g.affSignif = l !== '0'));
    else doc.autres.push(s);
    return;
  }
  if (has('PRECISION')) {
    if (has('CONST')) {
      const cst = constantesExp(doc);
      L.forEach((l, i) => cst[i] && (cst[i].precision = toInt(l, 6)));
    } else if (has('VAR')) setForVariables(doc, L, (g, l) => (g.precision = toInt(l, 6)));
    else doc.autres.push(s);
    return;
  }
  if (has('SIGNIF')) {
    if (has('CONST')) {
      const cst = constantesExp(doc);
      L.forEach((l, i) => cst[i] && (cst[i].signif = l));
    } else if (has('VAR')) setForVariables(doc, L, (g, l) => (g.signif = l));
    else if (has('TC')) L.forEach((l, i) => doc.constTexte[i] && (doc.constTexte[i].signif = l));
    else doc.autres.push(s);
    return;
  }
  if (has('INCERT')) {
    if (has('CONST')) {
      const cst = constantesExp(doc);
      L.forEach((l, i) => cst[i] && (cst[i].incertA = l));
    } else if (has('TYPEB')) setForVariables(doc, L, (g, l) => (g.incertB = l));
    else if (has('TUDE')) setForVariables(doc, L, (g, l) => (g.incertA = l));
    else doc.autres.push(s);
    return;
  }
  if (has('GRANDEURS')) {
    if (has('MEMO')) doc.memoGrandeurs = [...L];
    else doc.autres.push(s);
    return;
  }
  if (has('MODELISATION')) {
    doc.modelisation = [...L];
    return;
  }
  if (has('MODELEGLB')) {
    doc.modeleGlb = [...L];
    return;
  }
  if (has('PYTHON')) {
    doc.memoPython = [...L];
    return;
  }
  if (has('TRIGO')) return void (doc.angleEnDegre = toBool(L[0]));
  if (has('CHI2')) return void (doc.chi2 = toBool(L[0]));
  if (has('ELLIPSE')) return void (doc.ellipse = toBool(L[0]));
  if (has('uniteSI')) return void (doc.uniteSI = toBool(L[0]));
  if (has('TRIDATA')) return void (doc.triData = toBool(L[0]));
  if (has('ACQUISITION')) {
    doc.acquisition = { mode: (L[0] ?? '').toUpperCase(), exe: L[1] ?? '', autres: L.slice(2) };
    return;
  }
  if (n.startsWith('LOGBOX')) return void (doc.logBox = toBool(L[0]));
  if (n.startsWith('CBPAGESINDEP') || n === 'PAGESINDEP') return void (doc.pagesIndep = toBool(L[0]));
  if (has('VALEUR PARAM GLB')) {
    L.forEach((l, i) => doc.parametresGlb[i] && (doc.parametresGlb[i].valeur = parseDelphiFloat(l)));
    return;
  }
  if (has('GrandeurTri')) return void (doc.grandeurTri = L[0] ?? '');
  if (has('DOSAGE')) return void (doc.dosage = [toInt(L[0], 1), toInt(L[1], 1)]);
  if (has('FFTPERIODE')) return void (doc.fftPeriodique = toBool(L[0]));
  if (has('PANEL CONST')) return void (doc.panelConst = [...L]);
  doc.autres.push(s);
}

function readPage(doc: RegressiDoc, s: Rw3Section, warnings: string[]): Page {
  const exp = variablesExp(doc);
  const page = newPage(exp.length);
  page.commentaire = s.lines[0] ?? '';

  for (const sub of s.subs) {
    const n = sub.name;
    const L = sub.lines;
    const has = (k: string) => n.includes(k);
    if (has('VALEUR')) {
      if (has('VAR')) {
        readMatrix(L, exp.length, page, 'valeurs');
        page.nmes = L.length;
      } else if (has('PYCONST')) page.pyConstValeurs = L.map(readNumberLine);
      else if (has('CONST')) page.constValeurs = L.map(readNumberLine);
      else if (has('PARAM')) page.paramValeurs = L.map(readNumberLine);
      else if (has('STAT')) page.stat = { donnees: L.map(readNumberLine), options: page.stat?.options ?? null };
      else if (has('PYTHON')) {
        const py = variablesPython(doc).length;
        const cols: Float64Array[] = Array.from({ length: py }, () => new Float64Array(L.length).fill(NaN));
        L.forEach((l, j) => splitValues(l).forEach((t, i) => i < py && (cols[i][j] = parseDelphiFloat(t))));
        page.valeursPython = cols;
      } else page.autres.push(sub);
      continue;
    }
    if (has('DEBUT')) { page.debut = L.map((l) => toInt(l)); continue; }
    if (has('FIN')) { page.fin = L.map((l) => toInt(l)); continue; }
    if (has('OPTIONS')) { page.active = toBool(L[0]); page.experimentale = toBool(L[1]); continue; }
    if (has('INCERT')) {
      if (has('VAR')) {
        const cols: Float64Array[] = Array.from({ length: exp.length }, () => new Float64Array(L.length).fill(NaN));
        L.forEach((l, j) => splitValues(l).forEach((t, i) => i < exp.length && (cols[i][j] = parseDelphiFloat(t))));
        page.incertVar = cols;
      } else if (has('CONST')) page.constIncert = L.map(readNumberLine);
      else if (has('PARAM')) page.paramIncert = L.map(readNumberLine);
      else page.autres.push(sub);
      continue;
    }
    if (has('STDEV') && has('PARAM')) { page.paramStdev = L.map(readNumberLine); continue; }
    if (has('TEXTE')) {
      if (has('VAR')) {
        const nt = Math.max(1, variablesTexte(doc).length);
        const per = Math.ceil(L.length / nt);
        page.texteVar = Array.from({ length: nt }, (_, k) => L.slice(k * per, (k + 1) * per));
      } else if (has('CONST')) page.texteConst = [...L];
      else page.autres.push(sub);
      continue;
    }
    if (has('EQUIVALENCE')) { page.equivalences = [...L]; continue; }
    if (has('INDICATEUR')) { page.indicateur = toInt(L[0], -1); continue; }
    if (has('MODELEPAGE')) { page.modelePage = [...L]; continue; }
    if (has('BORNES FFT') && L.length === 2) { page.bornesFFT = [toInt(L[0]), toInt(L[1])]; continue; }
    if (has('BITMAP')) { page.bitmap = L[0] ?? ''; continue; }
    if (has('REPERE')) {
      page.reperes = L.map((l) => {
        const t = l.indexOf('\t');
        return t < 0 ? { valeur: parseDelphiFloat(l), texte: '' } : { valeur: parseDelphiFloat(l.slice(0, t)), texte: l.slice(t + 1) };
      });
      continue;
    }
    if (has('OPTSTAT')) {
      const opts = L.map((l) => parseDelphiFloat(l));
      page.stat = { donnees: page.stat?.donnees ?? [], options: opts };
      continue;
    }
    page.autres.push(sub);
  }

  // Anciens fichiers : 10 valeurs de paramètres (MaxParametres) même s'il y a moins de paramètres.
  const nPar = doc.parametres.length;
  if (nPar > 0) {
    const fit = (a: number[]) => Array.from({ length: nPar }, (_, i) => a[i] ?? NaN);
    page.paramValeurs = fit(page.paramValeurs);
    page.paramIncert = fit(page.paramIncert);
    page.paramStdev = fit(page.paramStdev);
  }
  const nCst = constantesExp(doc).length;
  if (nCst > 0) {
    page.constValeurs = Array.from({ length: nCst }, (_, i) => page.constValeurs[i] ?? NaN);
    page.constIncert = Array.from({ length: nCst }, (_, i) => page.constIncert[i] ?? 0);
  }

  // Comme Regressi à l'écriture : on retire les dernières lignes entièrement vides.
  while (page.nmes > 0 && page.valeurs.length > 0 && page.valeurs.every((c) => Number.isNaN(c[page.nmes - 1]))) {
    page.nmes--;
  }
  if (page.nmes < (page.valeurs[0]?.length ?? 0)) {
    page.valeurs = page.valeurs.map((c) => c.slice(0, page.nmes));
  }
  if (exp.length === 0 && page.nmes === 0) {
    const vv = s.subs.find((x) => x.name.includes('VALEUR VAR'));
    if (vv) warnings.push(`Page « ${page.commentaire} » : valeurs sans variable expérimentale`);
  }
  return page;
}

function readMatrix(lines: string[], ncol: number, page: Page, key: 'valeurs') {
  const cols: Float64Array[] = Array.from({ length: ncol }, () => new Float64Array(lines.length).fill(NaN));
  lines.forEach((l, j) => {
    const t = splitValues(l);
    for (let i = 0; i < ncol && i < t.length; i++) cols[i][j] = parseDelphiFloat(t[i]);
  });
  page[key] = cols;
}

// ---------------------------------------------------------------------------
// Écriture (même ordre que EcritFichierWin)
// ---------------------------------------------------------------------------

const F = formatDelphiFloat;
const B = (b: boolean) => (b ? '1' : '0');

export function writeRaw(doc: RegressiDoc): Rw3Raw {
  const S: Rw3Section[] = [];
  const top = (name: string, lines: string[], subs: Rw3Section[] = []) => S.push(makeSection('£', name, lines, subs));
  const vars = doc.variables;
  const exp = variablesExp(doc);
  const nExp = exp.length;

  top('NOM VAR', vars.map((v) => v.nom));
  top('GENRE VAR', vars.map((v) => String(v.genreC)));
  if (vars.length > 0 && vars.every((v) => v.largeur !== undefined)) top('LARGEUR VAR', vars.map((v) => String(v.largeur)));
  top('UNITE VAR', vars.map((v) => v.unite));
  if (vars.some((v) => v.uniteGraphe !== '')) top('UNITE GRAPHE', vars.map((v) => v.uniteGraphe));
  if (doc.grandeurTri) top('GrandeurTri', [doc.grandeurTri]);
  top('FORMAT VAR', vars.map((v) => String(v.format)));
  if (vars.some((v) => v.affSignif)) top('AFF VAR', vars.map((v) => B(v.affSignif)));
  if (doc.dosage && (doc.dosage[0] > 1 || doc.dosage[1] > 1)) top('DOSAGE', doc.dosage.map(String));
  top('PRECISION VAR', vars.map((v) => String(v.precision)));
  if (vars.some((v) => v.meca !== GenreMecanique.position)) {
    top('MECA VAR', vars.map((v) => (v.meca === GenreMecanique.position ? '0' : `${v.meca} ${v.nomVarPosition}`)));
  }
  const firstN = vars.slice(0, nExp);
  top('SIGNIF VAR', firstN.map((v) => v.signif));
  if (firstN.some((v) => v.incertA !== '' || v.incertB !== '')) {
    top('INCERTITUDE', firstN.map((v) => v.incertA));
    top('INCERT_TYPEB', firstN.map((v) => v.incertB));
  }

  const cExp = constantesExp(doc);
  const cPy = constantesPython(doc);
  if (cExp.length + cPy.length > 0) {
    top('NOM CONST', [...cExp, ...cPy].map((c) => c.nom));
    if (cPy.length > 0) top('GENRE CONST', [...cExp, ...cPy].map((c) => String(c.genreC)));
    if (cExp.length > 0) {
      top('UNITE CONST', cExp.map((c) => c.unite));
      top('SIGNIF CONST', cExp.map((c) => c.signif));
      top('FORMAT CONST', cExp.map((c) => String(c.format)));
      top('PRECISION CONST', cExp.map((c) => String(c.precision)));
      top('AFF CONST', cExp.map((c) => B(c.affSignif)));
      if (cExp.some((c) => c.incertA !== '' || c.incertB !== '')) top('INCERT CONST', cExp.map((c) => c.incertA));
    }
    if (doc.panelConst.length > 0) top('PANEL CONST', doc.panelConst);
  }
  if (doc.constTexte.length > 0) {
    top('NOM TC', doc.constTexte.map((c) => c.nom));
    top('SIGNIF TC', doc.constTexte.map((c) => c.signif));
  }
  if (doc.parametres.length > 0) {
    top('NOM PARAM', doc.parametres.map((p) => p.nom));
    top('UNITE PARAM', doc.parametres.map((p) => p.unite));
  }
  if (doc.parametresGlb.length > 0) {
    top('NOM GLB', doc.parametresGlb.map((p) => p.nom));
    top('VALEUR PARAM GLB', doc.parametresGlb.map((p) => F(p.valeur)));
  }
  top('TRIGO', [B(doc.angleEnDegre)]);
  if (!doc.fftPeriodique) top('FFTPERIODE', ['0']);
  top('uniteSI', [B(doc.uniteSI)]);
  if (doc.ellipse) top('ELLIPSE', ['1']);
  if (doc.chi2) top('CHI2', ['1']);
  if (doc.triData) top('TRIDATA', ['1']);
  if (doc.logBox !== null) top('LOGBOX', [B(doc.logBox)]);
  if (doc.pagesIndep !== null) top('CBPAGESINDEP', [B(doc.pagesIndep)]);
  if (doc.memoGrandeurs.length > 0) top('MEMO GRANDEURS', doc.memoGrandeurs);
  if (doc.memoPython && doc.memoPython.length > 0) top('MEMO PYTHON', doc.memoPython);
  if (doc.modelisation.length > 0) top('MODELISATION', doc.modelisation);
  if (doc.modeleGlb && doc.modeleGlb.length > 0) top('MODELEGLB', doc.modeleGlb);
  top('ACQUISITION', [doc.acquisition.mode, doc.acquisition.exe, ...doc.acquisition.autres]);
  for (const a of doc.autres) S.push(a);

  // Ordre d'origine conservé ; une fenêtre créée ici est rangée à sa place (voir addWindowSection).
  for (const f of doc.fenetres) S.push(f);

  for (const p of doc.pages) S.push(writePage(doc, p));

  return { header: doc.enTete, sections: S, eol: '\r\n', finalEol: true, trailing: [] };
}

function windowRank(name: string): number {
  const i = WINDOW_ORDER.findIndex((w) => name.startsWith(w) || name.includes(w));
  return i < 0 ? WINDOW_ORDER.length : i;
}

/** Remplace ou ajoute la configuration d'une fenêtre, à la place que Regressi lui donne. */
export function setWindowSection(doc: RegressiDoc, section: Rw3Section) {
  const idx = doc.fenetres.findIndex((f) => f.name === section.name);
  if (idx >= 0) {
    doc.fenetres[idx] = section;
    return;
  }
  const r = windowRank(section.name);
  const at = doc.fenetres.findIndex((f) => windowRank(f.name) > r);
  if (at < 0) doc.fenetres.push(section);
  else doc.fenetres.splice(at, 0, section);
}

function writePage(doc: RegressiDoc, p: Page): Rw3Section {
  const subs: Rw3Section[] = [];
  const sub = (name: string, lines: string[]) => subs.push(makeSection('&', name, lines));
  const nExp = variablesExp(doc).length;

  if (p.nmes > 0) {
    const rows: string[] = [];
    for (let j = 0; j < p.nmes; j++) {
      let r = '';
      for (let i = 0; i < nExp; i++) r += F(p.valeurs[i]?.[j] ?? NaN) + ' ';
      rows.push(r);
    }
    sub('VALEUR VAR', rows);
    if (p.valeursPython.length > 0) {
      const py: string[] = [];
      for (let j = 0; j < p.nmes; j++) py.push(p.valeursPython.map((c) => F(c[j] ?? NaN) + ' ').join(''));
      sub('VALEUR PYTHON', py);
    }
    if (p.texteVar.length > 0 && p.texteVar[0].length > 0) sub('TEXTE VAR', p.texteVar[0]);
    if (p.incertVar) {
      const rows2: string[] = [];
      for (let j = 0; j < p.nmes; j++) {
        let r = '';
        for (let i = 0; i < nExp; i++) r += F(p.incertVar[i]?.[j] ?? NaN) + ' ';
        rows2.push(r);
      }
      sub('INCERT VAR', rows2);
    }
  }
  const nCst = constantesExp(doc).length;
  if (nCst > 0) {
    sub('VALEUR CONST', Array.from({ length: nCst }, (_, i) => F(p.constValeurs[i] ?? NaN)));
    sub('INCERT CONST', Array.from({ length: nCst }, (_, i) => F(p.constIncert[i] ?? 0)));
  }
  const nPy = constantesPython(doc).length;
  if (nPy > 0) sub('VALEUR PYCONST', Array.from({ length: nPy }, (_, i) => F(p.pyConstValeurs[i] ?? NaN)));
  if (doc.constTexte.length > 0) sub('TEXTE CONST', doc.constTexte.map((_, i) => p.texteConst[i] ?? ''));
  sub('OPTIONS', [B(p.active), B(p.experimentale)]);
  if (p.stat) {
    sub('VALEUR STAT', p.stat.donnees.map(F));
    if (p.stat.options) {
      const o = p.stat.options;
      sub('OPTSTAT', [String(o[0] ?? 0), F(o[1] ?? 0), F(o[2] ?? 0), F(o[3] ?? 0), String(o[4] ?? 0)]);
    }
  }
  if (p.modelePage.length > 0) sub('MODELEPAGE', p.modelePage);
  if (p.bornesFFT) sub('BORNES FFT', p.bornesFFT.map(String));
  const nPar = doc.parametres.length;
  if (nPar > 0) {
    sub('VALEUR PARAM', Array.from({ length: nPar }, (_, i) => F(p.paramValeurs[i] ?? NaN)));
    sub('INCERT PARAM', Array.from({ length: nPar }, (_, i) => F(p.paramIncert[i] ?? NaN)));
    sub('STDEV PARAM', Array.from({ length: nPar }, (_, i) => F(p.paramStdev[i] ?? NaN)));
  }
  if (p.debut.length > 0) {
    sub('DEBUT', p.debut.map(String));
    sub('FIN', p.fin.map(String));
  }
  if (p.bitmap) sub('BITMAP', [p.bitmap]);
  if (p.indicateur !== null && p.indicateur >= 0) sub('INDICATEUR', [String(p.indicateur)]);
  if (p.equivalences.length > 0) sub('EQUIVALENCE', p.equivalences);
  if (p.reperes.length > 0) sub('REPERE', p.reperes.map((r) => `${F(r.valeur)}\t${r.texte}`));
  for (const a of p.autres) subs.push(a);

  return makeSection('£', 'PAGE COMMENT', [p.commentaire], subs);
}

export function writeRw3(doc: RegressiDoc): Uint8Array {
  return encodeRw3(serializeSections(writeRaw(doc)));
}
