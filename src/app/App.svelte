<script lang="ts">
  /** Fenêtre principale (regmain.pas) */
  import MenuBar, { type Menu } from './MenuBar.svelte';
  import Grandeurs from './windows/Grandeurs.svelte';
  import Graphe from './windows/Graphe.svelte';
  import Fourier from './windows/Fourier.svelte';
  import Statistique from './windows/Statistique.svelte';
  import { ctxParametres } from './contexte.svelte';
  import GrapheEuler from './windows/GrapheEuler.svelte';
  import Graphe3D from './windows/Graphe3D.svelte';
  import { app, type Fenetre } from './state.svelte';
  import { ICONES } from './icons';
  import { ouvrirFichier, ouvrirFichierDepose, enregistrer, exporterTexte, nomAvecExtension, choisirFichier, envoyer, decoderTexte } from './files';
  import { exporterLatex, exporterPython, exporterTableur } from '../core/io/texte';
  import { pasDisponible } from './actions';
  import Rapport from './Rapport.svelte';
  import DialoguesPages from './DialoguesPages.svelte';
  import AcqSon from './acquisition/AcqSon.svelte';
  import AcqArduino from './acquisition/AcqArduino.svelte';
  import Simulation from './acquisition/Simulation.svelte';
  import { viderFile } from './rapport';
  import { CALCULS_PAGE, type CalculPageMode } from '../core/pagecalc';

  let dialogueClavier = $state(false);
  let dialogueRapport = $state(false);
  let dialogueAcq = $state<'son' | 'arduino-temps' | 'arduino-point' | 'simulation' | null>(null);
  /** Nouveau document : on prévient si le document ouvert n'est pas enregistré (verifSauve) */
  function nouveauAcq(d: NonNullable<typeof dialogueAcq>) {
    if (app.modifie && !confirm('Le document ouvert a été modifié et pas enregistré. Le remplacer quand même ?')) return;
    dialogueAcq = d;
  }
  /** Collage : si le navigateur refuse la lecture directe du presse-papiers, zone où coller */
  let dialogueColler = $state<{ titre: string; action: (t: string) => void } | null>(null);
  let texteColle = $state('');
  let dialogueTri = $state(false);
  let dialoguePageCalc = $state(false);
  let dialoguePages = $state<'distribuer' | 'reechantillonner' | 'selectionner' | null>(null);
  let modePageCalc = $state<CalculPageMode>(1);
  let exprPageCalc = $state('');
  let erreurPageCalc = $state('');
  let nomTri = $state('');

  async function coller(titre: string, action: (t: string) => void) {
    try {
      const t = await navigator.clipboard.readText();
      if (t.trim()) {
        action(t);
        return;
      }
    } catch {
      /* lecture refusée : on passe par la zone de collage */
    }
    texteColle = '';
    dialogueColler = { titre, action };
  }

  function exporter(genre: 'py' | 'tex' | 'csv' | 'txt') {
    const ws = app.ws;
    if (!ws) return;
    if (genre === 'py') exporterTexte(nomAvecExtension('.py'), exporterPython(ws, app.page), 'Script Python', '.py', 'text/x-python');
    else if (genre === 'tex') exporterTexte(nomAvecExtension('.tex'), exporterLatex(ws, app.page), 'Tableau LaTeX', '.tex', 'application/x-tex');
    else if (genre === 'csv') exporterTexte(nomAvecExtension('.csv'), exporterTableur(ws, app.page, 'csv', true), 'Tableur CSV', '.csv', 'text/csv');
    else exporterTexte(nomAvecExtension('.txt'), exporterTableur(ws, app.page, 'txt'), 'Texte avec tabulation', '.txt');
  }

  const grandeursTri = $derived.by(() => {
    app.version;
    return app.ws?.grandeurs.filter((g) => g.kind === 'constante' || g.kind === 'parametre') ?? [];
  });

  // Rapports gardés hors ligne : renvoyés au démarrage et au retour du réseau.
  async function renvoyerEnAttente() {
    try {
      const n = await viderFile();
      if (n > 0) app.info(`${n} message(s) en attente ont été envoyés.`);
    } catch {
      /* sans conséquence */
    }
  }
  $effect(() => {
    renvoyerEnAttente();
    window.addEventListener('online', renvoyerEnAttente);
    return () => window.removeEventListener('online', renvoyerEnAttente);
  });
  let lignesClavier = $state([
    { nom: 't', unite: 's' },
    { nom: 'x', unite: 'm' },
    { nom: '', unite: '' },
  ]);
  let survolDepot = $state(false);
  let dialogueApropos = $state(false);

  $effect(() => {
    document.title = app.titre;
  });

  function voir(f: Fenetre) {
    if (!app.doc) return;
    if (f === 'grandeurs' || f === 'graphe' || f === 'fourier' || f === 'statistique' || f === 'grapheParam' || f === 'grapheEuler' || f === 'graphe3D') app.fenetre = f;
    else pasDisponible({ fourier: 'Fourier', statistique: 'Statistique', grapheParam: 'Graphe des paramètres', grapheEuler: 'Graphe Euler', graphe3D: 'Graphe 3D' }[f]);
  }

  function page(delta: number | 'debut' | 'fin') {
    if (!app.doc) return;
    const n = app.doc.pages.length;
    if (delta === 'debut') app.page = 0;
    else if (delta === 'fin') app.page = n - 1;
    else app.page = Math.min(n - 1, Math.max(0, app.page + delta));
  }

  function nouveauClavier() {
    const noms = lignesClavier.filter((l) => l.nom.trim() !== '').map((l) => ({ nom: l.nom.trim(), unite: l.unite.trim() }));
    if (noms.length === 0) return;
    app.nouveauClavier(noms);
    dialogueClavier = false;
    app.onglet = 'tableau';
  }

  const nd = (nom: string) => () => pasDisponible(nom);
  const ouvert = $derived(!!app.doc);

  const menus = $derived<Menu[]>([
    {
      titre: 'Fichier',
      items: [
        {
          label: 'Nouveau',
          sous: [
            { label: 'Clavier', action: () => (dialogueClavier = true) },
            { label: 'Simulation', action: () => nouveauAcq('simulation') },
            { label: 'Presse-Papiers', action: () => coller('Nouveau document : collez le tableau de valeurs', (t) => app.nouveauDepuisTexte(t, 'presse-papiers.rw3')) },
            { label: 'Video', action: nd('Vidéo (sera le module Pointage)') },
            {
              label: 'Arduino/micro:bit',
              sous: [
                { label: 'Oscilloscope', action: nd('Oscilloscope Arduino') },
                { label: 'Acq. temporelle lente', action: () => nouveauAcq('arduino-temps') },
                { label: 'Point par point', action: () => nouveauAcq('arduino-point') },
                { label: 'Wifi', action: nd('Arduino Wifi') },
              ],
            },
            { label: 'Son', action: () => nouveauAcq('son') },
            { label: 'Image', action: nd('Image') },
            { label: 'Ephémérides IMCCE', action: nd('Éphémérides IMCCE') },
          ],
        },
        { label: 'Ouvrir', raccourci: 'F3', action: () => ouvrirFichier() },
        { label: 'Enregistrer', raccourci: 'F2', action: () => enregistrer(false), inactif: !ouvert },
        { label: 'Enregistrer sous..', action: () => enregistrer(true), inactif: !ouvert },
        { label: 'Envoyer', action: () => envoyer(), inactif: !ouvert },
        { label: 'Recevoir', action: () => ouvrirFichier() },
        { label: 'Fusionner', action: async () => { const f = await choisirFichier(); if (f) app.fusionner(f.octets, f.nom, decoderTexte); }, inactif: !ouvert },
        { label: 'Importer traitements', action: async () => { const f = await choisirFichier('.rw3,.RW3'); if (f) app.importerTraitementsDe(f.octets, f.nom); }, inactif: !ouvert },
        { label: 'Imprimer', raccourci: 'Ctrl+P', action: () => window.print(), inactif: !ouvert },
        { label: 'Param. imprimante', action: () => window.print() },
        { label: 'Ouvrir ".csv horizontal"', action: () => ouvrirFichier(true) },
        { label: 'Exporter Python', action: () => exporter('py'), inactif: !ouvert },
        { label: 'Exporter Latex', action: () => exporter('tex'), inactif: !ouvert },
        { label: 'Exporter tableur (.csv)', action: () => exporter('csv'), inactif: !ouvert },
        { label: 'Exporter texte (.txt)', action: () => exporter('txt'), inactif: !ouvert },
      ],
    },
    {
      titre: 'Edition',
      items: [
        { label: 'Annuler suppression', action: () => app.annulerSuppression(), inactif: !ouvert },
        { label: 'Couper', raccourci: 'Ctrl+X', action: () => document.execCommand('cut') },
        { label: 'Copier', raccourci: 'Ctrl+C', action: () => document.execCommand('copy') },
        { label: 'Coller', raccourci: 'Ctrl+V', action: () => coller('Coller une page : collez le tableau de valeurs', (t) => app.collerPage(t)) },
        { label: 'Annuler', raccourci: 'Ctrl+Z', action: () => document.execCommand('undo') },
        { label: 'Supprimer', raccourci: 'Ctrl+Suppr', action: nd('Supprimer') },
        { sep: true },
        { label: 'Coller page', action: () => coller('Coller une page : collez le tableau de valeurs', (t) => app.collerPage(t)), inactif: !ouvert },
        { label: 'Coller document', action: () => coller('Nouveau document : collez le tableau de valeurs', (t) => app.nouveauDepuisTexte(t, 'presse-papiers.rw3')) },
        { sep: true },
        { label: "En-tête d'impression", action: nd("En-tête d'impression") },
        { label: 'Récupération sauvegarde auto.', action: nd('Récupération sauvegarde auto.') },
        { label: 'Réinitialisation', action: nd('Réinitialisation') },
        { label: 'Recalculer', raccourci: 'F4', action: () => app.ws && (app.ws.recalcule(), app.version++) },
      ],
    },
    {
      titre: 'Fenêtre',
      items: [
        { label: 'Cascade', action: nd('Cascade') },
        { label: 'mosaïque Vert.', action: nd('Mosaïque verticale') },
        { label: 'mosaïque Horiz.', action: nd('Mosaïque horizontale') },
        { label: 'Maximisé', action: () => {} },
        { label: 'Disposition manuelle', action: nd('Disposition manuelle') },
        { sep: true },
        { label: 'Grandeurs', action: () => voir('grandeurs'), inactif: !ouvert },
        { label: 'graphe Variables', raccourci: 'F5', action: () => voir('graphe'), inactif: !ouvert },
        { label: 'Fourier', action: () => voir('fourier'), inactif: !ouvert },
        { label: 'Statistique', action: () => voir('statistique'), inactif: !ouvert },
        { label: 'graphe Paramètres', action: () => voir('grapheParam'), inactif: !ouvert },
        { label: 'Graphe 3D', action: () => voir('graphe3D'), inactif: !ouvert },
        { label: 'Acquisition', action: nd('Acquisition') },
      ],
    },
    {
      titre: 'Pages',
      items: [
        { label: 'Suivante', raccourci: 'F8', action: () => page(1), inactif: !ouvert },
        { label: 'Précédente', raccourci: 'F7', action: () => page(-1), inactif: !ouvert },
        {
          label: 'Nouvelle',
          sous: [
            { label: 'Créer page vierge', action: () => app.nouvellePageVierge(), inactif: !ouvert },
            { label: 'Recopier page', action: () => app.recopierPageCourante(), inactif: !ouvert },
            { label: 'Calculer page', action: () => { erreurPageCalc = ''; dialoguePageCalc = true; }, inactif: !ouvert },
            { label: 'Presse-papiers', action: () => coller('Nouvelle page : collez le tableau de valeurs', (t) => app.collerPage(t)), inactif: !ouvert },
            { label: 'Distribuer', action: () => (dialoguePages = 'distribuer'), inactif: !ouvert },
          ],
        },
        { label: 'Supprimer', action: () => app.supprimerPageCourante(), inactif: !ouvert },
        { label: 'Trier', action: () => { nomTri = grandeursTri[0]?.nom ?? ''; if (nomTri) dialogueTri = true; else app.info('Pas de constante ni de paramètre pour trier les pages', 'erreur'); }, inactif: !ouvert },
        { label: 'Rééchantillonner', action: () => (dialoguePages = 'reechantillonner'), inactif: !ouvert },
        { label: 'Sélectionner', action: () => (dialoguePages = 'selectionner'), inactif: !ouvert },
        { label: 'Grouper', action: () => confirm('Mettre toutes les pages actives bout à bout dans une seule page ?') && app.grouperLesPages(), inactif: !ouvert },
        { label: 'Grouper colonnes', action: () => confirm('Transformer les pages en colonnes ?') && app.grouperEnColonnes(), inactif: !ouvert || (app.doc?.pages.length ?? 0) < 2 },
      ],
    },
    { titre: 'Options', items: [{ label: 'Options…', action: nd('Options') }] },
    {
      titre: 'Aide',
      items: [
        { label: 'Table des matières', action: nd('Aide en ligne') },
        { label: 'Documentation pdf', action: nd('Documentation') },
        { label: 'Doc. modélisation', action: nd('Documentation modélisation') },
        { sep: true },
        { label: 'Signaler un bug / Suggérer', action: () => (dialogueRapport = true) },
        { label: 'à propos', action: () => (dialogueApropos = true) },
      ],
    },
  ]);

  function touches(e: KeyboardEvent) {
    const k = e.key;
    if (k === 'F2') {
      e.preventDefault();
      if (app.fenetre === 'grandeurs' && app.onglet === 'expressions') app.miseAJour();
      else enregistrer(false);
    } else if (k === 'F3') {
      e.preventDefault();
      ouvrirFichier();
    } else if (k === 'F4') {
      e.preventDefault();
      app.ws?.recalcule();
      app.version++;
    } else if (k === 'F5') {
      e.preventDefault();
      voir('graphe');
    } else if (k === 'F7') {
      e.preventDefault();
      page(-1);
    } else if (k === 'F8') {
      e.preventDefault();
      page(1);
    } else if (e.ctrlKey && (k === 's' || k === 'S')) {
      e.preventDefault();
      enregistrer(false);
    } else if (e.ctrlKey && (k === 'o' || k === 'O')) {
      e.preventDefault();
      ouvrirFichier();
    }
  }

  function quitterPage(e: BeforeUnloadEvent) {
    if (app.modifie) e.preventDefault();
  }

  async function depose(e: DragEvent) {
    e.preventDefault();
    survolDepot = false;
    const f = e.dataTransfer?.files?.[0];
    if (f) await ouvrirFichierDepose(f);
  }
</script>

<svelte:window onkeydown={touches} onbeforeunload={quitterPage} />

<div
  class="app"
  class:depose={survolDepot}
  role="application"
  ondragover={(e) => {
    e.preventDefault();
    survolDepot = true;
  }}
  ondragleave={() => (survolDepot = false)}
  ondrop={depose}
>
  <MenuBar {menus} />

  <div class="toolbar">
    <button class="tb-btn petit" title="Enregistrer (F2)" onclick={() => enregistrer(false)} disabled={!ouvert}>{@html ICONES.enregistrer}</button>
    <button class="tb-btn petit" title="Ouvrir un fichier (F3)" onclick={() => ouvrirFichier()}>{@html ICONES.ouvrir}</button>
    <button class="tb-btn petit" title="Annuler" onclick={nd('Annuler')}>{@html ICONES.annuler}</button>
    <button class="tb-btn" class:actif={ouvert && app.fenetre === 'grandeurs'} onclick={() => voir('grandeurs')} disabled={!ouvert}>{@html ICONES.grandeurs}Grandeurs</button>
    <button class="tb-btn" class:actif={ouvert && app.fenetre === 'graphe'} onclick={() => voir('graphe')} disabled={!ouvert} title="Fenêtre graphique des variables (F5)">{@html ICONES.graphe}Graphe</button>
    <button class="tb-btn" class:actif={ouvert && app.fenetre === 'fourier'} onclick={() => voir('fourier')} disabled={!ouvert} title="Fenêtre spectre de Fourier">{@html ICONES.fourier}Fourier</button>
    <button class="tb-btn" class:actif={ouvert && app.fenetre === 'statistique'} onclick={() => voir('statistique')} disabled={!ouvert} title="Fenêtre statistique">{@html ICONES.statistique}Statistique</button>
    <button class="tb-btn" class:actif={ouvert && app.fenetre === 'grapheEuler'} onclick={() => voir('grapheEuler')} disabled={!ouvert}>{@html ICONES.euler}Graphe Euler</button>
  </div>

  {#if app.doc}
    <div class="barre-page">
      {#if app.doc.pages.length > 1}
        <button class="tb-btn petit" title="Première page" onclick={() => page('debut')}>{@html ICONES.premiere}</button>
        <button class="tb-btn petit" title="Page précédente F7" onclick={() => page(-1)}>{@html ICONES.precedente}</button>
        <span class="num">{app.page + 1}/{app.doc.pages.length}</span>
        <button class="tb-btn petit" title="Page suivante F8" onclick={() => page(1)}>{@html ICONES.suivante}</button>
        <button class="tb-btn petit" title="Dernière page" onclick={() => page('fin')}>{@html ICONES.derniere}</button>
      {/if}
      <input
        class="commentaire"
        title="Commentaire de la page courante (modifiable)"
        value={app.doc.pages[app.page]?.commentaire ?? ''}
        oninput={(e) => {
          app.doc!.pages[app.page].commentaire = (e.target as HTMLInputElement).value;
          app.modifie = true;
        }}
      />
    </div>
  {/if}

  {#if app.doc}
    <div class="entete-impression">
      <span>{app.nomFichier}{app.doc.pages.length > 1 ? ` — page ${app.page + 1}/${app.doc.pages.length}` : ''}{app.doc.pages[app.page]?.commentaire ? ` — ${app.doc.pages[app.page].commentaire}` : ''}</span>
      <span>{new Date().toLocaleDateString('fr-FR')}</span>
    </div>
  {/if}
  <div class="mdi">
    {#if !app.doc}
      <div class="accueil">
        <div class="carte">
          <h1>Traitement de données expérimentales</h1>
          <p>
            Version web compatible avec les fichiers <b>.rw3</b> de Regressi. Rien à installer : tout est calculé sur cet
            ordinateur, vos fichiers ne quittent pas l'ordinateur.
          </p>
          <div class="actions">
            <button onclick={() => ouvrirFichier()}>Ouvrir un fichier… (F3)</button>
            <button onclick={() => (dialogueClavier = true)}>Nouveau : saisie au clavier</button>
          </div>
          <p class="note">Vous pouvez aussi glisser-déposer un fichier .rw3, .txt ou .csv dans cette fenêtre, ou coller un tableau (Edition > Coller document).<br />Version de développement — non publiée.</p>
        </div>
      </div>
    {:else if app.fenetre === 'grandeurs'}
      <Grandeurs />
    {:else if app.fenetre === 'graphe'}
      <Graphe />
    {:else if app.fenetre === 'fourier'}
      <Fourier />
    {:else if app.fenetre === 'statistique'}
      <Statistique />
    {:else if app.fenetre === 'grapheParam'}
      <Graphe ctx={ctxParametres} />
    {:else if app.fenetre === 'grapheEuler'}
      <GrapheEuler />
    {:else if app.fenetre === 'graphe3D'}
      <Graphe3D />
    {/if}
  </div>
</div>

{#if dialogueClavier}
  <div class="voile" role="presentation">
    <div class="dialogue" role="dialog" aria-label="Nouveau fichier clavier">
      <div class="titre">Entrée des données au clavier</div>
      <div class="corps">
        <table>
          <thead><tr><td>Symbole</td><td>Unité</td></tr></thead>
          <tbody>
            {#each lignesClavier as l}
              <tr><td><input bind:value={l.nom} size="10" /></td><td><input bind:value={l.unite} size="10" /></td></tr>
            {/each}
          </tbody>
        </table>
        <button onclick={() => lignesClavier.push({ nom: '', unite: '' })}>+ grandeur</button>
      </div>
      <div class="pied">
        <button onclick={nouveauClavier}>OK</button>
        <button onclick={() => (dialogueClavier = false)}>Annuler</button>
      </div>
    </div>
  </div>
{/if}

{#if dialogueColler}
  <div class="voile" role="presentation">
    <div class="dialogue" role="dialog" aria-label="Coller">
      <div class="titre">{dialogueColler.titre}</div>
      <div class="corps">
        <p class="note">Collez ici (Ctrl+V) les valeurs copiées dans un tableur ou un autre logiciel : une colonne par grandeur, noms et unités en tête facultatifs.</p>
        <!-- svelte-ignore a11y_autofocus -->
        <textarea class="zone-coller" bind:value={texteColle} autofocus spellcheck="false"></textarea>
      </div>
      <div class="pied">
        <button disabled={!texteColle.trim()} onclick={() => { const d = dialogueColler!; dialogueColler = null; d.action(texteColle); }}>OK</button>
        <button onclick={() => (dialogueColler = null)}>Annuler</button>
      </div>
    </div>
  </div>
{/if}

{#if dialogueTri}
  <div class="voile" role="presentation">
    <div class="dialogue" role="dialog" aria-label="Trier les pages">
      <div class="titre">Trier les pages</div>
      <div class="corps">
        <label>Par valeur croissante de
          <select bind:value={nomTri}>{#each grandeursTri as g}<option>{g.nom}</option>{/each}</select>
        </label>
      </div>
      <div class="pied">
        <button onclick={() => { dialogueTri = false; app.trierLesPages(nomTri); }}>OK</button>
        <button onclick={() => (dialogueTri = false)}>Annuler</button>
      </div>
    </div>
  </div>
{/if}

{#if dialoguePages}
  <DialoguesPages genre={dialoguePages} fermer={() => (dialoguePages = null)} />
{/if}

{#if dialoguePageCalc}
  <div class="voile" role="presentation">
    <div class="dialogue" role="dialog" aria-label="Création d'une page calculée">
      <div class="titre">Création d'une page calculée</div>
      <div class="corps page-calc">
        <fieldset>
          <legend>Type de calcul</legend>
          {#each CALCULS_PAGE as c, k}
            <label><input type="radio" name="pagecalc" value={k} bind:group={modePageCalc} /> {c}</label>
          {/each}
        </fieldset>
        {#if modePageCalc === 5}
          <label class="col">Expression de la nouvelle page, par exemple page(2)-page(1)
            <input bind:value={exprPageCalc} spellcheck="false" />
          </label>
          <div class="note">page(n) est la valeur de chaque variable sur la page n, à la même valeur de {app.doc?.variables[0]?.nom ?? 'la première variable'}.</div>
        {:else}
          <div class="note">Calcul sur toutes les pages expérimentales, aux valeurs de {app.doc?.variables[0]?.nom ?? 'la première variable'} communes à toutes.</div>
        {/if}
        {#if erreurPageCalc}<div class="rouge">{erreurPageCalc}</div>{/if}
      </div>
      <div class="pied">
        <button onclick={() => { const e = app.calculerNouvellePage(modePageCalc, exprPageCalc); if (e) erreurPageCalc = e; else dialoguePageCalc = false; }}>OK</button>
        <button onclick={() => (dialoguePageCalc = false)}>Abandon</button>
      </div>
    </div>
  </div>
{/if}

{#if dialogueAcq === 'son'}
  <AcqSon fermer={() => (dialogueAcq = null)} />
{:else if dialogueAcq === 'arduino-temps' || dialogueAcq === 'arduino-point'}
  <AcqArduino fermer={() => (dialogueAcq = null)} modeInitial={dialogueAcq === 'arduino-point' ? 'point' : 'temps'} />
{:else if dialogueAcq === 'simulation'}
  <Simulation fermer={() => (dialogueAcq = null)} />
{/if}

{#if dialogueRapport}
  <Rapport fermer={() => (dialogueRapport = false)} />
{/if}

{#if dialogueApropos}
  <div class="voile" role="presentation" onclick={() => (dialogueApropos = false)}>
    <div class="dialogue" role="dialog" aria-label="À propos">
      <div class="titre">À propos</div>
      <div class="corps">
        <div><b>Traitement de données – version web</b> (développement)</div>
        <div>Fondée sur Regressi de Jean-Michel Millet (association Évariste) — regressi.fr</div>
        <div>Contact : contactpointage@tmwebsites.fr</div>
      </div>
      <div class="pied"><button>OK</button></div>
    </div>
  </div>
{/if}

{#if app.message}
  <div class="message" class:erreur={app.message.type === 'erreur'}>
    {app.message.texte}
    <button onclick={() => (app.message = null)}>OK</button>
  </div>
{/if}
