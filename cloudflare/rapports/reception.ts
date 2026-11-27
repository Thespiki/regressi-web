/**
 * Réception d'un rapport (bug ou suggestion) envoyé par le logiciel.
 * Utilisé par la Pages Function `functions/api/rapport.ts`.
 */
import { EXTENSIONS_PERMISES, LIMITES, PREFIXE, emailValide, enBase64, nettoyer, type KV, type Rapport } from './commun';

export interface EnvReception {
  RAPPORTS: KV;
}

/** CORS ouvert : la version bureau (Tauri) envoie aussi ses rapports ici. */
export const ENTETES_CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers': 'content-type',
};

const json = (status: number, corps: unknown) =>
  new Response(JSON.stringify(corps), { status, headers: { 'content-type': 'application/json; charset=utf-8', ...ENTETES_CORS } });

async function hash(s: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(d).slice(0, 8), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function recevoirRapport(request: Request, env: EnvReception): Promise<Response> {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return json(400, { erreur: 'Formulaire illisible' });
  }

  // Pot de miel anti-robots : champ caché qui doit rester vide.
  if (nettoyer(form.get('site'), 100) !== '') return json(200, { ok: true });

  const type = form.get('type') === 'suggestion' ? 'suggestion' : 'bug';
  const message = nettoyer(form.get('message'), LIMITES.message);
  const email = nettoyer(form.get('email'), LIMITES.email);
  if (message.length < 5) return json(400, { erreur: 'Message trop court' });
  if (!emailValide(email)) return json(400, { erreur: 'Adresse e-mail invalide' });

  // Limite d'envois par adresse IP et par jour (l'IP n'est pas conservée en clair).
  const ip = request.headers.get('cf-connecting-ip') ?? 'inconnue';
  const jour = new Date().toISOString().slice(0, 10);
  const cleIP = `ip:${await hash(ip + jour)}`;
  const compte = Number((await env.RAPPORTS.get(cleIP)) ?? '0');
  if (compte >= LIMITES.parJourParIP) return json(429, { erreur: "Trop d'envois aujourd'hui, réessayez demain" });
  await env.RAPPORTS.put(cleIP, String(compte + 1), { expirationTtl: 86400 });

  const pieces: Rapport['pieces'] = [];
  for (const v of form.getAll('pieces').slice(0, LIMITES.pieces)) {
    if (typeof v === 'string') continue;
    const f = v as File;
    const nom = nettoyer(f.name, 100);
    const ext = nom.toLowerCase().slice(nom.lastIndexOf('.'));
    if (!EXTENSIONS_PERMISES.includes(ext)) continue;
    if (f.size > LIMITES.piece) return json(413, { erreur: `Pièce jointe trop lourde : ${nom}` });
    pieces.push({ nom, type: f.type || 'application/octet-stream', contenu: enBase64(new Uint8Array(await f.arrayBuffer())) });
  }

  const date = new Date().toISOString();
  const id = `${date}:${crypto.randomUUID().slice(0, 8)}`;
  const rapport: Rapport = {
    id, date, type, message, email,
    version: nettoyer(form.get('version'), 50),
    navigateur: nettoyer(form.get('navigateur'), 300),
    fichierOuvert: nettoyer(form.get('fichier'), 200),
    pieces,
  };
  // Conservé 30 jours au plus si l'envoi quotidien échouait.
  await env.RAPPORTS.put(PREFIXE + id, JSON.stringify(rapport), { expirationTtl: 30 * 86400 });
  return json(200, { ok: true });
}
