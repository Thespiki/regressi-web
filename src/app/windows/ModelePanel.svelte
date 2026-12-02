<script lang="ts">
  /** Volet « Modélisation » de la fenêtre Graphe (graphvar.dfm : PanelModele). */
  import { app } from '../state.svelte';
  import { lireNombre } from '../format';
  import { general } from '../../core/modele/affichage';
  import ChoixModele from './ChoixModele.svelte';
  import type { ContexteGraphe } from '../contexte.svelte';

  let { ctx }: { ctx: ContexteGraphe } = $props();

  const COEFF_PARAM = 1.023;
  const COEFF_PARAM_RAPIDE = 2;

  const degres = $derived((app.version, app.doc?.angleEnDegre ?? false));
  let choixOuvert = $state(false);
  let optionsOuvert = $state(false);
  let saisies = $state<Record<string, string>>({});

  const modele = $derived.by(() => {
    ctx.version;
    return ctx.modele;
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

<div class="panneau-modele">
  <div class="outils-modele">
    <button class="bouton-v" title="Options de la modélisation" onclick={() => (optionsOuvert = !optionsOuvert)}>
      <svg viewBox="0 0 16 16" width="18" height="18"><path d="M2 13 L6 7 L9 10 L14 3" stroke="#c00" fill="none" stroke-width="1.5"/><circle cx="6" cy="7" r="1.3"/><circle cx="9" cy="10" r="1.3"/></svg>
      Options
    </button>
    <button class="bouton-v" title="Choisir un modèle prédéfini" onclick={() => (choixOuvert = true)}>
      <svg viewBox="0 0 16 16" width="18" height="18"><path d="M2 14 Q6 2 14 3" stroke="#c00" fill="none" stroke-width="1.5"/></svg>
      Modèles
    </button>
    <button class="bouton-v" title="Bornes : utiliser tous les points" onclick={() => {
      const m = ctx.modele;
      if (!m?.definie) return;
      m.modeles.forEach((_, k) => m.setBornes(ctx.page, k, 0, m.doc.pages[ctx.page].nmes - 1));
      ctx.lancerModele(false);
    }}>
      <svg viewBox="0 0 16 16" width="18" height="18"><path d="M3 2v12M13 2v12" stroke="#00a" stroke-width="1.5"/><path d="M3 8 L6 6 L6 10Z M13 8 L10 6 L10 10Z" fill="#000"/></svg>
      Bornes
    </button>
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
  .outils-modele { display: flex; gap: 2px; padding: 2px; border-bottom: 1px solid #ccc; }
  .bouton-v { display: flex; flex-direction: column; align-items: center; font-size: 11px; padding: 2px 4px; border: 1px solid #bbb; background: #f6f6f6; min-width: 52px; }
  .bouton-v:hover { background: #e5f1fb; border-color: #0078d7; }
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
