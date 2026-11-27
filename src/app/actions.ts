import { app } from './state.svelte';

/** Fonction présente dans Regressi mais pas encore portée : on le dit clairement. */
export function pasDisponible(nom: string) {
  app.info(`« ${nom} » : pas encore disponible dans cette version (en cours de portage).`);
}
