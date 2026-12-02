<script lang="ts">
  /** Fenêtre « Fourier » : spectre des variables (graphfft.pas). */
  import { app } from '../state.svelte';
  import { ICONES } from '../icons';
  import { bornesAuto, dessiner, type Courbe, type Repere } from '../graph/plot';
  import { formatNombre } from '../format';
  import {
    chercheRaies, fourier, getMaxiFFT, nmesMax, puiss2Sup, NOMS_FENETRES, type Fenetre, type Spectre,
  } from '../../core/fourier/fft';

  const COULEURS = ['#0000ff', '#ff0000', '#008000', '#800080', '#808000', '#008080', '#000080'];

  let canvas: HTMLCanvasElement | undefined = $state();
  let canvasT: HTMLCanvasElement | undefined = $state();
  let zone: HTMLDivElement | undefined = $state();
  let zoneT: HTMLDivElement | undefined = $state();
  let taille = $state({ w: 800, h: 400 });
  let tailleT = $state({ w: 800, h: 200 });
  let repere: Repere | null = null;
  let repereT: Repere | null = null;
  let survol = $state<{ f: number; a: number; nom: string } | null>(null);

  // Options (OptionsFFTDlg)
  let fenetre = $state<Fenetre>('rectangulaire');
  let ordonnee = $state<'amplitude' | 'puissance' | 'reduite'>('amplitude');
  let decibel = $state(false);
  let minDb = $state(-60);
  let continu = $state(false);
  let echelleAuto = $state(false);
  let zeros = $state(false);
  let precision = $state(5); // ‰ mini des harmoniques
  let valeursRaies = $state(false);
  let options = $state(false);
  let temps = $state(true);
  let tableau = $state(false);
  let choisis = $state<string[]>([]);
  /** zone de calcul (indices) : null = toutes les mesures */
  let zoneCalcul = $state<{ debut: number; fin: number } | null>(null);
  let glisse = $state<'debut' | 'fin' | null>(null);
  let fichierVu: unknown = null;

  $effect(() => {
    const ws = app.ws;
    if (!ws || !app.doc) return;
    if (fichierVu !== app.doc) {
      fichierVu = app.doc;
      const vars = ws.variables;
      choisis = vars[1] ? [vars[1].nom] : [];
      zoneCalcul = null;
    }
  });
  $effect(() => {
    app.page;
    zoneCalcul = null;
  });

  interface Calcul {
    nom: string;
    unite: string;
    couleur: string;
    s: Spectre;
    nbre: number;
    amplitudeMax: number;
    y: Float64Array;
    raies: { f: number; a: number }[];
  }

  const calculs = $derived.by((): { liste: Calcul[]; nomT: string; uniteT: string; T?: Float64Array; debut: number; fin: number } => {
    app.version;
    const ws = app.ws;
    const vide = { liste: [], nomT: '', uniteT: '' as string, debut: 0, fin: 0 };
    if (!ws || !app.doc) return vide;
    const tG = ws.variables[0];
    const T = tG ? ws.colonne(app.page, tG) : undefined;
    const N = app.doc.pages[app.page]?.nmes ?? 0;
    if (!T || N < 8) return vide;
    let debut = zoneCalcul?.debut ?? 0;
    let fin = zoneCalcul?.fin ?? N - 1;
    if (fin - debut < 8) {
      debut = 0;
      fin = N - 1;
    }
    const maxi = nmesMax(N);
    const liste: Calcul[] = [];
    choisis.forEach((nom, k) => {
      const g = ws.byName(nom);
      const X = g ? ws.colonne(app.page, g) : undefined;
      if (!g || !X || g === tG) return;
      let ok = true;
      for (let i = debut; i <= fin; i++) if (!Number.isFinite(X[i])) ok = false;
      if (!ok) return;
      const s = fourier(debut, fin, maxi, T, X, 'spectre', fenetre, zeros);
      const amplitudeMax = getMaxiFFT(s.nbreF / 2, s.xa);
      let nbre = s.nbreF / 2;
      if (echelleAuto) {
        const harmMax = (precision / 1000) * amplitudeMax;
        while (nbre > 1 && s.xa[nbre] < harmMax) nbre--;
        nbre = Math.min(s.nbreF / 2, puiss2Sup(nbre));
      }
      const y = new Float64Array(nbre);
      for (let i = 0; i < nbre; i++) {
        let v = s.xa[i];
        if (ordonnee === 'reduite' && i > 0) v /= amplitudeMax;
        if (ordonnee === 'puissance') v *= v;
        if (decibel) {
          const ref = ordonnee === 'reduite' ? 1 : ordonnee === 'puissance' ? amplitudeMax * amplitudeMax : amplitudeMax;
          v = (ordonnee === 'puissance' ? 10 : 20) * Math.log10(v / ref);
          if (!(v > minDb)) v = minDb;
        }
        y[i] = v;
      }
      if (!continu) y[0] = NaN;
      liste.push({
        nom, unite: g.unite, couleur: COULEURS[k % COULEURS.length], s, nbre, amplitudeMax, y,
        raies: chercheRaies(s.f, s.xa, nbre, precision / 1000),
      });
    });
    return { liste, nomT: tG.nom, uniteT: tG.unite, T, debut, fin };
  });

  const nomFrequence = $derived.by(() => {
    const u = calculs.uniteT;
    const inverse: Record<string, string> = { s: 'Hz', ms: 'kHz', 'µs': 'MHz', m: 'm⁻¹' };
    return u ? `f/${inverse[u] ?? `(1/${u})`}` : 'f';
  });

  function observer(el: HTMLDivElement | undefined, set: (v: { w: number; h: number }) => void) {
    if (!el) return;
    const ro = new ResizeObserver(([e]) => set({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }
  $effect(() => observer(zone, (v) => (taille = v)));
  $effect(() => observer(zoneT, (v) => (tailleT = v)));

  function preparer(c: HTMLCanvasElement, w: number, h: number) {
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return ctx;
  }

  // Spectre
  $effect(() => {
    const c = calculs;
    const { w, h } = taille;
    if (!canvas || w < 50 || h < 50) return;
    const ctx = preparer(canvas, w, h);
    const courbes: Courbe[] = c.liste.map((k) => ({
      x: k.s.f.subarray(0, k.nbre), y: k.y, couleur: k.couleur, points: false, ligne: decibel, spectre: !decibel, nomY: k.nom,
    }));
    const xmax = Math.max(1e-30, ...c.liste.map((k) => k.s.f[k.nbre - 1]));
    let [ymin, ymax] = bornesAuto(courbes.map((k) => k.y), true);
    if (!decibel) {
      ymin = Math.min(0, ymin);
      ymax = ymax > 0 ? ymax * 1.05 : 1;
    }
    const nomY = c.liste.length === 1
      ? (ordonnee === 'reduite' ? `${c.liste[0].nom}/${c.liste[0].nom}max` : c.liste[0].unite ? `${c.liste[0].nom}/${c.liste[0].unite}` : c.liste[0].nom) + (decibel ? ' (dB)' : '')
      : c.liste.map((k) => k.nom).join(' ; ');
    repere = dessiner(ctx, w, h, { nomX: nomFrequence, nomY, xmin: 0, xmax, ymin, ymax }, courbes);
    // croix au sommet des raies et valeurs des pics
    if (!repere) return;
    const r = repere;
    ctx.save();
    ctx.font = '13px "Segoe UI", system-ui, sans-serif';
    for (const k of c.liste) {
      ctx.strokeStyle = k.couleur;
      ctx.fillStyle = k.couleur;
      if (valeursRaies) {
        const tri = [...k.raies].sort((a, b) => b.a - a.a).slice(0, 12);
        ctx.textAlign = 'center';
        for (const p of tri) {
          const idx = Math.round(p.f / k.s.f[1]);
          const v = k.y[idx];
          if (!Number.isFinite(v)) continue;
          ctx.fillText(formatNombre(p.f, 3), r.versEcranX(p.f), r.versEcranY(v) - 6);
        }
      }
    }
    ctx.restore();
  });

  // Graphe temporel avec la zone de calcul
  $effect(() => {
    const c = calculs;
    const g = glisse;
    const { w, h } = tailleT;
    if (!temps || !canvasT || w < 50 || h < 50 || !c.T) return;
    const ctx = preparer(canvasT, w, h);
    const ws = app.ws!;
    const courbes: Courbe[] = c.liste.map((k) => ({
      x: c.T!, y: ws.colonne(app.page, ws.byName(k.nom)!)!, couleur: k.couleur, points: false, ligne: true, nomY: k.nom,
    }));
    const [xmin, xmax] = bornesAuto([c.T], true);
    const [ymin, ymax] = bornesAuto(courbes.map((k) => k.y), true);
    repereT = dessiner(ctx, w, h, { nomX: c.uniteT ? `${c.nomT}/${c.uniteT}` : c.nomT, nomY: '', xmin, xmax, ymin, ymax }, courbes);
    const r = repereT;
    ctx.save();
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = '#000';
    for (const cote of ['debut', 'fin'] as const) {
      const px = g === cote && posGlisse !== null ? posGlisse : r.versEcranX(c.T[cote === 'debut' ? c.debut : c.fin]);
      ctx.beginPath();
      ctx.moveTo(Math.round(px) + 0.5, r.haut);
      ctx.lineTo(Math.round(px) + 0.5, r.bas);
      ctx.stroke();
    }
    ctx.restore();
  });

  let posGlisse = $state<number | null>(null);

  function sourisT(e: MouseEvent) {
    if (!repereT || !canvasT || !calculs.T) return;
    const px = e.clientX - canvasT.getBoundingClientRect().left;
    if (e.type === 'mousedown') {
      const d = Math.abs(px - repereT.versEcranX(calculs.T[calculs.debut]));
      const f = Math.abs(px - repereT.versEcranX(calculs.T[calculs.fin]));
      if (Math.min(d, f) < 10) {
        glisse = d < f ? 'debut' : 'fin';
        posGlisse = px;
        e.preventDefault();
      }
    } else if (glisse) posGlisse = px;
  }

  function relache() {
    if (!glisse || !repereT || !calculs.T || posGlisse === null) {
      glisse = null;
      return;
    }
    const t = repereT.versMondeX(posGlisse);
    const T = calculs.T;
    let best = 0;
    for (let i = 0; i < T.length; i++) if (Math.abs(T[i] - t) < Math.abs(T[best] - t)) best = i;
    const z = { debut: calculs.debut, fin: calculs.fin };
    z[glisse] = best;
    if (z.fin < z.debut) [z.debut, z.fin] = [z.fin, z.debut];
    zoneCalcul = z.fin - z.debut >= 8 ? z : null;
    glisse = null;
    posGlisse = null;
  }

  function survolSpectre(e: MouseEvent) {
    if (!repere || !canvas) return;
    const rect = canvas.getBoundingClientRect();
    const fx = repere.versMondeX(e.clientX - rect.left);
    let best: { f: number; a: number; nom: string } | null = null;
    let dist = Infinity;
    for (const k of calculs.liste) {
      for (const p of k.raies) {
        const d = Math.abs(p.f - fx);
        if (d < dist) {
          dist = d;
          best = { ...p, nom: k.nom };
        }
      }
    }
    survol = best && Math.abs(repere.versEcranX(best.f) - (e.clientX - rect.left)) < 30 ? best : null;
  }

  function basculer(nom: string) {
    choisis = choisis.includes(nom) ? choisis.filter((n) => n !== nom) : [...choisis, nom];
  }

  function copier() {
    canvas?.toBlob((b) => {
      if (b && navigator.clipboard && 'ClipboardItem' in window) {
        navigator.clipboard.write([new ClipboardItem({ 'image/png': b })]).then(
          () => app.info('Spectre copié dans le presse-papiers'),
          () => app.info('Copie impossible dans ce navigateur', 'erreur'),
        );
      }
    });
  }

  const unite = (nom: string) => app.ws?.byName(nom)?.unite ?? '';
</script>

<svelte:window onmouseup={relache} />

<div class="fenetre">
  <div class="boutons compacts">
    <button class="bouton" class:actif={options} onclick={() => (options = !options)}>{@html ICONES.outils}Options</button>
    <button class="bouton" title="Choix de la fenêtre de calcul" onclick={() => (options = true)}>{@html ICONES.fourier}Fenêtre : {NOMS_FENETRES[fenetre]}</button>
    <button class="bouton" class:actif={zoneCalcul !== null} title="Zone de calcul de la FFT : déplacer les traits pointillés du graphe temporel ; cliquer pour revenir à tout le signal" onclick={() => (zoneCalcul = null)}>{@html ICONES.coord}Limite</button>
    <span class="sep"></span>
    <button class="bouton" onclick={() => app.version++}>{@html ICONES.auto}Auto</button>
    <button class="bouton" class:actif={tableau} title="Tableau des harmoniques" onclick={() => (tableau = !tableau)}>{@html ICONES.expressions}Tableau</button>
    <button class="bouton" class:actif={temps} title="Graphe temporel" onclick={() => (temps = !temps)}>{@html ICONES.graphe}Temps</button>
    <button class="bouton" onclick={copier}>{@html ICONES.copiergr}Copier gr.</button>
    {#if calculs.liste[0]}
      <span class="info-fft">
        Durée d'analyse {formatNombre(calculs.T ? ((calculs.T[calculs.fin] - calculs.T[calculs.debut]) / (calculs.fin - calculs.debut)) * (calculs.fin - calculs.debut + 1) : NaN)} {calculs.uniteT}
        · {calculs.liste[0].s.nbreF} points
      </span>
    {/if}
  </div>
  {#if options}
    <div class="options-fft">
      <fieldset>
        <legend>Fenêtre</legend>
        {#each Object.entries(NOMS_FENETRES) as [k, nom]}
          <label><input type="radio" name="fen" checked={fenetre === k} onchange={() => (fenetre = k as Fenetre)} /> {nom}</label>
        {/each}
      </fieldset>
      <fieldset>
        <legend>Nombre de points</legend>
        <span class="note">S'il n'est pas une puissance de 2 :</span>
        <label><input type="radio" name="zeros" checked={zeros} onchange={() => (zeros = true)} /> complément à zéro (zero padding)</label>
        <label><input type="radio" name="zeros" checked={!zeros} onchange={() => (zeros = false)} /> interpolation</label>
      </fieldset>
      <fieldset>
        <legend>Ordonnée</legend>
        <label><input type="radio" name="ord" checked={ordonnee === 'amplitude'} onchange={() => (ordonnee = 'amplitude')} /> amplitude</label>
        <label><input type="radio" name="ord" checked={ordonnee === 'puissance'} onchange={() => (ordonnee = 'puissance')} /> puissance</label>
        <label><input type="radio" name="ord" checked={ordonnee === 'reduite'} onchange={() => (ordonnee = 'reduite')} /> réduite</label>
        <label><input type="checkbox" bind:checked={decibel} /> en dB, minimum <input type="number" bind:value={minDb} step="10" style="width:4.5em" /></label>
      </fieldset>
      <fieldset>
        <legend>Abscisse</legend>
        <label><input type="checkbox" bind:checked={continu} /> Inclure le continu</label>
        <label><input type="checkbox" bind:checked={echelleAuto} /> Échelle de fréquence automatique</label>
        <label>‰ mini des harmoniques <input type="number" bind:value={precision} min="1" max="100" style="width:4em" /></label>
        <label><input type="checkbox" bind:checked={valeursRaies} /> Affichage de la fréquence des harmoniques</label>
      </fieldset>
    </div>
  {/if}
  <div class="choix-axes">
    {#each app.ws?.variables.slice(1) ?? [] as g}
      <button class:y={choisis.includes(g.nom)} onclick={() => basculer(g.nom)} title="Cliquer pour afficher le spectre de la grandeur">{g.nom}</button>
    {/each}
  </div>
  <div class="fourier-corps">
    <div class="fourier-graphes">
      {#if temps}
        <div class="graphe-canvas temps" bind:this={zoneT}>
          <canvas bind:this={canvasT} onmousedown={sourisT} onmousemove={sourisT}></canvas>
        </div>
      {/if}
      <div class="graphe-canvas" bind:this={zone}>
        <canvas bind:this={canvas} onmousemove={survolSpectre} onmouseleave={() => (survol = null)}></canvas>
        {#if survol}
          <div class="coord-info">f = {formatNombre(survol.f)} ; {survol.nom} = {formatNombre(survol.a)} {unite(survol.nom)}</div>
        {/if}
      </div>
      {#if calculs.liste[0] && calculs.liste[0].s.xa[0] > calculs.liste[0].amplitudeMax / 128}
        <div class="statut">Continu : {calculs.liste[0].nom} = {formatNombre(calculs.liste[0].s.xa[0])} {calculs.liste[0].unite}</div>
      {/if}
    </div>
    {#if tableau}
      <div class="tableau-raies">
        {#each calculs.liste as k}
          <table>
            <thead><tr><th>f</th><th>{k.nom}</th></tr></thead>
            <tbody>
              <tr><td>DC</td><td>{formatNombre(k.s.xa[0])}</td></tr>
              {#each k.raies as p}
                <tr><td>{formatNombre(p.f)}</td><td>{formatNombre(p.a)}</td></tr>
              {/each}
            </tbody>
          </table>
        {/each}
      </div>
    {/if}
  </div>
</div>

<style>
  .fourier-corps { flex: 1; display: flex; min-height: 0; }
  .fourier-graphes { flex: 1; display: flex; flex-direction: column; min-width: 0; }
  .graphe-canvas.temps { flex: 0 0 32%; border-bottom: 1px solid #ccc; }
  .options-fft { display: flex; gap: 12px; padding: 6px 10px; background: #f6f6f6; border-bottom: 1px solid #ccc; flex-wrap: wrap; font-size: 14px; }
  .options-fft fieldset { display: flex; flex-direction: column; gap: 2px; border: 1px solid #ccc; padding: 4px 10px; }
  .info-fft { align-self: center; margin-left: 12px; font-size: 13px; color: #333; }
  .options-fft .note { font-size: 12px; color: #555; }
  .statut { padding: 2px 8px; font-size: 13px; border-top: 1px solid #ccc; background: #f6f6f6; }
  .tableau-raies { max-width: 45%; overflow: auto; border-left: 1px solid #ccc; display: flex; gap: 4px; padding: 4px; }
  .tableau-raies table { border-collapse: collapse; font-size: 13px; }
  .tableau-raies th, .tableau-raies td { border: 1px solid #ddd; padding: 1px 6px; text-align: right; }
  .tableau-raies th { background: #eee; }
</style>
