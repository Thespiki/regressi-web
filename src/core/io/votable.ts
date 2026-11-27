/**
 * Lecture des fichiers VOTable (.xml) des éphémérides de l'IMCCE (LitFichierVotable de
 * filerrr.pas) : une variable par champ (FIELD) numérique, la date devient t en jours depuis la
 * première ligne, les angles « d:m:s » et « h:m:s » sont convertis en degrés. Graphe y(x)
 * orthonormé si le fichier contient x et y.
 */
import { makeSection } from '../rw3/sections';
import { documentDepuisTableau } from './texte';
import type { RegressiDoc } from '../model';

type Genre = 'texte' | 'nombre' | 'date' | 'angle' | 'heure';

interface Champ {
  nom: string;
  unite: string;
  signif: string;
  genre: Genre;
}

/** Noms des champs « visibilité » (lever, coucher…) renommés comme dans Regressi */
const VISIBILITE: Record<string, [string, string]> = {
  'Rise Time': ['tLever', 'instant de lever du soleil'],
  'Rise Azimuth': ['aLever', 'azimut du lever du soleil'],
  'Transit Time': ['tMeridien', 'instant de passage au méridien du soleil'],
  'Transit Elevation': ['eMeridien', 'élévation du soleil'],
  'Set Time': ['tCoucher', 'instant de coucher du soleil'],
  'Set Azimuth': ['aCoucher', 'azimut du coucher du soleil'],
};

const attribut = (balise: string, nom: string) => {
  const m = new RegExp(`\\b${nom}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i').exec(balise);
  return m ? decoder(m[2] ?? m[3] ?? '') : undefined;
};

function decoder(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, '&')
    .trim();
}

/** Nom de variable acceptable par les expressions (lettres, chiffres, _) */
function nomVariable(s: string, pris: Set<string>): string {
  let n = s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9_]/g, '');
  if (!n || /^[0-9]/.test(n)) n = 'v' + n;
  let k = n, i = 2;
  while (pris.has(k)) k = n + i++;
  pris.add(k);
  return k;
}

/** « 12 34 56.7 », « -12:34:56 », « 12°34′56″ » → degrés (StrToFloatSex) */
export function sexagesimal(s: string): number {
  const t = s.trim();
  const negatif = /^-/.test(t);
  const nombres = t.match(/[0-9]+(?:\.[0-9]*)?(?:[eE][+-]?[0-9]+)?/g);
  if (!nombres) return NaN;
  const [d, m = '0', sec = '0'] = nombres;
  const v = Number(d) + Number(m) / 60 + Number(sec) / 3600;
  return negatif ? -v : v;
}

/** Date ISO (2024-03-01T12:30:00.000 ou 2024-03-01) → jour julien */
export function jourJulienISO(s: string): number {
  const m = /^\s*(-?\d{1,6})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{1,2})(?::(\d{1,2}(?:\.\d*)?))?)?/.exec(s);
  if (!m) return NaN;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] ?? 0), Number(m[5] ?? 0), 0) + Number(m[6] ?? 0) * 1000;
  return ms / 86400000 + 2440587.5;
}

export function estVotable(texte: string): boolean {
  return /<(\w+:)?VOTABLE[\s>]/i.test(texte.slice(0, 4000));
}

export function lireVotable(texte: string): RegressiDoc {
  if (!estVotable(texte)) throw new Error('Ce fichier XML n\'est pas un fichier VOTable (éphémérides IMCCE)');
  const sansPrefixe = texte.replace(/<(\/?)\w+:/g, '<$1');

  // Commentaire : PARAM coordinates, framecentre, targetname
  const infos: string[] = [];
  for (const m of sansPrefixe.matchAll(/<PARAM\b[^>]*>/gi)) {
    const id = attribut(m[0], 'ID') ?? attribut(m[0], 'id');
    const v = attribut(m[0], 'value');
    if (v && id && ['coordinates', 'framecentre', 'targetname'].includes(id)) infos.push(v);
  }

  const champs: Champ[] = [];
  for (const m of sansPrefixe.matchAll(/<FIELD\b([^>]*?)(\/>|>([\s\S]*?)<\/FIELD>)/gi)) {
    const b = m[1];
    const nom = attribut(b, 'name') ?? `c${champs.length + 1}`;
    const type = (attribut(b, 'datatype') ?? 'char').toLowerCase();
    let unite = attribut(b, 'unit') ?? '';
    const desc = m[3] ? decoder(/<DESCRIPTION>([\s\S]*?)<\/DESCRIPTION>/i.exec(m[3])?.[1] ?? '') : '';
    let genre: Genre = ['char', 'unicodechar'].includes(type) ? 'texte' : 'nombre';
    const u = unite.replace(/"/g, '');
    if (u === 'h:m:s') { genre = 'heure'; unite = '°'; }
    else if (u === 'd:m:s') { genre = 'angle'; unite = '°'; }
    else if (u === 'deg') unite = '°';
    else if (u === 'au') unite = 'ua';
    if (genre === 'texte' && (/ISO/.test(desc) || nom === 'Date' || desc === 'Date')) genre = 'date';
    let signif = desc;
    if (VISIBILITE[nom]) [, signif] = VISIBILITE[nom];
    champs.push({ nom, unite: genre === 'nombre' || genre === 'angle' || genre === 'heure' ? unite : '', signif, genre });
  }
  if (!champs.length) throw new Error('Aucun champ (FIELD) dans ce fichier VOTable');

  // Valeurs
  const lignes: string[][] = [];
  const tableData = /<TABLEDATA>([\s\S]*?)<\/TABLEDATA>/i.exec(sansPrefixe)?.[1] ?? '';
  for (const tr of tableData.matchAll(/<TR\b[^>]*>([\s\S]*?)<\/TR>/gi)) {
    lignes.push([...tr[1].matchAll(/<TD\b[^>]*?(?:\/>|>([\s\S]*?)<\/TD>)/gi)].map((td) => decoder(td[1] ?? '')));
  }
  if (!lignes.length) throw new Error('Aucune ligne de données dans ce fichier VOTable');

  const pris = new Set<string>();
  const noms: string[] = [], unites: string[] = [], signifs: string[] = [], colonnes: number[][] = [];
  let iX = -1, iY = -1, iT = -1;
  champs.forEach((c, j) => {
    if (c.genre === 'texte') return;
    const brut = lignes.map((l) => l[j] ?? '');
    let col: number[];
    if (c.genre === 'date' || (c.genre === 'nombre' && (c.nom === 'Date' || c.signif === 'Date'))) {
      // date : t en jours depuis la première ligne (ISO ou jour julien)
      const jj = c.genre === 'date' ? brut.map(jourJulienISO) : brut.map(Number);
      const t0 = jj.find(Number.isFinite) ?? 0;
      col = jj.map((v) => v - t0);
      noms.push(nomVariable('t', pris));
      unites.push('jour');
      signifs.push(`Temps depuis le ${brut[0]}`);
      if (iT < 0) iT = noms.length - 1;
    } else {
      col = brut.map((s) => (c.genre === 'nombre' ? (s === '' ? NaN : Number(s.replace(',', '.'))) : c.genre === 'heure' ? sexagesimal(s) * 15 : sexagesimal(s)));
      noms.push(nomVariable(VISIBILITE[c.nom]?.[0] ?? c.nom, pris));
      unites.push(c.unite);
      signifs.push(c.signif);
      const N = noms[noms.length - 1].toUpperCase();
      if (N === 'X') iX = noms.length - 1;
      if (N === 'Y') iY = noms.length - 1;
    }
    colonnes.push(col);
  });
  if (!noms.length) throw new Error('Aucune colonne numérique dans ce fichier VOTable');
  // la date en premier : c'est la variable de contrôle
  if (iT > 0) {
    for (const a of [noms, unites, signifs, colonnes] as unknown[][]) a.unshift(a.splice(iT, 1)[0]);
    const decale = (i: number) => (i < 0 ? i : i < iT ? i + 1 : i);
    iX = decale(iX);
    iY = decale(iY);
  }
  const doc = documentDepuisTableau({ noms, unites, colonnes });
  doc.memoGrandeurs = noms.map((n, j) => (signifs[j] ? `'${n}=${signifs[j]}` : '')).filter(Boolean);
  doc.pages[0].commentaire = infos.join(' - ');
  if (iX >= 0 && iY >= 0) {
    doc.fenetres = [
      makeSection('£', 'GRAPHE VAR', [], [
        makeSection('&', 'X', [noms[iX]]),
        makeSection('&', 'Y', [noms[iY]]),
        makeSection('&', 'ORTHO', ['1']),
      ]),
    ];
  }
  return doc;
}
