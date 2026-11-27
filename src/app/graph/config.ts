/** Lecture de la configuration « GRAPHE VAR » d'un fichier .rw3 (port partiel de TFgrapheVariab.litConfig). */
import type { Rw3Section } from '../../core/rw3/sections';

export interface ConfigCourbe {
  x: string;
  y: string;
  couleur: number;
  ligne: boolean;
  trace: number;
  motif: number;
}

export function lireConfigGraphe(fenetres: Rw3Section[], section = 'GRAPHE VAR'): ConfigCourbe[] {
  const s = fenetres.find((f) => f.name.startsWith(section));
  if (!s) return [];
  const sub = (n: string) => s.subs.find((x) => x.name === n)?.lines ?? [];
  const X = sub('X');
  const Y = sub('Y');
  const n = Math.min(X.length, Y.length);
  const out: ConfigCourbe[] = [];
  for (let i = 0; i < n; i++) {
    if (!X[i] || !Y[i]) continue;
    out.push({
      x: X[i],
      y: Y[i],
      couleur: Number(sub('COULEUR')[i] ?? 0),
      ligne: (sub('LIGNE')[i] ?? '0') !== '0',
      trace: Number(sub('TRACE')[i] ?? 1),
      motif: Number(sub('MOTIF')[i] ?? 0),
    });
  }
  return out;
}
