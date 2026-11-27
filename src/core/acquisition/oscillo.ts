/**
 * Oscilloscope Arduino (arduinoOscillo.pas, programme oscillo.ino) : réception des lignes
 * « t_µs,v1[,v2] » et conversion des valeurs du CAN en grandeurs physiques.
 */
import { newDoc, newGrandeur, newPage } from '../model';
import { Workspace } from '../calc/workspace';

/** Fréquences d'échantillonnage proposées (FechList) */
export const FREQUENCES_OSCILLO = ['100 kHz', '50 kHz', '20 kHz', '10 kHz', '5 kHz', '2 kHz', '1 kHz', '500 Hz', '200 Hz', '100 Hz', '50 Hz', '20 Hz'];
export const SYNCHRO_OSCILLO = ['Relaxé', 'Seuil montant', 'Seuil descendant'];
/** MaxResol : 8, 10, 12, 14 bits */
export const RESOLUTIONS = [255, 1023, 4095, 16383];
export const POINTS_OSCILLO = [300, 256, 512, 1024, 2048];

/** valeurPeriode : période d'échantillonnage en µs */
export function periodeMicro(frequence: string): number {
  const n = Number(frequence.replace(/[^0-9]/g, ''));
  const f = /k/i.test(frequence) ? n * 1000 : n;
  return Math.round(1e6 / f);
}

/** Lignes reçues pendant une acquisition (VoieSerieTriggerData) */
export class ReceptionOscillo {
  t: number[] = [];
  voies: number[][];
  constructor(readonly nVoies: number, readonly nPoints: number) {
    this.voies = Array.from({ length: nVoies }, () => []);
  }
  get n() {
    return this.t.length;
  }
  get complete() {
    return this.t.length >= this.nPoints;
  }
  /** Ajoute une ligne ; les lignes qui n'ont pas nVoies+1 nombres (« seuil franchi »…) sont ignorées */
  ajouter(ligne: string): boolean {
    if (this.complete) return false;
    const v = ligne.split(',').map((s) => Number(s.trim()));
    if (v.length !== this.nVoies + 1 || v.some((x) => !Number.isFinite(x))) return false;
    this.t.push(v[0]);
    for (let k = 0; k < this.nVoies; k++) this.voies[k].push(v[k + 1]);
    return true;
  }
}

/**
 * Conversion des valeurs brutes (Parser.V := valeur) : l'expression utilise V, par exemple
 * « 5*V/1023 ». Expression vide : valeurs brutes. Lève une erreur si l'expression est incorrecte.
 */
export function convertir(expression: string, brutes: ArrayLike<number>): Float64Array {
  const n = brutes.length;
  if (!expression.trim()) return Float64Array.from(brutes);
  const doc = newDoc();
  doc.variables = [newGrandeur('V')];
  const p = newPage(1, n);
  p.valeurs[0].set(Array.from(brutes));
  doc.pages = [p];
  doc.memoGrandeurs = [`conversionOscillo=${expression.replace(/,/g, '.')}`];
  const ws = new Workspace(doc);
  if (ws.erreurs.length) throw new Error(`Conversion « ${expression} » : ${ws.erreurs[0].message}`);
  const g = ws.byName('conversionOscillo');
  const c = g && ws.pages[0].vars.get(g.id);
  if (!c) throw new Error(`Conversion « ${expression} » incorrecte`);
  return Float64Array.from(c.subarray(0, n));
}
