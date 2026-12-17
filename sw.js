/* Hush service worker: keeps the app shell so a launch with no network opens
   the app instead of the browser's error page. Bump VERSION with each release:
   install fills the new cache, activate deletes the old ones. */
const VERSION = 'b-b895b8feba';
const CACHE = 'hush-' + VERSION;
const SHELL = [
  './',
  './index.html',
  './css/system.css?b=b895b8feba',
  './css/app.css?b=b895b8feba',
  './js/app.js?b=b895b8feba',
  './js/api.js?b=b895b8feba',
  './js/store.js?b=b895b8feba',
  './js/sync.js?b=b895b8feba',
  './js/router.js?b=b895b8feba',
  './js/ui.js?b=b895b8feba',
  './js/icons.js?b=b895b8feba',
  './js/screens/auth.js?b=b895b8feba',
  './js/screens/chats.js?b=b895b8feba',
  './assets/mark.png',
  './manifest.webmanifest',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

/* Network first for anything that talks to the backend, cache first for the
   shell, so a weak connection still opens the app. */
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const api = /\/(auth|rest|functions)\/v1\//.test(url.pathname) || url.hostname.endsWith('.supabase.co');
  if (api) return;
  e.respondWith(
    /* no-cache means ask the server every time, revalidating with the copy it
       already has. Without it the browser's own HTTP cache answers with an old
       file for minutes after a deploy, which is how a fixed build kept running
       old code. */
    fetch(req, { cache: 'reload' })
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
        return res;
      })
      .catch(() => caches.match(req).then((hit) => hit || caches.match('./index.html')))
  );
});
