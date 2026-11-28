<script lang="ts">
  /**
   * Pointage vidéo (Videoffmpeg.pas de Regressi, dans l'esprit de Tracker et Pymecavideo) :
   * la vidéo reste sur l'ordinateur ; on place l'origine, les axes et l'étalon, on clique sur
   * le ou les points de chaque image, puis « Traiter » envoie t, x, y au traitement.
   */
  import { onDestroy, untrack } from 'svelte';
  import { app } from '../state.svelte';
  import { formatNombre, lireNombre } from '../format';
  import {
    cadenceDepuisInstants, clicsParImage, documentPointage, echelle, extremiteAxe, repereDefaut, tableauPointage,
    type Mesures, type Pt, type Repere,
  } from '../../core/pointage/pointage';
  import { luminance, suivreCible, superposerImage } from '../../core/pointage/suivi';
  import { aConvertirDirectement, convertirVideo } from './conversion';

  let { fermer, fichier = null }: { fermer: () => void; fichier?: File | null } = $props();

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
  const nImages = $derived(Math.max(1, Math.floor(duree * cadenceFichier + 1e-6)));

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

  const mesures = $derived<Mesures>({ nPoints, origineMobile, lignes });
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
    if (mesure) {
      const n = enCours.length;
      if (origineMobile && n === 0) return `Image ${image} : cliquez sur l'origine mobile`;
      const j = n - (origineMobile ? 1 : 0) + 1;
      return `Image ${image} : cliquez sur le point${nPoints > 1 ? ' ' + j : ''}${auto ? ' (il sera ensuite suivi automatiquement)' : ''} — Échap pour arrêter`;
    }
    return 'Placez l\'origine, l\'axe des x (tourner) et l\'étalon en les faisant glisser, puis « Mesurer ».';
  });

  // ------------------------------------------------------------------
  // Chargement

  $effect(() => {
    const f = fichier;
    if (f) untrack(() => ouvrir(f));
  });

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
    if (!dejaConverti && aConvertirDirectement(f.name)) return void convertir();
    url = URL.createObjectURL(f);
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
    const f = cadenceConnue ?? (await mesurerCadence(v));
    cadenceFichier = f ?? 30;
    cadenceReelle = f ?? 30;
    if (!f) erreur = 'Cadence non détectée : vérifiez le nombre d\'images par seconde.';
    chargement = '';
    await allerA(0);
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
    const t = Math.min(duree - 1e-3, (image + 0.5) / cadenceFichier);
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
      allerA(Math.floor(v.currentTime * cadenceFichier));
      return;
    }
    lecture = true;
    v.play();
    const boucle = () => {
      if (!lecture || !video) return;
      image = Math.min(nImages - 1, Math.floor(video.currentTime * cadenceFichier));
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
    const s = Math.min(c.clientWidth / largeur, c.clientHeight / hauteur);
    return { s, ox: (c.clientWidth - largeur * s) / 2, oy: (c.clientHeight - hauteur * s) / 2 };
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
    if (!l || !vd || !s || loupe <= 1 || !(mesure || glisse)) return;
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
    void [repere, lignes, enCours, voirAxes, voirPoints, origineMobile, nPoints];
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
    if (!voirAxes) return null;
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
    if (!url || e.button !== 0) return;
    const pos = position(e);
    souris = pos;
    const h = poignee(pos.ex, pos.ey);
    if (h && !(mesure && enCours.length === 0 && false)) {
      if (!mesure || h) {
        glisse = h;
        canvas!.setPointerCapture(e.pointerId);
        return;
      }
    }
    if (mesure) pointer(pos.p);
  }

  function bouge(e: PointerEvent) {
    if (!url) return;
    const pos = position(e);
    souris = pos;
    const p = pos.p;
    if (glisse === 'origine') repere = { ...repere, origine: p };
    else if (glisse === 'axe') repere = { ...repere, angle: Math.atan2(p.y - repere.origine.y, p.x - repere.origine.x) };
    else if (glisse === 'etalon0') repere = { ...repere, etalon: [p, repere.etalon[1]] };
    else if (glisse === 'etalon1') repere = { ...repere, etalon: [repere.etalon[0], p] };
    canvas!.style.cursor = glisse || poignee(pos.ex, pos.ey) ? 'move' : mesure ? 'crosshair' : 'default';
    if (mesure || glisse) dessinerLoupe();
  }

  function relache() {
    glisse = null;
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
    mesure = true;
    enCours = [];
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
    const l = { t: image / cadenceReelle, image, points };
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

  function toutEffacer() {
    if (lignes.length && !confirm('Effacer toutes les mesures ?')) return;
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
      quitter();
    } catch (e) {
      erreur = (e as Error).message;
    }
  }

  function quitter() {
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
    if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      allerA(image + (e.shiftKey ? 10 : 1));
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      allerA(image - (e.shiftKey ? 10 : 1));
    } else if (e.key === 'Escape') {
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

<div class="pointage" role="application" ondragover={(e) => e.preventDefault()} ondrop={deposer}>
  <div class="barre">
    <button onclick={choisirFichier} title="Ouvrir une vidéo de l'ordinateur (elle n'est envoyée nulle part)">Ouvrir vidéo…</button>
    {#if !camera}
      <button onclick={demarrerCamera} title="Filmer avec la webcam">Webcam</button>
    {:else}
      <button class:rouge={enregistre} onclick={enregistrerCamera}>{enregistre ? '■ Arrêter' : '● Enregistrer'}</button>
      <button onclick={arreterCamera}>Fermer webcam</button>
    {/if}
    <span class="sep"></span>
    <button class:actif={mesure} onclick={demarrerMesure} disabled={!url}>{mesure ? 'STOP' : 'Mesurer'}</button>
    <button onclick={annulerPoint} disabled={!lignes.length && !enCours.length} title="Annuler le dernier point (Ctrl+Z)">Annuler point</button>
    <button onclick={toutEffacer} disabled={!lignes.length}>Effacer</button>
    <button onclick={chronophotographie} disabled={lignes.length < 2} title="Image PNG des positions successives superposées">Chronophoto.</button>
    <button class="traiter" onclick={traiter} disabled={lignes.length < 2} title="Envoyer t, x, y au traitement">Traiter</button>
    <button onclick={quitter}>Quitter</button>
    <span class="aide">{chargement || aide}</span>
  </div>

  <div class="options">
    <label title="Nombre de points à pointer sur chaque image">Points/image <input type="number" min="1" max="5" bind:value={nPoints} disabled={lignes.length > 0} /></label>
    <label title="Pour chaque image, on clique d'abord sur l'origine (caméra qui bouge)"><input type="checkbox" bind:checked={origineMobile} disabled={lignes.length > 0} /> Origine mobile</label>
    <label title="Prendre une image sur N">1/ <input type="number" min="1" max="100" bind:value={pas} /></label>
    <label title="Mesures automatiques : après le premier clic, la cible est suivie d'image en image (fond stable, cible contrastée)"><input type="checkbox" bind:checked={auto} /> Mesures automatiques</label>
    <span class="sep"></span>
    <label>Étalon <input class="court" bind:value={longueurTexte} onchange={changerLongueur} /></label>
    <select bind:value={repere.unite}>{#each ['m', 'cm', 'mm', 'km'] as u}<option>{u}</option>{/each}</select>
    <label title="Axe des ordonnées vers le haut de l'image"><input type="checkbox" checked={repere.trigo} onchange={(e) => (repere = { ...repere, trigo: e.currentTarget.checked })} /> Sens trigo.</label>
    <button onclick={() => (repere = { ...repere, angle: 0 })} title="Axes parallèles aux bords de l'image">RàZ axes</button>
    <label><input type="checkbox" bind:checked={voirAxes} /> Axes</label>
    <label><input type="checkbox" bind:checked={voirPoints} /> Points</label>
    <label title="Facteur d'agrandissement de la loupe (1 : sans loupe)">Loupe <input type="number" min="1" max="8" bind:value={loupe} /></label>
    <label title="Incertitude-type de pointage, en pixels">u(pointé) <input type="number" min="0" max="20" bind:value={incertPixels} /> px</label>
    <label title="Cadence de prise de vue (vidéo au ralenti : cadence réelle)">Images/s <input class="court" type="number" min="1" step="any" bind:value={cadenceReelle} /></label>
    <label title="Correction obturateur déroulant : décalage entre le haut et le bas de l'image, en ms (négatif si la caméra est retournée)">Obturateur <input class="court" type="number" step="any" bind:value={obturateurMs} /> ms</label>
  </div>

  <div class="centre">
    <div class="ecran" bind:this={zone}>
      <!-- svelte-ignore a11y_media_has_caption -->
      <video bind:this={video} src={url || undefined} onloadedmetadata={metadonnees} onerror={erreurLecture} preload="auto" playsinline muted></video>
      <canvas bind:this={canvas} onpointerdown={appuie} onpointermove={bouge} onpointerup={relache} onpointerleave={() => (souris = null)}></canvas>
      {#if !url && !camera}
        <div class="vide">
          <p>Ouvrez une vidéo (MP4, WebM…) ou glissez-la ici.</p>
          <p class="note">La vidéo est lue par le navigateur, sur cet ordinateur : elle n'est envoyée sur aucun serveur.</p>
          <button onclick={choisirFichier}>Ouvrir une vidéo…</button>
        </div>
      {/if}
      {#if souris && loupe > 1 && (mesure || glisse)}
        <canvas class="loupe" width="160" height="160" bind:this={loupeCanvas} style:left="{Math.min(souris.ex + 20, (canvas?.clientWidth ?? 400) - 170)}px" style:top="{Math.max(souris.ey - 180, 4)}px"></canvas>
      {/if}
    </div>
    <div class="tableau">
      <table>
        <thead>
          <tr>{#each tableau?.noms ?? ['t', 'x', 'y'] as n}<th>{n}</th>{/each}</tr>
          <tr class="unites">{#each tableau?.unites ?? ['s', repere.unite, repere.unite] as u}<th>{u}</th>{/each}</tr>
        </thead>
        <tbody>
          {#if tableau}
            {#each tableau.colonnes[0] as _, i}
              <tr class:courante={lignes[i]?.image === image} onclick={() => allerA(lignes[i].image)}>
                {#each tableau.colonnes as c}<td>{formatNombre(c[i])}</td>{/each}
              </tr>
            {/each}
          {/if}
        </tbody>
      </table>
    </div>
  </div>

  <div class="defilement">
    <button onclick={() => allerA(0)} disabled={!url} title="Début">⏮</button>
    <button onclick={() => allerA(image - pas)} disabled={!url} title="Image précédente (←)">◀</button>
    <button onclick={lire} disabled={!url}>{lecture ? '⏸' : '▶'}</button>
    <button onclick={() => allerA(image + pas)} disabled={!url} title="Image suivante (→)">▶|</button>
    <button onclick={() => allerA(nImages - 1)} disabled={!url} title="Fin">⏭</button>
    <input type="range" min="0" max={nImages - 1} value={image} oninput={(e) => allerA(Number(e.currentTarget.value))} disabled={!url} />
    <span>Image {image}/{nImages - 1} — t = {formatNombre(image / cadenceReelle)} s</span>
    <span class="gris">{largeur}×{hauteur}, {formatNombre(cadenceFichier)} images/s, échelle {Number.isFinite(k) ? formatNombre(k) : '?'} {repere.unite}/pixel — {lignes.length} image(s) pointée(s)</span>
  </div>
  {#if erreur}<div class="message-erreur">{erreur} <button onclick={() => (erreur = '')}>OK</button></div>{/if}
</div>

<style>
  .pointage { position: fixed; inset: 0; z-index: 900; background: #f0f0f0; display: flex; flex-direction: column; font-size: 14px; }
  .barre, .options, .defilement { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; padding: 4px 8px; border-bottom: 1px solid #ccc; background: #fafafa; }
  .options { background: #f3f3f3; font-size: 13px; }
  .options input[type='number'] { width: 48px; }
  .court { width: 60px; }
  .sep { width: 1px; height: 22px; background: #ccc; }
  .aide { color: #1d4f91; margin-left: 8px; flex: 1 1 200px; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .actif { background: #ffd6d6; font-weight: bold; }
  .traiter { font-weight: bold; }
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
  .defilement input[type='range'] { flex: 1; min-width: 160px; }
  .gris { color: #666; font-size: 12px; }
  .message-erreur { position: absolute; bottom: 44px; left: 50%; transform: translateX(-50%); background: #fde; border: 1px solid #c00; padding: 6px 12px; color: #900; }
</style>
