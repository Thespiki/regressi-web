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
  /** Ligne « Lissage » : B-spline tracée à la place des segments */
  lisse?: { x: Float64Array; y: Float64Array };
  /** Axe de l'ordonnée (MONDE de Regressi) : 1 à gauche (défaut), 2 à droite, 3 sans axe */
  monde?: number;
  /** Courbes séparées : numéro de la bande de la courbe */
  bande?: number;
}

/** Échelle verticale d'un axe secondaire (à droite, sans axe, ou bande des courbes séparées) */
export interface EchelleY {
  ymin: number;
  ymax: number;
  log?: boolean;
  /** nom affiché (« pH », « dpH/dV/mL⁻¹ »…) et sa couleur */
  nom?: string;
  couleur?: string;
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
  /** Graduations logarithmiques (Tgraduation gLog) */
  logX?: boolean;
  logY?: boolean;
  /** Axe des ordonnées à droite (courbes MONDE = 2) */
  droite?: EchelleY & { nomsY?: { texte: string; couleur: string }[] };
  /** Échelle des courbes sans axe (MONDE = 3) */
  sans?: EchelleY;
  /** Courbes séparées (OgAnalyseurLogique) : une bande horizontale par courbe, de haut en bas */
  bandes?: EchelleY[];
  /** Axes passant par zéro (OgZeroGradue) : l'axe des ordonnées est tracé en x = 0 */
  zeroGradue?: boolean;
}

/** Bornes d'un axe logarithmique : valeurs strictement positives, petite marge multiplicative */
export function bornesLog(valeurs: Float64Array[]): [number, number] {
  let min = Infinity, max = -Infinity;
  for (const v of valeurs) for (const z of v) if (z > 0 && Number.isFinite(z)) { if (z < min) min = z; if (z > max) max = z; }
  if (!Number.isFinite(min)) return [0.1, 10];
  if (min === max) return [min / 2, max * 2];
  const k = Math.pow(max / min, 0.04);
  return [min / k, max * k];
}

/** Graduations d'un axe logarithmique : puissances de 10 (aussi 2 et 5, ou toutes, sur une plage courte), petites graduations 2…9 */
function graduationsLog(min: number, max: number): { v: number; texte: boolean }[] {
  const out: { v: number; texte: boolean }[] = [];
  const decades = Math.log10(max / min);
  for (let e = Math.floor(Math.log10(min)); e <= Math.ceil(Math.log10(max)); e++) {
    const d = Math.pow(10, e);
    for (let m = 1; m <= 9; m++) {
      const v = m * d;
      if (v < min * (1 - 1e-9) || v > max * (1 + 1e-9)) continue;
      out.push({ v, texte: m === 1 || decades < 1.2 || (decades < 2.5 && (m === 2 || m === 5)) });
    }
  }
  return out;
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
  /** Ordonnée écran d'une valeur de la courbe c (selon son axe ou sa bande) */
  versEcranYc(y: number, c?: { monde?: number; bande?: number }): number;
  versMondeYc(py: number, c?: { monde?: number; bande?: number }): number;
}

/** Échelle linéaire ou logarithmique entre deux ordonnées écran */
function echelle(e: EchelleY, haut: number, bas: number) {
  const log = !!e.log && e.ymin > 0;
  const f = log ? (v: number) => (v > 0 ? Math.log10(v) : NaN) : (v: number) => v;
  const k = (bas - haut) / (f(e.ymax) - f(e.ymin));
  return {
    log, haut, bas, e,
    vers: (y: number) => bas - (f(y) - f(e.ymin)) * k,
    depuis: (py: number) => (log ? Math.pow(10, f(e.ymin) + (bas - py) / k) : e.ymin + (bas - py) / k),
  };
}
type Echelle = ReturnType<typeof echelle>;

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
  const droite = largeur - (axes.droite ? 78 : 22);
  const haut = 40;
  const bas = hauteur - 80;
  const { xmin, xmax, ymin, ymax } = axes;
  const lx = !!axes.logX && xmin > 0;
  const ly = !!axes.logY && ymin > 0;
  const log = (v: number) => (v > 0 ? Math.log10(v) : NaN);
  const fx = lx ? log : (v: number) => v;
  const fy = ly ? log : (v: number) => v;
  const sx = (droite - gauche) / (fx(xmax) - fx(xmin));
  const sy = (bas - haut) / (fy(ymax) - fy(ymin));
  const versEcranX = (x: number) => gauche + (fx(x) - fx(xmin)) * sx;
  const versEcranY = (y: number) => bas - (fy(y) - fy(ymin)) * sy;
  // échelles secondaires : axe à droite, courbes sans axe, bandes des courbes séparées
  const eDroite = axes.droite ? echelle(axes.droite, haut, bas) : null;
  const eSans = axes.sans ? echelle(axes.sans, haut, bas) : null;
  const nb = axes.bandes?.length ?? 0;
  const hb = nb ? (bas - haut) / nb : 0;
  const eBandes: Echelle[] = (axes.bandes ?? []).map((e, k) => echelle(e, haut + k * hb + (k ? 8 : 0), haut + (k + 1) * hb - 8));
  const echelleDe = (c?: { monde?: number; bande?: number }): Echelle | null => {
    if (!c) return null;
    if (nb && c.bande !== undefined) return eBandes[Math.min(nb - 1, Math.max(0, c.bande))];
    if (c.monde === 2 && eDroite) return eDroite;
    if (c.monde === 3 && eSans) return eSans;
    return null;
  };
  const versMondeY = (py: number) => (ly ? Math.pow(10, fy(ymin) + (bas - py) / sy) : ymin + (bas - py) / sy);
  const rep: Repere = {
    gauche, droite, haut, bas, axes, versEcranX, versEcranY, versMondeY,
    versMondeX: (px) => (lx ? Math.pow(10, fx(xmin) + (px - gauche) / sx) : xmin + (px - gauche) / sx),
    versEcranYc: (y, c) => echelleDe(c)?.vers(y) ?? versEcranY(y),
    versMondeYc: (py, c) => echelleDe(c)?.depuis(py) ?? versMondeY(py),
  };

  // Axes : l'axe des abscisses passe par y=0 s'il est visible, sinon en bas.
  const yAxeX = !nb && !ly && ymin <= 0 && ymax >= 0 ? versEcranY(0) : bas;
  // axe des ordonnées à gauche (comme Regressi), ou en x = 0 avec « axes passant par zéro »
  const xAxeY = axes.zeroGradue && !lx && xmin < 0 && xmax > 0 ? versEcranX(0) : gauche - 8;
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
  if (!lx && xmin < 0 && xmax > 0 && xAxeY === gauche - 8) {
    ctx.beginPath();
    ctx.moveTo(versEcranX(0), bas + 2);
    ctx.lineTo(versEcranX(0), haut);
    ctx.stroke();
  } else if (!lx && xmin === 0) {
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
  const gradX = lx ? graduationsLog(xmin, xmax) : [];
  const gradY = ly ? graduationsLog(ymin, ymax) : [];
  if (axes.grille && (lx || ly)) {
    ctx.save();
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    for (const { v, texte } of gradX) {
      ctx.strokeStyle = texte ? '#b8b8b8' : '#e2e2e2';
      const e = Math.round(versEcranX(v)) + 0.5;
      ctx.beginPath(); ctx.moveTo(e, haut); ctx.lineTo(e, bas); ctx.stroke();
    }
    for (const { v, texte } of gradY) {
      ctx.strokeStyle = texte ? '#b8b8b8' : '#e2e2e2';
      const e = Math.round(versEcranY(v)) + 0.5;
      ctx.beginPath(); ctx.moveTo(gauche, e); ctx.lineTo(droite, e); ctx.stroke();
    }
    ctx.restore();
  }
  if (axes.grille) {
    ctx.save();
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    for (const [pas, couleur] of (lx ? [] : [[px / 2, '#e2e2e2'], [px, '#b8b8b8']]) as [number, string][]) {
      ctx.strokeStyle = couleur;
      ctx.beginPath();
      for (let v = Math.ceil(xmin / pas) * pas; v <= xmax + pas * 1e-9; v += pas) {
        const e = Math.round(versEcranX(v)) + 0.5;
        ctx.moveTo(e, haut);
        ctx.lineTo(e, bas);
      }
      ctx.stroke();
    }
    for (const [pas, couleur] of (ly || nb ? [] : [[pyG / 2, '#e2e2e2'], [pyG, '#b8b8b8']]) as [number, string][]) {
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
  for (const { v, texte } of gradX) {
    const e = versEcranX(v);
    ctx.beginPath();
    ctx.moveTo(e, yAxeX);
    ctx.lineTo(e, yAxeX - (texte ? 7 : 3));
    ctx.stroke();
    if (texte) ctx.fillText(formatGraduation(v, v), e, Math.min(yAxeX, bas) + 12);
  }
  for (let v = Math.ceil(xmin / px) * px; !lx && v <= xmax + px * 1e-9; v += px) {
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
  for (const { v, texte } of nb ? [] : gradY) {
    const e = versEcranY(v);
    ctx.beginPath();
    ctx.moveTo(xAxeY, e);
    ctx.lineTo(xAxeY - (texte ? 4 : 2), e);
    ctx.stroke();
    if (texte) ctx.fillText(formatGraduation(v, v), xAxeY - 2, e + 3);
  }
  for (let v = Math.ceil(ymin / py) * py; !ly && !nb && v <= ymax + py * 1e-9; v += py) {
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
  // Courbes séparées : graduations de chaque bande sur l'axe de gauche, nom en haut de la bande
  eBandes.forEach((e, k) => {
    graduer(ctx, e, xAxeY, 'gauche');
    if (k) {
      ctx.save();
      ctx.strokeStyle = '#999';
      ctx.setLineDash([2, 4]);
      ctx.beginPath();
      ctx.moveTo(gauche, e.haut - 4);
      ctx.lineTo(droite, e.haut - 4);
      ctx.stroke();
      ctx.restore();
    }
    ctx.save();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = '15px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = e.e.couleur ?? '#000';
    ctx.fillText(e.e.nom ?? '', gauche + 6, e.haut);
    ctx.restore();
  });
  // Axe des ordonnées à droite
  if (eDroite) {
    const xd = droite + 8;
    ctx.beginPath();
    ctx.moveTo(xd, bas + 2);
    ctx.lineTo(xd, haut - 14);
    ctx.stroke();
    fleche(ctx, xd, haut - 14, 'haut');
    graduer(ctx, eDroite, xd, 'droite');
    ctx.save();
    ctx.textAlign = 'right';
    ctx.textBaseline = 'alphabetic';
    const d = axes.droite!;
    const noms = d.nomsY?.length ? d.nomsY : [{ texte: d.nom ?? '', couleur: d.couleur ?? '#000' }];
    let x = largeur - 4;
    for (const n of [...noms].reverse()) {
      ctx.fillStyle = n.couleur;
      ctx.fillText(n.texte, x, haut - 14);
      x -= ctx.measureText(n.texte + '  ').width;
    }
    ctx.restore();
  }
  // Noms des axes « V/V » et « t/s »
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  if (nb) {
    /* les noms sont dans les bandes */
  } else if (axes.nomsY && axes.nomsY.length > 1) {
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
    const versEcranY = (y: number) => rep.versEcranYc(y, c);
    const ec = echelleDe(c);
    ctx.strokeStyle = c.couleur;
    ctx.lineWidth = c.epaisseur ?? 1.2;
    if (c.ligne) {
      ctx.beginPath();
      let debut = true;
      const lx = c.lisse?.x ?? c.x, ly = c.lisse?.y ?? c.y;
      for (let i = 0; i < lx.length; i++) {
        const X = lx[i];
        const Y = ly[i];
        if (!Number.isFinite(X) || !Number.isFinite(Y)) {
          debut = true;
          continue;
        }
        const ex = versEcranX(X);
        const ey = versEcranY(Y);
        if (!Number.isFinite(ex) || !Number.isFinite(ey)) {
          debut = true;
          continue;
        }
        if (debut) ctx.moveTo(ex, ey);
        else ctx.lineTo(ex, ey);
        debut = false;
      }
      ctx.stroke();
    }
    if (c.spectre) {
      ctx.beginPath();
      const y0 = versEcranY(ec ? Math.max(ec.e.ymin, Math.min(ec.e.ymax, 0)) : Math.max(ymin, Math.min(ymax, 0)));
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
      const plein = m === 5 || m === 6 || m === 11;
      // pied des traits verticaux (échantillon, barre) : zéro de l'axe s'il est visible, sinon le bas
      const yPied = (() => {
        const z = versEcranY(0);
        return Number.isFinite(z) ? Math.max(Math.min(z, bas), ec ? ec.haut : haut) : bas;
      })();
      if (m === 12) {
        // réticule : traits de rappel jusqu'aux axes
        ctx.save();
        ctx.setLineDash([2, 3]);
        ctx.globalAlpha = 0.6;
        ctx.beginPath();
        for (let i = 0; i < c.x.length; i++) {
          if (!Number.isFinite(c.x[i]) || !Number.isFinite(c.y[i])) continue;
          const ex = versEcranX(c.x[i]), ey = versEcranY(c.y[i]);
          ctx.moveTo(ex, bas); ctx.lineTo(ex, ey); ctx.lineTo(gauche - 8, ey);
        }
        ctx.stroke();
        ctx.restore();
      }
      ctx.beginPath();
      for (let i = 0; i < c.x.length; i++) {
        const X = c.x[i];
        const Y = c.y[i];
        if (!Number.isFinite(X) || !Number.isFinite(Y)) continue;
        const ex = Math.round(versEcranX(X)) + 0.5;
        const ey = Math.round(versEcranY(Y)) + 0.5;
        if (!Number.isFinite(ex) || !Number.isFinite(ey)) continue;
        switch (m) {
          case 8: // échantillon : trait depuis l'axe et petit cercle au sommet
            ctx.moveTo(ex, yPied); ctx.lineTo(ex, ey);
            ctx.moveTo(ex + t / 2, ey); ctx.arc(ex, ey, t / 2, 0, 2 * Math.PI);
            break;
          case 9: { // barre : rectangle de base x(n-1)..x(n) et de hauteur y
            const xp = i > 0 && Number.isFinite(c.x[i - 1]) ? versEcranX(c.x[i - 1]) : ex - 2 * t;
            ctx.rect(Math.min(xp, ex), Math.min(ey, yPied), Math.abs(ex - xp), Math.abs(yPied - ey));
            break;
          }
          case 11: // pixel
            ctx.rect(ex - 1, ey - 1, 2, 2);
            break;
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

/** Graduations d'une échelle verticale secondaire, à gauche ou à droite de l'axe xAxe */
function graduer(ctx: CanvasRenderingContext2D, e: Echelle, xAxe: number, cote: 'gauche' | 'droite') {
  const { ymin, ymax } = e.e;
  ctx.save();
  ctx.fillStyle = '#000';
  ctx.strokeStyle = '#000';
  ctx.textAlign = cote === 'gauche' ? 'right' : 'left';
  ctx.textBaseline = 'middle';
  const s = cote === 'gauche' ? -1 : 1;
  const trait = (v: number, l: number, texte?: string) => {
    const y = e.vers(v);
    if (!(y >= e.haut - 1 && y <= e.bas + 1)) return;
    ctx.beginPath();
    ctx.moveTo(xAxe, y);
    ctx.lineTo(xAxe + s * l, y);
    ctx.stroke();
    if (texte !== undefined) ctx.fillText(texte, xAxe + s * (l + 2), y);
  };
  if (e.log) {
    for (const { v, texte } of graduationsLog(ymin, ymax)) trait(v, texte ? 4 : 2, texte ? formatGraduation(v, v) : undefined);
  } else {
    const n = Math.max(2, Math.floor((e.bas - e.haut) / 60));
    const p = pasRond(ymax - ymin, n);
    for (let v = Math.ceil(ymin / p) * p; v <= ymax + p * 1e-9; v += p) {
      trait(v, 4, formatGraduation(v, p));
      for (let k = 1; k < 5; k++) trait(v + (k * p) / 5, 2);
    }
  }
  ctx.restore();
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
