<script lang="ts">
  /** Fenêtre « Grandeurs » (valeurs.pas) : onglets Paramètres / Tableau / Expressions. */
  import { app } from '../state.svelte';
  import { confirmer } from '../questions.svelte';
  import { ICONES } from '../icons';
  import { formatNombre, lireNombre } from '../format';
  import NouvelleGrandeur from '../NouvelleGrandeur.svelte';

  type Edition = { col: number; ligne: number; texte: string; incert: boolean };
  let edition = $state<Edition | null>(null);
  let selection = $state<{ col: number; ligne: number } | null>(null);
  /** Lignes sélectionnées (Maj+clic) pour « Sup. ligne » */
  let ancre = $state<number | null>(null);
  let categorie = $state('Grandeurs');
  let memoEl: HTMLTextAreaElement | undefined = $state();
  /** Bouton « Incertitudes » enfoncé : colonnes u(x) */
  let voirIncert = $state(false);
  // Tableau virtualisé au-delà de quelques centaines de lignes : seules les lignes visibles sont créées
  const VIRTUEL = 300;
  let zone: HTMLDivElement | undefined = $state();
  let defil = $state(0);
  let hZone = $state(600);
  let hLigne = $state(31);
  let dialogueAjout = $state<'variable' | 'constante' | 'calculee' | null>(null);
  /** Choix d'une grandeur pour Trier, Sup. colonne, Continuité (supprdlg.pas) */
  let choix = $state<{ titre: string; note: string; noms: string[]; nom: string; action: (n: string) => void } | null>(null);
  /** Edition d'une constante expérimentale (onglet Paramètres) */
  let editionConst = $state<{ page: number; col: number; texte: string; incert: boolean } | null>(null);

  const lignesVues = $derived.by(() => {
    const total = (vue?.nmes ?? 0) + 1;
    if (total <= VIRTUEL) return { debut: 0, fin: total, avant: 0, apres: 0 };
    const debut = Math.min(total, Math.max(0, Math.floor(defil / hLigne) - 20));
    const fin = Math.min(total, Math.ceil((defil + hZone) / hLigne) + 20);
    return { debut, fin, avant: debut * hLigne, apres: (total - fin) * hLigne };
  });

  // hauteur réelle d'une ligne (police, zoom)
  $effect(() => {
    void lignesVues;
    const tr = zone?.querySelector<HTMLTableRowElement>('tbody tr:not(.espace)');
    const h = tr?.getBoundingClientRect().height;
    if (h && Math.abs(h - hLigne) > 0.5) hLigne = h;
  });

  // la cellule choisie au clavier reste visible (lignes virtuelles)
  $effect(() => {
    const l = selection?.ligne;
    if (l === undefined || !zone || (vue?.nmes ?? 0) + 1 <= VIRTUEL) return;
    const entete = zone.querySelector('thead')?.getBoundingClientRect().height ?? 60;
    const y = l * hLigne;
    if (y < zone.scrollTop) zone.scrollTop = y;
    else if (y + hLigne > zone.scrollTop + zone.clientHeight - entete) zone.scrollTop = y + hLigne - zone.clientHeight + entete;
  });

  const vue = $derived.by(() => {
    app.version;
    const ws = app.ws;
    if (!ws) return null;
    const vars = ws.variables;
    const nmes = ws.pages[app.page]?.nmes ?? 0;
    return { vars, nmes, consts: ws.constantes, params: ws.parametres };
  });

  const plage = $derived.by(() => {
    if (!selection) return null;
    const a = ancre ?? selection.ligne;
    return { debut: Math.min(a, selection.ligne), fin: Math.max(a, selection.ligne) };
  });

  function valeur(gid: number, i: number): number {
    const col = app.ws!.pages[app.page]?.vars.get(gid);
    return col ? col[i] : NaN;
  }

  function choisirCellule(e: MouseEvent, col: number, ligne: number, editable: boolean, incert: boolean) {
    if (e.shiftKey && selection) {
      selection = { col, ligne };
      return;
    }
    ancre = null;
    commencerEdition(col, ligne, editable, incert);
  }

  function commencerEdition(col: number, ligne: number, editable: boolean, incert = false) {
    selection = { col, ligne };
    if (!editable) return;
    const g = vue!.vars[col];
    const v = ligne < vue!.nmes ? (incert ? app.ws!.incertitude(app.page, g, ligne) : valeur(g.id, ligne)) : NaN;
    edition = { col, ligne, texte: Number.isNaN(v) ? '' : String(v).replace('.', ','), incert };
  }

  function validerEdition(suivant: 'bas' | 'droite' | null) {
    if (!edition) return;
    const g = vue!.vars[edition.col];
    const v = edition.texte.trim() === '' ? NaN : lireNombre(edition.texte);
    if (edition.texte.trim() !== '' && Number.isNaN(v)) {
      app.info('Nombre incorrect', 'erreur');
      return;
    }
    const { col, ligne, incert } = edition;
    edition = null;
    if (incert) {
      if (ligne < vue!.nmes) app.setIncertitude(app.page, g.colExp, ligne, v);
    } else app.setValeur(app.page, g.colExp, ligne, v);
    if (suivant === 'bas') commencerEdition(col, ligne + 1, true, incert);
    else if (suivant === 'droite') {
      const next = vue!.vars.findIndex((x, k) => k > col && !x.calculee);
      if (next >= 0) commencerEdition(next, ligne, true, incert);
    }
  }

  function toucheEdition(e: KeyboardEvent) {
    if (e.key === 'Enter' || e.key === 'ArrowDown') {
      e.preventDefault();
      validerEdition('bas');
    } else if (e.key === 'Tab') {
      e.preventDefault();
      validerEdition('droite');
    } else if (e.key === 'Escape') edition = null;
  }

  function validerConst() {
    if (!editionConst) return;
    const t = editionConst.texte.trim();
    const v = t === '' ? NaN : lireNombre(t);
    if (t !== '' && Number.isNaN(v)) return app.info('Nombre incorrect', 'erreur');
    const { page, col, incert } = editionConst;
    editionConst = null;
    app.setConstante(page, col, v, incert);
  }

  function focus(el: HTMLInputElement) {
    el.focus();
    el.select();
  }

  function inserer(t: string) {
    if (!memoEl) return;
    const a = memoEl.selectionStart;
    const b = memoEl.selectionEnd;
    app.memoTexte = app.memoTexte.slice(0, a) + t + app.memoTexte.slice(b);
    queueMicrotask(() => {
      memoEl!.focus();
      memoEl!.selectionStart = memoEl!.selectionEnd = a + t.length;
    });
  }

  function toucheMemo(e: KeyboardEvent) {
    // Entrée du pavé numérique = mise à jour (comme Regressi)
    if (e.key === 'Enter' && e.location === 3) {
      e.preventDefault();
      app.miseAJour();
    }
  }

  /** Grandeur de la colonne sélectionnée (nom par défaut des dialogues) */
  const nomCourant = () => (selection && vue ? vue.vars[selection.col]?.nom : undefined) ?? vue?.vars[0]?.nom ?? '';

  function trier() {
    const noms = vue!.vars.map((g) => g.nom);
    choix = {
      titre: 'Trier les données', note: 'Les lignes de toutes les pages sont rangées par valeurs croissantes de :',
      noms, nom: noms.includes(nomCourant()) ? nomCourant() : noms[0], action: (n) => app.trierLignes(n),
    };
  }
  function supprimerColonne() {
    const noms = vue!.vars.filter((g) => !g.calculee).map((g) => g.nom);
    if (!noms.length) return app.info('Pas de grandeur expérimentale', 'erreur');
    choix = {
      titre: 'Supprimer une grandeur', note: 'Grandeur expérimentale à supprimer (les grandeurs calculées s\'effacent dans l\'onglet Expressions) :',
      noms, nom: noms.includes(nomCourant()) ? nomCourant() : noms[0], action: (n) => app.supprimerGrandeur(n),
    };
  }
  function continuite() {
    const noms = vue!.vars.map((g) => g.nom);
    choix = {
      titre: 'Continuité', note: `Supprime les sauts de ${app.doc?.angleEnDegre ? '360°' : '2π'} d'un angle (une grandeur calculée donne une nouvelle grandeur phaseC) :`,
      noms, nom: noms.includes(nomCourant()) ? nomCourant() : noms[noms.length - 1], action: (n) => app.rendreContinu(n),
    };
  }
  async function supprimerLignes() {
    if (!plage || plage.debut >= vue!.nmes) return app.info('Sélectionnez les lignes à supprimer (Maj+clic pour plusieurs)', 'erreur');
    const fin = Math.min(plage.fin, vue!.nmes - 1);
    const n = fin - plage.debut + 1;
    if (!(await confirmer(n > 1 ? `Supprimer les lignes ${plage.debut} à ${fin} ?` : `Supprimer la ligne ${plage.debut} ?`, { ok: 'Supprimer', danger: true }))) return;
    app.supprimerLignesPage(plage.debut, fin);
    selection = null;
    ancre = null;
  }
  function supprimerParametre() {
    const noms = vue!.consts.filter((g) => !g.calculee).map((g) => g.nom);
    if (!noms.length) return app.info('Pas de paramètre expérimental', 'erreur');
    choix = { titre: 'Supprimer un paramètre', note: 'Paramètre expérimental à supprimer :', noms, nom: noms[0], action: (n) => app.supprimerGrandeur(n) };
  }
  function trierPages() {
    const noms = [...vue!.consts, ...vue!.params].map((g) => g.nom);
    if (!noms.length) return app.info('Pas de paramètre pour trier les pages', 'erreur');
    choix = { titre: 'Trier les pages', note: 'Pages rangées par valeurs croissantes de :', noms, nom: noms[0], action: (n) => app.trierLesPages(n) };
  }
  function basculerAngle() {
    app.basculerAngle();
  }
  const degres = $derived((app.version, app.doc?.angleEnDegre ?? false));
  const titreAngle = $derived(degres ? 'Angles en degrés (cliquer pour passer en radians)' : 'Angles en radians (cliquer pour passer en degrés)');
  const uniteAngle = $derived(degres ? '°' : 'rad');

  const listeCategorie = $derived.by(() => {
    app.version;
    const ws = app.ws;
    switch (categorie) {
      case 'Grandeurs':
        return ['i', 'Npoints', '[i]', '[i+1]', '[i-1]', ...(ws?.grandeurs.map((g) => g.nom) ?? [])];
      case 'Grec':
        return 'α β γ δ Δ ε η θ λ µ ν π ρ σ τ φ ω Ω'.split(' ');
      case 'Classiques':
        return ['sin(', 'cos(', 'tan(', 'exp(', 'ln(', 'log(', 'sqrt(', 'sqr(', 'abs(', 'asin(', 'acos(', 'atan(', 'int(', 'round('];
      case 'Statistique':
        return ['min(', 'max(', 'moy(', 'somme(', 'stdev(', 'efftout(', 'moyF(', 'sommeF(', 'gauss(', 'poisson(', 'binom(', 'cnp('];
      case 'Constantes':
        return ['pi'];
      case 'Signal':
        return [
          'diff(', 'diff2(', 'intg(', 'intgd(', 'aire(', 'pente(', 'origine(', 'eff(', 'freq(', 'phase(', 'pos(', 'init(',
          'env(', 'harm(', 'corr(', 'tcorr(', 'filtre(', 'lisseC(', 'lisseF(', 'freqInst(', 'effInst(', 'phaseC(',
          'creneau(', 'triangle(', 'peigne(', 'bitrand(',
        ];
      case 'Programme':
        return ['if(', 'piecewise(', 'solve(', 'for i:=1 to Npoints-1 do', 'end'];
      default:
        return ['sinc(', 'erf(', 'gamma(', 'fact(', 'ech(', 'sign(', 'rand(', 'noise(', 'bessel(', 'modul('];
    }
  });

  /** Bulles d'aide de la palette (Hint des boutons de l'onglet Expressions de Regressi Windows) */
  const AIDE_FONCTIONS: Record<string, string> = {
    'i': 'Indice du point courant (0 pour le premier)',
    'Npoints': 'Nombre de points de la page',
    '[i]': 'x[i] = valeur de x pour le point courant',
    '[i+1]': 'x[i+1] = valeur de x pour le point suivant',
    '[i-1]': 'x[i-1] = valeur de x pour le point précédent',
    'pi': 'π = 3,14159…',
    'sin(': 'sinus', 'cos(': 'cosinus', 'tan(': 'tangente',
    'exp(': 'exponentielle', 'ln(': 'logarithme népérien', 'log(': 'logarithme décimal',
    'sqrt(': 'racine carrée', 'sqr(': 'carré', 'abs(': 'valeur absolue ; abs(x+j*y) = module de x+j*y',
    'asin(': 'arcsinus', 'acos(': 'arccosinus', 'atan(': 'arctangente entre -π/2 et +π/2 (voir arg pour -π à +π)',
    'int(': 'partie entière', 'round(': 'arrondi à l’entier le plus proche',
    'min(': 'minimum d’une expression', 'max(': 'maximum d’une expression',
    'moy(': 'moy(exp) = moyenne d’une expression', 'somme(': 'somme(exp) = somme sur tous les points',
    'stdev(': 'écart-type d’une expression', 'efftout(': 'valeur efficace calculée sur l’ensemble du signal',
    'moyF(': 'moyenne dans l’espace des fréquences', 'sommeF(': 'somme dans l’espace des fréquences',
    'gauss(': 'gauss(x, moyenne, écart-type) : densité de la loi normale', 'poisson(': 'poisson(k, moyenne) = probabilité de k avec la loi de Poisson',
    'binom(': 'binom(moyenne, n, k) = probabilité de k succès sur n (p = moyenne/n)', 'cnp(': 'coefficient binomial',
    'diff(': 'diff(y, x) = dérivée dy/dx', 'diff2(': 'diff2(y, x) = dérivée seconde d²y/dx²',
    'intg(': 'intg(f, x) = intégrale de f selon x', 'intgd(': 'intgd(x, a, b, f(x)) = intégrale de f(x) entre a et b (x variable muette)',
    'aire(': 'aire(y, x) = aire délimitée par la courbe y(x)',
    'pente(': 'pente(y, x) = pente a de la droite y = ax + b', 'origine(': 'origine(y, x) = ordonnée à l’origine b de y = ax + b',
    'eff(': 'eff(x) = valeur efficace sur une période (AC+DC)', 'freq(': 'fréquence ; seuil en option : freq(y, seuil)',
    'phase(': 'phase(x, y) = phase(y) - phase(x)', 'pos(': 't0 = pos(t, équation) : valeur de t pour laquelle l’équation est vérifiée',
    'init(': 'init(x) = première valeur de x', 'env(': 'enveloppe du signal', 'harm(': 'harm(x, début, fin) = somme des harmoniques de x',
    'corr(': 'corr(y, x) = corrélation de y et x, fonction de tcorr', 'tcorr(': 'abscisse (décalage temporel) associée à corr()',
    'filtre(': 'filtre(x, G(f)) = x filtré par le gain complexe G(f)',
    'lisseC(': 'lissage par moyenne centrée', 'lisseF(': 'lissage par moyenne glissante',
    'freqInst(': 'fréquence instantanée', 'effInst(': 'valeur efficace instantanée', 'phaseC(': 'phase rendue continue',
    'creneau(': 'signal créneau', 'triangle(': 'signal triangle', 'peigne(': 'peigne(t, dt) = peigne de Dirac de pas dt',
    'bitrand(': 'bit aléatoire',
    'if(': 'if(test, valeur si vrai, valeur sinon)', 'piecewise(': 'piecewise([test, valeur], …, sinon)',
    'solve(': 'solve(expression = expression [, mini, maxi]) : solution de l’équation',
    'sinc(': 'sinc(x) = sin(x)/x', 'erf(': 'fonction erreur', 'gamma(': 'fonction gamma', 'fact(': 'factorielle',
    'ech(': 'échelon : 0 si x<0, 1 si x>0', 'sign(': 'signe : -1 si x<0, +1 si x>0',
    'rand(': 'rand(x) = valeur aléatoire entre 0 et x', 'noise(': 'noise(x) = bruit gaussien centré d’écart-type x',
    'bessel(': 'fonction de Bessel', 'modul(': 'modul(x, début, fin) = x ramené entre début et fin (modulo)',
  };

  const erreursMemo = $derived.by(() => {
    app.version;
    return app.ws?.erreurs ?? [];
  });
</script>

<div class="fenetre">
  <div class="onglets">
    <button class="onglet" class:actif={app.onglet === 'parametres'} onclick={() => (app.onglet = 'parametres')}>
      {@html ICONES.parametres} Paramètres
    </button>
    <button class="onglet" class:actif={app.onglet === 'tableau'} onclick={() => (app.onglet = 'tableau')}>
      {@html ICONES.grandeurs} Tableau
    </button>
    <button class="onglet" class:actif={app.onglet === 'expressions'} onclick={() => (app.onglet = 'expressions')}>
      {@html ICONES.expressions} Expressions
    </button>
  </div>

  {#if app.onglet === 'tableau'}
    <div class="boutons">
      <button class="bouton" title="Trier les données selon une variable" onclick={trier}>{@html ICONES.trier}Trier</button>
      <button class="bouton" title="Créer grandeur" onclick={() => (dialogueAjout = 'variable')}>{@html ICONES.ajouter}Ajouter</button>
      <button class="bouton" title="Supprimer la grandeur expérimentale courante" onclick={supprimerColonne}>{@html ICONES.supcol}Sup. colonne</button>
      <button class="bouton" title="Suppression des lignes sélectionnées (Maj+clic pour en sélectionner plusieurs)" onclick={supprimerLignes}>{@html ICONES.supligne}Sup. ligne</button>
      <button class="bouton" title="Ajouter une page vierge" onclick={() => app.nouvellePageVierge()}>{@html ICONES.ajoutpage}Ajouter page</button>
      <span class="sep"></span>
      <button class="bouton" class:actif={voirIncert} title="Affiche, si enfoncé, l'incertitude-type des variables" onclick={() => (voirIncert = !voirIncert)}>{@html ICONES.incertitudes}Incertitudes</button>
      <button class="bouton" onclick={() => window.print()}>{@html ICONES.imprimer}Imprimer</button>
      <button class="bouton" onclick={copierTableau}>{@html ICONES.copier}Copier</button>
      <button class="bouton" title="Rend continue une variable par un modulo 360° (2π)" onclick={continuite}>{@html ICONES.continuite}Continuité</button>
      <button class="bouton" title="Supprime toutes les données de la page courante" onclick={async () => (await confirmer('Supprimer toutes les données de la page ?', { ok: 'Supprimer', danger: true })) && app.viderPage()}>{@html ICONES.supligne}RàZ</button>
      <button class="bouton" title={titreAngle} onclick={basculerAngle}>{@html ICONES.angle}Angles ({uniteAngle})</button>
    </div>
    {#if vue}
      <div class="grille-zone" bind:this={zone} bind:clientHeight={hZone} onscroll={(e) => (defil = e.currentTarget.scrollTop)}>
        <table class="grille">
          <thead>
            <tr class="noms">
              <th class="idx">i</th>
              {#each vue.vars as g, c}
                <th class:colsel={selection?.col === c} title={g.calculee ? `${g.nom} = ${g.expression}` : 'Grandeur expérimentale'}>{g.nom}</th>
                {#if voirIncert}<th class="incert">u({g.nom})</th>{/if}
              {/each}
            </tr>
            <tr class="unites">
              <th class="idx"></th>
              {#each vue.vars as g}
                <th>{g.unite}</th>
                {#if voirIncert}<th class="incert">{g.unite}</th>{/if}
              {/each}
            </tr>
          </thead>
          <tbody>
            {#if lignesVues.avant > 0}<tr class="espace" aria-hidden="true"><td colspan="999" style:height="{lignesVues.avant}px"></td></tr>{/if}
            {#each Array.from({ length: lignesVues.fin - lignesVues.debut }, (_, k) => lignesVues.debut + k) as i (i)}
              <tr class:lignesel={plage && ancre !== null && i >= plage.debut && i <= plage.fin}>
                <td
                  class="idx"
                  onclick={(e) => {
                    if (!(e.shiftKey && ancre !== null)) ancre = i;
                    selection = { col: selection?.col ?? 0, ligne: i };
                  }}
                >{i < vue.nmes ? i : ''}</td>
                {#each vue.vars as g, c}
                  <td
                    class={g.calculee ? 'calc' : 'exp'}
                    class:sel={selection?.col === c && selection?.ligne === i}
                    onclick={(e) => {
                      if (e.shiftKey && selection) {
                        if (ancre === null) ancre = selection.ligne;
                        selection = { col: c, ligne: i };
                      } else choisirCellule(e, c, i, !g.calculee, false);
                    }}
                  >
                    {#if edition && !edition.incert && edition.col === c && edition.ligne === i}
                      <input bind:value={edition.texte} onkeydown={toucheEdition} onblur={() => validerEdition(null)} use:focus />
                    {:else if i < vue.nmes}
                      {formatNombre(valeur(g.id, i))}
                    {/if}
                  </td>
                  {#if voirIncert}
                    <td class="incert" onclick={(e) => choisirCellule(e, c, i, !g.calculee && i < vue.nmes, true)}>
                      {#if edition && edition.incert && edition.col === c && edition.ligne === i}
                        <input bind:value={edition.texte} onkeydown={toucheEdition} onblur={() => validerEdition(null)} use:focus />
                      {:else if i < vue.nmes}
                        {formatNombre(app.ws!.incertitude(app.page, g, i))}
                      {/if}
                    </td>
                  {/if}
                {/each}
              </tr>
            {/each}
            {#if lignesVues.apres > 0}<tr class="espace" aria-hidden="true"><td colspan="999" style:height="{lignesVues.apres}px"></td></tr>{/if}
          </tbody>
        </table>
      </div>
    {/if}
  {:else if app.onglet === 'expressions'}
    <div class="boutons">
      <button class="bouton" title="Créer grandeur" onclick={() => (dialogueAjout = 'calculee')}>{@html ICONES.ajouter}Ajouter</button>
      <button class="bouton" onclick={() => app.miseAJour()} title="Raccourci : F2 ou Entrée du pavé numérique">{@html ICONES.syntaxe}Syntaxe</button>
      <button class="bouton" onclick={() => app.miseAJour()} title="Calcule les grandeurs créées ou modifiées (raccourci : F2 ou Enter pavé numérique)">{@html ICONES.majour}Mise à jour</button>
      <button class="bouton" onclick={() => window.print()}>{@html ICONES.imprimer}Imprimer</button>
      <button class="bouton" onclick={() => navigator.clipboard?.writeText(app.memoTexte)}>{@html ICONES.copier}Copier</button>
      <button class="bouton" title={titreAngle} onclick={basculerAngle}>{@html ICONES.angle}Angles ({uniteAngle})</button>
    </div>
    <div class="expressions">
      <div class="panneau-gauche">
        <div class="cats">
          {#each ['Constantes', 'Statistique', 'Classiques', 'Signal', 'Autres', 'Programme', 'Grandeurs', 'Grec'] as c}
            <button class:actif={categorie === c} onclick={() => (categorie = c)}>{c}</button>
          {/each}
        </div>
        <div class="ops">
          {#each ['+', '-', '*', '/', '(', ')', '^', '='] as o}
            <button onclick={() => inserer(o)}>{o === '*' ? 'x' : o}</button>
          {/each}
        </div>
        <div class="liste">
          {#each listeCategorie as l}
            <div role="button" tabindex="-1" title={AIDE_FONCTIONS[l]} onclick={() => inserer(l)} onkeydown={() => {}}>{l}</div>
          {/each}
        </div>
      </div>
      <div class="memo-zone">
        <textarea class="memo" bind:this={memoEl} bind:value={app.memoTexte} onkeydown={toucheMemo} spellcheck="false"></textarea>
        {#if erreursMemo.length}
          <div class="memo-erreurs">
            {#each erreursMemo.slice(0, 4) as e}
              <div>Ligne {e.ligne + 1} : {e.message}</div>
            {/each}
            {#if erreursMemo.length > 4}<div>… {erreursMemo.length - 4} autre(s)</div>{/if}
          </div>
        {/if}
      </div>
    </div>
  {:else}
    <div class="boutons">
      <button class="bouton" title="Trier les pages selon la valeur des paramètres" onclick={trierPages}>{@html ICONES.trier}Trier</button>
      <button class="bouton" title="Créer grandeur" onclick={() => (dialogueAjout = 'constante')}>{@html ICONES.ajouter}Ajouter</button>
      <button class="bouton" title="Supprimer un paramètre expérimental" onclick={supprimerParametre}>{@html ICONES.supcol}Supprimer</button>
      <button class="bouton" class:actif={voirIncert} onclick={() => (voirIncert = !voirIncert)}>{@html ICONES.incertitudes}Incertitudes</button>
      <button class="bouton" onclick={() => window.print()}>{@html ICONES.imprimer}Imprimer</button>
      <button class="bouton" onclick={copierParametres}>{@html ICONES.copier}Copier</button>
    </div>
    {#if vue}
      <div class="grille-zone">
        <table class="grille">
          <thead>
            <tr class="noms">
              <th class="idx">Page</th>
              {#each [...vue.consts, ...vue.params] as g}
                <th title={g.calculee ? `${g.nom} = ${g.expression}` : g.kind === 'parametre' ? 'Paramètre de modélisation' : 'Paramètre expérimental'}>{g.nom}</th>
                {#if voirIncert}<th class="incert">u({g.nom})</th>{/if}
              {/each}
            </tr>
            <tr class="unites">
              <th class="idx"></th>
              {#each [...vue.consts, ...vue.params] as g}<th>{g.unite}</th>{#if voirIncert}<th class="incert">{g.unite}</th>{/if}{/each}
            </tr>
          </thead>
          <tbody>
            {#each app.ws!.pages as _, p}
              <tr>
                <td class="idx" class:pagecour={p === app.page} onclick={() => (app.page = p)}>{p + 1}</td>
                {#each [...vue.consts, ...vue.params] as g}
                  {@const exp = g.kind === 'constante' && !g.calculee}
                  <td class={exp ? 'exp' : 'calc'} onclick={() => exp && (editionConst = { page: p, col: g.colExp, incert: false, texte: Number.isFinite(app.ws!.valeur(p, g)) ? String(app.ws!.valeur(p, g)).replace('.', ',') : '' })}>
                    {#if editionConst && !editionConst.incert && editionConst.page === p && editionConst.col === g.colExp && exp}
                      <input bind:value={editionConst.texte} onkeydown={(e) => (e.key === 'Enter' ? validerConst() : e.key === 'Escape' && (editionConst = null))} onblur={validerConst} use:focus />
                    {:else}
                      {formatNombre(app.ws!.valeur(p, g))}
                    {/if}
                  </td>
                  {#if voirIncert}
                    <td class="incert" onclick={() => exp && (editionConst = { page: p, col: g.colExp, incert: true, texte: Number.isFinite(app.ws!.incertitude(p, g)) ? String(app.ws!.incertitude(p, g)).replace('.', ',') : '' })}>
                      {#if editionConst && editionConst.incert && editionConst.page === p && editionConst.col === g.colExp && exp}
                        <input bind:value={editionConst.texte} onkeydown={(e) => (e.key === 'Enter' ? validerConst() : e.key === 'Escape' && (editionConst = null))} onblur={validerConst} use:focus />
                      {:else}
                        {formatNombre(app.ws!.incertitude(p, g))}
                      {/if}
                    </td>
                  {/if}
                {/each}
              </tr>
            {/each}
          </tbody>
        </table>
        {#if vue.consts.length === 0 && vue.params.length === 0}
          <p class="note vide">Pas de paramètre. « Ajouter » crée un paramètre expérimental (une valeur par page).</p>
        {/if}
      </div>
    {/if}
  {/if}
</div>

{#if dialogueAjout}
  <NouvelleGrandeur genreInitial={dialogueAjout} fermer={() => (dialogueAjout = null)} />
{/if}

{#if choix}
  <div class="voile" role="presentation">
    <div class="dialogue" role="dialog" aria-label={choix.titre}>
      <div class="titre">{choix.titre}</div>
      <div class="corps">
        <div class="note">{choix.note}</div>
        <select bind:value={choix.nom} size={Math.min(8, Math.max(2, choix.noms.length))}>
          {#each choix.noms as n}<option>{n}</option>{/each}
        </select>
      </div>
      <div class="pied">
        <button onclick={() => { const c = choix!; choix = null; c.action(c.nom); }}>OK</button>
        <button onclick={() => (choix = null)}>Annuler</button>
      </div>
    </div>
  </div>
{/if}

<style>
  .incert { color: #555; font-style: italic; }
  th.colsel { background: #cfe0f5; }
  tr.lignesel td { background: #dbe8f8; }
  td.pagecour { font-weight: bold; }
  .vide { padding: 8px; }
  select[size] { min-width: 180px; }
</style>

<script lang="ts" module>
  import { app as appM } from '../state.svelte';
  import { formatNombre as fmt } from '../format';

  function copierTableau() {
    const ws = appM.ws;
    if (!ws) return;
    const vars = ws.variables;
    const d = ws.pages[appM.page];
    const lignes = [vars.map((g) => g.nom).join('\t'), vars.map((g) => g.unite).join('\t')];
    for (let i = 0; i < (d?.nmes ?? 0); i++) lignes.push(vars.map((g) => fmt(d.vars.get(g.id)?.[i] ?? NaN, 10)).join('\t'));
    navigator.clipboard?.writeText(lignes.join('\n'));
    appM.info('Tableau copié dans le presse-papiers');
  }

  function copierParametres() {
    const ws = appM.ws;
    if (!ws) return;
    const gs = [...ws.constantes, ...ws.parametres];
    const lignes = [['Page', ...gs.map((g) => g.nom)].join('\t'), ['', ...gs.map((g) => g.unite)].join('\t')];
    ws.pages.forEach((_, p) => lignes.push([String(p + 1), ...gs.map((g) => fmt(ws.valeur(p, g), 10))].join('\t')));
    navigator.clipboard?.writeText(lignes.join('\n'));
    appM.info('Tableau des paramètres copié dans le presse-papiers');
  }
</script>
