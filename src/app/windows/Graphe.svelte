<script lang="ts">
  /** Fenêtre « Graphe » des variables (graphvar.pas). */
  import { app } from '../state.svelte';
  import { ICONES } from '../icons';
  import { pasDisponible } from '../actions';
  import { bornesAuto, couleurDelphi, dessiner, type Courbe, type Repere } from '../graph/plot';
  import { lireConfigGraphe } from '../graph/config';
  import { formatNombre } from '../format';
  import ModelePanel from './ModelePanel.svelte';

  let canvas: HTMLCanvasElement | undefined = $state();
  let zone: HTMLDivElement | undefined = $state();
  let taille = $state({ w: 800, h: 500 });
  let repere: Repere | null = null;
  let curseur = $state<{ x: number; y: number } | null>(null);
  let choixX = $state(false);
  /** borne en cours de déplacement : modèle, côté, abscisse écran */
  let glisse = $state<{ m: number; cote: 'debut' | 'fin'; px: number } | null>(null);
  let fichierVu: unknown = null;

  const COULEURS_MODELE = ['#0000ff', '#ff0000', '#008000', '#800080', '#808000', '#008080'];

  $effect(() => {
    app.version;
    const ws = app.ws;
    if (!ws || !app.doc) return;
    if (fichierVu !== app.doc) {
      fichierVu = app.doc;
      const cfg = lireConfigGraphe(app.doc.fenetres).filter((c) => ws.byName(c.x) && ws.byName(c.y));
      const vars = ws.variables;
      app.axeX = cfg[0]?.x ?? vars[0]?.nom ?? '';
      app.axesY = cfg.length ? [...new Set(cfg.map((c) => c.y))] : vars[1] ? [vars[1].nom] : [];
      app.voletModele = app.doc.modelisation.some((l) => l.trim() !== '');
    }
  });

  interface Borne {
    m: number;
    debut: number;
    fin: number;
  }

  const donnees = $derived.by((): { courbes: Courbe[]; modeles: Courbe[]; bornes: Borne[]; nomX: string; nomY: string } => {
    app.version;
    const ws = app.ws;
    const vide = { courbes: [], modeles: [], bornes: [], nomX: '', nomY: '' };
    if (!ws || !app.doc) return vide;
    const nomX = app.axeX;
    const nomsY = app.axesY;
    const gx = ws.byName(nomX);
    const cfg = lireConfigGraphe(app.doc.fenetres);
    const out: Courbe[] = [];
    const modeles: Courbe[] = [];
    const bornes: Borne[] = [];
    const d = ws.pages[app.page];
    const x = gx && d ? d.vars.get(gx.id) : undefined;
    if (x) {
      nomsY.forEach((ny, k) => {
        const gy = ws.byName(ny);
        const y = gy ? d!.vars.get(gy.id) : undefined;
        if (!y) return;
        const c = cfg.find((c) => c.y === ny);
        const couleursInit = ['#000', '#00f', '#f00', '#800080', '#008000', '#000080'];
        out.push({
          x, y, nomY: ny,
          ux: app.afficheIncert ? ws.colonneIncertitude(app.page, gx!) : undefined,
          uy: app.afficheIncert && gy ? ws.colonneIncertitude(app.page, gy) : undefined,
          couleur: c ? couleurDelphi(c.couleur) : couleursInit[k % couleursInit.length],
          points: c ? (c.trace & 1) !== 0 || c.trace === 0 : true,
          ligne: c ? c.ligne || (c.trace & 2) !== 0 : false,
        });
      });
      // Courbes des modèles
      const mod = app.modele;
      if (mod?.definie && app.voletModele) {
        const tous = [...mod.modeles.map((m) => ({ m, sup: false })), ...mod.superposes.map((m) => ({ m, sup: true }))];
        tous.forEach(({ m, sup }, k) => {
          if (!nomsY.includes(m.y.nom)) return;
          const mi = sup ? -1 : mod.modeles.indexOf(m);
          let d0 = 0, f0 = d!.nmes - 1;
          if (mi >= 0) {
            [d0, f0] = mod.bornes(app.page, mi);
            bornes.push({ m: mi, debut: d0, fin: f0 });
          }
          const couleur = COULEURS_MODELE[k % COULEURS_MODELE.length];
          // équation différentielle : solution connue aux points de mesure seulement
          if (m.x.nom === nomX && m.ordre === 0) {
            let xmin = Infinity, xmax = -Infinity;
            for (let i = d0; i <= f0; i++) if (Number.isFinite(x[i])) { xmin = Math.min(xmin, x[i]); xmax = Math.max(xmax, x[i]); }
            if (!Number.isFinite(xmin)) return;
            const N = 400;
            const xs = new Float64Array(N + 1), ys = new Float64Array(N + 1);
            for (let j = 0; j <= N; j++) {
              xs[j] = xmin + ((xmax - xmin) * j) / N;
              ys[j] = mod.evaluer(m, app.page, d0, undefined, xs[j]);
            }
            modeles.push({ x: xs, y: ys, couleur, points: false, ligne: true, nomY: m.y.nom });
          } else {
            const ys = new Float64Array(d!.nmes).fill(NaN);
            for (let i = d0; i <= f0; i++) ys[i] = mod.evaluer(m, app.page, i);
            modeles.push({ x, y: ys, couleur, points: false, ligne: true, nomY: m.y.nom });
          }
        });
      }
    }
    const etiquette = (nom: string) => {
      const g = ws.byName(nom);
      return g?.unite ? `${nom}/${g.unite}` : nom;
    };
    return { courbes: out, modeles, bornes, nomX: etiquette(nomX), nomY: nomsY.map(etiquette).join(' ; ') };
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
    const c = donnees;
    const g = glisse;
    const { w, h } = taille;
    if (!canvas || w < 50 || h < 50) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const [xmin, xmax] = bornesAuto(c.courbes.map((k) => k.x), true);
    const [ymin, ymax] = bornesAuto(c.courbes.map((k) => k.y), true);
    repere = dessiner(ctx, w, h, { nomX: c.nomX, nomY: c.nomY, xmin, xmax, ymin, ymax }, [...c.courbes, ...c.modeles]);
    // Bornes de la modélisation : traits pointillés et triangles (déplaçables)
    const X = c.courbes[0]?.x;
    if (!X || !repere) return;
    const r = repere;
    ctx.save();
    ctx.strokeStyle = '#000';
    ctx.fillStyle = '#000';
    ctx.setLineDash([4, 3]);
    const yMil = (r.haut + r.bas) / 2;
    for (const b of c.bornes) {
      for (const cote of ['debut', 'fin'] as const) {
        const px = g && g.m === b.m && g.cote === cote ? g.px : r.versEcranX(X[cote === 'debut' ? b.debut : b.fin]);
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
  });

  function positionSouris(e: MouseEvent) {
    const r = canvas!.getBoundingClientRect();
    return { px: e.clientX - r.left, py: e.clientY - r.top };
  }

  function bouge(e: MouseEvent) {
    if (!repere || !canvas) return;
    const { px, py } = positionSouris(e);
    if (glisse) {
      glisse = { ...glisse, px };
      return;
    }
    canvas.style.cursor = bornePres(px) ? 'ew-resize' : 'crosshair';
    if (px < repere.gauche || px > repere.droite || py < repere.haut || py > repere.bas) {
      curseur = null;
      return;
    }
    curseur = { x: repere.versMondeX(px), y: repere.versMondeY(py) };
  }

  function bornePres(px: number) {
    const X = donnees.courbes[0]?.x;
    if (!X || !repere) return null;
    for (const b of donnees.bornes) {
      for (const cote of ['debut', 'fin'] as const) {
        const bx = repere.versEcranX(X[cote === 'debut' ? b.debut : b.fin]);
        if (Math.abs(bx - px) <= 13) return { m: b.m, cote, px: bx };
      }
    }
    return null;
  }

  function appuie(e: MouseEvent) {
    if (!repere) return;
    const b = bornePres(positionSouris(e).px);
    if (b) {
      glisse = b;
      e.preventDefault();
    }
  }

  function relache() {
    const g = glisse;
    glisse = null;
    const mod = app.modele;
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
    const [d0, f0] = mod.bornes(app.page, g.m);
    if (g.cote === 'debut') mod.setBornes(app.page, g.m, best, f0);
    else mod.setBornes(app.page, g.m, d0, best);
    app.lancerModele(app.calculModele?.ajuste ?? true);
  }

  function basculerY(nom: string) {
    if (nom === app.axeX) return;
    app.axesY = app.axesY.includes(nom) ? app.axesY.filter((n) => n !== nom) : [...app.axesY, nom];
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

<svelte:window onmouseup={relache} />

<div class="fenetre">
  <div class="graphe-corps">
    {#if app.voletModele}
      <ModelePanel />
    {/if}
    <div
      class="bandeau-modele"
      role="button"
      tabindex="-1"
      title={app.voletModele ? 'Fermer la modélisation' : 'Ouvrir la modélisation'}
      onclick={() => (app.voletModele = !app.voletModele)}
      onkeydown={() => {}}
    >
      <span>Modélisation {app.voletModele ? '◂' : '▸'}</span>
    </div>
    <div class="graphe-droite">
      <div class="boutons compacts">
        <button class="bouton" onclick={() => pasDisponible('Outils')}>{@html ICONES.outils}Outils</button>
        <button class="bouton" class:actif={app.voletModele} onclick={() => (app.voletModele = !app.voletModele)}>{@html ICONES.modele}Modél.</button>
        <button class="bouton" onclick={() => (choixX = !choixX)}>{@html ICONES.coord}Coord.</button>
        <button class="bouton" class:actif={app.afficheIncert} title="Afficher les incertitudes" onclick={() => {
          const ws = app.ws;
          const ok = ws && [app.axeX, ...app.axesY].some((n) => { const g = ws.byName(n); return g && ws.colonneIncertitude(app.page, g); });
          if (!ok && !app.afficheIncert) app.info('Incertitudes non définies', 'erreur');
          else app.afficheIncert = !app.afficheIncert;
        }}>{@html ICONES.incert}Incert.</button>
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
          <button class:y={app.axesY.includes(g.nom)} onclick={() => basculerY(g.nom)} title={g.nom === app.axeX ? 'Abscisse' : 'Ordonnée'}>{g.nom}</button>
        {/each}
        <span class="aide">Cliquer pour définir l'ordonnée ; « Coord. » pour choisir l'abscisse</span>
      </div>
      {#if choixX}
        <div class="choix-axes">
          <span>Abscisse :</span>
          {#each app.ws?.variables ?? [] as g}
            <button class:y={g.nom === app.axeX} onclick={() => { app.axeX = g.nom; app.axesY = app.axesY.filter((n) => n !== g.nom); choixX = false; }}>{g.nom}</button>
          {/each}
        </div>
      {/if}
      <div class="graphe-canvas" bind:this={zone}>
        <canvas bind:this={canvas} onmousemove={bouge} onmousedown={appuie} onmouseleave={() => (curseur = null)}></canvas>
        {#if curseur}
          <div class="coord-info">{donnees.nomX.split('/')[0]} = {formatNombre(curseur.x)} ; {app.axesY[0] ?? ''} = {formatNombre(curseur.y)}</div>
        {/if}
      </div>
    </div>
  </div>
</div>
