<script lang="ts">
  /** Options (options.pas) : réglages du calcul, de l'affichage et des fenêtres */
  import { app } from './state.svelte';
  import { prefs, type Disposition } from './preferences.svelte';
  import type { ChiffresSignif } from '../core/modele/affichage';

  let { fermer }: { fermer: () => void } = $props();

  type Onglet = 'calcul' | 'affichage' | 'fenetres';
  let onglet = $state<Onglet>('calcul');
  const p = prefs.p;
  let angleEnDegre = $state(app.doc?.angleEnDegre ?? false);
  let deriveeDegre = $state(p.deriveeDegre);
  let deriveePoints = $state(p.deriveePoints);
  let levenberg = $state(p.levenbergMarquardt);
  let chiffresSignif = $state<ChiffresSignif>(p.chiffresSignif);
  let incertitude = $state(p.incertitude);
  let disposition = $state<Disposition>(p.disposition);
  let sauvegardeAuto = $state(p.sauvegardeAuto);
  let entete = $state(p.entete);
  let erreur = $state('');

  /** DegreRGClick : nombre de points minimal selon le degré du lissage */
  const minPoints = (d: number) => (d === 1 ? 3 : d === 2 ? 5 : 7);
  $effect(() => {
    if (deriveePoints < minPoints(deriveeDegre)) deriveePoints = minPoints(deriveeDegre);
  });

  function ok() {
    const n = Math.round(deriveePoints);
    if (!(n >= 3 && n <= 41 && n % 2 === 1)) return void (erreur = 'Nombre de points de la dérivée : impair, entre 3 et 41');
    prefs.enregistrer({
      deriveeDegre, deriveePoints: n, levenbergMarquardt: levenberg, chiffresSignif, incertitude,
      disposition, sauvegardeAuto, entete: entete.trim(),
    });
    app.appliquerOptions(angleEnDegre);
    fermer();
  }
</script>

<div class="voile" role="presentation">
  <div class="dialogue options" role="dialog" aria-label="Options">
    <div class="titre">Options</div>
    <div class="onglets">
      <button class="onglet" class:actif={onglet === 'calcul'} onclick={() => (onglet = 'calcul')}>Calcul</button>
      <button class="onglet" class:actif={onglet === 'affichage'} onclick={() => (onglet = 'affichage')}>Affichage</button>
      <button class="onglet" class:actif={onglet === 'fenetres'} onclick={() => (onglet = 'fenetres')}>Fenêtres</button>
    </div>
    <div class="corps">
      {#if onglet === 'calcul'}
        <label title={app.doc ? 'Option enregistrée dans le fichier' : 'Ouvrez un fichier pour changer cette option'}>
          <input type="checkbox" bind:checked={angleEnDegre} disabled={!app.doc} /> Angle en degré
        </label>
        <fieldset>
          <legend>Méthode de calcul de la dérivée : type de lissage</legend>
          <label><input type="radio" name="degre" value={1} bind:group={deriveeDegre} /> Affine</label>
          <label><input type="radio" name="degre" value={2} bind:group={deriveeDegre} /> Parabolique</label>
          <label><input type="radio" name="degre" value={3} bind:group={deriveeDegre} /> Cubique</label>
          <label>Nombre de points pour le calcul de la dérivée
            <input type="number" min={minPoints(deriveeDegre)} max="41" step="2" bind:value={deriveePoints} />
          </label>
        </fieldset>
        <fieldset>
          <legend>Modélisation</legend>
          <label><input type="checkbox" bind:checked={levenberg} /> Algorithme de Levenberg-Marquardt</label>
        </fieldset>
      {:else if onglet === 'affichage'}
        <fieldset>
          <legend>Nombre de chiffres significatifs incertitude</legend>
          <label><input type="radio" name="cs" value="eduscol" bind:group={chiffresSignif} /> Eduscol : deux chiffres</label>
          <label><input type="radio" name="cs" value="gum" bind:group={chiffresSignif} /> GUM : deux si commence par 1 2 3</label>
          <label><input type="radio" name="cs" value="un" bind:group={chiffresSignif} /> Unique : un chiffre</label>
        </fieldset>
        <fieldset>
          <legend>Incertitudes des paramètres du modèle</legend>
          <label><input type="radio" name="inc" value="type" bind:group={incertitude} /> Incertitude-type</label>
          <label><input type="radio" name="inc" value="95" bind:group={incertitude} /> Intervalle de confiance à 95 %</label>
        </fieldset>
        <label class="col">En-tête d'impression
          <input bind:value={entete} placeholder="Nom, classe, titre du TP…" />
        </label>
      {:else}
        <fieldset>
          <legend>Disposition des fenêtres</legend>
          <label><input type="radio" name="disp" value="max" bind:group={disposition} /> Maximisé : une fenêtre à la fois</label>
          <label><input type="radio" name="disp" value="vert" bind:group={disposition} /> Mosaïque verticale : deux fenêtres côte à côte</label>
          <label><input type="radio" name="disp" value="horiz" bind:group={disposition} /> Mosaïque horizontale : deux fenêtres l'une sous l'autre</label>
          <label><input type="radio" name="disp" value="manuelle" bind:group={disposition} /> Disposition manuelle : séparation à déplacer</label>
        </fieldset>
        <label><input type="checkbox" bind:checked={sauvegardeAuto} /> Sauvegarde automatique dans le navigateur (Edition > Récupération sauvegarde auto.)</label>
      {/if}
      {#if erreur}<div class="rouge">{erreur}</div>{/if}
    </div>
    <div class="pied">
      <button onclick={ok}>OK</button>
      <button onclick={fermer}>Annuler</button>
    </div>
  </div>
</div>

<style>
  .options { min-width: 460px; }
  .options .onglets { padding: 4px 8px 0; }
  .options .corps { display: flex; flex-direction: column; gap: 8px; min-height: 260px; }
  fieldset { display: flex; flex-direction: column; gap: 3px; border: 1px solid #ccc; padding: 4px 10px 8px; }
  .col { display: flex; flex-direction: column; gap: 2px; }
  input[type='number'] { width: 60px; }
  .rouge { color: #b00020; }
</style>
