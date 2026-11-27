/**
 * Code commun à la réception des rapports (Pages Function) et à l'envoi
 * quotidien (Worker planifié). Aucune dépendance Cloudflare : testable avec vitest.
 */

export interface PieceJointe {
  nom: string;
  type: string;
  /** contenu en base64 */
  contenu: string;
}

export interface Rapport {
  id: string;
  date: string; // ISO
  type: 'bug' | 'suggestion';
  message: string;
  email: string;
  version: string;
  navigateur: string;
  fichierOuvert: string;
  pieces: PieceJointe[];
}

/** Interface minimale de Workers KV utilisée ici. */
export interface KV {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
  list(opts: { prefix: string; cursor?: string }): Promise<{ keys: { name: string }[]; list_complete: boolean; cursor?: string }>;
}

export const PREFIXE = 'rapport:';
export const LIMITES = {
  message: 8000,
  email: 200,
  piece: 1_500_000, // octets par pièce jointe
  pieces: 3,
  parJourParIP: 20,
};

export const EXTENSIONS_PERMISES = ['.rw3', '.png', '.jpg', '.jpeg', '.txt', '.csv'];

export function nettoyer(s: unknown, max: number): string {
  return String(s ?? '').replace(/\u0000/g, '').slice(0, max).trim();
}

export function emailValide(e: string): boolean {
  return e === '' || /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(e);
}

export function enBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Taille réelle (octets) d'un contenu base64 */
export function tailleBase64(b64: string): number {
  return Math.floor((b64.length * 3) / 4) - (b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0);
}

// ---------------------------------------------------------------------------
// Récapitulatif quotidien
// ---------------------------------------------------------------------------

export interface MailResend {
  from: string;
  to: string[];
  subject: string;
  text: string;
  reply_to?: string;
  attachments: { filename: string; content: string }[];
}

const LIMITE_MAIL = 30_000_000; // Resend accepte 40 Mo ; marge pour l'encodage

function texteRapport(r: Rapport, n: number): string {
  const d = new Date(r.date);
  return [
    `#${n} — ${r.type === 'bug' ? 'BUG' : 'SUGGESTION'} — ${d.toLocaleString('fr-FR', { timeZone: 'Europe/Paris' })}`,
    r.email ? `Contact : ${r.email}` : 'Contact : (non renseigné)',
    `Version : ${r.version}   Fichier ouvert : ${r.fichierOuvert || '(aucun)'}`,
    `Navigateur : ${r.navigateur}`,
    '',
    r.message,
    '',
    r.pieces.length ? `Pièces jointes : ${r.pieces.map((p) => p.nom).join(', ')}` : '',
  ].join('\n');
}

function nomSur(s: string): string {
  return s.replace(/[^\w.\-]+/g, '_').slice(0, 80) || 'fichier';
}

/**
 * Construit un ou plusieurs mails (si les pièces jointes dépassent la taille
 * permise) contenant tous les rapports du jour.
 */
export function construireMails(rapports: Rapport[], from: string, to: string, jour: string): MailResend[] {
  const tries = [...rapports].sort((a, b) => a.date.localeCompare(b.date));
  const groupes: Rapport[][] = [];
  let courant: Rapport[] = [];
  let taille = 0;
  for (const r of tries) {
    const t = r.pieces.reduce((s, p) => s + tailleBase64(p.contenu), 0) + r.message.length;
    if (courant.length && taille + t > LIMITE_MAIL) {
      groupes.push(courant);
      courant = [];
      taille = 0;
    }
    courant.push(r);
    taille += t;
  }
  if (courant.length) groupes.push(courant);

  let numero = 0;
  return groupes.map((g, k) => {
    const nb = (t: Rapport['type']) => g.filter((r) => r.type === t).length;
    const partie = groupes.length > 1 ? ` (partie ${k + 1}/${groupes.length})` : '';
    const blocs: string[] = [];
    const attachments: MailResend['attachments'] = [];
    for (const r of g) {
      numero++;
      const txt = texteRapport(r, numero);
      blocs.push(txt);
      attachments.push({ filename: `rapport-${String(numero).padStart(2, '0')}-${r.type}.txt`, content: enBase64(new TextEncoder().encode(txt)) });
      r.pieces.forEach((p) => attachments.push({ filename: `rapport-${String(numero).padStart(2, '0')}-${nomSur(p.nom)}`, content: p.contenu }));
    }
    const contacts = [...new Set(g.map((r) => r.email).filter(Boolean))];
    return {
      from,
      to: [to],
      subject: `Pointage — ${g.length} rapport(s) du ${jour} : ${nb('bug')} bug(s), ${nb('suggestion')} suggestion(s)${partie}`,
      text: `Rapports reçus le ${jour}${partie}.\n\n` + blocs.join('\n\n' + '-'.repeat(60) + '\n\n'),
      reply_to: contacts.length === 1 ? contacts[0] : undefined,
      attachments,
    };
  });
}

/** Lit tous les rapports en attente dans KV. */
export async function lireRapports(kv: KV): Promise<{ cles: string[]; rapports: Rapport[] }> {
  const cles: string[] = [];
  let cursor: string | undefined;
  do {
    const r = await kv.list({ prefix: PREFIXE, cursor });
    cles.push(...r.keys.map((k) => k.name));
    cursor = r.list_complete ? undefined : r.cursor;
  } while (cursor);
  const rapports: Rapport[] = [];
  for (const c of cles) {
    const v = await kv.get(c);
    if (v) {
      try {
        rapports.push(JSON.parse(v));
      } catch {
        /* rapport illisible : ignoré */
      }
    }
  }
  return { cles, rapports };
}
