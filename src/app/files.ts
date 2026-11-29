/**
 * Ouverture / enregistrement de fichiers dans le navigateur.
 * Chrome/Edge : File System Access API (Enregistrer réécrit le même fichier).
 * Firefox/Safari : sélecteur de fichier + téléchargement.
 */
import { app } from './state.svelte';
import { lireVotable } from '../core/io/votable';

const TYPES = [
  { description: 'Fichiers Regressi', accept: { 'application/octet-stream': ['.rw3'] } },
  { description: 'Tableaux de valeurs (texte, CSV)', accept: { 'text/plain': ['.txt', '.csv', '.dat'] } },
  { description: 'Ephémérides IMCCE (VOTable)', accept: { 'text/xml': ['.xml'] } },
  { description: 'Vidéos (pointage)', accept: { 'video/*': ['.mp4', '.m4v', '.mov', '.webm', '.mkv', '.avi', '.wmv', '.flv', '.3gp', '.mpg', '.mpeg', '.mts', '.m2ts', '.ogv'] } },
  { description: 'Images (intensité lumineuse)', accept: { 'image/*': ['.png', '.jpg', '.jpeg', '.bmp', '.gif', '.webp'] } },
];
const ACCEPT = '.rw3,.RW3,.txt,.csv,.dat,.tsv,.xml,.mp4,.m4v,.mov,.webm,.mkv,.avi,.wmv,.asf,.flv,.3gp,.3g2,.mpg,.mpeg,.ts,.mts,.m2ts,.ogv,.vob,.divx,.f4v,.png,.jpg,.jpeg,.bmp,.gif,.webp';

const estVideo = (nom: string) => /\.(mp4|m4v|mov|webm|mkv|avi|wmv|asf|flv|3gp|3g2|mpg|mpeg|ts|mts|m2ts|ogv|vob|divx|f4v|hevc)$/i.test(nom);
const estImage = (nom: string) => /\.(png|jpe?g|bmp|gif|webp)$/i.test(nom);

export { decoderTexte } from '../core/io/texte';
import { decoderTexte } from '../core/io/texte';

const estTexte = (nom: string) => /\.(txt|csv|dat|tsv)$/i.test(nom);

/** Ouvre un .rw3, un tableau de valeurs .txt / .csv, des éphémérides .xml, une vidéo ou une image (LitFichier) */
async function ouvrirSelonType(f: File, transpose = false): Promise<boolean> {
  const nom = f.name;
  if (estVideo(nom)) {
    app.ouvrirPointage(f);
    return false;
  }
  if (estImage(nom)) {
    app.module = { genre: 'image', fichier: f };
    return false;
  }
  // gros fichier : confirmation au-delà de 50 Mo, sablier pendant la lecture
  if (f.size > 50e6 && !confirm(`${nom} fait ${Math.round(f.size / 1e6)} Mo : sa lecture et ses calculs risquent d'être très longs et de bloquer la page. Continuer ?`)) return false;
  if (f.size > 300e3) return app.sablier(`Lecture de ${nom}…`, () => lireOctets(f, nom, transpose));
  return lireOctets(f, nom, transpose);
}

async function lireOctets(f: File, nom: string, transpose: boolean): Promise<boolean> {
  const bytes = new Uint8Array(await f.arrayBuffer());
  if (/\.xml$/i.test(nom)) {
    try {
      app.recevoirFichier(lireVotable(decoderTexte(bytes)), nom.replace(/\.[^.]*$/, '') + '.rw3');
    } catch (e) {
      app.info((e as Error).message, 'erreur');
    }
    return false;
  }
  ouvrirOctetsSelonType(bytes, nom, transpose);
  return !estTexte(nom) && !transpose;
}

function ouvrirOctetsSelonType(bytes: Uint8Array, nom: string, transpose = false) {
  if (estTexte(nom) || transpose) {
    app.nouveauDepuisTexte(decoderTexte(bytes), nom.replace(/\.[^.]*$/, '') + '.rw3', transpose);
  } else app.ouvrirOctets(bytes, nom);
}

export async function ouvrirFichier(transpose = false) {
  const w = window as any;
  if (w.showOpenFilePicker) {
    try {
      const [h] = await w.showOpenFilePicker({ types: TYPES, multiple: false });
      const f: File = await h.getFile();
      app.fileHandle = (await ouvrirSelonType(f, transpose)) ? h : null;
    } catch (e) {
      if ((e as Error).name !== 'AbortError') app.info((e as Error).message, 'erreur');
    }
    return;
  }
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = ACCEPT;
  input.onchange = async () => {
    const f = input.files?.[0];
    if (!f) return;
    await ouvrirSelonType(f, transpose);
    app.fileHandle = null;
  };
  input.click();
}

export async function ouvrirFichierDepose(f: File) {
  await ouvrirSelonType(f);
  app.fileHandle = null;
}

export async function enregistrer(sous = false) {
  if (!app.doc) return;
  const bytes = app.octetsAEnregistrer();
  const w = window as any;
  try {
    if (!sous && app.fileHandle) {
      await ecrire(app.fileHandle, bytes);
    } else if (w.showSaveFilePicker) {
      const h = await w.showSaveFilePicker({ suggestedName: app.nomFichier || 'sans nom.rw3', types: [TYPES[0]] });
      await ecrire(h, bytes);
      app.fileHandle = h;
      app.nomFichier = h.name;
    } else {
      const blob = new Blob([bytes as BlobPart], { type: 'application/octet-stream' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = app.nomFichier.toLowerCase().endsWith('.rw3') ? app.nomFichier : (app.nomFichier || 'sans nom') + '.rw3';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }
    app.modifie = false;
    app.info('Fichier enregistré');
  } catch (e) {
    if ((e as Error).name !== 'AbortError') app.info((e as Error).message, 'erreur');
  }
}

async function ecrire(h: FileSystemFileHandle, bytes: Uint8Array) {
  const s = await (h as any).createWritable();
  await s.write(bytes);
  await s.close();
}

/** Enregistre un texte sous un nouveau nom (sélecteur si disponible, sinon téléchargement) */
export async function exporterTexte(nom: string, texte: string, description: string, ext: string, mime = 'text/plain') {
  const w = window as any;
  const bytes = new TextEncoder().encode(texte);
  try {
    if (w.showSaveFilePicker) {
      const h = await w.showSaveFilePicker({ suggestedName: nom, types: [{ description, accept: { [mime]: [ext] } }] });
      await ecrire(h, bytes);
    } else {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }));
      a.download = nom;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }
    app.info(`${description} : ${nom}`);
  } catch (e) {
    if ((e as Error).name !== 'AbortError') app.info((e as Error).message, 'erreur');
  }
}

/** Nom du fichier courant avec une autre extension */
export const nomAvecExtension = (ext: string) => (app.nomFichier || 'sans nom').replace(/\.[^.]*$/, '') + ext;

/** Choisit un fichier et renvoie ses octets (sans l'ouvrir comme document) */
export function choisirFichier(accept = '.rw3,.RW3,.txt,.csv,.dat,.tsv'): Promise<{ nom: string; octets: Uint8Array } | null> {
  return new Promise((resoudre) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = async () => {
      const f = input.files?.[0];
      resoudre(f ? { nom: f.name, octets: new Uint8Array(await f.arrayBuffer()) } : null);
    };
    input.addEventListener('cancel', () => resoudre(null));
    input.click();
  });
}

/**
 * Fichier > Envoyer : partage du document (messagerie, ENT, Teams… selon l'appareil),
 * sinon téléchargement du .rw3. Recevoir = ouvrir le fichier reçu.
 */
export async function envoyer() {
  if (!app.doc) return;
  const base = app.nomFichier || 'sans nom';
  const nom = /\.rw3$/i.test(base) ? base : base.replace(/\.[^.]*$/, '') + '.rw3';
  const fichier = new File([app.octetsAEnregistrer() as BlobPart], nom, { type: 'application/octet-stream' });
  const n = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  try {
    if (n.canShare?.({ files: [fichier] })) {
      await navigator.share({ files: [fichier], title: nom });
      return;
    }
  } catch (e) {
    if ((e as Error).name === 'AbortError') return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(fichier);
  a.download = nom;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  app.info(`${nom} téléchargé : joignez-le à un message ou déposez-le sur l'ENT`);
}
