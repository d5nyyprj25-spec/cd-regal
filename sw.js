// Lässt die App ohne Internet starten. Die Seite selbst kommt zuerst frisch aus dem Netz, damit neue Versionen
// sofort ankommen. Der Speicher springt nur ein, wenn das Netz fehlt oder zu langsam ist.
// Achtung: Andere Apps auf derselben Adresse teilen sich den Speicher. Daher eigene Namen und nichts Fremdes löschen.
const APP = 'cd-app', COVERS = 'cd-covers', MAX_COVERS = 3000;
const FILES = ['./', 'anleitung/', 'manifest.json', 'platte.png', 'assets/archivo.woff2', 'assets/jost.woff2', 'assets/bodoni.woff2', 'assets/courier.woff2',
  'assets/eiche.webp', 'assets/eiche-hoch.webp', 'assets/nussbaum.webp', 'assets/nussbaum-hoch.webp', 'assets/putz.webp', 'assets/qr.mjs', 'assets/barcode.js', 'assets/barcode.wasm'];

self.addEventListener('install', e => e.waitUntil(caches.open(APP).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

async function own(request, url) {
  // Nach der Anmeldung oder bei geteilten Links hängt etwas an der Adresse. Es ist immer dieselbe Seite, außer bei der Anleitung.
  const cache = await caches.open(APP), page = /\/anleitung\//.test(url.pathname) ? 'anleitung/' : './', key = request.mode === 'navigate' ? page : url.origin + url.pathname;
  const net = fetch(request.mode === 'navigate' ? new Request(request.url, { cache: 'no-cache' }) : request).then(r => {
    if (r.ok) cache.put(key, r.clone());
    return r;
  });
  net.catch(() => {});
  const old = await cache.match(key);
  if (!old) return net;
  if (url.pathname.includes('/assets/')) return old; // ändert sich fast nie, wird im Hintergrund erneuert
  return Promise.race([net.catch(() => old), new Promise(ok => setTimeout(ok, 3000, old))]);
}

// Cover bleiben gespeichert, sobald sie einmal zu sehen waren
async function cover(request, url) {
  const cache = await caches.open(COVERS), key = url.href.replace(/\?cors$/, '');
  const old = await cache.match(key);
  if (old) return old;
  let r;
  try { r = await fetch(key, { mode: 'cors', credentials: 'omit', cache: 'no-store' }); } catch { return fetch(request); }
  if (r.ok) {
    await cache.put(key, r.clone()).catch(() => {}); // Speicher voll: ohne Merken weiter
    if (Math.random() < .02) {
      const all = await cache.keys();
      await Promise.all(all.slice(0, Math.max(0, all.length - MAX_COVERS)).map(k => cache.delete(k)));
    }
  }
  return r;
}

self.addEventListener('fetch', e => {
  const { request } = e, url = new URL(request.url);
  if (request.method !== 'GET') return;
  if (url.origin === location.origin) return e.respondWith(own(request, url));
  if (request.destination === 'image' && url.protocol === 'https:') e.respondWith(cover(request, url));
});
