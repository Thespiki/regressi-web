<script lang="ts">
  /** Fichier > Nouveau > Son : microphone ou fichier audio (WaveForm de Regressi). */
  import { app } from '../state.svelte';
  import { documentDepuisTableau } from '../../core/io/texte';
  import { decoderFichierAudio, enregistrerMicro, reechantillonner, type Son } from './son';

  let { fermer }: { fermer: () => void } = $props();

  const FREQUENCES = [8000, 11025, 22050, 44100, 48000];
  const MAX_POINTS = 32768;
  let source = $state<'micro' | 'fichier'>('micro');
  let dureeMs = $state(100);
  let frequence = $state(44100);
  let declencher = $state(true);
  let seuilPct = $state(10);
  let debutFichier = $state(0);
  let fichier = $state<File | null>(null);
  let etat = $state<'pret' | 'attente' | 'erreur'>('pret');
  let niveau = $state(0);
  let erreur = $state('');
  let arret: AbortController | null = null;

  const nPoints = $derived(Math.round((dureeMs / 1000) * frequence));

  function creer(s: Son) {
    const t = Array.from(s.echantillons, (_, i) => i / s.frequence);
    const doc = documentDepuisTableau({ noms: ['t', 'son'], unites: ['s', ''], colonnes: [t, Array.from(s.echantillons)] });
    doc.pages[0].commentaire = `Son ${Math.round(s.frequence)} Hz`;
    app.charger(doc, 'son.rw3');
    app.modifie = true;
    app.fenetre = 'graphe';
    fermer();
  }

  async function lancer() {
    erreur = '';
    if (nPoints < 4) return void (erreur = 'Durée trop courte');
    if (nPoints > MAX_POINTS) return void (erreur = `Au plus ${MAX_POINTS} points : réduire la durée ou la fréquence`);
    try {
      if (source === 'fichier') {
        if (!fichier) return void (erreur = 'Choisir un fichier audio');
        const s = reechantillonner(await decoderFichierAudio(fichier), frequence);
        const d = Math.max(0, Math.round(debutFichier * s.frequence));
        const n = Math.min(Math.round((dureeMs / 1000) * s.frequence), s.echantillons.length - d);
        if (n < 4) return void (erreur = 'Le fichier est plus court que le début demandé');
        creer({ frequence: s.frequence, echantillons: s.echantillons.slice(d, d + n) });
        return;
      }
      etat = 'attente';
      arret = new AbortController();
      // marge pour que la réduction de fréquence garde la durée demandée
      const s = await enregistrerMicro({
        duree: dureeMs / 1000 + 0.01, seuil: declencher ? seuilPct / 100 : 0, preDeclenchement: 0.1,
        surNiveau: (v) => (niveau = v), arret: arret.signal,
      });
      const r = reechantillonner(s, frequence);
      creer({ frequence: r.frequence, echantillons: r.echantillons.slice(0, Math.round((dureeMs / 1000) * r.frequence)) });
    } catch (e) {
      etat = 'pret';
      if ((e as Error).name === 'AbortError') return;
      erreur = (e as Error).name === 'NotAllowedError' ? "Le navigateur n'a pas l'autorisation d'utiliser le microphone" : (e as Error).message;
    }
  }

  function annuler() {
    arret?.abort();
    fermer();
  }
</script>

<div class="voile" role="presentation">
  <div class="dialogue" role="dialog" aria-label="Acquisition du son">
    <div class="titre">Acquisition du son</div>
    <div class="corps acq">
      <fieldset>
        <legend>Source</legend>
        <label><input type="radio" bind:group={source} value="micro" /> Microphone</label>
        <label><input type="radio" bind:group={source} value="fichier" /> Fichier audio (.wav, .mp3…)</label>
        {#if source === 'fichier'}
          <input type="file" accept="audio/*,.wav" onchange={(e) => (fichier = e.currentTarget.files?.[0] ?? null)} />
          <label>Début <input type="number" min="0" step="0.01" bind:value={debutFichier} /> s</label>
        {/if}
      </fieldset>
      <fieldset>
        <legend>Échantillonnage</legend>
        <label>Durée <input type="number" min="1" step="1" bind:value={dureeMs} /> ms</label>
        <label>Fréquence
          <select bind:value={frequence}>{#each FREQUENCES as f}<option value={f}>{f} Hz</option>{/each}</select>
        </label>
        <div class={nPoints > MAX_POINTS ? 'rouge' : 'gris'}>{nPoints} points</div>
      </fieldset>
      {#if source === 'micro'}
        <fieldset>
          <legend>Déclenchement</legend>
          <label><input type="checkbox" bind:checked={declencher} /> Au dépassement du seuil</label>
          {#if declencher}<label>Seuil <input type="number" min="1" max="100" bind:value={seuilPct} /> % de la pleine échelle</label>{/if}
        </fieldset>
      {/if}
      {#if etat === 'attente'}
        <div class="attente">
          {declencher ? 'En attente du déclenchement…' : 'Enregistrement…'}
          <div class="niveau"><div style:width="{Math.min(100, niveau * 100)}%"></div><span style:left="{seuilPct}%"></span></div>
        </div>
      {/if}
      {#if erreur}<div class="rouge">{erreur}</div>{/if}
    </div>
    <div class="pied">
      <button onclick={lancer} disabled={etat === 'attente'}>{source === 'micro' ? 'Enregistrer' : 'Lire le fichier'}</button>
      <button onclick={annuler}>Annuler</button>
    </div>
  </div>
</div>

<style>
  .acq { display: flex; flex-direction: column; gap: 6px; min-width: 380px; }
  .acq fieldset { display: flex; flex-direction: column; gap: 4px; border: 1px solid #bbb; }
  .acq input[type='number'] { width: 80px; }
  .rouge { color: #b00020; }
  .gris { color: #555; font-size: 13px; }
  .attente { font-size: 14px; }
  .niveau { position: relative; height: 10px; border: 1px solid #888; margin-top: 4px; }
  .niveau div { height: 100%; background: #3a3; }
  .niveau span { position: absolute; top: -3px; bottom: -3px; width: 2px; background: #c00; }
</style>
