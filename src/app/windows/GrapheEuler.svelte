<script lang="ts">
  /** Fenêtre « Graphe Euler » (graphEuler.pas) : modèle calculé pas à pas, comparé aux mesures. */
  import { app } from '../state.svelte';
  import { ICONES } from '../icons';
  import { etatEuler as E } from '../euler.svelte';
  import { bornesAuto, dessiner, type Courbe, type Repere } from '../graph/plot';
  import { formatNombre, lireNombre } from '../format';
  import { chainePrec, formatNomEtUnite, general } from '../../core/modele/affichage';
  import type { ParamEuler } from '../../core/euler/euler';

  const COEFF_PARAM = 1.023;
  const COEFF_PARAM_RAPIDE = 2;

  let canvas: HTMLCanvasElement | undefined = $state();
  let zone: HTMLDivElement | undefined = $state();
  let memo: HTMLTextAreaElement | undefined = $state();
  let taille = $state({ w: 800, h: 500 });
  let repere: Repere | null = null;
  let curseur = $state<{ x: number; y: number } | null>(null);
  let choixAxes = $state(false);
  let saisies = $state<Record<string, string>>({});

  $effect(() => {
    app.doc;
    E.synchroniser();
  });

  // Changement de page ou de données : recalcul
  let pageVue = -1;
  $effect(() => {
    app.version;
    const p = app.page;
    if (E.euler?.definie) {
      pageVue = p;
      queueMicrotask(() => E.calculer(false));
    }
  });

  const vue = $derived.by(() => {
    E.version;
    app.version;
    const ws = app.ws;
    const e = E.euler;
    const r = E.resultat;
    const temps = ws?.variables[0];
    const params = e?.definie ? e.params : [];
    return {
      ws, e, r, temps,
      initiales: params.filter((p) => p.initiale),
      autres: params.filter((p) => !p.initiale),
      deltat: r && temps ? formatNomEtUnite('Δ' + temps.nom, r.deltat, temps.unite) : '',
    };
  });

  const courbes = $derived.by(() => {
    const { ws, e, r } = vue;
    const out: Courbe[] = [];
    if (!ws) return { out, nomX: '', nomY: '' };
    const gx = ws.byName(E.axeX), gy = ws.byName(E.axeY);
    const d = ws.pages[app.page];
    const X = gx && d ? d.vars.get(gx.id) : undefined;
    const Y = gy && d ? d.vars.get(gy.id) : undefined;
    if (X && Y) out.push({ x: X, y: Y, couleur: '#000', points: true, ligne: false, nomY: E.axeY });
    if (E.afficherPrecedent && E.precedent) {
      out.push({ x: E.precedent.x, y: E.precedent.y, couleur: '#87ceeb', points: true, ligne: true, nomY: E.axeY });
    }
    if (e?.definie && r && !r.erreur) {
      const kx = e.modeles.findIndex((m) => m.y.nom === E.axeX);
      const ky = e.modeles.findIndex((m) => m.y.nom === E.axeY);
      if (kx >= 0 && ky >= 0) out.push({ x: r.valeurs[kx], y: r.valeurs[ky], couleur: '#0000ff', points: true, ligne: true, nomY: E.axeY });
    }
    const et = (g: typeof gx) => (g ? (g.unite ? `${g.nom}/${g.unite}` : g.nom) : '');
    return { out, nomX: et(gx), nomY: et(gy) };
  });

  $effect(() => {
    if (!zone) return;
    const ro = new ResizeObserver(([en]) => (taille = { w: en.contentRect.width, h: en.contentRect.height }));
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
    const [xmin, xmax] = bornesAuto(c.out.map((k) => k.x), true);
    const [ymin, ymax] = bornesAuto(c.out.map((k) => k.y), true);
    repere = dessiner(ctx, w, h, { nomX: c.nomX, nomY: c.nomY, xmin, xmax, ymin, ymax }, c.out);
  });

  function bouge(ev: MouseEvent) {
    if (!repere || !canvas) return;
    const b = canvas.getBoundingClientRect();
    const px = ev.clientX - b.left, py = ev.clientY - b.top;
    if (px < repere.gauche || px > repere.droite || py < repere.haut || py > repere.bas) curseur = null;
    else curseur = { x: repere.versMondeX(px), y: repere.versMondeY(py) };
  }

  function inserer(texte: string) {
    if (!memo) return;
    const a = memo.selectionStart, b = memo.selectionEnd;
    E.texte = E.texte.slice(0, a) + texte + E.texte.slice(b);
    queueMicrotask(() => {
      memo!.focus();
      memo!.selectionStart = memo!.selectionEnd = a + texte.length;
    });
  }

  function toucheMemo(ev: KeyboardEvent) {
    if (ev.key === 'F2' || (ev.key === 'Enter' && ev.ctrlKey)) {
      ev.preventDefault();
      ev.stopPropagation();
      E.calculer();
    }
  }

  function modifier(p: ParamEuler, coeff: number) {
    p.valeur = (Number.isFinite(p.valeur) ? p.valeur : 1) * coeff;
    E.calculer();
  }

  function valider(p: ParamEuler) {
    const t = saisies[p.nom];
    if (t === undefined) return;
    delete saisies[p.nom];
    const v = lireNombre(t);
    if (!Number.isFinite(v)) return;
    p.valeur = v;
    E.calculer();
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

<div class="fenetre">
  <div class="graphe-corps">
    <div class="panneau-euler">
      <fieldset class="expression">
        <legend>Modèle</legend>
        <textarea bind:this={memo} spellcheck="false" bind:value={E.texte} onkeydown={toucheMemo}></textarea>
      </fieldset>
      <div class="inserer">
        <button title="Insérer l'indice" onclick={() => inserer('i')}>i</button>
        <button title="Insérer i-1" onclick={() => inserer('[i-1]')}>[i-1]</button>
        {#if vue.temps}
          <button title="Insérer le pas de calcul" onclick={() => inserer('Δ' + vue.temps!.nom)}>Δ{vue.temps.nom}</button>
          <button onclick={() => inserer(vue.temps!.nom)}>{vue.temps.nom}</button>
        {/if}
        {#if E.axeY}<button onclick={() => inserer(E.axeY)}>{E.axeY}</button>{/if}
      </div>
      {#each vue.e?.erreurs ?? [] as er}
        <div class="erreur-modele">Ligne {er.ligne + 1} : {er.message}</div>
      {/each}
      <div class="ajuster">
        <button class="valider" title="Calculer (F2)" onclick={() => E.calculer()}>✓</button>
        <span class="pas">
          <button title="Diviser le nombre de pas par 2" onclick={() => E.changerNbrePas(E.nbrePas / 2)}>▼</button>
          N={E.nbrePas}
          <button title="Doubler le nombre de pas" onclick={() => E.changerNbrePas(E.nbrePas * 2)}>▲</button>
        </span>
        <span class="deltat">{vue.deltat}</span>
      </div>
      {#snippet ligneParam(p: ParamEuler, initiale: boolean)}
        <div class="ligne-param">
          <button title="÷2" onclick={() => modifier(p, 1 / COEFF_PARAM_RAPIDE)}>«</button>
          <button title="−2,3 %" onclick={() => modifier(p, 1 / COEFF_PARAM)}>&lt;</button>
          <input
            value={saisies[p.nom] ?? (Number.isFinite(p.valeur) ? general(p.valeur, 4) : '')}
            oninput={(ev) => (saisies[p.nom] = ev.currentTarget.value)}
            onkeydown={(ev) => ev.key === 'Enter' && valider(p)}
            onblur={() => valider(p)}
          />
          <button title="+2,3 %" onclick={() => modifier(p, COEFF_PARAM)}>&gt;</button>
          <button title="×2" onclick={() => modifier(p, COEFF_PARAM_RAPIDE)}>»</button>
          {#if initiale}
            <button class="signe" title="Valeur initiale = première mesure" onclick={() => { vue.e?.initialiser(app.page, p); E.calculer(); }}>=</button>
          {:else}
            <button class="signe" title="Changer le signe" onclick={() => modifier(p, -1)}>±</button>
          {/if}
          <span class="nom-param">{p.nom}</span>
        </div>
      {/snippet}
      {#if vue.initiales.length}
        <div class="titre-params">Valeurs initiales</div>
        <div class="params">{#each vue.initiales as p (p.nom)}{@render ligneParam(p, true)}{/each}</div>
      {/if}
      {#if vue.autres.length}
        <div class="titre-params">Paramètres</div>
        <div class="params">{#each vue.autres as p (p.nom)}{@render ligneParam(p, false)}{/each}</div>
      {/if}
      <fieldset class="resultats">
        <legend>Résultats</legend>
        <div class="texte-resultats">
          {#if vue.r?.erreur}
            <div class="rouge">{vue.r.erreur}</div>
          {:else if vue.r && vue.e}
            {#each vue.e.modeles as m, k}
              {#if m.y !== vue.temps}
                <div>Ecart relatif données-modèle</div>
                <div>{chainePrec(vue.r.precision[k]).trim()} sur {m.y.nom}</div>
              {/if}
            {/each}
          {/if}
          {#if E.afficherPrecedent && E.precedent}
            <div class="pale">Valeur précédente</div>
            <div class="pale">{E.precedent.params}</div>
            <div class="pale">{E.precedent.nbre}</div>
          {/if}
        </div>
      </fieldset>
    </div>
    <div class="graphe-droite">
      <div class="boutons compacts">
        <button class="bouton" class:actif={choixAxes} onclick={() => (choixAxes = !choixAxes)}>{@html ICONES.coord}Coord.</button>
        <button class="bouton" onclick={() => E.version++}>{@html ICONES.auto}Auto</button>
        <span class="sep"></span>
        <label class="choix"><input type="checkbox" bind:checked={E.afficherPrecedent} /> Calcul précédent</label>
        <span class="sep"></span>
        <button class="bouton" onclick={copier}>{@html ICONES.copiergr}Copier gr.</button>
      </div>
      {#if choixAxes}
        <div class="choix-axes">
          <span>Abscisse :</span>
          {#each vue.ws?.variables ?? [] as g}
            <button class:y={g.nom === E.axeX} onclick={() => { E.axeX = g.nom; E.sauver(); }}>{g.nom}</button>
          {/each}
          <span>Ordonnée :</span>
          {#each vue.ws?.variables ?? [] as g}
            <button class:y={g.nom === E.axeY} onclick={() => { E.axeY = g.nom; E.completerTexte(); E.sauver(); }}>{g.nom}</button>
          {/each}
        </div>
      {/if}
      <div class="graphe-canvas" bind:this={zone}>
        <canvas bind:this={canvas} onmousemove={bouge} onmouseleave={() => (curseur = null)}></canvas>
        {#if curseur}
          <div class="coord-info">{E.axeX} = {formatNombre(curseur.x)} ; {E.axeY} = {formatNombre(curseur.y)}</div>
        {/if}
      </div>
    </div>
  </div>
</div>

<style>
  .panneau-euler { width: 280px; min-width: 220px; display: flex; flex-direction: column; background: #f0f0f0; border-right: 1px solid #aaa; overflow: auto; font-size: 13px; }
  fieldset { margin: 2px 4px; padding: 0 2px 2px; border: 1px solid #bbb; }
  legend { font-size: 12px; padding: 0 3px; }
  .expression textarea { width: 100%; box-sizing: border-box; height: 100px; resize: vertical; font: 16px 'Segoe UI', system-ui, sans-serif; border: 1px solid #999; }
  .inserer { display: flex; gap: 2px; padding: 2px 4px; flex-wrap: wrap; }
  .inserer button { min-width: 28px; height: 24px; border: 1px solid #bbb; background: #fafafa; font-size: 13px; }
  .erreur-modele { color: #c00; font-size: 12px; padding: 0 6px; }
  .ajuster { display: flex; align-items: center; gap: 6px; padding: 3px 4px; border-top: 1px solid #ccc; border-bottom: 1px solid #ccc; }
  .valider { color: #c00; font-weight: bold; width: 28px; height: 26px; border: 1px solid #bbb; background: #f6f6f6; }
  .pas { display: flex; align-items: center; gap: 2px; }
  .pas button { width: 20px; height: 20px; padding: 0; font-size: 10px; border: 1px solid #bbb; background: #fafafa; }
  .deltat { margin-left: auto; font-size: 12px; }
  .titre-params { font-size: 12px; padding: 2px 6px 0; color: #444; }
  .params { background: #c8c8c8; }
  .ligne-param { display: flex; align-items: center; gap: 1px; padding: 2px; background: #f0f0f0; border-bottom: 1px solid #ccc; }
  .ligne-param button { width: 22px; height: 24px; padding: 0; color: #00c; font-weight: bold; border: 1px solid #bbb; background: #fafafa; }
  .ligne-param button.signe { color: #c00; }
  .ligne-param input { width: 90px; height: 22px; font-size: 15px; border: 1px solid #999; padding: 0 3px; }
  .nom-param { margin-left: auto; padding-right: 4px; }
  .resultats { flex: 1; display: flex; flex-direction: column; min-height: 80px; }
  .texte-resultats { flex: 1; overflow: auto; background: #fffbf0; border: 1px solid #ccc; padding: 2px 4px; font-size: 13px; user-select: text; }
  .rouge { color: #c00; }
  .pale { color: #5fa8d3; }
  .choix { display: flex; align-items: center; gap: 4px; font-size: 13px; padding: 0 6px; }
</style>
