<script lang="ts">
  /**
   * Fichier > Nouveau > Arduino > Oscilloscope (arduinoOscillo.pas) par Web Serial, avec le
   * programme oscillo.ino fourni avec Regressi : commandes T<période µs>, C<voies>, H<synchro>,
   * G<seuil>, Start, Stop ; la carte renvoie nPoints lignes « t_µs,v1[,v2] ».
   */
  import { app } from '../state.svelte';
  import { LiaisonSerie, serieDisponible, VITESSES } from './serie';
  import {
    convertir, FREQUENCES_OSCILLO, periodeMicro, POINTS_OSCILLO, ReceptionOscillo, RESOLUTIONS, SYNCHRO_OSCILLO,
  } from '../../core/acquisition/oscillo';
  import { formatNombre } from '../format';

  let { fermer }: { fermer: () => void } = $props();

  const CLE = 'regressi-web-oscillo';
  const ini = (() => {
    try {
      return JSON.parse(localStorage.getItem(CLE) ?? '{}');
    } catch {
      return {};
    }
  })();
  let vitesse = $state<number>(ini.vitesse ?? 38400);
  let nPoints = $state<number>(ini.nPoints ?? 300);
  let resolution = $state<number>(ini.resolution ?? 1023);
  let deuxVoies = $state<boolean>(ini.deuxVoies ?? true);
  let frequence = $state<string>(ini.frequence ?? '1 kHz');
  let synchro = $state<number>(ini.synchro ?? 0);
  let seuil = $state<number>(ini.seuil ?? 512);
  let monocoup = $state<boolean>(ini.monocoup ?? true);
  let voies = $state<{ nom: string; unite: string; conversion: string }[]>(
    ini.voies ?? [
      { nom: 'u1', unite: 'V', conversion: '5*V/1023' },
      { nom: 'u2', unite: 'V', conversion: '5*V/1023' },
    ],
  );
  let configuration = $state(false);

  let liaison: LiaisonSerie | null = null;
  let connecte = $state(false);
  let enCours = $state(false);
  let reception = $state.raw<ReceptionOscillo | null>(null);
  /** Dernière acquisition complète */
  let derniere = $state.raw<ReceptionOscillo | null>(null);
  let progression = $state(0);
  let erreur = $state('');
  let canvas: HTMLCanvasElement | undefined = $state();

  const periode = $derived(periodeMicro(frequence));
  const duree = $derived((periode * nPoints) / 1e6);

  function enregistrerReglages() {
    try {
      localStorage.setItem(CLE, JSON.stringify({ vitesse, nPoints, resolution, deuxVoies, frequence, synchro, seuil, monocoup, voies }));
    } catch {
      /* sans conséquence */
    }
  }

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

  /** envoieSerie : commande terminée par LF, pause de 25 ms comme Regressi */
  async function envoyer(c: string) {
    await liaison?.ecrire(c + '\n');
    await new Promise((r) => setTimeout(r, 25));
  }

  async function demarrer() {
    if (!liaison) return;
    erreur = '';
    enregistrerReglages();
    await envoyer('T' + periode);
    await envoyer(deuxVoies ? 'C2' : 'C1');
    await envoyer('H' + synchro);
    if (synchro > 0) await envoyer('G' + Math.round(seuil));
    reception = new ReceptionOscillo(deuxVoies ? 2 : 1, nPoints);
    progression = 0;
    enCours = true;
    await envoyer('Start');
  }

  async function arreter() {
    enCours = false;
    reception = null;
    await envoyer('Stop');
  }

  function recevoir(ligne: string) {
    const r = reception;
    if (!enCours || !r) return;
    if (!r.ajouter(ligne)) return;
    progression = r.n;
    if (r.complete) {
      derniere = r;
      reception = null;
      enCours = false;
      dessiner();
      if (!monocoup) demarrer(); // l'Arduino s'arrête après chaque lecture
    }
  }

  function dessiner() {
    const c = canvas, r = derniere;
    if (!c || !r) return;
    const w = c.clientWidth, h = c.clientHeight;
    const dpr = window.devicePixelRatio || 1;
    c.width = w * dpr;
    c.height = h * dpr;
    const g = c.getContext('2d')!;
    g.scale(dpr, dpr);
    g.fillStyle = '#fff';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#ddd';
    for (let k = 1; k < 10; k++) {
      g.beginPath();
      g.moveTo((w * k) / 10, 0);
      g.lineTo((w * k) / 10, h);
      g.moveTo(0, (h * k) / 8);
      g.lineTo(w, (h * k) / 8);
      g.stroke();
    }
    const tmax = Math.max(r.t[r.n - 1] ?? 1, 1);
    ['#0000ff', '#ff0000'].slice(0, r.nVoies).forEach((couleur, k) => {
      g.strokeStyle = couleur;
      g.beginPath();
      r.voies[k].forEach((v, i) => {
        const x = (r.t[i] / tmax) * w, y = h - (v / resolution) * h;
        if (i) g.lineTo(x, y);
        else g.moveTo(x, y);
      });
      g.stroke();
    });
    if (synchro > 0) {
      g.strokeStyle = '#080';
      g.setLineDash([4, 4]);
      g.beginPath();
      g.moveTo(0, h - (seuil / resolution) * h);
      g.lineTo(w, h - (seuil / resolution) * h);
      g.stroke();
      g.setLineDash([]);
    }
  }

  $effect(() => {
    if (canvas) dessiner();
  });

  /** RegressiBtn : les valeurs converties partent dans Regressi (nouveau document, ou nouvelle page) */
  async function traitements() {
    const r = derniere;
    if (!r) return;
    if (enCours) await arreter();
    try {
      const colonnes: number[][] = [r.t.map((t) => t / 1e6)];
      for (let k = 0; k < r.nVoies; k++) colonnes.push(Array.from(convertir(voies[k].conversion, r.voies[k])));
      const noms = ['t', ...voies.slice(0, r.nVoies).map((v, k) => v.nom.trim() || `u${k + 1}`)];
      const unites = ['s', ...voies.slice(0, r.nVoies).map((v) => v.unite.trim())];
      enregistrerReglages();
      await liaison?.fermer();
      app.recevoirAcquisition({ noms, unites, colonnes }, 'oscillo.rw3');
      fermer();
    } catch (e) {
      erreur = (e as Error).message;
    }
  }

  async function quitter() {
    enregistrerReglages();
    if (enCours) await arreter();
    await liaison?.fermer();
    fermer();
  }
</script>

<div class="voile" role="presentation">
  <div class="dialogue oscillo" role="dialog" aria-label="Oscilloscope Arduino">
    <div class="titre">Acquisition par Arduino pour Regressi — oscilloscope</div>
    {#if !serieDisponible()}
      <div class="corps"><p class="rouge">Ce navigateur ne permet pas l'accès au port série : utilisez Chrome ou Edge sur ordinateur.</p></div>
    {:else}
      <div class="barre">
        <button onclick={() => (configuration = !configuration)} class:actif={configuration} title="Options de la voie série, déclenchement…">Configuration</button>
        {#if !connecte}
          <button onclick={connecter}>Connecter la carte…</button>
        {:else}
          <button onclick={demarrer} disabled={enCours} title="Lancer l'acquisition">Acquisition</button>
          <button onclick={arreter} disabled={!enCours}>Stop</button>
        {/if}
        <button onclick={traitements} disabled={!derniere} title="Envoyer les mesures vers le traitement">Traitements</button>
        <span class="sep"></span>
        <label><input type="radio" checked={!deuxVoies} onchange={() => (deuxVoies = false)} disabled={enCours} /> 1 voie</label>
        <label><input type="radio" checked={deuxVoies} onchange={() => (deuxVoies = true)} disabled={enCours} /> 2 voies</label>
        <label title="Pour Arduino Uno, ne pas dépasser 2 kHz">Fréq. échant. :
          <select bind:value={frequence} disabled={enCours}>{#each FREQUENCES_OSCILLO as f}<option>{f}</option>{/each}</select>
        </label>
        <span>Durée : {formatNombre(duree)} s</span>
        <select bind:value={synchro} disabled={enCours}>{#each SYNCHRO_OSCILLO as s, k}<option value={k}>{s}</option>{/each}</select>
        {#if synchro > 0}<label>Seuil <input type="range" min="0" max={resolution} bind:value={seuil} disabled={enCours} /></label>{/if}
        <label><input type="checkbox" bind:checked={monocoup} /> Monocoup</label>
      </div>
      {#if configuration}
        <div class="config">
          <label>Vitesse <select bind:value={vitesse} disabled={connecte}>{#each VITESSES as v}<option value={v}>{v} bauds</option>{/each}</select></label>
          <label>Nombre de points <select bind:value={nPoints}>{#each POINTS_OSCILLO as n}<option value={n}>{n}</option>{/each}</select></label>
          <label>Résolution <select bind:value={resolution}>{#each RESOLUTIONS as m, k}<option value={m}>{8 + 2 * k} bits</option>{/each}</select></label>
          <table>
            <thead><tr><td></td><td>Symbole</td><td>Unité</td><td>Conversion (V = valeur lue)</td></tr></thead>
            <tbody>
              {#each voies as v, k}
                <tr><td>Voie {k + 1}</td><td><input bind:value={v.nom} size="6" /></td><td><input bind:value={v.unite} size="4" /></td><td><input bind:value={v.conversion} size="14" /></td></tr>
              {/each}
            </tbody>
          </table>
          <div class="note">Programme à charger dans la carte : oscillo.ino (Uno, 300 points, 38400 bauds) ou oscilloDue.ino, fournis avec Regressi.</div>
        </div>
      {/if}
      <div class="ecran">
        <canvas bind:this={canvas}></canvas>
        {#if enCours}<progress max={nPoints} value={progression}></progress>{/if}
      </div>
    {/if}
    {#if erreur}<div class="rouge">{erreur}</div>{/if}
    <div class="pied">
      <span class="gris">{connecte ? (enCours ? `Acquisition : ${progression}/${nPoints}` : derniere ? `${derniere.n} points reçus` : 'Carte connectée') : 'Carte non connectée'}</span>
      <button onclick={quitter}>Quitter</button>
    </div>
  </div>
</div>

<style>
  .oscillo { width: min(960px, 96vw); }
  .barre, .config { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; padding: 6px 10px; border-bottom: 1px solid #ddd; }
  .config { background: #f6f6f6; }
  .sep { width: 1px; height: 20px; background: #ccc; }
  .ecran { position: relative; height: 360px; margin: 6px 10px; border: 1px solid #999; }
  .ecran canvas { width: 100%; height: 100%; display: block; }
  .ecran progress { position: absolute; left: 10px; right: 10px; bottom: 6px; width: calc(100% - 20px); }
  .pied { justify-content: space-between; }
  .actif { background: #cfe0f5; }
  .rouge { color: #b00020; padding: 0 10px; }
  .gris { color: #555; font-size: 13px; }
</style>
