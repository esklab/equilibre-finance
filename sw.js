const CACHE_NAME = 'equilibre-finance-offline-v2';
const APP_SHELL = [
    './',
    './index.html',
    './manifest.json'
];

const CDN_HOSTS = [
    'ajax.googleapis.com',
    'cdn.tailwindcss.com',
    'cdn.jsdelivr.net',
    'unpkg.com',
    'fonts.googleapis.com',
    'fonts.gstatic.com'
];

self.addEventListener('install', function (event) {
    event.waitUntil(
        caches.open(CACHE_NAME).then(function (cache) {
            return cache.addAll(APP_SHELL).catch(function () {});
        })
    );
    self.skipWaiting();
});

self.addEventListener('activate', function (event) {
    event.waitUntil(
        caches.keys().then(function (keys) {
            return Promise.all(
                keys.filter(function (k) { return k !== CACHE_NAME; })
                    .map(function (k) { return caches.delete(k); })
            );
        })
    );
    self.clients.claim();
});

self.addEventListener('fetch', function (event) {
    const req = event.request;
    if (req.method !== 'GET') return;

    const url = new URL(req.url);

    // Ne jamais mettre en cache les appels API Supabase
    if (url.hostname.endsWith('supabase.co') || url.pathname.indexOf('/rest/v1/') > -1 || url.pathname.indexOf('/auth/v1/') > -1) {
        return;
    }

    // Navigation / HTML : Network-First avec fallback cache hors-ligne
    if (req.mode === 'navigate' || url.origin === self.location.origin) {
        event.respondWith(
            fetch(req).then(function (networkRes) {
                if (networkRes && networkRes.status === 200) {
                    const copy = networkRes.clone();
                    caches.open(CACHE_NAME).then(function (cache) { cache.put(req, copy); });
                }
                return networkRes;
            }).catch(function () {
                return caches.match(req).then(function (cached) {
                    return cached || caches.match('./index.html') || caches.match('./');
                });
            })
        );
        return;
    }

    // Librairies CDN & polices : Cache-First avec mise à jour en arrière-plan
    if (CDN_HOSTS.indexOf(url.hostname) > -1) {
        event.respondWith(
            caches.match(req).then(function (cached) {
                const fetchPromise = fetch(req).then(function (networkRes) {
                    if (networkRes && (networkRes.status === 200 || networkRes.type === 'opaque')) {
                        const copy = networkRes.clone();
                        caches.open(CACHE_NAME).then(function (cache) { cache.put(req, copy); });
                    }
                    return networkRes;
                }).catch(function () {
                    return cached;
                });
                return cached || fetchPromise;
            })
        );
    }
});
