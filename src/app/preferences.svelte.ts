/**
 * Préférences de l'utilisateur (Options, disposition des fenêtres, en-tête d'impression),
 * gardées dans le navigateur comme Regressi les garde dans Regressi.ini.
 */
import { DERIVEE_DEFAUT } from '../core/calc/derivee';
import type { ChiffresSignif } from '../core/modele/affichage';

export type Disposition = 'max' | 'cascade' | 'vert' | 'horiz' | 'manuelle';

export interface Preferences {
  disposition: Disposition;
  /** Part de la première fenêtre dans une mosaïque (0,2 à 0,8) */
  ratio: number;
  entete: string;
  sauvegardeAuto: boolean;
  deriveeDegre: number;
  deriveePoints: number;
  chiffresSignif: ChiffresSignif;
  incertitude: 'type' | '95';
  levenbergMarquardt: boolean;
}

const CLE = 'regressi-web-preferences';

export const PREFS_DEFAUT: Preferences = {
  disposition: 'max',
  ratio: 0.5,
  entete: '',
  sauvegardeAuto: true,
  deriveeDegre: 2,
  deriveePoints: 5,
  chiffresSignif: 'eduscol',
  incertitude: 'type',
  levenbergMarquardt: false,
};

function lire(): Preferences {
  try {
    const t = localStorage.getItem(CLE);
    if (t) return { ...PREFS_DEFAUT, ...JSON.parse(t) };
  } catch {
    /* stockage indisponible (navigation privée verrouillée) */
  }
  return { ...PREFS_DEFAUT };
}

class PreferencesState {
  p = $state<Preferences>(lire());

  constructor() {
    this.appliquer();
  }

  enregistrer(nouvelles: Partial<Preferences>) {
    this.p = { ...this.p, ...nouvelles };
    this.appliquer();
    try {
      localStorage.setItem(CLE, JSON.stringify(this.p));
    } catch {
      /* sans conséquence */
    }
  }

  /** Réglages globaux du calcul (DegreDerivee, NbrePointDerivee) */
  private appliquer() {
    DERIVEE_DEFAUT.degre = this.p.deriveeDegre;
    DERIVEE_DEFAUT.points = this.p.deriveePoints;
  }
}

export const prefs = new PreferencesState();

// ---------------------------------------------------------------------------
// Sauvegarde automatique (SauveEtatCourant → Regressi.rw3 du répertoire temporaire)

const CLE_SAUVEGARDE = 'regressi-web-sauvegarde';

export interface Sauvegarde {
  nom: string;
  date: string;
  octets: Uint8Array;
  /** Gardée automatiquement pendant le travail (reprise au rechargement) */
  session?: boolean;
  modifie?: boolean;
}

function versBase64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

function depuisBase64(t: string): Uint8Array {
  const s = atob(t);
  const b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
  return b;
}

export function sauvegarder(nom: string, octets: Uint8Array, modifie = true): boolean {
  try {
    localStorage.setItem(CLE_SAUVEGARDE, JSON.stringify({ nom, date: new Date().toISOString(), donnees: versBase64(octets), session: true, modifie }));
    return true;
  } catch {
    return false; // fichier trop gros pour le stockage du navigateur
  }
}

/** La sauvegarde reste récupérable (Edition > Récupération) mais n'est plus reprise au chargement */
export function oublierSauvegarde() {
  try {
    const t = localStorage.getItem(CLE_SAUVEGARDE);
    if (t) localStorage.setItem(CLE_SAUVEGARDE, JSON.stringify({ ...JSON.parse(t), session: false }));
  } catch {
    /* sans conséquence */
  }
}

export function lireSauvegarde(): Sauvegarde | null {
  try {
    const t = localStorage.getItem(CLE_SAUVEGARDE);
    if (!t) return null;
    const o = JSON.parse(t);
    return { nom: o.nom, date: o.date, octets: depuisBase64(o.donnees), session: !!o.session, modifie: !!o.modifie };
  } catch {
    return null;
  }
}
