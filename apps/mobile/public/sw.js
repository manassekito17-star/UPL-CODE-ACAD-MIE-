/*
 * Service worker de ZENORA DESIGN (version web installable).
 * - Pages : réseau d'abord (toujours la dernière version), cache si hors ligne.
 * - Fichiers statiques (code, polices, moteur graphique, icônes) : leurs noms
 *   changent à chaque version ; servis depuis le cache une fois téléchargés.
 * Aucun projet n'est envoyé : les projets restent dans le stockage du navigateur.
 */
const VERSION = 'zenora-v19';
const SHELL = ['/', '/installer/', '/manifest.json', '/icons/icon-192.png', '/icons/icon-512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

const isStatic = (url) => /^\/(_expo\/|assets\/|icons\/|canvaskit\.wasm|favicon\.ico)/.test(url.pathname);

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // Fonctions serveur (inscription, administration) : jamais en cache.
  if (url.pathname.startsWith('/api/')) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          if (response.ok) caches.open(VERSION).then((cache) => cache.put(url.pathname.startsWith('/installer') ? '/installer/' : '/', copy));
          return response;
        })
        .catch(() => caches.match(url.pathname.startsWith('/installer') ? '/installer/' : '/')),
    );
    return;
  }

  if (isStatic(url)) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            if (response.ok) {
              const copy = response.clone();
              caches.open(VERSION).then((cache) => cache.put(request, copy));
            }
            return response;
          }),
      ),
    );
  }
});
