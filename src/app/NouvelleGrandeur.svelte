<script lang="ts">
  /** Création d'une grandeur (newvar.pas) */
  import { app } from './state.svelte';

  type Genre = 'variable' | 'constante' | 'calculee' | 'derivee' | 'integrale' | 'lissage';
  let { genreInitial, fermer }: { genreInitial: Genre; fermer: () => void } = $props();

  const GENRES: { id: Genre; nom: string }[] = [
    { id: 'variable', nom: 'Variable expérimentale' },
    { id: 'constante', nom: 'Paramètre expérimental' },
    { id: 'calculee', nom: 'Grandeur calculée' },
    { id: 'derivee', nom: 'Dérivée' },
    { id: 'integrale', nom: 'Intégrale' },
    { id: 'lissage', nom: 'Lissage' },
  ];
  const variables = app.ws?.variables.map((g) => g.nom) ?? [];

  // svelte-ignore state_referenced_locally
  let genre = $state<Genre>(genreInitial);
  let nom = $state('');
  let unite = $state('');
  let signif = $state('');
  let expression = $state('');
  let x = $state(variables[0] ?? '');
  let y = $state(variables[1] ?? variables[0] ?? '');
  let ordre = $state(2);
  let erreur = $state('');

  function ok() {
    const e = app.ajouterGrandeur({ genre, nom, unite, signif, expression, x, y, ordre });
    if (e) erreur = e;
    else fermer();
  }
</script>

<div class="voile" role="presentation">
  <div class="dialogue" role="dialog" aria-label="Nouvelle grandeur">
    <div class="titre">Création d'une grandeur</div>
    <div class="corps nv">
      <fieldset>
        <legend>Type</legend>
        {#each GENRES as g}
          <label><input type="radio" name="genre" value={g.id} bind:group={genre} /> {g.nom}</label>
        {/each}
      </fieldset>
      <div class="champs">
        <!-- svelte-ignore a11y_autofocus -->
        <label>Symbole <input bind:value={nom} size="10" autofocus spellcheck="false" /></label>
        {#if genre !== 'lissage'}<label>Unité <input bind:value={unite} size="10" spellcheck="false" /></label>{/if}
        <label>Signification <input bind:value={signif} size="24" /></label>
        {#if genre === 'calculee'}
          <label class="col">Expression, par exemple 0,5*m*v^2 <input bind:value={expression} spellcheck="false" /></label>
        {:else if genre === 'derivee'}
          <label>Dérivée de <select bind:value={y}>{#each variables as v}<option>{v}</option>{/each}</select></label>
          <label>par rapport à <select bind:value={x}>{#each variables as v}<option>{v}</option>{/each}</select></label>
          <div class="note">Méthode et nombre de points : menu Options.</div>
        {:else if genre === 'integrale'}
          <label class="col">Intégrale de <input bind:value={expression} spellcheck="false" /></label>
          <label>par rapport à <select bind:value={x}>{#each variables as v}<option>{v}</option>{/each}</select></label>
        {:else if genre === 'lissage'}
          <label>Lissage de <select bind:value={y}>{#each variables as v}<option>{v}</option>{/each}</select></label>
          <label>Ordre <input type="number" min="1" max="10" bind:value={ordre} /></label>
        {:else if genre === 'variable'}
          <div class="note">Nouvelle colonne à remplir dans le tableau.</div>
        {:else}
          <div class="note">Une valeur par page, à saisir dans l'onglet Paramètres.</div>
        {/if}
        {#if erreur}<div class="rouge">{erreur}</div>{/if}
      </div>
    </div>
    <div class="pied">
      <button onclick={ok}>OK</button>
      <button onclick={fermer}>Annuler</button>
    </div>
  </div>
</div>

<style>
  .nv { display: flex; gap: 12px; }
  fieldset { display: flex; flex-direction: column; gap: 3px; border: 1px solid #ccc; padding: 4px 10px 8px; }
  .champs { display: flex; flex-direction: column; gap: 6px; min-width: 260px; }
  .col { display: flex; flex-direction: column; gap: 2px; }
  input[type='number'] { width: 60px; }
  .rouge { color: #b00020; }
</style>
