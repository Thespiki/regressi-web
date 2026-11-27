<script lang="ts">
  /**
   * Fenêtre « Graphe 3D » (graph3D.pas) : z en fonction de x, avec y une variable de la page
   * courante, ou une constante / un paramètre (une courbe par page). Rotation à la souris.
   */
  import { app } from '../state.svelte';
  import { ICONES } from '../icons';
  import { formatNombre } from '../format';

  let canvas: HTMLCanvasElement | undefined = $state();
  let zone: HTMLDivElement | undefined = $state();
  let taille = $state({ w: 800, h: 500 });
  let choix = $state(false);
  let nomX = $state('');
  let nomY = $state('');
  let nomZ = $state('');
  // Vue initiale et limites de rotation de Regressi
  let azimut = $state(0.1);
  let elevation = $state(0.1);
  let clic: { x: number; y: number; a: number; e: number } | null = null;
  let docVu: unknown = null;

  $effect(() => {
    const ws = app.ws;
    if (!ws || docVu === app.doc) return;
    docVu = app.doc;
    const vars = ws.variables;
    const consts = ws.grandeurs.filter((g) => g.kind === 'constante' || g.kind === 'parametre');
    nomX = vars[0]?.nom ?? '';
    nomZ = vars[1]?.nom ?? '';
    nomY = consts[0]?.nom ?? vars[2]?.nom ?? '';
  });

  const choixY = $derived.by(() => {
    app.version;
    return app.ws?.grandeurs.filter((g) => g.kind === 'variable' || g.kind === 'constante' || g.kind === 'parametre') ?? [];
  });

  /** Points de chaque courbe et étendue (0 toujours inclus, comme Regressi) */
  const donnees = $derived.by(() => {
    app.version;
    const ws = app.ws, doc = app.doc;
    if (!ws || !doc) return null;
    const gx = ws.byName(nomX), gy = ws.byName(nomY), gz = ws.byName(nomZ);
    if (!gx || !gy || !gz || gx.kind !== 'variable' || gz.kind !== 'variable') return null;
    const parPage = gy.kind !== 'variable';
    const courbes: { pts: [number, number, number][]; courante: boolean }[] = [];
    const pages = parPage ? doc.pages.map((_, p) => p) : [app.page];
    for (const p of pages) {
      const X = ws.colonne(p, gx), Z = ws.colonne(p, gz);
      const Y = parPage ? null : ws.colonne(p, gy);
      const yc = parPage ? ws.valeur(p, gy) : NaN;
      if (!X || !Z) continue;
      const pts: [number, number, number][] = [];
      for (let i = 0; i < doc.pages[p].nmes; i++) {
        const y = Y ? Y[i] : yc;
        if (Number.isFinite(X[i]) && Number.isFinite(y) && Number.isFinite(Z[i])) pts.push([X[i], y, Z[i]]);
      }
      courbes.push({ pts, courante: p === app.page });
    }
    const etendue = (k: 0 | 1 | 2): [number, number] => {
      let a = Infinity, b = -Infinity;
      for (const c of courbes) for (const q of c.pts) { a = Math.min(a, q[k]); b = Math.max(b, q[k]); }
      if (!Number.isFinite(a)) return [0, 1];
      if (a > 0) a = 0;
      if (b < 0) b = 0;
      if (a === b) b = a + 1;
      return [a, b];
    };
    const et = (g: typeof gx) => (g.unite ? `${g.nom} (${g.unite})` : g.nom);
    return { courbes, parPage, bornes: [etendue(0), etendue(1), etendue(2)], noms: [et(gx), et(gy), et(gz)] };
  });

  $effect(() => {
    if (!zone) return;
    const ro = new ResizeObserver(([e]) => (taille = { w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(zone);
    return () => ro.disconnect();
  });

  $effect(() => {
    const d = donnees;
    const { w, h } = taille;
    const A = azimut, E = elevation;
    if (!canvas || w < 50 || h < 50) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
    if (!d) {
      ctx.fillStyle = '#a00';
      ctx.font = '14px "Segoe UI", system-ui, sans-serif';
      ctx.fillText('Choisir x et z parmi les variables (Coord.)', 20, 30);
      return;
    }
    const [[x0, x1], [y0, y1], [z0, z1]] = d.bornes;
    // Cube unité centré, x vers la droite, y en profondeur, z vers le haut ; perspective légère
    const DISTANCE = 4;
    const proj = (x: number, y: number, z: number): [number, number] => {
      const u = (x - x0) / (x1 - x0) - 0.5, v = (y - y0) / (y1 - y0) - 0.5, s = (z - z0) / (z1 - z0) - 0.5;
      const xr = u * Math.cos(A) - v * Math.sin(A);
      const yr = u * Math.sin(A) + v * Math.cos(A);
      const prof = yr * Math.cos(E) + s * Math.sin(E);
      const haut = s * Math.cos(E) - yr * Math.sin(E);
      const k = DISTANCE / (DISTANCE + prof);
      return [xr * k, haut * k];
    };
    const ech = Math.min(w, h) * 0.62;
    const ecran = (x: number, y: number, z: number): [number, number] => {
      const [a, b] = proj(x, y, z);
      return [w / 2 + a * ech, h / 2 - b * ech];
    };
    ctx.lineWidth = 1;
    // Boîte
    ctx.strokeStyle = '#ddd';
    const coins = [x0, x1].flatMap((x) => [y0, y1].flatMap((y) => [z0, z1].map((z) => [x, y, z] as const)));
    coins.forEach((a, ia) => coins.forEach((b, ib) => {
      const diff = (a[0] !== b[0] ? 1 : 0) + (a[1] !== b[1] ? 1 : 0) + (a[2] !== b[2] ? 1 : 0);
      if (diff !== 1 || ia > ib) return;
      const [p, q] = ecran(...a), [r, s] = ecran(...b);
      ctx.beginPath();
      ctx.moveTo(p, q);
      ctx.lineTo(r, s);
      ctx.stroke();
    }));
    // Axes passant par l'origine, gradués à leurs extrémités
    ctx.strokeStyle = '#000';
    ctx.fillStyle = '#000';
    ctx.font = '13px "Segoe UI", system-ui, sans-serif';
    const axes: [[number, number, number], [number, number, number], string, number, number][] = [
      [[x0, 0, 0], [x1, 0, 0], d.noms[0], x0, x1],
      [[0, y0, 0], [0, y1, 0], d.noms[1], y0, y1],
      [[0, 0, z0], [0, 0, z1], d.noms[2], z0, z1],
    ];
    for (const [a, b, nom, mi, ma] of axes) {
      const [p, q] = ecran(...a), [r, s] = ecran(...b);
      ctx.beginPath();
      ctx.moveTo(p, q);
      ctx.lineTo(r, s);
      ctx.stroke();
      const ang = Math.atan2(s - q, r - p);
      ctx.beginPath();
      ctx.moveTo(r, s);
      ctx.lineTo(r - 9 * Math.cos(ang - 0.35), s - 9 * Math.sin(ang - 0.35));
      ctx.lineTo(r - 9 * Math.cos(ang + 0.35), s - 9 * Math.sin(ang + 0.35));
      ctx.closePath();
      ctx.fill();
      ctx.textAlign = 'left';
      ctx.fillText(nom, r + 6, s - 4);
      ctx.fillStyle = '#666';
      ctx.font = '11px "Segoe UI", system-ui, sans-serif';
      if (mi !== 0) ctx.fillText(formatNombre(mi), p + 3, q + 12);
      ctx.fillText(formatNombre(ma), r + 6, s + 12);
      ctx.fillStyle = '#000';
      ctx.font = '13px "Segoe UI", system-ui, sans-serif';
    }
    // Courbes
    for (const c of d.courbes) {
      ctx.strokeStyle = d.parPage && c.courante ? '#d00000' : '#0000ff';
      ctx.lineWidth = d.parPage && c.courante ? 2 : 1;
      ctx.beginPath();
      c.pts.forEach((q, i) => {
        const [p, r] = ecran(...q);
        if (i === 0) ctx.moveTo(p, r);
        else ctx.lineTo(p, r);
      });
      ctx.stroke();
    }
  });

  function appuie(e: MouseEvent) {
    clic = { x: e.clientX, y: e.clientY, a: azimut, e: elevation };
  }

  function bouge(e: MouseEvent) {
    if (!clic || !(e.buttons & 1)) return;
    // FormMouseMove de graph3D.pas
    azimut = Math.max(-1.3, Math.min(1.3, clic.a + (1.1 * (e.clientX - clic.x)) / taille.w));
    elevation = Math.max(-0.3, Math.min(0.8, clic.e + (0.6 * (e.clientY - clic.y)) / taille.h));
  }

  function copier() {
    canvas?.toBlob((b) => {
      if (b && navigator.clipboard && 'ClipboardItem' in window) {
        navigator.clipboard.write([new ClipboardItem({ 'image/png': b })]).then(
          () => app.info('Graphe copié dans le presse-papiers'),
          () => app.info('Copie impossible dans ce navigateur', 'erreur'),
        );
      }
    });
  }
</script>

<svelte:window onmouseup={() => (clic = null)} />

<div class="fenetre">
  <div class="boutons compacts">
    <button class="bouton" class:actif={choix} onclick={() => (choix = !choix)}>{@html ICONES.coord}Coord.</button>
    <button class="bouton" onclick={() => { azimut = 0.1; elevation = 0.1; }}>{@html ICONES.auto}Vue initiale</button>
    <span class="sep"></span>
    <button class="bouton" onclick={copier}>{@html ICONES.copiergr}Copier gr.</button>
    <span class="aide">Faire glisser la souris pour tourner le graphe</span>
  </div>
  {#if choix}
    <div class="coord3d">
      <label>x <select bind:value={nomX}>{#each app.ws?.variables ?? [] as g}<option>{g.nom}</option>{/each}</select></label>
      <label>y <select bind:value={nomY}>{#each choixY as g}<option>{g.nom}</option>{/each}</select></label>
      <label>z <select bind:value={nomZ}>{#each app.ws?.variables ?? [] as g}<option>{g.nom}</option>{/each}</select></label>
      <span class="aide">y constante ou paramètre : une courbe par page (page courante en rouge)</span>
    </div>
  {/if}
  <div class="graphe-canvas" bind:this={zone}>
    <canvas bind:this={canvas} onmousedown={appuie} onmousemove={bouge} style="cursor: grab"></canvas>
  </div>
</div>

<style>
  .coord3d { display: flex; gap: 14px; align-items: center; padding: 4px 10px; background: #f6f6f6; border-bottom: 1px solid #ccc; font-size: 14px; }
  .aide { font-size: 12px; color: #555; padding: 0 8px; }
</style>
