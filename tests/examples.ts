import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

/**
 * Exemples officiels de Regressi (extraits de l'installateur, dossier sources/).
 * Ils ne sont pas copiés dans le projet : on les lit sur place.
 */
export const EXAMPLES_DIR = resolve(__dirname, '../../sources/msi-extrait/Exemples');

/** Faux si le dossier des exemples est absent (dépôt public, intégration continue). */
export const AVEC_EXEMPLES = existsSync(EXAMPLES_DIR);

export function listExamples(): { name: string; bytes: Uint8Array }[] {
  if (!existsSync(EXAMPLES_DIR)) return [];
  return readdirSync(EXAMPLES_DIR)
    .filter((f) => f.toLowerCase().endsWith('.rw3'))
    .sort()
    .map((name) => ({ name, bytes: new Uint8Array(readFileSync(join(EXAMPLES_DIR, name))) }));
}
