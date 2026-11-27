<script lang="ts">
  /**
   * Dialogues du menu Pages : Distribuer (pagedistrib.pas), Rééchantillonner (pageechant.pas),
   * Sélectionner (selpage.pas).
   */
  import { app } from './state.svelte';
  import { variablesExp } from '../core/model';

  let { genre, fermer }: { genre: 'distribuer' | 'reechantillonner' | 'selectionner'; fermer: () => void } = $props();

  const doc = app.doc!;
  // Distribuer
  const exp = variablesExp(doc);
  let gardees = $state(exp.map((_, k) => k === 0));
  let nomNouvelle = $state('XXX');
  // Rééchantillonner
  const nmes = doc.pages[app.page].nmes;
  let nouveau = $state(nmes);
  let unSurN = $state(false);
  let n = $state(2);
  // Sélectionner
  let actives = $state(doc.pages.map((p) => p.active));
  let erreur = $state('');

  /** Boutons − / + : puissance de 2 inférieure ou supérieure (NmesSpinClick) */
  const puiss2 = (x: number, haut: boolean) => {
    let p = 1;
    if (haut) {
      while (p <= x) p *= 2;
      return Math.min(65536, p);
    }
    while (p * 2 < x) p *= 2;
    return Math.max(16, p);
  };

  function ok() {
    if (genre === 'distribuer') {
      const nom = nomNouvelle.trim();
      if (!/^[\p{L}][\p{L}\p{N}_']*$/u.test(nom)) return void (erreur = 'Nom de la nouvelle grandeur incorrect');
      if (exp.some((v, k) => v.nom === nom && gardees[k])) return void (erreur = 'Ce nom est déjà celui d’une grandeur gardée');
      app.distribuer(new Set(exp.filter((_, k) => gardees[k]).map((v) => v.nom)), nom);
    } else if (genre === 'reechantillonner') {
      if (unSurN) {
        if (!(n >= 2)) return void (erreur = 'N doit valoir au moins 2');
        app.reechantillonner(Math.floor(nmes / n), Math.round(n));
      } else {
        if (!(nouveau >= 2 && nouveau <= 65536)) return void (erreur = 'Nombre de points entre 2 et 65536');
        app.reechantillonner(Math.round(nouveau), 0);
      }
    } else app.selectionnerPages(actives);
    fermer();
  }
</script>

<div class="voile" role="presentation">
  <div class="dialogue" role="dialog" aria-label="Pages">
    {#if genre === 'distribuer'}
      <div class="titre">Distribuer les variables en pages</div>
      <div class="corps">
        <div class="note">Chaque variable non cochée devient une page ; ses valeurs y prennent le nom ci-dessous. Les variables cochées sont recopiées sur chaque page.</div>
        <div class="liste">
          {#each exp as v, k}
            <label><input type="checkbox" bind:checked={gardees[k]} /> {v.nom}{v.unite ? ` (${v.unite})` : ''}</label>
          {/each}
        </div>
        <label>Nom de la nouvelle variable <input bind:value={nomNouvelle} size="8" /></label>
      </div>
    {:else if genre === 'reechantillonner'}
      <div class="titre">Rééchantillonner la page {app.page + 1}</div>
      <div class="corps">
        <div>Nombre de points actuel : {nmes}</div>
        <label><input type="checkbox" bind:checked={unSurN} /> Garder un point sur N</label>
        {#if unSurN}
          <label>N <input type="number" min="2" bind:value={n} /></label>
        {:else}
          <label>Nouveau nombre de points
            <button onclick={() => (nouveau = puiss2(nouveau, false))} title="Puissance de 2 inférieure">−</button>
            <input type="number" min="2" bind:value={nouveau} />
            <button onclick={() => (nouveau = puiss2(nouveau, true))} title="Puissance de 2 supérieure">+</button>
          </label>
          <div class="note">Moins de points : un point à intervalle régulier. Plus de points : interpolation par sinus cardinal.</div>
        {/if}
      </div>
    {:else}
      <div class="titre">Choix des pages</div>
      <div class="corps">
        <div class="liste">
          {#each doc.pages as p, k}
            <label><input type="checkbox" bind:checked={actives[k]} /> Page {k + 1}{p.commentaire ? ` : ${p.commentaire}` : ''}</label>
          {/each}
        </div>
        <div class="boutons-ligne">
          <button onclick={() => (actives = actives.map(() => true))}>Toutes</button>
          <button onclick={() => (actives = actives.map(() => false))}>Aucune</button>
        </div>
      </div>
    {/if}
    {#if erreur}<div class="rouge">{erreur}</div>{/if}
    <div class="pied">
      <button onclick={ok}>OK</button>
      <button onclick={fermer}>Annuler</button>
    </div>
  </div>
</div>

<style>
  .liste { display: flex; flex-direction: column; gap: 2px; max-height: 300px; overflow: auto; }
  .boutons-ligne { display: flex; gap: 6px; }
  .rouge { color: #b00020; padding: 0 12px; }
  input[type='number'] { width: 80px; }
</style>
