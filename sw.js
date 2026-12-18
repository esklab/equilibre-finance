const CACHE_NAME = 'equilibre-finance-offline-v3';
const APP_SHELL = [
    './',
    './index.html',
    './manifest.json'
];

// Pré-cacher immédiatement toutes les librairies externes dès la 1re visite
// afin que l'app s'ouvre 100% hors-ligne même sans rechargement préalable.
const CDN_PRECACHE = [
    'https://ajax.googleapis.com/ajax/libs/angularjs/1.8.2/angular.min.js',
    'https://cdn.tailwindcss.com',
    'https://cdn.jsdelivr.net/npm/chart.js',
    'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2',
    'https://unpkg.com/lucide@latest/dist/umd/lucide.min.js',
    'https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@300;400;500;600;700;800;900&family=JetBrains+Mono:wght@500;700;800&display=swap'
];

const CDN_HOSTS = [
    'ajax.googleapis.com',
    'cdn.tailwindcss.com',
    'cdn.jsdelivr.net',
    'unpkg.com',
    'fonts.googleapis.com',
    'fonts.gstatic.com'
];

function fetchWithTimeout(req, timeoutMs) {
    return new Promise(function (resolve, reject) {
        let settled = false;
        const timer = setTimeout(function () {
            if (!settled) {
                settled = true;
                reject(new Error('timeout'));
            }
        }, timeoutMs);

        fetch(req).then(function (res) {
            if (!settled) {
                settled = true;
                clearTimeout(timer);
                resolve(res);
            }
        }).catch(function (err) {
            if (!settled) {
                settled = true;
                clearTimeout(timer);
                reject(err);
            }
        });
    });
}

function precacheUrl(cache, url) {
    return fetch(url, { mode: 'cors', cache: 'reload' }).then(function (res) {
        if (res && res.ok) {
            return cache.put(url, res);
        }
        return fetch(url, { mode: 'no-cors' }).then(function (opaqueRes) {
            if (opaqueRes) return cache.put(url, opaqueRes);
        });
    }).catch(function () {
        return fetch(url, { mode: 'no-cors' }).then(function (opaqueRes) {
            if (opaqueRes) return cache.put(url, opaqueRes);
        }).catch(function () {});
    });
}

self.addEventListener('install', function (event) {
    event.waitUntil(
        caches.open(CACHE_NAME).then(function (cache) {
            const shellPromise = cache.addAll(APP_SHELL).catch(function () {});
            const cdnPromises = CDN_PRECACHE.map(function (url) {
                return precacheUrl(cache, url);
            });
            return Promise.all([shellPromise].concat(cdnPromises));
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
        }).then(function () {
            return self.clients.claim();
        })
    );
});

self.addEventListener('fetch', function (event) {
    const req = event.request;
    if (req.method !== 'GET') return;

    const url = new URL(req.url);

    // Ne jamais mettre en cache les appels API Supabase
    if (url.hostname.endsWith('supabase.co') || url.pathname.indexOf('/rest/v1/') > -1 || url.pathname.indexOf('/auth/v1/') > -1) {
        return;
    }

    // Navigation / HTML : Network-First avec timeout court (3s) pour éviter le blocage en 4G instable (Lie-Fi)
    if (req.mode === 'navigate' || url.origin === self.location.origin) {
        event.respondWith(
            fetchWithTimeout(req, 3000).then(function (networkRes) {
                if (networkRes && networkRes.status === 200) {
                    const copy = networkRes.clone();
                    caches.open(CACHE_NAME).then(function (cache) {
                        cache.put(req, copy);
                        if (req.mode === 'navigate') {
                            cache.put('./index.html', networkRes.clone());
                        }
                    });
                }
                return networkRes;
            }).catch(function () {
                return caches.match(req, { ignoreSearch: true }).then(function (cached) {
                    return cached || caches.match('./index.html') || caches.match('./');
                });
            })
        );
        return;
    }

    // Librairies CDN & polices : Cache-First immédiat + mise à jour silencieuse en arrière-plan
    if (CDN_HOSTS.indexOf(url.hostname) > -1) {
        event.respondWith(
            caches.match(req, { ignoreSearch: false }).then(function (cached) {
                const bgUpdate = fetch(req).then(function (networkRes) {
                    if (networkRes && (networkRes.status === 200 || networkRes.type === 'opaque')) {
                        const copy = networkRes.clone();
                        caches.open(CACHE_NAME).then(function (cache) { cache.put(req, copy); });
                    }
                    return networkRes;
                }).catch(function () {
                    return cached;
                });
                return cached || bgUpdate;
            })
        );
    }
});
