<script lang="ts">
  /**
   * Dialogue « Coordonnées du graphe » (coordphys.pas / FcoordonneesPhys) :
   * un onglet par courbe « y=f(x) », abscisse, ordonnée, représentation (ligne, point, couleur),
   * options générales et options de mécanique.
   */
  import { untrack } from 'svelte';
  import { app } from '../state.svelte';
  import type { ContexteGraphe } from '../contexte.svelte';
  import {
    ecrireConfigGraphe, GRAD_LIN, lireConfigGraphe, lireOptionsGraphe, MONDE_DROITE, MONDE_GAUCHE, MONDE_SANS, OG_GRILLE,
    OG_MEME_ECHELLE, OG_MEME_ZERO, OG_ORTHONORME, OG_POLAIRE, OG_SEPAREES, OG_ZERO_GRADUE, TRACE_LIGNE, TRACE_POINT,
    type ConfigCourbe,
  } from '../graph/config';
  import { couleurDelphi } from '../graph/plot';

  let { ctx, fermer }: { ctx: ContexteGraphe; fermer: () => void } = $props();

  const COULEURS_INIT = [0x000000, 0xff0000, 0x0000ff, 0x800080, 0x008000, 0x800000];
  // Le dialogue travaille sur une copie prise à l'ouverture : écrite au fichier seulement par OK
  const depart = untrack(() => {
    const nomSection = ctx.parametres ? 'GRAPHE CONST' : 'GRAPHE VAR';
    const fen = (ctx.parametres ? app.doc?.fenetres : ctx.ws?.doc.fenetres) ?? [];
    const noms = (ctx.ws?.variables ?? []).map((g) => g.nom);
    const lues = lireConfigGraphe(fen, nomSection).filter((c) => noms.includes(c.x) && noms.includes(c.y) && ctx.axesY.includes(c.y));
    let courbes: ConfigCourbe[] = ctx.axesY.map((y, k) => {
      const c = lues.find((c) => c.y === y);
      // l'abscisse d'une courbe peut différer de celle du graphe (« Abscisse unique » décochée)
      return c ? { ...c, x: noms.includes(c.x) ? c.x : ctx.axeX } : { x: ctx.axeX, y, couleur: COULEURS_INIT[k % COULEURS_INIT.length], ligne: 0, trace: TRACE_POINT, motif: 0, monde: MONDE_GAUCHE };
    });
    if (!courbes.length) courbes = [{ x: ctx.axeX || noms[0], y: noms.find((n) => n !== ctx.axeX) ?? noms[0], couleur: 0, ligne: 0, trace: TRACE_POINT, motif: 0, monde: MONDE_GAUCHE }];
    return { nomSection, fen, noms, courbes, opt: lireOptionsGraphe(fen, nomSection) };
  });
  const { nomSection, noms } = depart;
  const fenetres = () => depart.fen;

  /** Couleurs de la liste de Regressi (TColor Delphi, BGR) */
  const COULEURS: [number, string][] = [
    [0x000000, 'Noir'], [0xff0000, 'Bleu'], [0x0000ff, 'Rouge'], [0x008000, 'Vert'], [0x800080, 'Violet'],
    [0x000080, 'Marron'], [0x800000, 'Bleu marine'], [0x808000, 'Sarcelle'], [0x008080, 'Olive'],
    [0xff00ff, 'Fuchsia'], [0x808080, 'Gris'], [0x00a5ff, 'Orange'],
  ];
  /** Motifs des points (Tmotif) : valeur enregistrée et nom */
  const MOTIFS: [number, string][] = [
    [0, 'Croix'], [1, 'Croix diag.'], [2, 'Cercle'], [3, 'Carré'], [4, 'Losange'], [5, 'Disque'], [6, 'Carré plein'],
    [7, 'Incertitude'], [8, 'Échantillon'], [9, 'Barre'], [11, 'Pixel'], [12, 'Réticule'],
  ];
  const ECHELLES: [number, string][] = [[MONDE_GAUCHE, 'à gauche'], [MONDE_DROITE, 'à droite'], [MONDE_SANS, 'sans']];
  const MAX_COURBES = 6; // MaxOrdonnee
  const LIGNES = ['Segments', 'Modèle', 'Lissage'];

  let courbes = $state<ConfigCourbe[]>(depart.courbes);
  let options = $state(depart.opt.options);
  let dimPoint = $state(depart.opt.dimPoint);
  let epaisseur = $state(depart.opt.epaisseur);
  let gradX = $state(depart.opt.gradX);
  let gradY = $state(depart.opt.gradY);
  let gradD = $state(depart.opt.gradD);
  let zeroX = $state(depart.opt.zeroX);
  let zeroY = $state(depart.opt.zeroY);
  let zeroD = $state(depart.opt.zeroD);
  // « Abscisse unique » : cochée si toutes les courbes ont la même abscisse
  let memeX = $state(depart.courbes.every((k) => k.x === depart.courbes[0].x));
  let ordreLissage = $state(depart.opt.ordreLissage);
  const GRADUATIONS = ['linéaire', 'log.'];
  let vitesse = $state(app.vecteurVitesse);
  let acceleration = $state(app.vecteurAcceleration);
  let courante = $state(0);
  let plus = $state(true);
  let erreur = $state('');

  const c = $derived(courbes[Math.min(courante, courbes.length - 1)]);
  const trajectoire = $derived(courbes.length === 1 && noms.indexOf(courbes[0].x) > 0 && noms.indexOf(courbes[0].y) > 0);
  const polaire = $derived((options & OG_POLAIRE) !== 0);
  /** graduation et zéro de l'axe de la courbe courante (à gauche ou à droite) */
  const adroite = $derived(c.monde === MONDE_DROITE);
  const modeleDefini = $derived(!ctx.parametres && !!ctx.modele?.definie && ctx.voletModele);
  let sansModele = $state(false);
  /** Pourquoi les vecteurs ne peuvent pas être tracés (vide si possible) */
  const raisonVecteurs = $derived.by(() => {
    if (trajectoire) return '';
    const debut = 'Les coordonnées actuelles ne permettent pas le tracé des vecteurs vitesse et accélération : ';
    if (courbes.length > 1) return debut + 'il faut une seule courbe, la trajectoire y(x).';
    const t = noms[0];
    return debut + `l'abscisse et l'ordonnée doivent être des positions (par exemple x et y), pas ${t}.`;
  });

  function option(bit: number, oui: boolean) {
    options = oui ? options | bit : options & ~bit;
  }

  function trace(bit: number, oui: boolean) {
    c.trace = oui ? c.trace | bit : c.trace & ~bit;
  }

  /** Abscisse unique : la même pour toutes les courbes (sinon seulement la courbe courante) */
  function changerAbscisse(x: string) {
    if (memeX) for (const k of courbes) k.x = x;
    else c.x = x;
  }

  function basculerMemeX(oui: boolean) {
    memeX = oui;
    if (oui) for (const k of courbes) k.x = courbes[0].x;
  }

  function ajouter() {
    const pris = new Set(courbes.map((k) => k.y));
    if (courbes.length >= MAX_COURBES) return void (erreur = `Six courbes au maximum`);
    const y = noms.find((n) => n !== c.x && !pris.has(n));
    if (!y) return void (erreur = 'Toutes les grandeurs sont déjà tracées');
    courbes.push({ x: c.x, y, couleur: COULEURS_INIT.find((v) => !courbes.some((k) => k.couleur === v)) ?? COULEURS_INIT[courbes.length % COULEURS_INIT.length], ligne: 0, trace: TRACE_POINT, motif: 0, monde: MONDE_GAUCHE });
    courante = courbes.length - 1;
  }

  function supprimer() {
    if (courbes.length <= 1) return void (erreur = 'Il faut au moins une courbe');
    courbes.splice(courante, 1);
    courante = Math.max(0, courante - 1);
  }

  function valider() {
    const vus = new Set<string>();
    for (const k of courbes) {
      if (k.y === k.x) return void (erreur = `L'ordonnée ${k.y} est aussi l'abscisse`);
      if (vus.has(k.y)) return void (erreur = `${k.y} est tracée deux fois`);
      if (!(k.trace & (TRACE_LIGNE | TRACE_POINT))) return void (erreur = `${k.y} : cochez Ligne ou Point`);
      vus.add(k.y);
    }
    ecrireConfigGraphe(fenetres(), $state.snapshot(courbes), { options, dimPoint, epaisseur, gradX, gradY, gradD, zeroX, zeroY, zeroD, ordreLissage }, nomSection);
    ctx.axeX = courbes[0].x;
    if (sansModele) ctx.voletModele = false;
    ctx.axesY = courbes.map((k) => k.y);
    if (!ctx.parametres) {
      app.vecteurVitesse = vitesse && trajectoire;
      app.vecteurAcceleration = acceleration && trajectoire;
    }
    app.modifie = true;
    ctx.rafraichir();
    fermer();
  }

  function touche(e: KeyboardEvent) {
    if (e.key === 'Escape') fermer();
    else if (e.key === 'Enter' && (e.target as HTMLElement).tagName !== 'SELECT') valider();
  }
</script>

<div class="voile" role="presentation" onkeydown={touche}>
  <div class="dialogue coord" role="dialog" aria-label="Coordonnées du graphe">
    <div class="titre">Coordonnées du graphe</div>
    <div class="contenu">
      <div class="gauche">
        <div class="onglets" role="tablist">
          {#each courbes as k, i}
            <button role="tab" aria-selected={i === courante} class:actif={i === courante} onclick={() => (courante = i)} style:color={couleurDelphi(k.couleur)}>{k.y}=f({k.x})</button>
          {/each}
        </div>
        <fieldset>
          <legend>Abscisse{memeX ? '' : ` de ${c.y}`}</legend>
          <select value={c.x} onchange={(e) => changerAbscisse(e.currentTarget.value)}>
            {#each noms as n}<option>{n}</option>{/each}
          </select>
          {#if !polaire}
            <label class="grad" class:gris={gradX !== GRAD_LIN}><input type="checkbox" bind:checked={zeroX} disabled={gradX !== GRAD_LIN} /> Zéro inclus</label>
            <label class="grad">Graduations <select bind:value={gradX}>{#each GRADUATIONS as n, i}<option value={i}>{n}</option>{/each}</select></label>
          {/if}
          <button class="supprimer" onclick={supprimer} disabled={courbes.length <= 1}><span class="moins"></span>Supprimer</button>
        </fieldset>
        <fieldset>
          <legend>Ordonnée</legend>
          <select bind:value={c.y}>
            {#each noms.filter((n) => n !== c.x) as n}<option>{n}</option>{/each}
          </select>
          {#if !polaire}
            <label class="grad" title="Axe de cette ordonnée : à gauche, à droite (échelle indépendante) ou sans axe">Échelle
              <select bind:value={c.monde}>{#each ECHELLES as [v, n]}<option value={v}>{n}</option>{/each}</select>
            </label>
            {#if c.monde !== MONDE_SANS}
              {#if adroite}
                <label class="grad" class:gris={gradD !== GRAD_LIN}><input type="checkbox" bind:checked={zeroD} disabled={gradD !== GRAD_LIN} /> Zéro inclus</label>
                <label class="grad">Graduations <select bind:value={gradD}>{#each GRADUATIONS as n, i}<option value={i}>{n}</option>{/each}</select></label>
              {:else}
                <label class="grad" class:gris={gradY !== GRAD_LIN}><input type="checkbox" bind:checked={zeroY} disabled={gradY !== GRAD_LIN} /> Zéro inclus</label>
                <label class="grad">Graduations <select bind:value={gradY}>{#each GRADUATIONS as n, i}<option value={i}>{n}</option>{/each}</select></label>
              {/if}
            {/if}
          {/if}
        </fieldset>
        <fieldset>
          <legend>Options de représentation de {c.y}({c.x})</legend>
          <div class="ligne">
            <label><input type="checkbox" checked={(c.trace & TRACE_LIGNE) !== 0} onchange={(e) => trace(TRACE_LIGNE, e.currentTarget.checked)} /> Ligne</label>
            <select bind:value={c.couleur} style:color={couleurDelphi(c.couleur)}>
              {#each COULEURS as [v, n]}<option value={v} style:color={couleurDelphi(v)}>■ {n}</option>{/each}
              {#if !COULEURS.some(([v]) => v === c.couleur)}<option value={c.couleur}>■ Personnalisée</option>{/if}
            </select>
            <select bind:value={c.ligne} disabled={!(c.trace & TRACE_LIGNE)}>
              {#each LIGNES as n, i}<option value={i}>{n}</option>{/each}
            </select>
            {#if c.ligne === 2}<label title="Ordre de la B-spline : plus il est grand, plus la courbe est lissée">Ordre <input type="number" min="3" max="7" bind:value={ordreLissage} /></label>{/if}
          </div>
          <div class="ligne">
            <label><input type="checkbox" checked={(c.trace & TRACE_POINT) !== 0} onchange={(e) => trace(TRACE_POINT, e.currentTarget.checked)} /> Point</label>
            <select bind:value={c.motif} disabled={!(c.trace & TRACE_POINT)}>
              {#each MOTIFS as [v, n]}<option value={v}>{n}</option>{/each}
            </select>
            <label>Taille <input type="number" min="1" max="10" bind:value={dimPoint} /></label>
          </div>
          {#if !ctx.parametres}
            <div class="meca">
              <span class="onglet-meca">Mécanique</span>
              <label class:gris={!trajectoire}><input type="checkbox" bind:checked={vitesse} disabled={!trajectoire} /> Vitesse</label>
              <label class:gris={!trajectoire}><input type="checkbox" bind:checked={acceleration} disabled={!trajectoire} /> Accélération</label>
              {#if raisonVecteurs}<span class="rouge raison">{raisonVecteurs}</span>{/if}
            </div>
          {/if}
        </fieldset>
      </div>
      <div class="boutons-droite">
        <button onclick={ajouter}><span class="plus">+</span> Ajouter une courbe</button>
        <button class="ok" onclick={valider}>✔ OK</button>
        <button onclick={fermer}><span class="rouge">✖</span> Abandon</button>
        <a class="bouton-lien" href="aide/coordonnees.htm" target="_blank" rel="noopener">? Aide</a>
        {#if modeleDefini && !sansModele}
          <button title="Ne plus tracer la modélisation (le modèle est gardé : bouton Modél. pour le retrouver)" onclick={() => (sansModele = true)}>Sans modélisation</button>
        {/if}
        <button onclick={() => (plus = !plus)}>{plus ? 'Moins d’options' : 'Plus d’options'}</button>
      </div>
    </div>
    {#if plus}
      <fieldset class="generales">
        <legend>Options générales</legend>
        <label title="Décochée : chaque courbe a sa propre abscisse (même axe pour toutes)"><input type="checkbox" checked={memeX} onchange={(e) => basculerMemeX(e.currentTarget.checked)} /> Abscisse unique</label>
        <label title="Les axes de gauche et de droite ont leur zéro à la même hauteur"><input type="checkbox" checked={(options & OG_MEME_ZERO) !== 0} onchange={(e) => option(OG_MEME_ZERO, e.currentTarget.checked)} disabled={polaire} /> Zéros Y identiques</label>
        <label title="Chaque ordonnée dans sa bande, les unes au-dessus des autres"><input type="checkbox" checked={(options & OG_SEPAREES) !== 0} onchange={(e) => option(OG_SEPAREES, e.currentTarget.checked)} disabled={polaire} /> Courbes séparées (et non superposées)</label>
        <label title="Même échelle pour les différents axes des ordonnées"><input type="checkbox" checked={(options & OG_MEME_ECHELLE) !== 0} onchange={(e) => option(OG_MEME_ECHELLE, e.currentTarget.checked)} /> Échelles identiques</label>
        <label title="Abscisse = angle, ordonnée = rayon"><input type="checkbox" checked={polaire} onchange={(e) => { option(OG_POLAIRE, e.currentTarget.checked); if (e.currentTarget.checked) option(OG_SEPAREES, false); }} /> Polaire</label>
        <label title="L'axe des ordonnées passe par x = 0"><input type="checkbox" checked={(options & OG_ZERO_GRADUE) !== 0} onchange={(e) => option(OG_ZERO_GRADUE, e.currentTarget.checked)} /> Axes passant par zéro</label>
        <label><input type="checkbox" checked={(options & OG_GRILLE) !== 0} onchange={(e) => option(OG_GRILLE, e.currentTarget.checked)} /> Tracé de grille</label>
        <label><input type="checkbox" checked={polaire || (options & OG_ORTHONORME) !== 0} disabled={polaire} onchange={(e) => option(OG_ORTHONORME, e.currentTarget.checked)} /> Axes orthonormés</label>
        <label>Épaisseur des traits <input type="number" min="1" max="5" bind:value={epaisseur} /></label>
      </fieldset>
    {/if}
    {#if erreur}<div class="erreur">{erreur}</div>{/if}
  </div>
</div>

<style>
  .coord { min-width: 560px; max-width: 96vw; }
  .contenu { display: flex; gap: 10px; padding: 8px 10px; }
  .gauche { flex: 1; display: flex; flex-direction: column; gap: 6px; }
  .onglets { display: flex; flex-wrap: wrap; border-bottom: 1px solid #aaa; }
  .onglets button { border: 1px solid #bbb; border-bottom: none; background: #eee; padding: 3px 10px; margin-right: 2px; border-radius: 3px 3px 0 0; }
  .onglets button.actif { background: #fff; font-weight: bold; position: relative; top: 1px; }
  fieldset { border: 1px solid #ccc; padding: 4px 8px 6px; margin: 0; display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  legend { font-size: 13px; padding: 0 4px; }
  .ligne { display: flex; gap: 8px; align-items: center; width: 100%; }
  .ligne label { min-width: 60px; }
  input[type='number'] { width: 46px; }
  .supprimer { margin-left: auto; }
  .grad { font-size: 13px; }
  .moins { display: inline-block; width: 14px; height: 3px; background: #d00; vertical-align: middle; margin-right: 4px; }
  .raison { flex-basis: 100%; font-size: 12px; }
  .meca { width: 100%; display: flex; flex-wrap: wrap; gap: 4px 12px; align-items: center; border-top: 1px solid #ddd; padding-top: 4px; font-size: 13px; }
  .onglet-meca { font-weight: bold; }
  .gris { color: #999; }
  .rouge { color: #d00; }
  .plus { color: #080; font-weight: bold; }
  .boutons-droite { display: flex; flex-direction: column; gap: 6px; width: 170px; }
  .boutons-droite button, .boutons-droite a { text-align: left; padding: 5px 10px; }
  .ok { font-weight: bold; }
  .generales { margin: 0 10px 10px; font-size: 13px; gap: 14px; }
  .erreur { color: #c00; padding: 0 10px 8px; }
</style>
