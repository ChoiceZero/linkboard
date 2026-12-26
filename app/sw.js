// Answer from the cache at once, then refresh the cache for the next visit.
// shortcut: icons of removed links stay cached, prune them if storage ever becomes a problem.
const CACHE = 'linkboard';
const SHELL = [
  './', 'style.css', 'app.js', 'links.js', 'shapes.js', 'icons.js', 'cloud.js', 'config.js',
  'dom.js', 'native.js', 'stats.js', 'version.js', 'docs/help.md', 'docs/tutorials.md', 'docs/privacy.md',
  'licenses/google-sans-flex.txt', 'licenses/material-symbols.txt', 'licenses/capacitor.txt',
  'google-sans-flex.woff2', 'icon.svg', 'icon-192.png', 'icon-512.png', 'manifest.webmanifest',
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(SHELL.map((url) => new Request(url, { cache: 'reload' })))),
  );
});

self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  const own = url.origin === location.origin;
  // auth.html carries a one-time sign-in code in its address: never store it.
  if (request.method !== 'GET' || url.pathname.endsWith('/auth.html')) return;
  if (!own && request.destination !== 'image') return;

  const fresh = fetch(request, own ? { cache: 'no-cache' } : undefined).then(async (response) => {
    if (response.ok || response.type === 'opaque') {
      const cache = await caches.open(CACHE);
      await cache.put(request, response.clone()).catch(() => {});
    }
    return response;
  });
  event.waitUntil(fresh.catch(() => {}));
  event.respondWith(caches.match(request, { ignoreSearch: own }).then((hit) => hit ?? fresh));
});
