<script lang="ts">
  /** Fenêtre « Graphe » des variables (graphvar.pas). */
  import { untrack } from 'svelte';
  import { app } from '../state.svelte';
  import { saisir } from '../questions.svelte';
  import { ICONES } from '../icons';
  import { bornesAuto, bornesLog, couleurDelphi, dessiner, type Courbe, type EchelleY, type Repere } from '../graph/plot';
  import { bSpline } from '../../core/calc/bspline';
  import {
    GRAD_LOG, lireConfigGraphe, lireOptionsGraphe, MONDE_DROITE, MONDE_GAUCHE, MONDE_SANS, OG_GRILLE, OG_MEME_ECHELLE, OG_MEME_ZERO,
    OG_ORTHONORME, OG_POLAIRE, OG_SEPAREES, OG_ZERO_GRADUE, TRACE_LIGNE, TRACE_POINT, ecrireConfigGraphe, type OptionsGraphe,
  } from '../graph/config';
  import CoordGraphe from './CoordGraphe.svelte';
  import { formatNombre, lireNombre } from '../format';
  import { formatValeurEtUnite } from '../../core/modele/affichage';
  import { interpole, penteLocale, pointProche, unitePente } from '../graph/outils';
  import ModelePanel from './ModelePanel.svelte';
  import { ctxSecond, ctxVariables, type ContexteGraphe } from '../contexte.svelte';
  import Graphe from './Graphe.svelte';
  import { vecteursCinematiques } from '../../core/pointage/vecteurs';

  /** secondaire : second graphe ou graphe des résidus, sans volet de modélisation */
  let { ctx = ctxVariables, secondaire = false, residus = false }: { ctx?: ContexteGraphe; secondaire?: boolean; residus?: boolean } = $props();
  let menuGraphes = $state(false);
  let menuVecteurs = $state(false);
  /** Menu Vecteurs (VecteursMenu) */
  const CHOIX_VECTEURS: [string, boolean, boolean][] = [
    ['Vitesse', true, false], ['Accélération', false, true], ['Vitesse et accélération', true, true], ['Pas de vecteurs', false, false],
  ];
  // ---- Animation (PanelAnimation de graphvar) ----
  type ModeAnim = 'aucune' | 'temps' | 'param';
  let menuAnim = $state(false);
  let anim = $state<ModeAnim>('aucune');
  /** Animation=f(temps) : indice de la mesure courante (NumeroAnim) */
  let animIndex = $state(0);
  let boucle = $state(false);
  /** Trace : les points déjà parcourus restent affichés */
  let traceAnim = $state(true);
  /** Lignes figées : la ligne entière est tracée, seuls les points sont animés */
  let lignesFigees = $state(false);
  /** Vitesse (NbreTickBar) : délai = (1 + 10 − vitesse) × 55 ms */
  let vitesseAnim = $state(7);
  let animTimer: ReturnType<typeof setTimeout> | null = null;
  let enLecture = $state(false);
  const PAS_PARAM = 50;
  interface ParamAnim { col: number; nom: string; unite: string; debut: number; fin: number; pos: number }
  let paramsAnim = $state<ParamAnim[]>([]);
  let paramCourant = $state(0);

  /** Constantes expérimentales de la page (NbreConstExp) : grandeurs animables */
  function constantesAnimables(): ParamAnim[] {
    const ws = ctx.ws;
    if (!ws || !app.doc) return [];
    const doc = app.doc;
    return ws.grandeurs
      .filter((g) => g.kind === 'constante' && !g.calculee && g.colExp >= 0)
      .slice(0, 6)
      .map((g) => {
        // de la valeur de la première page à celle de la dernière (setAnimManuelle)
        let debut = doc.pages[0]?.constValeurs[g.colExp] ?? NaN;
        let fin = doc.pages[doc.pages.length - 1]?.constValeurs[g.colExp] ?? NaN;
        if (!Number.isFinite(debut)) debut = 1;
        if (!Number.isFinite(fin)) fin = debut + 1;
        if (fin < debut) [debut, fin] = [fin, debut];
        if (fin === debut) fin = debut === 0 ? 1 : debut + Math.abs(debut);
        const v = doc.pages[ctx.page]?.constValeurs[g.colExp] ?? debut;
        const pos = Number.isFinite(v) ? Math.round(((v - debut) / (fin - debut)) * PAS_PARAM) : 0;
        return { col: g.colExp, nom: g.nom, unite: g.unite, debut, fin, pos: Math.max(0, Math.min(PAS_PARAM, pos)) };
      });
  }

  function choisirAnimation(m: ModeAnim) {
    menuAnim = false;
    arreterAnim();
    if (m === 'param') {
      paramsAnim = constantesAnimables();
      if (!paramsAnim.length) return void app.info('Animation=f(param) : la page n’a pas de paramètre expérimental', 'erreur');
      paramCourant = 0;
    }
    anim = m;
    if (m === 'temps') animIndex = 0;
  }

  const nMesures = $derived(ctx.ws?.pages[ctx.page]?.nmes ?? 0);
  const valeurParam = (q: ParamAnim) => q.debut + ((q.fin - q.debut) * q.pos) / PAS_PARAM;

  function appliquerParam(q: ParamAnim) {
    app.setConstante(ctx.page, q.col, valeurParam(q));
  }

  /** Pas suivant ou précédent (ParamSuivant / ParamPrecedent) ; faux en fin d'animation */
  function pasAnim(sens: 1 | -1): boolean {
    if (anim === 'temps') {
      const n = nMesures;
      let i = animIndex + sens;
      if (i < 0 || i > n - 1) {
        if (!boucle) return false;
        i = sens > 0 ? 0 : n - 1;
      }
      animIndex = i;
      return true;
    }
    const q = paramsAnim[paramCourant];
    if (!q) return false;
    let k = q.pos + sens;
    if (k < 0 || k > PAS_PARAM) {
      if (!boucle) return false;
      k = sens > 0 ? 0 : PAS_PARAM;
    }
    q.pos = k;
    appliquerParam(q);
    return true;
  }

  function allerAnim(fin: boolean) {
    arreterAnim();
    if (anim === 'temps') animIndex = fin ? Math.max(0, nMesures - 1) : 0;
    else {
      const q = paramsAnim[paramCourant];
      if (!q) return;
      q.pos = fin ? PAS_PARAM : 0;
      appliquerParam(q);
    }
  }

  /** Animation en continu (AvanceRapide / RetourRapide : repart du début ou de la fin) */
  function lancerAnim(sens: 1 | -1) {
    allerAnim(sens < 0);
    enLecture = true;
    const tic = () => {
      if (!enLecture) return;
      if (!pasAnim(sens)) return void (enLecture = false);
      animTimer = setTimeout(tic, (1 + 10 - vitesseAnim) * 55);
    };
    animTimer = setTimeout(tic, (1 + 10 - vitesseAnim) * 55);
  }

  function arreterAnim() {
    enLecture = false;
    if (animTimer) clearTimeout(animTimer);
    animTimer = null;
  }

  $effect(() => () => arreterAnim());

  /** Courbes affichées pendant l'animation temporelle : points jusqu'à la mesure courante */
  function courbesAnimees(cs: Courbe[]): Courbe[] {
    if (anim !== 'temps') return cs;
    const i = animIndex;
    const debut = traceAnim ? 0 : i;
    const out: Courbe[] = [];
    for (const k of cs) {
      const y = new Float64Array(k.y.length).fill(NaN);
      for (let j = debut; j <= i && j < y.length; j++) y[j] = k.y[j];
      if (lignesFigees && k.ligne) out.push({ ...k, points: false });
      out.push({ ...k, y, points: true, ligne: !lignesFigees && k.ligne, ux: undefined, uy: undefined });
    }
    return out;
  }

  /** Menu local du graphe (clic droit, MenuAxes) */
  let menuLocal = $state<{ x: number; y: number } | null>(null);
  /** Dialogue « Changement d'origine » (origineu.pas) */
  let origine = $state<{ x0: number } | null>(null);

  let canvas: HTMLCanvasElement | undefined = $state();
  let zone: HTMLDivElement | undefined = $state();
  let taille = $state({ w: 800, h: 500 });
  let repere: Repere | null = null;
  let curseur = $state<{ x: number; y: number } | null>(null);
  /** Dialogue « Coordonnées du graphe » */
  let coord = $state(false);
  /** borne en cours de déplacement : modèle, côté, abscisse écran */
  let glisse = $state<{ m: number; cote: 'debut' | 'fin'; px: number } | null>(null);

  const COULEURS_MODELE = ['#0000ff', '#ff0000', '#008000', '#800080', '#808000', '#008080'];
  /** CouleurPages (regutil.pas) : clGray, clBlue, clRed, clOlive, clNavy, clPurple, clTeal, clBlack, clMaroon, clFuchsia, clBlue, clGray, clAqua, clTeal */
  const COULEURS_PAGES = ['#808080', '#0000ff', '#ff0000', '#808000', '#000080', '#800080', '#008080', '#000000', '#800000', '#ff00ff', '#0000ff', '#808080', '#00ffff', '#008080'];

  // ---- Outils (menu « Outils » de graphvar.dfm) et échelle ----
  type Outil = 'standard' | 'texte' | 'ligne' | 'gomme' | 'reticule' | 'lissage' | 'donnees' | 'modele' | 'tangente' | 'origine' | 'loupe';
  const MENU_OUTILS: ([Outil, string] | null)[] = [
    ['standard', 'Standard'], ['texte', 'Texte'], ['ligne', 'Ligne'], ['gomme', 'Gomme(s)'], null,
    ['reticule', 'Réticule libre'], ['lissage', 'Réticule lissage'], ['donnees', 'Réticule données'], null,
    ['modele', 'Réticule modèle'], ['tangente', 'Tangente'], ['origine', 'Origine abscisse'],
  ];
  let outil = $state<Outil>('standard');
  let outilAvantLoupe: Outil = 'standard';
  let menuOutils = $state(false);
  interface Bornes { xmin: number; xmax: number; ymin: number; ymax: number }
  /** échelle imposée (loupe, manuelle) ; null = automatique */
  let vue = $state<Bornes | null>(null);
  let pileVues: (Bornes | null)[] = [];
  let bornesCourantes: Bornes = { xmin: 0, xmax: 1, ymin: 0, ymax: 1 };
  let manuel = $state<Record<keyof Bornes, string> | null>(null);
  interface Pointe { x: number; y: number; i?: number; nomY?: string; pente?: number }
  let reticules = $state<Pointe[]>([]);
  let tangentes = $state<(Required<Pick<Pointe, 'x' | 'y' | 'pente'>> & { nomY?: string })[]>([]);
  type Dessin = { k: 'texte'; x: number; y: number; texte: string } | { k: 'ligne'; x1: number; y1: number; x2: number; y2: number };
  let dessins = $state<Dessin[]>([]);
  /** position suivant la souris (réticules, tangente) */
  let fugitif = $state<Pointe | null>(null);
  /** rectangle de la loupe ou segment en cours (coordonnées écran) */
  let trace = $state<{ x0: number; y0: number; x1: number; y1: number } | null>(null);

  // Nouveau fichier : échelle automatique, outils effacés
  $effect(() => {
    app.doc;
    vue = null;
    pileVues = [];
    reticules = [];
    tangentes = [];
    dessins = [];
    anim = 'aucune';
    untrack(arreterAnim);
  });

  $effect(() => {
    app.version;
    app.doc;
    ctx.initialiserAxes();
  });

  interface Borne {
    m: number;
    debut: number;
    fin: number;
  }

  const donnees = $derived.by((): { courbes: Courbe[]; modeles: Courbe[]; bornes: Borne[]; nomX: string; nomY: string; nomsY?: { texte: string; couleur: string }[]; grille: boolean; logX?: boolean; logY?: boolean; opt?: OptionsGraphe | null } => {
    ctx.version;
    const ws = ctx.ws;
    const vide = { courbes: [], modeles: [], bornes: [], nomX: '', nomY: '', grille: false };
    if (!ws) return vide;
    if (residus) {
      const mod = ctx.modele;
      const m = mod?.definie ? mod.modeles[0] : undefined;
      const d = ws.pages[ctx.page];
      const gx = m && ws.byName(m.x.nom), gy = m && ws.byName(m.y.nom);
      const x = gx && d?.vars.get(gx.id), y = gy && d?.vars.get(gy.id);
      if (!m || !mod || !x || !y) return { ...vide, nomY: 'résidus' };
      const [d0, f0] = mod.bornes(ctx.page, 0);
      const r = new Float64Array(d.nmes).fill(NaN);
      for (let i = d0; i <= f0; i++) r[i] = y[i] - mod.evaluer(m, ctx.page, i);
      const u = gx!.unite ? `${m.x.nom}/${gx!.unite}` : m.x.nom;
      return {
        courbes: [{ x, y: r, couleur: '#000080', points: true, ligne: false, nomY: 'résidus' }],
        modeles: [], bornes: [], nomX: u, nomY: `${m.y.nom}−modèle${gy!.unite ? '/' + gy!.unite : ''}`, grille: false,
      };
    }
    const page = ctx.page;
    const nomX = ctx.axeX;
    const nomsY = ctx.axesY;
    const gx = ws.byName(nomX);
    const cfg = ctx.parametres ? (app.doc ? lireConfigGraphe(app.doc.fenetres, 'GRAPHE CONST') : []) : lireConfigGraphe(ws.doc.fenetres);
    const opt = ctx.parametres ? (app.doc ? lireOptionsGraphe(app.doc.fenetres, 'GRAPHE CONST') : null) : lireOptionsGraphe(ws.doc.fenetres);
    const out: Courbe[] = [];
    const modeles: Courbe[] = [];
    const bornes: Borne[] = [];
    const d = ws.pages[page];
    const x = gx && d ? d.vars.get(gx.id) : undefined;
    // Superposition des pages actives (option « Superposer les pages » : une couleur par page)
    const superpose = !ctx.parametres && ctx.superposePages && ws.pages.length > 1;
    const separees = !!opt && (opt.options & OG_SEPAREES) !== 0 && nomsY.length > 1;
    const pagesTracees = superpose ? ws.doc.pages.map((p, k) => (p.active || k === page ? k : -1)).filter((k) => k >= 0) : [page];
    if (x) {
      for (const pg of pagesTracees) {
        const dp = ws.pages[pg];
        const xp = dp?.vars.get(gx!.id);
        if (!xp) continue;
        nomsY.forEach((ny, k) => {
          const gy = ws.byName(ny);
          const y = gy ? dp.vars.get(gy.id) : undefined;
          if (!y) return;
          const c = cfg.find((c) => c.y === ny);
          // « Abscisse unique » décochée : chaque courbe garde son abscisse (même axe pour toutes)
          const gxc = c && c.x !== nomX ? ws.byName(c.x) : undefined;
          const xc = (gxc && dp.vars.get(gxc.id)) || xp;
          const couleursInit = ['#000', '#00f', '#f00', '#800080', '#008000', '#000080'];
          out.push({
            x: xc, y, nomY: ny,
            monde: c?.monde ?? MONDE_GAUCHE,
            bande: separees ? k : undefined,
            ux: ctx.afficheIncert ? ws.colonneIncertitude(pg, gxc ?? gx!) : undefined,
            uy: ctx.afficheIncert && gy ? ws.colonneIncertitude(pg, gy) : undefined,
            couleur: superpose && nomsY.length === 1 ? COULEURS_PAGES[(pg + 1) % COULEURS_PAGES.length] : c ? couleurDelphi(c.couleur) : couleursInit[k % couleursInit.length],
            // TRACE de Regressi : bit 0 = ligne, bit 1 = point
            points: c ? (c.trace & TRACE_POINT) !== 0 || !(c.trace & TRACE_LIGNE) : true,
            ligne: c ? (c.trace & TRACE_LIGNE) !== 0 : false,
            motif: c?.motif,
            taille: opt ? Math.max(2, opt.dimPoint + 1) : undefined,
            epaisseur: opt ? Math.max(1.2, opt.epaisseur) : undefined,
            lisse: c && c.ligne === 2 && (c.trace & TRACE_LIGNE) !== 0 ? lissage(xc, y, opt?.ordreLissage ?? 3) : undefined,
          });
        });
      }
      // Courbes des modèles : même axe que la grandeur modélisée
      const axeDe = (ny: string) => {
        const k = out.find((c) => c.nomY === ny);
        return { monde: k?.monde, bande: k?.bande };
      };
      const mod = ctx.modele;
      if (mod?.definie && ctx.voletModele) {
        const tous = [...mod.modeles.map((m) => ({ m, sup: false })), ...mod.superposes.map((m) => ({ m, sup: true }))];
        for (const pg of pagesTracees) {
        const d = ws.pages[pg];
        const x = d?.vars.get(gx!.id);
        if (!x) continue;
        const page = pg;
        tous.forEach(({ m, sup }, k) => {
          if (!nomsY.includes(m.y.nom)) return;
          const mi = sup ? -1 : mod.modeles.indexOf(m);
          let d0 = 0, f0 = d!.nmes - 1;
          if (mi >= 0) {
            [d0, f0] = mod.bornes(page, mi);
            if (page === ctx.page) bornes.push({ m: mi, debut: d0, fin: f0 });
          }
          const couleur = superpose ? COULEURS_PAGES[(pg + 1) % COULEURS_PAGES.length] : COULEURS_MODELE[k % COULEURS_MODELE.length];
          // équation différentielle : solution connue aux points de mesure seulement
          if (m.x.nom === nomX && m.ordre === 0) {
            let xmin = Infinity, xmax = -Infinity;
            for (let i = d0; i <= f0; i++) if (Number.isFinite(x[i])) { xmin = Math.min(xmin, x[i]); xmax = Math.max(xmax, x[i]); }
            if (!Number.isFinite(xmin)) return;
            const N = 400;
            const xs = new Float64Array(N + 1), ys = new Float64Array(N + 1);
            for (let j = 0; j <= N; j++) {
              xs[j] = xmin + ((xmax - xmin) * j) / N;
              ys[j] = mod.evaluer(m, page, d0, undefined, xs[j]);
            }
            modeles.push({ x: xs, y: ys, couleur, points: false, ligne: true, nomY: m.y.nom, ...axeDe(m.y.nom) });
          } else {
            const ys = new Float64Array(d!.nmes).fill(NaN);
            for (let i = d0; i <= f0; i++) ys[i] = mod.evaluer(m, page, i);
            modeles.push({ x, y: ys, couleur, points: false, ligne: true, nomY: m.y.nom, ...axeDe(m.y.nom) });
          }
        });
        }
      }
    }
    const etiquette = (nom: string) => {
      const g = ws.byName(nom);
      return g?.unite ? `${nom}/${g.unite}` : nom;
    };
    const nomsColores = nomsY.map((ny) => ({ texte: etiquette(ny), couleur: out.find((k) => k.nomY === ny)?.couleur ?? '#000' }));
    return { courbes: out, modeles, bornes, nomX: etiquette(nomX), nomY: nomsY.map(etiquette).join(' ; '), nomsY: superpose ? undefined : nomsColores, grille: !!opt && (opt.options & OG_GRILLE) !== 0, logX: opt?.gradX === GRAD_LOG, logY: opt?.gradY === GRAD_LOG, opt };
  });

  /** Identification des pages superposées (IdentifierPages) */
  const legendePages = $derived.by(() => {
    ctx.version;
    const ws = ctx.ws;
    if (residus || ctx.parametres || !app.identifierPages || !ctx.superposePages || !ws || ws.pages.length < 2 || ctx.axesY.length !== 1) return [];
    return ws.doc.pages
      .map((p, k) => ({ p, k }))
      .filter(({ p, k }) => p.active || k === ctx.page)
      .map(({ p, k }) => ({ couleur: COULEURS_PAGES[(k + 1) % COULEURS_PAGES.length], texte: `Page ${k + 1}${p.commentaire ? ' : ' + p.commentaire : ''}` }));
  });

  $effect(() => {
    if (!zone) return;
    const ro = new ResizeObserver(([e]) => {
      taille = { w: e.contentRect.width, h: e.contentRect.height };
    });
    ro.observe(zone);
    return () => ro.disconnect();
  });

  /** Vecteurs vitesse / accélération (menu Graphes) : trajectoire y(x) de la page courante, en fonction de la variable de contrôle */
  const fleches = $derived.by(() => {
    ctx.version;
    const ws = ctx.ws;
    if (!trajectoire || !ws || (!app.vecteurVitesse && !app.vecteurAcceleration)) return null;
    const gt = ws.variables[0], gx = ws.byName(ctx.axeX), gy = ws.byName(ctx.axesY[0]);
    const d = ws.pages[ctx.page];
    if (!gt || !gx || !gy || gx === gt || !d) return null;
    const t = d.vars.get(gt.id), x = d.vars.get(gx.id), y = d.vars.get(gy.id);
    if (!t || !x || !y) return null;
    return { x, y, ...vecteursCinematiques(t, x, y) };
  });

  /** Trajectoire y(x) : ni l'abscisse ni l'ordonnée n'est la variable de contrôle (bouton Vecteurs) */
  const trajectoire = $derived.by(() => {
    ctx.version;
    const ws = ctx.ws;
    if (residus || ctx.parametres || !ws || ctx.axesY.length !== 1) return false;
    const t = ws.variables[0]?.nom;
    return !!t && ctx.axeX !== t && ctx.axesY[0] !== t;
  });

  /** Incertitudes définies pour l'abscisse ou une ordonnée (IncertBtn.enabled := avecIncert) */
  const avecIncert = $derived.by(() => {
    ctx.version;
    const ws = ctx.ws;
    return !!ws && [ctx.axeX, ...ctx.axesY].some((n) => {
      const g = ws.byName(n);
      return !!g && !!ws.colonneIncertitude(ctx.page, g);
    });
  });

  /** Flèches de longueur proportionnelle, la plus grande valant 12 % du graphe */
  function dessinerFleches(g: CanvasRenderingContext2D, r: Repere, f: NonNullable<typeof fleches>) {
    const sx = r.versEcranX(1) - r.versEcranX(0), sy = r.versEcranY(1) - r.versEcranY(0);
    const L = 0.12 * Math.min(r.droite - r.gauche, r.bas - r.haut);
    const n = f.x.length;
    const pas = Math.max(1, Math.ceil(n / 40));
    g.save();
    g.lineWidth = 1.5;
    const serie = (u: Float64Array, v: Float64Array, couleur: string) => {
      let max = 0;
      for (let i = 0; i < n; i++) if (Number.isFinite(u[i]) && Number.isFinite(v[i])) max = Math.max(max, Math.hypot(u[i] * sx, v[i] * sy));
      if (!(max > 0)) return;
      const k = L / max;
      g.strokeStyle = couleur;
      for (let i = 0; i < n; i += pas) {
        if (![u[i], v[i], f.x[i], f.y[i]].every(Number.isFinite)) continue;
        const x0 = r.versEcranX(f.x[i]), y0 = r.versEcranY(f.y[i]);
        const x1 = x0 + u[i] * sx * k, y1 = y0 + v[i] * sy * k;
        if (Math.hypot(x1 - x0, y1 - y0) < 2) continue;
        const a = Math.atan2(y1 - y0, x1 - x0);
        g.beginPath();
        g.moveTo(x0, y0);
        g.lineTo(x1, y1);
        g.lineTo(x1 - 7 * Math.cos(a - 0.4), y1 - 7 * Math.sin(a - 0.4));
        g.moveTo(x1, y1);
        g.lineTo(x1 - 7 * Math.cos(a + 0.4), y1 - 7 * Math.sin(a + 0.4));
        g.stroke();
      }
    };
    if (app.vecteurVitesse) serie(f.vx, f.vy, '#008000');
    if (app.vecteurAcceleration) serie(f.ax, f.ay, '#c00000');
    g.font = '14px "Segoe UI", system-ui, sans-serif';
    g.textAlign = 'right';
    g.textBaseline = 'top';
    let yl = r.haut;
    if (app.vecteurVitesse) { g.fillStyle = '#008000'; g.fillText('→ vitesse', r.droite, yl); yl += 18; }
    if (app.vecteurAcceleration) { g.fillStyle = '#c00000'; g.fillText('→ accélération', r.droite, yl); }
    g.restore();
  }

  /** Ligne « Lissage » : B-spline des points définis (CalculBSpline) */
  function lissage(x: Float64Array, y: Float64Array, ordre: number) {
    const X: number[] = [], Y: number[] = [];
    for (let i = 0; i < x.length; i++) if (Number.isFinite(x[i]) && Number.isFinite(y[i])) { X.push(x[i]); Y.push(y[i]); }
    return bSpline(X, Y, ordre) ?? undefined;
  }

  /** Bornes d'un axe : « Zéro inclus » impose le zéro (Tmonde.Reset), sinon les valeurs extrêmes */
  function bornesAxe(valeurs: Float64Array[], log: boolean, zero: boolean | undefined): [number, number] {
    if (log) return bornesLog(valeurs);
    if (zero === undefined) return bornesAuto(valeurs, true);
    if (!zero) return bornesAuto(valeurs, false);
    const [a, b] = bornesAuto([...valeurs, new Float64Array([0])], false);
    // pas de marge sous le zéro quand toutes les valeurs sont positives (et inversement)
    return [a < 0 && valeurs.every((v) => v.every((z) => !(z < 0))) ? 0 : a, b > 0 && valeurs.every((v) => v.every((z) => !(z > 0))) ? 0 : b];
  }

  /** Même position du zéro sur deux axes (« Zéros Y identiques ») : on élargit l'axe où il est le plus bas */
  function alignerZeros(g: [number, number], d: [number, number]): [[number, number], [number, number]] {
    const f = (e: [number, number]) => (0 - e[0]) / (e[1] - e[0]);
    const fg = f(g), fd = f(d);
    if (!(fg >= 0 && fg <= 1 && fd >= 0 && fd <= 1) || Math.abs(fg - fd) < 1e-9) return [g, d];
    // x = fraction commune (la plus grande) : min = -x·max/(1-x)
    const x = Math.max(fg, fd);
    const ajuste = (e: [number, number]): [number, number] => (x < 1 ? [(-x * e[1]) / (1 - x), e[1]] : e);
    return fg < fd ? [ajuste(g), d] : [g, ajuste(d)];
  }

  /**
   * Répartition des courbes entre les axes (MONDE), courbes séparées, coordonnées polaires
   * et bornes automatiques de chaque axe (TgrapheReg.chercheMonde)
   */
  function axesSecondaires(c: typeof donnees) {
    const opt = residus || ctx.parametres ? null : (c.opt ?? null);
    const o = opt?.options ?? 0;
    let courbes = c.courbes, modeles = c.modeles;
    // Polaire : abscisse = angle, ordonnée = rayon ; tracé de (r cos θ, r sin θ) en repère orthonormé
    const polaire = (o & OG_POLAIRE) !== 0 && !c.logX && !c.logY;
    if (polaire) {
      const k = ctx.ws?.doc.angleEnDegre ? Math.PI / 180 : 1;
      const conv = (q: Courbe): Courbe => {
        const n = Math.min(q.x.length, q.y.length);
        const X = new Float64Array(n), Y = new Float64Array(n);
        for (let i = 0; i < n; i++) {
          X[i] = q.y[i] * Math.cos(q.x[i] * k);
          Y[i] = q.y[i] * Math.sin(q.x[i] * k);
        }
        return { ...q, x: X, y: Y, lisse: undefined, ux: undefined, uy: undefined, monde: MONDE_GAUCHE, bande: undefined };
      };
      courbes = courbes.map(conv);
      modeles = modeles.map(conv);
    }
    const de = (m: number) => courbes.filter((q) => (q.monde ?? MONDE_GAUCHE) === m && q.bande === undefined);
    const tous = (q: Courbe[]) => q.map((k) => k.y);
    const gauche = polaire ? courbes : de(MONDE_GAUCHE), droite = polaire ? [] : de(MONDE_DROITE), sans = polaire ? [] : de(MONDE_SANS);
    const zero = (z: boolean | undefined) => (opt ? z : undefined);
    const bx = bornesAxe(courbes.map((k) => k.x), !!c.logX, polaire ? true : zero(opt?.zeroX));
    let by = bornesAxe(tous(gauche.length ? gauche : courbes), !!c.logY, polaire ? true : zero(opt?.zeroY));
    let bd: [number, number] | null = droite.length ? bornesAxe(tous(droite), opt?.gradD === GRAD_LOG, zero(opt?.zeroD)) : null;
    // Échelles identiques : même étendue sur les axes de gauche et de droite (et toutes les bandes)
    if (bd && (o & OG_MEME_ECHELLE)) {
      by = bd = [Math.min(by[0], bd[0]), Math.max(by[1], bd[1])];
    }
    if (bd && (o & OG_MEME_ZERO) && !c.logY && opt?.gradD !== GRAD_LOG) [by, bd] = alignerZeros(by, bd);
    const nomDe = (q: Courbe[]) => q.filter((k, i) => q.findIndex((z) => z.nomY === k.nomY) === i).map((k) => ({ texte: etiquetteY(k.nomY), couleur: k.couleur }));
    // courbes séparées : une bande par ordonnée
    const separees = courbes.some((q) => q.bande !== undefined);
    let bandes: EchelleY[] | undefined;
    if (separees) {
      const n = Math.max(...courbes.map((q) => q.bande ?? 0)) + 1;
      const parBande = Array.from({ length: n }, (_, k) => courbes.filter((q) => q.bande === k));
      let bb = parBande.map((q) => bornesAxe(tous(q), !!c.logY, zero(opt?.zeroY)));
      if (o & OG_MEME_ECHELLE) {
        const tout: [number, number] = [Math.min(...bb.map((e) => e[0])), Math.max(...bb.map((e) => e[1]))];
        bb = bb.map(() => tout);
      }
      bandes = parBande.map((q, k) => ({ ymin: bb[k][0], ymax: bb[k][1], log: c.logY, nom: q[0] ? etiquetteY(q[0].nomY) : '', couleur: q[0]?.couleur }));
    }
    const nomsG = nomDe(gauche);
    return {
      courbes, modeles, polaire,
      bornes: { xmin: bx[0], xmax: bx[1], ymin: by[0], ymax: by[1] },
      nomY: polaire ? '' : nomsG.map((n) => n.texte).join(' ; ') || c.nomY,
      nomsY: polaire || !c.nomsY ? undefined : nomsG,
      droite: bd ? { ymin: bd[0], ymax: bd[1], log: opt?.gradD === GRAD_LOG, nomsY: nomDe(droite) } : undefined,
      sans: sans.length ? (() => { const e = bornesAxe(tous(sans), false, true); return { ymin: e[0], ymax: e[1] }; })() : undefined,
      bandes,
      zeroGradue: (o & OG_ZERO_GRADUE) !== 0 || polaire,
    };
  }

  function etiquetteY(nom: string) {
    const g = ctx.ws?.byName(nom);
    return g?.unite ? `${nom}/${g.unite}` : nom;
  }

  /** Option ORTHO de la section GRAPHE VAR (fichiers issus du pointage vidéo) */
  function orthonorme(): boolean {
    if (residus || ctx.parametres || !ctx.ws) return false;
    return (lireOptionsGraphe(ctx.ws.doc.fenetres).options & OG_ORTHONORME) !== 0;
  }

  $effect(() => {
    const c = donnees;
    const g = glisse;
    const fl = fleches;
    const { w, h } = taille;
    if (!canvas || w < 50 || h < 50) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const ax = axesSecondaires(c);
    let b: Bornes;
    if (vue) b = vue;
    else b = ax.bornes;
    const visibles = courbesAnimees(ax.courbes);
    const axes = () => ({ nomX: c.nomX, nomY: ax.nomY, nomsY: ax.nomsY, grille: c.grille, logX: c.logX, logY: c.logY, droite: ax.droite, sans: ax.sans, bandes: ax.bandes, zeroGradue: ax.zeroGradue, ...b });
    repere = dessiner(ctx, w, h, axes(), [...visibles, ...ax.modeles]);
    // Repère orthonormé (option ORTHO, données de pointage vidéo) : même échelle sur les deux axes
    if (!vue && !c.logX && !c.logY && (orthonorme() || ax.polaire)) {
      const r0 = repere;
      const kx = (b.xmax - b.xmin) / (r0.droite - r0.gauche), ky = (b.ymax - b.ymin) / (r0.bas - r0.haut);
      const k = Math.max(kx, ky);
      if (Number.isFinite(k) && k > 0) {
        const cx = (b.xmin + b.xmax) / 2, cy = (b.ymin + b.ymax) / 2;
        const dx = (k * (r0.droite - r0.gauche)) / 2, dy = (k * (r0.bas - r0.haut)) / 2;
        b = { xmin: cx - dx, xmax: cx + dx, ymin: cy - dy, ymax: cy + dy };
        repere = dessiner(ctx, w, h, axes(), [...visibles, ...ax.modeles]);
      }
    }
    bornesCourantes = b;
    const r = repere;
    // Bornes de la modélisation : traits pointillés et triangles (déplaçables)
    const X = c.courbes[0]?.x;
    if (X) {
      ctx.save();
      ctx.strokeStyle = '#000';
      ctx.fillStyle = '#000';
      ctx.setLineDash([4, 3]);
      const yMil = (r.haut + r.bas) / 2;
      for (const bo of c.bornes) {
        for (const cote of ['debut', 'fin'] as const) {
          const px = g && g.m === bo.m && g.cote === cote ? g.px : r.versEcranX(X[cote === 'debut' ? bo.debut : bo.fin]);
          if (!Number.isFinite(px)) continue;
          ctx.beginPath();
          ctx.moveTo(Math.round(px) + 0.5, r.haut);
          ctx.lineTo(Math.round(px) + 0.5, r.bas);
          ctx.stroke();
          ctx.beginPath();
          const s = cote === 'debut' ? 1 : -1;
          ctx.moveTo(px, yMil);
          ctx.lineTo(px - s * 12, yMil - 8);
          ctx.lineTo(px - s * 12, yMil + 8);
          ctx.closePath();
          ctx.fill();
        }
      }
      ctx.restore();
    }
    if (fl) dessinerFleches(ctx, r, fl);
    dessinerOutils(ctx, r, reticules, tangentes, dessins, fugitif, trace, outil);
    const titre = lignesTitreModele();
    if (titre.length) dessinerTitreModele(ctx, r, titre);
  });

  /** Lignes du cadre « Modèle en titre du graphe » (addModeleItemClick) : modèle puis paramètres de la page */
  function lignesTitreModele(): string[] {
    ctx.version;
    const m = ctx.modele;
    if (!app.modeleEnTitre || !ctx.voletModele || !m?.definie) return [];
    const lignes = ctx.texteModele.split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== '' && !l.startsWith("'"));
    for (const g of m.parametres) {
      const v = m.valeurParam(ctx.page, g);
      if (Number.isFinite(v)) lignes.push(g.nom + ' = ' + formatValeurEtUnite(v, g.unite));
    }
    return lignes;
  }

  function dessinerTitreModele(g: CanvasRenderingContext2D, r: Repere, lignes: string[]) {
    g.save();
    g.font = '14px "Segoe UI", system-ui, sans-serif';
    const h = 18;
    const w = Math.max(...lignes.map((l) => g.measureText(l).width)) + 14;
    const x0 = (r.gauche + r.droite) / 2 - w / 2, y0 = r.haut + 6;
    g.fillStyle = 'rgba(255,255,255,0.92)';
    g.fillRect(x0, y0, w, lignes.length * h + 8);
    g.strokeStyle = '#0000ff';
    g.lineWidth = 1;
    g.strokeRect(x0 + 0.5, y0 + 0.5, w, lignes.length * h + 8);
    g.fillStyle = '#0000ff';
    g.textAlign = 'left';
    g.textBaseline = 'top';
    lignes.forEach((l, k) => g.fillText(l, x0 + 7, y0 + 5 + k * h));
    g.restore();
  }

  /** Réticules, tangentes, dessins et tracés provisoires */
  function dessinerOutils(
    g: CanvasRenderingContext2D, r: Repere, ret: Pointe[], tg: typeof tangentes, ds: Dessin[],
    f: Pointe | null, t: typeof trace, o: Outil,
  ) {
    g.save();
    g.beginPath();
    g.rect(r.gauche - 10, r.haut - 10, r.droite - r.gauche + 20, r.bas - r.haut + 20);
    g.clip();
    g.font = '14px "Segoe UI", system-ui, sans-serif';
    const etiquette = (texte: string, x: number, y: number, couleur: string, align: CanvasTextAlign = 'left') => {
      g.textAlign = align;
      g.textBaseline = 'middle';
      const w = g.measureText(texte).width;
      const x0 = align === 'left' ? x : align === 'right' ? x - w : x - w / 2;
      g.fillStyle = 'rgba(255,255,255,0.85)';
      g.fillRect(x0 - 3, y - 9, w + 6, 18);
      g.fillStyle = couleur;
      g.fillText(texte, x, y);
    };
    // dessins
    g.strokeStyle = '#000';
    g.lineWidth = 1.5;
    for (const d of ds) {
      if (d.k === 'ligne') {
        g.beginPath();
        g.moveTo(r.versEcranX(d.x1), r.versEcranY(d.y1));
        g.lineTo(r.versEcranX(d.x2), r.versEcranY(d.y2));
        g.stroke();
      } else {
        g.fillStyle = '#000';
        g.textAlign = 'left';
        g.textBaseline = 'alphabetic';
        g.fillText(d.texte, r.versEcranX(d.x), r.versEcranY(d.y));
      }
    }
    // tangentes
    // ordonnée écran d'un point d'une courbe donnée (axe à droite, sans axe, bande…)
    const yE = (y: number, nomY?: string) => r.versEcranYc(y, nomY ? donnees.courbes.find((k) => k.nomY === nomY) : undefined);
    const tangente = (p: { x: number; y: number; pente: number; nomY?: string }, provisoire: boolean) => {
      const xa = r.versMondeX(r.gauche), xb = r.versMondeX(r.droite);
      g.strokeStyle = '#c00000';
      g.lineWidth = provisoire ? 1 : 1.5;
      g.setLineDash(provisoire ? [6, 4] : []);
      g.beginPath();
      g.moveTo(r.versEcranX(xa), yE(p.y + p.pente * (xa - p.x), p.nomY));
      g.lineTo(r.versEcranX(xb), yE(p.y + p.pente * (xb - p.x), p.nomY));
      g.stroke();
      g.setLineDash([]);
      g.fillStyle = '#c00000';
      g.beginPath();
      g.arc(r.versEcranX(p.x), yE(p.y, p.nomY), 3.5, 0, 2 * Math.PI);
      g.fill();
    };
    tg.forEach((p) => tangente(p, false));
    // réticules : lignes de rappel et valeurs sur les axes
    const reticule = (p: Pointe, couleur: string, provisoire: boolean) => {
      const px = r.versEcranX(p.x), py = Number.isFinite(p.y) ? yE(p.y, p.nomY) : NaN;
      g.strokeStyle = couleur;
      g.lineWidth = 1;
      g.setLineDash(provisoire ? [3, 3] : [6, 3]);
      g.beginPath();
      g.moveTo(px, r.bas);
      g.lineTo(px, r.haut);
      if (Number.isFinite(p.y)) {
        g.moveTo(r.gauche, py);
        g.lineTo(r.droite, py);
      }
      g.stroke();
      g.setLineDash([]);
      etiquette(formatNombre(p.x), px, r.bas - 10, couleur, 'center');
      if (Number.isFinite(p.y)) etiquette(formatNombre(p.y), r.gauche + 2, py - 11, couleur);
      if (p.i !== undefined) {
        g.strokeStyle = couleur;
        g.beginPath();
        g.arc(px, py, 6, 0, 2 * Math.PI);
        g.stroke();
      }
    };
    ret.forEach((p) => reticule(p, '#008000', false));
    if (ret.length === 2) {
      const [a, b] = ret;
      g.strokeStyle = '#008000';
      g.beginPath();
      g.moveTo(r.versEcranX(a.x), r.versEcranY(a.y));
      g.lineTo(r.versEcranX(b.x), r.versEcranY(b.y));
      g.stroke();
    }
    if (f) {
      if (o === 'tangente' && f.pente !== undefined && Number.isFinite(f.pente)) tangente({ x: f.x, y: f.y, pente: f.pente }, true);
      else reticule(f, '#0000c0', true);
    }
    // loupe ou segment en cours
    if (t) {
      g.strokeStyle = '#000';
      g.lineWidth = 1;
      g.setLineDash(o === 'loupe' ? [4, 3] : []);
      g.beginPath();
      if (o === 'loupe') g.rect(t.x0, t.y0, t.x1 - t.x0, t.y1 - t.y0);
      else {
        g.moveTo(t.x0, t.y0);
        g.lineTo(t.x1, t.y1);
      }
      g.stroke();
      g.setLineDash([]);
    }
    g.restore();
  }

  /** Point visé selon l'outil : libre, donnée la plus proche, modèle */
  function cible(px: number, py: number): Pointe | null {
    const r = repere;
    if (!r) return null;
    if (outil === 'donnees' || outil === 'tangente') {
      const p = pointProche(donnees.courbes, r, px, py);
      if (!p) return null;
      const c = donnees.courbes[p.k];
      return { x: c.x[p.i], y: c.y[p.i], i: p.i, nomY: c.nomY, pente: outil === 'tangente' ? penteLocale(c.x, c.y, p.i) : undefined };
    }
    if (outil === 'lissage') {
      // point de la courbe tracée le plus proche (PointProcheNew) : interpolé entre deux mesures
      let best: Pointe | null = null;
      let dmin = Infinity;
      for (const c of donnees.courbes) {
        for (let i = 0; i + 1 < Math.min(c.x.length, c.y.length); i++) {
          if (![c.x[i], c.y[i], c.x[i + 1], c.y[i + 1]].every(Number.isFinite)) continue;
          const ax = r.versEcranX(c.x[i]), ay = r.versEcranYc(c.y[i], c), bx = r.versEcranX(c.x[i + 1]), by = r.versEcranYc(c.y[i + 1], c);
          const l = (bx - ax) ** 2 + (by - ay) ** 2;
          const t = l ? Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / l)) : 0;
          const d = (ax + t * (bx - ax) - px) ** 2 + (ay + t * (by - ay) - py) ** 2;
          if (d < dmin) {
            dmin = d;
            best = { x: c.x[i] + t * (c.x[i + 1] - c.x[i]), y: c.y[i] + t * (c.y[i + 1] - c.y[i]), nomY: c.nomY };
          }
        }
      }
      return best;
    }
    if (outil === 'origine') return { x: r.versMondeX(px), y: NaN };
    if (outil === 'modele') {
      const m = donnees.modeles[0];
      if (!m) return null;
      const x = r.versMondeX(px);
      const y = interpole(m.x, m.y, x);
      return Number.isFinite(y) ? { x, y, nomY: m.nomY } : null;
    }
    return { x: r.versMondeX(px), y: r.versMondeY(py) };
  }

  /** Texte d'information de l'outil courant (CurseurGrid de Regressi) */
  const infos = $derived.by((): string[] => {
    const ws = ctx.ws;
    const nx = ctx.axeX;
    const f = fugitif;
    const lignes: string[] = [];
    const unite = (nom: string | undefined) => (nom ? ws?.byName(nom)?.unite ?? '' : '');
    const v = (x: number, nom: string | undefined) => `${formatNombre(x)}${unite(nom) ? ' ' + unite(nom) : ''}`;
    if (f) {
      const ny = f.nomY ?? ctx.axesY[0];
      if (f.i !== undefined) lignes.push(`n° ${f.i + 1}`);
      lignes.push(`${nx} = ${v(f.x, nx)}`, `${ny} = ${v(f.y, ny)}`);
      if (f.pente !== undefined) lignes.push(`pente = ${formatNombre(f.pente)} ${unitePente(unite(ny), unite(nx))}`);
    }
    if (reticules.length === 2) {
      const [a, b] = reticules;
      const ny = a.nomY ?? ctx.axesY[0];
      lignes.push(`Δ${nx} = ${v(b.x - a.x, nx)}`, `Δ${ny} = ${v(b.y - a.y, ny)}`);
    } else if (reticules.length === 1 && f) {
      const a = reticules[0];
      const ny = a.nomY ?? ctx.axesY[0];
      lignes.push(`Δ${nx} = ${v(f.x - a.x, nx)}`, `Δ${ny} = ${v(f.y - a.y, ny)}`);
    }
    if (!f && tangentes.length) {
      const t = tangentes[tangentes.length - 1];
      const ny = ctx.axesY[0];
      lignes.push(`Tangente en ${nx} = ${v(t.x, nx)}`, `pente = ${formatNombre(t.pente)} ${unitePente(unite(ny), unite(nx))}`);
    }
    return lignes;
  });

  function choisirOutil(o: Outil) {
    outil = o;
    fugitif = null;
    menuOutils = false;
  }

  function appliquerManuel() {
    const m = manuel;
    if (!m) return;
    const v = { xmin: lireNombre(m.xmin), xmax: lireNombre(m.xmax), ymin: lireNombre(m.ymin), ymax: lireNombre(m.ymax) };
    if (!Object.values(v).every(Number.isFinite) || v.xmin >= v.xmax || v.ymin >= v.ymax) {
      app.info('Bornes incorrectes : il faut mini < maxi', 'erreur');
      return;
    }
    pileVues.push(vue);
    vue = v;
    manuel = null;
  }

  function ouvrirManuel() {
    const b = bornesCourantes;
    const f = (x: number) => String(Number(x.toPrecision(4))).replace('.', ',');
    manuel = { xmin: f(b.xmin), xmax: f(b.xmax), ymin: f(b.ymin), ymax: f(b.ymax) };
  }

  function touche(e: KeyboardEvent) {
    // F9 : panneau de modélisation ; Alt+C : coordonnées (raccourcis de Regressi)
    if (!secondaire && !residus && canvas?.offsetParent) {
      if (e.key === 'F9') {
        e.preventDefault();
        ctx.voletModele = !ctx.voletModele;
        return;
      }
      if (e.altKey && (e.key === 'c' || e.key === 'C')) {
        e.preventDefault();
        coord = true;
        return;
      }
    }
    if (e.key === 'Escape') {
      // Fin réticule (ESC)
      if (outil !== 'standard' || reticules.length) {
        reticules = [];
        choisirOutil('standard');
      }
      trace = null;
      menuOutils = false;
      menuVecteurs = false;
      menuLocal = null;
      menuAnim = false;
      arreterAnim();
    }
  }

  function positionSouris(e: MouseEvent) {
    const r = canvas!.getBoundingClientRect();
    return { px: e.clientX - r.left, py: e.clientY - r.top };
  }

  const CURSEURS: Record<Outil, string> = {
    standard: 'crosshair', texte: 'text', ligne: 'crosshair', gomme: 'pointer', reticule: 'none',
    donnees: 'none', modele: 'none', tangente: 'none', loupe: 'zoom-in', lissage: 'none', origine: 'col-resize',
  };

  function bouge(e: MouseEvent) {
    if (!repere || !canvas) return;
    const { px, py } = positionSouris(e);
    if (glisse) {
      glisse = { ...glisse, px };
      return;
    }
    if (trace) {
      trace = { ...trace, x1: px, y1: py };
      return;
    }
    canvas.style.cursor = outil === 'standard' && bornePres(px) ? 'ew-resize' : CURSEURS[outil];
    if (px < repere.gauche || px > repere.droite || py < repere.haut || py > repere.bas) {
      curseur = null;
      fugitif = null;
      return;
    }
    curseur = { x: repere.versMondeX(px), y: repere.versMondeY(py) };
    fugitif = outil === 'reticule' || outil === 'lissage' || outil === 'donnees' || outil === 'modele' || outil === 'tangente' || outil === 'origine' ? cible(px, py) : null;
  }

  /** Gomme : efface le dessin, la tangente ou le réticule le plus proche */
  function gommer(px: number, py: number) {
    const r = repere!;
    const d2 = (x: number, y: number) => (r.versEcranX(x) - px) ** 2 + (r.versEcranY(y) - py) ** 2;
    const distSeg = (x1: number, y1: number, x2: number, y2: number) => {
      const ax = r.versEcranX(x1), ay = r.versEcranY(y1), bx = r.versEcranX(x2), by = r.versEcranY(y2);
      const l = (bx - ax) ** 2 + (by - ay) ** 2;
      const t = l ? Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / l)) : 0;
      return (ax + t * (bx - ax) - px) ** 2 + (ay + t * (by - ay) - py) ** 2;
    };
    const candidats: { d: number; ote: () => void }[] = [
      ...dessins.map((d, k) => ({
        d: d.k === 'ligne' ? distSeg(d.x1, d.y1, d.x2, d.y2) : d2(d.x, d.y),
        ote: () => (dessins = dessins.filter((_, j) => j !== k)),
      })),
      ...tangentes.map((t, k) => ({ d: d2(t.x, t.y), ote: () => (tangentes = tangentes.filter((_, j) => j !== k)) })),
      ...reticules.map((t, k) => ({ d: d2(t.x, t.y), ote: () => (reticules = reticules.filter((_, j) => j !== k)) })),
    ];
    candidats.sort((a, b) => a.d - b.d);
    if (candidats[0] && candidats[0].d < 15 * 15) candidats[0].ote();
  }

  function bornePres(px: number) {
    const X = donnees.courbes[0]?.x;
    if (!X || !repere) return null;
    for (const b of donnees.bornes) {
      for (const cote of ['debut', 'fin'] as const) {
        const bx = repere.versEcranX(X[cote === 'debut' ? b.debut : b.fin]);
        if (Math.abs(bx - px) <= (doigt ? 24 : 13)) return { m: b.m, cote, px: bx };
      }
    }
    return null;
  }

  function appuie(e: MouseEvent) {
    if (!repere || e.button !== 0) return;
    const { px, py } = positionSouris(e);
    const r = repere;
    switch (outil) {
      case 'standard': {
        const b = bornePres(px);
        if (b) {
          glisse = b;
          e.preventDefault();
        }
        return;
      }
      case 'loupe':
      case 'ligne':
        trace = { x0: px, y0: py, x1: px, y1: py };
        e.preventDefault();
        return;
      case 'reticule':
      case 'lissage':
      case 'donnees':
      case 'modele': {
        const t = cible(px, py);
        if (t) reticules = reticules.length >= 2 ? [t] : [...reticules, t];
        return;
      }
      case 'tangente': {
        const t = cible(px, py);
        if (t && t.pente !== undefined && Number.isFinite(t.pente)) tangentes = [...tangentes, { x: t.x, y: t.y, pente: t.pente, nomY: t.nomY }];
        return;
      }
      case 'texte': {
        const x = r.versMondeX(px), y = r.versMondeY(py);
        void saisir('Texte à placer sur le graphe :').then((s) => {
          if (s && s.trim()) dessins = [...dessins, { k: 'texte', x, y, texte: s.trim() }];
        });
        return;
      }
      case 'gomme':
        gommer(px, py);
        return;
      case 'origine': {
        const x0 = r.versMondeX(px);
        choisirOutil('standard');
        origine = { x0 };
        return;
      }
    }
  }

  function relache() {
    const t = trace;
    if (t && repere) {
      trace = null;
      const r = repere;
      if (outil === 'loupe') {
        if (Math.abs(t.x1 - t.x0) > 5 && Math.abs(t.y1 - t.y0) > 5) {
          pileVues.push(vue);
          const xa = r.versMondeX(t.x0), xb = r.versMondeX(t.x1), ya = r.versMondeY(t.y0), yb = r.versMondeY(t.y1);
          vue = { xmin: Math.min(xa, xb), xmax: Math.max(xa, xb), ymin: Math.min(ya, yb), ymax: Math.max(ya, yb) };
        }
        outil = outilAvantLoupe;
      } else if (Math.hypot(t.x1 - t.x0, t.y1 - t.y0) > 3) {
        dessins = [...dessins, { k: 'ligne', x1: r.versMondeX(t.x0), y1: r.versMondeY(t.y0), x2: r.versMondeX(t.x1), y2: r.versMondeY(t.y1) }];
      }
      return;
    }
    const g = glisse;
    glisse = null;
    const mod = ctx.modele;
    const X = donnees.courbes[0]?.x;
    if (!g || !mod || !X || !repere) return;
    const xv = repere.versMondeX(g.px);
    let best = -1, dist = Infinity;
    for (let i = 0; i < X.length; i++) {
      const dd = Math.abs(X[i] - xv);
      if (Number.isFinite(dd) && dd < dist) {
        dist = dd;
        best = i;
      }
    }
    if (best < 0) return;
    const [d0, f0] = mod.bornes(ctx.page, g.m);
    if (g.cote === 'debut') mod.setBornes(ctx.page, g.m, best, f0);
    else mod.setBornes(ctx.page, g.m, d0, best);
    ctx.lancerModele(ctx.calculModele?.ajuste ?? true);
  }

  function basculerY(nom: string) {
    if (nom === ctx.axeX) return;
    ctx.axesY = ctx.axesY.includes(nom) ? ctx.axesY.filter((n) => n !== nom) : [...ctx.axesY, nom];
  }

  /** Clic droit sur une grandeur de la barre (LabelToolBar « clic droit -> à droite ») : ordonnée sur l'axe de droite */
  function basculerDroite(e: MouseEvent, nom: string) {
    e.preventDefault();
    const ws = ctx.ws;
    if (!ws || nom === ctx.axeX || ctx.parametres) return;
    const fen = ws.doc.fenetres;
    const cfg = lireConfigGraphe(fen);
    const opt = lireOptionsGraphe(fen);
    const axesY = ctx.axesY.includes(nom) ? ctx.axesY : [...ctx.axesY, nom];
    // couleurs TColor (BGR) du dialogue Coordonnées ; une nouvelle courbe prend la première libre
    const couleurs = [0x000000, 0xff0000, 0x0000ff, 0x800080, 0x008000, 0x800000];
    const prises = new Set<number>();
    const courbes = axesY.map((y) => {
      const c = cfg.find((k) => k.y === y);
      if (c) { prises.add(c.couleur); return c; }
      const couleur = couleurs.find((v) => !prises.has(v) && !cfg.some((k) => k.couleur === v)) ?? 0;
      prises.add(couleur);
      return { x: ctx.axeX, y, couleur, ligne: 0, trace: TRACE_POINT, motif: 0, monde: MONDE_GAUCHE };
    });
    const c = courbes.find((k) => k.y === nom)!;
    const deja = ctx.axesY.includes(nom) && c.monde === MONDE_DROITE;
    c.monde = deja ? MONDE_GAUCHE : MONDE_DROITE;
    ecrireConfigGraphe(fen, courbes, opt);
    ctx.axesY = axesY;
    app.modifie = true;
    ctx.rafraichir();
  }

  /** Ordonnées placées sur l'axe de droite (soulignées dans la barre) */
  const aDroite = $derived.by(() => {
    ctx.version;
    app.version;
    const ws = ctx.ws;
    if (!ws || ctx.parametres) return new Set<string>();
    return new Set(lireConfigGraphe(ws.doc.fenetres).filter((c) => c.monde === MONDE_DROITE).map((c) => c.y));
  });

  function copierGraphe() {
    canvas?.toBlob((b) => {
      if (!b) return;
      if (navigator.clipboard && 'ClipboardItem' in window) {
        navigator.clipboard.write([new ClipboardItem({ 'image/png': b })]).then(
          () => app.info('Graphe copié dans le presse-papiers'),
          () => enregistrerGraphe(),
        );
      } else enregistrerGraphe();
    });
  }

  /** Enregistrer graphe : image PNG */
  function enregistrerGraphe() {
    canvas?.toBlob((b) => {
      if (!b) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(b);
      a.download = (app.nomFichier || 'graphe').replace(/\.[^.]*$/, '') + '-graphe.png';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }, 'image/png');
  }

  /** Imprimer graphe : l'image seule dans une fenêtre d'impression */
  function imprimerGraphe() {
    if (!canvas) return;
    const w = window.open('', '_blank');
    if (!w) return void app.info('Fenêtre d’impression bloquée par le navigateur', 'erreur');
    const img = w.document.createElement('img');
    img.src = canvas.toDataURL('image/png');
    img.style.width = '100%';
    w.document.title = app.titre;
    w.document.body.style.margin = '0';
    w.document.body.append(img);
    img.onload = () => {
      w.focus();
      w.print();
    };
  }

  /** Écran tactile : poignées plus larges */
  const doigt = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
  let appuiLong: ReturnType<typeof setTimeout> | null = null;

  /** Appui long au doigt : menu local (équivalent du clic droit) */
  function toucheDebut(e: TouchEvent) {
    if (residus || e.touches.length !== 1) return;
    const t = e.touches[0];
    const x = t.clientX, y = t.clientY;
    appuiLong = setTimeout(() => {
      const r = zone!.getBoundingClientRect();
      menuLocal = { x: x - r.left, y: y - r.top };
    }, 600);
  }
  function toucheFin() {
    if (appuiLong) clearTimeout(appuiLong);
    appuiLong = null;
  }

  function ouvrirMenuLocal(e: MouseEvent) {
    e.preventDefault();
    const r = zone!.getBoundingClientRect();
    menuLocal = { x: e.clientX - r.left, y: e.clientY - r.top };
  }
</script>

<svelte:window onmouseup={relache} onkeydown={touche} onclick={(e) => { if (menuLocal && !(e.target as HTMLElement).closest('.menu-local')) menuLocal = null; }} />

<div class="fenetre">
  <div class="graphe-corps">
    {#if ctx.voletModele && !secondaire}
      <ModelePanel {ctx} />
    {/if}
    {#if !secondaire}
    <div
      class="bandeau-modele"
      class:ferme={!ctx.voletModele}
      role="button"
      tabindex="0"
      aria-expanded={ctx.voletModele}
      title={ctx.voletModele ? 'Fermer la modélisation' : 'Ouvrir la modélisation (F9)'}
      onclick={() => (ctx.voletModele = !ctx.voletModele)}
      onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); ctx.voletModele = !ctx.voletModele; } }}
    >
      <span>{ctx.voletModele ? 'Modélisation ◂' : 'Ouvrir la modélisation ▸'}</span>
    </div>
    {/if}
    <div class="graphe-droite">
      {#if residus}
      <div class="titre-residus">Résidus : écarts entre les mesures et le modèle</div>
      {:else}
      <div class="boutons compacts">
        <span class="menu-outils">
          <button class="bouton" class:actif={outil !== 'standard' || menuOutils} title="Outils graphiques : réticules, tangente, texte…" onclick={() => (menuOutils = !menuOutils)}>{@html ICONES.outils}Outils</button>
          {#if menuOutils}
            <div class="liste-outils" role="menu">
              {#each MENU_OUTILS as item}
                {#if item}
                  <button role="menuitemradio" aria-checked={outil === item[0]} class:coche={outil === item[0]} onclick={() => choisirOutil(item[0])}>{item[1]}</button>
                {:else}<hr />{/if}
              {/each}
              <hr />
              <button onclick={() => { tangentes = []; menuOutils = false; }} disabled={!tangentes.length}>RàZ tangentes</button>
              <button onclick={() => { dessins = []; menuOutils = false; }} disabled={!dessins.length}>Effacer les dessins</button>
              <button onclick={() => { reticules = []; choisirOutil('standard'); }}>Fin réticule (ESC)</button>
            </div>
          {/if}
        </span>
        {#if !secondaire}<button class="bouton" class:actif={ctx.voletModele} title="Modélisation (F9)" onclick={() => (ctx.voletModele = !ctx.voletModele)}>{@html ICONES.modele}Modél.</button>{/if}
        <button class="bouton" class:actif={coord} title="Coordonnées du graphe (Alt+C)" onclick={() => (coord = true)}>{@html ICONES.coord}Coord.</button>
        <button class="bouton" class:actif={ctx.afficheIncert && avecIncert} disabled={!avecIncert}
          title={avecIncert ? 'Tracé des incertitudes' : 'Pas d’incertitudes définies pour ces grandeurs'}
          onclick={() => (ctx.afficheIncert = !ctx.afficheIncert)}>{@html ICONES.incert}Incert.</button>
        <span class="sep"></span>
        <button class="bouton" title="Échelle automatique" onclick={() => { vue = null; pileVues = []; ctx.rafraichir(); }}>{@html ICONES.auto}Auto</button>
        <button class="bouton" class:actif={outil === 'loupe'} title="Loupe : tracer le rectangle à agrandir" onclick={() => { if (outil !== 'loupe') outilAvantLoupe = outil; outil = 'loupe'; fugitif = null; }}>{@html ICONES.loupe}Loupe</button>
        <button class="bouton" title="Revenir à l'échelle précédente" disabled={!vue} onclick={() => (vue = pileVues.length ? pileVues.pop()! : null)}>{@html ICONES.zoomar}Zoom ar.</button>
        <button class="bouton" class:actif={!!manuel} title="Échelle manuelle" onclick={() => (manuel ? (manuel = null) : ouvrirManuel())}>{@html ICONES.manuel}Manuel</button>
        <span class="sep"></span>
        {#if !secondaire && !ctx.parametres}
          <span class="menu-outils">
            <button class="bouton" class:actif={menuGraphes || app.nGraphes !== 'un' || app.residus} title="Nombre de graphes" onclick={() => (menuGraphes = !menuGraphes)}>{@html ICONES.graphes}Graphes</button>
            {#if menuGraphes}
              <div class="liste-outils" role="menu">
                <button role="menuitemradio" aria-checked={app.nGraphes === 'un'} class:coche={app.nGraphes === 'un'} onclick={() => { app.nGraphes = 'un'; menuGraphes = false; }}>1 graphe</button>
                <button role="menuitemradio" aria-checked={app.nGraphes === 'cote'} class:coche={app.nGraphes === 'cote'} onclick={() => { app.nGraphes = 'cote'; menuGraphes = false; }}>2ième graphe à côté</button>
                <button role="menuitemradio" aria-checked={app.nGraphes === 'dessous'} class:coche={app.nGraphes === 'dessous'} onclick={() => { app.nGraphes = 'dessous'; menuGraphes = false; }}>2ième graphe en-dessous</button>
                <hr />
                <button class:coche={app.residus} onclick={() => {
                  if (!app.residus && !ctx.modele?.definie) app.info('Les résidus demandent un modèle (Modél.)', 'erreur');
                  else app.residus = !app.residus;
                  menuGraphes = false;
                }}>Résidus</button>
                <button class:coche={app.identifierPages} disabled={!ctx.superposePages} title="Légende des pages superposées" onclick={() => { app.identifierPages = !app.identifierPages; menuGraphes = false; }}>Identifier pages</button>
              </div>
            {/if}
          </span>
          <span class="menu-outils">
            <button class="bouton" class:actif={menuAnim || anim !== 'aucune'} title="Animation" onclick={() => (menuAnim = !menuAnim)}>{@html ICONES.animation}Animation</button>
            {#if menuAnim}
              <div class="liste-outils" role="menu">
                <button role="menuitemradio" aria-checked={anim === 'aucune'} class:coche={anim === 'aucune'} onclick={() => choisirAnimation('aucune')}>Pas d'animation</button>
                <button role="menuitemradio" aria-checked={anim === 'temps'} class:coche={anim === 'temps'} onclick={() => choisirAnimation('temps')}>Animation=f({ctx.ws?.variables[0]?.nom ?? 't'})</button>
                <button role="menuitemradio" aria-checked={anim === 'param'} class:coche={anim === 'param'} onclick={() => choisirAnimation('param')}>Animation=f(param)</button>
              </div>
            {/if}
          </span>
          {#if trajectoire}
            <span class="menu-outils">
              <button class="bouton" class:actif={menuVecteurs || app.vecteurVitesse || app.vecteurAcceleration} title="Vecteurs : tracé des vecteurs vitesse et accélération" onclick={() => (menuVecteurs = !menuVecteurs)}>{@html ICONES.vecteurs}Vecteurs</button>
              {#if menuVecteurs}
                <div class="liste-outils" role="menu">
                  {#each CHOIX_VECTEURS as [nom, v, a]}
                    <button role="menuitemradio" aria-checked={app.vecteurVitesse === v && app.vecteurAcceleration === a} class:coche={app.vecteurVitesse === v && app.vecteurAcceleration === a}
                      onclick={() => { app.vecteurVitesse = v; app.vecteurAcceleration = a; menuVecteurs = false; }}>{nom}</button>
                  {/each}
                </div>
              {/if}
            </span>
          {/if}
        {/if}
        <button class="bouton" title="Copier le graphe dans le presse-papiers" onclick={copierGraphe}>{@html ICONES.copiergr}Copier gr.</button>
      </div>
      {/if}
      {#if !residus}
      <div class="choix-axes">
        {#each ctx.ws?.variables ?? [] as g}
          <button class:y={ctx.axesY.includes(g.nom)} class:droite={ctx.axesY.includes(g.nom) && aDroite.has(g.nom)} onclick={() => basculerY(g.nom)} oncontextmenu={(e) => basculerDroite(e, g.nom)} title={g.nom === ctx.axeX ? 'Abscisse' : ctx.axesY.includes(g.nom) && aDroite.has(g.nom) ? 'Ordonnée sur l’axe de droite (clic droit : à gauche)' : 'Clic : ordonnée ; clic droit : ordonnée sur l’axe de droite'}>{g.nom}{ctx.axesY.includes(g.nom) && aDroite.has(g.nom) ? ' ▸' : ''}</button>
        {/each}
        {#if !secondaire}<span class="aide aide-axes">Cliquer pour définir l'ordonnée ; clic droit → à droite ; « Coord. » pour l'abscisse</span>{/if}
        {#if !ctx.parametres && (ctx.ws?.pages.length ?? 0) > 1}
          <label class="superpose" title="Trace toutes les pages actives (Pages > Sélectionner), une couleur par page">
            <input type="checkbox" checked={ctx.superposePages} onchange={(e) => (ctx.superposePages = e.currentTarget.checked)} /> Superposer les pages
          </label>
        {/if}
      </div>
      {/if}
      {#if anim !== 'aucune' && !secondaire && !residus}
        {@const t0 = ctx.ws?.variables[0]}
        {@const tv = t0 ? ctx.ws?.pages[ctx.page]?.vars.get(t0.id)?.[animIndex] : undefined}
        <div class="panneau-anim">
          <div class="commandes-anim">
            <button title="Premier graphe" aria-label="Début" onclick={() => allerAnim(false)}>⏮</button>
            <button title="Animation en décroissant" aria-label="Animation arrière" onclick={() => lancerAnim(-1)}>⏪</button>
            <button title="Graphe précédent" aria-label="Précédent" onclick={() => { arreterAnim(); pasAnim(-1); }}>◀</button>
            <button title="Stop : arrêt de l'animation" aria-label="Stop" class:actif={!enLecture} onclick={arreterAnim}>■</button>
            <button title="Graphe suivant" aria-label="Suivant" onclick={() => { arreterAnim(); pasAnim(1); }}>▶</button>
            <button title="Animation en croissant" aria-label="Animation" class:actif={enLecture} onclick={() => lancerAnim(1)}>⏩</button>
            <button title="Dernier graphe" aria-label="Fin" onclick={() => allerAnim(true)}>⏭</button>
          </div>
          {#if anim === 'temps'}
            <input class="glissiere" type="range" min="0" max={Math.max(0, nMesures - 1)} value={animIndex} oninput={(e) => { arreterAnim(); animIndex = Number(e.currentTarget.value); }} />
            <span class="temps-anim">{t0?.nom ?? 't'} = {tv !== undefined ? formatNombre(tv) : '?'} {t0?.unite ?? ''}</span>
            <label title="Les points déjà parcourus restent affichés"><input type="checkbox" bind:checked={traceAnim} /> Trace</label>
            <label title="Animation des points, les lignes ne sont pas animées"><input type="checkbox" bind:checked={lignesFigees} /> Lignes figées</label>
          {:else}
            {#each paramsAnim as q, i}
              <div class="param-anim" class:courant={i === paramCourant} role="button" tabindex="0" onclick={() => (paramCourant = i)} onkeydown={() => {}}>
                <span>{q.nom} = {formatNombre(valeurParam(q))} {q.unite} [{formatNombre(q.debut)} ; {formatNombre(q.fin)}]</span>
                <input type="range" min="0" max={PAS_PARAM} value={q.pos} oninput={(e) => { arreterAnim(); paramCourant = i; q.pos = Number(e.currentTarget.value); appliquerParam(q); }} />
              </div>
            {/each}
          {/if}
          <label title="Animation en continu"><input type="checkbox" bind:checked={boucle} /> Bouclage</label>
          <label class="vitesse" title="Vitesse de l'animation">Vitesse <input type="range" min="0" max="10" bind:value={vitesseAnim} /></label>
        </div>
      {/if}
      <div class="zone-graphes" class:dessous={app.nGraphes === 'dessous'}>
      <div class="graphe-canvas" bind:this={zone}>
        <canvas bind:this={canvas} onmousemove={bouge} onmousedown={appuie} oncontextmenu={residus ? undefined : ouvrirMenuLocal} ontouchstart={toucheDebut} ontouchend={toucheFin} ontouchmove={toucheFin} onmouseleave={() => { curseur = null; fugitif = null; }}></canvas>
        {#if menuLocal}
          <div class="liste-outils menu-local" role="menu" style:left="{menuLocal.x}px" style:top="{menuLocal.y}px">
            <button onclick={() => { menuLocal = null; coord = true; }}>Coordonnées</button>
            {#if !secondaire}<button class:coche={ctx.voletModele} onclick={() => { menuLocal = null; ctx.voletModele = !ctx.voletModele; }}>Modélisation</button>{/if}
            <button class:coche={ctx.afficheIncert && avecIncert} disabled={!avecIncert} onclick={() => { menuLocal = null; ctx.afficheIncert = !ctx.afficheIncert; }}>Tracé des incertitudes</button>
            <hr />
            <button onclick={() => { menuLocal = null; copierGraphe(); }}>Copier graphe</button>
            <button onclick={() => { menuLocal = null; enregistrerGraphe(); }}>Enregistrer graphe</button>
            <button onclick={() => { menuLocal = null; imprimerGraphe(); }}>Imprimer graphe</button>
          </div>
        {/if}
        {#if legendePages.length}
          <div class="legende-pages">
            {#each legendePages as l}<div style:color={l.couleur}>{l.texte}</div>{/each}
          </div>
        {/if}
        {#if infos.length}
          <div class="infos-outil">{#each infos as l}<div>{l}</div>{/each}</div>
        {/if}
        {#if outil !== 'standard'}
          <div class="aide-outil">
            {#if outil === 'loupe'}Tracer le rectangle à agrandir
            {:else if outil === 'tangente'}Cliquer pour tracer la tangente au point le plus proche
            {:else if outil === 'texte'}Cliquer pour placer un texte
            {:else if outil === 'ligne'}Faire glisser pour tracer un segment
            {:else if outil === 'gomme'}Cliquer sur un tracé pour l'effacer
            {:else if outil === 'origine'}Cliquer à la nouvelle origine de {ctx.axeX}
            {:else if outil === 'lissage'}Le réticule suit la courbe tracée ; cliquer pour le fixer
            {:else}Cliquer pour fixer un réticule (deux réticules : écarts){/if}
            — Échap pour terminer
          </div>
        {/if}
      </div>
      {#if !secondaire && !ctx.parametres && app.nGraphes !== 'un'}
        <div class="graphe-second"><Graphe ctx={ctxSecond} secondaire /></div>
      {/if}
      </div>
      {#if !secondaire && !residus}
        <div class="etat-graphe">
          <span class="etat-coord">{#if curseur}{donnees.nomX.split('/')[0]} = {formatNombre(curseur.x)} ; {ctx.axesY[0] ?? ''} = {formatNombre(curseur.y)}{:else}&nbsp;{/if}</span>
          {#if !ctx.parametres && (ctx.ws?.pages.length ?? 0) > 1}<span>Page {ctx.page + 1}/{ctx.ws?.pages.length}</span>{/if}
          {#if ctx.voletModele && ctx.modele?.definie}<span>Modèle : {ctx.modele.modeles.map((m) => m.y.nom).join(', ')}</span>{/if}
        </div>
      {/if}
      {#if !secondaire && !ctx.parametres && app.residus}
        <div class="graphe-residus"><Graphe {ctx} secondaire residus /></div>
      {/if}
    </div>
  </div>
</div>

{#if coord}
  <CoordGraphe {ctx} fermer={() => (coord = false)} />
{/if}

{#if manuel}
  {@const m = manuel}
  <div class="voile" role="presentation" onkeydown={(e) => { if (e.key === 'Escape') manuel = null; else if (e.key === 'Enter') appliquerManuel(); }}>
    <div class="dialogue" role="dialog" aria-label="Définition et blocage de l'échelle">
      <div class="titre">Définition et blocage de l'échelle</div>
      <div class="corps echelle-manuelle">
        <table>
          <thead><tr><th></th><th>Minimum</th><th>Maximum</th></tr></thead>
          <tbody>
            <tr><th>{ctx.axeX}</th><td><input bind:value={m.xmin} /></td><td><input bind:value={m.xmax} /></td></tr>
            <tr><th>{ctx.axesY.join(', ') || 'y'}</th><td><input bind:value={m.ymin} /></td><td><input bind:value={m.ymax} /></td></tr>
          </tbody>
        </table>
        <p class="note">Graduations automatiques. L'échelle reste bloquée jusqu'à « Echelle Auto. » ou « Auto ».</p>
      </div>
      <div class="pied">
        <button onclick={appliquerManuel}>✔ OK</button>
        <button onclick={() => (manuel = null)}>Annuler</button>
        <button onclick={() => { manuel = null; vue = null; pileVues = []; ctx.rafraichir(); }}>Echelle Auto.</button>
      </div>
    </div>
  </div>
{/if}

{#if origine}
  <div class="voile" role="presentation">
    <div class="dialogue" role="dialog" aria-label="Changement d'origine">
      <div class="titre">Changement d'origine</div>
      <div class="corps">
        <div>Nouvelle origine : {ctx.axeX} = {formatNombre(origine.x0)}</div>
      </div>
      <div class="pied colonne">
        <button onclick={() => { const o = origine!; origine = null; app.changerOrigine(ctx.axeX, o.x0, false); }}>Change l'origine de {ctx.axeX}</button>
        <button onclick={() => { const o = origine!; origine = null; app.changerOrigine(ctx.axeX, o.x0, true); }}>Crée {ctx.axeX}0={ctx.axeX}-Δ{ctx.axeX}</button>
        <button onclick={() => (origine = null)}>Annuler</button>
      </div>
    </div>
  </div>
{/if}

<style>
  .pied.colonne { flex-direction: column; align-items: stretch; }
  .menu-outils { position: relative; display: flex; }
  .liste-outils { position: absolute; top: 100%; left: 0; z-index: 50; background: #fff; border: 1px solid #999; box-shadow: 2px 2px 6px rgba(0,0,0,.25); display: flex; flex-direction: column; min-width: 190px; padding: 2px 0; }
  .liste-outils button { text-align: left; border: none; background: none; padding: 4px 10px 4px 24px; font-size: 14px; position: relative; }
  .liste-outils button:hover:not(:disabled) { background: #e5f1fb; }
  .liste-outils button.coche::before { content: '•'; position: absolute; left: 10px; }
  .menu-local { position: absolute; top: auto; }
  .panneau-anim { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 3px 8px; background: #f3f3f3; border-bottom: 1px solid #ccc; font-size: 13px; }
  .commandes-anim { display: flex; gap: 2px; }
  .commandes-anim button { width: 30px; height: 26px; padding: 0; font-size: 13px; color: #1d4f91; }
  .commandes-anim button.actif { background: #d6e4f5; }
  .glissiere { flex: 1 1 160px; min-width: 120px; }
  .temps-anim { min-width: 90px; font-weight: bold; }
  .param-anim { display: flex; flex-direction: column; padding: 2px 6px; border: 1px solid #ccc; border-radius: 3px; background: #fafafa; cursor: pointer; }
  .param-anim.courant { background: #fff; border-color: #1d4f91; }
  .param-anim input { width: 180px; }
  .vitesse input { width: 80px; vertical-align: middle; }
  .liste-outils hr { margin: 2px 0; border: none; border-top: 1px solid #ddd; }
  .echelle-manuelle input { width: 110px; }
  .echelle-manuelle table { border-collapse: collapse; }
  .echelle-manuelle th, .echelle-manuelle td { border: 1px solid #ccc; padding: 3px 6px; }
  .echelle-manuelle .note { font-size: 12px; color: #555; margin: 6px 0 0; }
  .zone-graphes { flex: 1; display: flex; min-height: 0; }
  .zone-graphes.dessous { flex-direction: column; }
  .zone-graphes > .graphe-canvas { flex: 1 1 50%; min-width: 0; }
  .graphe-second { flex: 1 1 50%; position: relative; min-width: 0; min-height: 0; border-left: 2px solid #b8c4d6; }
  .zone-graphes.dessous .graphe-second { border-left: none; border-top: 2px solid #b8c4d6; }
  .graphe-residus { flex: 0 0 33%; position: relative; min-height: 0; border-top: 2px solid #b8c4d6; }
  .titre-residus { font-size: 12px; padding: 2px 8px; background: #f3f3f3; border-bottom: 1px solid #ddd; }
  .superpose { margin-left: 12px; display: flex; align-items: center; gap: 4px; }
  .legende-pages { position: absolute; top: 6px; left: 70px; background: rgba(255,255,255,.85); border: 1px solid #ccc; padding: 2px 8px; font-size: 13px; pointer-events: none; max-height: 45%; overflow: hidden; }
  .infos-outil { position: absolute; top: 6px; right: 8px; background: rgba(255,255,240,.95); border: 1px solid #aaa; padding: 3px 8px; font-size: 14px; pointer-events: none; }
  .aide-outil { position: absolute; bottom: 4px; left: 8px; font-size: 12px; color: #555; background: rgba(255,255,255,.8); padding: 1px 4px; pointer-events: none; }
</style>
