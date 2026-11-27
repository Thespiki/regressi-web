/**
 * Mesures automatiques et chronophotographie du pointage vidéo : la cible est cherchée, d'une
 * image à la suivante, par comparaison de blocs (somme des écarts absolus de luminance) dans une
 * fenêtre de recherche autour de sa position précédente. Le fond doit être stable et la cible
 * contrastée, et le déplacement entre deux images faible, comme dans Regressi.
 */
import type { Pt } from './pointage';

/** Luminance d'une image RGBA */
export function luminance(rgba: Uint8ClampedArray, w: number, h: number): Float32Array {
  const out = new Float32Array(w * h);
  for (let i = 0, j = 0; i < out.length; i++, j += 4) out[i] = 0.299 * rgba[j] + 0.587 * rgba[j + 1] + 0.114 * rgba[j + 2];
  return out;
}

/**
 * Nouvelle position de la cible : le bloc de demi-côté rc centré sur p dans l'image précédente est
 * recherché dans un rayon rr autour de p dans l'image courante. ecart : écart moyen de luminance
 * du meilleur bloc (grand : cible perdue, sortie de l'image ou masquée).
 */
export function suivreCible(prec: Float32Array, cour: Float32Array, w: number, h: number, p: Pt, rc = 10, rr = 30): Pt & { ecart: number } {
  const px = Math.round(p.x), py = Math.round(p.y);
  let best = Infinity, bx = px, by = py, nBest = 1;
  for (let dy = -rr; dy <= rr; dy++) {
    for (let dx = -rr; dx <= rr; dx++) {
      const cx = px + dx, cy = py + dy;
      if (cx - rc < 0 || cy - rc < 0 || cx + rc >= w || cy + rc >= h) continue;
      let s = 0, n = 0;
      let v = -rc;
      for (; v <= rc && s <= best; v++) {
        const a = (py + v) * w + px, b = (cy + v) * w + cx;
        if (py + v < 0 || py + v >= h) continue;
        for (let u = -rc; u <= rc; u++) {
          const ia = a + u;
          if (px + u < 0 || px + u >= w) continue;
          s += Math.abs(prec[ia] - cour[b + u]);
          n++;
        }
      }
      const complet = v > rc;
      // à égalité (somme complète), le plus petit déplacement
      if (s < best || (s === best && s !== Infinity && dx * dx + dy * dy < (bx - px) ** 2 + (by - py) ** 2 && complet)) {
        best = s;
        nBest = n;
        bx = cx;
        by = cy;
      }
    }
  }
  return { x: bx, y: by, ecart: Number.isFinite(best) ? best / Math.max(1, nBest) : Infinity };
}

/**
 * Chronophotographie : sur l'image de fond, on recopie les pixels de chaque image qui en
 * diffèrent nettement (la cible en mouvement).
 */
export function superposerImage(composite: Uint8ClampedArray, fond: Uint8ClampedArray, image: Uint8ClampedArray, seuil = 60) {
  for (let j = 0; j < image.length; j += 4) {
    const d = Math.abs(image[j] - fond[j]) + Math.abs(image[j + 1] - fond[j + 1]) + Math.abs(image[j + 2] - fond[j + 2]);
    if (d > seuil) {
      composite[j] = image[j];
      composite[j + 1] = image[j + 1];
      composite[j + 2] = image[j + 2];
    }
  }
}
