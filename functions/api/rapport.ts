/**
 * Cloudflare Pages Function : POST /api/rapport
 * Reçoit un rapport de bug ou une suggestion et le met en attente pour
 * le récapitulatif quotidien (voir cloudflare/rapports-quotidiens).
 */
import { ENTETES_CORS, recevoirRapport, type EnvReception } from '../../cloudflare/rapports/reception';

export const onRequestPost = async (ctx: { request: Request; env: EnvReception }) => recevoirRapport(ctx.request, ctx.env);
export const onRequestOptions = async () => new Response(null, { status: 204, headers: ENTETES_CORS });
