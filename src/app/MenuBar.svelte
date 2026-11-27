<script lang="ts" module>
  /** Barre de menus : mêmes menus et intitulés que Regressi (regmain.dfm). */
  export interface MenuItem {
    label?: string;
    raccourci?: string;
    action?: () => void;
    sous?: MenuItem[];
    sep?: boolean;
    inactif?: boolean;
  }
  export interface Menu {
    titre: string;
    items: MenuItem[];
  }
</script>

<script lang="ts">

  let { menus }: { menus: Menu[] } = $props();
  let ouvert = $state<number | null>(null);
  let sousOuvert = $state<string | null>(null);

  function choisir(it: MenuItem) {
    if (it.sous || it.inactif || it.sep) return;
    ouvert = null;
    sousOuvert = null;
    it.action?.();
  }
  function fermer(e: MouseEvent) {
    if (!(e.target as HTMLElement).closest('.menubar')) {
      ouvert = null;
      sousOuvert = null;
    }
  }
</script>

<svelte:window onmousedown={fermer} />

<div class="menubar" role="menubar">
  <svg class="logo" viewBox="0 0 20 20" aria-hidden="true">
    <rect x="1" y="1" width="18" height="18" fill="#fff" stroke="#1d4f91" />
    <path d="M3 16 7 9 10 12 16 4" stroke="#c00" stroke-width="1.6" fill="none" />
  </svg>
  {#each menus as m, i}
    <div class="menu" class:ouvert={ouvert === i}>
      <div
        class="titre"
        role="menuitem"
        tabindex="-1"
        onmousedown={() => (ouvert = ouvert === i ? null : i)}
        onmouseenter={() => ouvert !== null && (ouvert = i)}
      >
        {m.titre}
      </div>
      {#if ouvert === i}
        <div class="deroulant" role="menu">
          {#each m.items as it, k}
            {#if it.sep}
              <div class="sep"></div>
            {:else}
              <div
                class="item"
                class:inactif={it.inactif}
                class:fleche={!!it.sous}
                role="menuitem"
                tabindex="-1"
                onmouseenter={() => (sousOuvert = it.sous ? `${i}-${k}` : null)}
                onclick={() => choisir(it)}
                onkeydown={(e) => e.key === 'Enter' && choisir(it)}
              >
                <span>{it.label}</span>
                {#if it.raccourci}<span class="raccourci">{it.raccourci}</span>{/if}
                {#if it.sous && sousOuvert === `${i}-${k}`}
                  <div class="deroulant sous">
                    {#each it.sous as s2}
                      {#if s2.sep}
                        <div class="sep"></div>
                      {:else}
                        <div
                          class="item"
                          class:inactif={s2.inactif}
                          role="menuitem"
                          tabindex="-1"
                          onclick={(e) => {
                            e.stopPropagation();
                            choisir(s2);
                          }}
                          onkeydown={(e) => e.key === 'Enter' && choisir(s2)}
                        >
                          <span>{s2.label}</span>
                        </div>
                      {/if}
                    {/each}
                  </div>
                {/if}
              </div>
            {/if}
          {/each}
        </div>
      {/if}
    </div>
  {/each}
</div>
