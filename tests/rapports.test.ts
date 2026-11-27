import { describe, expect, it, vi } from 'vitest';
import { recevoirRapport } from '../cloudflare/rapports/reception';
import { construireMails, PREFIXE, type KV, type Rapport } from '../cloudflare/rapports/commun';
import { envoyerRecapitulatif } from '../cloudflare/rapports-quotidiens/index';
import { envoyerRapport, fileAttente, formulaire, viderFile, type RapportClient } from '../src/app/rapport';

class KVMemoire implements KV {
  m = new Map<string, string>();
  async get(k: string) {
    return this.m.get(k) ?? null;
  }
  async put(k: string, v: string) {
    this.m.set(k, v);
  }
  async delete(k: string) {
    this.m.delete(k);
  }
  async list({ prefix }: { prefix: string }) {
    return { keys: [...this.m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true };
  }
}

class StockageMemoire {
  m = new Map<string, string>();
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, v);
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
}

const rapportClient = (msg = 'Le graphe ne s\'affiche pas'): RapportClient => ({
  type: 'bug',
  message: msg,
  email: 'prof@example.org',
  fichier: 'essai.rw3',
  pieces: [{ nom: 'essai.rw3', type: 'application/octet-stream', octets: new Uint8Array([69, 86, 65, 128, 255]) }],
});

const requete = (f: FormData, ip = '1.2.3.4') => new Request('https://x/api/rapport', { method: 'POST', body: f, headers: { 'cf-connecting-ip': ip } });

describe('réception des rapports', () => {
  it('stocke un rapport valide avec sa pièce jointe', async () => {
    const kv = new KVMemoire();
    const rep = await recevoirRapport(requete(formulaire(rapportClient(), 'Firefox')), { RAPPORTS: kv });
    expect(rep.status).toBe(200);
    const cles = [...kv.m.keys()].filter((k) => k.startsWith(PREFIXE));
    expect(cles).toHaveLength(1);
    const r = JSON.parse(kv.m.get(cles[0])!) as Rapport;
    expect(r.type).toBe('bug');
    expect(r.navigateur).toBe('Firefox');
    expect(r.pieces[0].nom).toBe('essai.rw3');
    expect(Buffer.from(r.pieces[0].contenu, 'base64')).toEqual(Buffer.from([69, 86, 65, 128, 255]));
  });

  it('refuse message vide, e-mail invalide, ignore les extensions interdites', async () => {
    const kv = new KVMemoire();
    expect((await recevoirRapport(requete(formulaire(rapportClient('abc'))), { RAPPORTS: kv })).status).toBe(400);
    const r = rapportClient();
    r.email = 'pas une adresse';
    expect((await recevoirRapport(requete(formulaire(r)), { RAPPORTS: kv })).status).toBe(400);
    const r2 = rapportClient();
    r2.pieces = [{ nom: 'virus.exe', type: 'x', octets: new Uint8Array(3) }];
    await recevoirRapport(requete(formulaire(r2)), { RAPPORTS: kv });
    const stocke = [...kv.m.entries()].find(([k]) => k.startsWith(PREFIXE))!;
    expect(JSON.parse(stocke[1]).pieces).toHaveLength(0);
  });

  it('pot de miel et limite par IP', async () => {
    const kv = new KVMemoire();
    const f = formulaire(rapportClient());
    f.set('site', 'spam');
    await recevoirRapport(requete(f), { RAPPORTS: kv });
    expect(kv.m.size).toBe(0);
    let dernier = 0;
    for (let i = 0; i < 21; i++) dernier = (await recevoirRapport(requete(formulaire(rapportClient()), '9.9.9.9'), { RAPPORTS: kv })).status;
    expect(dernier).toBe(429);
  });
});

describe('récapitulatif quotidien', () => {
  const rap = (i: number, type: Rapport['type'], taille = 10): Rapport => ({
    id: String(i),
    date: `2026-11-27T1${i}:00:00.000Z`,
    type,
    message: `message ${i}`,
    email: i === 1 ? 'a@b.fr' : '',
    version: '0.1.0',
    navigateur: 'test',
    fichierOuvert: '',
    pieces: [{ nom: `f${i}.rw3`, type: 'x', contenu: 'A'.repeat(taille) }],
  });

  it('un seul mail avec toutes les pièces jointes', () => {
    const mails = construireMails([rap(2, 'suggestion'), rap(1, 'bug')], 'de@x', 'a@y', '27/11/2026');
    expect(mails).toHaveLength(1);
    expect(mails[0].subject).toContain('2 rapport(s)');
    expect(mails[0].subject).toContain('1 bug(s), 1 suggestion(s)');
    expect(mails[0].text.indexOf('message 1')).toBeLessThan(mails[0].text.indexOf('message 2'));
    expect(mails[0].attachments.map((a) => a.filename)).toEqual(['rapport-01-bug.txt', 'rapport-01-f1.rw3', 'rapport-02-suggestion.txt', 'rapport-02-f2.rw3']);
    expect(mails[0].reply_to).toBe('a@b.fr');
  });

  it('découpe si les pièces jointes sont trop lourdes', () => {
    const mails = construireMails([rap(1, 'bug', 24_000_000), rap(2, 'bug', 24_000_000)], 'de@x', 'a@y', 'j');
    expect(mails).toHaveLength(2);
    expect(mails[1].subject).toContain('partie 2/2');
  });

  it('envoie via Resend puis vide la file ; rien si vide', async () => {
    const kv = new KVMemoire();
    await kv.put(PREFIXE + 'a', JSON.stringify(rap(1, 'bug')));
    await kv.put('ip:xx', '3');
    const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const env = { RAPPORTS: kv, RESEND_API_KEY: 'k', MAIL_DE: 'de@x', MAIL_A: 'contactpointage@tmwebsites.fr' };
    expect(await envoyerRecapitulatif(env)).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const corps = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(corps.to).toEqual(['contactpointage@tmwebsites.fr']);
    expect([...kv.m.keys()]).toEqual(['ip:xx']);
    expect(await envoyerRecapitulatif(env)).toBe(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it("garde les rapports si l'envoi échoue", async () => {
    const kv = new KVMemoire();
    await kv.put(PREFIXE + 'a', JSON.stringify(rap(1, 'bug')));
    vi.stubGlobal('fetch', async () => new Response('quota', { status: 429 }));
    await expect(envoyerRecapitulatif({ RAPPORTS: kv, RESEND_API_KEY: 'k', MAIL_DE: 'd', MAIL_A: 'a' })).rejects.toThrow();
    expect(kv.m.size).toBe(1);
    vi.unstubAllGlobals();
  });
});

describe('client : file hors ligne', () => {
  it('garde le rapport sans réseau puis le renvoie', async () => {
    const st = new StockageMemoire();
    const horsLigne = (async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    expect((await envoyerRapport(rapportClient(), horsLigne, st)).etat).toBe('en-attente');
    const file = fileAttente(st);
    expect(file).toHaveLength(1);
    expect([...file[0].pieces[0].octets]).toEqual([69, 86, 65, 128, 255]);

    const kv = new KVMemoire();
    const enLigne = (async (_u: string, init: RequestInit) => recevoirRapport(requete(init.body as FormData), { RAPPORTS: kv })) as unknown as typeof fetch;
    expect(await viderFile(enLigne, st)).toBe(1);
    expect(fileAttente(st)).toHaveLength(0);
    expect([...kv.m.keys()].some((k) => k.startsWith(PREFIXE))).toBe(true);
  });

  it('service absent → indisponible (pas de mise en file)', async () => {
    const st = new StockageMemoire();
    const absent = (async () => new Response('', { status: 404 })) as unknown as typeof fetch;
    expect((await envoyerRapport(rapportClient(), absent, st)).etat).toBe('indisponible');
    expect(fileAttente(st)).toHaveLength(0);
  });
});
