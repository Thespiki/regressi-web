<script lang="ts">
  /**
   * Fichier > Nouveau > Image (interfMain.pas de Regressi) : lecture d'intensité lumineuse le
   * long d'un segment d'une photo (interférences, diffraction), mesure de distance avec une
   * échelle. « Traiter » envoie x et l'intensité au traitement.
   */
  import { onDestroy, untrack } from 'svelte';
  import { app } from '../state.svelte';
  import { formatNombre, lireNombre } from '../format';
  import { profilIntensite, type Profil } from '../../core/pointage/profil';
  import { documentDepuisTableau } from '../../core/io/texte';
  import { makeSection } from '../../core/rw3/sections';
  import type { Pt } from '../../core/pointage/pointage';

  let { fermer, fichier = null }: { fermer: () => void; fichier?: File | null } = $props();

  const UNITES: [string, number][] = [['m', 1], ['mm', 1e-3], ['µm', 1e-6]];

  let canvas: HTMLCanvasElement | undefined = $state();
  let graphe: HTMLCanvasElement | undefined = $state();
  let zone: HTMLDivElement | undefined = $state();
  let video: HTMLVideoElement | undefined = $state();
  let nom = $state('');
  let largeur = $state(0);
  let hauteur = $state(0);
  let pixels: Uint8ClampedArray | null = null;
  let bitmap: ImageBitmap | HTMLCanvasElement | null = null;
  let version = $state(0);

  let debut = $state<Pt>({ x: 0, y: 0 });
  let fin = $state<Pt>({ x: 0, y: 0 });
  let etalon = $state<[Pt, Pt]>([{ x: 0, y: 0 }, { x: 0, y: 0 }]);
  let longueurTexte = $state('1');
  let unite = $state('mm');
  let enPixels = $state(false);
  let moyenne = $state(2);
  let gamma = $state(1);
  let canaux = $state({ L: true, R: false, V: false, B: false });
  let soustraireMin = $state(false);
  let glisse = $state<'debut' | 'fin' | 'e0' | 'e1' | null>(null);
  let erreur = $state('');
  let flux: MediaStream | null = null;
  let camera = $state(false);

  const dimPixel = $derived.by(() => {
    if (enPixels) return 1;
    const l = lireNombre(longueurTexte) * (UNITES.find((u) => u[0] === unite)?.[1] ?? 1);
    const d = Math.hypot(etalon[1].x - etalon[0].x, etalon[1].y - etalon[0].y);
    return d > 0 && l > 0 ? l / d : NaN;
  });

  const profil = $derived.by((): Profil | null => {
    void version;
    if (!pixels || !largeur) return null;
    return profilIntensite(pixels, largeur, hauteur, debut, fin, Math.max(0, Math.round(moyenne)), gamma > 0 ? gamma : 1, Number.isFinite(dimPixel) ? dimPixel : 1);
  });

  // ------------------------------------------------------------------
  async function charger(f: File) {
    erreur = '';
    try {
      const b = await createImageBitmap(f);
      installer(b, b.width, b.height, f.name);
    } catch {
      erreur = 'Image illisible (formats acceptés : PNG, JPEG, BMP, GIF, WebP).';
    }
  }

  function installer(b: ImageBitmap | HTMLCanvasElement, w: number, h: number, n: string) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(b, 0, 0);
    pixels = g.getImageData(0, 0, w, h).data;
    bitmap = b;
    largeur = w;
    hauteur = h;
    nom = n;
    debut = { x: Math.round(w * 0.1), y: Math.round(h / 2) };
    fin = { x: Math.round(w * 0.9), y: Math.round(h / 2) };
    etalon = [{ x: Math.round(w * 0.1), y: Math.round(h * 0.85) }, { x: Math.round(w * 0.4), y: Math.round(h * 0.85) }];
    version++;
  }

  function choisir() {
    const i = document.createElement('input');
    i.type = 'file';
    i.accept = 'image/*,.bmp';
    i.onchange = () => i.files?.[0] && charger(i.files[0]);
    i.click();
  }

  $effect(() => {
    const f = fichier;
    if (f) untrack(() => charger(f));
  });

  async function webcam() {
    if (camera) {
      // photo : l'image courante de la webcam
      const v = video!;
      const c = document.createElement('canvas');
      c.width = v.videoWidth;
      c.height = v.videoHeight;
      c.getContext('2d')!.drawImage(v, 0, 0);
      arreterCamera();
      installer(c, c.width, c.height, 'webcam.png');
      return;
    }
    try {
      flux = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      camera = true;
      queueMicrotask(() => {
        if (video) {
          video.srcObject = flux;
          video.play();
        }
      });
    } catch (e) {
      erreur = 'Webcam inaccessible : ' + (e as Error).message;
    }
  }

  function arreterCamera() {
    camera = false;
    flux?.getTracks().forEach((t) => t.stop());
    flux = null;
  }
  onDestroy(arreterCamera);

  // ------------------------------------------------------------------
  function vue() {
    const c = canvas!;
    const s = Math.min(c.clientWidth / largeur, c.clientHeight / hauteur);
    return { s, ox: (c.clientWidth - largeur * s) / 2, oy: (c.clientHeight - hauteur * s) / 2 };
  }
  const ecran = (p: Pt, v = vue()) => ({ x: v.ox + p.x * v.s, y: v.oy + p.y * v.s });

  function dessiner() {
    const c = canvas;
    if (!c || !bitmap || !largeur) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(c.clientWidth * dpr);
    c.height = Math.round(c.clientHeight * dpr);
    const g = c.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#222';
    g.fillRect(0, 0, c.clientWidth, c.clientHeight);
    const v = vue();
    g.drawImage(bitmap, v.ox, v.oy, largeur * v.s, hauteur * v.s);
    const a = ecran(debut, v), b = ecran(fin, v);
    // bande de moyenne
    const selonX = Math.abs(fin.x - debut.x) >= Math.abs(fin.y - debut.y);
    const m = Math.round(moyenne) * v.s;
    g.strokeStyle = 'rgba(0,224,255,0.5)';
    g.setLineDash([4, 3]);
    for (const e of m > 0 ? [-m, m] : []) {
      g.beginPath();
      g.moveTo(a.x + (selonX ? 0 : e), a.y + (selonX ? e : 0));
      g.lineTo(b.x + (selonX ? 0 : e), b.y + (selonX ? e : 0));
      g.stroke();
    }
    g.setLineDash([]);
    g.strokeStyle = '#00e0ff';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(a.x, a.y);
    g.lineTo(b.x, b.y);
    g.stroke();
    g.fillStyle = '#00e0ff';
    for (const p of [a, b]) {
      g.beginPath();
      g.arc(p.x, p.y, 5, 0, 2 * Math.PI);
      g.fill();
    }
    if (!enPixels) {
      const e0 = ecran(etalon[0], v), e1 = ecran(etalon[1], v);
      g.strokeStyle = '#ffd000';
      g.beginPath();
      g.moveTo(e0.x, e0.y);
      g.lineTo(e1.x, e1.y);
      g.stroke();
      for (const p of [e0, e1]) {
        g.beginPath();
        g.arc(p.x, p.y, 5, 0, 2 * Math.PI);
        g.stroke();
      }
      g.fillStyle = '#ffd000';
      g.font = '14px system-ui, sans-serif';
      g.fillText(`${longueurTexte} ${unite}`, (e0.x + e1.x) / 2 + 6, (e0.y + e1.y) / 2 - 6);
    }
  }

  function dessinerProfil() {
    const c = graphe, p = profil;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    const w = c.clientWidth, h = c.clientHeight;
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
    const g = c.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#fff';
    g.fillRect(0, 0, w, h);
    if (!p || p.position.length < 2) return;
    const n = p.position.length;
    const series: [keyof typeof canaux, number[], string][] = [['L', p.L, '#000'], ['R', p.R, '#d00'], ['V', p.V, '#090'], ['B', p.B, '#00d']];
    g.strokeStyle = '#ccc';
    g.strokeRect(30.5, 6.5, w - 40, h - 26);
    g.fillStyle = '#555';
    g.font = '11px system-ui, sans-serif';
    g.fillText('1', 18, 12);
    g.fillText('0', 18, h - 20);
    g.fillText(`${formatNombre(p.position[n - 1])} ${enPixels ? 'pixel' : 'm'}`, w - 80, h - 4);
    for (const [k, s, coul] of series) {
      if (!canaux[k]) continue;
      g.strokeStyle = coul;
      g.lineWidth = 1.2;
      g.beginPath();
      s.forEach((y, i) => {
        const X = 30 + ((w - 40) * i) / (n - 1), Y = 6 + (h - 26) * (1 - y);
        if (i) g.lineTo(X, Y);
        else g.moveTo(X, Y);
      });
      g.stroke();
    }
  }

  $effect(() => {
    void [debut, fin, etalon, moyenne, enPixels, longueurTexte, unite, version];
    dessiner();
  });
  $effect(() => {
    void [profil, canaux.L, canaux.R, canaux.V, canaux.B];
    dessinerProfil();
  });
  $effect(() => {
    if (!zone) return;
    const ro = new ResizeObserver(() => {
      dessiner();
      dessinerProfil();
    });
    ro.observe(zone);
    return () => ro.disconnect();
  });

  // ------------------------------------------------------------------
  function position(e: PointerEvent) {
    const r = canvas!.getBoundingClientRect();
    const v = vue();
    const ex = e.clientX - r.left, ey = e.clientY - r.top;
    return { ex, ey, p: { x: Math.round((ex - v.ox) / v.s), y: Math.round((ey - v.oy) / v.s) } };
  }

  function poignee(ex: number, ey: number): typeof glisse {
    const v = vue();
    const pres = (p: Pt) => {
      const e = ecran(p, v);
      return Math.hypot(e.x - ex, e.y - ey) < 10;
    };
    if (pres(debut)) return 'debut';
    if (pres(fin)) return 'fin';
    if (!enPixels && pres(etalon[0])) return 'e0';
    if (!enPixels && pres(etalon[1])) return 'e1';
    return null;
  }

  function appuie(e: PointerEvent) {
    if (!largeur) return;
    const { ex, ey, p } = position(e);
    glisse = poignee(ex, ey);
    if (!glisse) {
      // nouveau segment : le début ici, la fin suit la souris
      debut = p;
      fin = p;
      glisse = 'fin';
    }
    canvas!.setPointerCapture(e.pointerId);
  }

  function bouge(e: PointerEvent) {
    if (!largeur) return;
    const { ex, ey, p } = position(e);
    const q = { x: Math.max(0, Math.min(largeur - 1, p.x)), y: Math.max(0, Math.min(hauteur - 1, p.y)) };
    if (glisse === 'debut') debut = q;
    else if (glisse === 'fin') fin = e.shiftKey ? horizontal(debut, q) : q;
    else if (glisse === 'e0') etalon = [q, etalon[1]];
    else if (glisse === 'e1') etalon = [etalon[0], q];
    canvas!.style.cursor = glisse || poignee(ex, ey) ? 'move' : 'crosshair';
  }

  /** Maj : segment horizontal ou vertical */
  const horizontal = (a: Pt, b: Pt): Pt => (Math.abs(b.x - a.x) >= Math.abs(b.y - a.y) ? { x: b.x, y: a.y } : { x: a.x, y: b.y });

  // ------------------------------------------------------------------
  function traiter() {
    const p = profil;
    if (!p || p.position.length < 2) return void (erreur = 'Tracez un segment sur l\'image');
    if (!enPixels && !Number.isFinite(dimPixel)) return void (erreur = 'Échelle incorrecte');
    const noms = ['x'], unites = [enPixels ? '' : 'm'], colonnes = [p.position];
    const signif = [enPixels ? 'Numéro pixel' : 'Distance'];
    const ajoute = (k: keyof typeof canaux, s: number[], sig: string) => {
      if (!canaux[k]) return;
      const min = soustraireMin ? Math.min(...s.filter(Number.isFinite)) : 0;
      noms.push(k === 'L' ? 'I' : k);
      unites.push('');
      colonnes.push(s.map((v) => v - min));
      signif.push(sig);
    };
    ajoute('L', p.L, 'Intensité');
    ajoute('R', p.R, 'Rouge');
    ajoute('V', p.V, 'Vert');
    ajoute('B', p.B, 'Bleu');
    if (noms.length < 2) return void (erreur = 'Choisissez au moins une couleur (L, R, V, B)');
    const doc = documentDepuisTableau({ noms, unites, colonnes });
    doc.memoGrandeurs = noms.map((n, j) => `'${n}=${signif[j]}`);
    doc.fenetres = [makeSection('£', 'GRAPHE VAR', [], [makeSection('&', 'X', ['x']), makeSection('&', 'Y', [noms[1]]), makeSection('&', 'FICHIER', [nom])])];
    app.recevoirDocument(doc, nom.replace(/\.[^.]*$/, '') + '.rw3');
    fermer();
  }

  function deposer(e: DragEvent) {
    e.preventDefault();
    const f = e.dataTransfer?.files?.[0];
    if (f) charger(f);
  }
</script>

<div class="image-int" role="application" ondragover={(e) => e.preventDefault()} ondrop={deposer}>
  <div class="barre">
    <button onclick={choisir}>Charger image…</button>
    <button onclick={webcam}>{camera ? 'Prendre la photo' : 'Webcam'}</button>
    {#if camera}<button onclick={arreterCamera}>Fermer webcam</button>{/if}
    <span class="sep"></span>
    <button class="traiter" onclick={traiter} disabled={!profil}>Traiter</button>
    <button onclick={fermer}>Fermer</button>
    <span class="aide">Glissez sur l'image pour tracer le segment de mesure (Maj : horizontal/vertical) ; déplacez les extrémités et l'échelle.</span>
  </div>
  <div class="options">
    <label><input type="radio" bind:group={enPixels} value={false} /> Échelle</label>
    <label><input type="radio" bind:group={enPixels} value={true} /> Pixel</label>
    <label>Longueur de l'échelle <input class="court" bind:value={longueurTexte} disabled={enPixels} /></label>
    <select bind:value={unite} disabled={enPixels}>{#each UNITES as [u]}<option>{u}</option>{/each}</select>
    <span class="sep"></span>
    <label title="Moyenne sur ±N pixels de part et d'autre du segment">Lissage ± <input type="number" min="0" max="50" bind:value={moyenne} /> px</label>
    <label title="Intensité = luminance^gamma">Gamma <input class="court" type="number" min="0.1" max="5" step="0.1" bind:value={gamma} /></label>
    <span class="sep"></span>
    Couleurs :
    <label class="L"><input type="checkbox" bind:checked={canaux.L} /> L</label>
    <label class="R"><input type="checkbox" bind:checked={canaux.R} /> R</label>
    <label class="V"><input type="checkbox" bind:checked={canaux.V} /> V</label>
    <label class="B"><input type="checkbox" bind:checked={canaux.B} /> B</label>
    <label title="Zéro de luminosité : on retranche le minimum"><input type="checkbox" bind:checked={soustraireMin} /> Retrancher le minimum</label>
  </div>
  <div class="ecran" bind:this={zone}>
    <canvas bind:this={canvas} onpointerdown={appuie} onpointermove={bouge} onpointerup={() => (glisse = null)}></canvas>
    {#if camera}
      <!-- svelte-ignore a11y_media_has_caption -->
      <video class="direct" bind:this={video} playsinline muted></video>
    {:else if !largeur}
      <div class="vide">
        <p>Chargez une photo (figure d'interférences, de diffraction…) ou glissez-la ici.</p>
        <button onclick={choisir}>Charger image…</button>
      </div>
    {/if}
  </div>
  <canvas class="profil" bind:this={graphe}></canvas>
  <div class="pied">
    {#if profil}{profil.position.length} points, longueur {formatNombre(profil.position[profil.position.length - 1])} {enPixels ? 'pixel' : 'm'}{#if !enPixels}, {formatNombre(dimPixel)} m/pixel{/if}{/if}
    {#if largeur}<span class="gris"> — {nom}, {largeur}×{hauteur}</span>{/if}
  </div>
  {#if erreur}<div class="message-erreur">{erreur} <button onclick={() => (erreur = '')}>OK</button></div>{/if}
</div>

<style>
  .image-int { position: fixed; inset: 0; z-index: 900; background: #f0f0f0; display: flex; flex-direction: column; font-size: 14px; }
  .barre, .options { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; padding: 4px 8px; border-bottom: 1px solid #ccc; background: #fafafa; }
  .options { background: #f3f3f3; font-size: 13px; }
  .options input[type='number'] { width: 52px; }
  .court { width: 60px; }
  .sep { width: 1px; height: 22px; background: #ccc; }
  .aide { color: #1d4f91; flex: 1 1 200px; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .traiter { font-weight: bold; }
  .R { color: #c00; } .V { color: #080; } .B { color: #00c; }
  .ecran { flex: 1; position: relative; min-height: 0; background: #222; }
  .ecran canvas { position: absolute; inset: 0; width: 100%; height: 100%; touch-action: none; cursor: crosshair; }
  .direct { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; background: #000; }
  .vide { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; color: #eee; gap: 8px; }
  .profil { height: 170px; width: 100%; border-top: 1px solid #bbb; }
  .pied { padding: 3px 8px; font-size: 12px; background: #fafafa; border-top: 1px solid #ddd; }
  .gris { color: #666; }
  .message-erreur { position: absolute; bottom: 40px; left: 50%; transform: translateX(-50%); background: #fde; border: 1px solid #c00; padding: 6px 12px; color: #900; }
</style>
