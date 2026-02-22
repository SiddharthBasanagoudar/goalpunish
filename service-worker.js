// ── Cache ───────────────────────────────────────────────────────
const CACHE_NAME = 'goalpunish-cache-v7';

const urlsToCache = [
    '/',
    '/index.html',
    '/style.css',
    '/app.js',
    '/manifest.json',
    '/icon.svg'
];

self.addEventListener('install', event => {
    event.waitUntil(
        caches.open(CACHE_NAME).then(cache => cache.addAll(urlsToCache))
    );
    self.skipWaiting();
});

self.addEventListener('activate', event => {
    event.waitUntil(
        caches.keys().then(names =>
            Promise.all(names.filter(n => n !== CACHE_NAME).map(n => caches.delete(n)))
        )
    );
    self.clients.claim();
});

self.addEventListener('fetch', event => {
    event.respondWith(
        caches.match(event.request).then(cached => {
            if (cached) return cached;
            return fetch(event.request).then(response => {
                if (!response || response.status !== 200 || response.type !== 'basic') {
                    return response;
                }
                const clone = response.clone();
                caches.open(CACHE_NAME).then(cache => cache.put(event.request, clone));
                return response;
            });
        }).catch(() => {
            // Offline fallback: return cached index for navigation requests
            if (event.request.mode === 'navigate') {
                return caches.match('/index.html');
            }
        })
    );
});

// ── Push Event ──────────────────────────────────────────────────
// Fired by the browser push service even when the app is closed.
self.addEventListener('push', event => {
    let payload = { title: 'GoalPunish', body: 'You have a notification.', url: '/' };

    try {
        if (event.data) {
            payload = { ...payload, ...JSON.parse(event.data.text()) };
        }
    } catch (e) {
        console.warn('[SW] Could not parse push payload', e);
    }

    const options = {
        body: payload.body,
        icon: '/icon.svg',
        badge: '/icon.svg',
        tag: payload.type || 'goalpunish',
        renotify: true,
        requireInteraction: payload.type === 'deadline', // stay on screen for deadlines
        vibrate: payload.type === 'deadline' ? [300, 100, 300, 100, 300] : [200],
        data: { url: payload.url || '/' },
        actions: payload.type === 'deadline' ? [
            { action: 'open', title: '📋 Open App' },
            { action: 'dismiss', title: 'Dismiss' }
        ] : [
            { action: 'open', title: 'Open App' }
        ]
    };

    event.waitUntil(
        self.registration.showNotification(payload.title, options)
    );
});

// ── Notification Click ──────────────────────────────────────────
self.addEventListener('notificationclick', event => {
    event.notification.close();

    if (event.action === 'dismiss') return;

    const targetUrl = (event.notification.data && event.notification.data.url) || '/';

    event.waitUntil(
        clients.matchAll({ type: 'window', includeUncontrolled: true }).then(windowClients => {
            // Focus an existing window if available
            for (const client of windowClients) {
                if (client.url.includes(self.location.origin) && 'focus' in client) {
                    return client.focus();
                }
            }
            // Otherwise open a new window
            if (clients.openWindow) {
                return clients.openWindow(targetUrl);
            }
        })
    );
});
