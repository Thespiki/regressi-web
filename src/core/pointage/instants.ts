/**
 * Instant réel de chaque image d'une vidéo MP4 / MOV (téléphones, vidéos converties).
 * Les téléphones filment souvent à cadence variable : le temps d'une image n'est alors pas
 * « numéro ÷ cadence ». On lit la table des durées d'images (stts) et les décalages
 * d'affichage (ctts) de la piste vidéo, dans la boîte moov du fichier.
 */

interface Boite { type: string; debut: number; fin: number }

function boites(b: Uint8Array, debut: number, fin: number): Boite[] {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const out: Boite[] = [];
  let p = debut;
  while (p + 8 <= fin) {
    let taille = v.getUint32(p);
    const type = String.fromCharCode(b[p + 4], b[p + 5], b[p + 6], b[p + 7]);
    let entete = 8;
    if (taille === 1) {
      taille = Number(v.getBigUint64(p + 8));
      entete = 16;
    } else if (taille === 0) taille = fin - p;
    if (taille < entete || p + taille > fin) break;
    out.push({ type, debut: p + entete, fin: p + taille });
    p += taille;
  }
  return out;
}

const enfant = (b: Uint8Array, parent: Boite, type: string) => boites(b, parent.debut, parent.fin).find((x) => x.type === type);

/**
 * Instants d'affichage (s) des images de la première piste vidéo, triés, le premier valant 0.
 * moov : contenu de la boîte « moov » (en-tête compris ou non). null si illisible.
 */
export function instantsDepuisMoov(moov: Uint8Array): number[] | null {
  const v = new DataView(moov.buffer, moov.byteOffset, moov.byteLength);
  let racine: Boite = { type: 'moov', debut: 0, fin: moov.length };
  // accepte la boîte moov entière (avec son en-tête)
  if (moov.length >= 8 && String.fromCharCode(moov[4], moov[5], moov[6], moov[7]) === 'moov') racine = { type: 'moov', debut: 8, fin: moov.length };
  for (const trak of boites(moov, racine.debut, racine.fin).filter((x) => x.type === 'trak')) {
    const mdia = enfant(moov, trak, 'mdia');
    if (!mdia) continue;
    const hdlr = enfant(moov, mdia, 'hdlr');
    if (!hdlr || String.fromCharCode(...moov.subarray(hdlr.debut + 8, hdlr.debut + 12)) !== 'vide') continue;
    const mdhd = enfant(moov, mdia, 'mdhd');
    const stbl = (() => {
      const minf = enfant(moov, mdia, 'minf');
      return minf && enfant(moov, minf, 'stbl');
    })();
    if (!mdhd || !stbl) return null;
    const version = moov[mdhd.debut];
    const echelle = v.getUint32(mdhd.debut + (version === 1 ? 20 : 12));
    const stts = enfant(moov, stbl, 'stts');
    if (!stts || !echelle) return null;
    // instants de décodage
    const dts: number[] = [];
    let t = 0;
    const n = v.getUint32(stts.debut + 4);
    for (let i = 0; i < n; i++) {
      const nb = v.getUint32(stts.debut + 8 + 8 * i), duree = v.getUint32(stts.debut + 12 + 8 * i);
      for (let j = 0; j < nb; j++) {
        dts.push(t);
        t += duree;
      }
    }
    // décalages d'affichage (images B)
    const ctts = enfant(moov, stbl, 'ctts');
    const pts = dts.slice();
    if (ctts) {
      const vc = moov[ctts.debut];
      const m = v.getUint32(ctts.debut + 4);
      let k = 0;
      for (let i = 0; i < m && k < pts.length; i++) {
        const nb = v.getUint32(ctts.debut + 8 + 8 * i);
        const dec = vc === 1 ? v.getInt32(ctts.debut + 12 + 8 * i) : v.getUint32(ctts.debut + 12 + 8 * i);
        for (let j = 0; j < nb && k < pts.length; j++) pts[k++] += dec;
      }
    }
    if (!pts.length) return null;
    pts.sort((a, b) => a - b);
    const p0 = pts[0];
    return pts.map((x) => (x - p0) / echelle);
  }
  return null;
}

/** Vrai si les écarts entre images varient de plus de 2 % : cadence variable */
export function cadenceVariable(instants: number[]): boolean {
  let min = Infinity, max = 0;
  for (let i = 1; i < instants.length; i++) {
    const d = instants[i] - instants[i - 1];
    if (d <= 0) continue;
    min = Math.min(min, d);
    max = Math.max(max, d);
  }
  return Number.isFinite(min) && max > min * 1.02;
}

/** Cadence moyenne (images/s) */
export const cadenceMoyenne = (instants: number[]) =>
  instants.length > 1 && instants[instants.length - 1] > 0 ? (instants.length - 1) / instants[instants.length - 1] : null;

/**
 * Lit les instants dans un fichier (Blob) sans le charger en entier : on parcourt les boîtes
 * de premier niveau et on ne lit que « moov ».
 */
export async function instantsVideo(f: Blob): Promise<number[] | null> {
  let p = 0;
  try {
    while (p + 8 <= f.size) {
      const h = new Uint8Array(await f.slice(p, p + 16).arrayBuffer());
      const v = new DataView(h.buffer);
      let taille = v.getUint32(0);
      const type = String.fromCharCode(h[4], h[5], h[6], h[7]);
      if (taille === 1) taille = Number(v.getBigUint64(8));
      else if (taille === 0) taille = f.size - p;
      if (taille < 8) return null;
      if (type === 'moov') {
        if (taille > 200e6) return null;
        return instantsDepuisMoov(new Uint8Array(await f.slice(p, p + taille).arrayBuffer()));
      }
      p += taille;
    }
  } catch {
    /* fichier non MP4 / MOV */
  }
  return null;
}
