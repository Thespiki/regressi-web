/** État de la fenêtre « Graphe Euler » (conservé quand on change de fenêtre). */
import { app } from './state.svelte';
import { Euler, NBRE_PAS_DEFAUT, NBRE_PAS_MAX, NBRE_PAS_MIN, type ResultatEuler } from '../core/euler/euler';
import { makeSection } from '../core/rw3/sections';
import { setWindowSection } from '../core/rw3/document';
import type { RegressiDoc } from '../core/model';

class EtatEuler {
  texte = $state('');
  nbrePas = $state(NBRE_PAS_DEFAUT);
  axeX = $state('');
  axeY = $state('');
  euler = $state.raw<Euler | null>(null);
  resultat = $state.raw<ResultatEuler | null>(null);
  /** calcul précédent (tracé bleu pâle) et ses paramètres */
  precedent = $state.raw<{ x: Float64Array; y: Float64Array; params: string; nbre: string } | null>(null);
  afficherPrecedent = $state(true);
  version = $state(0);
  private docVu: RegressiDoc | null = null;
  private texteCompile: string | null = null;
  /** paramètres du dernier calcul (affichés ensuite comme « valeur précédente ») */
  private paramsResultat = '';

  /** Ouverture d'un fichier : configuration lue dans la section EULER */
  synchroniser() {
    const doc = app.doc, ws = app.ws;
    if (!doc || !ws || this.docVu === doc) return;
    this.docVu = doc;
    const s = doc.fenetres.find((f) => f.name.startsWith('EULER'));
    const sub = (n: string) => s?.subs.find((x) => x.name.includes(n))?.lines ?? [];
    const vars = ws.variables;
    const existe = (n: string | undefined) => !!n && vars.some((g) => g.nom === n);
    const x = sub('X')[0]?.trim();
    const y = sub('Y')[0]?.trim();
    this.axeX = existe(x) ? x! : (vars[0]?.nom ?? '');
    this.axeY = existe(y) ? y! : (vars[1]?.nom ?? '');
    const modele = sub('MODELE');
    this.texte = modele.length ? modele.join('\n') : '';
    this.completerTexte();
    this.nbrePas = NBRE_PAS_DEFAUT;
    this.euler = null;
    this.resultat = null;
    this.precedent = null;
    this.texteCompile = null;
    this.version++;
  }

  /** Comme Regressi, les lignes t[i]= et y[i]= sont proposées si elles manquent. */
  completerTexte() {
    const ws = app.ws;
    if (!ws) return;
    const t = ws.variables[0]?.nom ?? 't';
    const lignes = this.texte.split(/\r?\n/).filter((l, k, a) => l.trim() !== '' || k < a.length - 1);
    const debut = (n: string) => lignes.some((l) => l.replace(/\s/g, '').startsWith(n + '[i]='));
    if (!debut(t)) lignes.push(`${t}[i]=${t}[i-1]+Δ${t}`);
    if (this.axeY && this.axeY !== t && !debut(this.axeY)) lignes.push(`${this.axeY}[i]=${this.axeY}[i-1]`);
    this.texte = lignes.filter((l) => l.trim() !== '').join('\n');
  }

  /** Compile si le texte a changé, puis calcule. */
  calculer(garderPrecedent = true) {
    const ws = app.ws;
    if (!ws) return;
    let e = this.euler;
    if (!e || e.ws !== ws || this.texteCompile !== this.texte) {
      const anciennes = new Map((e?.params ?? []).map((p) => [p.nom, p.valeur]));
      e = new Euler(ws);
      e.compiler(this.texte.split(/\r?\n/), anciennes, app.page);
      this.euler = e;
      this.texteCompile = this.texte;
      this.sauver();
      if (!e.definie) {
        this.resultat = null;
        this.version++;
        return;
      }
    }
    if (garderPrecedent) this.memoriserPrecedent();
    this.resultat = e.calculer(app.page, this.nbrePas);
    this.paramsResultat = e.params.map((p) => `${p.nom}=${p.valeur.toPrecision(4).replace('.', ',')}`).join(' ; ');
    this.version++;
  }

  private memoriserPrecedent() {
    const r = this.resultat, e = this.euler;
    if (!r || !e || r.erreur) return;
    const kx = e.modeles.findIndex((m) => m.y.nom === this.axeX);
    const ky = e.modeles.findIndex((m) => m.y.nom === this.axeY);
    if (kx < 0 || ky < 0) return;
    this.precedent = {
      x: r.valeurs[kx].slice(),
      y: r.valeurs[ky].slice(),
      params: this.paramsResultat,
      nbre: 'N=' + r.nbrePas,
    };
  }

  changerNbrePas(n: number) {
    this.nbrePas = Math.max(NBRE_PAS_MIN, Math.min(NBRE_PAS_MAX, n));
    if (this.euler?.definie) this.calculer();
  }

  /** Configuration écrite dans le fichier (section EULER), comme ecritConfig */
  sauver() {
    const doc = app.doc;
    if (!doc) return;
    const subs = [makeSection('&', 'X', [this.axeX]), makeSection('&', 'Y', [this.axeY])];
    if (this.euler?.definie) subs.push(makeSection('&', 'MODELE', this.texte.split(/\r?\n/)));
    setWindowSection(doc, makeSection('£', 'EULER', [], subs));
  }
}

export const etatEuler = new EtatEuler();
