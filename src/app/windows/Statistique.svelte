<script lang="ts">
  /** Fenêtre « Statistique » (statisti.pas) : histogramme et paramètres d'une série. */
  import { app } from '../state.svelte';
  import { ICONES } from '../icons';
  import { dessiner, type Courbe, type Repere } from '../graph/plot';
  import { formatNombre } from '../format';
  import { calculStatistique, classesOccupees, type ModeClasses, type ResultatStat } from '../../core/stat/statistique';
  import { gauss, poisson, binomial } from '../../core/calc/fonctionsGlb';
  import { fixe, nomAff, puissToStr } from '../../core/modele/affichage';

  let canvas: HTMLCanvasElement | undefined = $state();
  let zone: HTMLDivElement | undefined = $state();
  let taille = $state({ w: 800, h: 500 });
  let repere: Repere | null = null;
  let survol = $state<{ classe: string; n: number } | null>(null);

  // StatOptDlg
  let nomStat = $state('');
  let nomEffectif = $state('');
  let mode = $state<ModeClasses>('auto');
  let nbreClasse = $state(8);
  let amplitude = $state<number | null>(null);
  let debutClasses = $state<number | null>(null);
  let cible = $state<number | null>(null);
  let options = $state(false);
  let aff = $state({
    moyenne: true, mediane: false, s1: false, s2: false, s3: false, t95: false, t99: false,
    gauss: false, poisson: false, binome: false, distribution: false,
  });
  let fichierVu: unknown = null;

  $effect(() => {
    const ws = app.ws;
    if (!ws || !app.doc) return;
    if (fichierVu !== app.doc) {
      fichierVu = app.doc;
      // Comme Regressi : première variable expérimentale
      const exp = ws.variables.filter((g) => !g.calculee);
      nomStat = (exp[0] ?? ws.variables[0])?.nom ?? '';
      nomEffectif = (exp[1] ?? ws.variables[1])?.nom ?? '';
      mode = 'auto';
    }
  });

  const grandeursPossibles = $derived.by(() => {
    app.version;
    const ws = app.ws;
    if (!ws) return [];
    return ws.grandeurs.filter((g) => g.kind === 'variable' || g.kind === 'constante' || g.kind === 'parametre');
  });

  const stat = $derived.by((): { r: ResultatStat; unite: string; nomN: string } | null => {
    app.version;
    const ws = app.ws;
    const doc = app.doc;
    if (!ws || !doc) return null;
    const g = ws.byName(nomStat);
    if (!g) return null;
    let valeurs: ArrayLike<number>;
    if (g.kind === 'variable') {
      const c = ws.colonne(app.page, g);
      if (!c) return null;
      valeurs = c.subarray(0, doc.pages[app.page].nmes);
    } else valeurs = doc.pages.map((_, p) => ws.valeur(p, g));
    let eff: ArrayLike<number> | undefined;
    if ((mode === 'effectif' || mode === 'frequence') && g.kind === 'variable') {
      const ge = ws.byName(nomEffectif);
      eff = ge ? ws.colonne(app.page, ge) : undefined;
    }
    const r = calculStatistique(valeurs, {
      mode: eff || (mode !== 'effectif' && mode !== 'frequence') ? mode : 'auto',
      nbreClasse, ecart: amplitude ?? undefined, debut: debutClasses ?? undefined, cible: cible ?? undefined,
    }, eff);
    return { r, unite: g.unite, nomN: r.mode === 'effectif' || r.mode === 'frequence' ? nomEffectif : 'N' };
  });

  /** ChercheDecimales : nombre de décimales d'après l'écart-type, notation ingénieur */
  const format = $derived.by(() => {
    const s = stat?.r;
    if (!s || !s.ok) return { val: (x: number) => formatNombre(x), exp: 0 };
    const valeurLoc = Math.max(Math.abs(s.moyenne), Math.abs(s.max), Math.abs(s.min));
    const exp = valeurLoc > 0 ? 3 * Math.floor(Math.log10(valeurLoc) / 3) : 0;
    let dec = 3;
    if (s.sigma > 0 && valeurLoc > 0) {
      const expPrec = Math.floor(Math.log10(s.sigma));
      const expVal = Math.floor(Math.log10(valeurLoc));
      dec = expVal - expPrec + 1;
      if (Math.floor(s.sigma * Math.pow(10, -expPrec)) < 3) dec++;
      if (dec > 7) dec = 7;
      dec = dec - expVal + exp;
      if (dec < 0) dec = 0;
    }
    const sansUnite = !stat!.unite;
    return {
      exp,
      val: (x: number) => fixe(x / Math.pow(10, exp), dec) + (sansUnite && exp !== 0 ? `·10${puissToStr(exp)}` : ''),
    };
  });
  const uniteAff = $derived(stat?.unite ? nomAff(stat.unite, format.exp) : '');

  $effect(() => {
    if (!zone) return;
    const ro = new ResizeObserver(([e]) => (taille = { w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(zone);
    return () => ro.disconnect();
  });

  $effect(() => {
    const st = stat;
    const { w, h } = taille;
    const a = aff;
    if (!canvas || w < 50 || h < 50) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!st || !st.r.ok) {
      ctx.clearRect(0, 0, w, h);
      repere = null;
      return;
    }
    const r = st.r;
    const donne = r.mode === 'effectif' || r.mode === 'frequence';
    const [ia, ib] = donne ? [0, r.nbre - 1] : classesOccupees(r);
    let xmin = donne ? r.donnees[0] - r.sigma / 3 : r.bornes[ia - 1] - r.sigma / 3;
    let xmax = donne ? r.donnees[r.nbre - 1] + r.sigma / 3 : r.bornes[ib] + r.sigma / 3;
    let ymax = r.maxDist * 1.1;
    const courbes: Courbe[] = [];
    const lignes: { x: number; couleur: string; texte: string }[] = [];
    const ajouteLigne = (x: number, couleur: string, texte: string) => {
      lignes.push({ x, couleur, texte });
      const d = (xmax - xmin) / 32;
      if (x < xmin) xmin = x - d;
      if (x > xmax) xmax = x + d;
    };
    if (a.moyenne) ajouteLigne(r.moyenne, '#0000ff', `Moyenne ${format.val(r.moyenne)} ${uniteAff}`);
    if (a.mediane) ajouteLigne(r.mediane, '#ff0000', `Médiane ${format.val(r.mediane)} ${uniteAff}`);
    if (Number.isFinite(r.cible)) ajouteLigne(r.cible, '#008000', `Cible ${format.val(r.cible)} ${uniteAff}`);
    const deux = (m: number, c: string, t: string) => {
      ajouteLigne(r.moyenne - m, c, 'm-' + t);
      ajouteLigne(r.moyenne + m, c, 'm+' + t);
    };
    if (a.t95) deux(r.t95, '#0000ff', 'µ95');
    if (a.t99) deux(r.t99, '#ff0000', 'µ99');
    if (a.s2) deux(2 * r.sigma, '#0000ff', '2s');
    if (a.s3) deux(3 * r.sigma, '#ff0000', '3s');
    if (a.s1) deux(r.sigma, '#008000', 's');
    if (a.gauss && r.sigma > 0) {
      const n = 60;
      const x = Float64Array.from({ length: n + 1 }, (_, i) => r.moyenne + ((i - n / 2) * r.sigma) / 10);
      const y = x.map((v) => r.ntotal * r.ecartDist * gauss(v, r.moyenne, r.sigma));
      courbes.push({ x, y, couleur: '#8080ff', points: false, ligne: true, nomY: '' });
    }
    if ((a.poisson || a.binome) && r.dataInteger) {
      let nth = Math.round(r.moyenne) * 2;
      if (nth < r.max) nth = Math.round(r.max);
      const x = Float64Array.from({ length: nth }, (_, i) => i);
      if (a.poisson) {
        const y = x.map((i) => poisson(i, r.moyenne) * r.ntotal * r.ecartDist);
        courbes.push({ x, y, couleur: '#c08080', points: false, ligne: false, spectre: true, nomY: '' });
        ymax = Math.max(ymax, Math.max(...y) * 1.05);
      }
      if (a.binome) {
        const y = x.map((i) => binomial(r.moyenne, r.ntotal, i) * r.ntotal * r.ecartDist);
        courbes.push({ x: x.map((v) => v + 0.15), y, couleur: '#80a080', points: false, ligne: false, spectre: true, nomY: '' });
      }
      xmin = Math.min(xmin, 0);
      xmax = Math.max(xmax, nth);
    }
    if (a.distribution && !donne) {
      const x: number[] = [], y: number[] = [];
      for (let i = ia; i <= ib; i++) {
        x.push(r.moyennesClasses[i]);
        y.push(r.effectifs[i]);
      }
      courbes.push({ x: Float64Array.from(x), y: Float64Array.from(y), couleur: '#000080', points: false, ligne: true, nomY: '' });
    }
    if (!donne) {
      courbes.push({ x: Float64Array.from(r.donnees), y: new Float64Array(r.nbre), couleur: '#000', points: true, ligne: false, nomY: '' });
    }
    const nomX = st.unite ? `${nomStat}/${st.unite}` : nomStat;
    repere = dessiner(ctx, w, h, { nomX, nomY: st.nomN, xmin, xmax, ymin: 0, ymax }, courbes);
    const rp = repere;
    // histogramme (trStat) ou barres (effectifs donnés)
    ctx.save();
    ctx.strokeStyle = '#0000ff';
    ctx.fillStyle = 'rgba(0,0,255,0.12)';
    if (donne) {
      for (let i = 0; i < r.nbre; i++) {
        const x = rp.versEcranX(r.donnees[i]);
        ctx.fillRect(x - 3, rp.versEcranY(r.effectifs[i]), 6, rp.versEcranY(0) - rp.versEcranY(r.effectifs[i]));
        ctx.strokeRect(x - 3, rp.versEcranY(r.effectifs[i]), 6, rp.versEcranY(0) - rp.versEcranY(r.effectifs[i]));
      }
    } else {
      for (let i = ia; i <= ib; i++) {
        const x0 = rp.versEcranX(r.bornes[i - 1]);
        const x1 = rp.versEcranX(r.bornes[i]);
        const y = rp.versEcranY(r.effectifs[i]);
        const y0 = rp.versEcranY(0);
        if (r.effectifs[i] > 0) ctx.fillRect(x0, y, x1 - x0, y0 - y);
        ctx.strokeRect(Math.round(x0) + 0.5, Math.round(y) + 0.5, Math.round(x1 - x0), Math.round(y0 - y));
      }
    }
    // lignes verticales et légendes
    ctx.font = '13px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    let yl = rp.haut + 12;
    for (const l of lignes) {
      const x = Math.round(rp.versEcranX(l.x)) + 0.5;
      ctx.strokeStyle = l.couleur;
      ctx.beginPath();
      ctx.moveTo(x, rp.versEcranY(0));
      ctx.lineTo(x, yl);
      ctx.stroke();
      const tw = ctx.measureText(l.texte).width;
      ctx.fillStyle = '#fff';
      ctx.fillRect(x - tw / 2 - 3, yl - 13, tw + 6, 16);
      ctx.fillStyle = l.couleur;
      ctx.fillText(l.texte, x, yl);
      yl += 18;
    }
    ctx.restore();
  });

  function survolHisto(e: MouseEvent) {
    const r = stat?.r;
    if (!repere || !canvas || !r?.ok || r.mode === 'effectif' || r.mode === 'frequence') return;
    const x = repere.versMondeX(e.clientX - canvas.getBoundingClientRect().left);
    const k = Math.ceil((x - r.debutDist) / r.ecartDist);
    if (k >= 1 && k <= 256 && r.effectifs[k] > 0) {
      survol = { classe: `${format.val(r.bornes[k - 1])} – ${format.val(r.bornes[k])}`, n: r.effectifs[k] };
    } else survol = null;
  }

  function copier() {
    canvas?.toBlob((b) => {
      if (b && navigator.clipboard && 'ClipboardItem' in window) {
        navigator.clipboard.write([new ClipboardItem({ 'image/png': b })]).then(
          () => app.info('Histogramme copié dans le presse-papiers'),
          () => app.info('Copie impossible dans ce navigateur', 'erreur'),
        );
      }
    });
  }

  /** coefficient de variation, écart relatif : deux chiffres significatifs */
  const pourcent = (x: number) => (x < 1e-3 ? '< 0,1 %' : (x * 100).toPrecision(2).replace('.', ',') + ' %');

  const nombre = (e: Event) => {
    const v = (e.currentTarget as HTMLInputElement).value.replace(',', '.').trim();
    return v === '' ? null : Number(v);
  };
</script>

<div class="fenetre">
  <div class="boutons compacts">
    <button class="bouton" class:actif={options} onclick={() => (options = !options)}>{@html ICONES.outils}Options</button>
    <label class="choix">Grandeur
      <select bind:value={nomStat}>
        {#each grandeursPossibles as g}<option value={g.nom}>{g.nom}</option>{/each}
      </select>
    </label>
    <span class="sep"></span>
    <button class="bouton" onclick={copier}>{@html ICONES.copiergr}Copier gr.</button>
  </div>
  {#if options}
    <div class="options-stat">
      <fieldset>
        <legend>Classes</legend>
        <label><input type="radio" name="cl" checked={mode === 'auto'} onchange={() => (mode = 'auto')} /> Automatique</label>
        <label><input type="radio" name="cl" checked={mode === 'nombre'} onchange={() => (mode = 'nombre')} /> Nombre de classes imposé
          <input type="number" min="2" max="32" bind:value={nbreClasse} style="width:4em" /></label>
        <label><input type="radio" name="cl" checked={mode === 'amplitude'} onchange={() => (mode = 'amplitude')} /> Amplitude des classes imposée
          <input value={amplitude ?? ''} onchange={(e) => (amplitude = nombre(e))} style="width:6em" /> début
          <input value={debutClasses ?? ''} onchange={(e) => (debutClasses = nombre(e))} style="width:6em" /></label>
        <label><input type="radio" name="cl" checked={mode === 'effectif'} onchange={() => (mode = 'effectif')} /> Effectif et moyenne donnés</label>
        <label><input type="radio" name="cl" checked={mode === 'frequence'} onchange={() => (mode = 'frequence')} /> Fréquence et moyenne donnés</label>
        {#if mode === 'effectif' || mode === 'frequence'}
          <label>{mode === 'effectif' ? 'Effectif' : 'Fréquence'} :
            <select bind:value={nomEffectif}>
              {#each app.ws?.variables ?? [] as g}<option value={g.nom}>{g.nom}</option>{/each}
            </select></label>
        {/if}
      </fieldset>
      <fieldset>
        <legend>Affichage graphique</legend>
        <label><input type="checkbox" bind:checked={aff.moyenne} /> Moyenne m</label>
        <label><input type="checkbox" bind:checked={aff.mediane} /> Médiane</label>
        <label><input type="checkbox" bind:checked={aff.s1} /> ± s</label>
        <label><input type="checkbox" bind:checked={aff.s2} /> ± 2 s</label>
        <label><input type="checkbox" bind:checked={aff.s3} /> ± 3 s</label>
        <label><input type="checkbox" bind:checked={aff.t95} /> ICm à 95 %</label>
        <label><input type="checkbox" bind:checked={aff.t99} /> ICm à 99 %</label>
      </fieldset>
      <fieldset>
        <legend>Comparaison</legend>
        <label><input type="checkbox" bind:checked={aff.gauss} /> Courbe de Gauss</label>
        <label><input type="checkbox" bind:checked={aff.poisson} /> Distribution de Poisson</label>
        <label><input type="checkbox" bind:checked={aff.binome} /> Distribution binomiale</label>
        <label><input type="checkbox" bind:checked={aff.distribution} /> Distribution</label>
        <label>Cible <input value={cible ?? ''} onchange={(e) => (cible = nombre(e))} style="width:6em" /></label>
      </fieldset>
      <fieldset class="notations">
        <legend>Notations</legend>
        <div>ICmxx : intervalle de confiance sur la moyenne à xx %</div>
        <div>s : écart-type d'échantillon</div>
      </fieldset>
    </div>
  {/if}
  <div class="stat-corps">
    <div class="stat-tables">
      {#if stat?.r.ok}
        {@const r = stat.r}
        {@const donne = r.mode === 'effectif' || r.mode === 'frequence'}
        <table class="stat-grille">
          <tbody>
            {#if !donne}<tr><td>Taille</td><td>{r.ntotal}</td></tr>{/if}
            <tr><td>Etendue : mini</td><td>{format.val(r.min)} {uniteAff}</td></tr>
            <tr><td>Etendue : Maxi</td><td>{format.val(r.max)} {uniteAff}</td></tr>
            {#if !donne}<tr><td>Médiane</td><td>{format.val(r.mediane)} {uniteAff}</td></tr>{/if}
            <tr><td>Moyenne</td><td>{format.val(r.moyenne)} {uniteAff}</td></tr>
            <tr><td>Ecart-type s</td><td>{format.val(r.sigma)} {uniteAff}</td></tr>
            <tr><td>s(moy)</td><td>{format.val(r.sigmaMoyenne)} {uniteAff}</td></tr>
            {#if r.sigma / Math.abs(r.moyenne) < 1}<tr><td>CV</td><td>{pourcent(r.sigma / Math.abs(r.moyenne))}</td></tr>{/if}
            {#if Number.isFinite(r.cible)}
              <tr><td>Cible</td><td>{formatNombre(r.cible)}</td></tr>
              <tr><td>Z-score</td><td>{format.val(r.zscore)}</td></tr>
              <tr><td>&nbsp;&nbsp;absolue</td><td>{format.val(r.moyenne - r.cible)} {uniteAff}</td></tr>
              <tr><td>&nbsp;&nbsp;relative</td><td>{pourcent(Math.abs((r.moyenne - r.cible) / r.cible))}</td></tr>
            {/if}
          </tbody>
        </table>
        <table class="stat-grille">
          {#if donne}
            <thead><tr><th>Valeur{stat.unite ? ` (${stat.unite})` : ''}</th><th>{r.mode === 'effectif' ? 'Taille' : ''}</th></tr></thead>
            <tbody>
              {#each r.donnees as v, i}<tr><td>{formatNombre(v)}</td><td>{r.mode === 'effectif' ? Math.round(r.effectif[i]) : ''}</td></tr>{/each}
            </tbody>
          {:else}
            {@const [a, b] = classesOccupees(r)}
            <thead><tr><th>Mini{uniteAff ? ` (${uniteAff})` : ''}</th><th>Maxi{uniteAff ? ` (${uniteAff})` : ''}</th><th>Taille</th></tr></thead>
            <tbody>
              {#each Array.from({ length: b - a + 1 }, (_, k) => a + k) as i}
                <tr><td>{format.val(r.bornes[i - 1])}</td><td>{format.val(r.bornes[i])}</td><td>{Math.round(r.effectifs[i])}</td></tr>
              {/each}
            </tbody>
          {/if}
        </table>
      {:else if stat?.r.erreur}
        <p class="erreur">{stat.r.erreur}</p>
      {:else}
        <p class="erreur">Il faut au moins trois valeurs.</p>
      {/if}
    </div>
    <div class="graphe-canvas" bind:this={zone}>
      <canvas bind:this={canvas} onmousemove={survolHisto} onmouseleave={() => (survol = null)}></canvas>
      {#if survol}
        <div class="coord-info">{survol.classe} : {survol.n}</div>
      {/if}
    </div>
  </div>
</div>

<style>
  .choix { display: flex; align-items: center; gap: 6px; font-size: 13px; padding: 0 8px; }
  .options-stat { display: flex; gap: 12px; padding: 6px 10px; background: #f6f6f6; border-bottom: 1px solid #ccc; flex-wrap: wrap; font-size: 14px; }
  .options-stat fieldset { display: flex; flex-direction: column; gap: 2px; border: 1px solid #ccc; padding: 4px 10px; }
  .notations { font-size: 12px; color: #333; }
  .stat-corps { flex: 1; display: flex; min-height: 0; }
  .stat-tables { width: 260px; overflow: auto; border-right: 1px solid #ccc; padding: 4px; display: flex; flex-direction: column; gap: 8px; }
  .stat-grille { border-collapse: collapse; font-size: 13px; width: 100%; }
  .stat-grille td, .stat-grille th { border: 1px solid #ddd; padding: 1px 6px; }
  .stat-grille td:nth-child(n + 2) { text-align: right; }
  .stat-grille th { background: #eee; font-weight: normal; }
  .erreur { color: #a00; font-size: 13px; padding: 6px; }
</style>
