/**
 * Ouverture / enregistrement de fichiers dans le navigateur.
 * Chrome/Edge : File System Access API (Enregistrer réécrit le même fichier).
 * Firefox/Safari : sélecteur de fichier + téléchargement.
 */
import { app } from './state.svelte';
import { lireVotable } from '../core/io/votable';
import { confirmer, informer } from './questions.svelte';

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
  if (f.size > 50e6 && !(await confirmer(`${nom} fait ${Math.round(f.size / 1e6)} Mo : sa lecture et ses calculs risquent d'être très longs et de bloquer la page. Continuer ?`, { ok: 'Continuer' }))) return false;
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

/**
 * Lien direct vers un fichier : https://…/?fichier=<adresse du .rw3, .csv ou .txt>.
 * Un prof peut ainsi mettre dans un TP un lien qui ouvre directement les données.
 * Le serveur du fichier doit autoriser la lecture depuis un autre site (CORS).
 * Renvoie vrai si un lien était présent.
 */
export async function ouvrirDepuisLien(): Promise<boolean> {
  const params = new URLSearchParams(location.search);
  const adresse = params.get('fichier');
  if (!adresse) return false;
  // l'adresse est retirée de la barre : un rechargement ne doit pas écraser le travail fait depuis
  params.delete('fichier');
  const reste = params.toString();
  history.replaceState(null, '', location.pathname + (reste ? '?' + reste : '') + location.hash);
  let url: URL;
  try {
    url = new URL(adresse, location.href);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error();
  } catch {
    app.info(`Lien vers un fichier incorrect : ${adresse}`, 'erreur');
    return true;
  }
  const nom = decodeURIComponent(url.pathname.split('/').pop() || 'fichier.rw3');
  if (estVideo(nom) || estImage(nom)) {
    app.info(`${nom} : seuls les fichiers .rw3, .csv, .txt et .dat peuvent être ouverts par un lien`, 'erreur');
    return true;
  }
  try {
    const r = await fetch(url, { credentials: 'omit' });
    if (!r.ok) throw new Error(`le serveur a répondu ${r.status}`);
    const octets = new Uint8Array(await r.arrayBuffer());
    if (octets.length > 50e6) throw new Error('fichier de plus de 50 Mo');
    ouvrirOctetsSelonType(octets, nom);
    app.fileHandle = null;
    app.modifie = false;
  } catch (e) {
    const raison = e instanceof TypeError ? 'le site qui l’héberge n’autorise pas sa lecture depuis Regressi (CORS) ou il est injoignable' : (e as Error).message;
    app.info(`Impossible d'ouvrir ${nom} : ${raison}`, 'erreur');
  }
  return true;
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
      await prevenirTelechargement();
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

/**
 * Firefox / Safari : pas d'écriture directe dans un fichier. On le dit une fois,
 * sinon on croit avoir enregistré dans le fichier ouvert alors qu'une copie part dans Téléchargements.
 */
async function prevenirTelechargement() {
  const CLE = 'regressi-web-telechargement-explique';
  try {
    if (localStorage.getItem(CLE)) return;
  } catch {
    return;
  }
  await informer(
    "Avec ce navigateur, Regressi ne peut pas réécrire le fichier que vous avez ouvert : chaque enregistrement télécharge une copie (.rw3) dans votre dossier Téléchargements.\n\n" +
      "Pour retrouver votre travail, rouvrez ce fichier téléchargé. Avec Chrome ou Edge, « Enregistrer » réécrit directement le fichier d'origine.",
  );
  try {
    localStorage.setItem(CLE, '1');
  } catch {
    /* navigation privée */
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
