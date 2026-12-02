/**
 * Ancienne adresse (pointage.tmwebsites.fr) : les pages renvoient vers regressi.tmwebsites.fr.
 * L'API (/api/…) reste servie sur les deux adresses, pour les pages déjà ouvertes.
 */
const ANCIEN = 'pointage.tmwebsites.fr';
const NOUVEAU = 'regressi.tmwebsites.fr';

export const onRequest = async (ctx: { request: Request; next: () => Promise<Response> }) => {
  const url = new URL(ctx.request.url);
  const methode = ctx.request.method;
  if (url.hostname === ANCIEN && (methode === 'GET' || methode === 'HEAD') && !url.pathname.startsWith('/api/')) {
    url.hostname = NOUVEAU;
    return Response.redirect(url.toString(), 302);
  }
  return ctx.next();
};
