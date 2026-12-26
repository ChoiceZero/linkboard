// Answer from the cache at once, then refresh the cache for the next visit.
// shortcut: icons of removed links stay cached, prune them if storage ever becomes a problem.
const APP = 'linkboard-app';
const ICONS = 'linkboard-icons';
const SHELL = [
  './', 'style.css', 'app.js', 'links.js', 'shapes.js', 'icons.js', 'cloud.js', 'config.js',
  'dom.js', 'native.js', 'stats.js', 'version.js', 'docs/help.md', 'docs/tutorials.md', 'docs/privacy.md',
  'licenses/google-sans-flex.txt', 'licenses/material-symbols.txt', 'licenses/capacitor.txt',
  'google-sans-flex.woff2', 'icon.svg', 'icon-192.png', 'icon-512.png', 'manifest.webmanifest',
];

const SHELL_URLS = new Set(SHELL.map((path) => new URL(path, location).href));

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(APP).then((cache) => cache.addAll(SHELL.map((url) => new Request(url, { cache: 'reload' })))),
  );
});

self.addEventListener('activate', (event) =>
  // Version 0.0.1-beta.1 kept the app and the icons together in "linkboard".
  event.waitUntil(Promise.all([self.clients.claim(), caches.delete('linkboard')])),
);

// Icons that were requested before a deletion must not be stored after it.
let deletions = 0;
self.addEventListener('message', (event) => {
  if (event.data !== 'delete-icons') return;
  deletions++;
  event.waitUntil(caches.delete(ICONS));
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  const own = url.origin === location.origin;
  // auth.html carries a one-time sign-in code in its address: never store it.
  if (request.method !== 'GET' || url.pathname.endsWith('/auth.html')) return;
  if (!own && request.destination !== 'image') return;

  const name = request.destination === 'image' && !SHELL_URLS.has(url.href) ? ICONS : APP;
  const before = deletions;
  const fresh = fetch(request, own ? { cache: 'no-cache' } : undefined).then(async (response) => {
    if (response.ok || response.type === 'opaque') {
      const cache = await caches.open(name);
      if (name === APP || before === deletions) await cache.put(request, response.clone()).catch(() => {});
    }
    return response;
  });
  event.waitUntil(fresh.catch(() => {}));
  event.respondWith(caches.match(request, { ignoreSearch: own }).then((hit) => hit ?? fresh));
});
