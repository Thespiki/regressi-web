import { describe, expect, it } from 'vitest';
import { onRequest } from '../functions/_middleware';

const suite = async () => new Response('page');
const appel = (url: string, method = 'GET') => onRequest({ request: new Request(url, { method }), next: suite });

describe('Redirection pointage → regressi', () => {
  it("renvoie les pages de l'ancienne adresse vers la nouvelle, chemin et paramètres compris", async () => {
    const r = await appel('https://pointage.tmwebsites.fr/aide/index.html?fichier=x.rw3');
    expect(r.status).toBe(302);
    expect(r.headers.get('Location')).toBe('https://regressi.tmwebsites.fr/aide/index.html?fichier=x.rw3');
  });
  it("laisse passer l'API et les POST", async () => {
    expect(await (await appel('https://pointage.tmwebsites.fr/api/rapport', 'POST')).text()).toBe('page');
    expect(await (await appel('https://pointage.tmwebsites.fr/api/rapport')).text()).toBe('page');
  });
  it('ne touche pas à la nouvelle adresse', async () => {
    expect((await appel('https://regressi.tmwebsites.fr/')).status).toBe(200);
  });
});
