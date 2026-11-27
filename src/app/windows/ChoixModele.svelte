<script lang="ts">
  /** Dialogue « Définition d'une modélisation » (choixmodele.dfm) : modèles prédéfinis. */
  import { app } from '../state.svelte';
  import { MODELES_PREDEFINIS, expressionModele, initialiser, type GenreModele } from '../../core/modele/predefinis';

  import { ctxVariables, type ContexteGraphe } from '../contexte.svelte';
  let { fermer, ctx = ctxVariables }: { fermer: () => void; ctx?: ContexteGraphe } = $props();
  let cosinus = $state(false);
  const groupes = ['Classiques', 'Oscillations', 'Spéciales'] as const;

  function choisir(genre: GenreModele) {
    const ws = ctx.ws, m = ctx.modele;
    const doc = ws?.doc;
    if (!ws || !doc || !m) return;
    const nX = ctx.axeX;
    const nY = ctx.axesY[0];
    if (!nX || !nY) {
      app.info("Choisissez d'abord l'abscisse et l'ordonnée du graphe", 'erreur');
      return;
    }
    const existe = (n: string) => {
      const g = ws.byName(n);
      return !!g && g.kind !== 'parametre';
    };
    const expr = expressionModele(genre, nX, nY, existe, doc.angleEnDegre, cosinus);
    if (expr.radians && doc.angleEnDegre) {
      doc.angleEnDegre = false;
      ws.rebuild();
    }
    const d = ws.pages[ctx.page];
    const X = Array.from(d?.vars.get(ws.byName(nX)!.id) ?? []);
    const Y = Array.from(d?.vars.get(ws.byName(nY)!.id) ?? []);
    const init = initialiser(genre, X, Y, doc.angleEnDegre, expr, cosinus);
    const lignes = init?.lignes ?? expr.lignes;
    const noms = init?.noms ?? expr.noms;
    ctx.texteModele = lignes.join('\n');
    m.compiler(lignes);
    if (!m.definie) {
      ctx.rafraichir();
      fermer();
      return;
    }
    // bornes : tous les points
    m.modeles.forEach((_, k) => m.setBornes(ctx.page, k, 0, doc.pages[ctx.page].nmes - 1));
    if (init) {
      noms.forEach((n, k) => {
        const g = m.parametres.find((p) => p.nom === n);
        if (g && Number.isFinite(init.valeurs[k])) m.setValeurParam(ctx.page, g, init.valeurs[k]);
      });
      ctx.lancerModele(true);
    } else {
      app.info("L'allure des données ne correspond pas à ce modèle : ajustez les paramètres à la main", 'erreur');
      ctx.lancerModele(false);
    }
    app.modifie = true;
    fermer();
  }
</script>

<div class="voile" role="presentation">
  <div class="dialogue choix" role="dialog" aria-label="Définition d'une modélisation">
    <div class="titre">Définition d'une modélisation : {ctx.axesY[0] ?? 'y'} en fonction de {ctx.axeX || 'x'}</div>
    <div class="corps">
      {#each groupes as gr}
        <div class="groupe">
          <div class="nom-groupe">{gr}</div>
          <div class="liste">
            {#each MODELES_PREDEFINIS.filter((m) => m.groupe === gr) as m}
              <button title={m.aide} onclick={() => choisir(m.genre)}>
                <span class="t">{m.titre}</span>
                <span class="a">{m.aide}</span>
              </button>
            {/each}
          </div>
        </div>
      {/each}
      <label><input type="checkbox" bind:checked={cosinus} /> Utilisation du cosinus (sinon sinus)</label>
      <p class="note">Filtres (passe-bas, passe-haut…) : disponibles avec les nombres complexes, dans une prochaine version.</p>
    </div>
    <div class="pied"><button onclick={fermer}>Annuler</button></div>
  </div>
</div>

<style>
  .choix { width: min(640px, 96vw); }
  .groupe { margin-bottom: 6px; }
  .nom-groupe { font-weight: 600; margin-bottom: 2px; }
  .liste { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 4px; }
  .liste button { display: flex; flex-direction: column; align-items: flex-start; padding: 4px 6px; border: 1px solid #bbb; background: #fafafa; text-align: left; }
  .liste button:hover { background: #e5f1fb; border-color: #0078d7; }
  .t { font-weight: 500; }
  .a { font-size: 11px; color: #555; }
  .note { margin: 0; font-size: 12px; color: #666; }
</style>
