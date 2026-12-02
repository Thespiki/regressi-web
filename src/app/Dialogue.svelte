<script lang="ts">
  /** Affiche la question en cours de `dialogues` (confirmation ou saisie). */
  import { dialogues } from './questions.svelte';

  let valeur = $state('');
  const d = $derived(dialogues.courante);

  $effect(() => {
    if (d) valeur = d.saisie ?? '';
  });

  function valider() {
    d?.fin(d.saisie !== undefined ? valeur : '');
  }
  function abandonner() {
    d?.fin(null);
  }
  function touche(e: KeyboardEvent) {
    if (e.key === 'Escape') { e.preventDefault(); abandonner(); }
    else if (e.key === 'Enter') { e.preventDefault(); valider(); }
  }
  function focus(n: HTMLElement) {
    n.focus();
    if (n instanceof HTMLInputElement) n.select();
  }
</script>

{#if d}
  <div class="voile dialogue-question" role="presentation" onkeydown={touche}>
    <div class="dialogue question" role="alertdialog" aria-modal="true" aria-label={d.texte}>
      <div class="titre">Regressi</div>
      <div class="corps">
        <p>{d.texte}</p>
        {#if d.saisie !== undefined}<input bind:value={valeur} use:focus />{/if}
      </div>
      <div class="pied">
        {#if d.saisie !== undefined}
          <button onclick={valider}>{d.ok}</button>
        {:else}
          <button class:danger={d.danger} onclick={valider} use:focus>{d.ok}</button>
        {/if}
        {#if d.annuler}<button onclick={abandonner}>{d.annuler}</button>{/if}
      </div>
    </div>
  </div>
{/if}

<style>
  .dialogue-question { z-index: 2500; }
  .question { max-width: 460px; }
  .question p { margin: 0; line-height: 1.45; white-space: pre-line; }
  .question input { width: 100%; box-sizing: border-box; }
  .pied .danger { background: #c62828; color: #fff; border-color: #8e0000; }
</style>
