/**
 * Boîtes de dialogue de l'application (à la place de confirm() et prompt() du navigateur,
 * qui détonnent avec l'interface et que le navigateur peut proposer de bloquer).
 */

export interface Demande {
  texte: string;
  /** libellé du bouton de validation */
  ok: string;
  annuler: string;
  /** saisie de texte (prompt) : valeur initiale ; undefined = simple confirmation */
  saisie?: string;
  /** action destructrice : bouton de validation en rouge */
  danger: boolean;
  fin: (r: string | null) => void;
}

class Dialogues {
  courante = $state<Demande | null>(null);
  private file: Demande[] = [];

  private ouvrir(d: Omit<Demande, 'fin'>): Promise<string | null> {
    return new Promise((resoudre) => {
      const demande: Demande = {
        ...d,
        fin: (r) => {
          this.courante = this.file.shift() ?? null;
          resoudre(r);
        },
      };
      if (this.courante) this.file.push(demande);
      else this.courante = demande;
    });
  }

  /** Question oui / non ; vrai si validée */
  async confirmer(texte: string, options: { ok?: string; annuler?: string; danger?: boolean } = {}): Promise<boolean> {
    const r = await this.ouvrir({ texte, ok: options.ok ?? 'OK', annuler: options.annuler ?? 'Annuler', danger: options.danger ?? false });
    return r !== null;
  }

  /** Simple information, un seul bouton */
  async informer(texte: string, ok = "J'ai compris"): Promise<void> {
    await this.ouvrir({ texte, ok, annuler: '', danger: false });
  }

  /** Saisie d'un texte ; null si abandon */
  saisir(texte: string, valeur = ''): Promise<string | null> {
    return this.ouvrir({ texte, ok: 'OK', annuler: 'Annuler', saisie: valeur, danger: false });
  }
}

export const dialogues = new Dialogues();
export const confirmer = dialogues.confirmer.bind(dialogues);
export const saisir = dialogues.saisir.bind(dialogues);
export const informer = dialogues.informer.bind(dialogues);
