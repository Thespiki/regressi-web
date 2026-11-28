/**
 * Vérification de bout en bout de la conversion vidéo du pointage (développement seulement).
 *
 * 1. ffmpeg (le même moteur WebAssembly que le site) fabrique deux vidéos sans perte où un carré
 *    blanc se déplace d'image en image :
 *    - AVI 641×481 (dimensions impaires), 30 images/s ;
 *    - MKV à cadence variable : 20 images à 30 images/s puis 20 images à 20 images/s.
 * 2. Référence : ffmpeg décode la vidéo d'origine ; pour chaque image on relève l'instant
 *    (filtre showinfo) et le centre du carré (barycentre des pixels clairs).
 * 3. La vidéo passe par convertirVideo, exactement comme dans le pointage. Dans la vidéo
 *    convertie, lue par le navigateur comme dans le pointage (milieu de l'affichage de chaque
 *    image), on relève les mêmes grandeurs.
 * Fidèle si : même nombre d'images, même taille (à la bordure près), centres identiques à
 * 0,1 pixel près, instants identiques à 1 ms près.
 */
import { convertirVideo } from '../src/app/pointage/conversion';
import { instantsVideo } from '../src/core/pointage/instants';

const CORE = 'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/esm';
const sortie = document.getElementById('sortie')!;
const ecrire = (t: string) => (sortie.textContent += t + '\n');

interface Cas { nom: string; fichier: string; args: string[] }
interface Mesure { largeur: number; hauteur: number; instants: number[]; centres: { x: number; y: number }[] }

const source = (l: number, h: number, frames: number) =>
  `color=c=black:s=${l}x${h}:r=30:d=${frames / 30 + 1}[f];color=c=white:s=9x9:r=30:d=${frames / 30 + 1}[c];[f][c]overlay=x='20+7*n':y='30+3*n':shortest=1`;

const CAS: Cas[] = [
  {
    nom: 'AVI 641×481 (dimensions impaires), sans perte', fichier: 'impaire.avi',
    args: ['-f', 'lavfi', '-i', source(641, 481, 30).replace('[f];', ',format=gray[f];').replace('[c];', ',format=gray[c];') + ',format=gray', '-frames:v', '30', '-c:v', 'ffv1', 'impaire.avi'],
  },
  {
    nom: 'MKV à cadence variable (30 puis 20 images/s), sans perte', fichier: 'variable.mkv',
    args: ['-f', 'lavfi', '-i', source(320, 240, 40) + `,setpts='(if(lt(N\\,20)\\,N/30\\,20/30+(N-20)/20))/TB'`,
      '-frames:v', '40', '-fps_mode', 'passthrough', '-c:v', 'ffv1', 'variable.mkv'],
  },
];

/** Centre du carré clair dans une image en niveaux de gris */
function centreGris(d: ArrayLike<number>, l: number, h: number, pas = 1) {
  let sx = 0, sy = 0, s = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < l; x++) {
      const lum = d[pas * (y * l + x)];
      if (lum > 60) {
        sx += x * lum;
        sy += y * lum;
        s += lum;
      }
    }
  return { x: sx / s, y: sy / s };
}

type FF = import('@ffmpeg/ffmpeg').FFmpeg;

async function moteur(): Promise<FF> {
  const [{ FFmpeg }, { toBlobURL }] = await Promise.all([import('@ffmpeg/ffmpeg'), import('@ffmpeg/util')]);
  const ff = new FFmpeg();
  await ff.load({
    coreURL: await toBlobURL(`${CORE}/ffmpeg-core.js`, 'text/javascript'),
    wasmURL: await toBlobURL(`${CORE}/ffmpeg-core.wasm`, 'application/wasm'),
  });
  return ff;
}

/** Fabrique la vidéo d'origine et la mesure telle que ffmpeg la décode */
async function reference(ff: FF, c: Cas): Promise<{ fichier: File; mesure: Mesure }> {
  if ((await ff.exec(c.args)) !== 0) throw new Error('Fabrication impossible : ' + c.nom);
  let journal = '';
  const log = ({ message }: { message: string }) => (journal += message + '\n');
  ff.on('log', log);
  const code = await ff.exec(['-i', c.fichier, '-vf', 'showinfo', '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'gray', 'ref.raw']);
  ff.off('log', log);
  if (code !== 0) throw new Error('Décodage impossible : ' + c.nom);
  const instants = [...journal.matchAll(/pts_time:\s*([-\d.]+)/g)].map((m) => Number(m[1]));
  const taille = /\bs:(\d+)x(\d+)/.exec(journal);
  const largeur = Number(taille?.[1]), hauteur = Number(taille?.[2]);
  const brut = (await ff.readFile('ref.raw')) as Uint8Array;
  const n = brut.length / (largeur * hauteur);
  const centres = Array.from({ length: n }, (_, k) => centreGris(brut.subarray(k * largeur * hauteur, (k + 1) * largeur * hauteur), largeur, hauteur));
  await ff.deleteFile('ref.raw');
  const fichier = new File([((await ff.readFile(c.fichier)) as Uint8Array).slice()], c.fichier);
  const i0 = instants[0] ?? 0;
  return { fichier, mesure: { largeur, hauteur, instants: instants.map((t) => t - i0), centres } };
}

const attendre = (v: HTMLVideoElement, ev: string) => new Promise<void>((ok) => v.addEventListener(ev, () => ok(), { once: true }));

/** La vidéo convertie, lue par le navigateur comme dans le pointage */
async function mesurerConvertie(f: File): Promise<Mesure> {
  const v = document.createElement('video');
  v.muted = true;
  v.src = URL.createObjectURL(f);
  await attendre(v, 'loadedmetadata');
  const largeur = v.videoWidth, hauteur = v.videoHeight;
  const instants = await instantsVideo(f);
  if (!instants) throw new Error('Instants illisibles dans la vidéo convertie');
  const canvas = document.createElement('canvas');
  canvas.width = largeur;
  canvas.height = hauteur;
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  const centres: { x: number; y: number }[] = [];
  for (let k = 0; k < instants.length; k++) {
    const b = instants[k + 1] ?? instants[k] + (instants[k] - instants[k - 1]);
    v.currentTime = (instants[k] + b) / 2;
    await attendre(v, 'seeked');
    g.drawImage(v, 0, 0, largeur, hauteur);
    centres.push(centreGris(g.getImageData(0, 0, largeur, hauteur).data, largeur, hauteur, 4));
  }
  return { largeur, hauteur, instants, centres };
}

function comparer(nom: string, a: Mesure, b: Mesure): boolean {
  let ecartPos = 0, ecartT = 0;
  const n = Math.min(a.centres.length, b.centres.length);
  for (let k = 0; k < n; k++) {
    ecartPos = Math.max(ecartPos, Math.hypot(a.centres[k].x - b.centres[k].x, a.centres[k].y - b.centres[k].y));
    ecartT = Math.max(ecartT, Math.abs(a.instants[k] - b.instants[k]));
  }
  const tailleOk = b.largeur - a.largeur >= 0 && b.largeur - a.largeur < 2 && b.hauteur - a.hauteur >= 0 && b.hauteur - a.hauteur < 2;
  const ok = a.centres.length === b.centres.length && a.instants.length === b.instants.length && tailleOk && ecartPos < 0.1 && ecartT < 1e-3;
  const variable = a.instants.length > 2 && new Set(a.instants.slice(1).map((t, k) => (t - a.instants[k]).toFixed(4))).size > 1;
  ecrire(`${ok ? '✔' : '✘'} ${nom}
    images : origine ${a.centres.length}, convertie ${b.centres.length}${variable ? ' (cadence variable à l’origine)' : ''}
    taille : origine ${a.largeur}×${a.hauteur}, convertie ${b.largeur}×${b.hauteur}
    écart de position maximal : ${ecartPos.toFixed(3)} pixel ; écart de temps maximal : ${(ecartT * 1000).toFixed(3)} ms
    dernière image : t = ${a.instants[a.instants.length - 1]?.toFixed(4)} s (origine), ${b.instants[b.instants.length - 1]?.toFixed(4)} s (convertie)`);
  return ok;
}

async function lancer() {
  sortie.textContent = '';
  try {
    ecrire('Chargement de ffmpeg…');
    const ff = await moteur();
    let tout = true;
    for (const c of CAS) {
      ecrire('\n' + c.nom);
      const ref = await reference(ff, c);
      const r = await convertirVideo(ref.fichier, () => {});
      tout = comparer(c.nom, ref.mesure, await mesurerConvertie(r.fichier)) && tout;
    }
    ecrire(tout ? '\nRÉSULTAT : conversion fidèle' : '\nRÉSULTAT : ÉCART DÉTECTÉ');
    (window as unknown as { resultat: boolean }).resultat = tout;
  } catch (e) {
    ecrire('Erreur : ' + (e as Error).message);
    (window as unknown as { resultat: boolean }).resultat = false;
  }
}

document.getElementById('lancer')!.onclick = lancer;
