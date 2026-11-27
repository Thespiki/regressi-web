<script lang="ts">
  /**
   * Fichier > Nouveau > Simulation : une variable prend des valeurs régulièrement espacées,
   * les autres grandeurs se définissent ensuite dans le mémo (onglet Expressions).
   */
  import { app } from '../state.svelte';
  import { documentDepuisTableau } from '../../core/io/texte';
  import { lireNombre } from '../format';

  let { fermer }: { fermer: () => void } = $props();
  let nom = $state('t');
  let unite = $state('s');
  let mini = $state('0');
  let maxi = $state('10');
  let n = $state(101);
  let memo = $state('');
  let erreur = $state('');

  function creer() {
    const a = lireNombre(mini), b = lireNombre(maxi);
    if (!Number.isFinite(a) || !Number.isFinite(b) || a === b) return void (erreur = 'Bornes incorrectes');
    if (!(n >= 2 && n <= 32768)) return void (erreur = 'Nombre de points entre 2 et 32768');
    const N = Math.round(n);
    const x = Array.from({ length: N }, (_, i) => a + ((b - a) * i) / (N - 1));
    const doc = documentDepuisTableau({ noms: [nom.trim() || 't'], unites: [unite.trim()], colonnes: [x] });
    doc.memoGrandeurs = memo.split(/\r?\n/).filter((l) => l.trim() !== '');
    app.charger(doc, 'simulation.rw3');
    app.modifie = true;
    app.fenetre = 'grandeurs';
    app.onglet = 'expressions';
    fermer();
  }
</script>

<div class="voile" role="presentation">
  <div class="dialogue" role="dialog" aria-label="Simulation">
    <div class="titre">Nouvelle simulation</div>
    <div class="corps sim">
      <label>Variable <input bind:value={nom} size="6" /> unité <input bind:value={unite} size="6" /></label>
      <label>de <input bind:value={mini} size="8" /> à <input bind:value={maxi} size="8" /></label>
      <label>Nombre de points <input type="number" min="2" max="32768" bind:value={n} /></label>
      <label class="col">Expressions (facultatif, modifiables ensuite)
        <textarea bind:value={memo} rows="4" spellcheck="false" placeholder="exemple : x=0.5*sin(2*π*t/4)"></textarea>
      </label>
      {#if erreur}<div class="rouge">{erreur}</div>{/if}
    </div>
    <div class="pied">
      <button onclick={creer}>OK</button>
      <button onclick={fermer}>Annuler</button>
    </div>
  </div>
</div>

<style>
  .sim { display: flex; flex-direction: column; gap: 6px; min-width: 340px; }
  .sim input[type='number'] { width: 80px; }
  .col { display: flex; flex-direction: column; gap: 2px; }
  .sim textarea { font: 15px 'Segoe UI', system-ui, sans-serif; }
  .rouge { color: #b00020; }
</style>
