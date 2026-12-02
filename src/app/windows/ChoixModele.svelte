<script lang="ts">
  /**
   * Dialogue « Définition d'une modélisation » (choixmodele.dfm / TChoixModeleDlg) :
   * onglets Manuelle, Classiques, Filtres, Oscillations, Spéciales ; choix de la courbe modélisée ;
   * OK (premier modèle), Remplacer modèle ou Ajouter modèle (4 au plus).
   */
  import { untrack } from 'svelte';
  import { app } from '../state.svelte';
  import { MODELES_PREDEFINIS, expressionModele, initialiser, type GenreModele } from '../../core/modele/predefinis';
  import { lireConfigGraphe } from '../graph/config';
  import { Modelisation } from '../../core/modele/modelisation';
  import { ctxVariables, type ContexteGraphe } from '../contexte.svelte';

  let { fermer, ctx = ctxVariables }: { fermer: () => void; ctx?: ContexteGraphe } = $props();

  type Onglet = 'Manuelle' | 'Classiques' | 'Filtres' | 'Oscillations' | 'Spéciales';
  const ONGLETS: Onglet[] = ['Manuelle', 'Classiques', 'Filtres', 'Oscillations', 'Spéciales'];
  const MAX_MODELES = 4;

  // état pris à l'ouverture du dialogue
  const existant = untrack(() => (ctx.modele?.definie ? ctx.modele.modeles.length : 0));
  let onglet = $state<Onglet>('Classiques');
  let choisi = $state<GenreModele | null>(null);
  let cosinus = $state(false);
  let erreur = $state('');

  /** Courbes y(x) du graphe : on choisit celle à modéliser (CoordRG) */
  const coords = untrack(() => {
    const fen = ctx.parametres ? app.doc?.fenetres : ctx.ws?.doc.fenetres;
    const cfg = fen ? lireConfigGraphe(fen, ctx.parametres ? 'GRAPHE CONST' : 'GRAPHE VAR') : [];
    return ctx.axesY.map((y) => ({ y, x: cfg.find((c) => c.y === y && ctx.ws?.byName(c.x))?.x ?? ctx.axeX }));
  });
  let coord = $state(0);
  const cx = $derived(coords[coord]?.x ?? ctx.axeX);
  const cy = $derived(coords[coord]?.y ?? ctx.axesY[0] ?? 'y');

  // Onglet Manuelle : type de modélisation et expression (GenreModeleRG, yEdit)
  let genreManuel = $state(untrack(() => (ctx.modele?.definie ? Math.min(2, ctx.modele.modeles[0]?.ordre ?? 0) : 0)));
  const entete = $derived(genreManuel === 2 ? `${cy}''=` : genreManuel === 1 ? `${cy}'=` : `${cy}(${cx})=`);
  let expression = $state('');
  let manuelTouche = false;
  $effect(() => {
    const e = entete;
    if (!manuelTouche) expression = e;
  });
  let syntaxe = $state('');

  /** Allure de chaque modèle (vignette des boutons) : y(x) sur [0, 1] */
  const ALLURES: Record<GenreModele, (x: number) => number> = {
    lineaire: (x) => x,
    affine: (x) => 0.3 + 0.6 * x,
    parabole: (x) => 0.1 + 3.2 * (x - 0.5) ** 2,
    echelon: (x) => 1 - Math.exp(-x * 5),
    radio: (x) => Math.exp(-x * 5),
    puissance: (x) => x ** 3,
    sinus: (x) => 0.5 + 0.45 * Math.sin(2 * Math.PI * 2 * x),
    sinusAmorti: (x) => 0.5 + 0.45 * Math.sin(2 * Math.PI * 4 * x) * Math.exp(-x * 3),
    qualite: (x) => 0.5 + 0.45 * Math.cos(2 * Math.PI * 3 * x) * Math.exp(-x * 2.5),
    sinusDiverge: (x) => 0.5 + 0.08 * Math.sin(2 * Math.PI * 4 * x) * Math.exp(x * 1.7),
    gauss: (x) => Math.exp(-(((x - 0.5) / 0.13) ** 2) / 2),
    lorentz: (x) => 1 / (1 + ((x - 0.5) / 0.06) ** 2),
    logistique: (x) => 1 / (1 + Math.exp((0.5 - x) / 0.08)),
    sigmoide: (x) => 1 - 1 / (1 + (x / 0.4) ** 4),
    michaelis: (x) => x / (0.15 + x),
    doubleExp: (x) => Math.exp(-x * 2) - Math.exp(-x * 12),
  };
  function vignette(genre: GenreModele): string {
    const f = ALLURES[genre];
    const pts: string[] = [];
    for (let k = 0; k <= 40; k++) {
      const x = k / 40;
      const y = Math.max(-0.05, Math.min(1.05, f(x)));
      pts.push(`${(4 + x * 52).toFixed(1)},${(34 - y * 30).toFixed(1)}`);
    }
    return pts.join(' ');
  }

  /** Paramètres et grandeurs déjà pris : un modèle ajouté prend d'autres noms (a1, τ1…) */
  function nomPris(n: string, ajout: boolean) {
    const ws = ctx.ws;
    const g = ws?.byName(n);
    if (g && g.kind !== 'parametre') return true;
    return ajout && !!ctx.modele?.parametres.some((p) => p.nom === n);
  }

  function lignesActuelles(): string[] {
    return ctx.texteModele.split(/\r?\n/).filter((l) => l.trim() !== '');
  }

  /** Prédéfini (ModeleBtnClick puis NouveauBtnClick / AjouteBtnClick) */
  function appliquerPredefini(genre: GenreModele, ajout: boolean) {
    const ws = ctx.ws, m = ctx.modele;
    const doc = ws?.doc;
    if (!ws || !doc || !m) return;
    const nX = cx, nY = cy;
    if (!nX || !nY || !ws.byName(nX) || !ws.byName(nY)) {
      erreur = "Choisissez d'abord l'abscisse et l'ordonnée du graphe";
      return;
    }
    const expr = expressionModele(genre, nX, nY, (n) => nomPris(n, ajout), doc.angleEnDegre, cosinus);
    if (expr.radians && doc.angleEnDegre) {
      doc.angleEnDegre = false;
      ws.rebuild();
    }
    const d = ws.pages[ctx.page];
    const X = Array.from(d?.vars.get(ws.byName(nX)!.id) ?? []);
    const Y = Array.from(d?.vars.get(ws.byName(nY)!.id) ?? []);
    const init = initialiser(genre, X, Y, doc.angleEnDegre, expr, cosinus);
    const nouvelles = init?.lignes ?? expr.lignes;
    const noms = init?.noms ?? expr.noms;
    const lignes = ajout ? [...lignesActuelles(), ...nouvelles] : nouvelles;
    // valeurs des paramètres déjà ajustés, gardées en cas d'ajout
    const anciens = ajout ? m.parametres.map((p) => ({ nom: p.nom, v: m.valeurParam(ctx.page, p) })) : [];
    ctx.texteModele = lignes.join('\n');
    m.compiler(lignes);
    if (!m.definie) {
      ctx.rafraichir();
      fermer();
      return;
    }
    const n = doc.pages[ctx.page].nmes;
    m.modeles.forEach((_, k) => {
      if (!ajout || k >= existant) m.setBornes(ctx.page, k, 0, n - 1);
    });
    for (const a of anciens) {
      const g = m.parametres.find((p) => p.nom === a.nom);
      if (g && Number.isFinite(a.v)) m.setValeurParam(ctx.page, g, a.v);
    }
    if (init) {
      noms.forEach((nom, k) => {
        const g = m.parametres.find((p) => p.nom === nom);
        if (g && Number.isFinite(init.valeurs[k])) m.setValeurParam(ctx.page, g, init.valeurs[k]);
      });
      ctx.lancerModele(true);
    } else {
      app.info("L'allure des données ne correspond pas à ce modèle : ajustez les paramètres à la main", 'erreur');
      ctx.lancerModele(false);
    }
    app.modifie = true;
    fermer();
  }

  /** Onglet Manuelle : vérifie l'expression sans rien changer (bouton Syntaxe) */
  function verifier(): boolean {
    if (!ctx.ws) return false;
    const ligne = expression.trim();
    if (!/=\s*\S/.test(ligne)) {
      syntaxe = "Complétez l'expression après le signe =";
      return false;
    }
    // la compilation réécrit les paramètres du document : on les remet ensuite tels quels
    const ws = ctx.ws, doc = ws.doc;
    const sauve = {
      modelisation: [...doc.modelisation],
      parametres: doc.parametres.map((p) => ({ ...p })),
      pages: doc.pages.map((p) => ({ v: [...p.paramValeurs], i: [...p.paramIncert], s: [...p.paramStdev] })),
    };
    const essai = new Modelisation(ws);
    const ok = essai.compiler([ligne]);
    syntaxe = ok ? 'Syntaxe correcte' : (essai.erreurs[0]?.message ?? 'Expression incorrecte');
    doc.modelisation = sauve.modelisation;
    doc.parametres = sauve.parametres;
    doc.pages.forEach((p, k) => {
      p.paramValeurs = sauve.pages[k].v;
      p.paramIncert = sauve.pages[k].i;
      p.paramStdev = sauve.pages[k].s;
    });
    ws.rebuild();
    if (ctx.modele?.definie) ctx.modele.compiler(sauve.modelisation);
    return ok;
  }

  function appliquerManuel(ajout: boolean) {
    if (!verifier()) return;
    const lignes = ajout ? [...lignesActuelles(), expression.trim()] : [expression.trim()];
    ctx.texteModele = lignes.join('\n');
    ctx.compilerModele();
    if (ctx.modele?.definie) {
      const n = ctx.ws?.doc.pages[ctx.page]?.nmes ?? 0;
      ctx.modele.modeles.forEach((_, k) => {
        if (!ajout || k >= existant) ctx.modele!.setBornes(ctx.page, k, 0, Math.max(0, n - 1));
      });
      ctx.lancerModele(true);
    } else ctx.rafraichir();
    app.modifie = true;
    fermer();
  }

  function valider(ajout: boolean) {
    erreur = '';
    if (onglet === 'Manuelle') return appliquerManuel(ajout);
    if (onglet === 'Filtres') return;
    if (!choisi) {
      erreur = 'Cliquez sur un modèle';
      return;
    }
    appliquerPredefini(choisi, ajout);
  }

  function touche(e: KeyboardEvent) {
    if (e.key === 'Escape') fermer();
  }
  const peutAjouter = $derived(existant > 0 && existant < MAX_MODELES);
</script>

<div class="voile" role="presentation" onkeydown={touche}>
  <div class="dialogue choix" role="dialog" aria-label="Définition d'une modélisation">
    <div class="titre">Définition d'une modélisation</div>
    <div class="onglets" role="tablist">
      {#each ONGLETS as o}
        <button role="tab" aria-selected={onglet === o} class:actif={onglet === o} onclick={() => { onglet = o; erreur = ''; }}>{o}</button>
      {/each}
    </div>
    <div class="corps">
      {#if onglet === 'Manuelle'}
        <fieldset class="genre">
          <legend>Type de modélisation</legend>
          <label><input type="radio" name="genre" checked={genreManuel === 0} onchange={() => (genreManuel = 0)} /> Fonction</label>
          <label><input type="radio" name="genre" checked={genreManuel === 1} onchange={() => (genreManuel = 1)} /> Équa. diff. ordre 1</label>
          <label><input type="radio" name="genre" checked={genreManuel === 2} onchange={() => (genreManuel = 2)} /> Équa. diff. ordre 2</label>
        </fieldset>
        <div class="saisie">
          <input
            class="expression"
            bind:value={expression}
            oninput={() => { manuelTouche = true; syntaxe = ''; }}
            onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); valider(false); } }}
            spellcheck="false"
            aria-label="Expression du modèle"
          />
          <button onclick={verifier}>Syntaxe</button>
        </div>
        {#if genreManuel === 2}<p class="note">Dérivée : {cy}' (vitesse) ; les valeurs initiales {cy}0 et {cy}'0 sont des paramètres ajustés.</p>{/if}
        {#if genreManuel === 1}<p class="note">La valeur initiale {cy}0 est un paramètre ajusté.</p>{/if}
        {#if syntaxe}<p class="note" class:rouge={syntaxe !== 'Syntaxe correcte'}>{syntaxe}</p>{/if}
        <p class="note">Exemple : {cy}({cx})=a*{cx}+b. Les paramètres (a, b…) sont créés automatiquement.</p>
      {:else if onglet === 'Filtres'}
        <p class="note filtres">Les modèles de filtres (passe-bas, passe-haut, passe-bande, ordre 2) utilisent les nombres complexes. Ils ne sont pas encore disponibles dans la version web : utilisez l'onglet Manuelle avec l'expression du module, par exemple G(f)=G0/sqrt(1+(f/fc)^2).</p>
      {:else}
        <div class="liste">
          {#each MODELES_PREDEFINIS.filter((m) => m.groupe === onglet) as m}
            <button
              class:choisi={choisi === m.genre}
              title={`${m.aide} (double-clic : ${existant ? 'remplacer le modèle' : 'OK'})`}
              onclick={() => { choisi = m.genre; erreur = ''; }}
              ondblclick={() => appliquerPredefini(m.genre, false)}
            >
              <svg viewBox="0 0 60 38" width="60" height="38" aria-hidden="true">
                <path d="M4 34 H57 M4 34 V2" stroke="#888" fill="none" stroke-width="0.8" />
                <polyline points={vignette(m.genre)} fill="none" stroke="#c00" stroke-width="1.6" />
              </svg>
              <span class="t">{m.titre}</span>
              <span class="a">{m.aide}</span>
            </button>
          {/each}
        </div>
        {#if onglet === 'Oscillations'}<label><input type="checkbox" bind:checked={cosinus} /> Utilisation du cosinus (sinon sinus)</label>{/if}
      {/if}
      {#if coords.length > 1}
        <fieldset class="coords">
          <legend>Courbe modélisée</legend>
          {#each coords as k, i}
            <label><input type="radio" name="coord" checked={coord === i} onchange={() => { coord = i; manuelTouche = false; }} /> {k.y}({k.x})</label>
          {/each}
        </fieldset>
      {/if}
      {#if erreur}<p class="note rouge">{erreur}</p>{/if}
    </div>
    <div class="pied">
      <a class="aide" href="aide/modelisation1.htm" target="_blank" rel="noopener">? Aide</a>
      {#if existant}
        {#if peutAjouter}<button onclick={() => valider(true)} disabled={onglet === 'Filtres'}>Ajouter modèle</button>{/if}
        <button class="ok" onclick={() => valider(false)} disabled={onglet === 'Filtres'}>Remplacer modèle</button>
      {:else}
        <button class="ok" onclick={() => valider(false)} disabled={onglet === 'Filtres'}>OK</button>
      {/if}
      <button onclick={fermer}>Annuler</button>
    </div>
  </div>
</div>

<style>
  .choix { width: min(700px, 96vw); }
  .onglets { display: flex; flex-wrap: wrap; padding: 6px 10px 0; border-bottom: 1px solid #aaa; background: #f0f0f0; }
  .onglets button { border: 1px solid #bbb; border-bottom: none; background: #e6e6e6; padding: 3px 12px; margin-right: 2px; border-radius: 3px 3px 0 0; }
  .onglets button.actif { background: #fff; font-weight: 600; position: relative; top: 1px; }
  .corps { min-height: 230px; }
  .liste { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 6px; }
  .liste button { display: grid; grid-template-columns: 64px 1fr; grid-template-rows: auto auto; column-gap: 6px; align-items: center; padding: 4px 6px; border: 1px solid #bbb; background: #fafafa; text-align: left; }
  .liste button svg { grid-row: 1 / 3; background: #fff; border: 1px solid #ddd; }
  .liste button:hover { background: #e5f1fb; border-color: #0078d7; }
  .liste button.choisi { background: #cce4f7; border-color: #0078d7; box-shadow: inset 0 0 0 1px #0078d7; }
  .t { font-weight: 500; }
  .a { font-size: 11px; color: #555; }
  .genre { display: flex; gap: 14px; border: 1px solid #ccc; padding: 4px 10px; }
  .saisie { display: flex; gap: 6px; }
  .expression { flex: 1; font-family: Consolas, monospace; font-size: 15px; padding: 3px 6px; }
  .coords { display: flex; flex-wrap: wrap; gap: 12px; border: 1px solid #ccc; padding: 4px 10px; }
  .note { margin: 0; font-size: 12px; color: #555; }
  .filtres { font-size: 13px; line-height: 1.45; }
  .rouge { color: #c00; }
  .aide { margin-right: auto; align-self: center; font-size: 13px; }
  .ok { font-weight: 600; }
</style>
