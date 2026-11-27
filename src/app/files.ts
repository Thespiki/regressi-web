/**
 * Ouverture / enregistrement de fichiers dans le navigateur.
 * Chrome/Edge : File System Access API (Enregistrer réécrit le même fichier).
 * Firefox/Safari : sélecteur de fichier + téléchargement.
 */
import { app } from './state.svelte';

const TYPES = [{ description: 'Fichiers Regressi', accept: { 'application/octet-stream': ['.rw3'] } }];

export async function ouvrirFichier() {
  const w = window as any;
  if (w.showOpenFilePicker) {
    try {
      const [h] = await w.showOpenFilePicker({ types: TYPES, multiple: false });
      const f: File = await h.getFile();
      app.ouvrirOctets(new Uint8Array(await f.arrayBuffer()), f.name);
      app.fileHandle = h;
    } catch (e) {
      if ((e as Error).name !== 'AbortError') app.info((e as Error).message, 'erreur');
    }
    return;
  }
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.rw3,.RW3';
  input.onchange = async () => {
    const f = input.files?.[0];
    if (!f) return;
    app.ouvrirOctets(new Uint8Array(await f.arrayBuffer()), f.name);
    app.fileHandle = null;
  };
  input.click();
}

export async function ouvrirFichierDepose(f: File) {
  app.ouvrirOctets(new Uint8Array(await f.arrayBuffer()), f.name);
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
      const h = await w.showSaveFilePicker({ suggestedName: app.nomFichier || 'sans nom.rw3', types: TYPES });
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
