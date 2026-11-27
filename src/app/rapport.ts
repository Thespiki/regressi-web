/**
 * Envoi des rapports de bug / suggestions vers /api/rapport.
 * Sans connexion, le rapport est gardé dans le navigateur (localStorage)
 * et renvoyé automatiquement au retour du réseau.
 */

export interface PieceClient {
  nom: string;
  type: string;
  octets: Uint8Array;
}

export interface RapportClient {
  type: 'bug' | 'suggestion';
  message: string;
  email: string;
  fichier: string;
  pieces: PieceClient[];
}

export const VERSION = '0.1.0';
const CLE_FILE = 'pointage.rapports-en-attente';
/** URL du service ; la version bureau peut pointer vers le site publié. */
export const URL_RAPPORT: string = (import.meta.env?.VITE_RAPPORT_URL as string | undefined) ?? 'api/rapport';
export const EMAIL_CONTACT = 'contactpointage@tmwebsites.fr';

export type Resultat = { etat: 'envoye' } | { etat: 'en-attente' } | { etat: 'indisponible' } | { etat: 'refuse'; erreur: string };

function enB64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}
function deB64(s: string): Uint8Array {
  const bin = atob(s);
  const b = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
  return b;
}

export function formulaire(r: RapportClient, navigateur = typeof navigator !== 'undefined' ? navigator.userAgent : ''): FormData {
  const f = new FormData();
  f.set('type', r.type);
  f.set('message', r.message);
  f.set('email', r.email);
  f.set('fichier', r.fichier);
  f.set('version', VERSION);
  f.set('navigateur', navigateur);
  f.set('site', ''); // pot de miel
  for (const p of r.pieces) f.append('pieces', new Blob([p.octets as BlobPart], { type: p.type }), p.nom);
  return f;
}

async function poster(r: RapportClient, fetcher: typeof fetch): Promise<Resultat> {
  let rep: Response;
  try {
    rep = await fetcher(URL_RAPPORT, { method: 'POST', body: formulaire(r) });
  } catch {
    return { etat: 'en-attente' }; // pas de réseau
  }
  if (rep.ok) return { etat: 'envoye' };
  // Service absent (version locale, développement…)
  if (rep.status === 404 || rep.status === 405) return { etat: 'indisponible' };
  if (rep.status >= 500) return { etat: 'en-attente' };
  let erreur = `Erreur ${rep.status}`;
  try {
    erreur = ((await rep.json()) as { erreur?: string }).erreur ?? erreur;
  } catch {
    /* corps non JSON */
  }
  return { etat: 'refuse', erreur };
}

interface Stockage {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

type RapportStocke = Omit<RapportClient, 'pieces'> & { pieces: { nom: string; type: string; b64: string }[] };

export function fileAttente(st: Stockage = localStorage): RapportClient[] {
  try {
    const l = JSON.parse(st.getItem(CLE_FILE) ?? '[]') as RapportStocke[];
    return l.map((r) => ({ ...r, pieces: r.pieces.map((p) => ({ nom: p.nom, type: p.type, octets: deB64(p.b64) })) }));
  } catch {
    return [];
  }
}

function ecrireFile(l: RapportClient[], st: Stockage) {
  if (l.length === 0) return st.removeItem(CLE_FILE);
  const s: RapportStocke[] = l.map((r) => ({ ...r, pieces: r.pieces.map((p) => ({ nom: p.nom, type: p.type, b64: enB64(p.octets) })) }));
  try {
    st.setItem(CLE_FILE, JSON.stringify(s));
  } catch {
    // Quota dépassé : on garde le texte, sans les pièces jointes.
    st.setItem(CLE_FILE, JSON.stringify(s.map((r) => ({ ...r, pieces: [] }))));
  }
}

export async function envoyerRapport(r: RapportClient, fetcher: typeof fetch = fetch, st: Stockage = localStorage): Promise<Resultat> {
  const res = await poster(r, fetcher);
  if (res.etat === 'en-attente') ecrireFile([...fileAttente(st), r], st);
  return res;
}

/** Renvoie les rapports en attente ; retourne le nombre envoyé. */
export async function viderFile(fetcher: typeof fetch = fetch, st: Stockage = localStorage): Promise<number> {
  const l = fileAttente(st);
  if (l.length === 0) return 0;
  const reste: RapportClient[] = [];
  let n = 0;
  for (const r of l) {
    const res = await poster(r, fetcher);
    if (res.etat === 'envoye') n++;
    else if (res.etat === 'en-attente') reste.push(r);
    // refusé ou service absent : abandonné (sinon il resterait bloqué indéfiniment)
  }
  ecrireFile(reste, st);
  return n;
}

/** Lien mailto de secours (sans pièces jointes) quand le service n'existe pas. */
export function lienMail(r: RapportClient): string {
  const sujet = `[Pointage] ${r.type === 'bug' ? 'Bug' : 'Suggestion'}${r.fichier ? ' — ' + r.fichier : ''}`;
  const corps = `${r.message}\n\n---\nVersion ${VERSION}\n${typeof navigator !== 'undefined' ? navigator.userAgent : ''}`;
  return `mailto:${EMAIL_CONTACT}?subject=${encodeURIComponent(sujet)}&body=${encodeURIComponent(corps)}`;
}
