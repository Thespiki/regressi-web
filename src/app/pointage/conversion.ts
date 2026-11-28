/**
 * Conversion des vidéos que le navigateur ne sait pas lire (AVI, WMV, FLV, certains MKV/MOV de
 * téléphone en HEVC…) en MP4 H.264, sur l'ordinateur, avec ffmpeg compilé en WebAssembly (comme
 * Regressi qui passe par ffmpeg.exe). Le moteur (~30 Mo) n'est chargé qu'au premier besoin, depuis
 * le CDN jsDelivr (trop gros pour l'hébergement du site) ; la vidéo, elle, ne quitte pas l'ordinateur.
 */
const CORE = 'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/esm';

type FF = import('@ffmpeg/ffmpeg').FFmpeg;
let moteur: Promise<FF> | null = null;

async function charger(avancement: (texte: string) => void): Promise<FF> {
  const [{ FFmpeg }, { toBlobURL }] = await Promise.all([import('@ffmpeg/ffmpeg'), import('@ffmpeg/util')]);
  const ff = new FFmpeg();
  avancement('Chargement du convertisseur vidéo (une seule fois, ~30 Mo)…');
  await ff.load({
    coreURL: await toBlobURL(`${CORE}/ffmpeg-core.js`, 'text/javascript'),
    wasmURL: await toBlobURL(`${CORE}/ffmpeg-core.wasm`, 'application/wasm'),
  });
  return ff;
}

/** Cadence lue par ffmpeg dans l'en-tête du flux vidéo (« 29.97 fps », « 240 tbr »…) */
export function cadenceDepuisJournal(journal: string): number | null {
  const m = /Stream #\d+:\d+[^\n]*Video:[^\n]*?([\d.]+) fps/.exec(journal) ?? /Stream #\d+:\d+[^\n]*Video:[^\n]*?([\d.]+) tbr/.exec(journal);
  const f = m ? Number(m[1]) : NaN;
  return Number.isFinite(f) && f > 0 ? f : null;
}

/**
 * Vidéo convertie en MP4 H.264 lisible partout, sans le son, en gardant toutes les images et
 * leur cadence. Renvoie aussi la cadence du fichier d'origine.
 */
export async function convertirVideo(f: File, avancement: (texte: string) => void): Promise<{ fichier: File; cadence: number | null }> {
  if (!moteur) moteur = charger(avancement).catch((e) => {
    moteur = null;
    throw new Error('Convertisseur vidéo indisponible (connexion Internet nécessaire la première fois) : ' + (e as Error).message);
  });
  const ff = await moteur;
  const ext = (/\.[a-z0-9]+$/i.exec(f.name)?.[0] ?? '.video').toLowerCase();
  const entree = 'entree' + ext, sortie = 'sortie.mp4';
  let journal = '';
  const surLog = ({ message }: { message: string }) => (journal += message + '\n');
  const surProgres = ({ progress }: { progress: number }) => {
    if (progress >= 0 && progress <= 1) avancement(`Conversion de la vidéo : ${Math.round(progress * 100)} %`);
  };
  ff.on('log', surLog);
  ff.on('progress', surProgres);
  try {
    avancement('Conversion de la vidéo…');
    await ff.writeFile(entree, new Uint8Array(await f.arrayBuffer()));
    const code = await ff.exec([
      '-i', entree, '-an', '-map', '0:v:0',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '18', '-pix_fmt', 'yuv420p',
      // dimensions impaires : une bordure noire d'un pixel à droite ou en bas, sans étirer l'image
      '-vf', 'pad=ceil(iw/2)*2:ceil(ih/2)*2:0:0:black',
      '-fps_mode', 'passthrough', '-movflags', '+faststart', sortie,
    ]);
    if (code !== 0) throw new Error('ffmpeg ne sait pas lire ce fichier');
    const data = (await ff.readFile(sortie)) as Uint8Array;
    const nom = f.name.replace(/\.[^.]*$/, '') + '.mp4';
    return { fichier: new File([data.slice()], nom, { type: 'video/mp4' }), cadence: cadenceDepuisJournal(journal) };
  } finally {
    ff.off('log', surLog);
    ff.off('progress', surProgres);
    await ff.deleteFile(entree).catch(() => {});
    await ff.deleteFile(sortie).catch(() => {});
  }
}

/** Formats que le navigateur lit rarement : on convertit directement sans essayer */
export const aConvertirDirectement = (nom: string) => /\.(avi|wmv|asf|flv|3gp|3g2|mpg|mpeg|ts|mts|m2ts|vob|divx|xvid|ogm|rm|rmvb|f4v)$/i.test(nom);
