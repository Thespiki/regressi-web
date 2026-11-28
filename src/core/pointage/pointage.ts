/**
 * Pointage vidéo (Videoffmpeg.pas, RollingShutterCalc.pas de Regressi) : repère et échelle
 * placés sur l'image, conversion des positions cliquées (pixels de l'image) en coordonnées
 * physiques, export des mesures vers le traitement.
 *
 * Pixels : x vers la droite, y vers le bas (coordonnées de l'image d'origine, pas de l'écran).
 */
import { makeSection } from '../rw3/sections';
import { documentDepuisTableau } from '../io/texte';
import type { RegressiDoc } from '../model';

export interface Pt {
  x: number;
  y: number;
}

export interface Repere {
  origine: Pt;
  /** Angle de l'axe des abscisses dans l'image (angleX, rad ; y de l'image vers le bas : positif = sens horaire) */
  angle: number;
  /** Sens trigonométrique (altitudeCB) : l'axe des ordonnées vers le haut de l'image (signeY = -1) */
  trigo: boolean;
  /** Extrémités de l'étalon et longueur correspondante */
  etalon: [Pt, Pt];
  longueur: number;
  unite: string;
}

export function repereDefaut(largeur: number, hauteur: number): Repere {
  return {
    origine: { x: largeur * 0.1, y: hauteur * 0.9 },
    angle: 0,
    trigo: true,
    etalon: [
      { x: largeur * 0.1, y: hauteur * 0.1 },
      { x: largeur * 0.4, y: hauteur * 0.1 },
    ],
    longueur: 1,
    unite: 'm',
  };
}

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

/** Échelle en unités de longueur par pixel (calcEchelle) */
export function echelle(r: Repere): number {
  const d = dist(r.etalon[0], r.etalon[1]);
  return d > 0 ? r.longueur / d : NaN;
}

/** valeurX, valeurY : position physique d'un point de l'image, par rapport à l'origine o */
export function versPhysique(r: Repere, p: Pt, o: Pt = r.origine): Pt {
  const k = echelle(r);
  const dx = p.x - o.x, dy = p.y - o.y;
  const c = Math.cos(r.angle), s = Math.sin(r.angle);
  const signeY = r.trigo ? -1 : 1;
  return { x: (dx * c + dy * s) * k, y: (-dx * s + dy * c) * k * signeY };
}

/** Extrémité affichée de l'axe x (ou y) du repère, à la distance l pixels */
export function extremiteAxe(r: Repere, axe: 'x' | 'y', l: number): Pt {
  const a = axe === 'x' ? r.angle : r.angle + (r.trigo ? -1 : 1) * (Math.PI / 2);
  return { x: r.origine.x + l * Math.cos(a), y: r.origine.y + l * Math.sin(a) };
}

/** Acquisition : temps (s) de chaque image pointée et positions (pixels) de chaque point */
export interface Mesures {
  /** Nombre de points par image (NbreSE), sans compter l'origine mobile */
  nPoints: number;
  origineMobile: boolean;
  /** Une ligne par image pointée : temps et positions (origine mobile en tête si choisie) */
  lignes: { t: number; image: number; points: Pt[] }[];
}

/** Nombre de clics par image : les points, plus l'origine mobile */
export const clicsParImage = (m: Pick<Mesures, 'nPoints' | 'origineMobile'>) => m.nPoints + (m.origineMobile ? 1 : 0);

export interface OptionsExport {
  /** Incertitude de pointage en pixels (IncertitudeSE) ; 0 : pas d'incertitude */
  incertPixels: number;
  /** Correction d'obturateur déroulant : décalage entre le haut et le bas de l'image (ms) */
  obturateurMs: number;
  hauteurImage: number;
  nomFichier: string;
}

/**
 * SauvePosition : tableau t, x, y (ou t, x1, y1, x2, y2… ; avec l'origine mobile : xO, yO puis x, y
 * relatifs à l'origine). Le temps part de la première image pointée.
 */
export function tableauPointage(r: Repere, m: Mesures, o: OptionsExport) {
  const lignes = m.lignes.filter((l) => l.points.length >= clicsParImage(m));
  const t0 = lignes[0]?.t ?? 0;
  const u = r.unite || 'm';
  const noms: string[] = ['t'];
  const unites: string[] = ['s'];
  const signif: string[] = ['Temps'];
  if (m.origineMobile) {
    noms.push('xO', 'yO');
    unites.push(u, u);
    signif.push('Abscisse origine/caméra', 'Ordonnée origine/caméra');
  }
  for (let j = 1; j <= m.nPoints; j++) {
    noms.push(m.nPoints === 1 ? 'x' : `x${j}`, m.nPoints === 1 ? 'y' : `y${j}`);
    unites.push(u, u);
    signif.push('Abscisse', 'Ordonnée');
  }
  const colonnes: number[][] = noms.map(() => []);
  const rs = o.obturateurMs / 1000;
  for (const l of lignes) {
    const premier = l.points[m.origineMobile ? 1 : 0];
    // valeurTc : temps corrigé de l'obturateur déroulant (ligne de l'image du premier point)
    colonnes[0].push(l.t - t0 + (rs && o.hauteurImage ? (rs * premier.y) / o.hauteurImage : 0));
    let c = 1;
    if (m.origineMobile) {
      const p = versPhysique(r, l.points[0], { x: 0, y: 0 });
      colonnes[c++].push(p.x);
      colonnes[c++].push(p.y);
    }
    const origine = m.origineMobile ? l.points[0] : r.origine;
    for (let j = 0; j < m.nPoints; j++) {
      const p = versPhysique(r, l.points[j + (m.origineMobile ? 1 : 0)], origine);
      colonnes[c++].push(p.x);
      colonnes[c++].push(p.y);
    }
  }
  const k = Math.abs(echelle(r));
  const dt = lignes.length > 1 ? lignes[1].t - lignes[0].t : 0;
  const incertitudes = o.incertPixels > 0 ? noms.map((_, j) => (j === 0 ? dt / 100 : o.incertPixels * k)) : null;
  return { noms, unites, signif, colonnes, incertitudes };
}

/** Document Regressi des mesures : graphe y(x) orthonormé comme Regressi (NOMX, NOMY, ORTHO) */
export function documentPointage(r: Repere, m: Mesures, o: OptionsExport): RegressiDoc {
  const t = tableauPointage(r, m, o);
  if (t.colonnes[0].length === 0) throw new Error('Aucune image pointée');
  const doc = documentDepuisTableau(t);
  if (t.incertitudes) {
    for (const p of doc.pages) p.incertVar = t.incertitudes.map((u) => new Float64Array(p.nmes).fill(u));
  }
  doc.memoGrandeurs = t.noms.map((n, j) => `'${n}=${t.signif[j]}`);
  const xs = m.nPoints === 1 ? ['x'] : Array.from({ length: m.nPoints }, (_, j) => `x${j + 1}`);
  const ys = xs.map((x) => 'y' + x.slice(1));
  doc.fenetres = [
    makeSection('£', 'GRAPHE VAR', [], [
      makeSection('&', 'X', xs),
      makeSection('&', 'Y', ys),
      makeSection('&', 'COULEUR', xs.map((_, j) => String([0xff0000, 0x0000ff, 0x008000, 0x800080, 0x808000][j % 5]))),
      makeSection('&', 'TRACE', xs.map(() => '2')), // points (TsetTrace : 1 = ligne, 2 = point)
      makeSection('&', 'ORTHO', ['1']),
      makeSection('&', 'FICHIER', [o.nomFichier]),
    ]),
  ];
  return doc;
}

/**
 * Cadence d'une vidéo d'après les instants des images (requestVideoFrameCallback) : écarts les
 * plus courts, arrondie aux cadences usuelles si elle en est proche.
 */
export function cadenceDepuisInstants(instants: number[]): number | null {
  const d: number[] = [];
  for (let i = 1; i < instants.length; i++) {
    const e = instants[i] - instants[i - 1];
    if (e > 1e-4) d.push(e);
  }
  if (d.length < 3) return null;
  d.sort((a, b) => a - b);
  // images sautées pendant la lecture : les écarts sont des multiples de la période, on prend les plus courts
  const f = 1 / d[Math.floor(d.length / 5)];
  let proche = NaN, ecart = 0.03;
  for (const usuelle of [24, 25, 29.97, 30, 50, 59.94, 60, 100, 120, 240, 480, 960]) {
    const e = Math.abs(f - usuelle) / usuelle;
    if (e < ecart) {
      ecart = e;
      proche = usuelle;
    }
  }
  return Number.isFinite(proche) ? proche : Math.round(f * 100) / 100;
}

/**
 * Tableau des mesures en texte : noms, unités puis valeurs.
 * Tabulations pour le presse-papiers (Regressi, tableur), « ; » et virgule décimale pour un CSV français.
 */
export function texteTableau(t: { noms: string[]; unites: string[]; colonnes: number[][] }, sep = '\t', virgule = true): string {
  const nombre = (v: number) => {
    const s = Number.isFinite(v) ? String(Number(v.toPrecision(7))) : '';
    return virgule ? s.replace('.', ',') : s;
  };
  const n = t.colonnes[0]?.length ?? 0;
  const lignes = [t.noms.join(sep), t.unites.join(sep)];
  for (let i = 0; i < n; i++) lignes.push(t.colonnes.map((c) => nombre(c[i])).join(sep));
  return lignes.join('\r\n') + '\r\n';
}
