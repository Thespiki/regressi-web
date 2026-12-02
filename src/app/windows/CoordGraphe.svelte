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
    ecrireConfigGraphe, lireConfigGraphe, lireOptionsGraphe, OG_GRILLE, OG_MEME_ZERO, OG_ORTHONORME, TRACE_LIGNE, TRACE_POINT,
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
      return c ? { ...c, x: ctx.axeX } : { x: ctx.axeX, y, couleur: COULEURS_INIT[k % COULEURS_INIT.length], ligne: 0, trace: TRACE_POINT, motif: 0 };
    });
    if (!courbes.length) courbes = [{ x: ctx.axeX || noms[0], y: noms.find((n) => n !== ctx.axeX) ?? noms[0], couleur: 0, ligne: 0, trace: TRACE_POINT, motif: 0 }];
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
  const MOTIFS = ['Croix', 'Croix diag.', 'Cercle', 'Carré', 'Losange', 'Disque', 'Carré plein'];
  const LIGNES = ['Segments', 'Modèle', 'Lissage'];

  let courbes = $state<ConfigCourbe[]>(depart.courbes);
  let options = $state(depart.opt.options);
  let dimPoint = $state(depart.opt.dimPoint);
  let epaisseur = $state(depart.opt.epaisseur);
  let gradX = $state(depart.opt.gradX);
  let gradY = $state(depart.opt.gradY);
  let ordreLissage = $state(depart.opt.ordreLissage);
  const GRADUATIONS = ['linéaire', 'log.'];
  let vitesse = $state(app.vecteurVitesse);
  let acceleration = $state(app.vecteurAcceleration);
  let courante = $state(0);
  let plus = $state(true);
  let erreur = $state('');

  const c = $derived(courbes[Math.min(courante, courbes.length - 1)]);
  const trajectoire = $derived(courbes.length === 1 && noms.indexOf(courbes[0].x) > 0 && noms.indexOf(courbes[0].y) > 0);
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

  /** Abscisse unique : la même pour toutes les courbes */
  function changerAbscisse(x: string) {
    for (const k of courbes) k.x = x;
  }

  function ajouter() {
    const pris = new Set(courbes.map((k) => k.y));
    const y = noms.find((n) => n !== c.x && !pris.has(n));
    if (!y) return void (erreur = 'Toutes les grandeurs sont déjà tracées');
    courbes.push({ x: c.x, y, couleur: COULEURS_INIT[courbes.length % COULEURS_INIT.length], ligne: 0, trace: TRACE_POINT, motif: 0 });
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
    ecrireConfigGraphe(fenetres(), $state.snapshot(courbes), { options, dimPoint, epaisseur, gradX, gradY, ordreLissage }, nomSection);
    ctx.axeX = courbes[0].x;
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
          <legend>Abscisse</legend>
          <select value={c.x} onchange={(e) => changerAbscisse(e.currentTarget.value)}>
            {#each noms as n}<option>{n}</option>{/each}
          </select>
          <label class="grad">Graduations <select bind:value={gradX}>{#each GRADUATIONS as n, i}<option value={i}>{n}</option>{/each}</select></label>
          <button class="supprimer" onclick={supprimer} disabled={courbes.length <= 1}><span class="moins"></span>Supprimer</button>
        </fieldset>
        <fieldset>
          <legend>Ordonnée</legend>
          <select bind:value={c.y}>
            {#each noms.filter((n) => n !== c.x) as n}<option>{n}</option>{/each}
          </select>
          <label class="grad">Graduations <select bind:value={gradY}>{#each GRADUATIONS as n, i}<option value={i}>{n}</option>{/each}</select></label>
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
              {#each MOTIFS as n, i}<option value={i}>{n}</option>{/each}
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
        <a class="bouton-lien" href="aide/index.html" target="_blank" rel="noopener">? Aide</a>
        <button onclick={() => (plus = !plus)}>{plus ? 'Moins d’options' : 'Plus d’options'}</button>
      </div>
    </div>
    {#if plus}
      <fieldset class="generales">
        <legend>Options générales</legend>
        <label><input type="checkbox" checked disabled /> Abscisse unique</label>
        <label><input type="checkbox" checked={(options & OG_MEME_ZERO) !== 0} onchange={(e) => option(OG_MEME_ZERO, e.currentTarget.checked)} /> Zéros Y identiques</label>
        <label>Epaisseur des traits <input type="number" min="1" max="5" bind:value={epaisseur} /></label>
        <label><input type="checkbox" checked={(options & OG_GRILLE) !== 0} onchange={(e) => option(OG_GRILLE, e.currentTarget.checked)} /> Tracé de grille</label>
        <label><input type="checkbox" checked={(options & OG_ORTHONORME) !== 0} onchange={(e) => option(OG_ORTHONORME, e.currentTarget.checked)} /> Axes orthonormés</label>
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
