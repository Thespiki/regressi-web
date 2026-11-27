<script lang="ts">
  /** Fenêtre « Grandeurs » (valeurs.pas) : onglets Paramètres / Tableau / Expressions. */
  import { app } from '../state.svelte';
  import { ICONES } from '../icons';
  import { formatNombre, lireNombre } from '../format';
  import { pasDisponible } from '../actions';

  let edition = $state<{ col: number; ligne: number; texte: string } | null>(null);
  let selection = $state<{ col: number; ligne: number } | null>(null);
  let categorie = $state('Grandeurs');
  let memoEl: HTMLTextAreaElement | undefined = $state();

  const vue = $derived.by(() => {
    app.version;
    const ws = app.ws;
    if (!ws) return null;
    const vars = ws.variables;
    const nmes = ws.pages[app.page]?.nmes ?? 0;
    return { vars, nmes, consts: ws.constantes, params: ws.parametres };
  });

  function valeur(gid: number, i: number): number {
    const col = app.ws!.pages[app.page]?.vars.get(gid);
    return col ? col[i] : NaN;
  }

  function commencerEdition(col: number, ligne: number, exp: boolean) {
    selection = { col, ligne };
    if (!exp) return;
    const g = vue!.vars[col];
    const v = ligne < vue!.nmes ? valeur(g.id, ligne) : NaN;
    edition = { col, ligne, texte: Number.isNaN(v) ? '' : String(v).replace('.', ',') };
  }

  function validerEdition(suivant: 'bas' | 'droite' | null) {
    if (!edition) return;
    const g = vue!.vars[edition.col];
    const v = edition.texte.trim() === '' ? NaN : lireNombre(edition.texte);
    if (edition.texte.trim() !== '' && Number.isNaN(v)) {
      app.info('Nombre incorrect', 'erreur');
      return;
    }
    const { col, ligne } = edition;
    app.setValeur(app.page, g.colExp, ligne, v);
    edition = null;
    if (suivant === 'bas') commencerEdition(col, ligne + 1, true);
    else if (suivant === 'droite') {
      const next = vue!.vars.findIndex((x, k) => k > col && !x.calculee);
      if (next >= 0) commencerEdition(next, ligne, true);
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
      <button class="bouton" onclick={() => pasDisponible('Trier')}>{@html ICONES.trier}Trier</button>
      <button class="bouton" onclick={() => pasDisponible('Ajouter une grandeur')}>{@html ICONES.ajouter}Ajouter</button>
      <button class="bouton" onclick={() => pasDisponible('Supprimer une colonne')}>{@html ICONES.supcol}Sup. colonne</button>
      <button class="bouton" onclick={() => pasDisponible('Supprimer une ligne')}>{@html ICONES.supligne}Sup. ligne</button>
      <button class="bouton" onclick={() => pasDisponible('Ajouter page')}>{@html ICONES.ajoutpage}Ajouter page</button>
      <span class="sep"></span>
      <button class="bouton" onclick={() => pasDisponible('Incertitudes')}>{@html ICONES.incertitudes}Incertitudes</button>
      <button class="bouton" onclick={() => window.print()}>{@html ICONES.imprimer}Imprimer</button>
      <button class="bouton" onclick={copierTableau}>{@html ICONES.copier}Copier</button>
      <button class="bouton" onclick={() => pasDisponible('Continuité')}>{@html ICONES.continuite}Continuité</button>
      <button class="bouton" onclick={() => pasDisponible('Angles')}>{@html ICONES.angle}Angles</button>
      <button class="bouton" onclick={() => pasDisponible('Préfixe SI')}>{@html ICONES.prefixe}Préfixe SI</button>
    </div>
    {#if vue}
      <div class="grille-zone">
        <table class="grille">
          <thead>
            <tr class="noms">
              <th class="idx">i</th>
              {#each vue.vars as g}<th title={g.calculee ? `${g.nom} = ${g.expression}` : 'Grandeur expérimentale'}>{g.nom}</th>{/each}
            </tr>
            <tr class="unites">
              <th class="idx"></th>
              {#each vue.vars as g}<th>{g.unite}</th>{/each}
            </tr>
          </thead>
          <tbody>
            {#each Array.from({ length: vue.nmes + 1 }) as _, i}
              <tr>
                <td class="idx">{i < vue.nmes ? i : ''}</td>
                {#each vue.vars as g, c}
                  <td
                    class={g.calculee ? 'calc' : 'exp'}
                    class:sel={selection?.col === c && selection?.ligne === i}
                    onclick={() => commencerEdition(c, i, !g.calculee)}
                  >
                    {#if edition && edition.col === c && edition.ligne === i}
                      <input
                        bind:value={edition.texte}
                        onkeydown={toucheEdition}
                        onblur={() => validerEdition(null)}
                        use:focus
                      />
                    {:else if i < vue.nmes}
                      {formatNombre(valeur(g.id, i))}
                    {/if}
                  </td>
                {/each}
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}
  {:else if app.onglet === 'expressions'}
    <div class="boutons">
      <button class="bouton" onclick={() => inserer('\nnouvelle=')}>{@html ICONES.ajouter}Ajouter</button>
      <button class="bouton" onclick={() => app.miseAJour()} title="Raccourci : F2 ou Entrée du pavé numérique">{@html ICONES.syntaxe}Syntaxe</button>
      <button class="bouton" onclick={() => app.miseAJour()} title="Calcule les grandeurs créées ou modifiées (raccourci : F2 ou Enter pavé numérique)">{@html ICONES.majour}Mise à jour</button>
      <button class="bouton" onclick={() => window.print()}>{@html ICONES.imprimer}Imprimer</button>
      <button class="bouton" onclick={() => navigator.clipboard?.writeText(app.memoTexte)}>{@html ICONES.copier}Copier</button>
      <button class="bouton" onclick={basculerAngle}>{@html ICONES.angle}{app.doc?.angleEnDegre ? 'Degré' : 'Angle'}</button>
      <button class="bouton" onclick={() => pasDisponible('Préfixe')}>{@html ICONES.prefixe}Préfixe</button>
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
            <div role="button" tabindex="-1" onclick={() => inserer(l)} onkeydown={() => {}}>{l}</div>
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
      <button class="bouton" onclick={() => pasDisponible('Ajouter un paramètre')}>{@html ICONES.ajouter}Ajouter</button>
      <button class="bouton" onclick={() => window.print()}>{@html ICONES.imprimer}Imprimer</button>
    </div>
    {#if vue}
      <div class="grille-zone">
        <table class="grille">
          <thead>
            <tr class="noms"><th class="idx">Page</th>{#each [...vue.consts, ...vue.params] as g}<th>{g.nom}</th>{/each}</tr>
            <tr class="unites"><th class="idx"></th>{#each [...vue.consts, ...vue.params] as g}<th>{g.unite}</th>{/each}</tr>
          </thead>
          <tbody>
            {#each app.ws!.pages as _, p}
              <tr>
                <td class="idx">{p + 1}</td>
                {#each [...vue.consts, ...vue.params] as g}<td>{formatNombre(app.ws!.valeur(p, g))}</td>{/each}
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}
  {/if}
</div>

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

  function basculerAngle() {
    if (!appM.doc) return;
    appM.doc.angleEnDegre = !appM.doc.angleEnDegre;
    appM.miseAJour();
    appM.info(appM.doc.angleEnDegre ? 'Angles en degrés' : 'Angles en radians');
  }
</script>
