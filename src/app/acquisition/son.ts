/**
 * Acquisition du son (WaveForm de Regressi) : microphone par Web Audio, ou fichier audio
 * (.wav, .mp3…) décodé par le navigateur. Échantillons entre -1 et 1.
 */

export interface Son {
  frequence: number;
  echantillons: Float32Array;
}

/** Réduit la fréquence d'échantillonnage en gardant un échantillon sur k */
export function reechantillonner(s: Son, frequenceCible: number): Son {
  const k = Math.max(1, Math.round(s.frequence / frequenceCible));
  if (k === 1) return s;
  const n = Math.floor(s.echantillons.length / k);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = s.echantillons[i * k];
  return { frequence: s.frequence / k, echantillons: out };
}

/** Premier indice où |s| dépasse le seuil, en gardant une part de pré-déclenchement */
export function declenchement(x: Float32Array, seuil: number, avant: number): number {
  for (let i = 0; i < x.length; i++) if (Math.abs(x[i]) >= seuil) return Math.max(0, i - avant);
  return -1;
}

/** Fréquence d'échantillonnage d'un fichier WAV (bloc « fmt »), sinon 0 */
export function frequenceWav(octets: ArrayBuffer): number {
  const dv = new DataView(octets);
  const txt = (o: number) => String.fromCharCode(dv.getUint8(o), dv.getUint8(o + 1), dv.getUint8(o + 2), dv.getUint8(o + 3));
  if (octets.byteLength < 36 || txt(0) !== 'RIFF' || txt(8) !== 'WAVE') return 0;
  let o = 12;
  while (o + 8 <= octets.byteLength) {
    const taille = dv.getUint32(o + 4, true);
    if (txt(o) === 'fmt ' && o + 16 <= octets.byteLength) return dv.getUint32(o + 12, true);
    o += 8 + taille + (taille & 1);
  }
  return 0;
}

export async function decoderFichierAudio(f: File): Promise<Son> {
  const octets = await f.arrayBuffer();
  // décodage à la fréquence du fichier (sinon le navigateur rééchantillonne à celle de la carte son)
  const fe = frequenceWav(octets);
  let ctx: AudioContext;
  try {
    ctx = fe ? new AudioContext({ sampleRate: fe }) : new AudioContext();
  } catch {
    ctx = new AudioContext();
  }
  try {
    const b = await ctx.decodeAudioData(octets);
    return { frequence: b.sampleRate, echantillons: b.getChannelData(0).slice() };
  } finally {
    ctx.close();
  }
}

export interface OptionsEnregistrement {
  duree: number;
  /** seuil de déclenchement (0 : immédiat) */
  seuil: number;
  /** part de la durée gardée avant le déclenchement */
  preDeclenchement: number;
  surNiveau?: (niveau: number) => void;
  /** signal d'arrêt (bouton Annuler) */
  arret?: AbortSignal;
}

/** Enregistre au microphone ; résout quand la durée demandée a été acquise après déclenchement. */
export async function enregistrerMicro(o: OptionsEnregistrement): Promise<Son> {
  const flux = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  });
  const ctx = new AudioContext();
  try {
    const source = ctx.createMediaStreamSource(flux);
    const fe = ctx.sampleRate;
    const nVoulu = Math.round(o.duree * fe);
    const nAvant = Math.round(nVoulu * (o.seuil > 0 ? o.preDeclenchement : 0));
    // ScriptProcessor : disponible partout, suffisant pour quelques secondes de son
    const proc = ctx.createScriptProcessor(4096, 1, 1);
    const blocs: Float32Array[] = [];
    let total = 0;
    let debut = o.seuil > 0 ? -1 : 0;
    const resultat = new Promise<Float32Array>((resoudre, rejeter) => {
      o.arret?.addEventListener('abort', () => rejeter(new DOMException('Acquisition annulée', 'AbortError')));
      proc.onaudioprocess = (e) => {
        const x = e.inputBuffer.getChannelData(0).slice();
        let niveau = 0;
        for (const v of x) niveau = Math.max(niveau, Math.abs(v));
        o.surNiveau?.(niveau);
        blocs.push(x);
        total += x.length;
        if (debut < 0) {
          // déclenchement : position dans le flux complet
          const k = declenchement(x, o.seuil, 0);
          if (k >= 0) debut = Math.max(0, total - x.length + k - nAvant);
          else {
            // ne garder que de quoi assurer le pré-déclenchement
            while (blocs.length > 1 && total - blocs[0].length >= nAvant + 4096) {
              total -= blocs[0].length;
              blocs.shift();
            }
            return;
          }
        }
        if (total - debut >= nVoulu) {
          const tout = new Float32Array(total);
          let p = 0;
          for (const b of blocs) {
            tout.set(b, p);
            p += b.length;
          }
          resoudre(tout.slice(debut, debut + nVoulu));
        }
      };
    });
    source.connect(proc);
    proc.connect(ctx.destination);
    const x = await resultat;
    proc.disconnect();
    source.disconnect();
    return { frequence: fe, echantillons: x };
  } finally {
    flux.getTracks().forEach((t) => t.stop());
    ctx.close();
  }
}
