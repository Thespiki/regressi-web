/**
 * Session de pointage gardée dans le navigateur : la vidéo (IndexedDB) et l'état
 * (repère, mesures, réglages, dans localStorage). Après un rechargement de la page
 * ou une fermeture par erreur, le pointage reprend là où il en était.
 * Rien ne quitte l'ordinateur.
 */

const BASE = 'regressi-web-pointage';
const CLE_ETAT = 'regressi-web-pointage-etat';
/** Au-delà, la vidéo n'est pas gardée (quota du navigateur) */
const TAILLE_MAX = 1.5e9;

export interface EtatPointage {
  nomFichier: string;
  /** Cadence lue par ffmpeg (vidéo convertie) */
  cadenceConnue: number | null;
  /** Le pointage était affiché (et non caché derrière Regressi) */
  visible: boolean;
  date: string;
  [cle: string]: unknown;
}

function base(): Promise<IDBDatabase> {
  return new Promise((ok, ko) => {
    const r = indexedDB.open(BASE, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('fichiers');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ko(r.error);
  });
}

async function operation<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await base();
  try {
    return await new Promise<T>((ok, ko) => {
      const r = f(db.transaction('fichiers', mode).objectStore('fichiers'));
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ko(r.error);
    });
  } finally {
    db.close();
  }
}

export async function sauverVideo(f: File): Promise<boolean> {
  if (f.size > TAILLE_MAX) return false;
  try {
    await operation('readwrite', (s) => s.put(f, 'video'));
    return true;
  } catch {
    return false;
  }
}

export async function lireVideo(): Promise<File | null> {
  try {
    const v = await operation<unknown>('readonly', (s) => s.get('video'));
    return v instanceof Blob ? (v instanceof File ? v : new File([v], 'video')) : null;
  } catch {
    return null;
  }
}

export function sauverEtat(e: EtatPointage) {
  try {
    localStorage.setItem(CLE_ETAT, JSON.stringify(e));
  } catch {
    /* stockage plein : sans conséquence */
  }
}

export function lireEtat(): EtatPointage | null {
  try {
    const t = localStorage.getItem(CLE_ETAT);
    return t ? JSON.parse(t) : null;
  } catch {
    return null;
  }
}

/** Indique seulement si le pointage était affiché ou caché */
export function marquerVisible(visible: boolean) {
  const e = lireEtat();
  if (e) sauverEtat({ ...e, visible });
}

export async function effacerSession() {
  localStorage.removeItem(CLE_ETAT);
  try {
    await operation('readwrite', (s) => s.delete('video'));
  } catch {
    /* rien à effacer */
  }
}
