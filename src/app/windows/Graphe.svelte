<script lang="ts">
  /** Fenêtre « Graphe » des variables (graphvar.pas) — première version. */
  import { app } from '../state.svelte';
  import { ICONES } from '../icons';
  import { pasDisponible } from '../actions';
  import { bornesAuto, couleurDelphi, dessiner, type Courbe, type Repere } from '../graph/plot';
  import { lireConfigGraphe } from '../graph/config';
  import { formatNombre } from '../format';

  let canvas: HTMLCanvasElement | undefined = $state();
  let zone: HTMLDivElement | undefined = $state();
  let taille = $state({ w: 800, h: 500 });
  let repere: Repere | null = null;
  let curseur = $state<{ x: number; y: number } | null>(null);
  let choixX = $state(false);

  // Choix des axes : initialisé depuis le fichier, modifiable par l'utilisateur
  let nomX = $state('');
  let nomsY = $state<string[]>([]);
  let fichierVu: unknown = null;

  $effect(() => {
    app.version;
    const ws = app.ws;
    if (!ws || !app.doc) return;
    if (fichierVu !== app.doc) {
      fichierVu = app.doc;
      const cfg = lireConfigGraphe(app.doc.fenetres).filter((c) => ws.byName(c.x) && ws.byName(c.y));
      const vars = ws.variables;
      nomX = cfg[0]?.x ?? vars[0]?.nom ?? '';
      nomsY = cfg.length ? [...new Set(cfg.map((c) => c.y))] : vars[1] ? [vars[1].nom] : [];
    }
  });

  const courbes = $derived.by((): { courbes: Courbe[]; nomX: string; nomY: string } => {
    app.version;
    const ws = app.ws;
    if (!ws || !app.doc) return { courbes: [], nomX: '', nomY: '' };
    const gx = ws.byName(nomX);
    const cfg = lireConfigGraphe(app.doc.fenetres);
    const out: Courbe[] = [];
    const d = ws.pages[app.page];
    if (gx && d) {
      const x = d.vars.get(gx.id);
      nomsY.forEach((ny, k) => {
        const gy = ws.byName(ny);
        const y = gy ? d.vars.get(gy.id) : undefined;
        if (!x || !y) return;
        const c = cfg.find((c) => c.y === ny);
        const couleursInit = ['#000', '#00f', '#f00', '#800080', '#008000', '#000080'];
        out.push({
          x, y, nomY: ny,
          couleur: c ? couleurDelphi(c.couleur) : couleursInit[k % couleursInit.length],
          points: c ? (c.trace & 1) !== 0 || c.trace === 0 : true,
          ligne: c ? c.ligne || (c.trace & 2) !== 0 : false,
        });
      });
    }
    const etiquette = (nom: string) => {
      const g = ws.byName(nom);
      return g?.unite ? `${nom}/${g.unite}` : nom;
    };
    return { courbes: out, nomX: etiquette(nomX), nomY: nomsY.map(etiquette).join(' ; ') };
  });

  $effect(() => {
    if (!zone) return;
    const ro = new ResizeObserver(([e]) => {
      taille = { w: e.contentRect.width, h: e.contentRect.height };
    });
    ro.observe(zone);
    return () => ro.disconnect();
  });

  $effect(() => {
    const c = courbes;
    const { w, h } = taille;
    if (!canvas || w < 50 || h < 50) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const [xmin, xmax] = bornesAuto(c.courbes.map((k) => k.x), true);
    const [ymin, ymax] = bornesAuto(c.courbes.map((k) => k.y), true);
    repere = dessiner(ctx, w, h, { nomX: c.nomX, nomY: c.nomY, xmin, xmax, ymin, ymax }, c.courbes);
  });

  function bouge(e: MouseEvent) {
    if (!repere || !canvas) return;
    const r = canvas.getBoundingClientRect();
    const px = e.clientX - r.left;
    const py = e.clientY - r.top;
    if (px < repere.gauche || px > repere.droite || py < repere.haut || py > repere.bas) {
      curseur = null;
      return;
    }
    curseur = { x: repere.versMondeX(px), y: repere.versMondeY(py) };
  }

  function basculerY(nom: string) {
    if (nom === nomX) return;
    nomsY = nomsY.includes(nom) ? nomsY.filter((n) => n !== nom) : [...nomsY, nom];
  }

  function copierGraphe() {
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

<div class="fenetre">
  <div class="graphe-corps">
    <div class="bandeau-modele" role="button" tabindex="-1" onclick={() => pasDisponible('Modélisation')} onkeydown={() => {}}>
      <span>Modélisation ▸</span>
    </div>
    <div class="graphe-droite">
      <div class="boutons compacts">
        <button class="bouton" onclick={() => pasDisponible('Outils')}>{@html ICONES.outils}Outils</button>
        <button class="bouton" onclick={() => pasDisponible('Modélisation')}>{@html ICONES.modele}Modél.</button>
        <button class="bouton" onclick={() => (choixX = !choixX)}>{@html ICONES.coord}Coord.</button>
        <button class="bouton" onclick={() => pasDisponible('Incertitudes')}>{@html ICONES.incert}Incert.</button>
        <span class="sep"></span>
        <button class="bouton" onclick={() => app.version++}>{@html ICONES.auto}Auto</button>
        <button class="bouton" onclick={() => pasDisponible('Loupe')}>{@html ICONES.loupe}Loupe</button>
        <button class="bouton" onclick={() => pasDisponible('Zoom arrière')}>{@html ICONES.zoomar}Zoom ar.</button>
        <button class="bouton" onclick={() => pasDisponible('Échelle manuelle')}>{@html ICONES.manuel}Manuel</button>
        <span class="sep"></span>
        <button class="bouton" onclick={() => pasDisponible('Graphes')}>{@html ICONES.graphes}Graphes</button>
        <button class="bouton" disabled>{@html ICONES.animation}Animation</button>
        <button class="bouton" onclick={copierGraphe}>{@html ICONES.copiergr}Copier gr.</button>
      </div>
      <div class="choix-axes">
        {#each app.ws?.variables ?? [] as g}
          <button class:y={nomsY.includes(g.nom)} onclick={() => basculerY(g.nom)} title={g.nom === nomX ? 'Abscisse' : 'Ordonnée'}>{g.nom}</button>
        {/each}
        <span class="aide">Cliquer pour définir l'ordonnée ; « Coord. » pour choisir l'abscisse</span>
      </div>
      {#if choixX}
        <div class="choix-axes">
          <span>Abscisse :</span>
          {#each app.ws?.variables ?? [] as g}
            <button class:y={g.nom === nomX} onclick={() => { nomX = g.nom; nomsY = nomsY.filter((n) => n !== g.nom); choixX = false; }}>{g.nom}</button>
          {/each}
        </div>
      {/if}
      <div class="graphe-canvas" bind:this={zone}>
        <canvas bind:this={canvas} onmousemove={bouge} onmouseleave={() => (curseur = null)}></canvas>
        {#if curseur}
          <div class="coord-info">{courbes.nomX.split('/')[0]} = {formatNombre(curseur.x)} ; {nomsY[0] ?? ''} = {formatNombre(curseur.y)}</div>
        {/if}
      </div>
    </div>
  </div>
</div>
