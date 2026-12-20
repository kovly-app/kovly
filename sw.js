/* Kovly service worker — fonctionne hors-ligne. Incrémentez VERSION à chaque mise à jour. */
const VERSION = 'kovly-v21';
const SHELL = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css', 'js/config.js', 'js/data.js', 'js/app.js', 'js/sync.js', 'js/persona.js', 'js/room.js',
  'icons/logo.png', 'icons/favicon.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-180.png',
];

self.addEventListener('install', (e) => {
  // cache: 'reload' : on prend toujours la version fraîche du serveur, jamais une copie du cache HTTP.
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Polices Google : cache puis réseau (stale-while-revalidate).
  if (url.host.includes('fonts.googleapis.com') || url.host.includes('fonts.gstatic.com')) {
    e.respondWith(
      caches.open(VERSION).then(async (c) => {
        const hit = await c.match(req);
        const net = fetch(req).then((r) => { c.put(req, r.clone()); return r; }).catch(() => hit);
        return hit || net;
      })
    );
    return;
  }

  if (url.origin !== location.origin) return;
  if (url.searchParams.has('fresh')) return; // vérification de mise à jour : toujours le réseau

  // Navigation : réseau d'abord, repli sur le cache (hors-ligne).
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).catch(() => caches.match('index.html')));
    return;
  }

  // Fichiers de l'app : réponse immédiate depuis le cache, mise à jour en arrière-plan.
  e.respondWith(
    caches.open(VERSION).then(async (c) => {
      const key = url.origin + url.pathname; // une seule entrée par fichier, quel que soit ?v=
      const hit = await c.match(key);
      const net = fetch(req, { cache: 'no-cache' }).then((r) => { if (r.ok) c.put(key, r.clone()); return r; }).catch(() => hit);
      return hit || net;
    })
  );
});

/* Notifications push (carnet) */
self.addEventListener('push', (e) => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch (err) { d = { body: e.data && e.data.text() }; }
  e.waitUntil((async () => {
    await self.registration.showNotification(d.title || 'Kovly', {
      body: d.body || 'Du nouveau dans votre carnet 💌', icon: 'icons/icon-192.png', badge: 'icons/favicon.png',
      tag: d.tag || 'kovly', renotify: true, data: { url: d.url || './#carnet' },
    });
    try { if (self.navigator.setAppBadge) await self.navigator.setAppBadge(); } catch (err) {}
  })());
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const target = new URL(e.notification.data && e.notification.data.url || './#carnet', self.registration.scope).href;
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of wins) { if (w.url.startsWith(self.registration.scope)) { await w.focus(); try { await w.navigate(target); } catch (err) {} return; } }
    await self.clients.openWindow(target);
  })());
});
