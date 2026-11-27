<script lang="ts">
  /**
   * Fichier > Nouveau > Arduino/micro:bit (arduinoU, arduinoPoint de Regressi) par Web Serial :
   * acquisition temporelle lente (le temps est donné par l'ordinateur) ou point par point
   * (la carte répond à « ? » ; une grandeur est entrée au clavier, ex. le volume versé).
   */
  import { untrack } from 'svelte';
  import { app } from '../state.svelte';
  import { documentDepuisTableau } from '../../core/io/texte';
  import { LiaisonSerie, serieDisponible, valeursLigne, VITESSES } from './serie';
  import { formatNombre, lireNombre } from '../format';

  let { fermer, modeInitial = 'temps' }: { fermer: () => void; modeInitial?: 'temps' | 'point' } = $props();

  let mode = $state<'temps' | 'point'>(untrack(() => modeInitial));
  let vitesse = $state(9600);
  let voies = $state([
    { nom: 'u1', unite: 'V' },
    { nom: 'u2', unite: '' },
    { nom: 'u3', unite: '' },
    { nom: 'u4', unite: '' },
  ]);
  let nomClavier = $state('V');
  let uniteClavier = $state('mL');
  let valeurClavier = $state('0');
  let liaison: LiaisonSerie | null = null;
  let connecte = $state(false);
  let enCours = $state(false);
  let lignes = $state<number[][]>([]);
  let nVoies = $state(0);
  let erreur = $state('');
  let derniere = $state('');
  let t0 = 0;
  let attentePoint: ((v: number[]) => void) | null = null;

  async function connecter() {
    erreur = '';
    try {
      liaison = new LiaisonSerie();
      await liaison.ouvrir(vitesse);
      connecte = true;
      liaison.lire(recevoir, (e) => {
        erreur = 'Liaison interrompue : ' + e.message;
        connecte = false;
        enCours = false;
      });
    } catch (e) {
      if ((e as Error).name !== 'NotFoundError') erreur = (e as Error).message;
      liaison = null;
    }
  }

  function recevoir(ligne: string) {
    derniere = ligne;
    const v = valeursLigne(ligne);
    if (!v.length) return;
    if (attentePoint) {
      const f = attentePoint;
      attentePoint = null;
      f(v);
      return;
    }
    if (mode !== 'temps' || !enCours) return;
    nVoies = Math.max(nVoies, v.length);
    lignes.push([(performance.now() - t0) / 1000, ...v]);
  }

  async function demarrer() {
    if (!liaison) return;
    lignes = [];
    nVoies = 0;
    t0 = performance.now();
    enCours = true;
    await liaison.ecrire('Start');
  }

  async function arreter() {
    enCours = false;
    await liaison?.ecrire('Stop');
  }

  async function mesurer() {
    if (!liaison) return;
    const x = lireNombre(valeurClavier);
    if (!Number.isFinite(x)) return void (erreur = `Valeur de ${nomClavier} incorrecte`);
    erreur = '';
    const v = await new Promise<number[] | null>((ok) => {
      attentePoint = ok;
      liaison!.ecrire('?');
      setTimeout(() => {
        if (attentePoint === ok) {
          attentePoint = null;
          ok(null);
        }
      }, 3000);
    });
    if (!v) return void (erreur = 'Pas de réponse de la carte (programme « point par point » chargé ?)');
    nVoies = Math.max(nVoies, v.length);
    lignes.push([x, ...v]);
  }

  async function terminer() {
    if (enCours) await arreter();
    if (!lignes.length) return void (erreur = 'Aucune mesure');
    const noms = [mode === 'temps' ? 't' : nomClavier.trim() || 'x', ...voies.slice(0, nVoies).map((v, k) => v.nom.trim() || `u${k + 1}`)];
    while (noms.length < nVoies + 1) noms.push(`u${noms.length}`);
    const unites = [mode === 'temps' ? 's' : uniteClavier.trim(), ...Array.from({ length: nVoies }, (_, k) => voies[k]?.unite.trim() ?? '')];
    const colonnes = noms.map((_, j) => lignes.map((l) => l[j] ?? NaN));
    await liaison?.fermer();
    app.charger(documentDepuisTableau({ noms, unites, colonnes }), 'arduino.rw3');
    app.modifie = true;
    app.fenetre = 'graphe';
    fermer();
  }

  async function annuler() {
    attentePoint = null;
    await liaison?.fermer();
    fermer();
  }
</script>

<div class="voile" role="presentation">
  <div class="dialogue" role="dialog" aria-label="Acquisition Arduino / micro:bit">
    <div class="titre">Acquisition Arduino / micro:bit (liaison série)</div>
    <div class="corps acq">
      {#if !serieDisponible()}
        <p class="rouge">Ce navigateur ne permet pas l'accès au port série : utilisez Chrome ou Edge sur ordinateur.</p>
      {:else}
        <fieldset disabled={connecte}>
          <legend>Mode</legend>
          <label><input type="radio" bind:group={mode} value="temps" /> Acquisition temporelle lente (programme « startstop » ou « simpleTemps »)</label>
          <label><input type="radio" bind:group={mode} value="point" /> Point par point (programme « simplePoint ») : une grandeur entrée au clavier</label>
          <label>Vitesse <select bind:value={vitesse}>{#each VITESSES as v}<option value={v}>{v} bauds</option>{/each}</select></label>
        </fieldset>
        <fieldset>
          <legend>Voies reçues (valeurs séparées par des virgules)</legend>
          <table>
            <thead><tr><td></td><td>Symbole</td><td>Unité</td></tr></thead>
            <tbody>
              {#each voies as v, k}
                <tr><td>Voie {k + 1}</td><td><input bind:value={v.nom} size="8" /></td><td><input bind:value={v.unite} size="6" /></td></tr>
              {/each}
            </tbody>
          </table>
          {#if mode === 'point'}
            <label>Grandeur au clavier <input bind:value={nomClavier} size="6" /> unité <input bind:value={uniteClavier} size="5" /></label>
          {/if}
        </fieldset>
        <div class="commandes">
          {#if !connecte}
            <button onclick={connecter}>Connecter la carte…</button>
          {:else if mode === 'temps'}
            <button onclick={demarrer} disabled={enCours}>Démarrer</button>
            <button onclick={arreter} disabled={!enCours}>Arrêter</button>
          {:else}
            <label>{nomClavier} = <input bind:value={valeurClavier} size="8" onkeydown={(e) => e.key === 'Enter' && mesurer()} /> {uniteClavier}</label>
            <button onclick={mesurer}>Mesure</button>
          {/if}
          <span class="gris">{connecte ? `${lignes.length} mesure(s)` : 'non connectée'}{derniere ? ` — reçu : ${derniere}` : ''}</span>
        </div>
        {#if lignes.length}
          <table class="dernieres">
            <tbody>
              {#each lignes.slice(-5) as l}
                <tr>{#each l as v}<td>{formatNombre(v)}</td>{/each}</tr>
              {/each}
            </tbody>
          </table>
        {/if}
      {/if}
      {#if erreur}<div class="rouge">{erreur}</div>{/if}
    </div>
    <div class="pied">
      <button onclick={terminer} disabled={!lignes.length}>Créer le document</button>
      <button onclick={annuler}>Annuler</button>
    </div>
  </div>
</div>

<style>
  .acq { display: flex; flex-direction: column; gap: 6px; min-width: 460px; max-width: 640px; }
  .acq fieldset { display: flex; flex-direction: column; gap: 4px; border: 1px solid #bbb; }
  .commandes { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
  .rouge { color: #b00020; }
  .gris { color: #555; font-size: 13px; }
  .dernieres { font-size: 13px; border-collapse: collapse; }
  .dernieres td { border: 1px solid #ddd; padding: 1px 6px; text-align: right; }
</style>
