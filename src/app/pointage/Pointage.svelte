<script lang="ts">
  /**
   * Pointage vidéo (Videoffmpeg.pas de Regressi, dans l'esprit de Tracker et Pymecavideo) :
   * la vidéo reste sur l'ordinateur ; on place l'origine, les axes et l'étalon, on clique sur
   * le ou les points de chaque image, puis « Traiter » envoie t, x, y au traitement.
   */
  import { onDestroy, untrack } from 'svelte';
  import { app } from '../state.svelte';
  import { confirmer } from '../questions.svelte';
  import { formatNombre, lireNombre } from '../format';
  import {
    cadenceDepuisInstants, clicsParImage, documentPointage, echelle, extremiteAxe, repereDefaut, tableauPointage, texteTableau,
    type Mesures, type Pt, type Repere,
  } from '../../core/pointage/pointage';
  import { luminance, suivreCible, superposerImage } from '../../core/pointage/suivi';
  import { aConvertirDirectement, convertirVideo } from './conversion';
  import { cadenceMoyenne, cadenceVariable, instantsVideo } from '../../core/pointage/instants';
  import { effacerSession, lireEtat, lireVideo, sauverEtat, sauverVideo, type EtatPointage } from './session';
  import { exporterTexte } from '../files';

  let {
    fermer, cacher, fichier = null, visible = true,
  }: { fermer: () => void; cacher: () => void; fichier?: File | null; visible?: boolean } = $props();

  const COULEURS = ['#ff0000', '#0050ff', '#00a000', '#c000c0', '#d08000'];

  // ---- vidéo ----
  let video: HTMLVideoElement | undefined = $state();
  let canvas: HTMLCanvasElement | undefined = $state();
  let zone: HTMLDivElement | undefined = $state();
  let loupeCanvas: HTMLCanvasElement | undefined = $state();
  let url = $state('');
  let nomFichier = $state('');
  let largeur = $state(0);
  let hauteur = $state(0);
  let duree = $state(0);
  /** Cadence du fichier (images/s), pour passer d'une image à l'autre */
  let cadenceFichier = $state(30);
  /** Cadence de prise de vue (ralenti : 240 images/s lues à 30 images/s…), pour le temps */
  let cadenceReelle = $state(30);
  let image = $state(0);
  let lecture = $state(false);
  let chargement = $state('');
  /** Instants réels des images (MP4 / MOV), relatifs à la première ; null : cadence supposée constante */
  let instants = $state<number[] | null>(null);
  /** Instant de la première image dans la lecture du navigateur */
  let t0 = 0;
  let variable = $state(false);
  /** Fichier lu par le navigateur (après conversion éventuelle) */
  let fichierLu: File | null = null;
  const nImages = $derived(instants ? instants.length : Math.max(1, Math.floor(duree * cadenceFichier + 1e-6)));

  /** Instant de lecture visé pour afficher l'image k (milieu de son affichage) */
  function viseeImage(k: number): number {
    if (!instants) return (k + 0.5) / cadenceFichier;
    const a = instants[k], b = instants[k + 1] ?? a + (instants.length > 1 ? instants[k] - instants[k - 1] : 1 / cadenceFichier);
    return t0 + (a + b) / 2;
  }
  /** Image affichée à l'instant de lecture t */
  function imageA(t: number): number {
    if (!instants) return Math.floor(t * cadenceFichier);
    let k = 0;
    while (k + 1 < instants.length && t0 + instants[k + 1] <= t + 1e-6) k++;
    return k;
  }
  /** Temps physique de l'image k : instant réel, corrigé du ralenti (cadence réelle / cadence du fichier) */
  function tempsImage(k: number): number {
    if (!instants) return k / cadenceReelle;
    return (instants[k] ?? 0) * (cadenceFichier / cadenceReelle);
  }

  // ---- repère et options ----
  let repere = $state<Repere>(repereDefaut(640, 480));
  let longueurTexte = $state('1');
  let nPoints = $state(1);
  let origineMobile = $state(false);
  let pas = $state(1);
  let loupe = $state(3);
  let incertPixels = $state(2);
  let obturateurMs = $state(0);
  let voirAxes = $state(true);
  let voirPoints = $state(true);
  let auto = $state(false);
  /** Repère verrouillé : les clics placent des points, jamais l'origine ni l'étalon */
  let verrou = $state(false);
  /** Placement au clic : origine (1 clic) ou étalon (2 clics) */
  let placer = $state<'origine' | 'etalon' | null>(null);
  let premierEtalon = $state<Pt | null>(null);
  let faitOrigine = $state(false);
  let faitEtalon = $state(false);
  let guide = $state(false);
  /** Réglages avancés (pas, axes, loupe, incertitude, obturateur) dépliés */
  let reglages = $state(false);
  /** Tableau des mesures visible (replié par défaut sur petit écran) */
  let voirTableau = $state(typeof window === 'undefined' || window.innerWidth >= 800);
  /** Zoom dans la vidéo (1 = image entière) et point de l'image au centre de l'écran */
  let zoom = $state(1);
  let centre = $state<Pt | null>(null);
  let deplacement: { ex: number; ey: number; c: Pt } | null = null;
  /** Bulle « image k / N » au-dessus du curseur de défilement */
  let bulle = $state(false);
  let champLongueur: HTMLInputElement | undefined = $state();
  /** État à remettre une fois la vidéo rechargée (session précédente) */
  let aRestaurer: EtatPointage | null = null;
  /** La vidéo est prête et l'état éventuel remis : on peut enregistrer l'état */
  let pret = false;

  // ---- mesures ----
  let mesure = $state(false);
  let lignes = $state<Mesures['lignes']>([]);
  let enCours = $state<Pt[]>([]);
  let glisse = $state<'origine' | 'axe' | 'etalon0' | 'etalon1' | null>(null);
  let souris = $state<{ ex: number; ey: number; p: Pt } | null>(null);
  let erreur = $state('');
  let suiviEnCours = false;

  // ---- webcam ----
  let flux: MediaStream | null = null;
  let enregistreur: MediaRecorder | null = null;
  let camera = $state(false);
  let enregistre = $state(false);

  const mesures = $derived<Mesures>({ nPoints, origineMobile, lignes: lignes.map((l) => ({ ...l, t: tempsImage(l.image) })) });
  const k = $derived(echelle(repere));
  const tableau = $derived.by(() => {
    if (!lignes.length || !Number.isFinite(k)) return null;
    try {
      return tableauPointage(repere, mesures, { incertPixels, obturateurMs, hauteurImage: hauteur, nomFichier });
    } catch {
      return null;
    }
  });
  const aide = $derived.by(() => {
    if (!url) return 'Ouvrez une vidéo (ou filmez avec la webcam).';
    if (placer === 'origine') return 'Cliquez sur l’image à l’endroit choisi pour l’origine (souvent la position de départ de l’objet).';
    if (placer === 'etalon') return premierEtalon ? 'Cliquez sur l’autre extrémité de l’objet de longueur connue.' : 'Cliquez sur une extrémité d’un objet de longueur connue (règle, mire…).';
    if (mesure) {
      const n = enCours.length;
      if (origineMobile && n === 0) return `Image ${image} : cliquez sur l'origine mobile`;
      const j = n - (origineMobile ? 1 : 0) + 1;
      return `Image ${image} : cliquez sur le point${nPoints > 1 ? ' ' + j : ''}${auto ? ' (il sera ensuite suivi automatiquement)' : ''} — Échap pour arrêter`;
    }
    if (!faitOrigine) return 'Étape 1 : cliquez sur « ① Origine » puis sur l’image.';
    if (!faitEtalon) return 'Étape 2 : « ② Étalon », cliquez sur les deux extrémités d’un objet de longueur connue, puis tapez sa longueur.';
    if (!lignes.length) return 'Étape 3 : « ③ Mesurer », puis cliquez sur l’objet à chaque image (la vidéo avance seule).';
    return 'Étape 4 : « Copier » le tableau, l’enregistrer en « CSV », ou « ④ Traiter » dans Regressi.';
  });

  // ------------------------------------------------------------------
  // Chargement

  $effect(() => {
    const f = fichier;
    if (f) untrack(() => ouvrir(f));
    else untrack(restaurer);
  });

  /** Reprend la session précédente (page rechargée, pointage fermé par erreur) */
  async function restaurer() {
    const e = lireEtat();
    const v = e ? await lireVideo() : null;
    if (!e || !v) {
      if (!localStorage.getItem('regressi-web-pointage-guide')) guide = true;
      return;
    }
    aRestaurer = e;
    nomFichier = e.nomFichier;
    original = v;
    cadenceConnue = e.cadenceConnue;
    converti = e.cadenceConnue != null;
    fichierLu = v;
    url = URL.createObjectURL(v);
  }

  /** Fichier choisi par l'utilisateur (avant une éventuelle conversion) */
  let original: File | null = null;
  /** Cadence lue par ffmpeg lors d'une conversion */
  let cadenceConnue: number | null = null;
  let converti = false;

  async function ouvrir(f: File, dejaConverti = false) {
    arreterCamera();
    if (url) URL.revokeObjectURL(url);
    lignes = [];
    enCours = [];
    mesure = false;
    erreur = '';
    if (!dejaConverti) {
      original = f;
      cadenceConnue = null;
      nomFichier = f.name;
    }
    converti = dejaConverti;
    url = '';
    largeur = 0;
    pret = false;
    zoom = 1;
    centre = null;
    verrou = false;
    faitOrigine = faitEtalon = false;
    aRestaurer = null;
    if (!localStorage.getItem('regressi-web-pointage-guide')) guide = true;
    if (!dejaConverti && aConvertirDirectement(f.name)) return void convertir();
    fichierLu = f;
    url = URL.createObjectURL(f);
    // gardée dans le navigateur pour reprendre après un rechargement
    sauverVideo(f);
  }

  /** Le navigateur ne lit pas cette vidéo : conversion en MP4 H.264 par ffmpeg (WebAssembly) */
  async function convertir() {
    if (!original || converti) {
      erreur = 'Cette vidéo n’est pas lisible, même après conversion.';
      chargement = '';
      return;
    }
    try {
      const r = await convertirVideo(original, (t) => (chargement = t));
      cadenceConnue = r.cadence;
      chargement = '';
      await ouvrir(r.fichier, true);
    } catch (e) {
      chargement = '';
      erreur = (e as Error).message;
    }
  }

  function erreurLecture() {
    if (url) convertir();
  }

  function choisirFichier() {
    const i = document.createElement('input');
    i.type = 'file';
    i.accept = 'video/*,.mp4,.m4v,.mov,.webm,.mkv,.avi,.wmv,.asf,.flv,.3gp,.3g2,.mpg,.mpeg,.ts,.mts,.m2ts,.ogv,.vob,.divx,.f4v';
    i.onchange = () => i.files?.[0] && ouvrir(i.files[0]);
    i.click();
  }

  async function metadonnees() {
    const v = video!;
    largeur = v.videoWidth;
    hauteur = v.videoHeight;
    duree = Number.isFinite(v.duration) ? v.duration : await dureeReelle(v);
    if (!largeur || !hauteur) return void convertir();
    repere = { ...repereDefaut(largeur, hauteur), longueur: repere.longueur, unite: repere.unite };
    chargement = 'Mesure de la cadence…';
    // MP4 / MOV : instant réel de chaque image, lu dans le fichier (cadence variable des téléphones)
    const inst = fichierLu ? await instantsVideo(fichierLu) : null;
    instants = inst && inst.length > 1 ? inst : null;
    variable = !!instants && cadenceVariable(instants);
    t0 = instants ? await premierInstant(v) : 0;
    const f = (instants ? cadenceMoyenne(instants) : null) ?? cadenceConnue ?? (await mesurerCadence(v));
    cadenceFichier = f ?? 30;
    cadenceReelle = f ?? 30;
    if (!f) erreur = 'Cadence non détectée : vérifiez le nombre d\'images par seconde.';
    chargement = '';
    const e = aRestaurer;
    aRestaurer = null;
    if (e) appliquer(e);
    await allerA(e ? Number(e.image) || 0 : 0);
    pret = true;
    sauverEtatCourant();
  }

  /** Remet l'état gardé : repère, mesures, réglages */
  function appliquer(e: EtatPointage) {
    const g = <T,>(cle: string, d: T): T => (e[cle] !== undefined ? (e[cle] as T) : d);
    repere = g('repere', repere);
    lignes = g('lignes', lignes);
    nPoints = g('nPoints', nPoints);
    origineMobile = g('origineMobile', origineMobile);
    pas = g('pas', pas);
    auto = g('auto', auto);
    cadenceReelle = g('cadenceReelle', cadenceReelle);
    longueurTexte = g('longueurTexte', longueurTexte);
    incertPixels = g('incertPixels', incertPixels);
    obturateurMs = g('obturateurMs', obturateurMs);
    verrou = g('verrou', verrou);
    faitOrigine = g('faitOrigine', faitOrigine);
    faitEtalon = g('faitEtalon', faitEtalon);
    app.info(`Pointage repris : ${nomFichier}, ${lignes.length} image(s) pointée(s)`);
  }

  function sauverEtatCourant() {
    if (!url || !pret) return;
    sauverEtat({
      nomFichier, cadenceConnue, visible, date: new Date().toISOString(),
      repere, lignes, nPoints, origineMobile, pas, auto, cadenceReelle, longueurTexte,
      incertPixels, obturateurMs, verrou, faitOrigine, faitEtalon, image,
    });
  }

  $effect(() => {
    void [repere, lignes, nPoints, origineMobile, pas, auto, cadenceReelle, longueurTexte, incertPixels, obturateurMs, verrou, faitOrigine, faitEtalon, image, visible];
    untrack(sauverEtatCourant);
  });

  /** Instant de lecture de la première image (en général 0) */
  function premierInstant(v: HTMLVideoElement): Promise<number> {
    const rvfc = (v as HTMLVideoElement & { requestVideoFrameCallback?: (cb: (t: number, m: { mediaTime: number }) => void) => number }).requestVideoFrameCallback;
    if (!rvfc) return Promise.resolve(0);
    return new Promise((ok) => {
      const fin = setTimeout(() => ok(0), 1500);
      rvfc.call(v, (_t, m) => {
        clearTimeout(fin);
        ok(m.mediaTime < 0.5 ? m.mediaTime : 0);
      });
      v.currentTime = 0;
    });
  }

  /** Les WebM de MediaRecorder (webcam) n'ont pas de durée : on va au bout pour la connaître */
  function dureeReelle(v: HTMLVideoElement): Promise<number> {
    return new Promise((ok) => {
      const fin = () => {
        if (!Number.isFinite(v.duration)) return;
        v.removeEventListener('durationchange', fin);
        const d = v.duration;
        v.currentTime = 0;
        ok(d);
      };
      v.addEventListener('durationchange', fin);
      v.currentTime = 1e7;
    });
  }

  /** Cadence d'après les instants des images lues (requestVideoFrameCallback) */
  async function mesurerCadence(v: HTMLVideoElement): Promise<number | null> {
    const rvfc = (v as HTMLVideoElement & { requestVideoFrameCallback?: (cb: (t: number, m: { mediaTime: number }) => void) => number }).requestVideoFrameCallback;
    if (!rvfc) return null;
    const instants: number[] = [];
    v.muted = true;
    v.playbackRate = 0.5;
    await new Promise<void>((fin) => {
      const suivante = (_t: number, m: { mediaTime: number }) => {
        instants.push(m.mediaTime);
        if (instants.length >= 20 || v.ended) fin();
        else rvfc.call(v, suivante);
      };
      rvfc.call(v, suivante);
      v.play().catch(() => fin());
      setTimeout(fin, 3000);
    });
    v.pause();
    v.playbackRate = 1;
    return cadenceDepuisInstants(instants);
  }

  /** Image k : on se place au milieu de sa durée d'affichage */
  function allerA(k: number): Promise<void> {
    const v = video;
    if (!v || !duree) return Promise.resolve();
    image = Math.max(0, Math.min(nImages - 1, Math.round(k)));
    const t = Math.min(duree - 1e-3, viseeImage(image));
    return new Promise((ok) => {
      if (Math.abs(v.currentTime - t) < 1e-6) {
        dessiner();
        ok();
        return;
      }
      const fini = () => {
        v.removeEventListener('seeked', fini);
        dessiner();
        ok();
      };
      v.addEventListener('seeked', fini);
      v.currentTime = t;
    });
  }

  function lire() {
    const v = video;
    if (!v) return;
    if (lecture) {
      v.pause();
      lecture = false;
      allerA(imageA(v.currentTime));
      return;
    }
    lecture = true;
    v.play();
    const boucle = () => {
      if (!lecture || !video) return;
      image = Math.min(nImages - 1, imageA(video.currentTime));
      dessiner();
      if (video.ended) lecture = false;
      else requestAnimationFrame(boucle);
    };
    requestAnimationFrame(boucle);
  }

  // ------------------------------------------------------------------
  // Affichage

  /** Transformation image → écran (image entière dans la zone, proportions gardées) */
  function vue() {
    const c = canvas!;
    const s = Math.min(c.clientWidth / largeur, c.clientHeight / hauteur) * zoom;
    const m = centre ?? { x: largeur / 2, y: hauteur / 2 };
    return { s, ox: c.clientWidth / 2 - m.x * s, oy: c.clientHeight / 2 - m.y * s };
  }

  /** Molette : zoom autour du pointeur (l'endroit visé reste sous la souris) */
  function molette(e: WheelEvent) {
    if (!url || !canvas) return;
    e.preventDefault();
    const r = canvas.getBoundingClientRect();
    const ex = e.clientX - r.left, ey = e.clientY - r.top;
    const p = versImage(ex, ey);
    const z = Math.max(1, Math.min(16, zoom * (e.deltaY < 0 ? 1.25 : 0.8)));
    zoom = z;
    if (z === 1) centre = null;
    else {
      const s = Math.min(canvas.clientWidth / largeur, canvas.clientHeight / hauteur) * z;
      centre = limiterCentre({ x: p.x - (ex - canvas.clientWidth / 2) / s, y: p.y - (ey - canvas.clientHeight / 2) / s });
    }
    dessiner();
  }

  function limiterCentre(c: Pt): Pt {
    return { x: Math.max(0, Math.min(largeur, c.x)), y: Math.max(0, Math.min(hauteur, c.y)) };
  }

  function zoomer(f: number) {
    zoom = Math.max(1, Math.min(16, zoom * f));
    if (zoom === 1) centre = null;
    dessiner();
  }
  const versEcran = (p: Pt, v = vue()) => ({ x: v.ox + p.x * v.s, y: v.oy + p.y * v.s });
  const versImage = (ex: number, ey: number, v = vue()): Pt => ({ x: (ex - v.ox) / v.s, y: (ey - v.oy) / v.s });

  function dessiner() {
    const c = canvas, vd = video;
    if (!c || !vd || !largeur) return;
    const dpr = window.devicePixelRatio || 1;
    const w = c.clientWidth, h = c.clientHeight;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    }
    const g = c.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#222';
    g.fillRect(0, 0, w, h);
    const v = vue();
    g.drawImage(vd, v.ox, v.oy, largeur * v.s, hauteur * v.s);
    // trajectoire : les positions successives de chaque point reliées
    if (voirPoints && lignes.length > 1) {
      const nb = lignes[0].points.length;
      g.save();
      g.globalAlpha = 0.55;
      g.lineWidth = 1;
      for (let j = 0; j < nb; j++) {
        g.strokeStyle = origineMobile && j === 0 ? '#ffff00' : COULEURS[(j - (origineMobile ? 1 : 0)) % COULEURS.length];
        g.beginPath();
        lignes.forEach((l, k) => {
          const pt = l.points[j];
          if (!pt) return;
          const e = versEcran(pt, v);
          if (k === 0) g.moveTo(e.x, e.y);
          else g.lineTo(e.x, e.y);
        });
        g.stroke();
      }
      g.restore();
    }
    // points mesurés
    if (voirPoints) {
      const tous = enCours.length ? [...lignes, { t: 0, image, points: enCours }] : lignes;
      for (const l of tous) {
        l.points.forEach((p, j) => {
          const e = versEcran(p, v);
          const coul = origineMobile && j === 0 ? '#ffff00' : COULEURS[(j - (origineMobile ? 1 : 0)) % COULEURS.length];
          g.strokeStyle = coul;
          g.lineWidth = l.image === image ? 2 : 1.2;
          const r = l.image === image ? 7 : 4;
          g.beginPath();
          g.moveTo(e.x - r, e.y);
          g.lineTo(e.x + r, e.y);
          g.moveTo(e.x, e.y - r);
          g.lineTo(e.x, e.y + r);
          g.stroke();
        });
      }
    }
    // repère et étalon
    if (voirAxes) {
      const o = versEcran(repere.origine, v);
      const L = hauteur / 4;
      const ax = versEcran(extremiteAxe(repere, 'x', L), v), ay = versEcran(extremiteAxe(repere, 'y', L), v);
      g.lineWidth = 2;
      g.strokeStyle = '#00e0ff';
      fleche(g, o, ax, 'x');
      fleche(g, o, ay, 'y');
      g.fillStyle = '#00e0ff';
      g.beginPath();
      g.arc(o.x, o.y, 5, 0, 2 * Math.PI);
      g.fill();
      g.beginPath();
      g.arc(ax.x, ax.y, 5, 0, 2 * Math.PI);
      g.stroke();
      const e0 = versEcran(repere.etalon[0], v), e1 = versEcran(repere.etalon[1], v);
      g.strokeStyle = '#ffd000';
      g.beginPath();
      g.moveTo(e0.x, e0.y);
      g.lineTo(e1.x, e1.y);
      g.stroke();
      for (const e of [e0, e1]) {
        g.beginPath();
        g.arc(e.x, e.y, 5, 0, 2 * Math.PI);
        g.stroke();
      }
      g.fillStyle = '#ffd000';
      g.font = '14px system-ui, sans-serif';
      g.fillText(`${formatNombre(repere.longueur)} ${repere.unite}`, (e0.x + e1.x) / 2 + 6, (e0.y + e1.y) / 2 - 6);
    }
    dessinerLoupe();
  }

  function fleche(g: CanvasRenderingContext2D, a: Pt, b: Pt, nom: string) {
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    g.beginPath();
    g.moveTo(a.x, a.y);
    g.lineTo(b.x, b.y);
    g.lineTo(b.x - 10 * Math.cos(ang - 0.4), b.y - 10 * Math.sin(ang - 0.4));
    g.moveTo(b.x, b.y);
    g.lineTo(b.x - 10 * Math.cos(ang + 0.4), b.y - 10 * Math.sin(ang + 0.4));
    g.stroke();
    g.fillStyle = '#00e0ff';
    g.font = 'bold 15px system-ui, sans-serif';
    g.fillText(nom, b.x + 6 * Math.cos(ang) + 4, b.y + 6 * Math.sin(ang) + 4);
  }

  /** Loupe : agrandit l'image autour du pointeur pendant la mesure ou le placement du repère */
  function dessinerLoupe() {
    const l = loupeCanvas, vd = video, s = souris;
    if (!l || !vd || !s || loupe <= 1 || !(mesure || glisse || placer)) return;
    const g = l.getContext('2d')!;
    const T = l.width;
    const demi = T / (2 * loupe);
    g.imageSmoothingEnabled = false;
    g.fillStyle = '#000';
    g.fillRect(0, 0, T, T);
    g.drawImage(vd, s.p.x - demi, s.p.y - demi, 2 * demi, 2 * demi, 0, 0, T, T);
    g.strokeStyle = '#ff0';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(T / 2, 0);
    g.lineTo(T / 2, T);
    g.moveTo(0, T / 2);
    g.lineTo(T, T / 2);
    g.stroke();
  }

  $effect(() => {
    // redessiner quand les réglages d'affichage changent
    void [repere, lignes, enCours, voirAxes, voirPoints, origineMobile, nPoints, zoom, centre, voirTableau];
    dessiner();
  });

  $effect(() => {
    if (!zone) return;
    const ro = new ResizeObserver(() => dessiner());
    ro.observe(zone);
    return () => ro.disconnect();
  });

  // ------------------------------------------------------------------
  // Souris

  function poignee(ex: number, ey: number): typeof glisse {
    if (!voirAxes || verrou || mesure) return null;
    const v = vue();
    const proche = (p: Pt) => {
      const e = versEcran(p, v);
      return Math.hypot(e.x - ex, e.y - ey) < 10;
    };
    if (proche(repere.etalon[0])) return 'etalon0';
    if (proche(repere.etalon[1])) return 'etalon1';
    if (proche(extremiteAxe(repere, 'x', hauteur / 4))) return 'axe';
    if (proche(repere.origine)) return 'origine';
    return null;
  }

  function position(e: PointerEvent) {
    const r = canvas!.getBoundingClientRect();
    const ex = e.clientX - r.left, ey = e.clientY - r.top;
    return { ex, ey, p: versImage(ex, ey) };
  }

  function appuie(e: PointerEvent) {
    if (!url) return;
    if ((e.button === 1 || e.button === 2) && zoom > 1) {
      e.preventDefault();
      const r = canvas!.getBoundingClientRect();
      deplacement = { ex: e.clientX - r.left, ey: e.clientY - r.top, c: centre ?? { x: largeur / 2, y: hauteur / 2 } };
      canvas!.setPointerCapture(e.pointerId);
      canvas!.style.cursor = 'grabbing';
      return;
    }
    if (e.button !== 0) return;
    const pos = position(e);
    souris = pos;
    if (placer === 'origine') {
      repere = { ...repere, origine: pos.p };
      faitOrigine = true;
      placer = null;
      return;
    }
    if (placer === 'etalon') {
      if (!premierEtalon) {
        premierEtalon = pos.p;
        repere = { ...repere, etalon: [pos.p, pos.p] };
        return;
      }
      repere = { ...repere, etalon: [premierEtalon, pos.p] };
      premierEtalon = null;
      placer = null;
      faitEtalon = true;
      queueMicrotask(() => {
        champLongueur?.focus();
        champLongueur?.select();
      });
      return;
    }
    // pendant la mesure, un clic place toujours un point, même tout près de l'origine
    if (mesure) return void pointer(pos.p);
    const h = poignee(pos.ex, pos.ey);
    if (h) {
      glisse = h;
      if (h === 'origine') faitOrigine = true;
      if (h === 'etalon0' || h === 'etalon1') faitEtalon = true;
      canvas!.setPointerCapture(e.pointerId);
    }
  }

  function bouge(e: PointerEvent) {
    if (!url) return;
    if (deplacement) {
      const r = canvas!.getBoundingClientRect();
      const s = vue().s;
      const d = deplacement;
      centre = limiterCentre({ x: d.c.x - (e.clientX - r.left - d.ex) / s, y: d.c.y - (e.clientY - r.top - d.ey) / s });
      return;
    }
    const pos = position(e);
    souris = pos;
    const p = pos.p;
    if (glisse === 'origine') repere = { ...repere, origine: p };
    else if (glisse === 'axe') repere = { ...repere, angle: Math.atan2(p.y - repere.origine.y, p.x - repere.origine.x) };
    else if (glisse === 'etalon0') repere = { ...repere, etalon: [p, repere.etalon[1]] };
    else if (glisse === 'etalon1') repere = { ...repere, etalon: [repere.etalon[0], p] };
    else if (placer === 'etalon' && premierEtalon) repere = { ...repere, etalon: [premierEtalon, p] };
    canvas!.style.cursor = glisse || poignee(pos.ex, pos.ey) ? 'move' : mesure || placer ? 'crosshair' : 'default';
    if (mesure || glisse || placer) dessinerLoupe();
  }

  function relache() {
    glisse = null;
    if (deplacement) {
      deplacement = null;
      if (canvas) canvas.style.cursor = mesure ? 'crosshair' : 'default';
    }
  }

  /** Supprime les points d'une image (on peut ensuite la repointer) */
  function supprimerLigne(i: number) {
    const l = lignes[i];
    if (!l) return;
    lignes = lignes.filter((_, k) => k !== i);
    allerA(l.image);
  }

  // ------------------------------------------------------------------
  // Mesures

  function demarrerMesure() {
    if (mesure) {
      mesure = false;
      enCours = [];
      return;
    }
    if (!Number.isFinite(k)) return void (erreur = 'Étalon de longueur nulle');
    erreur = '';
    placer = null;
    premierEtalon = null;
    verrou = true;
    mesure = true;
    enCours = [];
  }

  function modePlacer(m: 'origine' | 'etalon') {
    mesure = false;
    enCours = [];
    verrou = false;
    premierEtalon = null;
    placer = placer === m ? null : m;
  }

  function copier() {
    if (!tableau) return;
    const texte = texteTableau(tableau);
    const ok = () => app.info('Tableau copié : collez-le dans Regressi (Edition > Coller document) ou dans un tableur');
    // méthode ancienne, acceptée quand l'API du presse-papiers est refusée
    const secours = () => {
      const z = document.createElement('textarea');
      z.value = texte;
      z.style.position = 'fixed';
      z.style.opacity = '0';
      document.body.append(z);
      z.select();
      const reussi = document.execCommand('copy');
      z.remove();
      if (reussi) ok();
      else erreur = 'Copie refusée par le navigateur : utilisez « CSV »';
    };
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(texte).then(ok, secours);
    else secours();
  }

  function csv() {
    if (!tableau) return;
    exporterTexte(nomFichier.replace(/\.[^.]*$/, '') + '-pointage.csv', texteTableau(tableau, ';'), 'Tableau CSV', '.csv', 'text/csv');
  }

  function fermerGuide() {
    guide = false;
    localStorage.setItem('regressi-web-pointage-guide', '1');
  }

  async function pointer(p: Pt) {
    enCours = [...enCours, p];
    if (enCours.length < clicsParImage(mesures)) return;
    enregistrerLigne(enCours);
    enCours = [];
    if (auto) await suivreAutomatiquement();
    else avancer();
  }

  function enregistrerLigne(points: Pt[]) {
    const l = { t: tempsImage(image), image, points };
    const autres = lignes.filter((x) => x.image !== image);
    lignes = [...autres, l].sort((a, b) => a.image - b.image);
  }

  function avancer() {
    if (image + pas <= nImages - 1) allerA(image + pas);
    else mesure = false;
  }

  /** Mesures automatiques : les points de l'image courante sont suivis d'image en image */
  async function suivreAutomatiquement() {
    const off = document.createElement('canvas');
    off.width = largeur;
    off.height = hauteur;
    const g = off.getContext('2d', { willReadFrequently: true })!;
    const capture = () => {
      g.drawImage(video!, 0, 0, largeur, hauteur);
      return luminance(g.getImageData(0, 0, largeur, hauteur).data, largeur, hauteur);
    };
    suiviEnCours = true;
    erreur = '';
    let prec = capture();
    let pts = lignes.find((l) => l.image === image)!.points;
    const rc = Math.max(6, Math.round(Math.min(largeur, hauteur) / 60));
    const rr = Math.max(15, Math.round(Math.min(largeur, hauteur) / 12));
    while (mesure && suiviEnCours && image + pas <= nImages - 1) {
      await allerA(image + pas);
      const cour = capture();
      const suivis = pts.map((p) => suivreCible(prec, cour, largeur, hauteur, p, rc, rr));
      if (suivis.some((p) => p.ecart > 30)) {
        erreur = `Cible perdue à l’image ${image} : pointez-la à la main ou arrêtez (Échap).`;
        break;
      }
      pts = suivis.map(({ x, y }) => ({ x, y }));
      enregistrerLigne(pts);
      prec = cour;
      dessiner();
      await new Promise((r) => setTimeout(r, 0));
    }
    suiviEnCours = false;
    if (!erreur) mesure = false;
  }

  function annulerPoint() {
    if (enCours.length) {
      enCours = enCours.slice(0, -1);
      return;
    }
    const der = lignes[lignes.length - 1];
    if (!der) return;
    lignes = lignes.slice(0, -1);
    enCours = der.points.slice(0, -1);
    mesure = true;
    allerA(der.image);
  }

  async function toutEffacer() {
    if (lignes.length && !(await confirmer('Effacer toutes les mesures ?', { ok: 'Effacer', danger: true }))) return;
    lignes = [];
    enCours = [];
  }

  // ------------------------------------------------------------------
  // Chronophotographie : superposition des images pointées sur la première

  async function chronophotographie() {
    if (lignes.length < 2) return void (erreur = 'Pointez d\'abord plusieurs images');
    chargement = 'Chronophotographie…';
    const off = document.createElement('canvas');
    off.width = largeur;
    off.height = hauteur;
    const g = off.getContext('2d', { willReadFrequently: true })!;
    const courante = image;
    await allerA(lignes[0].image);
    g.drawImage(video!, 0, 0);
    const fond = g.getImageData(0, 0, largeur, hauteur);
    const composite = new ImageData(Uint8ClampedArray.from(fond.data), largeur, hauteur);
    for (const l of lignes.slice(1)) {
      await allerA(l.image);
      g.drawImage(video!, 0, 0);
      superposerImage(composite.data, fond.data, g.getImageData(0, 0, largeur, hauteur).data);
    }
    g.putImageData(composite, 0, 0);
    await allerA(courante);
    chargement = '';
    off.toBlob((b) => {
      if (!b) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(b);
      a.download = nomFichier.replace(/\.[^.]*$/, '') + '-chrono.png';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }, 'image/png');
  }

  // ------------------------------------------------------------------
  // Webcam : on filme, puis on pointe la vidéo enregistrée

  async function demarrerCamera() {
    erreur = '';
    try {
      flux = await navigator.mediaDevices.getUserMedia({ video: { frameRate: { ideal: 60 } }, audio: false });
      camera = true;
      queueMicrotask(() => {
        if (video) {
          video.srcObject = flux;
          video.play();
          const boucle = () => {
            if (!camera) return;
            largeur = video!.videoWidth;
            hauteur = video!.videoHeight;
            if (largeur) dessiner();
            requestAnimationFrame(boucle);
          };
          requestAnimationFrame(boucle);
        }
      });
    } catch (e) {
      erreur = 'Webcam inaccessible : ' + (e as Error).message;
    }
  }

  function enregistrerCamera() {
    if (!flux) return;
    if (enregistre) {
      enregistreur?.stop();
      return;
    }
    const morceaux: Blob[] = [];
    enregistreur = new MediaRecorder(flux);
    enregistreur.ondataavailable = (e) => morceaux.push(e.data);
    enregistreur.onstop = () => {
      enregistre = false;
      const type = enregistreur?.mimeType || 'video/webm';
      arreterCamera();
      ouvrir(new File(morceaux, `webcam.${type.includes('mp4') ? 'mp4' : 'webm'}`, { type }));
    };
    enregistreur.start();
    enregistre = true;
  }

  function arreterCamera() {
    camera = false;
    flux?.getTracks().forEach((t) => t.stop());
    flux = null;
    if (video) video.srcObject = null;
  }

  // ------------------------------------------------------------------
  // Traiter : les mesures partent dans Regressi

  function traiter() {
    erreur = '';
    try {
      const doc = documentPointage(repere, mesures, { incertPixels, obturateurMs, hauteurImage: hauteur, nomFichier });
      app.recevoirDocument(doc, nomFichier.replace(/\.[^.]*$/, '') + '.rw3');
      // le pointage reste ouvert derrière Regressi : bouton « Pointage vidéo » pour y revenir
      retourRegressi();
    } catch (e) {
      erreur = (e as Error).message;
    }
  }

  function retourRegressi() {
    suiviEnCours = false;
    mesure = false;
    lecture = false;
    video?.pause();
    cacher();
  }

  async function quitter() {
    if (lignes.length && !(await confirmer('Fermer cette vidéo ? Ses mesures seront effacées (pensez à Copier ou Traiter avant).', { ok: 'Fermer', danger: true }))) return;
    effacerSession();
    pret = false;
    suiviEnCours = false;
    arreterCamera();
    video?.pause();
    fermer();
  }

  onDestroy(() => {
    arreterCamera();
    if (url) URL.revokeObjectURL(url);
  });

  function touche(e: KeyboardEvent) {
    if (!visible) return;
    if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      allerA(image + (e.shiftKey ? 10 : 1));
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      allerA(image - (e.shiftKey ? 10 : 1));
    } else if (e.key === 'Escape') {
      placer = null;
      premierEtalon = null;
      guide = false;
      suiviEnCours = false;
      mesure = false;
      enCours = [];
    } else if (e.ctrlKey && (e.key === 'z' || e.key === 'Z')) {
      e.preventDefault();
      annulerPoint();
    }
  }

  function changerLongueur() {
    const v = lireNombre(longueurTexte);
    if (Number.isFinite(v) && v > 0) repere = { ...repere, longueur: v };
    else erreur = 'Longueur de l\'étalon incorrecte';
  }

  function deposer(e: DragEvent) {
    e.preventDefault();
    const f = e.dataTransfer?.files?.[0];
    if (f) ouvrir(f);
  }
</script>

<svelte:window onkeydown={touche} />

<div class="pointage" class:cache={!visible} role="application" ondragover={(e) => e.preventDefault()} ondrop={deposer}>
  <div class="titre-pointage">
    <span class="logo">◎</span> Pointage vidéo{nomFichier ? ` — ${nomFichier}` : ''}
  </div>
  <div class="barre">
    <button onclick={choisirFichier} title="Ouvrir une vidéo de l'ordinateur (elle n'est envoyée nulle part)">Ouvrir vidéo…</button>
    {#if !camera}
      <button onclick={demarrerCamera} title="Filmer avec la webcam">Webcam</button>
    {:else}
      <button class:rouge={enregistre} onclick={enregistrerCamera}>{enregistre ? '■ Arrêter' : '● Enregistrer'}</button>
      <button onclick={arreterCamera}>Fermer webcam</button>
    {/if}
    <span class="sep"></span>
    <button class="etape" class:actif={placer === 'origine'} class:fait={faitOrigine} onclick={() => modePlacer('origine')} disabled={!url} title="Puis cliquer sur l'image pour placer l'origine">① Origine</button>
    <button class="etape" class:actif={placer === 'etalon'} class:fait={faitEtalon} onclick={() => modePlacer('etalon')} disabled={!url} title="Puis cliquer sur les deux extrémités d'un objet de longueur connue">② Étalon</button>
    <label title="Longueur réelle de l'étalon">= <input class="court" bind:this={champLongueur} bind:value={longueurTexte} onchange={changerLongueur} /></label>
    <select bind:value={repere.unite}>{#each ['m', 'cm', 'mm', 'km'] as u}<option>{u}</option>{/each}</select>
    <button class="etape" class:actif={mesure} class:fait={lignes.length > 1 && !mesure} onclick={demarrerMesure} disabled={!url}>{mesure ? '■ STOP' : '③ Mesurer'}</button>
    <button onclick={annulerPoint} disabled={!lignes.length && !enCours.length} title="Annuler le dernier point (Ctrl+Z)">Annuler point</button>
    <button onclick={toutEffacer} disabled={!lignes.length}>Effacer</button>
    <button onclick={chronophotographie} disabled={lignes.length < 2} title="Image PNG des positions successives superposées">Chronophoto.</button>
    <span class="sep"></span>
    <button onclick={copier} disabled={!tableau} title="Copier le tableau, à coller dans Regressi (Edition > Coller document) ou dans un tableur">Copier</button>
    <button onclick={csv} disabled={!tableau} title="Enregistrer le tableau en fichier CSV (tableur)">CSV</button>
    <button class="traiter" onclick={traiter} disabled={lignes.length < 2} title="Envoyer t, x, y au traitement dans Regressi">④ Traiter</button>
    <span class="sep"></span>
    <button onclick={() => (guide = true)} title="Mode d'emploi">? Guide</button>
    <button onclick={retourRegressi} title="Revenir à Regressi sans rien perdre (bouton « Pointage vidéo » pour revenir ici)">↩ Regressi</button>
    <button onclick={quitter} title="Fermer la vidéo et effacer ses mesures">Fermer</button>
    <span class="aide">{chargement || aide}</span>
  </div>

  <div class="options">
    <label title="Nombre de points à pointer sur chaque image">Points/image <input type="number" min="1" max="5" bind:value={nPoints} disabled={lignes.length > 0} /></label>
    <label title="Pour chaque image, on clique d'abord sur l'origine (caméra qui bouge)"><input type="checkbox" bind:checked={origineMobile} disabled={lignes.length > 0} /> Origine mobile</label>
    <label title="Mesures automatiques : après le premier clic, la cible est suivie d'image en image (fond stable, cible contrastée)"><input type="checkbox" bind:checked={auto} /> Mesures automatiques</label>
    <label title="Cadence de prise de vue : pour une vidéo au ralenti, indiquez la cadence réelle (120, 240…)" class:ralenti={cadenceReelle !== cadenceFichier}>Images/s <input class="court" type="number" min="1" step="any" bind:value={cadenceReelle} /></label>
    <button class="bouton-reglages" class:actif={reglages} onclick={() => (reglages = !reglages)} aria-expanded={reglages}>⚙ Réglages {reglages ? '▴' : '▾'}</button>
    <button class="bouton-tableau" class:actif={voirTableau} onclick={() => (voirTableau = !voirTableau)} title="Afficher ou masquer le tableau des mesures">▦ Tableau</button>
  </div>
  {#if reglages}
  <div class="options avancees">
    <label title="Prendre une image sur N">1 image sur <input type="number" min="1" max="100" bind:value={pas} /></label>
    <label title="Empêche de déplacer l'origine, les axes et l'étalon (activé par « Mesurer »)"><input type="checkbox" bind:checked={verrou} /> Repère verrouillé</label>
    <label title="Axe des ordonnées vers le haut de l'image"><input type="checkbox" checked={repere.trigo} onchange={(e) => (repere = { ...repere, trigo: e.currentTarget.checked })} /> Sens trigo.</label>
    <button onclick={() => (repere = { ...repere, angle: 0 })} title="Axes parallèles aux bords de l'image">RàZ axes</button>
    <label><input type="checkbox" bind:checked={voirAxes} /> Axes</label>
    <label><input type="checkbox" bind:checked={voirPoints} /> Points</label>
    <label title="Facteur d'agrandissement de la loupe (1 : sans loupe)">Loupe <input type="number" min="1" max="8" bind:value={loupe} /></label>
    <label title="Incertitude-type de pointage, en pixels">u(pointé) <input type="number" min="0" max="20" bind:value={incertPixels} /> px</label>
    <label title="Correction obturateur déroulant : décalage entre le haut et le bas de l'image, en ms (négatif si la caméra est retournée)">Obturateur <input class="court" type="number" step="any" bind:value={obturateurMs} /> ms</label>
  </div>
  {/if}

  <div class="centre">
    <div class="ecran" bind:this={zone}>
      <!-- svelte-ignore a11y_media_has_caption -->
      <video bind:this={video} src={url || undefined} onloadedmetadata={metadonnees} onerror={erreurLecture} preload="auto" playsinline muted></video>
      <canvas bind:this={canvas} onpointerdown={appuie} onpointermove={bouge} onpointerup={relache} onpointerleave={() => (souris = null)} onwheel={molette} oncontextmenu={(e) => e.preventDefault()}></canvas>
      {#if url}
        <div class="zoom" role="group" aria-label="Zoom">
          <button onclick={() => zoomer(1.25)} title="Agrandir (molette vers le haut)">+</button>
          <button onclick={() => zoomer(0.8)} disabled={zoom <= 1} title="Réduire (molette vers le bas)">−</button>
          <button onclick={() => { zoom = 1; centre = null; dessiner(); }} disabled={zoom <= 1} title="Image entière">1:1</button>
          {#if zoom > 1}<span>×{formatNombre(zoom)} — clic droit glissé pour se déplacer</span>{/if}
        </div>
      {/if}
      {#if !url && !camera}
        <div class="vide">
          <p>Ouvrez une vidéo (MP4, WebM…) ou glissez-la ici.</p>
          <p class="note">La vidéo est lue par le navigateur, sur cet ordinateur : elle n'est envoyée sur aucun serveur.</p>
          <button onclick={choisirFichier}>Ouvrir une vidéo…</button>
        </div>
      {/if}
      {#if souris && loupe > 1 && (mesure || glisse || placer)}
        <canvas class="loupe" width="160" height="160" bind:this={loupeCanvas} style:left="{Math.min(souris.ex + 20, (canvas?.clientWidth ?? 400) - 170)}px" style:top="{Math.max(souris.ey - 180, 4)}px"></canvas>
      {/if}
    </div>
    {#if voirTableau}
    <div class="tableau">
      <table>
        <thead>
          <tr>{#each tableau?.noms ?? ['t', 'x', 'y'] as n}<th>{n}</th>{/each}<th class="suppr"></th></tr>
          <tr class="unites">{#each tableau?.unites ?? ['s', repere.unite, repere.unite] as u}<th>{u}</th>{/each}<th class="suppr"></th></tr>
        </thead>
        <tbody>
          {#if tableau}
            {#each tableau.colonnes[0] as _, i}
              <tr class:courante={lignes[i]?.image === image} onclick={() => allerA(lignes[i].image)} title="Aller à l'image {lignes[i]?.image} (pour la repointer : « Mesurer » puis cliquer)">
                {#each tableau.colonnes as c}<td>{formatNombre(c[i])}</td>{/each}
                <td class="suppr"><button onclick={(e) => { e.stopPropagation(); supprimerLigne(i); }} title="Supprimer les points de cette image" aria-label="Supprimer la ligne">×</button></td>
              </tr>
            {/each}
          {/if}
        </tbody>
      </table>
      {#if tableau}<p class="astuce">Un point faux ? × le supprime ; ou allez à son image, « Mesurer » et cliquez : il est remplacé.</p>{/if}
    </div>
    {/if}
  </div>

  <div class="defilement">
    <div class="commandes">
      <button onclick={() => allerA(0)} disabled={!url || image === 0} title="Aller à la première image (Début)" aria-label="Première image">
        <svg viewBox="0 0 20 20"><rect x="3" y="4" width="2.5" height="12" /><path d="M16 4 L7 10 L16 16 Z" /></svg>
      </button>
      <button onclick={() => allerA(image - pas)} disabled={!url || image === 0} title="Image précédente (flèche ←, Maj+← : 10 images)" aria-label="Image précédente">
        <svg viewBox="0 0 20 20"><path d="M13 4 L5 10 L13 16 Z" /><rect x="14" y="4" width="2.5" height="12" /></svg>
      </button>
      <button class="lecture" onclick={lire} disabled={!url} title={lecture ? 'Pause' : 'Lire la vidéo'} aria-label={lecture ? 'Pause' : 'Lecture'}>
        {#if lecture}<svg viewBox="0 0 20 20"><rect x="5" y="4" width="3.5" height="12" /><rect x="11.5" y="4" width="3.5" height="12" /></svg>
        {:else}<svg viewBox="0 0 20 20"><path d="M6 3 L16 10 L6 17 Z" /></svg>{/if}
      </button>
      <button onclick={() => allerA(image + pas)} disabled={!url || image >= nImages - 1} title="Image suivante (flèche →, Maj+→ : 10 images)" aria-label="Image suivante">
        <svg viewBox="0 0 20 20"><rect x="3.5" y="4" width="2.5" height="12" /><path d="M7 4 L15 10 L7 16 Z" /></svg>
      </button>
      <button onclick={() => allerA(nImages - 1)} disabled={!url || image >= nImages - 1} title="Aller à la dernière image (Fin)" aria-label="Dernière image">
        <svg viewBox="0 0 20 20"><path d="M4 4 L13 10 L4 16 Z" /><rect x="14.5" y="4" width="2.5" height="12" /></svg>
      </button>
    </div>
    <div class="curseur" class:actif={bulle}>
      <input type="range" min="0" max={nImages - 1} value={image} disabled={!url}
        oninput={(e) => allerA(Number(e.currentTarget.value))}
        onpointerdown={() => (bulle = true)} onpointerup={() => (bulle = false)} onpointercancel={() => (bulle = false)}
        onfocus={() => (bulle = true)} onblur={() => (bulle = false)} />
      {#if url}
        <span class="bulle" style:left="calc({nImages > 1 ? image / (nImages - 1) : 0} * (100% - 16px) + 8px)">Image {image} / {nImages - 1}</span>
      {/if}
    </div>
    <span>Image {image}/{nImages - 1} — t = {formatNombre(tempsImage(image))} s</span>
    <span class="gris">{largeur}×{hauteur}, {formatNombre(cadenceFichier)} images/s{variable ? ' (cadence variable : instant de chaque image lu dans le fichier)' : ''}, échelle {Number.isFinite(k) ? formatNombre(k) : '?'} {repere.unite}/pixel — {lignes.length} image(s) pointée(s)</span>
  </div>
  {#if guide}
    <div class="guide" role="dialog" aria-label="Mode d'emploi du pointage">
      <h2>Pointage vidéo, en 4 étapes</h2>
      <ol>
        <li><b>① Origine</b> : cliquez sur le bouton, puis sur l'image à l'endroit qui servira d'origine (souvent la position de départ de l'objet). Si le mouvement n'est pas horizontal, tournez la flèche <b>x</b> en faisant glisser son extrémité.</li>
        <li><b>② Étalon</b> : cliquez sur le bouton, puis sur les deux extrémités d'un objet de longueur connue (règle, mire filmée dans le plan du mouvement). Tapez sa longueur dans la case « = » et choisissez l'unité.</li>
        <li><b>③ Mesurer</b> : le repère se verrouille, un clic près de l'origine place donc bien un point. Cliquez sur l'objet : la vidéo passe seule à l'image suivante. <kbd>Ctrl+Z</kbd> annule le dernier point, <kbd>Échap</kbd> arrête.</li>
        <li><b>④ Récupérer les mesures</b> : <b>Copier</b> le tableau pour le coller dans Regressi (Edition > Coller document) ou dans un tableur, l'enregistrer en <b>CSV</b>, ou <b>Traiter</b> pour l'envoyer directement dans Regressi.</li>
      </ol>
      <p>Votre travail est gardé dans ce navigateur : si la page se recharge ou se ferme, il reprend où vous en étiez. <b>↩ Regressi</b> passe au traitement sans rien perdre, et le bouton <b>Pointage vidéo</b> ramène ici. <b>Fermer</b> efface la vidéo et ses mesures.</p>
      <p class="note">Plusieurs objets : « Points/image ». Caméra qui bouge : « Origine mobile ». Vidéo au ralenti : corrigez « Images/s ».</p>
      <button onclick={fermerGuide}>Compris</button>
    </div>
  {/if}
  {#if erreur}<div class="message-erreur">{erreur} <button onclick={() => (erreur = '')}>OK</button></div>{/if}
</div>

<style>
  .pointage { position: fixed; inset: 0; z-index: 900; background: var(--fond, #f0f0f0); display: flex; flex-direction: column; font-size: 14px; }
  .titre-pointage { display: flex; align-items: center; gap: 6px; height: 26px; padding: 0 8px; background: #fff; border-bottom: 1px solid var(--bord-clair, #d9d9d9); font-size: 14px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .titre-pointage .logo { color: var(--bleu-regressi, #0a64c8); font-size: 16px; }
  .barre, .options, .defilement { display: flex; flex-wrap: wrap; gap: 4px 6px; align-items: center; padding: 3px 6px; border-bottom: 1px solid var(--bord-clair, #d9d9d9); background: var(--barre, #f3f3f3); }
  .barre > button, .options > button, .defilement button { border: 1px solid transparent; background: none; padding: 3px 8px; border-radius: 0; cursor: default; }
  .barre > button:hover:not(:disabled), .options > button:hover:not(:disabled), .defilement button:hover:not(:disabled) { border-color: #b9b9b9; background: #e5f1fb; }
  .barre > button:disabled, .options > button:disabled { color: #9a9a9a; }
  .barre > button.etape { border-color: #c9c9c9; background: #fff; }
  .options { font-size: 13px; }
  .options.avancees { background: #fafafa; }
  .bouton-reglages, .bouton-tableau { margin-left: auto; }
  .bouton-tableau { margin-left: 0; }
  .bouton-reglages.actif, .bouton-tableau.actif { border-color: #9a9a9a !important; background: #fff !important; }
  .ralenti { color: #b05000; font-weight: bold; }
  .zoom { position: absolute; top: 6px; left: 6px; display: flex; gap: 2px; align-items: center; background: rgba(255,255,255,.85); border: 1px solid #aaa; padding: 2px; font-size: 12px; }
  .zoom button { min-width: 28px; height: 24px; padding: 0 4px; border: 1px solid #bbb; background: #fff; }
  .zoom span { padding: 0 6px; color: #333; }
  .suppr { width: 22px; padding: 0 !important; text-align: center !important; }
  .suppr button { border: none; background: none; color: #b00; font-size: 15px; line-height: 1; padding: 1px 4px; visibility: hidden; }
  tr:hover .suppr button, tr.courante .suppr button { visibility: visible; }
  .astuce { font-size: 12px; color: #666; padding: 4px 6px; margin: 0; }
  @media (max-width: 799px) {
    .tableau { position: absolute; right: 0; top: 0; bottom: 0; z-index: 4; box-shadow: -3px 0 10px #0003; width: min(300px, 80vw) !important; }
    .centre { position: relative; }
  }
  .options input[type='number'] { width: 48px; }
  .court { width: 60px; }
  .sep { width: 1px; height: 22px; background: #ccc; }
  .aide { color: #1d4f91; margin-left: 8px; flex: 1 1 200px; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .actif { background: #ffd6d6; font-weight: bold; }
  .traiter { font-weight: bold; }
  .cache { display: none; }
  .etape.fait::after { content: ' ✓'; color: #080; }
  .guide { position: absolute; top: 84px; left: 50%; transform: translateX(-50%); width: min(640px, 94vw); max-height: 80vh; overflow: auto; background: #fff; border: 1px solid #888; box-shadow: 0 6px 24px #0005; padding: 12px 20px; z-index: 5; line-height: 1.45; }
  .guide h2 { font-size: 17px; margin: 4px 0 8px; }
  .guide li { margin-bottom: 6px; }
  .guide .note { color: #555; font-size: 13px; }
  .rouge { color: #c00; }
  .centre { flex: 1; display: flex; min-height: 0; }
  .ecran { flex: 1; position: relative; min-width: 0; background: #222; }
  .ecran video { position: absolute; width: 1px; height: 1px; opacity: 0; pointer-events: none; }
  .ecran canvas { position: absolute; inset: 0; width: 100%; height: 100%; touch-action: none; }
  .ecran canvas.loupe { inset: auto; width: 160px; height: 160px; border: 2px solid #ff0; pointer-events: none; }
  .vide { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; color: #eee; gap: 8px; }
  .vide .note { color: #bbb; font-size: 13px; }
  .tableau { width: 300px; overflow: auto; background: #fff; border-left: 1px solid #bbb; font-size: 13px; }
  .tableau table { border-collapse: collapse; width: 100%; }
  .tableau th, .tableau td { border: 1px solid #ddd; padding: 1px 4px; text-align: right; }
  .tableau th { background: #eee; position: sticky; top: 0; }
  .tableau .unites th { top: 20px; font-weight: normal; color: #555; }
  .tableau tr.courante td { background: #fff3c4; }
  .commandes { display: flex; gap: 2px; }
  .commandes button { width: 34px; height: 30px; padding: 0; display: flex; align-items: center; justify-content: center; }
  .commandes button.lecture { width: 42px; }
  .commandes svg { width: 18px; height: 18px; fill: #1d4f91; }
  .commandes button:disabled svg { fill: #aaa; }
  .curseur { flex: 1; min-width: 160px; position: relative; display: flex; }
  .curseur input { flex: 1; margin: 0; }
  .bulle { position: absolute; bottom: 26px; transform: translateX(-50%); background: #1d4f91; color: #fff; font-size: 12px; padding: 2px 7px; border-radius: 4px; white-space: nowrap; pointer-events: none; opacity: 0; transition: opacity .15s; }
  .bulle::after { content: ''; position: absolute; left: 50%; top: 100%; margin-left: -5px; border: 5px solid transparent; border-top-color: #1d4f91; }
  .curseur:hover .bulle, .curseur.actif .bulle { opacity: 1; }
  .gris { color: #666; font-size: 12px; }
  .message-erreur { position: absolute; bottom: 44px; left: 50%; transform: translateX(-50%); background: #fde; border: 1px solid #c00; padding: 6px 12px; color: #900; }
</style>
