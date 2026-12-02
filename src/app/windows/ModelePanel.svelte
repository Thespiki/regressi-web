<script lang="ts">
  /** Volet « Modélisation » de la fenêtre Graphe (graphvar.dfm : PanelModele). */
  import { app } from '../state.svelte';
  import { lireNombre } from '../format';
  import { general } from '../../core/modele/affichage';
  import ChoixModele from './ChoixModele.svelte';
  import { appliquerPredefini } from '../modelesPredefinis';
  import { lireConfigGraphe } from '../graph/config';
  import { confirmer } from '../questions.svelte';
  import type { GenreModele } from '../../core/modele/predefinis';
  import type { ContexteGraphe } from '../contexte.svelte';

  let { ctx }: { ctx: ContexteGraphe } = $props();

  const COEFF_PARAM = 1.023;
  const COEFF_PARAM_RAPIDE = 2;

  const degres = $derived((app.version, app.doc?.angleEnDegre ?? false));
  let choixOuvert = $state(false);
  /** menu déroulant ouvert sous un bouton (DropdownMenu des boutons Options, Modèles, Bornes) */
  let menu = $state<'options' | 'modeles' | 'bornes' | null>(null);

  /** ModeleMenu : modèles les plus courants, « Autres… » ouvre le dialogue */
  const RAPIDES: [GenreModele, string][] = [
    ['lineaire', 'Linéaire'], ['affine', 'Affine'], ['echelon', 'A*(1-exp(-t/τ))'], ['radio', 'Décroissance exp.'], ['parabole', 'Parabole'],
  ];

  /** ModeleGrBtnClick : une seule courbe → menu rapide, plusieurs → dialogue (choix de la courbe) */
  function boutonModeles() {
    if (ctx.axesY.length > 1) choixOuvert = true;
    else menu = menu === 'modeles' ? null : 'modeles';
  }

  function modeleRapide(genre: GenreModele) {
    menu = null;
    const nY = ctx.axesY[0];
    const fen = ctx.parametres ? app.doc?.fenetres : ctx.ws?.doc.fenetres;
    const cfg = fen ? lireConfigGraphe(fen, ctx.parametres ? 'GRAPHE CONST' : 'GRAPHE VAR') : [];
    const nX = cfg.find((c) => c.y === nY && ctx.ws?.byName(c.x))?.x ?? ctx.axeX;
    const e = appliquerPredefini(ctx, genre, { nX, nY });
    if (e) app.info(e, 'erreur');
  }

  /**
   * Bouton « Équa. diff. » (InitEquaDiffBtnClick) : valeurs initiales prises sur les mesures,
   * y0 = premier point modélisé, y'0 = pente des premiers points
   */
  function initEquaDiff() {
    const m = ctx.modele, ws = ctx.ws;
    if (!m?.definie || !ws) return;
    const d = ws.pages[ctx.page];
    let fait = false;
    m.modeles.forEach((mod, k) => {
      if (mod.ordre < 1) return;
      const gx = ws.byName(mod.x.nom), gy = ws.byName(mod.y.nom);
      const x = gx && d?.vars.get(gx.id), y = gy && d?.vars.get(gy.id);
      if (!x || !y) return;
      const [debut] = m.bornes(ctx.page, k);
      const p0 = m.parametres.find((p) => p.nom === mod.y.nom + '0');
      if (p0 && Number.isFinite(y[debut])) { m.setValeurParam(ctx.page, p0, y[debut]); fait = true; }
      const p1 = m.parametres.find((p) => p.nom === mod.y.nom + "'0");
      if (mod.ordre >= 2 && p1) {
        // pente sur les trois premiers points (moindres carrés)
        let sx = 0, sy = 0, sxx = 0, sxy = 0, n = 0;
        for (let i = debut; i <= Math.min(debut + 2, y.length - 1); i++) {
          if (!Number.isFinite(x[i]) || !Number.isFinite(y[i])) continue;
          sx += x[i]; sy += y[i]; sxx += x[i] * x[i]; sxy += x[i] * y[i]; n++;
        }
        const pente = n >= 2 ? (n * sxy - sx * sy) / (n * sxx - sx * sx) : NaN;
        if (Number.isFinite(pente)) { m.setValeurParam(ctx.page, p1, pente); fait = true; }
      }
    });
    if (!fait) {
      app.info("Pas de valeur initiale à régler : elles sont prises dans les mesures (Options > Ajuster la valeur initiale pour les ajuster)");
      return;
    }
    app.modifie = true;
    ctx.lancerModele(false);
  }

  /** RaZModeleClick : paramètres remis à leur ordre de grandeur, puis modèle effacé si on le demande */
  async function razModele() {
    menu = null;
    const m = ctx.modele;
    if (!m) return;
    if (m.definie && (await confirmer('Remettre les paramètres du modèle à leur valeur initiale ?', { ok: 'Oui', annuler: 'Non' }))) {
      ctx.ws?.doc.pages.forEach((_, p) => m.parametres.forEach((g) => m.setValeurParam(p, g, m.ordreDeGrandeur(g, p))));
      ctx.lancerModele(false);
    }
    if (ctx.texteModele.trim() && (await confirmer('Effacer le modèle ?', { ok: 'Effacer', annuler: 'Garder', danger: true }))) {
      ctx.texteModele = '';
      ctx.compilerModele();
    }
    app.modifie = true;
  }

  function imprimerModele() {
    menu = null;
    const lignes = [ctx.texteModele, '', ...(ctx.calculModele?.lignes ?? []).map((l) => l.texte)];
    const w = window.open('', '_blank');
    if (!w) return void app.info('Fenêtre d’impression bloquée par le navigateur', 'erreur');
    const doc = w.document;
    doc.title = 'Modélisation';
    const pre = doc.createElement('pre');
    pre.style.font = '14px "Segoe UI", sans-serif';
    pre.textContent = lignes.join('\n');
    doc.body.appendChild(pre);
    w.print();
  }

  function fermerMenus(e: MouseEvent) {
    if (menu && !(e.target as HTMLElement).closest('.groupe-menu')) menu = null;
  }
  let optionsOuvert = $state(false);
  let saisies = $state<Record<string, string>>({});

  const modele = $derived.by(() => {
    ctx.version;
    return ctx.modele;
  });
  const definie = $derived.by(() => {
    ctx.version;
    return !!ctx.modele?.definie;
  });
  /** Le bouton « Équa. diff. » n'apparaît qu'avec une équation différentielle */
  const aEquaDiff = $derived.by(() => {
    ctx.version;
    return !!ctx.modele?.definie && ctx.modele.modeles.some((x) => x.ordre > 0);
  });
  const params = $derived.by(() => {
    ctx.version;
    return ctx.modele?.definie ? ctx.modele.parametres : [];
  });
  const erreurs = $derived.by(() => {
    ctx.version;
    return ctx.modele?.erreurs ?? [];
  });

  // Changement de page : modèle recalculé avec les paramètres de la page.
  let pageVue = -1;
  $effect(() => {
    const p = ctx.page;
    if (p === pageVue) return;
    pageVue = p;
    if (ctx.modele?.definie) ctx.lancerModele(false);
  });

  function valeurAffichee(id: number): string {
    ctx.version;
    const g = params.find((x) => x.id === id);
    if (!g || !ctx.modele) return '';
    const v = ctx.modele.valeurParam(ctx.page, g);
    return Number.isFinite(v) ? general(v, 3) : '';
  }

  function modifier(id: number, coeff: number) {
    const m = ctx.modele;
    const g = params.find((x) => x.id === id);
    if (!m || !g) return;
    const v = m.valeurParam(ctx.page, g);
    m.setValeurParam(ctx.page, g, (Number.isFinite(v) ? v : 1) * coeff);
    app.modifie = true;
    if (ctx.traceAuto) ctx.lancerModele(false);
    else ctx.rafraichir();
  }

  function valider(id: number) {
    const m = ctx.modele;
    const g = params.find((x) => x.id === id);
    const t = saisies[id];
    if (!m || !g || t === undefined) return;
    const v = lireNombre(t);
    delete saisies[id];
    if (!Number.isFinite(v)) return;
    m.setValeurParam(ctx.page, g, v);
    app.modifie = true;
    ctx.lancerModele(false);
  }

  function couleurLigne(c: 'noir' | 'rouge' | 'bleu' | number): string {
    if (c === 'noir') return '#000';
    if (c === 'rouge') return '#c00';
    if (c === 'bleu') return '#00c';
    return '#' + c.toString(16).padStart(6, '0');
  }

  function toucheMemo(e: KeyboardEvent) {
    if (e.key === 'F2' || (e.key === 'Enter' && e.ctrlKey)) {
      e.preventDefault();
      e.stopPropagation();
      ctx.compilerModele();
    }
  }
</script>

<svelte:window onclick={fermerMenus} />

<div class="panneau-modele">
  <div class="outils-modele">
    <div class="groupe-menu">
      <button class="bouton-v" title="Options de modélisation (▾ : autres commandes)" onclick={() => { menu = null; optionsOuvert = !optionsOuvert; }}>
        <svg viewBox="0 0 16 16" width="18" height="18"><path d="M2 13 L6 7 L9 10 L14 3" stroke="#c00" fill="none" stroke-width="1.5"/><circle cx="6" cy="7" r="1.3"/><circle cx="9" cy="10" r="1.3"/></svg>
        Options
      </button>
      <button class="fleche-menu" title="Commandes de la modélisation" aria-label="Commandes de la modélisation" onclick={() => (menu = menu === 'options' ? null : 'options')}>▾</button>
      {#if menu === 'options'}
        <div class="menu-deroulant" role="menu">
          <button onclick={() => { menu = null; optionsOuvert = true; }}>Options de modélisation</button>
          <button onclick={() => { menu = null; ctx.voletModele = false; }}>Fermer modélisation</button>
          {#if !ctx.parametres}
            <button class:coche={app.residus} disabled={!definie} onclick={() => { menu = null; app.residus = !app.residus; }}>Résidus</button>
          {/if}
          <button class:coche={app.modeleEnTitre} disabled={!definie} onclick={() => { menu = null; app.modeleEnTitre = !app.modeleEnTitre; }}>Modèle en titre du graphe</button>
          <button disabled={!definie} onclick={imprimerModele}>Imprimer modélisation</button>
          <button onclick={razModele}>RàZ</button>
          {#if modele}
            <button class:coche={!!modele.options.chi2} onclick={() => { menu = null; modele.options.chi2 = !modele.options.chi2; ctx.lancerModele(true); }}>Calcul avec incertitudes, χ²</button>
          {/if}
        </div>
      {/if}
    </div>
    <div class="groupe-menu">
      <button class="bouton-v" title={ctx.axesY.length > 1 ? 'Définition d’une modélisation' : 'Modèles prédéfinis (Autres… : tous les modèles)'} onclick={boutonModeles}>
        <svg viewBox="0 0 16 16" width="18" height="18"><path d="M2 14 Q6 2 14 3" stroke="#c00" fill="none" stroke-width="1.5"/></svg>
        Modèles
      </button>
      {#if menu === 'modeles'}
        <div class="menu-deroulant" role="menu">
          {#each RAPIDES as [g, nom]}<button onclick={() => modeleRapide(g)}>{nom}</button>{/each}
          <hr />
          <button onclick={() => { menu = null; choixOuvert = true; }}>Autres…</button>
        </div>
      {/if}
    </div>
    {#if aEquaDiff}
      <button class="bouton-v" title="Valeurs initiales de l'équation différentielle prises sur les premiers points" onclick={initEquaDiff}>
        <svg viewBox="0 0 16 16" width="18" height="18"><path d="M2 13 Q5 3 9 8 T15 4" stroke="#c00" fill="none" stroke-width="1.4"/><circle cx="2.5" cy="12.5" r="1.6" fill="#00a"/></svg>
        Équa. diff.
      </button>
    {/if}
    <div class="groupe-menu">
      <button class="bouton-v" title="Bornes : faire glisser les triangles du graphe (▾ : RàZ des bornes)" onclick={() => app.info('Faites glisser les triangles noirs du graphe pour choisir les points modélisés')}>
        <svg viewBox="0 0 16 16" width="18" height="18"><path d="M3 2v12M13 2v12" stroke="#00a" stroke-width="1.5"/><path d="M3 8 L6 6 L6 10Z M13 8 L10 6 L10 10Z" fill="#000"/></svg>
        Bornes
      </button>
      <button class="fleche-menu" title="Menu des bornes" aria-label="Menu des bornes" onclick={() => (menu = menu === 'bornes' ? null : 'bornes')}>▾</button>
      {#if menu === 'bornes'}
        <div class="menu-deroulant" role="menu">
          <button disabled={!definie} onclick={() => {
            menu = null;
            const m = ctx.modele;
            if (!m?.definie) return;
            m.modeles.forEach((_, k) => m.setBornes(ctx.page, k, 0, m.doc.pages[ctx.page].nmes - 1));
            ctx.lancerModele(false);
          }}>RàZ des bornes (tous les points)</button>
        </div>
      {/if}
    </div>
    <button class="bouton-v" title={degres ? "Angles en degrés (cliquer pour passer en radians)" : "Angles en radians (cliquer pour passer en degrés)"} onclick={async () => {
      if (!(await app.basculerAngle())) return;
      // le contexte des paramètres se reconstruit sur app.version ; on relance le tracé du modèle
      ctx.actualiser?.();
      ctx.modele?.compiler(ctx.texteModele.split(/\r?\n/));
      ctx.lancerModele(false);
    }}>
      <svg viewBox="0 0 16 16" width="18" height="18"><path d="M2 13 H14 M2 13 L11 4" stroke="#000" fill="none" stroke-width="1.3"/><path d="M8 13 A6 6 0 0 0 6.2 8.8" stroke="#c00" fill="none"/></svg>
      Angles ({degres ? '°' : 'rad'})
    </button>
  </div>

  {#if optionsOuvert && modele}
    <div class="options-modele">
      <label><input type="radio" name="incert" checked={modele.options.incertitude === 'type'} onchange={() => { modele.options.incertitude = 'type'; ctx.lancerModele(true); }} /> Incertitude-type</label>
      <label><input type="radio" name="incert" checked={modele.options.incertitude === '95'} onchange={() => { modele.options.incertitude = '95'; ctx.lancerModele(true); }} /> Intervalle de confiance à 95 %</label>
      <label><input type="checkbox" checked={modele.options.ecartRelatif} onchange={(e) => { modele.options.ecartRelatif = e.currentTarget.checked; ctx.lancerModele(true); }} /> Écart relatif en %</label>
      <label><input type="checkbox" checked={modele.options.coeffCorrel} onchange={(e) => { modele.options.coeffCorrel = e.currentTarget.checked; ctx.lancerModele(true); }} /> Coefficient de corrélation</label>
      <label><input type="checkbox" checked={!!modele.options.chi2} onchange={(e) => { modele.options.chi2 = e.currentTarget.checked; ctx.lancerModele(true); }} /> Pondération par les incertitudes (χ²)</label>
      <label><input type="checkbox" checked={!!modele.options.levenbergMarquardt} onchange={(e) => { modele.options.levenbergMarquardt = e.currentTarget.checked; }} /> Méthode de Levenberg-Marquardt</label>
      <label title="Équation différentielle : la valeur initiale y0 devient un paramètre au lieu de la première mesure"><input type="checkbox" checked={modele.options.ajusteOrigine} onchange={(e) => { modele.options.ajusteOrigine = e.currentTarget.checked; ctx.compilerModele(); }} /> Ajuster la valeur initiale (équa. diff.)</label>
    </div>
  {/if}

  <fieldset class="expression">
    <legend>Expression du modèle</legend>
    <textarea
      spellcheck="false"
      bind:value={ctx.texteModele}
      onkeydown={toucheMemo}
      placeholder="exemple : u(t)=E*(1-exp(-t/τ))"
    ></textarea>
  </fieldset>
  {#each erreurs as e}
    <div class="erreur-modele">Ligne {e.ligne + 1} : {e.message}</div>
  {/each}

  <div class="ajuster">
    <button class="valider" title="Mettre à jour le modèle (F2)" onclick={() => ctx.compilerModele()}>✓</button>
    <button class="btn-ajuster" title="Ajuster les paramètres" onclick={() => ctx.lancerModele(true)}>
      <svg viewBox="0 0 16 16" width="16" height="16"><path d="M1 14 L5 9 L8 11 L15 2" stroke="#00a" fill="none" stroke-width="1.4"/><path d="M3 4 l2 2 M5 4 l-2 2 M10 10 l2 2 M12 10 l-2 2" stroke="#c00"/></svg>
      Ajuster
    </button>
    <label class="trace-auto"><input type="checkbox" bind:checked={ctx.traceAuto} /> Tracé auto.</label>
  </div>

  <div class="params">
    {#each params as g (g.id)}
      <div class="ligne-param">
        <button title="÷2" onclick={() => modifier(g.id, 1 / COEFF_PARAM_RAPIDE)}>«</button>
        <button title="−2,3 %" onclick={() => modifier(g.id, 1 / COEFF_PARAM)}>&lt;</button>
        <input
          value={saisies[g.id] ?? valeurAffichee(g.id)}
          oninput={(e) => (saisies[g.id] = e.currentTarget.value)}
          onkeydown={(e) => e.key === 'Enter' && valider(g.id)}
          onblur={() => valider(g.id)}
        />
        <button title="+2,3 %" onclick={() => modifier(g.id, COEFF_PARAM)}>&gt;</button>
        <button title="×2" onclick={() => modifier(g.id, COEFF_PARAM_RAPIDE)}>»</button>
        <button class="signe" title="Changer le signe" onclick={() => modifier(g.id, -1)}>±</button>
        <span class="nom-param">{g.nom}</span>
      </div>
    {/each}
  </div>

  <fieldset class="resultats">
    <legend>Résultats de la modélisation</legend>
    <div class="texte-resultats">
      {#each ctx.calculModele?.lignes ?? [] as l}
        <div style:color={couleurLigne(l.couleur)} title={l.info ?? ''}>{l.texte}</div>
      {/each}
    </div>
  </fieldset>
</div>

{#if choixOuvert}
  <ChoixModele {ctx} fermer={() => (choixOuvert = false)} />
{/if}

<style>
  .panneau-modele { width: 270px; min-width: 220px; display: flex; flex-direction: column; background: #f0f0f0; border-right: 1px solid #aaa; overflow: hidden; font-size: 13px; }
  .outils-modele { display: flex; flex-wrap: wrap; gap: 2px; padding: 2px; border-bottom: 1px solid #ccc; }
  .bouton-v { display: flex; flex-direction: column; align-items: center; font-size: 11px; padding: 2px 4px; border: 1px solid #bbb; background: #f6f6f6; min-width: 52px; }
  .bouton-v:hover { background: #e5f1fb; border-color: #0078d7; }
  .groupe-menu { position: relative; display: flex; }
  .fleche-menu { width: 14px; padding: 0; border: 1px solid #bbb; border-left: none; background: #f6f6f6; font-size: 10px; }
  .fleche-menu:hover { background: #e5f1fb; }
  .menu-deroulant { position: absolute; top: 100%; left: 0; z-index: 60; background: #fff; border: 1px solid #999; box-shadow: 2px 2px 6px rgba(0,0,0,.25); display: flex; flex-direction: column; min-width: 190px; padding: 2px 0; }
  .menu-deroulant button { text-align: left; border: none; background: none; padding: 4px 10px 4px 22px; font-size: 13px; position: relative; }
  .menu-deroulant button:hover:not(:disabled) { background: #e5f1fb; }
  .menu-deroulant button.coche::before { content: '✓'; position: absolute; left: 6px; }
  .menu-deroulant hr { margin: 2px 0; border: none; border-top: 1px solid #ddd; }
  .options-modele { display: flex; flex-direction: column; gap: 2px; padding: 4px 6px; background: #fff; border-bottom: 1px solid #ccc; font-size: 12px; }
  fieldset { margin: 2px 4px; padding: 0 2px 2px; border: 1px solid #bbb; }
  legend { font-size: 12px; padding: 0 3px; }
  .expression textarea { width: 100%; box-sizing: border-box; height: 90px; resize: vertical; font: 16px 'Segoe UI', system-ui, sans-serif; border: 1px solid #999; }
  .erreur-modele { color: #c00; font-size: 12px; padding: 0 6px; }
  .ajuster { display: flex; align-items: center; gap: 4px; padding: 3px 4px; border-top: 1px solid #ccc; border-bottom: 1px solid #ccc; }
  .valider { color: #c00; font-weight: bold; width: 28px; height: 26px; border: 1px solid #bbb; background: #f6f6f6; }
  .btn-ajuster { display: flex; align-items: center; gap: 4px; padding: 2px 14px; height: 26px; border: 1px solid #bbb; background: #f6f6f6; }
  .valider:hover, .btn-ajuster:hover { background: #e5f1fb; border-color: #0078d7; }
  .trace-auto { display: flex; align-items: center; gap: 3px; margin-left: 4px; }
  .params { background: #c8c8c8; min-height: 40px; max-height: 40%; overflow: auto; }
  .ligne-param { display: flex; align-items: center; gap: 1px; padding: 2px; background: #f0f0f0; border-bottom: 1px solid #ccc; }
  .ligne-param button { width: 22px; height: 24px; padding: 0; color: #00c; font-weight: bold; border: 1px solid #bbb; background: #fafafa; }
  .ligne-param button.signe { color: #c00; }
  .ligne-param input { width: 90px; height: 22px; font-size: 15px; border: 1px solid #999; padding: 0 3px; }
  .nom-param { margin-left: auto; padding-right: 4px; }
  .resultats { flex: 1; display: flex; flex-direction: column; min-height: 80px; }
  .texte-resultats { flex: 1; overflow: auto; background: #fffbf0; border: 1px solid #ccc; padding: 2px 4px; font-size: 13px; white-space: pre; user-select: text; }
</style>
