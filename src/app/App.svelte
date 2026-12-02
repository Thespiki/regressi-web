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
  import { ouvrirFichier, ouvrirFichierDepose, enregistrer, exporterTexte, nomAvecExtension, choisirFichier, envoyer, decoderTexte, ouvrirDepuisLien } from './files';
  import { exporterLatex, exporterPython, exporterTableur } from '../core/io/texte';
  import { pasDisponible } from './actions';
  import Rapport from './Rapport.svelte';
  import DialoguesPages from './DialoguesPages.svelte';
  import AcqSon from './acquisition/AcqSon.svelte';
  import AcqArduino from './acquisition/AcqArduino.svelte';
  import AcqOscillo from './acquisition/AcqOscillo.svelte';
  import Simulation from './acquisition/Simulation.svelte';
  import { viderFile } from './rapport';
  import { CALCULS_PAGE, type CalculPageMode } from '../core/pagecalc';
  import Options from './Options.svelte';
  import Pointage from './pointage/Pointage.svelte';
  import ImageIntensite from './pointage/ImageIntensite.svelte';
  import { prefs, type Disposition } from './preferences.svelte';
  import { lireEtat as etatPointage } from './pointage/session';
  import { confirmer } from './questions.svelte';
  import Dialogue from './Dialogue.svelte';

  let dialogueClavier = $state(false);
  let dialogueRapport = $state(false);
  // Avertissement « version en cours de développement », une fois par visite
  let avertissement = $state((() => {
    try {
      return sessionStorage.getItem('regressi-web-avertissement') !== 'vu';
    } catch {
      return true;
    }
  })());
  function fermerAvertissement() {
    avertissement = false;
    try {
      sessionStorage.setItem('regressi-web-avertissement', 'vu');
    } catch {
      /* sans conséquence */
    }
  }
  let dialogueAcq = $state<'son' | 'arduino-temps' | 'arduino-point' | 'oscillo' | 'simulation' | null>(null);
  /** Nouveau document : on prévient si le document ouvert n'est pas enregistré (verifSauve) */
  async function nouveauAcq(d: NonNullable<typeof dialogueAcq>) {
    if (app.modifie && !(await confirmer('Le document ouvert a été modifié et pas enregistré. Le remplacer quand même ?', { ok: 'Remplacer', danger: true }))) return;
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
  let dialogueEphemerides = $state(false);
  let dialogueOptions = $state(false);
  let dialogueEntete = $state(false);
  let texteEntete = $state('');
  let dialogueAcquisition = $state(false);

  /** Fenêtre > Cascade, mosaïques, Maximisé, Disposition manuelle */
  const tuile = $derived(prefs.p.disposition === 'vert' || prefs.p.disposition === 'horiz' || prefs.p.disposition === 'manuelle');
  function disposer(d: Disposition) {
    prefs.enregistrer({ disposition: d, ratio: d === 'manuelle' ? prefs.p.ratio : 0.5 });
    if (app.fenetre2 === app.fenetre) app.fenetre2 = app.fenetre === 'grandeurs' ? 'graphe' : 'grandeurs';
  }
  /** Séparation des deux fenêtres déplacée à la souris */
  function glisserSeparation(e: PointerEvent) {
    const zone = (e.currentTarget as HTMLElement).parentElement!;
    const r = zone.getBoundingClientRect();
    const vertical = prefs.p.disposition !== 'horiz';
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const bouge = (m: PointerEvent) => {
      const x = vertical ? (m.clientX - r.left) / r.width : (m.clientY - r.top) / r.height;
      prefs.p.ratio = Math.min(0.8, Math.max(0.2, x));
    };
    const fin = () => {
      window.removeEventListener('pointermove', bouge);
      window.removeEventListener('pointerup', fin);
      prefs.enregistrer({ ratio: prefs.p.ratio, disposition: prefs.p.disposition === 'max' ? 'manuelle' : prefs.p.disposition });
      window.dispatchEvent(new Event('resize'));
    };
    window.addEventListener('pointermove', bouge);
    window.addEventListener('pointerup', fin);
  }

  // En mosaïque, la seconde fenêtre est toujours différente de la première
  $effect(() => {
    if (tuile && app.fenetre2 === app.fenetre) app.fenetre2 = app.fenetre === 'grandeurs' ? 'graphe' : 'grandeurs';
  });

  // Sauvegarde automatique toutes les minutes et quand la page est quittée ou cachée
  $effect(() => {
    const id = setInterval(() => app.sauvegardeAuto(), 60_000);
    const cache = () => document.visibilityState === 'hidden' && app.sauvegardeAuto();
    const quitte = () => app.sauvegardeAuto();
    document.addEventListener('visibilitychange', cache);
    window.addEventListener('pagehide', quitte);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', cache);
      window.removeEventListener('pagehide', quitte);
    };
  });

  // Au chargement : on reprend là où on en était (document et pointage vidéo)
  // (un lien ?fichier=… est prioritaire ; la sauvegarde auto. reste récupérable par Edition)
  if (new URLSearchParams(location.search).has('fichier')) void ouvrirDepuisLien();
  else if (!app.doc) app.restaurerSession();
  const pointagePrecedent = etatPointage();
  if (pointagePrecedent && !app.pointage) app.ouvrirPointage(null, pointagePrecedent.visible !== false);

  $effect(() => {
    document.title = app.titre;
  });

  function voir(f: Fenetre) {
    if (!app.doc) return;
    if (f === 'grandeurs' || f === 'graphe' || f === 'fourier' || f === 'statistique' || f === 'grapheParam' || f === 'grapheEuler' || f === 'graphe3D') {
      if (tuile && f === app.fenetre2) return;
      app.fenetre = f;
    }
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
  const FENETRES: { id: Fenetre; nom: string }[] = [
    { id: 'grandeurs', nom: 'Grandeurs' }, { id: 'graphe', nom: 'Graphe des variables' }, { id: 'fourier', nom: 'Fourier' },
    { id: 'statistique', nom: 'Statistique' }, { id: 'grapheParam', nom: 'Graphe des paramètres' }, { id: 'grapheEuler', nom: 'Graphe Euler' }, { id: 'graphe3D', nom: 'Graphe 3D' },
  ];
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
            { label: 'Video', action: () => (app.ouvrirPointage()) },
            {
              label: 'Arduino/micro:bit',
              sous: [
                { label: 'Oscilloscope', action: () => nouveauAcq('oscillo') },
                { label: 'Acq. temporelle lente', action: () => nouveauAcq('arduino-temps') },
                { label: 'Point par point', action: () => nouveauAcq('arduino-point') },
                { label: 'Wifi', action: () => app.info('Wifi : Regressi dialogue avec la carte en UDP, ce qu’un navigateur ne permet pas. Reliez la carte par câble USB (Arduino > Temps, Point par point ou Oscilloscope).', 'erreur') },
              ],
            },
            { label: 'Son', action: () => nouveauAcq('son') },
            { label: 'Image', action: () => (app.module = { genre: 'image', fichier: null }) },
            { label: 'Ephémérides IMCCE', action: () => (dialogueEphemerides = true) },
          ],
        },
        { label: 'Ouvrir', raccourci: 'F3', action: () => ouvrirFichier() },
        { label: 'Enregistrer', raccourci: 'F2', action: () => enregistrer(false), inactif: !ouvert },
        { label: 'Enregistrer sous..', action: () => enregistrer(true), inactif: !ouvert },
        { label: 'Envoyer', action: () => envoyer(), inactif: !ouvert },
        { label: 'Fermer', action: () => app.fermerDocument(), inactif: !ouvert },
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
        { label: 'Supprimer', raccourci: 'Ctrl+Suppr', action: () => document.execCommand('delete') },
        { sep: true },
        { label: 'Coller page', action: () => coller('Coller une page : collez le tableau de valeurs', (t) => app.collerPage(t)), inactif: !ouvert },
        { label: 'Coller document', action: () => coller('Nouveau document : collez le tableau de valeurs', (t) => app.nouveauDepuisTexte(t, 'presse-papiers.rw3')) },
        { sep: true },
        { label: "En-tête d'impression", action: () => { texteEntete = prefs.p.entete; dialogueEntete = true; } },
        { label: 'Récupération sauvegarde auto.', action: async () => { if (!app.modifie || (await confirmer('Le document ouvert a été modifié et pas enregistré. Le remplacer quand même ?', { ok: 'Remplacer', danger: true }))) await app.recupererSauvegarde(); } },
        { label: 'Réinitialisation', action: async () => app.reinitialiser(await confirmer('Remettre les paramètres du modèle à leur valeur initiale ?', { ok: 'Oui', annuler: 'Non' }), !!app.texteModele.trim() && (await confirmer('Effacer le modèle ?', { ok: 'Effacer', annuler: 'Garder', danger: true }))), inactif: !ouvert },
        { label: 'Recalculer', raccourci: 'F4', action: () => app.ws && (app.ws.recalcule(), app.version++) },
      ],
    },
    {
      titre: 'Fenêtre',
      items: [
        { label: 'Cascade', action: () => disposer('cascade'), coche: prefs.p.disposition === 'cascade' },
        { label: 'mosaïque Vert.', action: () => disposer('vert'), coche: prefs.p.disposition === 'vert' },
        { label: 'mosaïque Horiz.', action: () => disposer('horiz'), coche: prefs.p.disposition === 'horiz' },
        { label: 'Maximisé', action: () => disposer('max'), coche: prefs.p.disposition === 'max' },
        { label: 'Disposition manuelle', action: () => disposer('manuelle'), coche: prefs.p.disposition === 'manuelle' },
        { sep: true },
        { label: 'Grandeurs', action: () => voir('grandeurs'), inactif: !ouvert },
        { label: 'graphe Variables', raccourci: 'F5', action: () => voir('graphe'), inactif: !ouvert },
        { label: 'Fourier', action: () => voir('fourier'), inactif: !ouvert },
        { label: 'Statistique', action: () => voir('statistique'), inactif: !ouvert },
        { label: 'graphe Paramètres', action: () => voir('grapheParam'), inactif: !ouvert },
        { label: 'Graphe 3D', action: () => voir('graphe3D'), inactif: !ouvert },
        { label: 'Acquisition', action: () => (dialogueAcquisition = true) },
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
        { label: 'Grouper', action: async () => (await confirmer('Mettre toutes les pages actives bout à bout dans une seule page ?', { ok: 'Grouper' })) && app.grouperLesPages(), inactif: !ouvert },
        { label: 'Grouper colonnes', action: async () => (await confirmer('Transformer les pages en colonnes ?', { ok: 'Transformer' })) && app.grouperEnColonnes(), inactif: !ouvert || (app.doc?.pages.length ?? 0) < 2 },
      ],
    },
    { titre: 'Options', items: [{ label: 'Options…', action: () => (dialogueOptions = true) }] },
    {
      titre: 'Aide',
      items: [
        { label: 'Table des matières', raccourci: 'F1', action: () => window.open('aide/index.html', '_blank', 'noopener') },
        { label: 'Documentation pdf', action: () => window.open('doc/regressi.pdf', '_blank', 'noopener') },
        { label: 'Doc. modélisation', action: () => window.open('doc/regressi-modelisation.pdf', '_blank', 'noopener') },
        { sep: true },
        { label: 'Signaler un bug / Suggérer', action: () => (dialogueRapport = true) },
        { label: 'à propos', action: () => (dialogueApropos = true) },
      ],
    },
  ]);

  function touches(e: KeyboardEvent) {
    const k = e.key;
    if (k === 'F1') {
      // aide de la fenêtre active
      e.preventDefault();
      const pages: Record<string, string> = { grandeurs: 'fenetregrandeurs.htm', graphe: 'fenetregraphe.htm', fourier: 'fenetrefourier.htm', statistique: 'fenetrestatistique.htm' };
      window.open('aide/index.html#' + (pages[app.fenetre] ?? 'general.htm'), '_blank', 'noopener');
    } else if (k === 'F2') {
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

{#snippet fenetreVue(f: Fenetre)}
  {#if f === 'grandeurs'}
    <Grandeurs />
  {:else if f === 'graphe'}
    <Graphe />
  {:else if f === 'fourier'}
    <Fourier />
  {:else if f === 'statistique'}
    <Statistique />
  {:else if f === 'grapheParam'}
    <Graphe ctx={ctxParametres} />
  {:else if f === 'grapheEuler'}
    <GrapheEuler />
  {:else if f === 'graphe3D'}
    <Graphe3D />
  {/if}
{/snippet}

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
  {#if app.occupe}
    <div class="sablier" role="status" aria-live="polite"><span class="rond"></span>{app.occupe}</div>
  {/if}

  <div class="toolbar">
    <button class="tb-btn petit" title="Enregistrer (F2)" onclick={() => enregistrer(false)} disabled={!ouvert}>{@html ICONES.enregistrer}</button>
    <button class="tb-btn petit" title="Ouvrir un fichier (F3)" onclick={() => ouvrirFichier()}>{@html ICONES.ouvrir}</button>
    <button class="tb-btn petit" title="Annuler suppression" onclick={() => app.annulerSuppression()} disabled={!ouvert}>{@html ICONES.annuler}</button>
    <button class="tb-btn" class:actif={ouvert && (app.fenetre === 'grandeurs' || (tuile && app.fenetre2 === 'grandeurs'))} onclick={() => voir('grandeurs')} disabled={!ouvert} title="Fenêtre grandeurs">{@html ICONES.grandeurs}Grandeurs</button>
    <button class="tb-btn" class:actif={ouvert && (app.fenetre === 'graphe' || (tuile && app.fenetre2 === 'graphe'))} onclick={() => voir('graphe')} disabled={!ouvert} title="Fenêtre graphique des variables (F5)">{@html ICONES.graphe}Graphe</button>
    <button class="tb-btn" class:actif={ouvert && (app.fenetre === 'fourier' || (tuile && app.fenetre2 === 'fourier'))} onclick={() => voir('fourier')} disabled={!ouvert} title="Fenêtre spectre de Fourier">{@html ICONES.fourier}Fourier</button>
    <button class="tb-btn" class:actif={ouvert && (app.fenetre === 'statistique' || (tuile && app.fenetre2 === 'statistique'))} onclick={() => voir('statistique')} disabled={!ouvert} title="Fenêtre statistique">{@html ICONES.statistique}Statistique</button>
    <button class="tb-btn" class:actif={ouvert && (app.fenetre === 'grapheEuler' || (tuile && app.fenetre2 === 'grapheEuler'))} onclick={() => voir('grapheEuler')} disabled={!ouvert} title="Graphe Euler">{@html ICONES.euler}Graphe Euler</button>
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
      <span>{prefs.p.entete}</span>
      <span>{new Date().toLocaleDateString('fr-FR')}</span>
    </div>
  {/if}
  <div class="mdi">
    {#if !app.doc}
      <div class="accueil">
        <div class="carte">
          <h1>Regressi <span class="sous-titre">version web</span></h1>
          <p class="en-cours">Version en cours de développement : certaines fonctions de Regressi manquent encore ou peuvent contenir des erreurs.</p>
          <p>
            Traitement de données expérimentales, modélisation et pointage vidéo, compatible avec les fichiers <b>.rw3</b>.
            Rien à installer : tout est calculé sur cet ordinateur, vos fichiers ne le quittent pas.
          </p>
          <div class="actions">
            <button onclick={() => ouvrirFichier()}>Ouvrir un fichier… (F3)</button>
            <button onclick={() => (dialogueClavier = true)}>Nouveau : saisie au clavier</button>
            <button onclick={() => (app.ouvrirPointage())}>Pointage vidéo</button>
            <button onclick={() => (app.module = { genre: 'image', fichier: null })}>Image</button>
            <a class="bouton-lien" href="aide/index.html" target="_blank" rel="noopener">Aide (F1)</a>
          </div>
          <p class="note">Vous pouvez aussi glisser-déposer dans cette fenêtre un fichier .rw3, .txt, .csv, des éphémérides .xml, une vidéo ou une image, ou coller un tableau (Edition > Coller document).</p>
          <p class="note">Regressi est un logiciel de Jean-Michel Millet. Version web : logiciel libre, licence GNU GPL v3.</p>
        </div>
      </div>
    {:else if tuile}
      <div class="mosaique" class:horiz={prefs.p.disposition === 'horiz'}>
        <div class="tuile" style:flex-basis="{prefs.p.ratio * 100}%">
          <div class="titre-tuile">{FENETRES.find((f) => f.id === app.fenetre)?.nom}</div>
          <div class="contenu-tuile">{@render fenetreVue(app.fenetre)}</div>
        </div>
        <div class="separation" role="separator" aria-label="Déplacer la séparation" onpointerdown={glisserSeparation}></div>
        <div class="tuile" style:flex-basis="{(1 - prefs.p.ratio) * 100}%">
          <div class="titre-tuile">
            <select bind:value={app.fenetre2} title="Fenêtre affichée ici">
              {#each FENETRES.filter((f) => f.id !== app.fenetre) as f}<option value={f.id}>{f.nom}</option>{/each}
            </select>
          </div>
          <div class="contenu-tuile">{@render fenetreVue(app.fenetre2)}</div>
        </div>
      </div>
    {:else}
      {@render fenetreVue(app.fenetre)}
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
{:else if dialogueAcq === 'oscillo'}
  <AcqOscillo fermer={() => (dialogueAcq = null)} />
{:else if dialogueAcq === 'simulation'}
  <Simulation fermer={() => (dialogueAcq = null)} />
{/if}

{#if dialogueOptions}
  <Options fermer={() => (dialogueOptions = false)} />
{/if}
{#if app.pointage}
  <Pointage fermer={() => (app.pointage = null)} cacher={() => app.pointage && (app.pointage.visible = false)} fichier={app.pointage.fichier} visible={app.pointage.visible} />
  {#if !app.pointage.visible}
    <button class="retour-pointage" onclick={() => app.ouvrirPointage()} title="Le pointage vidéo est resté ouvert : y revenir">▶ Revenir au pointage</button>
  {/if}
{/if}
{#if app.module?.genre === 'image'}
  <ImageIntensite fermer={() => (app.module = null)} fichier={app.module.fichier} />
{/if}

{#if dialogueEntete}
  <div class="voile" role="presentation">
    <div class="dialogue" role="dialog" aria-label="En-tête d'impression">
      <div class="titre">En-tête d'impression</div>
      <div class="corps">
        <label class="col">Texte imprimé en haut de chaque page (nom, classe, titre du TP…)
          <!-- svelte-ignore a11y_autofocus -->
          <input bind:value={texteEntete} size="50" autofocus />
        </label>
      </div>
      <div class="pied">
        <button onclick={() => { prefs.enregistrer({ entete: texteEntete.trim() }); dialogueEntete = false; }}>OK</button>
        <button onclick={() => (dialogueEntete = false)}>Annuler</button>
      </div>
    </div>
  </div>
{/if}

{#if dialogueAcquisition}
  <div class="voile" role="presentation">
    <div class="dialogue" role="dialog" aria-label="Acquisition">
      <div class="titre">Acquisition</div>
      <div class="corps acquisitions">
        <button onclick={() => { dialogueAcquisition = false; nouveauAcq('son'); }}>Son (microphone)</button>
        <button onclick={() => { dialogueAcquisition = false; nouveauAcq('arduino-temps'); }}>Arduino : en fonction du temps</button>
        <button onclick={() => { dialogueAcquisition = false; nouveauAcq('arduino-point'); }}>Arduino : point par point</button>
        <button onclick={() => { dialogueAcquisition = false; nouveauAcq('oscillo'); }}>Arduino : oscilloscope</button>
        <button onclick={() => { dialogueAcquisition = false; nouveauAcq('simulation'); }}>Simulation</button>
      </div>
      <div class="pied"><button onclick={() => (dialogueAcquisition = false)}>Fermer</button></div>
    </div>
  </div>
{/if}

{#if avertissement}
  <div class="voile" role="presentation">
    <div class="dialogue avertissement" role="dialog" aria-label="Version en cours de développement">
      <div class="titre">Version en cours de développement</div>
      <div class="contenu-avertissement">
        <p>Cette version web de Regressi <b>n'est pas terminée</b> : certaines fonctions du logiciel d'origine manquent encore, et des résultats peuvent être erronés.</p>
        <p>Vérifiez vos résultats importants et gardez une copie de vos fichiers.</p>
        <p>Si quelque chose ne fonctionne pas comme dans Regressi, vous pouvez le signaler (Aide &gt; Signaler un bug / Suggérer).</p>
      </div>
      <div class="pied">
        <button onclick={() => { fermerAvertissement(); dialogueRapport = true; }}>Signaler un problème</button>
        <button class="ok" onclick={fermerAvertissement}>J'ai compris</button>
      </div>
    </div>
  </div>
{/if}

{#if dialogueRapport}
  <Rapport fermer={() => (dialogueRapport = false)} />
{/if}

{#if dialogueEphemerides}
  <div class="voile" role="presentation">
    <div class="dialogue" role="dialog" aria-label="Ephémérides IMCCE">
      <div class="titre">Ephémérides IMCCE</div>
      <div class="corps">
        <p>Pour récupérer des éphémérides de planètes, comètes…, accédez au serveur d’éphémérides de l’Institut de mécanique céleste et de calcul des éphémérides (IMCCE) avec le bouton ci-dessous.</p>
        <p>Lorsque vous aurez généré les données, enregistrez-les dans un fichier VOTable (extension .xml) avec le bouton en haut à droite du tableau, puis ouvrez ce fichier ici (Fichier > Ouvrir, ou glisser-déposer).</p>
      </div>
      <div class="pied">
        <a class="bouton-lien" href="https://ssp.imcce.fr/forms/ephemeris" target="_blank" rel="noopener">Ouvrir le serveur de l’IMCCE</a>
        <button onclick={() => { dialogueEphemerides = false; ouvrirFichier(); }}>Ouvrir le fichier .xml…</button>
        <button onclick={() => (dialogueEphemerides = false)}>Fermer</button>
      </div>
    </div>
  </div>
{/if}

{#if dialogueApropos}
  <div class="voile" role="presentation" onclick={() => (dialogueApropos = false)}>
    <div class="dialogue" role="dialog" aria-label="À propos">
      <div class="titre">À propos</div>
      <div class="corps">
        <div><b>Regressi – version web</b> 0.1</div>
        <div>Regressi : © Jean-Michel Millet — <a href="https://regressi.fr" target="_blank" rel="noopener">regressi.fr</a></div>
        <div>Version web portée avec l'accord de l'auteur.</div>
        <div>Logiciel libre : vous pouvez le redistribuer et le modifier selon les termes de la licence GNU GPL version 3 ou ultérieure, sans aucune garantie.</div>
        <div>Signaler un problème, suggérer : contactpointage@tmwebsites.fr</div>
      </div>
      <div class="pied"><button>OK</button></div>
    </div>
  </div>
{/if}

{#if app.message}
  <div class="message" class:erreur={app.message.type === 'erreur'} role={app.message.type === 'erreur' ? 'alert' : 'status'}>
    {app.message.texte}
    {#if app.message.type === 'erreur'}
      <button onclick={() => (app.message = null)}>OK</button>
    {:else}
      <button class="fermer-message" title="Fermer" aria-label="Fermer" onclick={() => (app.message = null)}>×</button>
    {/if}
  </div>
{/if}

<Dialogue />
