/**
 * Tracé du graphe des variables sur un canvas, dans le style de Regressi
 * (axes fléchés passant par zéro, graduations à virgule, croix pour les points).
 * Première version : port partiel de graphker.pas.
 */
import { formatGraduation, pasRond } from '../format';

export interface Courbe {
  x: Float64Array;
  y: Float64Array;
  couleur: string;
  points: boolean;
  ligne: boolean;
  nomY: string;
  /** raies verticales depuis l'axe (spectre de Fourier) */
  spectre?: boolean;
  /** incertitudes-types : barres d'incertitude (affichées si présentes) */
  ux?: Float64Array;
  uy?: Float64Array;
  /** Motif des points (Tmotif de Regressi : croix, croix diag., cercle, carré, losange, disque, carré plein) */
  motif?: number;
  /** Demi-taille des points, en pixels */
  taille?: number;
  /** Épaisseur des lignes */
  epaisseur?: number;
}

export interface Axes {
  nomX: string;
  nomY: string;
  xmin: number;
  xmax: number;
  ymin: number;
  ymax: number;
  /** Tracé de grille (OgQuadrillage) */
  grille?: boolean;
  /** Noms des ordonnées, chacun de la couleur de sa courbe (comme Regressi) */
  nomsY?: { texte: string; couleur: string }[];
}

export interface Repere {
  gauche: number;
  droite: number;
  haut: number;
  bas: number;
  axes: Axes;
  versEcranX(x: number): number;
  versEcranY(y: number): number;
  versMondeX(px: number): number;
  versMondeY(py: number): number;
}

/** Convertit un TColor Delphi (BGR) en couleur CSS. */
export function couleurDelphi(c: number, defaut = '#000'): string {
  if (!Number.isFinite(c)) return defaut;
  const n = c & 0xffffff;
  const r = n & 255;
  const g = (n >> 8) & 255;
  const b = (n >> 16) & 255;
  return `rgb(${r},${g},${b})`;
}

/** Bornes automatiques avec une petite marge, en incluant zéro si proche (comme l'option « zéro » de Regressi). */
export function bornesAuto(valeurs: Float64Array[], inclureZero: boolean): [number, number] {
  let min = Infinity;
  let max = -Infinity;
  for (const v of valeurs) for (const z of v) if (Number.isFinite(z)) { if (z < min) min = z; if (z > max) max = z; }
  if (!Number.isFinite(min)) return [0, 1];
  if (inclureZero) {
    if (min > 0 && min < (max - min) * 0.5) min = 0;
    if (max < 0 && -max < (max - min) * 0.5) max = 0;
  }
  if (min === max) {
    const d = Math.abs(min) || 1;
    min -= d / 2;
    max += d / 2;
  }
  const m = (max - min) * 0.04;
  return [min - (min === 0 ? 0 : m), max + m];
}

export function dessiner(ctx: CanvasRenderingContext2D, largeur: number, hauteur: number, axes: Axes, courbes: Courbe[]): Repere {
  ctx.clearRect(0, 0, largeur, hauteur);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, largeur, hauteur);
  ctx.font = '19px "Segoe UI", system-ui, sans-serif';

  const gauche = 70;
  const droite = largeur - 22;
  const haut = 40;
  const bas = hauteur - 80;
  const { xmin, xmax, ymin, ymax } = axes;
  const sx = (droite - gauche) / (xmax - xmin);
  const sy = (bas - haut) / (ymax - ymin);
  const versEcranX = (x: number) => gauche + (x - xmin) * sx;
  const versEcranY = (y: number) => bas - (y - ymin) * sy;
  const rep: Repere = {
    gauche, droite, haut, bas, axes, versEcranX, versEcranY,
    versMondeX: (px) => xmin + (px - gauche) / sx,
    versMondeY: (py) => ymin + (bas - py) / sy,
  };

  // Axes : l'axe des abscisses passe par y=0 s'il est visible, sinon en bas.
  const yAxeX = ymin <= 0 && ymax >= 0 ? versEcranY(0) : bas;
  const xAxeY = gauche - 8; // axe des ordonnées à gauche (comme Regressi)
  ctx.strokeStyle = '#000';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(xAxeY, bas + 2);
  ctx.lineTo(xAxeY, haut - 14);
  ctx.moveTo(gauche - 40, yAxeX);
  ctx.lineTo(droite + 16, yAxeX);
  ctx.stroke();
  fleche(ctx, xAxeY, haut - 14, 'haut');
  fleche(ctx, droite + 16, yAxeX, 'droite');
  // trait vertical en x=0 si visible
  if (xmin < 0 && xmax > 0) {
    ctx.beginPath();
    ctx.moveTo(versEcranX(0), bas + 2);
    ctx.lineTo(versEcranX(0), haut);
    ctx.stroke();
  } else if (xmin === 0) {
    ctx.beginPath();
    ctx.moveTo(gauche, yAxeX);
    ctx.lineTo(gauche, haut);
    ctx.stroke();
  }

  // Graduations X
  ctx.fillStyle = '#000';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const px = pasRond(xmax - xmin, Math.max(2, Math.floor((droite - gauche) / 140)));
  const pyG = pasRond(ymax - ymin, Math.max(2, Math.floor((bas - haut) / 70)));
  if (axes.grille) {
    ctx.save();
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    for (const [pas, couleur] of [[px / 2, '#e2e2e2'], [px, '#b8b8b8']] as const) {
      ctx.strokeStyle = couleur;
      ctx.beginPath();
      for (let v = Math.ceil(xmin / pas) * pas; v <= xmax + pas * 1e-9; v += pas) {
        const e = Math.round(versEcranX(v)) + 0.5;
        ctx.moveTo(e, haut);
        ctx.lineTo(e, bas);
      }
      ctx.stroke();
    }
    for (const [pas, couleur] of [[pyG / 2, '#e2e2e2'], [pyG, '#b8b8b8']] as const) {
      ctx.strokeStyle = couleur;
      ctx.beginPath();
      for (let v = Math.ceil(ymin / pas) * pas; v <= ymax + pas * 1e-9; v += pas) {
        const e = Math.round(versEcranY(v)) + 0.5;
        ctx.moveTo(gauche, e);
        ctx.lineTo(droite, e);
      }
      ctx.stroke();
    }
    ctx.restore();
  }
  for (let v = Math.ceil(xmin / px) * px; v <= xmax + px * 1e-9; v += px) {
    const e = versEcranX(v);
    ctx.beginPath();
    ctx.moveTo(e, yAxeX);
    ctx.lineTo(e, yAxeX - 7);
    ctx.stroke();
    ctx.fillText(formatGraduation(v, px), e, Math.min(yAxeX, bas) + 12);
    // petites graduations
    for (let k = 1; k < 5; k++) {
      const e2 = versEcranX(v + (k * px) / 5);
      if (e2 > droite) break;
      ctx.beginPath();
      ctx.moveTo(e2, yAxeX);
      ctx.lineTo(e2, yAxeX - 3);
      ctx.stroke();
    }
  }
  // Graduations Y
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  const py = pasRond(ymax - ymin, Math.max(2, Math.floor((bas - haut) / 70)));
  for (let v = Math.ceil(ymin / py) * py; v <= ymax + py * 1e-9; v += py) {
    const e = versEcranY(v);
    if (Math.abs(v) < py * 1e-9 && yAxeX !== bas) continue; // le 0 est sur l'axe X
    ctx.beginPath();
    ctx.moveTo(xAxeY, e);
    ctx.lineTo(xAxeY - 4, e);
    ctx.stroke();
    ctx.fillText(formatGraduation(v, py), xAxeY - 2, e + 3);
    for (let k = 1; k < 5; k++) {
      const e2 = versEcranY(v + (k * py) / 5);
      if (e2 < haut) break;
      ctx.beginPath();
      ctx.moveTo(xAxeY, e2);
      ctx.lineTo(xAxeY - 2, e2);
      ctx.stroke();
    }
  }
  // Noms des axes « V/V » et « t/s »
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  if (axes.nomsY && axes.nomsY.length > 1) {
    let x = xAxeY - 40;
    axes.nomsY.forEach((n, k) => {
      ctx.fillStyle = n.couleur;
      ctx.fillText(n.texte, x, haut - 14);
      x += ctx.measureText(n.texte + (k < axes.nomsY!.length - 1 ? '  ' : '')).width;
    });
    ctx.fillStyle = '#000';
  } else ctx.fillText(axes.nomY, xAxeY - 40, haut - 14);
  ctx.textAlign = 'right';
  ctx.fillText(axes.nomX, droite + 14, bas + 64);

  // Courbes
  ctx.save();
  ctx.beginPath();
  ctx.rect(gauche - 10, haut - 10, droite - gauche + 20, bas - haut + 20);
  ctx.clip();
  for (const c of courbes) {
    ctx.strokeStyle = c.couleur;
    ctx.lineWidth = c.epaisseur ?? 1.2;
    if (c.ligne) {
      ctx.beginPath();
      let debut = true;
      for (let i = 0; i < c.x.length; i++) {
        const X = c.x[i];
        const Y = c.y[i];
        if (!Number.isFinite(X) || !Number.isFinite(Y)) {
          debut = true;
          continue;
        }
        const ex = versEcranX(X);
        const ey = versEcranY(Y);
        if (debut) ctx.moveTo(ex, ey);
        else ctx.lineTo(ex, ey);
        debut = false;
      }
      ctx.stroke();
    }
    if (c.spectre) {
      ctx.beginPath();
      const y0 = versEcranY(Math.max(ymin, Math.min(ymax, 0)));
      for (let i = 0; i < c.x.length; i++) {
        if (!Number.isFinite(c.x[i]) || !Number.isFinite(c.y[i])) continue;
        const ex = Math.round(versEcranX(c.x[i])) + 0.5;
        ctx.moveTo(ex, y0);
        ctx.lineTo(ex, versEcranY(c.y[i]));
      }
      ctx.stroke();
    }
    if (c.points) {
      ctx.lineWidth = 1;
      ctx.fillStyle = c.couleur;
      const t = c.taille ?? 4;
      const m = c.motif ?? 0;
      const plein = m === 5 || m === 6;
      ctx.beginPath();
      for (let i = 0; i < c.x.length; i++) {
        const X = c.x[i];
        const Y = c.y[i];
        if (!Number.isFinite(X) || !Number.isFinite(Y)) continue;
        const ex = Math.round(versEcranX(X)) + 0.5;
        const ey = Math.round(versEcranY(Y)) + 0.5;
        switch (m) {
          case 1: // croix diagonale
            ctx.moveTo(ex - t, ey - t); ctx.lineTo(ex + t, ey + t);
            ctx.moveTo(ex - t, ey + t); ctx.lineTo(ex + t, ey - t);
            break;
          case 2: case 5: // cercle, disque
            ctx.moveTo(ex + t, ey); ctx.arc(ex, ey, t, 0, 2 * Math.PI);
            break;
          case 3: case 6: // carré
            ctx.rect(ex - t, ey - t, 2 * t, 2 * t);
            break;
          case 4: // losange
            ctx.moveTo(ex, ey - t); ctx.lineTo(ex + t, ey); ctx.lineTo(ex, ey + t); ctx.lineTo(ex - t, ey); ctx.closePath();
            break;
          default: // croix
            ctx.moveTo(ex - t, ey); ctx.lineTo(ex + t, ey);
            ctx.moveTo(ex, ey - t); ctx.lineTo(ex, ey + t);
        }
      }
      if (plein) ctx.fill();
      ctx.stroke();
    }
    if (c.ux || c.uy) {
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 0; i < c.x.length; i++) {
        const X = c.x[i];
        const Y = c.y[i];
        if (!Number.isFinite(X) || !Number.isFinite(Y)) continue;
        const ex = versEcranX(X);
        const ey = versEcranY(Y);
        const dx = c.ux?.[i];
        const dy = c.uy?.[i];
        if (dx && dx > 0) {
          const a = versEcranX(X - dx), b = versEcranX(X + dx);
          ctx.moveTo(a, ey); ctx.lineTo(b, ey);
          ctx.moveTo(a, ey - 2); ctx.lineTo(a, ey + 2);
          ctx.moveTo(b, ey - 2); ctx.lineTo(b, ey + 2);
        }
        if (dy && dy > 0) {
          const a = versEcranY(Y - dy), b = versEcranY(Y + dy);
          ctx.moveTo(ex, a); ctx.lineTo(ex, b);
          ctx.moveTo(ex - 2, a); ctx.lineTo(ex + 2, a);
          ctx.moveTo(ex - 2, b); ctx.lineTo(ex + 2, b);
        }
      }
      ctx.stroke();
    }
  }
  ctx.restore();
  return rep;
}

function fleche(ctx: CanvasRenderingContext2D, x: number, y: number, sens: 'haut' | 'droite') {
  ctx.beginPath();
  if (sens === 'haut') {
    ctx.moveTo(x - 6, y + 16);
    ctx.lineTo(x, y);
    ctx.lineTo(x + 6, y + 16);
  } else {
    ctx.moveTo(x - 16, y - 6);
    ctx.lineTo(x, y);
    ctx.lineTo(x - 16, y + 6);
  }
  ctx.stroke();
}
