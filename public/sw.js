/*
 * Service worker : permet d'utiliser le logiciel sans connexion après une
 * première visite (salle de TP sans réseau, ECE…).
 * - pages HTML : réseau d'abord (pour recevoir les mises à jour), cache sinon ;
 * - fichiers de l'application (noms avec empreinte) : cache d'abord.
 */
const CACHE = 'regressi-__VERSION__'; // remplacé à chaque construction
const ESSENTIELS = ['./', './index.html', './manifest.webmanifest', './icone.svg'];

// Dès la première visite : la page et tous les fichiers qu'elle référence.
async function precharger() {
  const c = await caches.open(CACHE);
  await c.addAll(ESSENTIELS);
  const html = await (await c.match('./index.html')).text();
  const fichiers = [...html.matchAll(/(?:src|href)="\.?\/?(assets\/[^"]+)"/g)].map((m) => './' + m[1]);
  await c.addAll(fichiers);
}

self.addEventListener('install', (e) => {
  e.waitUntil(precharger().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((cles) => Promise.all(cles.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin || url.pathname.includes('/api/')) return;

  if (req.mode === 'navigate') {
    // la page de l'application (racine) est rangée sous index.html ; les autres pages
    // (aide, documentations) sous leur propre adresse
    const racine = new URL('./', self.location.href).pathname;
    const app = url.pathname === racine || url.pathname === racine + 'index.html';
    const cle = app ? './index.html' : req;
    e.respondWith(
      fetch(req)
        .then((rep) => {
          if (rep.ok) {
            const copie = rep.clone();
            caches.open(CACHE).then((c) => c.put(cle, copie));
          }
          return rep;
        })
        .catch(() => caches.match(cle, { ignoreVary: true })),
    );
    return;
  }

  e.respondWith(
    caches.match(req, { ignoreVary: true }).then(
      (enCache) =>
        enCache ||
        fetch(req).then((rep) => {
          if (rep.ok) {
            const copie = rep.clone();
            caches.open(CACHE).then((c) => c.put(req, copie));
          }
          return rep;
        }),
    ),
  );
});
