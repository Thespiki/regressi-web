/**
 * Liaison série (Web Serial, Chrome/Edge) avec une carte Arduino ou micro:bit, selon le
 * protocole des programmes fournis avec Regressi : lignes de valeurs séparées par des
 * virgules ; commandes « Start » / « Stop » (acquisition lente), « ? » (point par point).
 */

export const VITESSES = [9600, 19200, 38400, 57600, 115200];

export function serieDisponible(): boolean {
  return typeof navigator !== 'undefined' && 'serial' in navigator;
}

/** Valeurs numériques d'une ligne reçue (« 2.51,23.4 », « 2.51;23.4 », « 2.51 23.4 ») */
export function valeursLigne(ligne: string): number[] {
  return ligne
    .trim()
    .split(/[,;\t ]+/)
    .filter((s) => s !== '')
    .map((s) => Number(s))
    .filter((v) => Number.isFinite(v));
}

export class LiaisonSerie {
  private port: any = null;
  private lecteur: ReadableStreamDefaultReader<string> | null = null;
  private fermeture: Promise<void> | null = null;
  ouverte = false;

  async ouvrir(vitesse: number) {
    const serial = (navigator as any).serial;
    this.port = await serial.requestPort();
    await this.port.open({ baudRate: vitesse });
    this.ouverte = true;
  }

  async ecrire(texte: string) {
    if (!this.port?.writable) return;
    const w = this.port.writable.getWriter();
    try {
      await w.write(new TextEncoder().encode(texte));
    } finally {
      w.releaseLock();
    }
  }

  /** Lit les lignes jusqu'à la fermeture ; chaque ligne complète est transmise. */
  lire(surLigne: (ligne: string) => void, surErreur: (e: Error) => void) {
    if (!this.port?.readable) return;
    const flux = this.port.readable.pipeThrough(new TextDecoderStream());
    this.lecteur = flux.getReader();
    const lecteur = this.lecteur!;
    this.fermeture = (async () => {
      let reste = '';
      try {
        for (;;) {
          const { value, done } = await lecteur.read();
          if (done) break;
          reste += value;
          let k: number;
          while ((k = reste.search(/\r?\n/)) >= 0) {
            const ligne = reste.slice(0, k);
            reste = reste.slice(k + (reste[k] === '\r' ? 2 : 1));
            if (ligne.trim()) surLigne(ligne);
          }
        }
      } catch (e) {
        if (this.ouverte) surErreur(e as Error);
      } finally {
        lecteur.releaseLock();
      }
    })();
  }

  async fermer() {
    this.ouverte = false;
    try {
      await this.lecteur?.cancel();
      await this.fermeture;
      await this.port?.close();
    } catch {
      /* port déjà fermé ou débranché */
    }
    this.port = null;
    this.lecteur = null;
  }
}
