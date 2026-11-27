/**
 * Worker Cloudflare planifié : chaque jour, envoie un seul mail contenant tous
 * les rapports reçus (texte + pièces jointes), puis les supprime.
 * S'il n'y a aucun rapport, aucun mail n'est envoyé.
 */
import { construireMails, lireRapports, type KV, type MailResend } from '../rapports/commun';

export interface Env {
  RAPPORTS: KV;
  RESEND_API_KEY: string;
  MAIL_DE: string; // ex. "Pointage <rapports@pointage.tmwebsites.fr>"
  MAIL_A: string; // contactpointage@tmwebsites.fr
}

async function envoyer(mail: MailResend, cle: string): Promise<void> {
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${cle}`, 'content-type': 'application/json' },
    body: JSON.stringify(mail),
  });
  if (!r.ok) throw new Error(`Resend ${r.status} : ${await r.text()}`);
}

export async function envoyerRecapitulatif(env: Env, maintenant = new Date()): Promise<number> {
  const { cles, rapports } = await lireRapports(env.RAPPORTS);
  if (rapports.length === 0) return 0;
  const jour = maintenant.toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' });
  const mails = construireMails(rapports, env.MAIL_DE, env.MAIL_A, jour);
  for (const m of mails) await envoyer(m, env.RESEND_API_KEY);
  // Suppression seulement après envoi réussi : en cas d'échec, tout repart le lendemain.
  for (const c of cles) await env.RAPPORTS.delete(c);
  return rapports.length;
}

export default {
  async scheduled(_event: unknown, env: Env, ctx: { waitUntil(p: Promise<unknown>): void }) {
    ctx.waitUntil(envoyerRecapitulatif(env));
  },
  // Déclenchement manuel protégé (test) : GET /envoyer?cle=<RESEND_API_KEY>
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/envoyer' && url.searchParams.get('cle') === env.RESEND_API_KEY) {
      const n = await envoyerRecapitulatif(env);
      return new Response(`${n} rapport(s) envoyé(s)`);
    }
    return new Response('Pointage — envoi quotidien des rapports', { status: 200 });
  },
};
