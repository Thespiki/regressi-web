/**
 * Configuration « GRAPHE VAR » d'un fichier .rw3 (TFgrapheVariab.litConfig / ecritConfig).
 * TRACE est l'ensemble Delphi TsetTrace : bit 0 = ligne (trLigne), bit 1 = point (trPoint).
 * LIGNE est le genre de ligne (Tligne : segments, modèle, lissage spline, sinus cardinal).
 * MOTIF est Tmotif (croix, croix diag., cercle, carré, losange, disque, carré plein…).
 * OPTIONS[0] est TsetOptionGraphe : grille (1), polaire (2), orthonormé (4), mêmes zéros (8)…
 */
import { makeSection, type Rw3Section } from '../../core/rw3/sections';

export interface ConfigCourbe {
  x: string;
  y: string;
  couleur: number;
  /** genre de ligne (Tligne) */
  ligne: number;
  trace: number;
  motif: number;
}

export const TRACE_LIGNE = 1;
export const TRACE_POINT = 2;

export const OG_GRILLE = 1;
export const OG_ORTHONORME = 4;
export const OG_MEME_ZERO = 8;

export interface OptionsGraphe {
  /** TsetOptionGraphe */
  options: number;
  /** Demi-taille des points (DimPointVGA) */
  dimPoint: number;
  /** Épaisseur des traits (PenWidthCourbe) */
  epaisseur: number;
}

const section = (fenetres: Rw3Section[], nom: string) => fenetres.find((f) => f.name.startsWith(nom));

export function lireConfigGraphe(fenetres: Rw3Section[], nom = 'GRAPHE VAR'): ConfigCourbe[] {
  const s = section(fenetres, nom);
  if (!s) return [];
  const sub = (n: string) => s.subs.find((x) => x.name === n)?.lines ?? [];
  const X = sub('X');
  const Y = sub('Y');
  const n = Math.min(X.length, Y.length);
  const out: ConfigCourbe[] = [];
  for (let i = 0; i < n; i++) {
    if (!X[i] || !Y[i]) continue;
    out.push({
      x: X[i].trim(),
      y: Y[i].trim(),
      couleur: Number(sub('COULEUR')[i] ?? 0),
      ligne: Number(sub('LIGNE')[i] ?? 0) || 0,
      trace: Number(sub('TRACE')[i] ?? TRACE_POINT) || 0,
      motif: Number(sub('MOTIF')[i] ?? 0) || 0,
    });
  }
  return out;
}

export function lireOptionsGraphe(fenetres: Rw3Section[], nom = 'GRAPHE VAR'): OptionsGraphe {
  const s = section(fenetres, nom);
  const o = s?.subs.find((x) => x.name === 'OPTIONS')?.lines ?? [];
  const n = (i: number, d: number) => {
    const t = (o[i] ?? '').trim();
    const v = Number(t);
    return t !== '' && Number.isFinite(v) ? v : d;
  };
  let options = n(0, OG_GRILLE | OG_MEME_ZERO);
  // fichiers du pointage vidéo de la version web : option ORTHO à part
  if ((s?.subs.find((x) => x.name === 'ORTHO')?.lines[0] ?? '0').trim() === '1') options |= OG_ORTHONORME;
  return { options, dimPoint: Math.max(1, n(4, 3)), epaisseur: Math.max(1, n(21, 1)) };
}

/** Écrit les courbes et les options dans la section GRAPHE VAR (créée si besoin) */
export function ecrireConfigGraphe(fenetres: Rw3Section[], courbes: ConfigCourbe[], opt: OptionsGraphe, nom = 'GRAPHE VAR') {
  let s = section(fenetres, nom);
  if (!s) {
    s = makeSection('£', nom, []);
    fenetres.push(s);
  }
  const sec = s;
  const poser = (n: string, lignes: string[]) => {
    const neuf = makeSection('&', n, lignes);
    const i = sec.subs.findIndex((x) => x.name === n);
    if (i >= 0) sec.subs[i] = neuf;
    else sec.subs.push(neuf);
  };
  poser('LIGNE', courbes.map((c) => String(c.ligne)));
  poser('COULEUR', courbes.map((c) => String(c.couleur)));
  poser('MOTIF', courbes.map((c) => String(c.motif)));
  poser('X', courbes.map((c) => c.x));
  poser('Y', courbes.map((c) => c.y));
  poser('TRACE', courbes.map((c) => String(c.trace)));
  poser('MONDE', courbes.map(() => '1'));
  // OPTIONS : on ne change que les valeurs réglées ici, le reste est gardé
  const o = [...(sec.subs.find((x) => x.name === 'OPTIONS')?.lines ?? [])];
  const defauts = ['0', '2', '1', '3', '3', '0', '0', '0', '0', '-1', '0', '0', '5', '0', '1', '1', '1', '0', '0', '32', '32', '1'];
  while (o.length < 22) o.push(defauts[o.length] ?? '0');
  o[0] = String(opt.options & 0xff);
  o[4] = String(Math.round(opt.dimPoint));
  o[21] = String(Math.round(opt.epaisseur));
  poser('OPTIONS', o);
  const io = sec.subs.findIndex((x) => x.name === 'ORTHO');
  if (io >= 0) sec.subs.splice(io, 1);
}
